const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

async function verify(browser,base,mode){
  const page=await browser.newPage({viewport:{width:1310,height:914},colorScheme:mode});
  const errors=[];
  page.setDefaultTimeout(5500);
  page.setDefaultNavigationTimeout(30000);
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
  await page.route('https://**/*',r=>r.abort());
  await page.addInitScript(theme=>{
    if(window!==top || localStorage.getItem('synchronous.files'))return;
    localStorage.setItem('synchronous.theme',theme);
    localStorage.setItem('briq.preferences.local',JSON.stringify({pluginViews:{Gmail:15,Notion:9,'Google Drive':6,Slack:5,GitHub:4,'Google Calendar':3}}));
    localStorage.setItem('synchronous.addedApps',JSON.stringify(['Gmail','Notion','Slack']));
    const now=Date.now();
    const files=[{type:'Folder',name:'Design review',id:'work',updated:now,parent:null,content:'',tasks:[
      {id:'one',title:'Prepare notes',status:'Done'},{id:'two',title:'Review',status:'Open'}
    ]},{type:'Chat',name:'Weekly planning',id:'thread',assistantChat:true,content:[],updated:now,parent:null}];
    localStorage.setItem('synchronous.files',JSON.stringify(files));
    const days={},counts={};
    for(let i=0;i<120;i++){
      const date=new Date(now);
      date.setDate(date.getDate()-i);
      const key=[date.getFullYear(),date.getMonth()+1,date.getDate()].map(n=>String(n).padStart(2,'0')).join('-');
      counts[key]=i%6===4 ? 0 : (i*3)%8+1;
      const hours=Array(24).fill(0);
      hours[9]=3600000;
      hours[10]=(i%3+1)*1200000;
      days[key]={hours,sessions:1,apps:{Docs:1800000,Sheets:1250000,Mail:1000000,Chats:450000}};
    }
    localStorage.setItem('synchronous.homeActivity',JSON.stringify(counts));
    localStorage.setItem('synchronous.activeTime',JSON.stringify({days,lastActive:now}));
  },mode);
  await page.route('**/api/assistant/usage*',r=>r.fulfill({json:{rows:[
    {model:'gpt-6.2-sol',requests:12},{model:'claude-sonnet-5-5',requests:7},{model:'gemini-3.8-flash',requests:3}
  ]}}));
  const shot=async(name,area=page)=>{
    if(!process.env.SCREENSHOTS)return;
    await page.mouse.move(8,9);
    await area.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-'+name+'.png',animations:'disabled'});
  };
  const dialog=page.locator('#settings-dialog'),profile=page.locator('#settings-profile');
  async function toggleSettings(){
    const before=page.url();
    const selected=()=>page.locator('.settings-tabs [aria-selected=true]').getAttribute('id');
    const section=await selected();
    const panel=dialog.locator('.settings-panels');
    const scroll=await panel.evaluate(e=>e.scrollTop);
    for(const button of ['.context-head [aria-controls=contextual-browser]','.global-tab-bar .preview-sections']){
      await page.locator(button+' svg').click();
      const closed=button.startsWith('.context-head');
      await page.locator('.pref-nav').waitFor({state:closed?'hidden':'visible'});
      assert.ok(await dialog.isVisible());
      assert.equal(page.url(),before);
      assert.equal(await selected(),section);
      if(closed && section==='settings-tab-profile')await shot('settings-collapsed');
    }
    assert.ok(Math.abs(await panel.evaluate(e=>e.scrollTop)-scroll)<5);
  }
  async function scout(root,embedded){
    const here=page.url();
    const toggle=root.locator('#assistant-history-toggle');
    await toggle.click();
    const menu=root.locator('#assistant-library-new');
    await menu.click();
    if(!embedded)await shot('scout-new');
    const topic=embedded?'Market research':'Launch planning';
    await root.locator('#assistant-library-folder').click();
    const input=root.locator('.workspace-dialog input');
    await input.fill(topic);
    await input.press('Enter');
    const folder=root.locator('.scout-history-folders details[open]').filter({hasText:topic});
    await folder.waitFor();
    assert.equal(page.url(),here);
    if(!embedded)await shot('scout-folder');
    await folder.getByRole('button',{name:'New chat',exact:true}).click();
    const prompt=root.locator('#assistant-prompt');
    await prompt.fill('A draft in the new folder');
    const draft=await prompt.evaluate(()=>({id:assistantThreadId,parent:assistantDraftParents.get(assistantThreadId)}));
    assert.equal(draft.parent,await prompt.evaluate((el,name)=>files.find(file=>file.name===name)?.id,topic));
    assert.equal(page.url(),here);
    await toggle.click();
    await menu.click();
    await root.locator('#assistant-library-chat').click();
    assert.equal(await prompt.inputValue(),'');
    assert.ok(await prompt.evaluate((el,id)=>assistantThreadId!==id && assistantDrafts.get(id)?.prompt==='A draft in the new folder',draft.id));
    assert.equal(page.url(),here);
    assert.ok(await prompt.isVisible());
    // Resume the folder draft inside the drawer, then save a real local thread.
    await prompt.evaluate((el,id)=>openAssistantThread(id),draft.id);
    await prompt.fill('List my files');
    await prompt.press('Enter');
    const saved=root.locator('#assistant-panel');
    await page.waitForFunction(id=>JSON.parse(localStorage.getItem('synchronous.files')).some(f=>f.id===id && f.content.length>=2),draft.id);
    assert.equal(await saved.evaluate((el,id)=>assistantConversation(id)?.parent,draft.id),draft.parent);
    await toggle.click();
    await root.locator('.scout-history-folders > summary').click();
    const savedFolder=root.locator('.scout-history-folders details').filter({hasText:topic});
    await savedFolder.locator('summary').click();
    await savedFolder.getByRole('button',{name:'Resume List my files'}).click();
    const resumed=new URL(here);
    if(!embedded)resumed.searchParams.set('chat',draft.id);
    assert.equal(page.url(),resumed.href);
    assert.ok(await prompt.isVisible());
    assert.equal(await prompt.evaluate(()=>view==='Home'),false);
  }
  try{
    await page.goto(base+'/activity');
    await page.locator('.preview-context').getByRole('button',{name:'Analytics',exact:true}).click();
    await page.locator('.activity-page .home-activity-grid button').first().waitFor();
    await page.locator('#sidebar-profile').click();
    await page.getByRole('button',{name:'Settings',exact:true}).first().click();
    await page.locator('#settings-tab-profile').click();
    await profile.locator('.home-activity-dot[aria-current=date]').waitFor();
    // Generic Settings button styles must not flatten the heat map.
    const shades=async root=>root.locator('.home-activity-grid button').evaluateAll(dots=>
      Array.from(new Set(dots.map(dot=>getComputedStyle(dot).backgroundColor))).sort());
    const colors=await shades(profile);
    assert.ok(colors.length>=4,colors.join(', '));
    assert.deepEqual(colors,await shades(page.locator('#local-workspace')));
    const labels=await profile.locator('.profile-stats small').allTextContents();
    assert.deepEqual(labels,['Sessions','Peak day','Avg','Longest streak','Current streak']);
    assert.deepEqual(await profile.locator('.activity-page-panel h2').allTextContents(),['Commits','Time','Models','Tasks']);
    assert.equal(await profile.locator('.profile-stats strong').first().textContent(),'30');
    assert.deepEqual(await profile.locator('.profile-stats div').evaluateAll(nodes=>nodes.map(n=>n.firstChild.textContent).slice(3)),['5','4']);
    assert.equal(await profile.locator('.setting').filter({hasText:'Tasks completed'}).locator('span').last().textContent(),'1');
    assert.equal(await profile.locator('.setting').filter({hasText:'Plugins added'}).locator('span').last().textContent(),'3');
    const original=page.locator('#local-workspace .activity-analytics');
    for(const part of ['.activity-commits-footer','.activity-time-average','.activity-task-list']){
      assert.equal(await original.locator(part).textContent(),await profile.locator(part).textContent());
    }
    assert.equal(await page.evaluate(()=>activityTimeUpdates.size),2);
    const panels=dialog.locator('.settings-panels');
    assert.equal(await page.locator('#settings-close').isVisible(),false);
    await shot('profile-top');
    await panels.evaluate(e=>e.scrollTop=e.querySelector('.profile-activity').getBoundingClientRect().top-e.getBoundingClientRect().top-12);
    await profile.locator('.activity-model-donut strong').waitFor();
    assert.equal(await profile.locator('.activity-model-donut strong').innerText(),'22');
    await shot('profile-activity');
    const today=profile.locator('.home-activity-dot[aria-current=date]');
    await today.focus();
    await profile.locator('.home-activity-tooltip:popover-open').waitFor();
    await today.press('ArrowLeft');
    await page.keyboard.press('Escape');
    await profile.locator('.home-activity-tooltip:popover-open').waitFor({state:'hidden'});
    await toggleSettings();
    await panels.evaluate(e=>e.scrollTop=e.scrollHeight);
    await shot('insights');
    await page.locator('#settings-tab-appearance').click();
    assert.equal(await page.locator('#settings-close').count(),0);
    assert.equal(await page.evaluate(()=>activityTimeUpdates.size),1);
    await toggleSettings();
    await page.setViewportSize({width:710,height:800});
    await page.locator('.global-tab-bar .preview-sections').click();
    await page.locator('#settings-tab-profile').click();
    await toggleSettings();
    assert.ok(await profile.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await shot('compact');
    assert.equal(await page.locator('#settings-close').isVisible(),false);
    await page.keyboard.press('Escape');
    assert.ok(await page.locator('#settings-dialog').isVisible());
    await page.locator('#settings-dialog').evaluate(dialog=>dialog.close());
    await dialog.waitFor({state:'hidden'});
    await page.waitForFunction(()=>activityTimeUpdates.size===1);
    await page.setViewportSize({width:1310,height:914});
    await page.goto(base+'/calendar');
    await page.locator('#assistant').click();
    await scout(page,false);
    await page.goto(base+'/chat/new');
    await page.locator('#assistant').click();
    await scout(page.frameLocator('#scout-chat-drawer'),true);
    assert.deepEqual(errors,[]);
    console.log(mode,'profile, settings and Scout passed');
  }catch(e){
    console.log(page.url(),errors);
    await shot('failure');
    throw e;
  }finally{await page.close();}
}
async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:'',geminiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
    for(const mode of ['dark','light'])await verify(browser,'http://127.0.0.1:'+server.address().port,mode);
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});

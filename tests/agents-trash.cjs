const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

async function verify(browser,base,mode){
  const page=await browser.newPage({viewport:{width:1150,height:810},colorScheme:mode,reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  page.setDefaultTimeout(8500);
  page.setDefaultNavigationTimeout(30000);
  await page.route('https://**/*',route=>route.abort());
  await page.addInitScript(mode=>{if(self===top)localStorage.setItem('synchronous.theme',mode)},mode);
  const sidebar=page.locator('#contextual-browser'),panel=page.locator('#rail-flyout');
  const button=(host,name)=>host.getByRole('button',{name,exact:true});
  const content=page.locator('#local-workspace');
  const dialog=page.locator('#file-action-dialog');
  const path=suffix=>page.waitForURL(base+suffix);
  const side=async(name,url)=>{
    const row=button(sidebar,name);
    await row.click();
    await path(url);
    await row.and(sidebar.locator('[aria-current=page]')).waitFor();
  };
  const shot=async name=>{
    if(!process.env.SCREENSHOTS)return;
    await page.mouse.move(1000,695);
    await page.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-'+name+'.png',animations:'disabled'});
  };
  const menu=sidebar.locator('summary[aria-label="New"]');
  const add=async(name,values)=>{
    await menu.click();
    await button(sidebar.locator('.sidebar-create-menu'),name).click();
    for(const [label,text] of Object.entries(values))await dialog.getByLabel(label,{exact:true}).fill(text);
    await button(dialog,name==='Memory'?'Save memory':'Create '+name.toLowerCase()).click();
    await dialog.waitFor({state:'hidden'});
  };
  try{
    await page.goto(base+'/trash');
    await page.evaluate(()=>{
      const archive={...create('Folder','Archive'),archiveFolder:true};
      const project=create('Folder','Design project');
      const recent=create('Note','Recent brief','Draft'),old=create('Note','Earlier brief','Draft');
      recent.trash={root:recent.id,at:Date.now()-86400000};
      old.trash={root:old.id,at:Date.now()-45*86400000};
      workspaceStorage.setItem('briq.savedPages',JSON.stringify([{id:'page1',params:'view=CRM',title:'Sales pipeline',archived:true,starred:true}]));
      save([...files,project,archive,recent,old,{...create('Note','Design notes','Notes'),note:{archived:true}},
        {...create('Chat','Research chat',[]),assistantChat:true,parent:archive.id},
        {...create('Snippet','landing.html','Sample'),parent:archive.id,archiveParent:project.id}]);
    });
    const library=page.locator('#file-section');
    await library.getByText('Earlier brief',{exact:true}).first().waitFor();
    await side('Recently deleted','/trash/recent');
    await library.getByText('Recent brief',{exact:true}).first().waitFor();
    assert.doesNotMatch(await library.innerText(),/Earlier brief/);
    await shot('recent');
    await side('Archived','/trash/archived');
    for(const label of ['Design notes','Research chat','landing.html','Sales pipeline'])await button(content,label).waitFor();
    await shot('archive');
    assert.equal(await button(content,'Delete permanently').count(),0);
    for(const label of ['Design notes','Research chat','landing.html','Sales pipeline']){
      await button(content.locator('.tool-row').filter({hasText:label}),'Unarchive').click();
    }
    await content.getByText('Nothing archived yet').waitFor();
    assert.ok(await page.evaluate(()=>trashViews.readSavedPages().some(p=>p.starred&&!p.archived) &&
      files.some(f=>f.name==='landing.html' && f.parent===files.find(p=>p.name==='Design project').id) &&
      files.some(f=>f.name==='Research chat' && !f.parent && !f.trash) && files.some(f=>f.name==='Design notes' && !f.note.archived && !f.trash)));
    await page.locator('.home-tab-navigation button:first-child').click();
    await path('/trash/recent');
    await page.locator('.home-tab-navigation button:last-child').click();
    await path('/trash/archived');
    await side('All deleted items','/trash');
    await library.getByText('Earlier brief',{exact:true}).first().waitFor();
    console.log(mode,'Trash passed');
    await page.locator('.preview-rail [data-group="More"]').click();
    await button(panel,'Bots').waitFor();
    await shot('agents-more');
    await button(panel,'Bots').click();
    await path('/agents');
    await sidebar.getByRole('heading',{name:'Bots'}).waitFor();
    assert.equal(await button(sidebar,'Skills').count(),1);
    assert.deepEqual(await menu.evaluate(el=>{
      const a=el.parentElement.getBoundingClientRect(),b=el.parentElement.nextElementSibling.getBoundingClientRect();
      return [a.height,b.top-a.bottom,b.height];
    }),[32,12,32]);
    await add('Skill',{Name:'Concise briefs',Instructions:'Write three short points.'});
    await page.waitForURL(url=>url.pathname.startsWith('/agents/skills/'));
    await content.getByRole('heading',{name:'Concise briefs'}).waitFor();
    await side('Skills','/agents/skills');
    await button(content,'Concise briefs').waitFor();
    assert.equal(await page.evaluate(()=>scoutSkills()[0].name),'Concise briefs');
    await side('Agents','/agents');
    await button(content,'Executive assistant').waitFor();
    assert.equal(await button(content,'Scout').count(),0);
    await menu.click();
    await button(sidebar.locator('.sidebar-create-menu'),'Agent').click();
    await dialog.getByLabel('Name',{exact:true}).fill('Launch brief');
    await dialog.getByLabel('Description',{exact:true}).fill('Turns notes into a short launch brief.');
    await dialog.getByLabel('Instructions',{exact:true}).fill('Write a three-point launch brief.');
    await dialog.getByLabel('Concise briefs').check();
    await button(dialog,'Create agent').click();
    await dialog.waitFor({state:'hidden'});
    await page.waitForURL(url=>url.pathname.startsWith('/agents/agent/'));
    await content.getByRole('heading',{name:'Launch brief'}).waitFor();
    await content.getByText('Turns notes into a short launch brief.').waitFor();
    await content.getByText('Write a three-point launch brief.').waitFor();
    await button(content,'Concise briefs').waitFor();
    await button(content,'Edit').click();
    await dialog.getByLabel('Description',{exact:true}).fill('Keeps launch notes short.');
    await button(dialog,'Save changes').click();
    await dialog.waitFor({state:'hidden'});
    await content.getByText('Keeps launch notes short.').waitFor();
    await side('Agents','/agents');
    await button(content,'Launch brief').waitFor();
    assert.equal(await page.evaluate(()=>JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'))[0].name),'Launch brief');
    await shot('agents-list');
    await button(content,'Run Launch brief').click();
    await page.getByRole('heading',{name:'Chat with Launch brief'}).waitFor();
    const chips=page.locator('#assistant-attachments');
    await button(chips,'Switch from Launch brief to Scout').waitFor();
    await button(chips,'Detach skill Concise briefs').waitFor();
    await shot('agent-chat');
    const sent=page.waitForRequest(r=>r.url()===base+'/api/assistant' && r.method()==='POST');
    await page.getByPlaceholder('Work with Launch brief').fill('Summarize our launch plan');
    await page.getByPlaceholder('Work with Launch brief').press('Enter');
    const turn=(await sent).postDataJSON().messages.at(-1).content;
    for(const text of ['Launch brief','Write a three-point launch brief.','Write three short points.','Summarize our launch plan'])assert.ok(turn.includes(text),text);
    await page.locator('.assistant-assistant').filter({hasText:'Draft agenda'}).waitFor();
    assert.equal(await page.evaluate(()=>assistantConversation().content[0].text),'Summarize our launch plan');
    const agentChat=await page.evaluate(()=>assistantThreadId);
    await page.locator('.preview-rail [data-group="More"]').click();
    await button(panel,'Bots').click();
    await side('Agents','/agents');
    await button(content,'Launch brief').click();
    await button(content,'Summarize our launch plan').click();
    await button(chips,'Switch from Launch brief to Scout').waitFor();
    assert.equal(await page.evaluate(()=>assistantThreadId),agentChat);
    await page.locator('.preview-rail [data-group="More"]').click();
    await button(panel,'Bots').click();
    await side('Agents','/agents');
    await button(content,'Run Launch brief').click();
    await button(chips,'Switch from Launch brief to Scout').click();
    await page.getByPlaceholder('Work with Scout').waitFor();
    assert.equal(await button(chips,'Detach skill Concise briefs').count(),0);
    await page.locator('.preview-rail [data-group="More"]').click();
    await button(panel,'Bots').click();
    await add('Reminder',{Reminder:'Review open tasks'});
    await path('/agents/automations');
    await content.getByRole('switch',{name:'Review open tasks',checked:true}).click();
    await content.getByRole('switch',{name:'Review open tasks',checked:false}).waitFor();
    assert.equal(await page.evaluate(()=>briqPreferences.get('rules')[0].enabled),false);
    await add('Memory',{Memory:'Use metric units.'});
    await path('/agents/memory');
    await content.getByText('Use metric units.').waitFor();
    await button(content,'Memory options').click();
    await page.getByRole('menuitem',{name:'Enable memory',exact:true}).click();
    assert.deepEqual(await page.evaluate(()=>scoutRecall(null,'units')),['Use metric units.']);
    assert.doesNotMatch(await page.evaluate(()=>currentAssistantPage().text),/metric units/);
    await page.evaluate(()=>workspaceStorage.setItem('synchronous.agentWorkflows.v1',JSON.stringify([{id:crypto.randomUUID(),name:'Log a follow-up',prompt:'Log call "Project check-in"',skill:''}])));
    await side('Agents','/agents');
    assert.equal(await button(content,'Log a follow-up').count(),0);
    await menu.click();
    await shot('agents-new');
    await menu.click();
    await shot('agents');
    for(const [name,url] of [['Skills','skills'],['Automations','automations'],['Memory','memory'],['Logs','logs']])
      await side(name,'/agents/'+url);
    const gate=Promise.withResolvers();
    await page.route(base+'/api/assistant',async route=>{await gate.promise;await route.continue()},{times:1});
    await page.evaluate(()=>{
      const other={...create('Chat','Ordinary Scout conversation',[]),assistantChat:true,content:[{id:'plain',role:'assistant',text:'Non-agent reply',at:Date.now()}]};
      save([...files,other]);
      toggleAssistant(true);
      bindChatAgent(assistantThreadId,agentTools.find(JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'))[0].id));
    });
    const prompt=page.locator('#assistant-prompt');
    await prompt.fill('Prepare a launch agenda');
    await prompt.press('Enter');
    try{
      await content.locator('.bot-row').filter({hasText:'Running'}).waitFor();
      await shot('active');
    }finally{gate.resolve();}
    await page.locator('.assistant-assistant').filter({hasText:'Draft agenda'}).waitFor();
    await content.locator('.bot-status').filter({hasText:'Running'}).waitFor({state:'hidden'});
    await button(page.locator('.assistant-slot'),'Close Scout drawer').click();
    await side('Logs','/agents/logs');
    await content.getByText('Draft agenda').first().waitFor();
    assert.equal(await content.getByText('Non-agent reply').count(),0);
    await page.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    await side('Agents','/agents');
    await button(content,'Agent list options').click();
    await page.getByRole('menuitem',{name:'Saved workflows'}).click();
    await button(page.locator('.agents-workflows'),'Run').click();
    await button(page.locator('.workspace-dialog'),'Run workflow').click();
    await page.locator('.assistant-assistant').filter({hasText:'Created call'}).waitFor();
    assert.equal(await page.evaluate(()=>crmRead().filter(r=>r.name==='Project check-in').length),1);
    await page.locator('.preview-rail [data-group="More"]').click();
    await button(panel,'Bots').click();
    await side('Logs','/agents/logs');
    await content.getByText('Completed',{exact:true}).first().waitFor();
    await side('Agents','/agents');
    await button(content,'Launch brief').click();
    await page.waitForURL(url=>url.pathname.startsWith('/agents/agent/'));
    await button(content,'More options').click();
    await page.getByRole('menuitem',{name:'Move to Trash',exact:true}).click();
    await button(page.locator('.workspace-dialog'),'Move to Trash').click();
    await path('/agents');
    await button(content,'General').waitFor();
    assert.equal(await button(content,'Launch brief').count(),0);
    await page.reload();
    await button(sidebar,'Agents').and(sidebar.locator('[aria-current=page]')).waitFor();
    await side('Skills','/agents/skills');
    await side('Agents','/agents');
    const directory=page.frameLocator('iframe.live-tab-body[data-nav-active]');
    await directory.getByText('Executive assistant',{exact:true}).waitFor();
    await button(directory,'General').click();
    await directory.getByRole('menuitem',{name:'Custom',exact:true}).click();
    await directory.getByText('No custom agents yet',{exact:true}).waitFor();
    assert.equal(await button(directory,'Log a follow-up').count(),0);
    await page.frameLocator('iframe.live-tab-body[data-nav-active]').getByRole('button',{name:'Custom',exact:true}).waitFor();
    assert.equal(await page.frameLocator('iframe.live-tab-body[data-nav-active]').getByRole('button',{name:'Launch brief',exact:true}).count(),0);
    assert.deepEqual(errors,[]);
    console.log(mode,'Agents passed, including custom agents, the Scout workflow, skill, reminder, memory, logs and refresh');
  }catch(e){
    console.error(page.url(),await sidebar.innerText().catch(()=>''),await content.innerText().catch(()=>''),await dialog.innerText().catch(()=>''));
    await shot('agents-error');
    throw e;
  }finally{await page.close();}
}
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',
    queryModel:async()=>Response.json({output:[{type:'message',content:[{type:'output_text',text:'Draft agenda'}]}]})}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try{
    for(const mode of ['light','dark'])await verify(browser,'http://127.0.0.1:'+server.address().port,mode);
  }finally{await browser.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});

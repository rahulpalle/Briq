const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {mkdir}=require('node:fs/promises');
const {chromium}=require('playwright');

async function check(browser,base,theme){
  const page=await browser.newPage({viewport:{width:1150,height:790},deviceScaleFactor:1.5,reducedMotion:'reduce'});
  const errors=[],requests=[];
  page.setDefaultTimeout(10000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(mode=>{
    localStorage.setItem('synchronous.theme',mode);
    if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
  },theme);
  const providers=['gmail','outlook'];
  const status=Object.fromEntries(providers.map(provider=>[provider,{connected:true,configured:true,
    email:provider+'@example.test',connectionId:'sample_mail_account_'+provider}]));
  const message=(id,overrides={})=>({id,subject:'Project update',preview:'The weekly roadmap is ready',
    body:'Please review the weekly roadmap',unread:true,from:'"Ortiz, Lena" <LENA@example.test>',
    to:'team@example.test',date:new Date().toISOString(),...overrides});
  const inbox={gmail:[message('older')],outlook:[]};
  const other=[message('sent')];
  await page.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
  await page.route('**/api/accounts/**',async r=>{
    const url=new URL(r.request().url()),params=url.searchParams;
    const [provider,action]=url.pathname.split('/').slice(-2);
    const list=inbox[provider] || [];
    requests.push({method:r.request().method(),action,provider,cursor:params.get('cursor')});
    if(action==='status')return r.fulfill({json:status});
    if(action==='inbox-unread')return r.fulfill({json:{unread:0}});
    if(action==='list'){
      const start=Number(params.get('cursor') || 0),items=params.get('folder')==='inbox'?list:other;
      return r.fulfill({json:{items:items.slice(start,start+2),next:items.length>start+2?String(start+2):null}});
    }
    if(action==='message')return r.fulfill({json:list.find(m=>m.id===params.get('id')) || other[0]});
    return r.fulfill({json:{}});
  });
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Criteria',exact:true});
  const rule=name=>dialog.getByLabel(name,{exact:true});
  const tagRow=name=>page.locator('.mail-tag-row').filter({has:page.getByRole('button',{name:'Actions for '+name,exact:true})});
  const actions=name=>click('Actions for '+name);
  const criteria=async name=>{await actions(name);await click('Criteria');await dialog.waitFor()};
  const save=async()=>{await click('Save criteria');await dialog.waitFor({state:'hidden'})};
  const count=async(name,n)=>tagRow(name).getByText(n+(n===1?' email':' emails'),{exact:true}).waitFor();
  const shot=async name=>{
    if(!process.env.TAG_PROOF)return;
    await page.mouse.move(0,0);
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    await page.screenshot({path:join(process.env.TAG_PROOF,name+'-'+theme+'.png'),caret:'hide',animations:'disabled'});
  };
  await page.goto(base+'/mail/tags',{waitUntil:'domcontentloaded'});
  await click('New email options');
  await page.locator('.mail-toolbar-menu:popover-open').getByRole('button',{name:'Tag',exact:true}).click();
  await page.getByPlaceholder('Tag name').fill('Work');
  await click('Create tag');
  await count('Work',0);
  await actions('Work');
  await shot('menu');
  await click('Criteria');
  await dialog.waitFor();
  assert.ok(await dialog.getByRole('button',{name:'Save criteria'}).isDisabled());
  await rule('Comparison 1').selectOption('equals');
  await rule('Value 1').fill('lena@example.test');
  await click('Add condition');
  await rule('Field 2').selectOption('subject');
  await rule('Comparison 2').selectOption('starts');
  await rule('Value 2').fill('Project');
  await click('Add condition');
  await rule('Field 3').selectOption('topic');
  await rule('Value 3').fill('roadmap');
  await rule('Value 3').blur();
  await shot('criteria');
  await page.setViewportSize({width:390,height:730});
  await shot('mobile');
  assert.ok(await dialog.evaluate(d=>d.scrollWidth<=d.clientWidth));
  await page.setViewportSize({width:1150,height:790});
  await save();
  await tagRow('Work').getByText('3 conditions').waitFor();
  // Both providers use the same ID. The first Gmail page contains no matches.
  inbox.gmail.unshift(message('one',{subject:'Personal'}),message('two',{preview:'Not a match'}),message('shared'));
  inbox.outlook.push(message('shared',{from:'lena@example.test',fromName:'Lena Ortiz',unread:false}),
    message('other',{from:'not-lena@example.test'}));
  other[0]=message('sent');
  await page.evaluate(()=>refreshMailActivity());
  await count('Work',2);
  assert.ok(requests.some(r=>r.provider==='gmail' && r.cursor==='2'));
  await shot('tags');
  await page.reload();
  await count('Work',2);
  await criteria('Work');
  assert.equal(await rule('Value 3').inputValue(),'roadmap');
  await click('Cancel');
  await click('View emails tagged Work');
  const rows=page.locator('.mailbox-row');
  await rows.nth(1).waitFor();
  assert.deepEqual(await rows.evaluateAll(nodes=>nodes.map(n=>n.dataset.provider+'/'+n.dataset.id).sort()),['gmail/shared','outlook/shared']);
  const row=page.locator('.mail-list-item').filter({has:page.locator('.mailbox-row[data-provider="gmail"]')});
  await row.getByRole('button',{name:'More email actions'}).click();
  await row.getByRole('button',{name:'Tag',exact:true}).click();
  await row.getByText('Work',{exact:true}).click();
  await click('Back to tags');
  await count('Work',1);
  await actions('Work');
  await click('Edit tag');
  await page.getByPlaceholder('Tag name').fill('Team');
  await click('Save changes');
  await page.reload();
  await count('Team',1);
  await criteria('Team');
  assert.equal(await rule('Value 1').inputValue(),'lena@example.test');
  await click('Remove condition 2');
  await rule('Field 2').selectOption('recipient');
  await rule('Value 2').fill('finance@example.test');
  await rule('Match conditions').selectOption('any');
  await save();
  inbox.gmail.unshift(message('recipient',{from:'Morgan',to:'Finance <FINANCE@example.test>'}));
  await page.goto(base+'/mail');
  await page.locator('.mail-list-item:has(.mailbox-row[data-id="recipient"]) .mail-inbox-tags').waitFor();
  // New deliveries are tagged in an already open inbox, without navigation.
  assert.ok(await page.evaluate(()=>window.showNotificationTarget({type:'Email',folder:'inbox'})));
  const tab=page.frameLocator('iframe.live-tab-body[data-nav-active]');
  await tab.locator('.mailbox-row[data-id="recipient"]').waitFor();
  await page.evaluate(()=>Promise.all([...mailSession.boxes.values()].map(box=>box.tagScan)));
  inbox.gmail.unshift(message('live'),message('draft',{draftId:'draft'}));
  await page.evaluate(async()=>{
    for(const box of mailSession.boxes.values())box.tagChecked=0;
    await refreshMailActivity();
  });
  await tab.locator('.mail-list-item:has(.mailbox-row[data-id="live"]) .mail-inbox-tags').waitFor();
  await page.evaluate(async()=>{
    const account=mailSession.accounts.find(a=>a.provider==='gmail');
    await mailPage(account,'sent','','');
  });
  await page.goto(base+'/mail/tags');
  await count('Team',3);
  await criteria('Team');
  await click('Remove condition 2');
  await click('Remove condition 1');
  await click('Remove criteria');
  inbox.gmail.unshift(message('after'));
  await page.reload();
  await count('Team',3);
  await criteria('Team');
  assert.equal(await rule('Value 1').inputValue(),'');
  await rule('Value 1').fill('Lena');
  await save();
  await actions('Team');
  await click('Delete tag');
  await click('Delete tag');
  await tagRow('Team').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>mailTagStorage.getItem('briq.mail.tagCriteria.Team')),null);
  assert.ok(requests.every(r=>r.method==='GET'));
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(theme,'Mail criteria passed');
}

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    if(process.env.TAG_PROOF)await mkdir(process.env.TAG_PROOF,{recursive:true});
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    for(const theme of ['dark','light'])await check(browser,'http://127.0.0.1:'+server.address().port,theme);
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});

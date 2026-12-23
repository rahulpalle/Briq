const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');

async function verify(browser,base,colorScheme){
  const page=await browser.newPage({colorScheme,viewport:{width:1140,height:760}});
  page.setDefaultTimeout(5000);
  const errors=[],requests=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  const provider=colorScheme==='dark'?'gmail':'outlook';
  const connectionId='test_mail_account_123';
  const message={id:'sample1',subject:'Product roadmap review',from:'Alex <alex@example.test>',to:'me@example.test',
    body:'Can we review the updated roadmap on Friday?',date:new Date().toISOString(),unread:false,starred:false};
  let archived=false,deleted=false;
  await page.route('https://**/*',r=>r.abort());
  await page.route('**/api/accounts/**',r=>{
    const req=r.request(),url=new URL(req.url()),action=url.pathname.split('/').pop();
    const status={gmail:{connected:false,configured:false},outlook:{connected:false,configured:false},
      [provider]:{connected:true,configured:true,email:message.to,connectionId}};
    if(req.method()==='POST'){
      const data=req.postDataJSON();
      requests.push([action,data]);
      if(action==='archive')archived=!data.undo;
      if(action==='trash')deleted=true;
      if(action==='star')message.starred=data.starred;
      if(action==='mark')message.unread=data.unread;
    }
    return r.fulfill({json:{status,list:{items:archived||deleted?[]:[message]},message,archive:{id:message.id}}[action]||{}});
  });
  await page.goto(base+'/mail');
  await page.evaluate(mode=>window.synchronousTheme.set(mode),colorScheme);
  const row=page.locator('.mailbox-row[data-id=sample1]');
  const more=page.locator('.comm-reader-actions .mail-reader-more');
  const menu=page.locator('.comm-reader-actions :popover-open');
  const dialog=page.locator('#file-action-dialog');
  const choose=async name=>{
    if(!await menu.isVisible())await more.click();
    await menu.getByRole('button',{name,exact:true}).click();
  };
  await row.click();
  await more.click();
  assert.deepEqual(await menu.locator('button').allTextContents(),['Pin','Star','Archive','Create event','Add to tasks','Snooze','Add tag','Delete','Mark as unread']);
  assert.equal(await menu.locator('small').count(),0);
  if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'.png'});
  await choose('Pin');
  await choose('Unpin');
  await choose('Star');
  await choose('Unstar');
  await choose('Create event');
  await dialog.waitFor();
  assert.equal(await dialog.locator('form input').first().inputValue(),message.subject);
  await dialog.locator('form .primary').first().click();
  await dialog.waitFor({state:'hidden'});
  assert.ok(await page.evaluate(()=>workspaceRecords.some(r=>r.type==='event' && r.title==='Product roadmap review')));
  await page.goto(base+'/mail');
  await row.click();
  const toolbar=page.locator('.comm-reader-actions .mail-message-actions');
  await toolbar.waitFor();
  await page.evaluate(()=>{
    document.documentElement.classList.add('pref-ui');
    document.documentElement.style.setProperty('--pref-ui','14px');
  });
  for(const width of [1140,450,320,260]){
    await page.setViewportSize({width,height:760});
    await page.mouse.move(0,0);
    const header=page.locator('.comm-reader-actions');
    if(process.env.SHOTS)await header.screenshot({path:process.env.SHOTS+'/'+colorScheme+width+'.png'});
    assert.equal(await toolbar.locator('.mail-action-label:visible').count(),width>620?3:0);
    if(width>620)continue;
    const to=await header.locator('.mail-address-trigger').boundingBox();
    for(const action of await toolbar.locator(':scope > button').all()){
      const rect=await action.boundingBox();
      assert.ok(Math.abs(rect.y+rect.height/2-to.y-to.height/2)<1);
      assert.equal(await action.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
      const icon=await action.locator('svg').boundingBox();
      assert.ok(icon.width>=14 && Math.abs(icon.x+icon.width/2-rect.x-rect.width/2)<1);
      assert.ok(rect.x+rect.width<=width);
      assert.ok(to.x+to.width<=rect.x);
    }
  }
  await page.setViewportSize({width:1140,height:760});
  assert.deepEqual((await toolbar.locator(':scope > button').allTextContents()).slice(0,3),['Add tag','Reply','Forward']);
  await toolbar.getByRole('button',{name:'Add tag',exact:true}).click();
  await dialog.getByPlaceholder('Tag name').fill('Planning');
  await dialog.getByRole('button',{name:'Add tag'}).click();
  const chip=page.getByRole('button',{name:'Remove tag Planning'});
  await chip.waitFor();
  await page.reload();
  await chip.click();
  await page.clock.install();
  await choose('Snooze');
  await dialog.getByRole('button',{name:'Snooze'}).click();
  await row.waitFor({state:'hidden'});
  await page.locator('.mail-undo button').click();
  await row.click();
  await choose('Snooze');
  await dialog.getByRole('button',{name:'Snooze'}).click();
  await row.waitFor({state:'hidden'});
  await page.clock.fastForward(3601000);
  await row.waitFor();
  assert.equal(await page.locator('.mail-undo').count(),0);
  await row.click();
  await choose('Archive');
  await page.locator('.mail-undo button').click();
  await row.click();
  await choose('Mark as unread');
  await page.locator('.mailbox-row.unread-message').waitFor();
  await row.click();
  await choose('Add to tasks');
  assert.equal(await dialog.locator('input').first().inputValue(),message.subject);
  await dialog.getByRole('button',{name:'Create task'}).click();
  await page.waitForURL('**/tasks');
  assert.ok(await page.evaluate(()=>files.some(f=>f.tasks?.some(t=>t.source?.id==='sample1'))));
  await page.goto(base+'/mail');
  await row.click();
  await choose('Delete');
  await page.waitForFunction(()=>!document.querySelector('.mailbox-row') && !document.querySelector('.comm-reader-actions'));
  assert.equal(deleted,true);
  assert.equal(archived,false);
  assert.deepEqual(requests.map(([action])=>action),['star','star','archive','archive','mark','mark','trash']);
  for(const [,data] of requests){assert.equal(data.id,message.id);assert.equal(data.connectionId,connectionId);}
  assert.deepEqual(errors,[]);
  console.log(colorScheme,provider,'reader menu passed');
  await page.close();
}
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    for(const mode of ['dark','light'])await verify(browser,'http://127.0.0.1:'+server.address().port,mode);
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

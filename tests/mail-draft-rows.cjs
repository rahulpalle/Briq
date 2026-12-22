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
  const items=['Morgan Lee','Alex Rivera','Sam Chen'].map((name,i)=>({
    ...message,id:'cloud'+i,draftId:'draft'+i,to:name+' <person@example.test>',
    subject:['Project timeline','Design feedback','Quarterly review'][i],
    body:['Can we move the review to Friday?','Thanks for sharing the latest designs.','Here are the highlights from this quarter.'][i],
    date:new Date(Date.now()-(i+1)*3600000).toISOString()
  }));
  await page.route('https://**/*',r=>r.abort());
  await page.route('**/api/accounts/**',r=>{
    const req=r.request(),url=new URL(req.url()),action=url.pathname.split('/').pop();
    const status={gmail:{connected:false,configured:false},outlook:{connected:false,configured:false},
      [provider]:{connected:true,configured:true,email:message.to,connectionId}};
    requests.push(action);
    return r.fulfill({json:{status,list:{items},message:items[0]}[action]||{}});
  });
  await page.goto(base+'/mail');
  await page.evaluate(async({colorScheme,connectionId,provider})=>{
    window.synchronousTheme.set(colorScheme);
    await saveMailRecovery(connectionId,{id:'local1',updated:Date.now(),to:'Jamie Park <jamie@example.test>',
      subject:'Weekly recap',body:'Sharing the notes from our team meeting.',attachments:[]});
    await saveMailRecovery(connectionId,{id:'local2',updated:Date.now()-60000,to:'',subject:'',body:'',attachments:[]});
    workspaceRecords.push({id:'record1',type:'draft',draftUpdatedAt:new Date(Date.now()-86400000).toISOString(),title:'Planning notes',recipient:'Taylor',body:'Sharing an outline for next week.'});
  },{colorScheme,connectionId,provider});
  await page.locator('.preview-context').getByRole('button',{name:'Drafts',exact:true}).click();
  const rows=page.locator('.mail-list-item');
  await rows.nth(5).waitFor();
  assert.equal(await rows.count(),6);
  assert.equal(await rows.locator('time[datetime]').count(),6);
  assert.equal(await rows.locator('.mail-row-actions button').count(),6);
  assert.equal(await page.getByText('Drafts on this device').count(),0);
  await page.mouse.move(1,1);
  await page.waitForTimeout(300);
  if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'.png',clip:{x:0,y:0,width:1140,height:420}});
  await rows.first().locator('.mail-row-actions button').click();
  await page.getByRole('button',{name:'Discard',exact:true}).waitFor();
  await page.keyboard.press('Escape');
  await rows.first().locator('.mailbox-row').click();
  await page.locator('#file-action-dialog:visible').waitFor();
  assert((await page.locator('input:visible').evaluateAll(inputs=>inputs.map(input=>input.value))).includes('Weekly recap'));
  assert(!requests.includes('send'));
  assert.deepEqual(errors,[]);
  console.log(colorScheme,'passed');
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

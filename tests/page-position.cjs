const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium} = require('playwright');

async function verify(browser, base, mode) {
  const page = await browser.newPage({colorScheme:mode, viewport:{width:1280,height:840}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  await page.route('https://**/*', route => route.abort());
  const rail = name => page.locator('.preview-rail [data-group="'+name+'"]').first().click();
  const back = page.locator('.home-tab-navigation button:first-child');
  const forward = page.locator('.home-tab-navigation button:last-child');
  await page.addInitScript(value=>window===top && localStorage.setItem('synchronous.theme',value),mode);

  const frame=page.frameLocator('iframe.live-tab-body[data-nav-active]');
  const input=frame.locator('#search');
  const check=async path=>page.waitForURL(base+path);
  const prev=async path=>{await back.click();await check(path)};
  const next=async path=>{await forward.click();await check(path)};
  await page.goto(base+'/home');
  await frame.locator('.hub-customize').waitFor();
  await frame.locator('#search-toggle').evaluate(el=>el.click());
  for(const value of ['weekly','team']){
    await input.fill(value);
    await input.press('Enter');
    await check('/home?submitted=1&q='+value);
  }
  await rail('Meetings');
  await page.getByRole('button',{name:'Upcoming',exact:true}).click();
  await page.getByRole('button',{name:'Past',exact:true}).click();
  await frame.locator('.call-hub').evaluate(el=>el.navigation.period('recordings'));
  await rail('Messages');
  await check('/messages');
  for(const label of ['No saved recordings.','No past meetings','No upcoming meetings','No meetings yet']){
    await prev('/meetings');
    await frame.getByText(label,{exact:true}).waitFor();
  }
  for(const value of ['team','weekly','']){
    await prev('/home'+(value?'?submitted=1&q='+value:''));
    assert.equal(await input.inputValue(),value);
  }
  await next('/home?submitted=1&q=weekly');
  assert.equal(await input.inputValue(),'weekly');
  await page.locator('#assistant-new').click({modifiers:['Shift']});
  await check('/chat/new');
  await rail('Mail');
  await check('/mail');
  await page.locator('.launcher-tab').first().click();
  await check('/home?submitted=1&q=weekly');
  await next('/home?submitted=1&q=team');
  assert.equal(await input.inputValue(),'team');
  console.log(mode,'queries, meetings and tab switching passed');
  await page.goto(base+'/folder/sample-0');
  await rail('Mail');
  await page.evaluate(()=>openMailFolder('sent'));
  await check('/mail/sent');
  await rail('Messages');
  await prev('/mail/sent');
  await prev('/mail');
  await prev('/folder/sample-0');
  await next('/mail');
  await next('/mail/sent');
  console.log(mode,'mail and workspace folders passed');
  await rail('Calendar');
  await page.waitForURL(base+'/calendar/**');
  const firstDate=page.url();
  await page.getByRole('button',{name:'Next period',exact:true}).click();
  await page.waitForFunction(first=>location.href!==first,firstDate);
  const secondDate=page.url();
  await rail('Meetings');
  await prev(secondDate.slice(base.length));
  await prev(firstDate.slice(base.length));
  await next(secondDate.slice(base.length));
  console.log(mode,'calendar dates passed');
  const fixture=await browser.newPage();
  await fixture.setContent('<p style="break-after:page">One</p><p>Two</p>');
  const pdf=await fixture.pdf();
  await fixture.close();
  const id=await page.evaluate(async bytes=>{
    const blob=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
    const file=create('PDF','Two pages',{annotations:[]});
    return (await commitOfficeBlob({...file,officeExtension:'pdf'},undefined,blob)).id;
  },Array.from(pdf));
  const file='/file/'+id;
  await page.goto(base+file);
  await page.getByRole('button',{name:'Next page',exact:true}).click();
  await check(file+'/page/2');
  await rail('Meetings');
  await prev(file+'/page/2');
  const number=page.getByLabel('Page number',{exact:true});
  await page.waitForFunction(()=>document.querySelector('.pdf-reader input[type=number]')?.value==='2');
  await prev(file);
  assert.equal(await number.inputValue(),'1');
  await next(file+'/page/2');
  assert.equal(await number.inputValue(),'2');
  console.log(mode,'PDF pages passed');
  await page.addInitScript(()=>window.synchronousStaticPreview=true);
  const room={id:'room1',name:'Navigation test',members:['alex','sam'],kind:'direct',updated:1234};
  await page.route('**/api/collab?*',route=>{
    const action=new URL(route.request().url()).searchParams.get('action');
    const replies={bootstrap:{user:'alex',name:'alex',rooms:[room]},session:{user:'alex',name:'alex'},inbox:{rooms:[room]},history:{room,items:[],since:0,typing:[],people:{}},directory:{members:[{id:'sam',name:room.name},{id:'alex',name:'alex'}]},channels:{channels:[]},presence:{ok:true},read:{ok:true}};
    return route.fulfill({json:replies[action] || {}});
  });
  await page.goto(base+'/messages');
  await page.locator('.message-list-entry').getByRole('button',{name:room.name,exact:true}).click();
  const heading=page.locator('.slack-header h2');
  await heading.waitFor();
  await rail('Meetings');
  await prev('/messages');
  await heading.waitFor();
  assert.equal(await heading.innerText(),room.name);
  console.log(mode,'conversation restoration passed');
  assert.deepEqual(errors,[]);
  await page.close();
}

(async()=>{
  const {createWorkspaceHandler} = await import('../server.mjs');
  const server = createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    for(const mode of ['light','dark']) await verify(browser,'http://127.0.0.1:'+server.address().port,mode);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

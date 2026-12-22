const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium} = require('playwright');

async function verify(browser,base,mode,width){
  const page=await browser.newPage({colorScheme:mode,viewport:{width,height:820}});
  const errors=[];
  page.on('pageerror',error=>{console.error(error.message);errors.push(error.message)});
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(30000);
  await page.route('https://**/*',route=>route.abort());
  await page.addInitScript(value=>window===top && localStorage.setItem('synchronous.theme',value),mode);
  await page.route('**/api/calendars/status',r=>r.fulfill({json:{google:{connected:true},microsoft:{connected:true}}}));
  await page.route('**/api/calendars/*/events?*',r=>{
    const google=r.request().url().includes('/google/');
    const day=google?'22':'23';
    return r.fulfill({json:{events:[{id:'sync',title:google?'Google sync':'Outlook sync',start:'2026-12-'+day+'T10:00:00',end:'2026-12-'+day+'T11:00:00',allDay:false}]}});
  });
  await page.goto(base+'/calendar/timeGridWeek/2026-12-21',{waitUntil:'domcontentloaded'});
  const grid=page.locator('.calendar-grid.fc:visible');
  await grid.waitFor();
  await grid.evaluate(()=>calendarState.instance.addEvent({title:'Local sync',start:'2026-12-21T10:00',end:'2026-12-21T11:00'}));
  for(const title of ['Google sync','Outlook sync','Local sync']){
    const event=grid.locator('.fc-event').filter({hasText:title});
    await event.scrollIntoViewIfNeeded();
    assert.equal(await event.evaluate(e=>getComputedStyle(e).backgroundColor),mode==='light'?'rgb(231, 231, 231)':'rgb(53, 53, 53)');
  }
  const local=grid.locator('.fc-event').filter({hasText:'Local sync'});
  await local.evaluate(el=>el.scrollIntoView({block:'center'}));
  const {x,y,width:w}=await local.boundingBox();
  if(process.env.SCREENSHOTS)await page.screenshot({clip:{x:x-10,y:y-35,width:w*3+40,height:140},path:process.env.SCREENSHOTS+'/'+mode+'-events.png'});
  assert.deepEqual(errors,[]);
  console.log(mode,'calendar colors verified');
  await page.close();
}

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:'',geminiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const base='http://127.0.0.1:'+server.address().port;
    await verify(browser,base,'light',1780);
    await verify(browser,base,'dark',1780);
  }finally{
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

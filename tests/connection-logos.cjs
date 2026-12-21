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
  await page.goto(base+'/browser',{waitUntil:'domcontentloaded',timeout:90000});
  const active='iframe.live-tab-body[data-nav-active][data-browser-view]';
  const frame=page.locator(active);
  const search=page.frameLocator(active).locator('#search');
  await frame.waitFor();
  const home=page.frameLocator(active);
  await search.waitFor();
  for(const [name,domain] of [['Google Calendar','calendar.google.com'],['Dropbox','dropbox.com'],['Notion','notion.so'],['Gmail','mail.google.com']]){
    await home.locator('body').evaluate((_,[name,domain])=>{
      const app=pluginApps.find(a=>a.name===name);
      showAppConfirmation('Connect '+name,name,app?pluginLogo(app):workspaceAppIcons[domain],()=>{});
    },[name,domain]);
    const dialog=home.locator('#file-action-dialog');
    await dialog.locator('.mailbox-brand-pair img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
    assert.equal(await dialog.locator('.mailbox-logo-tile').count(),2);
    assert.equal(await dialog.locator('.primary').evaluate(el=>getComputedStyle(el).outlineStyle),'none');
    const brand=dialog.locator('.mailbox-brand-pair img[alt="Briq"]');
    if(mode==='light')assert.equal(await brand.evaluate(img=>getComputedStyle(img).backgroundColor),'rgba(0, 0, 0, 0)');
    if(process.env.SCREENSHOTS)await dialog.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-'+name+'.png'});
    await dialog.evaluate(d=>d.close());
  }
  assert.deepEqual(errors,[]);
  console.log(mode,'connection dialogs verified');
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
    await verify(browser,base,'light',1160);
    await verify(browser,base,'dark',1160);
  }finally{
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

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
  await home.locator('.workspace-hub:visible').waitFor();
  assert.equal(await home.locator('.browser-tiles,.browser-launcher,.browser-brand').count(),0);
  const icon=page.locator('.launcher-tab[aria-current] .workspace-tab-icon');
  await icon.waitFor();
  assert.equal(await icon.getAttribute('data-type'),'Search');
  await home.locator('.hub-customize').press('Control+k');
  await search.fill('weekly');
  await search.press('Enter');
  await home.locator('.submitted-search:visible').waitFor();
  assert.equal(await home.locator('.browser-tiles,.browser-launcher,.browser-brand').count(),0);
  await search.press('Escape');
  await home.locator('.workspace-hub:visible').waitFor();
  assert.deepEqual(errors,[]);
  console.log(mode,'legacy browser route opens dashboard and keeps search available');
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
    await verify(browser,base,'dark',720);
  }finally{
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

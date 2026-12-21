const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium} = require('playwright');

async function verify(browser,base,mode,width){
  const page=await browser.newPage({colorScheme:mode,viewport:{width,height:820}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(7000);
  page.setDefaultNavigationTimeout(30000);
  await page.route('https://**/*',route=>route.abort());
  await page.addInitScript(value=>window===top && localStorage.setItem('synchronous.theme',value),mode);
  await page.goto(base+'/browser');
  const active='iframe.live-tab-body[data-nav-active][data-browser-view]';
  const frame=page.locator(active);
  const search=page.frameLocator(active).locator('#search');
  const current=page.locator('.launcher-tabs .closable-tab:has(.launcher-tab[aria-current])');
  const close=async()=>{
    await current.hover();
    await current.locator('.tab-dismiss').click();
  };
  await frame.waitFor();
  const original=await frame.elementHandle();
  const title=page.locator('#contextual-browser h2').first();
  await search.fill('Keep this search');
  const url=page.url();
  const loads=[];
  page.on('request',request=>{if(request.isNavigationRequest())loads.push(request.url())});
  for(let i=0;i<2;i++){
    if(i===1 && width>760)await page.locator('#contextual-browser [title="Collapse sidebar"]').click();
    const sidebar=await page.locator('#contextual-browser').boundingBox();
    await close();
    assert.ok(await original.evaluate(el=>el.isConnected && !el.hidden),'Closing the last Browser must preserve its live page');
    assert.equal(await title.textContent(),'Browse');
    assert.deepEqual(await page.locator('#contextual-browser').boundingBox(),sidebar);
    assert.equal(await search.inputValue(),'Keep this search');
    assert.equal(page.url(),url);
    assert.deepEqual(loads,[]);
    if(process.env.SCREENSHOTS && i===0)await page.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'.png'});
  }
  await page.locator('#assistant-new').click();
  await page.frameLocator('iframe.live-tab-body').nth(1).locator('#search').waitFor();
  await close();
  assert.equal(await page.locator('.launcher-tabs .closable-tab').count(),1);
  assert.equal(await search.inputValue(),'Keep this search');
  const back=page.locator('.home-tab-navigation button:first-child');
  const forward=page.locator('.home-tab-navigation button:last-child');
  await search.press('Enter');
  const plugins=page.frameLocator(active).locator('.search-categories').getByText('Plugins',{exact:true});
  await plugins.click();
  await back.click();
  const category=page.frameLocator(active).locator('.search-categories [aria-pressed=true]');
  assert.equal(await category.innerText(),'All');
  await close();
  await forward.click();
  assert.equal(await category.innerText(),'Plugins');

  // A launcher can also host other apps. Closing those still opens a fresh Browser.
  await page.locator('.preview-rail [data-group="Calendar"]').first().click();
  await page.waitForURL(url=>url.pathname.startsWith('/calendar'));
  await frame.waitFor({state:'detached'});
  await close();
  await page.waitForURL(base+'/browser');
  assert.equal(await search.inputValue(),'');
  assert.equal(await original.evaluate(el=>el.isConnected),false);
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(mode,width,'last Browser stays live and extra Browser closes');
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

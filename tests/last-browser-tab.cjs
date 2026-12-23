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
  const current=page.locator('.launcher-tabs .closable-tab:has(.launcher-tab[aria-current])');
  const close=async()=>{
    await current.hover();
    await current.locator('.tab-dismiss').click();
  };
  await frame.waitFor();
  const home=page.frameLocator(active);
  const tiles=home.locator('.browser-tiles button');
  await search.waitFor();
  assert.equal(await tiles.count(),10);
  await home.locator('.browser-tiles img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
  const proof=async name=>{
    if(process.env.SCREENSHOTS)await page.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-'+name+'.png',animations:'disabled'});
  };
  await proof('home');
  const bounds=await home.locator('.browser-brand').evaluate(brand=>{
    const text=document.createRange();
    text.selectNodeContents(brand);
    const word=text.getBoundingClientRect();
    const field=brand.nextElementSibling.getBoundingClientRect();
    const top=brand.closest('.tab-search-page').getBoundingClientRect().top;
    return {offsetX:word.x+word.width/2-(field.x+field.width/2),offsetY:word.y+word.height/2-(top+field.top)/2};
  });
  console.log(mode,bounds);
  assert.ok(Math.abs(bounds.offsetX)<2 && Math.abs(bounds.offsetY)<3);
  for(const label of ['search','create']){
    const trigger=home.getByLabel('More '+label+' options');
    await trigger.click();
    const options=home.locator('.browser-options:visible select');
    await options.first().waitFor();
    assert.equal(await options.count(),5);
    const first=label==='search'?'Gmail':'Chat';
    const replacement=label==='search'?'Google Sheets':'Drawings';
    const tile=tiles.nth(label==='search'?0:5);
    assert.equal(await tile.innerText(),first);
    await proof(label);
    await options.first().selectOption(replacement);
    assert.equal(await tile.innerText(),replacement);
    await trigger.click();
    if(label==='search'){
      for(const size of [width,440]){
        await page.setViewportSize({width:size,height:820});
        await home.locator('.browser-tiles img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
        await proof('aligned-'+size);
        const failures=await tiles.evaluateAll(buttons=>buttons.filter(button=>{
          const tile=button.getBoundingClientRect(),icon=button.firstElementChild.getBoundingClientRect();
          const range=document.createRange();
          range.selectNodeContents(button.lastChild);
          const text=range.getBoundingClientRect();
          return range.getClientRects().length!==1 || text.width>tile.width ||
            [icon,text].some(r=>Math.abs(r.x+r.width/2-tile.x-tile.width/2)>1) ||
            Math.abs((icon.top+text.bottom)/2-tile.y-tile.height/2)>2;
        }).map(button=>button.innerText));
        assert.deepEqual(failures,[]);
      }
      await page.setViewportSize({width,height:820});
    }
    await trigger.click();
    assert.equal(await options.first().inputValue(),replacement);
    await home.getByRole('button',{name:'Restore defaults'}).click();
    assert.equal(await tile.innerText(),first);
    await trigger.press('Escape');
    assert.equal(await options.count(),0);
  }
  const original=await frame.elementHandle();
  const title=page.locator('#contextual-browser h2').first();
  await search.fill('Keep this search');
  const url=page.url();
  const loads=[];
  page.on('request',request=>{if(request.isNavigationRequest())loads.push(request.url())});
  for(let i=0;i<2;i++){
    if(i===1){
      const reopen=page.locator('.global-tab-bar .preview-sections');
      const collapse=page.locator('#contextual-browser [title="Collapse sidebar"]');
      if(width>760)await collapse.click();
      await reopen.click();
      await collapse.click();
      await reopen.waitFor();
      assert.equal(await reopen.getAttribute('aria-expanded'),'false');
      await page.locator('#contextual-browser').waitFor({state:'hidden'});
    }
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
  await page.locator('#assistant-new').click({modifiers:['Shift']});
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

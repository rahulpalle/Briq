const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  const errors=[];
  try{
    browser=await chromium.launch({channel:'chrome'});
    for(const theme of ['light','dark']){
      const page=await browser.newPage({viewport:{width:990,height:762},deviceScaleFactor:2});
      page.setDefaultTimeout(16000);
      page.on('pageerror',e=>errors.push(e.stack));
      await page.route('https://**/*',r=>r.abort());
      await page.addInitScript(mode=>{
        if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
        if(window===top)localStorage.setItem('synchronous.theme',mode);
      },theme);
      await page.goto(origin+'/home',{waitUntil:'domcontentloaded',timeout:45000});
      await page.waitForFunction(()=>[document,...Array.from(document.querySelectorAll('iframe.live-tab-body[data-nav-active]'),f=>f.contentDocument)]
        .some(doc=>doc?.querySelector('.workspace-hub .hub-customize')?.getClientRects().length));
      const doc=await page.locator('.workspace-hub:visible').count()?page:page.frameLocator('iframe.live-tab-body[data-nav-active]');
      const home=doc.locator('.workspace-hub'),toggle=home.getByRole('button',{name:'Search Home',exact:true});
      const input=home.getByRole('searchbox'),bar=home.locator('.page-search-row');
      const cards=home.locator('.hub-card:visible');
      const count=await cards.count();
      const tabs=page.locator('.global-tab-bar .workspace-tab-icon:visible');
      const before=await tabs.count();
      assert.ok(count>=2);
      assert.ok(await bar.isHidden());
      await toggle.click();
      await input.waitFor();
      assert.ok(await input.evaluate(el=>el===document.activeElement));
      assert.equal(await toggle.getAttribute('aria-expanded'),'true');
      const box=await bar.boundingBox(),head=await home.locator('.hub-head').boundingBox();
      assert.ok(box.y>=head.y+head.height-1 && box.y+box.height<=(await cards.first().boundingBox()).y);
      assert.equal(await bar.evaluate(el=>getComputedStyle(el).backgroundColor),
        await home.locator('.hub-customize').evaluate(el=>getComputedStyle(el).backgroundColor));
      if(process.env.PROOF){
        await page.mouse.move(0,0);
        await input.evaluate(()=>document.fonts.ready.then(()=>true));
        await page.screenshot({path:join(process.env.PROOF,'home-'+theme+'.png'),animations:'disabled',caret:'hide',
          clip:{x:head.x-12,y:head.y,width:head.width+24,height:Math.ceil((await cards.first().boundingBox()).y-head.y)+82}});
      }
      await home.evaluate(el=>{el.parentElement.scrollTop=200;});
      assert.equal((await bar.boundingBox()).y,box.y);
      await input.fill('Notion');
      assert.equal(await cards.locator('.hub-title').innerText(),'Plugins');
      await input.fill('mEeTiNgS');
      assert.equal(await cards.count(),1);
      assert.equal(await cards.locator('.hub-title').innerText(),'Meetings');
      await input.fill('no-such-widget-123');
      await home.getByText('No matches on Home').waitFor();
      await input.press('Escape');
      assert.ok(await bar.isHidden());
      assert.equal(await cards.count(),count);
      await toggle.click();
      assert.equal(await input.inputValue(),'');
      await input.fill('Meetings');
      await toggle.click();
      assert.ok(await bar.isHidden());
      assert.equal(await cards.count(),count);
      assert.equal(page.url(),origin+'/home');
      assert.equal(await tabs.count(),before);
      assert.ok(await doc.locator('#search-box').isHidden());
      assert.deepEqual(errors,[]);
      console.log(theme,'Home inline search, theme, filter, clearing and tab passed');
      await page.close();
    }
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

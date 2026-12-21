const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const base='http://127.0.0.1:'+server.address().port;
    for(const route of ['/browser','/','/mail','/chat/new','/settings']){
      const page=await browser.newPage({viewport:{width:1340,height:830}});
      page.setDefaultTimeout(4500);
      page.setDefaultNavigationTimeout(20000);
      await page.route('https://**/*',r=>r.abort());
      await page.goto(base+route);
      const tabs=page.locator('.home-chat-controls :is(.assistant-tab>[role=tab],.closable-tab>button:first-child,.empty-chat-tab):visible');
      const oneTab=async()=>{
        await tabs.first().waitFor();
        assert.equal(await tabs.count(),1,route+' '+page.url());
      };
      if(route==='/')await page.waitForURL(base+'/browser');
      await oneTab();
      if(route==='/chat/new')await page.locator('#assistant-prompt').fill('Keep this draft');
      if(route!='/settings'){
        await page.locator('#sidebar-profile').click();
        await page.getByRole('button',{name:'Settings',exact:true}).first().click();
      }
      const settings=page.locator('#settings-dialog');
      const checkSelection=async inSettings=>{
        const current=page.locator(':is(.preview-rail button,#sidebar-profile)[aria-current="page"]');
        assert.equal(await current.count(),1,route);
        assert.equal(await current.evaluate(el=>el.id==='sidebar-profile'),inSettings,route);
      };
      await settings.waitFor();
      await checkSelection(true);
      await settings.locator('#settings-profile').waitFor();
      assert.equal(await page.locator('#settings-tab-profile').getAttribute('aria-selected'),'true');
      await page.locator('#settings-tab-appearance').click();
      const more=page.locator('.preview-rail [data-group="More"]');
      const menu=page.locator('#rail-flyout[data-section="More"]');
      const checkAppearance=async()=>{
        assert.equal(page.url(),base+'/settings');
        assert.ok(await settings.evaluate(dialog=>dialog.open));
        assert.ok(await settings.locator('#settings-appearance').isVisible());
        await oneTab();
      };
      await more.click();
      await menu.waitFor();
      await page.mouse.move(820,180);
      await checkAppearance();
      assert.equal(await more.getAttribute('aria-current'),'page');
      assert.equal(await page.locator('#sidebar-profile').getAttribute('aria-current'),null);
      await page.keyboard.press('Escape');
      await menu.waitFor({state:'hidden'});
      await checkAppearance();
      await checkSelection(true);
      const panels=settings.locator('.settings-panels');
      const expanded=await panels.boundingBox();
      await page.locator('#contextual-browser [title="Collapse sidebar"]').click();
      await page.locator('.global-tab-bar .preview-sections').waitFor();
      await page.locator('.pref-nav').waitFor({state:'hidden'});
      assert.ok((await panels.boundingBox()).width>expanded.width);
      assert.ok(await settings.locator('#settings-appearance').isVisible());
      await more.click();
      await menu.getByRole('button',{name:'Customize sidebar'}).click();
      await page.getByRole('button',{name:'Close sidebar customizer'}).click();
      await checkAppearance();
      await checkSelection(true);
      assert.ok(await page.locator('.global-tab-bar .preview-sections').isVisible());
      await page.locator('.global-tab-bar .preview-sections').click();
      await page.locator('#contextual-browser #settings-tab-appearance[aria-selected=true]').waitFor();
      assert.ok(await settings.locator('#settings-appearance').isVisible());
      await page.locator('.home-chat-controls [data-workspace-selected]').click();
      await page.evaluate(()=>render());
      await page.waitForTimeout(250);
      assert.equal(page.url(),base+'/settings');
      assert.ok(await settings.isVisible());
      await oneTab();
      const back=page.locator('.home-tab-navigation button:first-child');
      const forward=page.locator('.home-tab-navigation button:last-child');
      await back.click();
      await settings.waitFor({state:'hidden'});
      await checkSelection(false);
      await oneTab();
      if(route==='/chat/new')assert.equal(await page.locator('#assistant-prompt').inputValue(),'Keep this draft');
      else assert.equal(page.url(),base+(route==='/mail'?'/mail':'/browser'));
      await forward.click();
      await settings.waitFor();
      await checkSelection(true);
      await checkAppearance();
      await page.locator('.preview-rail [data-group="Calendar"]').first().click();
      await page.waitForURL(base+'/calendar/**');
      await checkSelection(false);
      await back.click();
      await settings.waitFor();
      await oneTab();
      await page.reload();
      await settings.waitFor();
      await page.waitForTimeout(400);
      await checkSelection(true);
      await oneTab();
      console.log(route,'passed');
      await page.close();
    }
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});

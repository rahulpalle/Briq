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
      await settings.waitFor();
      await page.locator('#settings-tab-appearance').click();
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
      await oneTab();
      if(route==='/chat/new')assert.equal(await page.locator('#assistant-prompt').inputValue(),'Keep this draft');
      else assert.equal(page.url(),base+(route==='/mail'?'/mail':'/browser'));
      await forward.click();
      await settings.waitFor();
      await page.locator('.preview-rail [data-group="Calendar"]').first().click();
      await page.waitForURL(base+'/calendar/**');
      await back.click();
      await settings.waitFor();
      await oneTab();
      await page.reload();
      await settings.waitFor();
      await page.waitForTimeout(400);
      await oneTab();
      console.log(route,'passed');
      await page.close();
    }
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});

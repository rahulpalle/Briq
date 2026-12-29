const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

async function verify(browser,base,theme){
  const page=await browser.newPage({viewport:{width:1240,height:820}});
  const errors=[];
  page.on('pageerror',error=>{console.error(error.stack);errors.push(error.message)});
  page.setDefaultTimeout(30000);
  await page.route('https://**/*',r=>r.abort());
  await page.addInitScript(t=>{if(window===top)localStorage.setItem('synchronous.theme',t)},theme);
  const active=page.frameLocator('iframe.live-tab-body:visible');
  const groups=page.locator('.global-tab-bar :is(.closable-tab,.assistant-tab):visible');
  const close=async()=>{
    assert.equal(await groups.count(),1);
    await groups.hover();
    await groups.locator('.tab-dismiss,.assistant-tab-close').click();
  };
  const check=async()=>{
    const prompt=active.locator('#assistant-prompt');
    await prompt.waitFor();
    await page.waitForURL('**/chat/new');
    assert.equal(await prompt.inputValue(),'');
    assert.equal(await groups.count(),1);
    assert.equal(await groups.innerText(),'Chat');
    assert.equal(await active.locator('.browser-brand,.browser-launcher,.workspace-hub:visible').count(),0);
  };
  for(const path of ['/home','/messages','/chat/new']){
    await page.goto(base+path);
    if(path==='/home'){
      await active.locator('.workspace-hub:visible').waitFor();
      assert.equal(await active.locator('.browser-brand,.browser-launcher').count(),0);
      await active.locator('.hub-customize').press('Control+k');
      await active.locator('#search').fill('weekly');
      await active.locator('#search').press('Escape');
      await active.locator('.workspace-hub:visible').waitFor();
    }else await page.locator(path==='/messages'?'.messages-new':'#assistant-prompt').waitFor();
    await close();
    await check();
    console.log(theme,path,'closed');
  }
  await close();
  await check();
  await page.reload();
  await check();
  if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/fresh-'+theme+'.png'});
  assert.deepEqual(errors,[]);
  await page.close();
}
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH,channel:process.env.CHROME_PATH?undefined:'chrome'});
    for(const theme of ['dark','light'])await verify(browser,'http://127.0.0.1:'+server.address().port,theme);
  }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

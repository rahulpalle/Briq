const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const directory=await mkdtemp(join(tmpdir(),'scout-inline-chat-'));
  const server=createServer(createWorkspaceHandler({apiKey:'',models:[],collabDirectory:directory}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({
    executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
  });
  try{
    const page=await browser.newPage();
    page.setDefaultTimeout(20000);
    await page.addInitScript(()=>{
      localStorage.setItem('synchronous.displayName','alex');
      localStorage.setItem('briq.preferences.local',JSON.stringify({handle:'alex'}));
    });
    await page.goto(origin+'/messages',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Accounts',exact:true}).waitFor();
    await page.locator('.preview-context').getByRole('button',{name:'Channels',exact:true}).click();
    await page.locator('.message-section').getByRole('button',{name:/^general/}).first().click();
    const composer=page.locator('.slack-main .slack-composer').getByLabel('Message',{exact:true});
    await composer.fill('@scout hi');
    await composer.press('Enter');
    await page.locator('.slack-main .slack-log').getByText('Hi! How can I help you today?').waitFor();
    assert.equal(await page.locator('#assistant').getAttribute('aria-expanded'),'false');
    assert.equal(await page.locator('#assistant-panel').evaluate(node=>node.inert || node.hidden),true);
    assert.equal(await page.locator('.slack-main .slack-log').getByText('@scout hi').count(),0);
    await page.locator('.slack-main .slack-composer').getByLabel('Message',{exact:true}).fill('Hello from Alex');
    await page.locator('.slack-main .slack-composer').getByRole('button',{name:'Send',exact:true}).click();
    await page.getByRole('log').getByText('Hello from Alex').waitFor();
    const order=await page.locator('.slack-main .slack-log').evaluate(log=>[...log.children].map(node=>node.innerText.replace(/\s+/g,' ').trim()));
    const scoutAt=order.findIndex(text=>text.includes('Hi! How can I help you today?'));
    const helloAt=order.findIndex(text=>text.includes('Hello from Alex'));
    assert.ok(scoutAt>=0 && helloAt>scoutAt, JSON.stringify(order));
    console.log('PASS @scout answers in Messages without opening the Scout panel');
  }finally{
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{
  console.error(error);
  process.exit(1);
});

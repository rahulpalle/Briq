const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const context=await browser.newContext();
    await context.route('https://**/*',r=>r.abort());
    const url='http://127.0.0.1:'+server.address().port+'/mail';
    const page=await context.newPage();
    const peer=await context.newPage();
    const announce=(p,id,status='completed')=>p.evaluate(async ({id,status})=>{
      await briqPreferences.activityNotice('simulation:'+id+':'+status,'Simulation '+status,'Inventory',
        {type:'Simulation',id});
    },{id,status});
    const notices=async p=>{
      await p.evaluate(()=>briqPreferences.renderAlerts());
      return p.locator('[data-activity-receipt^="simulation:"]').count();
    };
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await peer.goto(url,{waitUntil:'domcontentloaded'});
    await Promise.all([announce(page,'a'),announce(peer,'a')]);
    assert.equal(await notices(page)+await notices(peer),1);
    await announce(page,'b');
    await page.evaluate(()=>document.querySelector('#notifications-clear').click());
    await page.reload({waitUntil:'domcontentloaded'});
    await announce(page,'a');
    await announce(page,'b');
    assert.equal(await notices(page),0);
    await announce(page,'c','failed');
    await announce(page,'c');
    assert.equal(await notices(page),2);
    await page.evaluate(()=>document.querySelector('#notifications-read').click());
    await page.reload({waitUntil:'domcontentloaded'});
    await announce(page,'c');
    assert.equal(await notices(page),0);
    await page.evaluate(()=>{
      const set=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(this===localStorage && key.endsWith('.simulationReceipts'))throw new DOMException('Full','QuotaExceededError');
        return set.call(this,key,value);
      };
    });
    await announce(page,'overflow');
    assert.equal(await notices(page),1);
    await page.reload({waitUntil:'domcontentloaded'});
    await announce(page,'overflow');
    assert.equal(await notices(page),0);
    console.log('PASS quota fallback, concurrent tabs, clear, read, reload, new runs and retry success');
  }finally{
    await browser?.close();
    server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/chat/new';
  const browser=await chromium.launch({channel:'chrome'});
  const context=await browser.newContext();
  const errors=[];
  await context.route('https://**/*',route=>route.abort());
  async function open(id){
    const page=await context.newPage();
    page.setDefaultTimeout(20000);
    page.on('pageerror',error=>{errors.push(error.message);console.error(error.stack)});
    await page.addInitScript(id=>{window.briqIdentity={id,name:'Storage test'}},id);
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
    await page.locator('#assistant-prompt').waitFor();
    await page.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    return page;
  }
  async function ask(page,value='hello'){
    const input=page.locator('#assistant-prompt');
    await input.fill(value);
    await input.press('Enter');
    await page.waitForFunction(()=>!assistantRequests.size && !assistantSubmitting.size &&
      (assistantConversation()?.content.length>=2 || document.querySelector('#assistant-status').textContent ||
       document.querySelector('dialog.workspace-dialog[open]')));
    assert.equal(await page.locator('dialog.workspace-dialog[open]').count(),0);
    assert.doesNotMatch(await page.locator('body').innerText(),/briq\.user\.|setItem|exceeded the quota/i);
  }
  try{
    const page=await open('test-one');
    const peer=await open('test-one');
    const other=await open('test-two');
    const before=await page.evaluate(()=>files.map(f=>f.id));
    await page.evaluate(()=>{
      // Use the real browser limit and leave existing workspace data intact.
      for(let size=1024*1024;size>=1;size=Math.floor(size/2)){
        try{while(true)localStorage.setItem('fill-'+localStorage.length,'x'.repeat(size))}
        catch(error){if(error.name!=='QuotaExceededError')throw error;}
      }
    });
    await ask(page);
    const id=await page.evaluate(()=>assistantConversation()?.id);
    assert.ok(id,await page.locator('#assistant-status').innerText());
    const saved=async p=>p.waitForFunction(id=>files.some(f=>f.id===id && f.content.length===2),id);
    await saved(peer);
    assert.equal(await other.evaluate(id=>files.some(f=>f.id===id),id),false);
    await page.reload({waitUntil:'domcontentloaded'});
    await saved(page);
    assert.deepEqual(await page.evaluate(id=>files.filter(f=>f.id!==id).map(f=>f.id),id),before);
    console.log('Full localStorage, reply, peer sync, account isolation and reload passed');
    await other.evaluate(()=>{
      const write=Storage.prototype.setItem;
      Storage.prototype.setItem=function(key,value){
        if(key.endsWith('synchronous.files'))throw Error("Failed to execute 'setItem' on 'Storage': Setting the value of '"+key+"' exceeded the quota.");
        return write.call(this,key,value);
      };
      const transaction=IDBDatabase.prototype.transaction;
      window.restoreDatabase=()=>{IDBDatabase.prototype.transaction=transaction;};
      IDBDatabase.prototype.transaction=function(...args){
        if(this.name==='briq.workspace-files' && args[1]==='readwrite')throw new DOMException('Storage unavailable','QuotaExceededError');
        return transaction.apply(this,args);
      };
    });
    await ask(other);
    assert.equal(await other.locator('#assistant-prompt').inputValue(),'hello');
    assert.match(await other.locator('#assistant-status').innerText(),/storage/i);
    assert.equal(await other.evaluate(()=>files.some(f=>f.assistantChat)),false);
    console.log('Both stores unavailable, inline warning, intact draft and no dialog passed');
    await other.evaluate(()=>restoreDatabase());
    await ask(other);
    const messages=await other.evaluate(()=>assistantConversation()?.content.map(item=>item.role));
    assert.deepEqual(messages,['user','assistant']);
    assert.deepEqual(errors,[]);
    console.log('Retry after storage recovery saved exactly one exchange');
  }finally{
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

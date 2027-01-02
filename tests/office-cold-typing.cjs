const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const directory=await mkdtemp(join(tmpdir(),'office-cold-'));
  const server=createServer(createWorkspaceHandler({collabDirectory:directory,models:[],apiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const errors=[];
    async function workspace(user){
      const page=await browser.newPage();
      page.on('pageerror',error=>{errors.push(error.message);console.log(error.message)});
      await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true}}));
      await page.goto(base+'/notes',{waitUntil:'domcontentloaded'});
      await page.waitForFunction(()=>files.some(f=>f.id==="sample-4"));
      if(user)await page.evaluate(handle=>collabRequest('enter',{}, {user:handle,name:handle}),user);
      return page;
    }
    const owner=await workspace('owneruser');
    for(const sample of (process.env.SAMPLES || '5,3,4,7,shared').split(',')){
      const shared=sample==='shared';
      const page=await workspace(shared?'editoruser':null);
      let release;
      const gate=new Promise(resolve=>release=resolve);
      await page.route(/\/soffice\..*wasm/,async route=>{await gate;await route.continue()});
      if(shared){
        const url=await owner.evaluate(async()=>{
          const file=files.find(f=>f.id==='sample-5');
          const remote=await roleRequest('file-create',null,{file:await portableFile(file),member:'editoruser',role:'editor'});
          rememberWorkingLink(file,'owneruser',remote);
          startSharedEdit(file,'owneruser',remote);
          return collaboratorFileUrl(remote.id);
        });
        await page.goto(url,{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'Open in editor',exact:true}).waitFor();
      }
      const start=Date.now();
      if(shared)await page.getByRole('button',{name:'Open in editor',exact:true}).click();
      else await page.evaluate(id=>openWorkspaceFile(files.find(f=>f.id==='sample-'+id)),sample);
      const input=page.locator('.office-startup-text:focus');
      await input.waitFor({timeout:5000});
      const ms=Date.now()-start;
      assert.ok(ms<1500,'Input should be ready without the runtime');
      assert.equal(await page.evaluate(()=>idleOfficeEngines.size),0);
      await page.keyboard.type('Cold edt');
      await page.keyboard.press('Backspace');
      await page.keyboard.type('it');
      assert.equal(await input.inputValue(),'Cold edit');
      assert.ok(await page.evaluate(()=>activeEditor.dirty()));
      if(!shared)await page.keyboard.press('Control+s');
      console.log(sample,'focused in',ms,'ms and typed before download');
      release();
      await page.waitForFunction(()=>document.querySelector('.office-frame:not([data-opening])') || document.querySelector('.office-startup-text')?.readOnly && document.querySelector('.office-notice p'),null,{timeout:90000});
      assert.equal(await page.locator('.office-startup-text').count(),0,await page.locator('.office-notice').innerText());
      assert.ok(await page.evaluate(()=>document.activeElement===document.querySelector('.office-frame') && document.activeElement.contentDocument.activeElement.id==='qtcanvas'));
      const state=await page.evaluate(()=>activeEditor.liveOffice('live-snapshot'));
      console.log(sample,Date.now()-start,'ms to model',state.module);
      assert.equal(JSON.stringify(state).split('Cold edit').length,2);
      if(shared){
        await owner.waitForFunction(async()=> (await activeEditor.liveOffice('live-snapshot'))?.text.includes('Cold edit'),null,{timeout:60000});
        console.log('Synced to owner');
        await page.keyboard.type(' next');
        await owner.waitForFunction(async()=> (await activeEditor.liveOffice('live-snapshot'))?.text.includes('Cold edit next'),null,{timeout:12000});
      }else{
        await page.waitForFunction(id=>files.find(f=>f.id==='sample-'+id).officeBlob && !activeEditor.busy(),sample,{timeout:45000});
        if(sample==='5'){
          assert.ok(state.text.startsWith('Cold edit') && state.text.length>20);
          await page.reload({waitUntil:'domcontentloaded'});
          await page.waitForFunction(async()=> (await activeEditor?.liveOffice?.('live-snapshot'))?.text.startsWith('Cold edit'),null,{timeout:60000});
          console.log('Saved and reopened');
        }
      }
      await page.close();
    }
    const viewer=await workspace('vieweruser');
    const link=await owner.evaluate(async()=>{
      const file=files.find(f=>f.id==='sample-3');
      const remote=await roleRequest('file-create',null,{file:await portableFile(file),member:'vieweruser',role:'viewer'});
      return collaboratorFileUrl(remote.id);
    });
    await viewer.goto(link,{waitUntil:'domcontentloaded'});
    await viewer.locator('.access-dialog .access-more').waitFor({state:'attached'});
    assert.equal(await viewer.getByRole('button',{name:'Open in editor',exact:true}).count(),0);
    assert.equal(await viewer.locator('.office-startup-text').count(),0);
    await viewer.close();

    const retry=await workspace();
    await retry.route(/\/soffice\.data/,route=>route.abort(),{times:1});
    await retry.evaluate(()=>openWorkspaceFile(files.find(f=>f.id==='sample-5')));
    const field=retry.locator('.office-startup-text');
    await field.fill('Survives a failed download');
    await retry.getByRole('button',{name:'Retry opening',exact:true}).click();
    assert.equal(await field.inputValue(),'Survives a failed download');
    await retry.waitForFunction(async()=> (await activeEditor.liveOffice('live-snapshot'))?.text.startsWith('Survives a failed download'),null,{timeout:90000});
    console.log('View-only access and draft recovery passed');
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1});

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
    for(const scenario of (process.env.SAMPLES || '5,3,4,7,shared3,shared4,shared7,shared5').split(',')){
      const shared=scenario.startsWith('shared');
      const sample=scenario.replace('shared','');
      const page=await workspace(shared?'editoruser':null);
      let revalidated=false;
      page.on('response',async response=>{
        if(new URL(response.url()).searchParams.has('knownVersion')){
          const body=await response.json();
          revalidated=body.unchanged===true && !body.file;
        }
      });
      if(shared){
        const url=await owner.evaluate(async id=>{
          const file=files.find(f=>f.id==='sample-'+id);
          const remote=await roleRequest('file-create',null,{file:await portableFile(file),member:'editoruser',role:'editor'});
          rememberWorkingLink(file,'owneruser',remote);
          if(id==='5')startSharedEdit(file,'owneruser',remote);
          return collaboratorFileUrl(remote.id);
        },sample);
        await page.goto(url,{waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'Open in editor',exact:true}).waitFor();
      }
      const start=Date.now();
      if(shared)await page.getByRole('button',{name:'Open in editor',exact:true}).click();
      else await page.evaluate(id=>openWorkspaceFile(files.find(f=>f.id==='sample-'+id)),sample);
      await page.locator('.office-frame[data-opening]').waitFor({state:'attached'});
      assert.equal(await page.locator('.office-progressive,.office-startup-text,.office-readonly-preview,.office-notice:visible').count(),0);
      await page.waitForFunction(()=>{
        const frame=document.querySelector('.office-frame:not([data-opening])');
        return frame && frame===document.activeElement && frame.contentDocument.activeElement?.id==='qtcanvas' &&
          frame.contentDocument.querySelector('#ribbon:not([hidden])');
      },null,{timeout:90000});
      const ms=Date.now()-start;
      const state=await page.evaluate(()=>activeEditor.liveOffice('live-snapshot'));
      assert.equal(state.module,{'5':'swriter','3':'scalc','4':'simpress','7':'sdraw'}[sample]);
      if(shared)assert.ok(revalidated,'Must recheck access without a second file download');
      console.log(scenario,ms,'ms to focused native editor and toolbar');
      const previous=await page.evaluate(()=>files.find(f=>f.id===activeEditor.routeFile.id)?.officeBlob || null);
      if(sample==='5'){
        await page.keyboard.type('Cold edit');
        await page.waitForFunction(async()=> (await activeEditor.liveOffice('live-snapshot'))?.text.includes('Cold edit'));
      }
      if(sample==='3'){
        await page.keyboard.type('12345');
        await page.keyboard.press('Enter');
        await page.waitForFunction(async()=> (await activeEditor.liveOffice('live-snapshot'))?.cells.some(c=>c.value==='12345'));
      }
      if(shared && sample==='5'){
        await owner.waitForFunction(async()=> (await activeEditor.liveOffice('live-snapshot'))?.text.includes('Cold edit'),null,{timeout:60000});
        console.log('Synced to owner');
        await page.keyboard.type(' next');
        await owner.waitForFunction(async()=> (await activeEditor.liveOffice('live-snapshot'))?.text.includes('Cold edit next'),null,{timeout:12000});
      }else{
        await page.keyboard.press('Control+s');
        await page.waitForFunction(previous=>{
          const key=files.find(f=>f.id===activeEditor.routeFile.id)?.officeBlob;
          return key && key!==previous && !activeEditor.busy();
        },previous,{timeout:45000});
        if(sample==='5'){
          assert.ok(state.text.includes('List objectives'));
          await page.reload({waitUntil:'domcontentloaded'});
          await page.waitForFunction(async()=> (await activeEditor?.liveOffice?.('live-snapshot'))?.text.includes('Cold edit') && (await activeEditor.liveOffice('live-snapshot')).text.includes('List objectives'),null,{timeout:60000});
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
    assert.equal(await viewer.locator('.office-progressive').count(),0);
    await viewer.close();

    const retry=await workspace();
    await retry.route(/\/soffice\.data(?:\?|$)/,route=>route.abort(),{times:1});
    await retry.evaluate(()=>openWorkspaceFile(files.find(f=>f.id==='sample-5')));
    await retry.getByRole('button',{name:'Retry opening',exact:true}).click();
    await retry.waitForFunction(async()=> (await activeEditor.liveOffice('live-snapshot'))?.text.includes('List objectives'),null,{timeout:90000});
    console.log('View-only access and native download retry passed');
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1});

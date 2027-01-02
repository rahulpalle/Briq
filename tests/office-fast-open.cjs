const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({apiKey:'',models:[]}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const page=await browser.newPage();
    if(process.env.SLOW_OFFICE){
      const session=await page.context().newCDPSession(page);
      await session.send('Network.emulateNetworkConditions',{offline:false,latency:25,
        downloadThroughput:9*125000,uploadThroughput:1250000});
    }
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      if(window!==top)return;
      localStorage.setItem('synchronous.theme','light');
      Object.defineProperty(navigator,'connection',{value:{saveData:true}});
    });
    let release,blocked=false;
    const gate=new Promise(resolve=>release=resolve);
    const requests=[];
    await page.route(/\/soffice\.(?:light\.wasm|data)(?:\?|$)/,async route=>{
      requests.push(route.request().url());
      if(blocked)return route.abort();
      await gate;
      await route.continue();
    });
    const ready=page.locator('.office-frame:not([data-opening])');
    const preview=page.locator('.office-readonly-preview');
    const open=async(id,content)=>{
      const start=Date.now();
      await page.goto(base+'/file/sample-'+id,{waitUntil:'commit'});
      await preview.getByText(content,{exact:false}).first().waitFor();
      assert.ok(await page.locator('.office-load-status progress').isVisible());
      const first=Date.now()-start;
      release();
      if(id===3 && process.env.SLOW_OFFICE){
        await page.waitForFunction(()=>{
          const progress=document.querySelector('.office-load-status progress');
          return progress?.value>0 && progress.value<progress.max;
        });
        console.log(await page.locator('.office-load-status').innerText());
      }
      await ready.waitFor({timeout:100000});
      assert.equal(await preview.count(),0);
      console.log({id,previewMs:first,editableMs:Date.now()-start});
    };
    await open(3,'Revenue');
    assert.equal(requests.length,2);
    await page.waitForFunction(async()=> (await (await caches.open('briq-office-runtime-v1')).keys()).length===2);
    blocked=true;
    await open(5,'List objectives');
    await ready.evaluate(frame=>frame.contentWindow.fastOpenMarker=true);
    await page.locator('.editor-back').click();
    await ready.waitFor({state:'hidden'});
    const reopen=await page.evaluate(()=>{
      const start=performance.now();
      openWorkspaceFile(files.find(f=>f.id==='sample-5'));
      const frame=document.querySelector('.office-frame:not([data-opening])');
      if(!frame?.contentWindow.fastOpenMarker)throw Error('The clean editor was not retained');
      return performance.now()-start;
    });
    console.log({reopenMs:reopen});
    await page.frameLocator('.office-frame').locator('#qtcanvas').focus();
    await page.keyboard.type('Fast open check ');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>files.find(f=>f.id==='sample-5').officeExcerpt?.includes('Fast open check'));
    await open(4,'Team discussion');
    assert.equal(requests.length,2);
    const fixture=await browser.newPage();
    await fixture.setContent('<p>First page</p>');
    const pdf=await fixture.pdf();
    await fixture.close();
    const id=await page.evaluate(async bytes=>{
      const file=create('PDF','PDF check',{annotations:[]});
      return (await commitOfficeBlob({...file,officeExtension:'pdf'},undefined,
        new Blob([new Uint8Array(bytes)],{type:'application/pdf'}))).id;
    },Array.from(pdf));
    await page.goto(base+'/file/'+id);
    await page.locator('.pdf-reader canvas').first().waitFor();
    await page.locator('.office-notice').waitFor({state:'hidden'});
    await page.goto(base+'/file/sample-6');
    await page.waitForFunction(()=>[window,...Array.from(frames)].some(w=>{
      try{return w.document.querySelector('#file-path input')?.value==='Team sync notes';}catch{return false;}
    }));
    assert.equal(requests.length,2);
    assert.deepEqual(errors,[]);
    console.log('Reused editor, saved edit, PDF and Note passed');
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});

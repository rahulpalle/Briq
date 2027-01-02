const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const directory=await mkdtemp(join(tmpdir(),'office-start-'));
  const server=createServer(createWorkspaceHandler({collabDirectory:directory,models:[],apiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const errors=[];
    async function workspace(user){
      const page=await browser.newPage();
      page.on('pageerror',error=>errors.push(error.message));
      await page.goto(base+'/notes',{waitUntil:'domcontentloaded'});
      await page.evaluate(handle=>collabRequest('enter',{}, {user:handle,name:handle}),user);
      await page.waitForFunction(()=>[...idleOfficeEngines].some(e=>e.started),null,{timeout:90000});
      return page;
    }
    const owner=await workspace('owneruser');
    const editor=await workspace('editoruser');
    const id=await owner.evaluate(async()=>{
      const file=files.find(f=>f.id==='sample-5');
      const remote=await roleRequest('file-create',null,{file:await portableFile(file),member:'editoruser',role:'editor'});
      rememberWorkingLink(file,'owneruser',remote);
      return remote.id;
    });
    async function open(page){
      await page.bringToFront();
      await page.evaluate(()=>navigate('Shared'));
      await page.waitForFunction(link=>[...idleOfficeEngines].some(e=>e.snapshot?.sharedId===link),id,{timeout:25000});
      await page.evaluate(()=>{
        for(const engine of idleOfficeEngines)engine.frame.dataset.preheated='';
        window.openStart=performance.now();
        const row=[...document.querySelectorAll('.space-file-name,.drive-shared-row')].find(el=>el.textContent.includes('Operating plan'));
        row.click();
      });
      await page.waitForFunction(()=>document.querySelector('.office-frame:not([data-opening])')?.contentDocument.activeElement?.id==='qtcanvas',null,{timeout:30000});
      const timing=await page.evaluate(()=>({ms:Math.round(performance.now()-openStart),reused:!!document.querySelector('.office-frame[data-preheated]'),seeded:!![...sharedEditingSessions.values()][0]?.live?.officeReady}));
      console.log(timing);
      return timing;
    }
    const first=await open(owner);
    const next=await open(editor);
    await editor.keyboard.type('Early edit ');
    const has=async(page,text)=>page.waitForFunction(async value=>(await activeEditor.liveOffice('live-snapshot'))?.text.includes(value),text,{timeout:12000});
    await has(editor,'Early edit');
    await has(owner,'Early edit');
    await owner.bringToFront();
    await owner.keyboard.press('Control+End');
    await owner.keyboard.type(' owner reply');
    await has(editor,'owner reply');
    for(const result of [first,next]){
      assert.ok(result.reused);
      assert.ok(result.seeded);
      assert.ok(result.ms<1500,'Prepared document should focus without starting another engine');
    }
    console.log('Shared Writer accepted first input and synced both ways');
    // An authorized preview must be unusable after revocation or a newer upload.
    const createLink=async sample=>owner.evaluate(async sample=>{
      const file=files.find(f=>f.id===sample);
      const remote=await roleRequest('file-create',null,{file:await portableFile(file),member:'editoruser',role:'editor'});
      return {id:remote.id,url:collaboratorFileUrl(remote.id)};
    },sample);
    const prepareLink=async link=>{
      await editor.bringToFront();
      await editor.goto(link.url,{waitUntil:'domcontentloaded'});
      await editor.waitForFunction(id=>[...idleOfficeEngines].some(e=>e.snapshot?.sharedId===id),link.id,{timeout:60000});
      await editor.evaluate(()=>{for(const e of idleOfficeEngines)e.frame.dataset.beforeClick='';});
    };
    const openButton=editor.getByRole('button',{name:'Open in editor',exact:true});
    const revoked=await createLink('sample-5');
    await prepareLink(revoked);
    await owner.evaluate(id=>roleRequest('file-access',id,{member:'editoruser',role:'remove',revision:1}),revoked.id);
    await openButton.click();
    await editor.locator('.access-dialog [role=status]').filter({hasText:/unavailable/i}).waitFor({timeout:8000});
    assert.equal(await editor.locator('.office-frame').count(),0);
    assert.equal(await editor.evaluate(id=>[...idleOfficeEngines].some(e=>e.snapshot?.sharedId===id),revoked.id),false);
    console.log('Revoked access rejected before activation');
    const updated=await createLink('sample-5');
    await prepareLink(updated);
    await owner.evaluate(async id=>{
      const file=create('Doc','Revised','Latest revision only');
      await roleRequest('file-save',id,{revision:1,file:await portableFile(file)});
    },updated.id);
    await openButton.click();
    await editor.locator('.office-frame:not([data-opening])').waitFor({timeout:30000});
    await has(editor,'Latest revision only');
    console.log('Stale import rejected and latest revision loaded');
    for(const sample of ['sample-3','sample-4','sample-7']){
      const link=await createLink(sample);
      await prepareLink(link);
      await openButton.evaluate(el=>{window.openStart=performance.now();el.click()});
      await editor.waitForFunction(()=>document.activeElement?.matches('.office-frame[data-before-click]:not([data-opening])') &&
        document.activeElement.contentDocument.activeElement?.id==='qtcanvas',null,{timeout:10000});
      console.log(sample,await editor.evaluate(()=>Math.round(performance.now()-openStart)),'ms to focused editor');
      if(sample==='sample-3'){
        await editor.keyboard.type('423');
        await editor.keyboard.press('Enter');
        await editor.waitForFunction(async()=> (await activeEditor.liveOffice('live-snapshot'))?.cells.some(c=>c.value==='423'),null,{timeout:10000});
      }
    }
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1});

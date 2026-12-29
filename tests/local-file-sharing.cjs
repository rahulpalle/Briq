const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const directory=await mkdtemp(join(tmpdir(),'local-file-share-'));
  const server=createServer(createWorkspaceHandler({
    collabDirectory:directory,
    meetingArchiveDirectory:join(directory,'meetings'),
    models:[],apiKey:'',anthropicKey:'',geminiKey:''
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const btn=(page,name)=>page.getByRole('button',{name,exact:true});
  async function enter(page,user){
    await page.goto(base+'/notes');
    const closeBrowser=page.getByRole('button',{name:'Close Browser tab'});
    if(await closeBrowser.count())await closeBrowser.click();
    await page.evaluate(async handle=>{
      await collabRequest('enter',{}, {user:handle,name:handle});
    },user);
  }
  try{
    const ownerContext=await browser.newContext(),editorContext=await browser.newContext(),viewerContext=await browser.newContext();
    const owner=await ownerContext.newPage(),editor=await editorContext.newPage(),viewer=await viewerContext.newPage();
    for(const page of [owner,editor,viewer])page.setDefaultTimeout(20000);
    await enter(owner,'owneruser');
    await enter(editor,'editoruser');
    await enter(viewer,'vieweruser');

    const name='Shared brief';
    await owner.evaluate(title=>{
      const note={...create('Note',title,'Ready for review'),parent:null};
      save([...files,note]);
    },name);
    await owner.goto(base+'/notes');
    await owner.evaluate(title=>manageShare(files.find(file=>file.name===title && !file.trash)),name);
    const dialog=owner.locator('dialog.access-dialog');
    await dialog.getByLabel('Restricted link').waitFor();
    const link=await dialog.getByLabel('Restricted link').inputValue();
    const id=new URL(link).searchParams.get('sharedFile') || new URL(link).pathname.match(/^\/share\/([^/]+)\/file$/)?.[1];
    assert.ok(id);
    await dialog.getByLabel('Username',{exact:true}).fill('editoruser');
    await dialog.getByLabel('Access',{exact:true}).selectOption('editor');
    await btn(dialog,'Invite').click();
    await dialog.getByLabel('Role for editoruser').waitFor();
    await dialog.getByLabel('Username',{exact:true}).fill('vieweruser');
    await dialog.getByLabel('Access',{exact:true}).selectOption('viewer');
    await btn(dialog,'Invite').click();
    await dialog.getByLabel('Role for vieweruser').waitFor();

    const api=async(page,action,data)=>{
      return page.evaluate(async({action,id,data})=>{
        const path='/api/collab?'+new URLSearchParams({action,id});
        const response=await fetch(path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
        return {status:response.status,body:await response.json()};
      },{action,id,data});
    };
    assert.equal((await api(viewer,'file-open')).body.role,'viewer');
    const initial=await api(editor,'file-open');
    assert.equal(initial.body.role,'editor');
    assert.equal((await api(viewer,'file-save',{revision:initial.body.revision,file:initial.body.file})).status,403);

    const openEditor=btn(dialog,'Open in editor');
    assert.ok(await openEditor.locator('svg.outline-icon').isVisible());
    assert.equal(await openEditor.textContent(),'');
    await openEditor.click();
    const closeOwnerBrowser=owner.getByRole('button',{name:'Close Browser tab'});
    if(await closeOwnerBrowser.count())await closeOwnerBrowser.click();
    await owner.getByLabel('Content',{exact:true}).waitFor();
    await editor.goto(link);
    await btn(editor,'Open in editor').click();
    const closeEditorBrowser=editor.getByRole('button',{name:'Close Browser tab'});
    if(await closeEditorBrowser.count())await closeEditorBrowser.click();
    await editor.getByLabel('Content',{exact:true}).fill('Approved for review');
    await editor.waitForFunction(()=>[...sharedEditingSessions.values()].some(session=>session.status==='Shared · Saved'),null,{timeout:15000});
    await owner.bringToFront();
    await owner.waitForFunction(()=>document.querySelector('[aria-label="Content"]')?.value==='Approved for review',null,{timeout:15000});
    await owner.locator('.shared-active-avatar[aria-label*="editoruser"]').waitFor({timeout:10000});
    await owner.getByLabel('Content',{exact:true}).press('End');
    await owner.keyboard.type(' owner');
    await editor.bringToFront();
    await editor.getByLabel('Content',{exact:true}).press('End');
    await editor.keyboard.type(' editor');
    await owner.waitForFunction(()=>document.querySelector('[aria-label="Content"]')?.value.includes('editor'),null,{timeout:15000});
    await editor.waitForFunction(()=>document.querySelector('[aria-label="Content"]')?.value.includes('owner'),null,{timeout:15000});
    await owner.bringToFront();
    await owner.waitForFunction(()=>document.querySelector('.live-caret'),null,{timeout:10000});
    assert.equal((await api(viewer,'file-live',{ops:[{id:'viewer-op-local',kind:'note-text',payload:{op:'insert',text:'x'}}]})).status,403);

    await owner.goto(base+'/notes');
    const closeOwnerShareBrowser=owner.getByRole('button',{name:'Close Browser tab'});
    if(await closeOwnerShareBrowser.count())await closeOwnerShareBrowser.click();
    await owner.goto(link);
    await dialog.getByLabel('Role for editoruser').selectOption('viewer');
    await owner.waitForFunction(()=>document.querySelector('.access-dialog [role=status]')?.textContent==='Access updated.');
    assert.equal((await api(editor,'file-open')).body.role,'viewer');
    await btn(dialog.locator('.access-member').filter({hasText:'vieweruser'}),'Remove').click();
    await dialog.getByLabel('Role for vieweruser').waitFor({state:'detached'});
    assert.equal((await api(viewer,'file-open')).status,404);

    await owner.goto(base+'/space/shared');
    const closeSharedBrowser=owner.getByRole('button',{name:'Close Browser tab'});
    if(await closeSharedBrowser.count())await closeSharedBrowser.click();
    await owner.getByText(name).waitFor();

    const sheetName='Shared metrics';
    const sheetErrors=[];
    owner.on('pageerror',error=>sheetErrors.push(error.message));
    editor.on('pageerror',error=>sheetErrors.push(error.message));
    await owner.evaluate(title=>{
      const sheet={...create('Sheet',title,[['Metric','Value'],['Revenue','12']]),parent:null};
      save([...files,sheet]);
    },sheetName);
    await owner.goto(base+'/sheets');
    const closeSheetBrowser=owner.getByRole('button',{name:'Close Browser tab'});
    if(await closeSheetBrowser.count())await closeSheetBrowser.click();
    await owner.evaluate(title=>manageShare(files.find(file=>file.name===title && !file.trash)),sheetName);
    const sheetDialog=owner.locator('dialog.access-dialog');
    await sheetDialog.getByLabel('Restricted link').waitFor();
    const sheetLink=await sheetDialog.getByLabel('Restricted link').inputValue();
    await sheetDialog.getByLabel('Username',{exact:true}).fill('editoruser');
    await sheetDialog.getByLabel('Access',{exact:true}).selectOption('editor');
    await btn(sheetDialog,'Invite').click();
    await sheetDialog.getByLabel('Role for editoruser').waitFor();
    await sheetDialog.getByRole('button',{name:'Close'}).click();

    async function openSharedOffice(page,label){
      await page.goto(base+'/space/shared');
      const closeBrowser=page.getByRole('button',{name:'Close Browser tab'});
      if(await closeBrowser.count())await closeBrowser.click();
      await page.getByRole('button',{name:label,exact:true}).click();
      await page.locator('#editor:not([hidden])').waitFor();
      await page.locator('.office-frame').waitFor({state:'attached'});
      assert.equal(await page.locator('dialog.access-dialog').count(),0);
      assert.equal(await page.locator('.editor-file-actions').count(),1);
      assert.equal(await page.locator('#workspace-content').isHidden(),true);
    }
    await openSharedOffice(owner,sheetName);
    await openSharedOffice(editor,sheetName);
    assert.deepEqual(sheetErrors,[]);
    console.log('PASS local invite, viewer/editor roles, live save, downgrade and revocation');
  }finally{
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

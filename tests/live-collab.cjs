const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const directory=await mkdtemp(join(tmpdir(),'live-collab-'));
  const server=createServer(createWorkspaceHandler({
    collabDirectory:directory,
    meetingArchiveDirectory:join(directory,'meetings'),
    models:[],apiKey:'',anthropicKey:'',geminiKey:''
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const btn=(page,name)=>page.getByRole('button',{name,exact:true});
  async function closeBrowserTab(page){
    const closeBrowser=page.getByRole('button',{name:'Close Browser tab'});
    if(await closeBrowser.count())await closeBrowser.click({force:true});
    await page.evaluate(()=>{
      for(const frame of document.querySelectorAll('iframe.live-tab-body'))frame.style.pointerEvents='none';
    });
  }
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
    for(const page of [owner,editor,viewer])page.setDefaultTimeout(25000);
    await enter(owner,'owneruser');
    await enter(editor,'editoruser');
    await enter(viewer,'vieweruser');

    const name='Live brief';
    await owner.evaluate(title=>{
      const note={...create('Note',title,'Hello'),parent:null};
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

    const api=async(page,action,data,query={})=>{
      return page.evaluate(async({action,id,data,query})=>{
        const path='/api/collab?'+new URLSearchParams({action,id,...query});
        const response=await fetch(path,{method:data?'POST':'GET',headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
        return {status:response.status,body:await response.json()};
      },{action,id,data,query});
    };
    assert.equal((await api(viewer,'file-live',{ops:[{id:'viewer-op-1',kind:'note-text',payload:{op:'insert',text:'x'}}]})).status,403);

    await btn(dialog,'Open in editor').click();
    const closeOwnerBrowser=owner.getByRole('button',{name:'Close Browser tab'});
    if(await closeOwnerBrowser.count())await closeOwnerBrowser.click();
    await owner.getByLabel('Content',{exact:true}).waitFor();
    await editor.goto(link);
    await btn(editor,'Open in editor').click();
    const closeEditorBrowser=editor.getByRole('button',{name:'Close Browser tab'});
    if(await closeEditorBrowser.count())await closeEditorBrowser.click();
    await editor.getByLabel('Content',{exact:true}).waitFor();
    await viewer.goto(base+'/notes');
    const closeViewerBrowser=viewer.getByRole('button',{name:'Close Browser tab'});
    if(await closeViewerBrowser.count())await closeViewerBrowser.click();
    await viewer.evaluate(linkId=>openSharedFile(linkId),id);
    await viewer.getByLabel('Content',{exact:true}).waitFor();

    for(const page of [owner,editor,viewer]){
      const closeBrowser=page.getByRole('button',{name:'Close Browser tab'});
      if(await closeBrowser.count())await closeBrowser.click();
    }
    await owner.getByLabel('Content',{exact:true}).press('End');
    await owner.keyboard.type(' owner');
    await editor.getByLabel('Content',{exact:true}).press('End');
    await editor.keyboard.type(' editor');
    await owner.waitForFunction(()=>document.querySelector('[aria-label="Content"]')?.value.includes('editor'),null,{timeout:15000});
    await editor.waitForFunction(()=>document.querySelector('[aria-label="Content"]')?.value.includes('owner'),null,{timeout:15000});
    await viewer.waitForFunction(()=>{
      const value=document.querySelector('[aria-label="Content"]')?.value || '';
      return value.includes('owner') && value.includes('editor');
    },null,{timeout:15000});
    await owner.waitForFunction(()=>[...document.querySelectorAll('.shared-active-avatar')].some(avatar=>avatar.title.startsWith('editoruser') && avatar.textContent==='ED'),null,{timeout:10000});
    await owner.waitForFunction(()=>document.querySelector('.live-caret'),null,{timeout:10000});
    console.log('PASS live note typing, presence, and viewer read');

    const sheetName='Live metrics';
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
      await page.goto(label===sheetName?sheetLink:base);
      if(label===sheetName)await btn(page,'Open in editor').click();
      await page.locator('.office-frame').waitFor({state:'attached',timeout:90000});
      await page.waitForFunction(()=>['Saved','Unsaved','Unsaved changes'].includes(document.querySelector('.office-status')?.textContent || ''),null,{timeout:90000});
    }
    await openSharedOffice(owner,sheetName);
    await editor.goto(sheetLink);
    await btn(editor,'Open in editor').click();
    await editor.locator('.office-frame').waitFor({state:'attached',timeout:90000});
    await editor.waitForFunction(()=>['Saved','Unsaved','Unsaved changes'].includes(document.querySelector('.office-status')?.textContent || ''),null,{timeout:90000});

    async function setCell(page,cell,value){
      const frame=page.frameLocator('.office-frame');
      await frame.locator('#commands[aria-busy=false]').waitFor({timeout:90000});
      const address=frame.getByLabel('Cell address',{exact:true});
      await address.fill(cell);await address.press('Enter');
      const formula=frame.getByLabel('Cell value or formula',{exact:true});
      await formula.fill(value);await formula.press('Enter');
    }
    async function readCell(page,cell){
      const frame=page.frameLocator('.office-frame');
      const address=frame.getByLabel('Cell address',{exact:true});
      await address.fill(cell);await address.press('Enter');
      await page.waitForFunction(wanted=>document.querySelector('.office-frame').contentDocument.querySelector('#cell-address')?.dataset.selection===wanted,cell);
      return frame.getByLabel('Cell value or formula',{exact:true}).inputValue();
    }
    await setCell(owner,'B2','12');
    await editor.waitForFunction(()=>document.querySelector('.live-selection')?.textContent.includes('owneruser') || [...document.querySelectorAll('.shared-active-avatar')].some(avatar=>avatar.title.includes('B2')),null,{timeout:15000});
    await setCell(owner,'B2','41');
    await editor.waitForFunction(async()=>true);
    let seen='';
    for(let i=0;i<40 && seen!=='41';i++){
      await editor.bringToFront();
      seen=await readCell(editor,'B2');
      if(seen!=='41')await editor.waitForTimeout(500);
    }
    assert.equal(seen,'41');
    await setCell(editor,'C2','23');
    let peer='';
    for(let i=0;i<40 && peer!=='23';i++){
      await owner.bringToFront();
      peer=await readCell(owner,'C2');
      if(peer!=='23')await owner.waitForTimeout(500);
    }
    assert.equal(peer,'23');
    console.log('PASS live spreadsheet cells without reopening the workbook');

    const docName='Live memo';
    await owner.evaluate(title=>{
      const doc={...create('Doc',title,'Agenda'),parent:null};
      save([...files,doc]);
    },docName);
    await owner.goto(base+'/docs');
    const closeDocBrowser=owner.getByRole('button',{name:'Close Browser tab'});
    if(await closeDocBrowser.count())await closeDocBrowser.click();
    await owner.evaluate(title=>manageShare(files.find(file=>file.name===title && !file.trash)),docName);
    const docDialog=owner.locator('dialog.access-dialog');
    await docDialog.getByLabel('Restricted link').waitFor();
    const docLink=await docDialog.getByLabel('Restricted link').inputValue();
    await docDialog.getByLabel('Username',{exact:true}).fill('editoruser');
    await docDialog.getByLabel('Access',{exact:true}).selectOption('editor');
    await btn(docDialog,'Invite').click();
    await docDialog.getByLabel('Role for editoruser').waitFor();
    await owner.goto(docLink);await btn(owner,'Open in editor').click();
    await owner.locator('.office-frame').waitFor({state:'attached',timeout:90000});
    await owner.waitForFunction(()=>['Saved','Unsaved','Unsaved changes'].includes(document.querySelector('.office-status')?.textContent || ''),null,{timeout:90000});
    await editor.goto(docLink);await btn(editor,'Open in editor').click();
    await editor.locator('.office-frame').waitFor({state:'attached',timeout:90000});
    await editor.waitForFunction(()=>['Saved','Unsaved','Unsaved changes'].includes(document.querySelector('.office-status')?.textContent || ''),null,{timeout:90000});
    for(const page of [owner,editor])await closeBrowserTab(page);
    await owner.waitForFunction(()=>[...sharedEditingSessions.values()][0]?.live?.officeReady,null,{timeout:20000});
    await editor.waitForFunction(()=>[...sharedEditingSessions.values()][0]?.live?.officeReady,null,{timeout:20000});
    await owner.bringToFront();
    await owner.frameLocator('.office-frame').locator('#qtcanvas').click();
    await owner.keyboard.press('Control+End');
    await owner.keyboard.type(' owner-line');
    await editor.waitForFunction(async()=>((await activeEditor.liveOffice('live-snapshot'))?.text || '').includes('owner-line'),null,{timeout:20000});
    await editor.bringToFront();
    await editor.frameLocator('.office-frame').locator('#qtcanvas').click();
    await editor.keyboard.press('Control+End');
    await editor.keyboard.type(' editor-line');
    async function docText(page){
      return page.evaluate(async()=>{
        const snap=await activeEditor.liveOffice('live-snapshot');
        return snap?.text || '';
      });
    }
    let ownerDoc='',editorDoc='';
    for(let i=0;i<50;i++){
      ownerDoc=await docText(owner);editorDoc=await docText(editor);
      if(ownerDoc===editorDoc && ownerDoc.includes('owner-line') && ownerDoc.includes('editor-line'))break;
      await owner.waitForTimeout(500);
    }
    assert.equal(ownerDoc,editorDoc);
    await owner.waitForTimeout(2500);
    await owner.bringToFront();
    await owner.frameLocator('.office-frame').locator('#qtcanvas').click();
    await owner.keyboard.press('Control+End');
    await owner.keyboard.type(' again');
    for(let i=0;i<40;i++){
      ownerDoc=await docText(owner);editorDoc=await docText(editor);
      if(ownerDoc===editorDoc && ownerDoc.includes('again'))break;
      await owner.waitForTimeout(500);
    }
    assert.equal(ownerDoc,editorDoc);
    assert.match(ownerDoc,/owner-line/);
    assert.match(ownerDoc,/editor-line/);
    assert.match(ownerDoc,/again/);
    const shareError=await owner.evaluate(()=>[...sharedEditingSessions.values()].map(session=>session.error).filter(Boolean).join(' | '));
    assert.equal(shareError,'');
    console.log('PASS live document inserts without reopening the file');

    const concurrentName='Concurrent memo';
    await owner.evaluate(title=>{
      const doc={...create('Doc',title,'Agenda'),parent:null};
      save([...files,doc]);
    },concurrentName);
    await owner.goto(base+'/docs');
    const closeConcurrentBrowser=owner.getByRole('button',{name:'Close Browser tab'});
    if(await closeConcurrentBrowser.count())await closeConcurrentBrowser.click();
    await owner.evaluate(title=>manageShare(files.find(file=>file.name===title && !file.trash)),concurrentName);
    const concurrentDialog=owner.locator('dialog.access-dialog');
    await concurrentDialog.getByLabel('Restricted link').waitFor();
    const concurrentLink=await concurrentDialog.getByLabel('Restricted link').inputValue();
    await concurrentDialog.getByLabel('Username',{exact:true}).fill('editoruser');
    await concurrentDialog.getByLabel('Access',{exact:true}).selectOption('editor');
    await btn(concurrentDialog,'Invite').click();
    await concurrentDialog.getByLabel('Role for editoruser').waitFor();
    await owner.goto(concurrentLink);await btn(owner,'Open in editor').click();
    await owner.locator('.office-frame').waitFor({state:'attached',timeout:90000});
    await owner.waitForFunction(()=>['Saved','Unsaved','Unsaved changes'].includes(document.querySelector('.office-status')?.textContent || ''),null,{timeout:90000});
    await editor.goto(concurrentLink);await btn(editor,'Open in editor').click();
    await editor.locator('.office-frame').waitFor({state:'attached',timeout:90000});
    await editor.waitForFunction(()=>['Saved','Unsaved','Unsaved changes'].includes(document.querySelector('.office-status')?.textContent || ''),null,{timeout:90000});
    for(const page of [owner,editor])await closeBrowserTab(page);
    await owner.waitForFunction(()=>[...sharedEditingSessions.values()][0]?.live?.officeReady,null,{timeout:20000});
    await editor.waitForFunction(()=>[...sharedEditingSessions.values()][0]?.live?.officeReady,null,{timeout:20000});
    async function typeAtEnd(page,text){
      await page.bringToFront();
      await page.frameLocator('.office-frame').locator('#qtcanvas').click();
      await page.keyboard.press('Control+End');
      await page.keyboard.type(text,{delay:30});
    }
    await Promise.all([typeAtEnd(owner,' AAAA'),typeAtEnd(editor,' BBBB')]);
    for(let i=0;i<50;i++){
      ownerDoc=await docText(owner);editorDoc=await docText(editor);
      if(ownerDoc===editorDoc && ownerDoc.includes('AAAA') && ownerDoc.includes('BBBB'))break;
      await owner.waitForTimeout(500);
    }
    assert.equal(ownerDoc,editorDoc);
    await owner.waitForTimeout(6000);
    await Promise.all([typeAtEnd(owner,' CCCC'),typeAtEnd(editor,' DDDD')]);
    for(let i=0;i<50;i++){
      ownerDoc=await docText(owner);editorDoc=await docText(editor);
      if(ownerDoc===editorDoc && ownerDoc.includes('CCCC') && ownerDoc.includes('DDDD'))break;
      await owner.waitForTimeout(500);
    }
    assert.equal(ownerDoc,editorDoc);
    assert.match(ownerDoc,/AAAA/);
    assert.match(ownerDoc,/BBBB/);
    assert.match(ownerDoc,/CCCC/);
    assert.match(ownerDoc,/DDDD/);
    const concurrentError=await owner.evaluate(()=>[...sharedEditingSessions.values()].map(session=>session.error).filter(Boolean).join(' | '));
    const editorError=await editor.evaluate(()=>[...sharedEditingSessions.values()].map(session=>session.error).filter(Boolean).join(' | '));
    assert.equal(concurrentError,'');
    assert.equal(editorError,'');
    console.log('PASS concurrent document inserts stay aligned after autosave');
  }finally{
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

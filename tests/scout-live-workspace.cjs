const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
test(async({page,call,type,pane})=>{
  const url=page.url();
  page.setDefaultTimeout(35000);
  const doc=await page.context().browser().newPage();
  await doc.setContent('<p>Scout PDF page</p>');
  const pdf=await doc.pdf();
  await doc.close();
  const data=await page.evaluate(async bytes=>{
    const space=create('Space','Research space');
    const folder={...create('Folder','Samples'),parent:space.id};
    const samples=Object.keys(types).filter(type=>!['Space','Folder','Chat','PDF'].includes(type)).map(type=>{
      const item=create(type,'Sample '+type);
      item.parent=folder.id;
      if(['Doc','Note','Snippet'].includes(type))item.content='Check '+item.name;
      if(type==='Sheet')item.content=[['Check sheet',18]];
      if(type==='Slide')item.content=[['Title','Check slide']];
      if(type==='Chart')item.content=assistantWrittenContent('Chart','[["Region","Count"],["West",12]]',item.name);
      return item;
    });
    const duplicate=create('Doc','Duplicate');
    save([...files,space,folder,...samples,duplicate,{...create('Note','Duplicate'),parent:folder.id},{...create('Doc','Sample Doc'),trash:true}]);
    const file={...create('PDF','Sample PDF',{annotations:[]}),parent:folder.id,officeExtension:'pdf'};
    const imported=await commitOfficeBlob(file,undefined,new Blob([new Uint8Array(bytes)],{type:'application/pdf'}),{background:true});
    return [...samples,imported].map(f=>({name:f.name,id:f.id,view:types[f.type][1]}));
  },[...pdf]);
  for(const [kind,title,view,child] of [['folder','Samples','Files','Sample Doc'],['space','Research space','Space','Samples']]){
    await type('Open the workspace '+kind+' named '+title);
    const library=pane(view);
    await library.locator('.scout-output-tools > span').filter({hasText:title}).waitFor();
    await library.locator('#file-section').getByText(child,{exact:true}).first().waitFor();
    await library.locator('.scout-pane-expand').click();
    await library.locator('.scout-pane-expand[aria-pressed=true]').waitFor();
    await library.getByTitle('Back to '+view,{exact:true}).click();
    await library.locator('.scout-output-tools').waitFor({state:'detached'});
    assert.equal(page.url(),url);
    console.log('PASS native '+kind+' with child, expansion and return to library');
  }
  for(const item of data){
    const {name,id,view}=item;
    await type('Open the workspace file named '+name);
    await page.waitForFunction(({view,id})=>document.querySelector('iframe[data-scout-view="'+view+'"]:not([hidden])')?.contentWindow.scoutFileContext?.()?.id===id,item);
    const toggle=pane(view).locator('.scout-pane-expand');
    await toggle.click();
    await pane(view).locator('.scout-pane-expand[aria-pressed=true]').waitFor();
    await toggle.click();
    await pane(view).locator('.scout-pane-expand[aria-pressed=false]').waitFor();
    assert.equal(page.url(),url);
    console.log('PASS',view,'opened by exact file, expanded, restored');
  }
  await type('Open file named Duplicate');
  await call.locator('.voice-caption').filter({hasText:'More than one file'}).waitFor();
  console.log('PASS trash excluded and duplicate titles require selection');
  await call.locator('.end-voice').click();
}).catch(e=>{console.error(e);process.exitCode=1;});

// Exercise the production composer and call transcript paths with disposable data.
// No network access outside the test server and no paid model.
const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const {randomBytes}=require('node:crypto');
const marker='indigo'+randomBytes(5).toString('hex');
const hidden='sealed'+randomBytes(5).toString('hex');
browserTest(open=>open(async page=>{
  const print=await page.context().newPage();
  await print.setContent('<p>Quarterly records</p><p style="break-before:page">'+marker+'</p>');
  const pdf=[...await print.pdf()];
  await print.close();
  const last=await page.evaluate(async({marker,hidden,pdf})=>{
    setWorkspacePreference('assistantModel','local');
    const folder=create('Folder','Release project');
    folder.tasks=[{id:crypto.randomUUID(),title:marker+' entry',status:'To do'}];
    const chat=create('Chat','Launch room',[{text:'Schedule '+marker}]);
    const book=create('Sheet','Forecast',{worksheets:[{name:'Hidden',hidden:true,rows:[[hidden]]},
      {name:'Visible',rows:[...Array.from({length:1010},()=>['Record']),[marker]]}]});
    const form=create('Form','Sign up',{description:'',questions:[marker],responses:[{text:hidden}]});
    const trash={...create('Doc','Removed',hidden),trash:true};
    for(const item of [chat,book,form])item.parent=folder.id;
    save([...files,folder,chat,book,form,trash]);
    if([form,book].some(f=>assistantFileText(f).includes(hidden)))throw Error('Hidden content in active file preview');
    const file=create('PDF','Quarterly report',{annotations:[]});
    await commitOfficeBlob({...file,officeExtension:'pdf'},undefined,new Blob([new Uint8Array(pdf)],{type:'application/pdf'}));
    const lib=await chartLibrary('workbook'),wb=lib.utils.book_new();
    lib.utils.book_append_sheet(wb,lib.utils.aoa_to_sheet([[marker]]),'April');
    lib.utils.book_append_sheet(wb,lib.utils.aoa_to_sheet([[hidden]]),'Sensitive');
    wb.Workbook={Sheets:[{Hidden:0},{Hidden:2}]};
    const bytes=lib.write(wb,{bookType:'xlsx',type:'array'});
    await commitOfficeBlob({...create('Sheet','Saved workbook'),officeExtension:'xlsx'},undefined,new Blob([bytes]));
    localStorage.setItem(crmStorageKey(),JSON.stringify([{id:crypto.randomUUID(),kind:'deal',name:'Deal '+marker,notes:hidden}]));
    workspaceRecords.push({type:'meeting',title:'Review '+marker},{type:'event',title:hidden,private:true},
      {type:'draft',title:'Brief '+marker,body:hidden});
    addedPlugins.add('Canva');
    return pluginApps.at(-1).name;
  },{marker,hidden,pdf});
  for(const voice of [false,true]){
    const ask=(q,context='workspace')=>turn(page,q,voice,{context,requireReply:true});
    const result=await ask('Search my workspace for '+marker);
    for(const name of ['Release project','Forecast','Sign up','Launch room','Quarterly report','Saved workbook'])assert.ok(result?.includes(name),result);
    for(const prefix of ['Deal ','Review ','Brief '])assert.ok(result.includes(prefix+marker),result);
    assert.ok(!result.includes('unavailable'),result);
    assert.match(await ask('List my added plugins'),/Canva/);
    assert.match(await ask('List my added plugins','off'),/limited access/i);
    const onlyPdf=await ask('Search my PDFs for '+marker);
    assert.match(onlyPdf,/Quarterly report/);
    assert.doesNotMatch(onlyPdf,/Launch room|Saved workbook/);
    const restricted=await ask('Search my workspace for '+hidden);
    assert.match(restricted,/No matches/i);
    assert.ok(!restricted.includes(hidden));
    const off=await ask('Search my workspace for '+marker,'off');
    assert.doesNotMatch(off,/Release project|Forecast|Sign up|Launch room|Quarterly report|Saved workbook/);
    assert.ok(!off.includes(marker));
    for(const [name,kind] of [['Stripe',/read-only/i],['Slack',/delivery destination only/i],
      ['Canva',/shortcut only/i],['Google Sheets',/file search/i],['Gmail',/mailbox/i],['Google Calendar',/calendar events/i],['Notion',/page search/i]])
      assert.match(await ask('Find plugin '+name,'off'),kind,name);
    assert.ok((await ask('List plugins page 38','off')).includes(last));
    assert.match(await ask('Which plugins are connected?','off'),/limited access/);
    console.log('PASS',voice?'call transcript':'typed chat','randomized deep search, restricted context, plugin categories and final page');
  }
})).catch(e=>{console.error(e);process.exitCode=1;});

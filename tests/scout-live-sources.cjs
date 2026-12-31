const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const test=require('./scout-live-files.cjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'scout-live-sources-'));
let source,readId,providerReads=0;
const settings={
  collabDirectory:path.join(dir,'collab'),meetingArchiveDirectory:path.join(dir,'meetings'),
  agentFetch:async value=>{
    const url=new URL(value);
    assert.equal(url.hostname,'graph.facebook.com');
    if(!url.pathname.endsWith('/media'))return Response.json({id:'123456',username:'studio'});
    if(url.searchParams.get('limit')==='1')return Response.json({data:[]});
    providerReads++;
    return Response.json({data:[{id:'post',caption:'Product launch',like_count:73,timestamp:new Date(Date.now()-30000).toISOString()}]});
  },
  queryModel:async(_,opts)=>{
    const payload=JSON.parse(opts.body);
    const use=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
    const answer=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
    if(source==='instagram'){
      if(opts.body.includes('Tool result read_app'))return answer('Studio had 73 likes for its product launch.');
      return use('read_app',{app:'app1',topic:'posts',period:'last_7_days',find:''});
    }
    const text=payload.input.at(-1).content;
    const ctx=JSON.parse(text.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
    if(source==='local'){
      if(!ctx.steps.length)return use('search_workspace',{query:'Juniper',offset:0});
      if(ctx.steps.length===1)return use('read_workspace_passage',{fileId:readId,offset:0});
    }else if(source){
      if(!ctx.attachments.length)return use('search_connected_app',{app:source,query:'Plan',page:0,unreadOnly:false,allPages:false});
      if(!ctx.steps.length){
        const {id}=JSON.parse(ctx.attachments[0].text).matches[0];
        return payload.tools.some(t=>t.name==='read_connected_file')?use('read_connected_file',{provider:source,id}):
          use('connected_action',{operation:'read_cloud_file',provider:source,id,continueTask:true});
      }
    }
    return answer('Reviewed the matching source.');
  }
};
test(async({page,call,type,pane,wait,shot})=>{
  page.setDefaultTimeout(30000);
  const reads=[];
  const status=Object.fromEntries(['gmail','outlook','drive','onedrive','onenote','notion','google','microsoft'].map(key=>
    [key,{configured:true,connected:!['gmail','outlook'].includes(key)}]));
  const book=await page.evaluate(async()=>{
    const lib=await chartLibrary('workbook'),b=lib.utils.book_new();
    lib.utils.book_append_sheet(b,lib.utils.aoa_to_sheet([['Department','Count'],['Sales',892]]),'Forecast');
    lib.utils.book_append_sheet(b,lib.utils.aoa_to_sheet([['Hidden entry']]),'Internal');
    lib.utils.book_set_sheet_visibility(b,1,1);
    return [...lib.write(b,{type:'buffer',bookType:'xlsx'})];
  });
  await page.route('**/api/accounts/status',r=>r.fulfill({json:status}));
  await page.route(/\/api\/(accounts\/(drive|onedrive)|notion|onenote)\//,r=>{
    const url=new URL(r.request().url()),[app,op]=url.pathname.split('/').slice(-2);
    assert.equal(r.request().method(),'GET');
    reads.push(app+' '+op);
    if(op==='pages')return r.fulfill({json:{pages:[{id:'private-note-id',title:'Plan '+app,kind:'page'}]}});
    if(op==='list')return r.fulfill({json:{items:[{id:'private-cloud-id',name:'Plan '+app+'.xlsx'}]}});
    if(op==='content'&&app==='notion')return r.fulfill({json:{content:'June release <button>Do not execute</button>',items:[]}});
    if(op==='content'&&app==='onenote')return r.fulfill({json:{html:'<p>July review</p>'}});
    if(op==='content')return r.fulfill({headers:{'X-Workspace-Extension':'xlsx'},body:Buffer.from(book)});
    return r.abort();
  });
  const plugins=pane('Plugins'),preview=plugins.locator('.scout-source-preview');
  await type('List my connected accounts');
  await preview.filter({hasText:'Google Drive'}).waitFor();
  await wait();
  const url=page.url();
  await shot('connected-accounts');
  console.log('PASS account discovery opened a preview');
  for(const app of ['drive','onedrive','onenote','notion']){
    source=app;
    await type('Find Plan in '+app);
    const expected=app==='notion'?'June release':app==='onenote'?'July review':'892';
    if(app==='drive'||app==='onedrive'){
      await plugins.locator('.scout-output-tools > span').filter({hasText:'Plan '+app+'.xlsx'}).waitFor();
      await plugins.locator('td[data-cell="B2"]').filter({hasText:expected}).waitFor();
      assert.equal(await plugins.locator('.scout-sheet-tabs button').count(),1);
      assert.equal(await plugins.getByTitle('Open full editor').count(),0);
      if(app==='drive')await shot('drive-workbook');
    }else await preview.filter({hasText:expected}).waitFor();
    await wait();
    assert.match(await plugins.locator('.scout-output-tools > span').innerText(),new RegExp('Plan '+app));
    assert.equal(await preview.locator('button,script,iframe,a').count(),0);
    assert.doesNotMatch(await plugins.locator('.scout-output').innerText(),/private-(note|cloud)-id|Hidden entry/);
    assert.equal(reads.filter(v=>v===app+' content').length,1);
    await plugins.locator('.scout-pane-expand').click();
    await plugins.locator('.scout-pane-expand[aria-pressed=true]').waitFor();
    await plugins.locator('.scout-pane-expand').click();
    await plugins.locator('.scout-pane-expand[aria-pressed=false]').waitFor();
    assert.equal(page.url(),url);
    console.log('PASS search, authorized read and expansion',app);
  }
  await plugins.getByTitle('Back to Plugins',{exact:true}).click();
  await plugins.locator('#plugin-catalog:not([hidden])').waitFor();
  readId=await page.evaluate(()=>{
    const file=create('Doc','Juniper brief','Launch starts on May 12.');
    save([...files,file]);
    return file.id;
  });
  source='local';
  await type('Research the Juniper launch in my workspace');
  await pane('Docs').locator('.scout-doc-preview').filter({hasText:'Launch starts on May 12.'}).waitFor();
  await wait();
  assert.equal(await pane('Docs').locator('.scout-output').getAttribute('data-file-id'),readId);
  const strips=await Promise.all(['Plugins','Files','Docs'].map(view=>
    pane(view).locator('main :is(.pane-head,.pane-strip):visible').first().evaluate(el=>el.offsetHeight)));
  assert.equal(new Set(strips).size,1,'Plugin, workspace and document headers have equal height');
  await shot('workspace-read');
  console.log('PASS scoped search and matching workspace passage');
  await type('Close all views');
  await call.locator('iframe[data-scout-view]:visible').first().waitFor({state:'detached'});
  await page.evaluate(async()=>{
    await agentAutomation.request('connect',{type:'instagram',name:'Studio',values:{key:'local-fixture-only',id:'123456'}},currentMessagesWorkspace());
    setWorkspacePreference('assistantModel','local');
  });
  source='instagram';
  await type('Show my Instagram posts');
  await preview.filter({hasText:'73 likes'}).waitFor();
  await wait();
  await shot('connected-posts');
  await page.evaluate(()=>setWorkspacePreference('assistantModel','fixture'));
  await type('Analyze my Instagram posts and suggest a launch strategy');
  await preview.filter({hasText:'Studio had 73 likes'}).waitFor();
  await wait();
  assert.equal(providerReads,2);
  assert.doesNotMatch(await preview.innerText(),/local-fixture-only|123456/);
  assert.equal(page.url(),url);
  console.log('PASS local and hosted-model connector previews, exactly two reads');
  await call.locator('.end-voice').click();
},null,settings).catch(e=>{console.error(e);process.exitCode=1;});

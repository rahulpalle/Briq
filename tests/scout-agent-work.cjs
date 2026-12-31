const toggleNotifications=require('./notification-menu.cjs');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const {mkdtemp,rm}=require('node:fs/promises');
const {join}=require('node:path');
const {tmpdir}=require('node:os');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'scout-work-'));
  const pause=Promise.withResolvers(),errors=[];
  const call=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const text=value=>Response.json({output:[{content:[{type:'output_text',text:value}]}]});
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',meetingArchiveDirectory:dir,queryModel:async(url,opts)=>{
    const payload=JSON.parse(opts.body);
    if(!payload.tools){
      if(payload.input.length===1){
        if(payload.input[0].content.includes('failed draft'))return Response.json({error:{message:'Fixture error'}},{status:502});
        if(payload.input[0].content.includes('proposal'))await pause.promise;
        return text('first draft');
      }
      if(payload.input[0].content.includes('proposal')){
        return text(JSON.stringify({text:'Checked and revised',files:[{type:'Doc',name:'Reviewed proposal',content:'For review'}],
          tasks:[{title:'Approve brief',assignee:'Ana',due:'2027-01-03'}]}));
      }
      return text('Checked and revised');
    }
    const content=payload.input.at(-1).content;
    const input=typeof content==='string'?content:content[0].text;
    const ctx=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
    if(input.includes('Review my layout')){
      const file=ctx.files.find(f=>f.name==='Page');
      if(!ctx.steps.length)return call('work_plan',{remaining:['Inspect layout'],check:'Read the image'});
      if(ctx.steps.length===1)return call('review_page',{fileId:file.id,page:1});
      if(!content[1]?.image_url.startsWith('data:image/jpeg;base64,'))return text('No image');
      return text('Rendered page received');
    }
    if(input.includes('Check a long plan')){
      if(ctx.steps.length===14)return text('Plan complete');
      return call('work_plan',{remaining:['Check item '+(ctx.steps.length+1)],check:'Check record'});
    }
    if(input.includes('Format my brief')){
      const file=ctx.files.find(f=>f.name==='Brief');
      if(!ctx.steps.length)return call('edit_workspace_file',{fileId:file.id,edit:{operation:'format_paragraph',find:'Missing heading',style:'heading1'},continueTask:true});
      assert.equal(ctx.steps[0].action,'Rejected edit');
      if(ctx.steps.length===1)return call('edit_workspace_file',{fileId:file.id,edit:{operation:'format_paragraph',find:'Agenda',style:'heading1'},continueTask:true});
      assert.equal(ctx.steps[1].action,'Completed edit');
      return call('edit_workspace_file',{fileId:file.id,edit:{operation:'insert_table',find:'Agenda',rows:[['Owner','Status'],['Sam','Open']]},continueTask:false});
    }
    if(input.includes('check my memory'))return text(JSON.stringify(ctx.memories || []));
    if(input.includes('Import my Drive file')){
      const attachment=ctx.attachments.find(s=>s.text.includes('matches'));
      if(!attachment)return call('search_connected_app',{app:'drive',query:'Plan'});
      const match=JSON.parse(attachment.text).matches[0];
      assert.notEqual(match.id,'provider-id');
      return call('connected_action',{operation:'import_cloud_file',id:match.id,provider:'drive',continueTask:false});
    }
    if(input.includes('Review OneNote')){
      if(!ctx.steps.length){
        if(!ctx.attachments.some(s=>s.text.includes('matches')))return call('search_connected_app',{app:'onenote',query:'Launch'});
        const match=JSON.parse(ctx.attachments.find(s=>s.text.includes('matches')).text).matches[0];
        return call('connected_action',{operation:'read_cloud_file',id:match.id,provider:'onenote',continueTask:true});
      }
      return text(JSON.parse(ctx.steps.at(-1).result).text);
    }
    return text('Unexpected request');
  }}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  try{
    const context=await browser.newContext();
    context.on('weberror',e=>errors.push(String(e.error())));
    let page=await context.newPage();
    const open=async()=>{
      await page.goto(base+'/recent');
      await page.evaluate(async()=>{
        await loadAssistantModels();
        setWorkspacePreference('assistantContext','workspace');
        openAssistantThread(null);
      });
    };
    await open();
    const ask=prompt=>page.evaluate(async text=>{
      await sendAssistantMessage(text);
      if($('assistant-status').textContent)throw Error($('assistant-status').textContent);
      return assistantConversation()?.content.at(-1).text;
    },prompt);
    const approve=async(title='Approve')=>page.locator('.scout-review, .workspace-dialog').getByRole('button',{name:title,exact:true}).click({timeout:10000});
    const remember=ask('Remember that my team is called Pacific');
    await approve('Remember');await remember;
    await page.reload();
    await page.evaluate(async()=>{await loadAssistantModels();openAssistantThread(null);});
    assert.match(await ask('check my memory'),/Pacific/);
    const forget=ask('Forget memory 1');await approve('Forget');await forget;
    assert.equal(await ask('check my memory'),'[]');
    console.log('PASS memory opt-in, new chat, reload and forget');
    const longPlan=ask('Check a long plan');
    await page.locator('.scout-review').getByRole('button',{name:'Continue'}).waitFor();
    assert.equal(await page.locator('#notifications-toggle .scout-count').isVisible(),false);
    await approve('Continue');
    assert.equal(await longPlan,'Plan complete');
    console.log('PASS paused and resumed a 14-step plan after approval');
    await page.evaluate(()=>openAssistantThread(null));
    const pending=ask('Please write my proposal in the background');
    await approve('Run in background');await pending;
    const id=await page.evaluate(()=>scoutPending()[0].thread);
    await page.close();pause.resolve();page=await context.newPage();await open();
    await page.waitForFunction(id=>assistantConversation(id)?.content.at(-1)?.text==='Checked and revised',id,{timeout:16000});
    assert.equal(await page.evaluate(()=>scoutPending().length),0);
    const menu=page.locator('#workspace-notifications');
    await page.locator('#assistant-prompt').fill('Unsent draft in a different chat');
    await toggleNotifications(page);
    const ready=menu.locator('[data-state=review]');
    assert.equal(await ready.count(),0);
    await toggleNotifications(page);
    await page.evaluate(id=>window.showScoutReceipt(id,assistantConversation(id).content.at(-1).id),id);
    const target=page.frameLocator('iframe.live-tab-body[data-nav-active]');
    const review=target.locator('#assistant-thread [data-scout-review]');
    await review.waitFor({timeout:8000});
    await page.waitForFunction(()=>document.querySelector('iframe.live-tab-body[data-nav-active]')?.contentDocument?.activeElement?.matches('[data-scout-review]'));
    assert.equal(await page.locator('#assistant-prompt').inputValue(),'Unsent draft in a different chat');
    assert.equal(await target.locator('#assistant-thread').getAttribute('data-rendered-thread'),id);
    const confirmReview=label=>target.locator('.scout-review').getByRole('button',{name:label,exact:true}).click({timeout:6000});
    const count=()=>page.evaluate(()=>files.filter(f=>f.name==='Reviewed proposal').length);
    assert.equal(await count(),0);
    await review.click();
    await confirmReview('Cancel');
    await target.locator('.scout-review').waitFor({state:'detached',timeout:2000});
    assert.equal(await count(),0);
    await review.click();
    await confirmReview('Save to workspace');
    await page.waitForFunction(()=>files.some(f=>f.name==='Reviewed proposal'),null,{timeout:4000});
    assert.equal(await count(),1);
    assert.equal(await page.evaluate(()=>files.find(f=>f.tasks?.some(t=>t.title==='Approve brief')).tasks[0].assignee),'Ana');
    assert.equal(await review.count(),0);
    await toggleNotifications(page);
    assert.equal(await ready.count(),0);
    assert.equal(await menu.locator('[data-state=saved]').count(),0);
    if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,'approved.png')});
    await toggleNotifications(page);
    await target.getByRole('button',{name:'View changes',exact:true}).last().click();
    await target.locator('button[data-scout-file][aria-label="Open Reviewed proposal"]').click();
    await page.waitForFunction(()=>scoutCurrentEditor()?.routeFile?.id===files.find(f=>f.name==='Reviewed proposal').id);
    assert.equal(await page.locator('#assistant-prompt').inputValue(),'Unsent draft in a different chat');
    await page.goto(base+'/recent');
    await page.evaluate(()=>loadAssistantModels());
    console.log('PASS background review after tab close, opening the correct receipt, preserving another draft, declining and then approving file and task creation');
    await page.evaluate(()=>openAssistantThread(null));
    await ask('check my memory');
    const failed=ask('Background task: Write a failed draft');
    await approve('Run in background');await failed;
    await page.evaluate(()=>openAssistantThread(null));
    await page.waitForFunction(async()=>{await scoutPollWork();return !scoutPending().length;},null,{timeout:10000});
    await toggleNotifications(page);
    const failure=menu.locator('[data-state=failed]').filter({hasText:'failed draft'});
    assert.equal(await failure.count(),0);
    assert.ok(!await menu.locator('[data-state=working]').count());
    assert.equal(await ready.count(),0);
    assert.equal(await count(),1);
    await toggleNotifications(page);
    console.log('PASS background provider failure reported once, without a false success or another save');
    await page.evaluate(()=>openAssistantThread(null));
    await page.evaluate(()=>{
      const doc=create('Doc','Brief',{html:'<p>Agenda</p><p>Keep this.</p>'});
      save([...files,doc]);
    });
    const formatting=ask('Format my brief with a heading and table');
    for(let i=0;i<3;i++)await approve();
    await formatting;
    await page.evaluate(async()=>{
      const check=(ok,message)=>{if(!ok)throw Error(message);};
      const brief=files.find(f=>f.name==='Brief');
      const pkg=await editableOfficePackage(await savedOfficeBlob(brief));
      const doc=pkg.doc('word/document.xml');
      check(pkg.nodes(doc,'pStyle').length && pkg.nodes(doc,'tbl').length && doc.documentElement.textContent.includes('Keep this.'),'Document styles and table');
      const file=create('Sheet','Totals',{worksheets:[{name:'Stats',rows:[['Price'],[4],[5]]}]});
      const sheet=await editableOfficePackage(excelPackage(file));
      await scoutPatchSheet(sheet,{operation:'set_formula',startCell:'A4',text:'=SUM(A2:A3)'});
      await scoutPatchSheet(sheet,{operation:'format_cells',startCell:'A1',width:1,height:1,style:'bold'});
      const xml=sheet.doc('xl/worksheets/sheet1.xml');
      check(sheet.nodes(xml,'f')[0].textContent==='SUM(A2:A3)' && sheet.nodes(xml,'c')[0].hasAttribute('s'),'Formula and style');
      for(const bad of ['=WEBSERVICE("https://example.test")','=HYPERLINK("test")','=[Book]Sheet!A2']){
        let rejected=false;try{scoutFormula(bad);}catch{rejected=true;}
        check(rejected,'Rejected external formula');
      }
      const deck=await editableOfficePackage(nativeExport.Slide[3](create('Slide','Talk',[['Start','Here'],['End','There']])));
      const main='ppt/presentation.xml';
      const first=()=>deck.linked(main,deck.nodes(deck.doc(main),'sldId')[0]);
      const original=first();
      scoutPatchCanvas(deck,'Slide',{operation:'position_shape',page:1,find:'Start',x:1,y:1,width:12,height:3});
      scoutPatchCanvas(deck,'Slide',{operation:'move_slide',page:1,to:2});
      check(first()!==original,'Slide order');
      const form=create('Form','Form');
      form.content=scoutPatchContent(form,{operation:'add_question',text:'New question'});
      check(scoutPatchContent(form,{operation:'rename_question',find:'New question',text:'How are you?'}).questions.includes('How are you?'),'Question edit');
      const db=create('Database','Work');
      db.content=scoutPatchContent(db,{operation:'append_rows',rows:[['A','To do']]});
      check(scoutPatchContent(db,{operation:'update_value',record:db.content.records[0].id,field:'Status',text:'Done'}).records[0].values.status==='Done','Record change');
      const chart=create('Chart','Report',assistantWrittenContent('Chart','[["Day","Total"],["Monday",1]]'));
      const review=await scoutRenderPage(chart,1,new AbortController().signal);
      check(review.image.startsWith('data:image/jpeg;base64,') && review.info.width>200,'Saved chart rendering');
      check(scoutPatchContent(chart,{operation:'update_value',record:'1',field:'Total',text:'3'}).rows[0][1]==='3','Chart edit');
    });
    console.log('PASS corrected a rejected edit, Doc edits, Sheet formulas and styles, slide arrangement, form, chart and database updates');
    const receipt=page.locator('#assistant-thread .assistant-assistant').last();
    await receipt.getByText('Edited 1 file',{exact:true}).waitFor();
    await receipt.getByRole('button',{name:'Undo',exact:true}).click();
    await receipt.getByText('Undone',{exact:true}).waitFor();
    const restored=await page.evaluate(()=>files.find(f=>f.name==='Brief'));
    assert.equal(restored.content.html,'<p>Agenda</p><p>Keep this.</p>');
    assert.ok(!restored.officeBlob);
    console.log('PASS one Undo restores the original document after multiple Office edits');
    await page.route('**/api/accounts/status',route=>route.fulfill({json:{onenote:{connected:true}}}));
    await page.route('**/api/onenote/**',route=>route.fulfill({json:route.request().url().includes('/pages')?{pages:[{title:'Launch',id:'private'}]}:{html:'<p>Reviewed launch</p>'}}));
    await page.evaluate(()=>assistantAttachments.set('p',{name:'Microsoft OneNote',plugin:true,key:'p',text:'Connected OneNote'}));
    const one=ask('Review OneNote');await approve('Read file');assert.match(await one,/Reviewed launch/);
    console.log('PASS reviewed OneNote read through simulated account');
    await page.route('**/api/accounts/status',route=>route.fulfill({json:{drive:{connected:true,email:'me@example.test'}}}));
    await page.route('**/api/accounts/drive/list**',route=>route.fulfill({json:{items:[{id:'provider-id',name:'Plan.xlsx'}]}}));
    const bytes=await page.evaluate(async()=>{
      assistantAttachments.set('drive',{name:'Google Drive',plugin:true,key:'drive',text:'Connected drive'});
      return Array.from(new Uint8Array(await excelPackage(create('Sheet','Plan',[['Month','Total'],['March',12]])).arrayBuffer()));
    });
    await page.route('**/api/accounts/drive/content?id=provider-id',route=>route.fulfill({headers:{'X-Workspace-Extension':'xlsx'},body:Buffer.from(bytes)}));
    const drive=ask('Import my Drive file');await approve('Import copy');await drive;
    assert.match(await page.evaluate(async()=>scoutWorkbookExcerpt(await savedOfficeBlob(files.find(f=>f.name==='Plan')))),/March/);
    console.log('PASS simulated Drive search and approved import using an opaque file reference');
    const plugin=operation=>page.evaluate(operation=>scoutPluginDirectory({operation,query:'Canva'},new AbortController()),operation);
    assert.ok((await plugin('search')).some(p=>p.name==='Canva' && p.connector==='canva'));
    const add=plugin('add_shortcut');await approve('Add shortcut');assert.equal((await add).shortcut,true);
    const remove=plugin('remove_shortcut');await approve('Remove shortcut');assert.equal((await remove).shortcut,false);
    console.log('PASS search for a connected app and add and remove its shortcut with approval');
    const pdf=await page.pdf({pageRanges:'1'});
    await page.evaluate(async bytes=>{
      const file=create('PDF','Page',{annotations:[]});
      await commitOfficeBlob({...file,officeExtension:'pdf'},undefined,new Blob([new Uint8Array(bytes)],{type:'application/pdf'}));
    },Array.from(pdf));
    assert.equal(await ask('Review my layout'),'Rendered page received');
    console.log('PASS visual review request contains a real rendered PDF page');
    const room=crypto.randomUUID(),secret=crypto.randomUUID(),url=base+'/api/meetings/'+room+'/';
    let headers={};
    const post=async (path,data={},status=200,extra={})=>{
      const response=await fetch(url+path,{method:'POST',headers:{...headers,'Content-Type':'application/json',...extra},body:JSON.stringify(data)});
      const result=await response.json();
      assert.equal(response.status,status,path+': '+result.error);
      return result;
    };
    await post('reserve',{secret});
    const host=await post('join',{hostKey:secret,name:'Host',access:'public'},201);
    headers={Authorization:'Bearer '+host.token,'X-Participant':host.id};
    await post('archive/scout/start',{},403);
    await post('archive/scout/start',{},409,{'X-Meeting-Archive':secret});
    await post('transcribing',{enabled:true});
    await post('state',{audio:true});
    await post('caption',{text:'Before consent'});
    const guest=await browser.newPage({permissions:['microphone']});
    guest.setDefaultTimeout(8000);
    await guest.route(url+'transcribe',route=>route.fulfill({json:{available:false}}));
    await guest.addInitScript(()=>{window.SpeechRecognition=class {
      start(){window.speechFixture=this;}
      abort(){window.speechFixture=null;}
    };});
    const press=name=>guest.getByRole('button',{name,exact:true}).click();
    await guest.goto(base+'/call.html#'+room);
    await guest.getByLabel('Your name').fill('Guest');
    await press('Join now');await press('Microphone');
    await press('More options');await press('Settings');await guest.locator('#settings-transcript').click();
    await guest.locator('#popup').getByRole('button',{name:'Transcript options',exact:true}).click();
    await guest.waitForFunction(()=>!!window.speechFixture);
    await guest.getByRole('button',{name:'Stop sharing my captions',exact:true}).waitFor();
    const start=page.evaluate(async ({room,secret})=>{
      const record={id:crypto.randomUUID(),type:'meeting',title:'Planning',when:'2026-03-01T09:00',end:'2026-03-01T10:00',
        url:location.origin+'/call.html#'+room,meetingArchiveAccess:secret};
      workspaceRecords.push(record);
      workspaceStorage.setItem(recordsKey,JSON.stringify(workspaceRecords));
      const request=new AbortController();
      request.thread=assistantConversation();
      request.events=new Map([[record.id,record]]);
      await scoutExternal({operation:'start_live_notes',id:record.id},request);
      return scoutPending().find(j=>j.live);
    },{room,secret});
    await approve('Start notes');
    const job=await start;
    await toggleNotifications(page);
    assert.equal(await page.locator('.scout-notice[data-state=live]').count(),0);
    await toggleNotifications(page);
    await post('caption',{text:'Do not include me'});
    await guest.waitForFunction(()=>window.speechFixture===null);
    assert.match(await guest.locator('#transcript-indicator').innerText(),/Scout notes/);
    await press('Share captions with meeting and Scout');
    const savedCaption=guest.waitForResponse(response=>response.url().endsWith('/caption') && response.ok());
    await guest.evaluate(()=>{
      const result=[{transcript:'Keep only this'}];
      result.isFinal=true;
      window.speechFixture.onresult({resultIndex:0,results:[result]});
    });
    await savedCaption;
    await page.evaluate(async()=>{await scoutPollWork();await scoutPollWork();});
    const read=()=>page.evaluate(()=>files.find(f=>f.scoutSession)?.content);
    assert.equal(await read(),'Guest: Keep only this');
    await page.evaluate(()=>openWorkspaceFile(files.find(f=>f.scoutSession),false,{nativeFileTab:true}));
    const live=page.locator('.note-writing-area');
    await live.waitFor({state:'visible',timeout:4000});
    await post('caption',{text:'While open',scoutSession:job.id});
    await page.evaluate(()=>scoutPollWork());
    assert.equal(await live.inputValue(),'Guest: Keep only this\nHost: While open');
    await page.close();
    await post('caption',{text:'Remember my task',scoutSession:job.id});
    await post('end');await guest.close();
    const archive=await fetch(url+'archive/scout/'+job.run,{headers:{'X-Meeting-Archive':secret}});
    assert.equal(archive.status,200);
    assert.equal((await archive.json()).entries.length,3);
    page=await context.newPage();await open();
    assert.ok(await page.evaluate(async()=>{
      const first=scoutPollWork(),second=scoutPollWork();
      await second;
      return first===second;
    }), 'Concurrent refreshes must wait for the same poll');
    assert.equal(await read(),'Guest: Keep only this\nHost: While open\nHost: Remember my task');
    await page.waitForFunction(async()=>{await scoutPollWork();return !scoutPending().length;},null,{timeout:8000});
    assert.equal(await page.evaluate(()=>files.find(f=>f.meetingId && f.scoutJob)?.content),'Checked and revised');
    await toggleNotifications(page);
    assert.equal(await page.locator('.scout-notice[data-state=live]').count(),0);
    assert.equal(await page.locator('.scout-notice').count(),0);
    if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,'meeting.png')});
    await toggleNotifications(page);
    console.log('PASS live meeting authorization, caption consent, no duplication, recovery after closing and quiet linked summary');
    await page.evaluate(()=>{
      const note=create('Note','Controls','Read this');
      save([...files,note]);
      openWorkspaceFile(note,false,{nativeFileTab:true});
      window.controlTest={request:new AbortController(),scope:assistantScope(undefined,'page')};
    });
    await page.locator('.note-writing-area').waitFor({state:'visible',timeout:4000});
    const control=action=>page.evaluate(async action=>scoutControl(action,controlTest.request,controlTest.scope),action);
    const listing=control({operation:'list'});
    await approve('Show controls');
    const {controls}=await listing;
    const readButton=controls.find(c=>c.label==='Read');
    assert.ok(readButton,JSON.stringify(controls.map(x=>x.label)));
    const click={operation:'click',value:'',id:readButton.id};
    const applying=control(click);await approve('Apply');
    const clicked=await applying;
    assert.equal(clicked.controls.find(c=>c.label==='Read').pressed,'true');
    assert.equal(clicked.verified,true);
    await assert.rejects(control(click),/current control/);
    console.log('PASS real Note editor controls, reviewed click and stale control rejection');
    assert.deepEqual(errors,[]);
  }finally{await browser.close();server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1});

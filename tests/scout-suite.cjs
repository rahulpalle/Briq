const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const errors=[],calls=[];
  const started=Promise.withResolvers(),resume=Promise.withResolvers();
  const call=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,opts)=>{
    const req=JSON.parse(opts.body),input=req.input.at(-1).content;
    const ctx=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
    const prompt=input.split('User request:\n').at(-1);
    calls.push(prompt);
    const current=ctx.files.find(f=>f.current);
    if(prompt.includes('Rewrite the selected')){
      assert.deepEqual(ctx.selection,{text:'Original'});
      assert.equal(ctx.files.length,0);
      return call('edit_office_selection',{replacement:'Updated'});
    }
    if(prompt.includes('plan the review')){
      if(!ctx.steps.length){
        assert.ok(current && current.open);
        assert.match(ctx.page.text,/Pending edits/);
        return call('edit_workspace_file',{fileId:current.id,edit:{operation:'replace_text',find:'Original',text:'Revised'},continueTask:true});
      }
      assert.match(ctx.page.text,/Revised/);
      return call('run_workspace_actions',{continueTask:false,actions:[
        {action:'write_file',fileType:'Slide',name:'Review deck',destination:'',text:JSON.stringify([['Overview','Revised'],['Next','Pending edits']])},
        {action:'schedule_meeting',title:'Team sync',start:'2030-01-02T09:00',end:'2030-01-02T09:45'},
        {action:'meeting_notes',event:'Team sync',text:'Review the launch plan.'},
        {action:'draft_email',to:'user@example.test',subject:'Team sync',body:'Please review.'}
      ]});
    }
    if(prompt.includes('saved transcript')){
      if(!ctx.steps.length)return call('inspect_suite',{source:'calendar',start:'2030-01-02',end:'2030-01-03',id:''});
      const event=JSON.parse(ctx.steps[0].result)[0];
      if(ctx.steps.length===1)return call('inspect_suite',{source:'meeting_materials',id:event.id,start:'',end:''});
      assert.doesNotMatch(input,/meetingArchiveAccess/);
      assert.match(ctx.steps[1].result,/Send the forecast/);
      return call('run_workspace_actions',{actions:[{action:'meeting_notes',event:event.id,text:'Action item: Send the forecast.'}]});
    }
    if(prompt.includes('our sync')){
      if(!ctx.steps.length)return call('inspect_suite',{source:'calendar',start:'2030-01-02',end:'2030-01-03',id:''});
      const event=JSON.parse(ctx.steps.at(-1).result)[0];
      assert.equal(event.title,'Team sync');
      assert.ok(!input.includes('meetingArchiveAccess'));
      return call('run_workspace_actions',{actions:[{action:'reschedule_event',event:event.id,start:'2030-01-02T11:00',end:''}]});
    }
    if(prompt.includes('calendar invitation'))return call('connected_action',{operation:'create_event',provider:'google',start:'2030-01-02T10:00',end:'2030-01-02T11:00',subject:'Roadmap',body:'Plan',to:'user@example.test',video:true});
    if(prompt.includes('follow-up task')){
      if(!ctx.steps.length){
        assert.equal(ctx.page,null);assert.deepEqual(ctx.files,[]);
        return call('run_workspace_actions',{actions:[
          {action:'write_file',fileType:'Database',name:'Owners',text:'[["Draft","To do","2030-02-04"]]',destination:''},
          {action:'write_file',fileType:'Snippet',name:'Template',text:'"Summary"',destination:''}
        ],continueTask:true});
      }
      const snippet=ctx.files.find(row=>row.name==='Template');
      assert.ok(snippet);
      return call('edit_workspace_file',{fileId:snippet.id,edit:{operation:'append_text',text:'Approved'}});
    }
    if(prompt.includes('background')){
      const target=ctx.files.find(f=>f.name==='Research');
      assert.ok(target?.open && !target.current);
      if(prompt.includes('race')){
        started.resolve();
        await resume.promise;
      }
      return call('edit_workspace_file',{fileId:target.id,edit:{operation:'append_text',text:'Reviewed'},continueTask:false});
    }
    if(prompt.includes('open file')){
      assert.ok(current);
      return call('edit_workspace_file',{fileId:current.id,edit:{operation:'append_text',text:'Final paragraph'},continueTask:false});
    }
    throw Error('Unexpected prompt '+prompt);
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    const page=await browser.newPage({viewport:{width:1480,height:900}});
    page.on('pageerror',e=>{console.error(e);errors.push(e.message)});
    page.setDefaultTimeout(12000);
    await page.goto(base+'/recent');
    await require('./delegate-scout.cjs')(page);
    const ids=await page.evaluate(async()=>{
      await loadAssistantModels();
      const items=[create('Note','Brief','Original'),create('Doc','Working','Original'),create('Drawing','Draft'),create('Slide','Talk',[['Heading','Body']])];
      save([...files,...items]);
      openAssistantThread(null);
      openWorkspaceFile(items[0],false,{nativeFileTab:true});
      return items.map(f=>f.id);
    });
    const ask=async prompt=>{
      const status=await page.evaluate(async text=>{
        await sendAssistantMessage(text);
        return [$('assistant-status').textContent,assistantConversation()?.content.at(-1)?.text];
      },prompt);
      assert.equal(status[0],'',JSON.stringify({prompt,status,calls}));
      return status[1];
    };
    async function delegated(prompt){
      let timer;
      try{
        await Promise.race([ask(prompt),new Promise((_,reject)=>{
          timer=setTimeout(()=>reject(Error('Delegated work stalled: '+prompt)),30000);
        })]);
        assert.equal(await page.locator('.scout-review').count(),0);
      }finally{clearTimeout(timer);}
    }
    await page.locator('.note-writing-area').fill('Original\nPending edits');
    // Delegated mode should save the unsent draft without a second prompt.
    await delegated('Edit my brief and plan the review with slides, meeting notes and email');
    const state=await page.evaluate(id=>({
      text:scoutStoredFile(id).content,records:workspaceRecords,deck:files.find(f=>f.name==='Review deck'),notes:files.filter(f=>f.meetingId)
    }),ids[0]);
    assert.equal(state.text,'Revised\nPending edits');
    assert.equal(state.deck.content.length,2);
    const meeting=state.records.find(r=>r.title==='Team sync' && r.type==='meeting');
    assert.ok(meeting.url && meeting.meetingArchiveAccess);
    assert.ok(state.records.some(r=>r.type==='draft'));
    assert.ok(state.notes.some(n=>n.meetingId===meeting.id));
    console.log('PASS unsaved note, model follow-up, deck, reserved meeting, linked notes and draft');
    await page.evaluate(()=>setWorkspacePreference('assistantContext','workspace'));
    await ask('Move our sync to 11');
    assert.equal(await page.evaluate(id=>workspaceRecords.find(r=>r.id===id).end,meeting.id),'2030-01-02T11:45');
    const receipt=page.locator('#assistant-thread .assistant-assistant').last();
    assert.equal(await receipt.locator('.st-list .st-text').filter({hasText:/^Reviewed 1 event$/}).count(),1);
    assert.equal(await receipt.locator('.st-list .st-calendar').count(),1);
    assert.equal(await receipt.locator('.st-list').getByText('Checked calendar',{exact:true}).count(),0);
    await receipt.getByRole('button',{name:'Undo',exact:true}).click();
    await receipt.getByText('Undone',{exact:true}).waitFor();
    assert.equal(await page.evaluate(id=>workspaceRecords.find(r=>r.id===id).when,meeting.id),'2030-01-02T09:00');
    await page.route('**/api/meetings/*/archive**',route=>{
      assert.equal(route.request().headers()['x-meeting-archive'],meeting.meetingArchiveAccess);
      const summary=route.request().url().endsWith('/latest/summary');
      return route.fulfill({json:summary?{notes:'Budget',transcript:'Send the forecast'}:
        {sessions:[{id:'old',created:'2029-12-01'},{id:'latest',created:'2030-01-02'}]}});
    });
    await delegated('Add action items from the saved transcript of Team sync');
    assert.match(await page.evaluate(id=>files.find(f=>f.meetingId===id).content,meeting.id),/launch plan.*\nAction item: Send the forecast/);
    console.log('PASS approved transcript lookup and append to existing linked meeting notes');
    let invited=0;
    await page.route('**/api/calendars/**',route=>{
      if(route.request().method()==='GET')return route.fulfill({json:{google:{connected:true,email:'organizer@example.test'}}});
      const data=route.request().postDataJSON();
      assert.deepEqual(data.guests,['user@example.test']);assert.equal(data.video,true);
      assert.equal(data.title,'Updated roadmap');
      invited++;return route.fulfill({json:{ok:true}});
    });
    // The page can cache the disconnected status before Playwright installs the fixture.
    await page.evaluate(()=>{calendarAccountsCache=null;});
    const invite='Prepare a Google calendar invitation for the roadmap';
    let op=ask(invite).catch(e=>e.message);
    await page.locator('.scout-review').getByRole('button',{name:'Cancel',exact:true}).click();
    assert.match(await op,/Cancelled/);assert.equal(invited,0);
    op=ask(invite);
    const inviteReview=page.locator('.scout-review');
    await inviteReview.getByRole('button',{name:'Edit',exact:true}).click();
    await inviteReview.getByLabel('Title',{exact:true}).fill('Updated roadmap');
    await inviteReview.getByRole('button',{name:'Create event',exact:true}).click();
    await op;assert.equal(invited,1);
    const invitedCard=page.locator('#assistant-thread .scout-file-card').filter({hasText:'Updated roadmap'});
    assert.equal(await invitedCard.count(),1);
    assert.match(await invitedCard.innerText(),/Google Calendar/);
    assert.equal(await invitedCard.locator('.scout-schedule-selected').count(),1);
    console.log('PASS calendar lookup, duration, undo, rejected and accepted simulated Google invite');
    await page.evaluate(async ids=>{
      const request=new AbortController();
      for(const [id,edit,text] of [
        [ids[2],{operation:'add_shape',shape:'rect',text:'Milestone',x:1,y:1,width:4,height:3},'Milestone'],
        [ids[3],{operation:'replace_text',find:'Body',text:'Summary'},'Summary']
      ]){
        const updated=await scoutApplyHere(scoutStoredFile(id),edit,request);
        if(!updated.officeExcerpt.includes(text))throw Error(updated.officeExcerpt);
      }
      setWorkspacePreference('assistantContext','page');
      openWorkspaceFile(scoutStoredFile(ids[1]));
    },ids);
    console.log('PASS Drawing and Slides native packages');
    // Office owns the prepared engine in the top window. Notes still use live tabs.
    await page.locator('.office-frame:not([data-opening])').waitFor({timeout:90000});
    const canvas=page.frameLocator('.office-frame').locator('#qtcanvas');
    await page.waitForFunction(async()=>{
      const editor=scoutCurrentEditor();
      await editor.requestContext();
      return editor.readFile().officeExcerpt.trim()==='Original';
    });
    await page.waitForTimeout(1800);
    await canvas.evaluate(el=>{el.focus();officeThread.postMessage({kind:'move-text-cursor',boundary:'end',extend:false})});
    await page.evaluate(()=>scoutCurrentEditor().requestContext());
    // Insert in one editor operation so key events cannot race the initial focus change.
    await canvas.evaluate(()=>officeThread.postMessage({kind:'paste-content',parts:[{type:'text/plain',data:' unsaved'}],preferNative:false}));
    await page.waitForFunction(async()=>{
      const editor=scoutCurrentEditor();
      await editor.requestContext();
      return editor.dirty() && editor.readFile().officeExcerpt.includes('unsaved');
    },null,{timeout:15000,polling:100});
    const beforeText=await page.evaluate(async()=>{
      const editor=scoutCurrentEditor();
      await editor.requestContext();
      return editor.readFile().officeExcerpt;
    });
    assert.match(beforeText,/Original unsaved/);
    await ask('Please edit the open file by appending a final paragraph');
    const saved=await page.evaluate(id=>scoutStoredFile(id).officeExcerpt,ids[1]);
    assert.ok(saved.includes(beforeText.trim()),JSON.stringify({beforeText,saved}));assert.match(saved,/Final paragraph/);
    await page.locator('.office-frame:not([data-opening])').waitFor({timeout:90000});
    assert.match(await page.evaluate(async()=>{const e=scoutCurrentEditor();await e.requestContext();return e.readFile().officeExcerpt;}),/Final paragraph/);
    console.log('PASS active native Doc, unsaved edits preserved and live editor refreshed');
    await page.evaluate(async id=>{
      const doc=scoutStoredFile(id);
      for(const type of ['Slide','Note','Sheet']){
        const copy=await assistantBuildArtifact(type,'Convert Working',[{name:doc.name,file:doc,text:assistantFileText(doc)}],null,null,crypto.randomUUID());
        const text=type==='Sheet'?await scoutWorkbookExcerpt(await savedOfficeBlob(copy)):assistantFileText(copy);
        if(copy.id===id || copy.type!==type || !text.includes('Final paragraph'))throw Error('Missing content in '+type);
      }
      const form=create('Form'),db=create('Database'),snippet=create('Snippet','Code','const a = 0;');
      const report=create('Chart','Weekly',assistantWrittenContent('Chart','[["Day","Total"],["Friday",5]]'));
      save([...files,form,db,snippet,report]);
      const request=new AbortController();
      for(const [file,edit,check] of [
        [form,{operation:'add_question',text:'Title?'},v=>v.fields.at(-1).label==='Title?'],
        [db,{operation:'append_rows',rows:[['Review','To do','2030-01-02']]},v=>v.records[0].values.name==='Review'],
        [snippet,{operation:'replace_text',find:'0',text:'7'},v=>v==='const a = 7;'],
        [report,{operation:'append_rows',rows:[['Saturday',7]]},v=>v.rows[1][1]==='7']
      ])if(!check((await scoutApplyHere(file,edit,request)).content))throw Error(file.type);
    },ids[1]);
    console.log('PASS Doc to slides, notes and workbook, Form, Database, Snippet and Chart changes');
    const pdfPage=await browser.newPage();
    await pdfPage.setContent('<h1>Quarterly planning</h1>');
    const bytes=await pdfPage.pdf();
    await pdfPage.close();
    await page.evaluate(async bytes=>{
      const pdf=await commitOfficeBlob({...create('PDF','Budget',{annotations:[]}),officeExtension:'pdf'},undefined,new Blob([new Uint8Array(bytes)],{type:'application/pdf'}));
      const request=new AbortController();
      if(!(await scoutPdf(pdf,request.signal)).text.includes('Quarterly planning'))throw Error('Missing PDF text');
      const marked=await scoutApplyHere(pdf,{operation:'add_page_note',page:1,text:'Confirm budget'},request);
      if(marked.officeBlob!==pdf.officeBlob || marked.content.annotations[0].text!=='Confirm budget')throw Error('Invalid annotation');
    },[...bytes]);
    console.log('PASS PDF text and page annotations preserve the original bytes');
    await page.goto(base+'/recent');
    const target=await page.evaluate(async()=>{
      await loadAssistantModels();
      openAssistantThread(null);
      setWorkspacePreference('assistantContext','tabs');
      const note=create('Note','Research','First line');
      save([...files,note]);openWorkspaceFile(note);
      return note.id;
    });
    const frame=page.frameLocator('iframe.live-tab-body[data-nav-active]');
    const noteBox=frame.locator('.note-writing-area');
    await noteBox.waitFor();
    await page.evaluate(id=>openWorkspaceFile(scoutStoredFile(id)),ids[0]);
    await page.waitForFunction(id=>scoutCurrentEditor()?.routeFile?.id===id,ids[0]);
    assert.match(await ask('Append to background Research'),/I updated “Research”/);
    assert.equal(await page.evaluate(id=>scoutStoredFile(id).content,target),'First line\nReviewed');
    assert.equal(await noteBox.inputValue(),'Revised\nPending edits');
    const racing=ask('Test race in background Research').catch(e=>e.message);
    await Promise.race([started.promise,racing.then(msg=>{throw Error(msg)})]);
    await page.evaluate(id=>{
      const editor=scoutOwner(id).scoutEditorHere();
      const box=editor.form.querySelector('.note-writing-area');
      box.value='Later change';box.dispatchEvent(new Event('input',{bubbles:true}));
    },target);
    resume.resolve();
    assert.match(await racing,/New edits appeared|file changed/);
    assert.equal(await page.evaluate(id=>scoutOwner(id).scoutEditorHere().readFile().content,target),'Later change');
    await page.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    await ask('Create project materials and complete a follow-up task');
    assert.equal(await page.evaluate(()=>files.find(f=>f.name==='Template').content),'Summary\nApproved');
    await page.evaluate(()=>{
      setWorkspacePreference('assistantContext','tabs');
      setWorkspacePreference('assistantActions','false');
    });
    assert.match(await ask('Append "Disallowed"').catch(e=>e.message),/Enable workspace actions/);
    assert.equal(await noteBox.inputValue(),'Revised\nPending edits');
    console.log('PASS background edits, concurrent user typing, disabled actions');
    await page.evaluate(()=>{
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','local');
    });
    await ask('Create project "Launch", then add task "Check notes" to "Launch" assigned to "Sam" due 2030-01-05, then mark "Check notes" done in "Launch"');
    assert.equal(await page.evaluate(()=>files.find(f=>f.name==='Launch').tasks[0].status),'Done');
    assert.match(await ask('Create folder "Never committed", then move "missing" to "Never committed"').catch(e=>e.message),/Could not find/);
    assert.equal(await page.evaluate(()=>files.some(f=>f.name==='Never committed')),false);
    await ask('Rename "Brief" to "Launch notes", then star "Launch notes"');
    assert.equal(await page.evaluate(()=>scoutCurrentEditor().readFile().name),'Launch notes');
    assert.ok(await page.evaluate(()=>files.find(f=>f.name==='Launch notes').starred));
    const cancel=ask('Cancel meeting "Team sync"');
    await page.locator('.scout-review button').last().click();
    await cancel;
    assert.equal(await page.evaluate(id=>workspaceRecords.some(r=>r.id===id),meeting.id),false);
    console.log('PASS task creation and completion, rollback, rename and star in a tab, confirmed cancellation');
    await page.evaluate(async id=>{
      setWorkspacePreference('assistantActions','true');
      const replies=[],prompts=[];
      const request=Object.assign(new AbortController(),{mailItems:new Map(),mailProviders:new Set(['gmail']),rooms:new Map(),cloudEvents:new Map()});
      const allowed=new Set([id]);
      workspaceConfirm=async message=>{prompts.push(message);return true;};
      pluginAccounts.gmail={connected:true,email:'test@example.test'};
      accountRequest=async(p,a,d)=>{replies.push({p,a,d});return a==='draft'?{id:'draftID'}:{ok:true};};
      collabRequest=async(a,q,d)=>{
        if(a==='inbox')return {rooms:[{id:'room',name:'Team',members:['Test']}]};
        replies.push({a,q,d});return {ok:true};
      };
      cloudCalendarRequest=async(path,method,data)=>{
        if(path==='status')return {microsoft:{connected:true,email:'organizer@example.test'}};
        if(!method)return {events:[{id:'eventID',title:'Planning',guests:[],editable:true,etag:'current',start:'2030-01-01T12:00:00Z'}]};
        replies.push({a:method,d:data});return {ok:true};
      };
      calendarAccountsCache=null;
      await scoutExternal({operation:'send_email',to:'person@example.test',provider:'gmail',subject:'Agenda',body:'Please review.',attachment:id},request,allowed);
      if(request.notificationTarget.folder!=='sent' || request.notificationTarget.provider!=='gmail')throw Error('Wrong sent destination');
      if(!replies[0].d.attachments[0].base64.startsWith('UEs') || replies[1].d.id!=='draftID')throw Error('Mail attachment');
      request.mailItems.set('token',{provider:'gmail',id:'mailID',from:'A',subject:'Topic'});
      await scoutExternal({operation:'star_email',provider:'gmail',id:'token'},request,allowed);
      if(request.notificationTarget.messageId!=='mailID' || request.notificationTarget.folder!=='starred')throw Error('Wrong starred mail link');
      request.rooms.set('room',{name:'Team',members:['Test']});
      await scoutExternal({operation:'send_message',id:'room',body:'Update'},request,allowed);
      if(request.notificationTarget.roomId!=='room')throw Error('Wrong conversation link');
      for(const operation of ['move_event','cancel_event']){
        const [event]=await scoutInspect({source:'microsoft',start:'2030-01-01',end:'2030-01-04'},request);
        await scoutExternal({operation,id:event.id,provider:'microsoft',start:'2030-01-02T10:00',end:'2030-01-02T11:00'},request,allowed);
        if(request.notificationTarget.provider!=='microsoft' || (operation==='move_event' && request.notificationTarget.day!=='2030-01-02'))throw Error('Wrong calendar link');
        if(replies.at(-1).d.etag!=='current')throw Error('Missing calendar version');
      }
      if(prompts.length!==7 || replies.map(r=>r.a).join()!=='draft,send,star,send,PATCH,DELETE')throw Error('Incorrect request sequence');
      for(const rooms of [[],[{id:'room',name:'Team',members:['Test','Another']}]]){
        collabRequest=async action=>{if(action==='inbox')return {rooms};throw Error('Unexpected post');};
        let blocked=false;
        // Use a new message so duplicate suppression cannot mask the membership check.
        try{await scoutExternal({operation:'send_message',id:'room',body:'Follow-up'},request,allowed);}
        catch(e){blocked=e.message.includes('Nothing was sent');}
        if(!blocked)throw Error('Revoked room access or membership change did not block posting.');
      }
    },ids[1]);
    console.log('PASS simulated mailbox attachments, star, chat send and Microsoft reschedule/cancel with review');
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1});

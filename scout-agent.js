// Resolve editors in their own browsing context. Only Briq's same-origin app frames
// participate. File access is still restricted by the conversation's reading scope.
function scoutEditorHere(){return typeof activeEditor==='undefined'?null:activeEditor;}
function scoutHost(){
  return window.frameElement?.matches('iframe.live-tab-body, iframe#scout-chat-drawer') ? window.parent : window;
}
function scoutCurrentEditor(){
  const host=scoutHost();
  if(host.document.querySelector('#settings-dialog[open]'))return null;
  const current=host.document.querySelector('iframe.live-tab-body[data-nav-active]:not([hidden])');
  // contentDocument is null for cross-origin previews or an unloading tab.
  return current ? current.contentDocument?.defaultView?.scoutEditorHere?.() : host.scoutEditorHere?.();
}
function scoutEditors(){
  const host=scoutHost();
  return [host,...Array.from(host.document.querySelectorAll('iframe.live-tab-body'),frame=>frame.contentDocument?.defaultView)]
    .map(owner=>({owner,editor:owner?.scoutEditorHere?.()})).filter(item=>item.editor);
}
function scoutOwner(id){
  const matches=scoutEditors().filter(({editor})=>editor.routeFile?.id===id);
  if(matches.length>1)throw Error('This file is open twice. Close one copy before editing.');
  return matches[0]?.owner || window;
}
function scoutStoredFile(id){
  return files.find(file=>file.id===id && !file.trash);
}
function scoutCheckRequest(request){
  request.signal.throwIfAborted();
  if(!assistantActionsEnabled())throw Error('Enable workspace actions to make changes.');
  if(request.scopeMode && request.scopeMode!==assistantReadingMode())throw Error('Your reading scope changed. Retry with the new scope.');
  if(request.thread && !assistantConversation(request.thread.id))throw Error('This conversation is no longer available.');
}
function scoutEditableFile(file){
  return scoutEditableOfficeFile(file) || (file && !file.trash && !file.sharedDocument &&
    ['Note','Snippet','Chart','Form','Database','PDF'].includes(file.type) && !existingSharedId(file));
}
function scoutCheckVersion(editor,request){
  const snapshot=request.versions.get(editor.routeFile.id);
  if(!snapshot || snapshot.editor!==editor || snapshot.version!==editor.scoutVersion?.())
    throw Error('New edits appeared during this request. Ask Scout again to include them.');
}
async function scoutCheckpoint(editor,request){
  scoutCheckRequest(request);
  if(!editor?.saveForInsertion || !editor.dirty() && !editor.isNew())return;
  if(!autosaveEnabled() && !await workspaceConfirm('Save your current changes to “'+editor.readFile().name+'” before Scout edits it?', 'Save and continue'))
    throw Error('Cancelled before editing.');
  scoutCheckRequest(request);
  scoutCheckVersion(editor,request);
  await editor.saveForInsertion();
  if(editor.dirty())throw Error('The file changed while saving. Try again.');
}
function scoutSyncFiles(){
  files=folderRecords(JSON.parse(workspaceStorage.getItem('synchronous.files') || '[]'));
}
function scoutReplaceOnce(text,find,value){
  if(typeof find!=='string' || !find || !text.includes(find) || text.indexOf(find,text.indexOf(find)+1)>=0)
    throw Error('Choose a passage that occurs exactly once.');
  return text.replace(find,()=>value);
}
// PDFs keep their original bytes. Read only the text layer and store page notes
// in the same annotation list used by the reader.
async function scoutPdf(file,signal,readText=true,upload){
  const engine=await pdfEngine();
  const data=await (upload || await savedOfficeBlob(file)).arrayBuffer();
  const loader=engine.getDocument({data,isEvalSupported:false});
  try{
    const doc=await loader.promise;
    const lines=[doc.numPages+' pages'];
    let length=0;
    if(readText){
      for(let page=1;page<=doc.numPages;page++){
        signal.throwIfAborted();
        if(page>40 || length>=11000){lines.push('[Excerpt only]');break;}
        const text=(await (await doc.getPage(page)).getTextContent()).items.map(t=>t.str).join(' ');
        lines.push('Page '+page+': '+text.slice(0,11000-length));
        length+=text.length;
      }
      for(const mark of file.content.annotations)lines.push('Page '+mark.page+' '+mark.kind+': '+mark.text);
    }
    return {pages:doc.numPages,text:lines.join('\n')};
  }finally{await loader.destroy();}
}
function scoutPatchContent(file,edit){
  const data=structuredClone(file.content);
  const {operation,text,rows}=edit;
  if(file.type==='Note' || file.type==='Snippet'){
    if(typeof text==='string' && typeof data==='string'){
      if(operation==='append_text' && text.trim())return [data,text].filter(Boolean).join('\n');
      if(operation==='replace_text')return scoutReplaceOnce(data,edit.find,text);
    }
  }
  if(file.type==='PDF' && operation==='add_page_note' && text?.trim()){
    data.annotations.push({id:crypto.randomUUID(),kind:'note',page:edit.page,text,rects:[]});
    if(!validPdfMarks(data))throw Error('Invalid page note.');
    return data;
  }
  if(file.type==='Form' && operation==='rename_question' && text?.trim()){
    const index=data.questions.indexOf(edit.find);
    if(index<0 || data.questions.lastIndexOf(edit.find)!==index)throw Error('Choose one unique question.');
    data.questions[index]=text;
    if(data.fields)data.fields[index].label=text;
    return data;
  }
  if(operation==='update_value' && typeof text==='string'){
    if(file.type==='Database'){
      const row=data.records.find(r=>r.id===edit.record);
      const fields=data.fields.filter(f=>f.name===edit.field);
      if(!row || fields.length!==1)throw Error('Choose one database record and field.');
      const field=fields[0];
      if(!text)delete row.values[field.id];
      else row.values[field.id]=field.type==='number'?Number(text):field.type==='checkbox'?JSON.parse(text):text;
      if(!validBriqDatabase(data))throw Error('The change does not match the database schema.');
      return data;
    }
    if(file.type==='Chart'){
      if(data.source?.sheetId || data.source?.url || data.source?.databaseId)throw Error('Edit the linked data source instead.');
      const column=data.columns.indexOf(edit.field),row=data.rows[Number(edit.record)-1];
      if(!row || column<0 || data.columns.lastIndexOf(edit.field)!==column)throw Error('Choose one chart row and column.');
      row[column]=text;
      if(!validChartReport(data))throw Error('Invalid chart value.');
      return data;
    }
  }
  if(file.type==='Form' && operation==='add_question' && text?.trim()){
    if(!data.fields)data.fields=data.questions.map(label=>({id:crypto.randomUUID(),label,type:'text',required:false,options:[]}));
    data.fields.push({id:crypto.randomUUID(),label:text,type:'text',required:false,options:[]});
    data.questions=data.fields.map(f=>f.label);
    return data;
  }
  if(operation==='append_rows' && Array.isArray(rows) && rows.length && rows.length<=500 && rows.every(row=>Array.isArray(row) && row.every(c=>typeof c==='string' || Number.isFinite(c)))){
    if(file.type==='Chart' && rows.every(row=>row.length===data.columns.length)){
      if(data.source?.sheetId || data.source?.url || data.source?.databaseId)throw Error('Edit the linked data source so the next refresh keeps your changes.');
      data.rows.push(...rows.map(row=>row.map(String)));
      if(!validChartReport(data))throw Error('The new rows do not match this report.');
      return data;
    }
    if(file.type==='Database'){
      for(const row of rows){
        if(row.length>data.fields.length)throw Error('Use the database column order.');
        const values=Object.fromEntries(row.flatMap((v,i)=>v===''?[]:[[data.fields[i].id,v]]));
        data.records.push({id:crypto.randomUUID(),values});
      }
      if(!validBriqDatabase(data))throw Error('The new records do not match this database.');
      return data;
    }
  }
  throw Error('That change does not match this file type or data layout.');
}
function scoutCommitContent(file,next){
  const editor=activeEditor?.routeFile?.id===file.id ? activeEditor : null;
  if(editor && (editor.dirty() || editor.busy?.()))throw Error('New unsaved changes appeared. Retry the edit.');
  if(JSON.stringify(scoutStoredFile(file.id))!==JSON.stringify(file))throw Error('The file changed. Retry the edit.');
  if(!save(files.map(f=>f.id===file.id?next:f)))throw Error('Could not save the file.');
  if(editor){
    if(file.type==='Note')editor.acceptAssistantFile(next);
    else openWorkspaceFile(next,false,{nativeFileTab:true});
  }
  return next;
}
async function scoutApplyHere(file,edit,request,root){
  if(!scoutEditableFile(file))throw Error('This file cannot be edited in place.');
  if(root && !files.some(f=>f.id===root && !f.trash && fileTree(f).some(c=>c.id===file.id)))
    throw Error('The file moved outside your selected folder.');
  if(scoutEditableOfficeFile(file))return scoutEditOfficeFile(file,edit,request,root);
  if(file.type==='PDF'){
    const {pages}=await scoutPdf(file,request.signal,false);
    scoutCheckRequest(request);
    if(!Number.isInteger(edit.page) || edit.page<1 || edit.page>pages)throw Error('Choose an existing PDF page.');
  }
  return scoutCommitContent(file,{...file,content:scoutPatchContent(file,edit),updated:Date.now()});
}
const scoutUndoSteps=new Map();
function scoutUndoButton(entry,message){
  if(!scoutUndoSteps.has(message.undoId))return;
  const undo=button(message.undoLabel || 'Undo edit',async()=>{
    undo.disabled=true;
    try{
      if(!assistantActionsEnabled())throw Error('Workspace actions are off.');
      await scoutUndoSteps.get(message.undoId)();
      scoutUndoSteps.delete(message.undoId);
      undo.textContent='Undone';
      if(window.betaAccount)await betaFlush();
    }catch(error){undo.disabled=false;workspaceAlert(error.message);}
  },'assistant-file-link');
  entry.append(undo);
}
function scoutRememberUndo(run){
  if(scoutUndoSteps.size>=12)scoutUndoSteps.delete(scoutUndoSteps.keys().next().value);
  const id=crypto.randomUUID();
  scoutUndoSteps.set(id,run);
  return id;
}
async function scoutRestoreHere(current,before){
  if(JSON.stringify(scoutStoredFile(current.id))!==JSON.stringify(current))throw Error('The file changed after this edit. Undo would overwrite newer work.');
  if(!scoutEditableFile(current))throw Error('The file is no longer editable.');
  if(scoutEditableOfficeFile(current)){
    const blob=before.officeBlob?await savedOfficeBlob(before):nativeExport[before.type][3](before);
    return commitOfficeBlob({...before,...await officeContext(blob,before.type),officeExtension:officeDefaults[before.type]},current,blob,{background:true,scoutEdit:true});
  }
  return scoutCommitContent(current,{...before,updated:Date.now()});
}
async function scoutApplyEdit(file,edit,request,root){
  const change=String(edit.operation || 'edit').replaceAll('_',' ');
  await scoutApproveChange(request,'Apply “'+change+'” to “'+file.name+'”?');
  const owner=scoutOwner(file.id);
  const editor=owner.scoutEditorHere();
  if(editor?.routeFile?.id===file.id && (editor.dirty() || editor.isNew())){
    scoutCheckVersion(editor,request);
    await scoutCheckpoint(editor,request);
    scoutSyncFiles();
    file=scoutStoredFile(file.id);
    if(!file || owner.scoutEditorHere()!==editor)throw Error('The target file changed. Try again.');
    scoutCheckRequest(request);
  }
  const updated=await owner.scoutApplyHere(file,edit,request,root);
  request.applied=true;
  if(owner!==window)scoutSyncFiles();
  const saved=scoutStoredFile(file.id);
  if(!saved || saved.updated!==updated.updated || saved.officeBlob!==updated.officeBlob ||
    (!scoutEditableOfficeFile(updated) && JSON.stringify(saved.content)!==JSON.stringify(updated.content)))
    throw Error('The updated file could not be verified.');
  const undoId=existingSharedId(updated)?undefined:scoutRememberUndo(async()=>{
    await scoutOwner(updated.id).scoutRestoreHere(updated,file);
    scoutSyncFiles();
  });
  const receipt=edit.operation==='create_table' && request.tableRange?'Added a table to “'+updated.name+'” ('+request.tableRange+').':'Updated “'+updated.name+'”.';
  if(!writeAssistantMessage(assistantConversation(request.thread.id),'assistant',receipt,{undoId,links:[{id:updated.id,name:updated.name}]}))
    throw Error('The file was saved, but the chat receipt could not be saved.');
  if(window.betaAccount)await betaFlush();
  return updated;
}

function scoutCalendarUndo(plan){
  const ids=new Set([...plan.calendar.keys(),...plan.records.map(r=>r.id)]);
  const originals=workspaceRecords.filter(r=>ids.has(r.id));
  const expected=[...plan.calendar.values(),...plan.records].filter(Boolean);
  return scoutRememberUndo(async()=>{
    const current=workspaceRecords.filter(r=>ids.has(r.id));
    if(current.length!==expected.length || current.some(r=>!expected.some(saved=>JSON.stringify(saved)===JSON.stringify(r))))
      throw Error('These items have changed. Undo would overwrite newer work.');
    const merged=persistRecords(recordsKey,workspaceRecords,[...workspaceRecords.filter(r=>!ids.has(r.id)),...originals]);
    if(!merged)throw Error('Could not restore these items.');
    workspaceRecords=merged;
    render();
  });
}
function scoutEventRef(record){
  const {id,type,title,when,end,allDay,availability,location}=record;
  return {id,type,title,when,end,allDay,availability,location,repeating:Boolean(record.series || record.repeat)};
}
// Share the choice between Scout and Chat in this browser tab only.
const scoutApprovalKey='briq.scout.approval.'+(window.briqIdentity?.id || window.betaAccount?.id || 'guest');
function scoutAutoApproval(){
  try{return sessionStorage.getItem(scoutApprovalKey)==='auto';}
  catch{return false;}
}
async function scoutApprove(request,detail,action,{allowAuto=false}={}){
  request.signal.throwIfAborted();
  // Only explicitly eligible steps may be delegated. Turning it off revokes pending steps too.
  if(allowAuto && request.autoApprove && scoutAutoApproval())return;
  if(!await workspaceConfirm(detail,action)){
    request.cancelled=true;
    throw Error('Cancelled. No change was made for this step.');
  }
  request.signal.throwIfAborted();
}
// Routine Briq writes share the shield in Chat and the drawer. Keep sensitive
// actions on scoutApprove's explicit-only path, regardless of the shield.
async function scoutApproveChange(request,detail){
  scoutCheckRequest(request);
  await scoutApprove(request,detail,'Apply',{allowAuto:true});
  scoutCheckRequest(request);
}
async function scoutInspect({source,start,end,id},request,scope){
  const signal=request.signal;
  if(source==='meeting_materials'){
    const record=request.events.get(id);
    if(!record || record.type!=='meeting')throw Error('Find this meeting on your Briq calendar first.');
    await scoutApprove(request,'Read saved notes and the latest available transcript for “'+record.title+'” with Scout?', 'Read materials');
    const notes=files.filter(f=>f.meetingId===id && !f.trash && f.type==='Note').map(noteText);
    const room=meetingRoomId(record.url);
    if(room && record.meetingArchiveAccess){
      const get=async path=>{
        const response=await fetch('/api/meetings/'+room+'/archive'+path,{signal,headers:{'X-Meeting-Archive':record.meetingArchiveAccess},cache:'no-store'});
        if(!response.ok)throw Error('Could not read the meeting archive.');
        return response.json();
      };
      const {sessions}=await get('');
      const latest=sessions.sort((a,b)=>Date.parse(b.created)-Date.parse(a.created))[0];
      if(latest){
        const saved=await get('/'+encodeURIComponent(latest.id)+'/summary');
        return {notes:[...notes,saved.notes],transcript:saved.transcript};
      }
    }
    return {notes,transcript:null};
  }
  if(source==='messages'){
    if(!workspaceStaticPreview)throw Error('Select a Briq Messages account on the hosted site.');
    const room=request.rooms.get(id);
    if(id && !room)throw Error('Look up the conversation first.');
    await scoutApprove(request,room?'Read the latest messages from “'+room.name+'” with Scout?':'Show Scout your Briq conversation names and participants?', 'Allow once');
    if(room){
      const {items}=await collabRequest('history',{room:id},undefined,signal);
      return items.slice(-25).map(({author,message})=>({author,message}));
    }
    const {rooms}=await collabRequest('inbox',{},undefined,signal);
    return rooms.filter(r=>r.kind!=='board').slice(0,40).map(({id,name,members})=>{
      const info={id,name,members};
      request.rooms.set(id,info);
      return info;
    });
  }
  if(!['calendar','google','microsoft'].includes(source))throw Error('Choose a supported calendar.');
  const from=calendarDate(assistantCalendarValue(start)),until=calendarDate(assistantCalendarValue(end));
  if(!(until>from) || until-from>32*86400000)throw Error('Choose a date range of up to 31 days.');
  if(source==='calendar'){
    if(scope?.mode!=='workspace' && !(scope?.mode==='page' && ['Meetings','Calendar','Scheduled'].includes(view)))
      await scoutApprove(request,'Read Briq calendar titles and availability from '+start+' until '+end+' with Scout?', 'Allow once');
    const events=[];
    for(const record of workspaceRecords){
      if(!['meeting','event'].includes(record.type))continue;
      for(const {item} of calendarOccurrences(record,from,until)){
        events.push({...scoutEventRef(record),when:item.when,end:item.end});
        request.events.set(record.id,record);
      }
    }
    return events.sort((a,b)=>calendarDate(a.when)-calendarDate(b.when));
  }
  const account=(await getCalendarAccounts())[source];
  if(!account?.connected)throw Error('Connect '+calendarNames[source]+' first.');
  await scoutApprove(request,'Read '+calendarNames[source]+' titles and availability from '+start+' until '+end+' with Scout?', 'Allow once');
  const range=new URLSearchParams({start:from.toISOString(),end:until.toISOString()});
  const {events}=await cloudCalendarRequest(source+'/events?'+range);
  return events.map(event=>{
    const token=crypto.randomUUID();
    request.cloudEvents.set(token,{source,event,account:account.email});
    return {id:token,title:event.private?'Private event':event.title,start:event.start,end:event.end,availability:event.availability,editable:event.editable && !event.private};
  });
}
function scoutRecipients(text){
  const emails=text.split(',').map(v=>v.trim()).filter(Boolean);
  if(emails.some(e=>!/^\S+@[^\s@]+\.[^\s@]+$/.test(e)))throw Error('Check the recipient addresses.');
  return emails;
}
async function scoutExternal(a,request,included){
  scoutCheckRequest(request);
  const {operation,provider,id,subject,body,to}=a;
  const confirm=async(detail,label)=>{
    await scoutApprove(request,detail,label);
    scoutCheckRequest(request);
    request.committing=true;
    request.externalAttempt=true;
  };
  if(['start_live_notes','stop_live_notes'].includes(operation))return scoutLiveMeeting(a,request);
  if(operation==='send_message'){
    const room=request.rooms.get(id);
    if(!room || !body?.trim())throw Error('Choose a conversation and provide the message.');
    await confirm('Send to “'+room.name+'” ('+room.members.join(', ')+')?\n\n'+body,'Send message');
    await collabRequest('send',{room:id},{id:crypto.randomUUID(),message:body,replyTo:null});
    request.notificationTarget={type:'Messages',roomId:id};
    return 'Sent the message to “'+room.name+'”.';
  }
  if(['create_event','move_event','cancel_event'].includes(operation)){
    if(!['google','microsoft'].includes(provider))throw Error('Choose a connected calendar.');
    const account=(await getCalendarAccounts())[provider];
    if(!account?.connected)throw Error('Connect '+calendarNames[provider]+' first.');
    const create=operation==='create_event',cancel=operation==='cancel_event';
    const prior=request.cloudEvents.get(id),event=prior?.event;
    if(!create && (!event?.editable || event.private || !event.etag || prior.source!==provider || account.email!==prior.account))
      throw Error('Choose an editable event from the selected calendar.');
    const title=create?subject.trim():event.title;
    const guests=create?scoutRecipients(to):event.guests || [];
    if(!title || !create && to)throw Error('Provide a title for a new event. Moving an event keeps its original guest list.');
    const data={title,id:event?.id,etag:event?.etag,requestId:crypto.randomUUID(),guests,description:body,video:a.video===true,changed:['start','end','allDay']};
    let timing='';
    if(!cancel){
      const start=assistantCalendarValue(a.start),end=assistantCalendarValue(a.end);
      if(start.length!==end.length || start>=end)throw Error('Choose an end after the start.');
      data.allDay=start.length===10;
      data.start=data.allDay?start:calendarDate(start).toISOString();
      data.end=data.allDay?end:calendarDate(end).toISOString();
      timing='\n'+start+' to '+end+' ('+Intl.DateTimeFormat().resolvedOptions().timeZone+')';
    }
    const label=create?'Create':cancel?'Cancel':'Reschedule';
    await confirm(label+' “'+title+'” on '+calendarNames[provider]+' '+(account.email || '')+'?'+(event?'\nOriginally '+event.start:'')+timing+
      (guests.length?'\nGuests may be notified: '+guests.join(', '):'')+(create && data.video?'\nInclude a video link':'')+(create && body?'\n'+body:''),label+' event');
    const result=await cloudCalendarRequest(provider+'/events',create?'POST':cancel?'DELETE':'PATCH',data);
    if(!result.ok)throw Error('Calendar did not confirm the change. Check it before retrying.');
    upcomingCalendarCache.delete(provider);
    request.cloudEvents.delete(id);
    calendarState.instance?.refetchEvents();
    const day=cancel && !event.allDay?localDayKey(new Date(event.start)):(cancel?event.start:a.start).slice(0,10);
    request.notificationTarget={type:'Calendar',provider,day};
    return (create?'Created':cancel?'Cancelled':'Rescheduled')+' “'+title+'” on '+calendarNames[provider]+'.';
  }
  if(!request.mailProviders.has(provider) || !['gmail','outlook'].includes(provider))throw Error('Attach the connected Gmail or Outlook plugin first.');
  const account=pluginAccounts[provider];
  if(!account?.connected)throw Error('Connect your mailbox first.');
  if(['send_email','draft_email'].includes(operation)){
    const recipients=scoutRecipients(to),send=operation==='send_email';
    if(!recipients.length || !subject?.trim() || !body?.trim())throw Error('Provide the recipients, subject and email body.');
    const boxes=account.mailboxes || [];
    const box=boxes.length===1?boxes[0]:boxes.find(b=>b.email===id);
    if(boxes.length>1 && !box)throw Error('Choose the sender mailbox by email address.');
    const connectionId=box?.connectionId || account.connectionId;
    const attachments=[];
    if(a.attachment){
      const f=included.has(a.attachment) && scoutStoredFile(a.attachment);
      if(!f || !nativeExport[f.type] || scoutEditors().some(({editor})=>editor.routeFile?.id===f.id && editor.dirty()))
        throw Error('Choose a saved Office file within the current scope.');
      const blob=f.officeBlob?await savedOfficeBlob(f):nativeExport[f.type][3](f);
      if(blob.size>2*1024*1024)throw Error('This attachment exceeds the mailbox limit of 2 MiB.');
      attachments.push({name:f.name+'.'+(f.officeExtension || officeDefaults[f.type]),base64:await fileBase64(blob)});
    }
    await confirm((send?'Send':'Save draft')+' from '+(box?.email || account.email || provider)+' to '+recipients.join(', ')+'?\n'+subject+'\n'+body+
      (attachments.length?'\nAttachment: '+attachments[0].name:''),send?'Send email':'Save draft');
    const draft=await accountRequest(provider,'draft',{connectionId,attachments,to:recipients,subject,body,html:false});
    if(!draft.id)throw Error('The mailbox did not confirm saving the draft.');
    if(send && !(await accountRequest(provider,'send',{id:draft.id,connectionId})).ok)throw Error('Delivery was not confirmed. Check Drafts and Sent before retrying.');
    request.notificationTarget={type:'Email',provider,connectionId,folder:send?'sent':'drafts'};
    return (send?'Sent':'Saved draft')+' “'+subject+'”.';
  }
  const message=request.mailItems.get(id);
  if(message?.provider!==provider || !['archive_email','unarchive_email','star_email','unstar_email','trash_email','mark_read','mark_unread'].includes(operation))throw Error('Find that email in the connected mailbox first.');
  const label=operation.replaceAll('_',' ');
  await confirm('Apply “'+label+'” to “'+message.subject+'” from '+message.from+' in '+provider+'?', 'Apply');
  const action=operation.endsWith('archive_email')?'archive':operation.endsWith('star_email')?'star':operation==='trash_email'?'trash':'mark';
  const data=action==='archive'?{undo:operation==='unarchive_email'}:action==='star'?{starred:operation==='star_email'}:action==='trash'?{}:{unread:operation==='mark_unread'};
  await accountRequest(provider,action,{id:message.id,connectionId:message.connectionId,...data});
  request.notificationTarget={type:'Email',provider,connectionId:message.connectionId,
    folder:({archive_email:'archive',unarchive_email:'inbox',trash_email:'trash',star_email:'starred'})[operation] || 'all',
    messageId:operation==='mark_unread'?undefined:message.id};
  return 'Applied “'+label+'” to “'+message.subject+'”.';
}

// Quoted commands also work without a model connection.
function scoutLiteralEdit(prompt,file){
  const text=prompt.trim().replace(/^(?:(?:please|(?:can|could|would) (?:you|u))\s+)+/i,'');
  const table=/^(?:(?:can|could|would) (?:you|u) )?(?:please )?(?:edit (?:this|the|my|the attached) (?:sheet|spreadsheet|file|workbook) and )?(?:add|insert|create|make) (?:a |an? excel )?table(?: (?:to|in|on|from|using) (?:this|the|my|the attached|the current) (?:sheet|spreadsheet|file|workbook|data))?(?: (?:in |on )?(?:worksheet |tab )?["“]([^"”]+)["”])?(?: (?:for |from |at |using |in )?([a-z]{1,3}\d+:[a-z]{1,3}\d+))?[.!?]*$/i.exec(text);
  if(file.type==='Sheet' && table)return {operation:'create_table',worksheet:table[1] || '',range:table[2] || ''};
  const replace=/^replace ["“]([^"”]+)["”] with ["“]([^"”]*)["”](?: in (?:this|the current) (?:doc(?:ument)?|file|presentation|note|drawing|snippet|code))?[.!?]?$/i.exec(text);
  if(replace)return {operation:'replace_text',find:replace[1],text:replace[2]};
  const append=/^append ["“]([^"”]+)["”](?: to (?:this|the current) (?:doc(?:ument)?|file|note|snippet|code))?[.!?]?$/i.exec(text);
  if(append)return {operation:'append_text',text:append[1]};
  const cell=/^set (?:cell )?([a-z]{1,3}\d+) to ["“]([^"”]*)["”][.!?]?$/i.exec(text);
  if(cell && file.type==='Sheet')return {operation:'set_cells',startCell:cell[1],worksheet:'',rows:[[cell[2]]]};
}

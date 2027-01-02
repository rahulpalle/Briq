// Only the compact change descriptions belong in chat history. Before-images
// stay in the current tab, shared by Chat and the Scout drawer.
const scoutUndoSteps=scoutHost().scoutUndoRegistry ??= new Map();
const sameScoutValue=(a,b)=>a===b || JSON.stringify(a)===JSON.stringify(b);

function scoutReplyThread(thread,message,edits=[],finalAnswer=false){
  // Tool steps can commit separately. Use the initiating prompt to find the
  // same reply even when a different background task posts in between.
  const request=!message.scoutJob && !message.replyTo && assistantRequests.get(thread.id);
  if(request?.backgroundId)message.backgroundId=request.backgroundId;
  if(request?.submission && (request.run || request.backgroundId || thread.agentRun || request.agentReceipt)){
    message.agentOrigin=request.submission.voice?'voice':'text';
    if(!request.backgroundId){
      message.agentExecution='foreground';
      if(request.agentUsage)message.agentUsage={...request.agentUsage};
      if(request.agentRetries)message.agentRetries=request.agentRetries;
    }
  }
  if(request?.calendarReceipts?.length)message.calendarReceipts=[...request.calendarReceipts];
  if(request?.deliveries?.length)message.deliveries=[...request.deliveries];
  if(request?.agentReceipt)message.agentReceipt=request.agentReceipt;
  if(request?.run && !request.run.review)message.activity=scoutRuns.summary(request,
    !message.checkpoint && !!(edits.length || message.notificationTarget));
  if(message.activity?.steps.length&&request?.timeline){
    const views=request.timeline.steps.flatMap(step=>step.status==='failed'?[]:step.views||[]);
    if(views.length)message.activity.views=views;
  }
  if(request && !request.run?.review && !message.activity?.steps.length && !request.backgroundId && !message.retryable && !message.checkpoint){
    const worklog=scoutTimeline.snapshot(request,message.webCitations);
    if(worklog)message.worklog=worklog;
  }
  const prompt=message.replyTo || request?.promptId;
  const previous=prompt && thread.content.find(m=>m.replyTo===prompt);
  if(prompt)message.replyTo=prompt;
  if(previous){
    // A final narrative supersedes intermediate progress. The expandable list
    // still describes the completed writes and retains their file links.
    const replace=finalAnswer && (previous.changes?.length || message.scoutJob) && !previous.notificationTarget;
    const prefix=replace || previous.text===message.text?'':previous.text+'\n\n';
    const links=new Map([...previous.links,...message.links].map(link=>[link.id,link]));
    const cites=(message.webCitations || []).map(cite=>{
      if(!prefix)return cite;
      const shifted={...cite};
      for(const key of ['before','after'])if(Number.isInteger(cite[key]))shifted[key]+=prefix.length;
      return shifted;
    });
    message={...previous,...message,id:previous.id,text:prefix+message.text,links:[...links.values()]};
    if(replace && !cites.length)delete message.webCitations;
    if(prefix && cites.length)message.webCitations=[...(previous.webCitations || []),...cites];
  }
  if(finalAnswer)delete message.checkpoint;
  if(request?.appEdits?.length)edits=[...edits,...request.appEdits];
  if(edits.length)scoutAttachChanges(message,edits);
  // If the user came back to an earlier approval, keep its receipt with
  // the original request, above any questions answered in the meantime.
  const anchor=request?.reviewAnchor && !previous?thread.content.findIndex(m=>m.id===request.reviewAnchor):-1;
  return {...thread,updated:message.at,content:previous?
    thread.content.map(m=>m===previous?message:m):
    anchor<0?[...thread.content,message]:thread.content.toSpliced(anchor+1,0,message)};
}

function scoutAttachChanges(message,edits){
  const prior=scoutUndoSteps.get(message.undoId);
  const grouped=new Map(prior?.edits);
  // When an earlier step cannot be undone, keep its preview and never
  // offer partial rollback as if it covered the whole prompt.
  const retained=new Map(!prior?message.changes?.map(change=>[change.id,change]):[]);
  let safe=!retained.size;
  for(const edit of edits){
    const item=edit.after || edit.before;
    const old=grouped.get(item.id);
    if(old && sameScoutValue(old.after,edit.after))continue;
    // Never undo another writer's intervening work as part of a long turn.
    if(old && !sameScoutValue(old.after,edit.before))safe=false;
    const before=old?old.before:edit.before;
    if(sameScoutValue(before,edit.after))grouped.delete(item.id);
    else grouped.set(item.id,{...edit,before,detail:[old?.detail,edit.detail].filter(Boolean).join('\n').slice(0,1000)});
  }
  const changes=Array.from(grouped.values());
  for(const change of changes)retained.set(change.after?.id || change.before.id,scoutChangeDescription(change));
  message.changes=[...retained.values()];
  if(prior)scoutUndoSteps.delete(message.undoId);
  if(!changes.length || !safe || changes.some(({after,record,app,unavailable})=>
    unavailable || (!record && !app && (after.sharedDocument || existingSharedId(after))))){
    delete message.undoId;
    return;
  }
  const id=crypto.randomUUID();
  message.undoId=id;
  if(scoutUndoSteps.size>=12)scoutUndoSteps.delete(scoutUndoSteps.keys().next().value);
  scoutUndoSteps.set(id,{edits:grouped,messageId:message.id});
}

function scoutTextLines(file){
  if(!file)return [];
  if(file.type==='Folder')return (file.tasks || []).map(t=>[t.title,t.status,t.assignee,t.due,t.description].filter(Boolean).join(' · '));
  if(!['Note','Snippet','Doc'].includes(file.type) || file.officeBlob)return null;
  const text=assistantFileText(file);
  return text?text.split(/\r?\n/):[];
}

function scoutChangeDescription({before,after,record,app,detail}){
  const file=after || before;
  const change={id:file.id,name:record?file.title:file.name || detail,type:app || file.type,
    action:!after || after.trash?'Removed':before?'Edited':'Created'};
  const lines=[];
  if(before && after){
    if(before.name!==after.name)lines.push('Renamed from “'+before.name+'”');
    if(before.parent!==after.parent)lines.push('Moved to '+(scoutStoredFile(after.parent)?.name || (after.parent?'a new folder':'Home')));
    if(!!before.starred!==!!after.starred)lines.push(after.starred?'Starred':'Unstarred');
    if(record && before.when!==after.when)lines.push(before.when.replace('T',' ')+' → '+after.when.replace('T',' '));
  }else if(record && file.when)lines.push(file.when.replace('T',' '));
  if(!record && !app){
    // Show the actual changed lines, with bounded excerpts for large files.
    const a=scoutTextLines(before),b=scoutTextLines(after);
    if(a && b){
      let first=0,endA=a.length,endB=b.length;
      while(first<endA && first<endB && a[first]===b[first])first++;
      while(endA>first && endB>first && a[endA-1]===b[endB-1]){endA--;endB--;}
      if(first!==endA || first!==endB){
        change.added=endB-first;
        change.removed=endA-first;
        const excerpt=(rows,end)=>rows.slice(first,Math.min(first+3,end)).map(s=>s.length>200?s.slice(0,199)+'…':s);
        change.minus=excerpt(a,endA);
        change.plus=excerpt(b,endB);
      }
    }
  }
  if(detail && !change.added && !change.removed)lines.push(detail);
  if(!lines.length && !change.added && !change.removed)
    lines.push(change.action+' '+({Doc:'document',Sheet:'spreadsheet',Slide:'presentation',Snippet:'snippet'}[file.type] || file.type?.toLowerCase() || 'item'));
  change.detail=lines.join('\n');
  return change;
}

// Check every target before writing any of them. The snapshot describes only
// Scout's own writes, so an unrelated change in a second tab is preserved.
async function scoutUndoChanges(grouped,messageId,undoId){
  const edits=[...grouped.values()];
  const documents=edits.filter(e=>!e.record && !e.app);
  const records=edits.filter(e=>e.record);
  const editors=new Map();
  const conflict=()=>{throw Error('An item changed after Scout finished. Undo would overwrite newer work.');};
  try{
    for(const {before,after} of documents){
      if(before?.officeBlob && before.officeBlob!==after.officeBlob)await savedOfficeBlob(before);
      const owner=scoutOwner(after.id),editor=owner.scoutEditorHere();
      if(editor?.routeFile?.id!==after.id)continue;
      if(!before || editor.dirty() || editor.busy?.())throw Error('Save and close “'+after.name+'” before undoing these changes.');
      let release;
      if(after.officeBlob!==before.officeBlob){
        release=await editor.prepareQueryRefresh?.(after,true);
        if(!release)throw Error('Finish editing “'+after.name+'” before undoing.');
      }
      editors.set(after.id,{owner,editor,release});
    }
    if(!assistantActionsEnabled())throw Error('Workspace actions are off.');
    scoutSyncFiles();
    workspaceRecords=JSON.parse(workspaceStorage.getItem(recordsKey) || '[]');
    const thread=files.find(f=>f.assistantChat && !f.trash && f.content.some(m=>m.id===messageId && m.undoId===undoId && !m.undone));
    if(!thread)throw Error('This change is no longer available.');
    const replacements=new Map(),created=new Set(documents.filter(e=>!e.before).map(e=>e.after.id));
    const at=Date.now();
    for(const {before,after} of documents){
      const stored=after.trash?files.find(f=>f.id===after.id):scoutStoredFile(after.id);
      if(!sameScoutValue(stored,after) || existingSharedId(after))conflict();
      const editor=scoutOwner(after.id).scoutEditorHere();
      if((editor?.routeFile?.id===after.id?editor:undefined)!==editors.get(after.id)?.editor || editor?.routeFile?.id===after.id && editor.dirty())conflict();
      if(!before){
        // Keep creations recoverable in Trash, including whole folder trees.
        let root=after;
        while(created.has(root.parent))root=grouped.get(root.parent).after;
        replacements.set(after.id,{...after,trash:{root:root.id,at}});
      }else{
        if(before.parent && !scoutStoredFile(before.parent))conflict();
        const restored={...before,updated:at};
        if(before.officeBlob && after.officeBlob!==before.officeBlob)
          restored.officeVersions=previousOfficeVersions(after,before.officeBlob);
        replacements.set(before.id,restored);
      }
    }
    const next=files.map(file=>replacements.get(file.id) || file);
    if(next.some(f=>!f.trash && created.has(f.parent)))conflict();
    for(const {before,after} of documents){
      if(!before || !after.trash && before.name===after.name && before.parent===after.parent)continue;
      if(next.some(f=>!f.trash && f.id!==before.id && f.type===before.type && f.parent===before.parent && f.name===before.name))conflict();
      const seen=new Set([before.id]);
      for(let parent=before.parent;parent;parent=next.find(f=>f.id===parent)?.parent){
        if(seen.has(parent))conflict();
        seen.add(parent);
      }
    }
    const rows=new Map(workspaceRecords.map(row=>[row.id,row]));
    for(const {before,after} of records){
      const key=(after || before).id;
      if(!sameScoutValue(rows.get(key),after || undefined))conflict();
      if(before)rows.set(key,before);
      else rows.delete(key);
    }
    const restoredThread={...thread,updated:at,content:thread.content.map(m=>m.id===messageId?{...m,undone:true}:m)};
    const stores=[];
    for(const app of new Set(edits.map(e=>e.app).filter(Boolean))){
      const store=app==='CRM'?{read:crmRead,key:crmStorageKey()}:app==='Code'?codeTools.store:simulations.store;
      const current=store.read();
      const removing=new Set(edits.filter(e=>e.app===app).map(({after})=>{
        if(!sameScoutValue(current.find(item=>item.id===after.id),after))conflict();
        return after.id;
      }));
      const keep=current.filter(item=>!removing.has(item.id));
      if(app==='CRM')crmValidate(keep);
      if(app==='Simulations' && keep.some(item=>removing.has(item.scenarioId) || item.members?.some(id=>removing.has(id))))conflict();
      const storage=app==='CRM'?localStorage:workspaceStorage;
      stores.push({storage,key:store.key,original:storage.getItem(store.key),value:JSON.stringify(keep)});
    }
    try{
      for(const {storage,key,value} of stores)storage.setItem(key,value);
      commitScoutRecords(next.map(f=>f.id===thread.id?restoredThread:f),[...rows.values()],records.length);
    }catch(error){
      for(const {storage,key,original} of stores)storage.setItem(key,original);
      throw error;
    }
    scoutUndoSteps.delete(undoId);
    for(const [id,slot] of editors){
      const {owner,editor,release}=slot;
      if(owner!==window)owner.scoutSyncFiles();
      const restored=replacements.get(id);
      if(release){release(restored);slot.release=null;}
      else if(editor.acceptAssistantFile)editor.acceptAssistantFile(restored);
      else owner.openWorkspaceFile(restored,false,{nativeFileTab:true});
    }
    for(const {key} of stores)window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:key}));
    if(created.has(folder))navigate('Home');
    else render();
    syncAssistantConversation();
    if(window.betaAccount)await betaFlush();
  }finally{
    for(const {release} of editors.values())release?.();
  }
}

function scoutChangeCard(entry,message,threadId){
  const items=message.changes;
  const noun=items.every(item=>!['Folder','meeting','event','draft','CRM','Code','Simulations'].includes(item.type))?'file':'item';
  const verb=items.every(item=>item.action===items[0].action)?items[0].action:'Changed';
  const files=items.filter(item=>!['Folder','meeting','event','draft','CRM','Code','Simulations'].includes(item.type));
  const drafts=items.filter(item=>item.type==='draft').length;
  const title=items.length===files.length+drafts && drafts && files.length && verb==='Created'?
    files.length+' file'+(files.length===1?'':'s')+' saved · '+drafts+' draft'+(drafts===1?'':'s'):
    verb+' '+items.length+' '+noun+(items.length===1?'':'s');
  const card=element('section','','scout-changes');
  card.ariaLabel='Workspace changes';
  const header=element('div','','scout-changes-header');
  const icon=element('span','','scout-changes-icon');
  icon.append(outlineIcon('fileChanges'));
  const label=element('div','','scout-changes-label');
  label.append(element('strong',title));
  function counts(rows){
    const badge=element('span','','scout-delta');
    for(const [key,sign] of [['added','+'],['removed','−']]){
      const count=rows.reduce((n,row)=>n+(row[key] || 0),0);
      if(count)badge.append(element('span',sign+count,'scout-'+key));
    }
    badge.title='Lines added or removed in the text preview';
    return badge;
  }
  const totals=counts(items);
  if(totals.childElementCount && !drafts)label.append(totals);
  header.append(icon,label);
  const error=element('div','','scout-undo-error');
  error.setAttribute('role','status');
  const controls=element('div','','scout-change-actions');
  if(message.undone)controls.append(element('span','Undone','scout-undone'));
  else if(scoutUndoSteps.get(message.undoId)?.messageId===message.id){
    const undo=button(message.deliveries?.length || message.calendarReceipts?.length?'Undo local changes':'Undo',async()=>{
      undo.disabled=true;
      error.textContent='';
      try{
        if(assistantRequests.has(threadId))throw Error('Wait for Scout to finish before undoing.');
        const step=scoutUndoSteps.get(message.undoId);
        if(!step)throw Error('Undo is no longer available for this change.');
        await scoutUndoChanges(step.edits,message.id,message.undoId);
      }catch(e){
        undo.disabled=false;
        error.textContent=e.message;
      }
    },'scout-undo');
    undo.append(outlineIcon('undo'));
    undo.title='Undo these workspace changes';
    controls.append(undo);
  }
  const list=element('div','','scout-change-list');
  list.hidden=true;
  const toggle=button('View changes',()=>{
    list.hidden=!list.hidden;
    toggle.setAttribute('aria-expanded',String(!list.hidden));
    if(!list.hidden)card.scrollIntoView({block:'nearest'});
  },'scout-view-changes');
  toggle.setAttribute('aria-expanded','false');
  toggle.append(outlineIcon('chevronDown'));
  controls.append(toggle);
  header.append(controls);
  for(const item of items){
    const row=element('div','','scout-change-row');
    const name=element('div','','scout-change-name');
    const link=[...entry.querySelectorAll('[data-scout-file]')].find(el=>el.dataset.scoutFile===item.id);
    if(link && items.length>1){
      // Keep the original icon button visible even when the list is collapsed.
      const shortcut=button(item.name,()=>link.click(),'assistant-file-link');
      shortcut.ariaLabel='Open '+item.name;
      name.append(shortcut);
    }else name.append(element('span',item.name));
    const badge=counts([item]);
    name.append(badge.childElementCount?badge:element('small',item.action));
    row.append(name);
    if(item.detail)row.append(element('div',item.detail,'scout-change-detail'));
    for(const [key,sign,color] of [['minus','−','removed'],['plus','+','added']]){
      for(const line of item[key] || [])row.append(element('div',sign+' '+line,'scout-change-line scout-'+color));
    }
    if(item.added+item.removed>(item.minus?.length || 0)+(item.plus?.length || 0))
      row.append(element('div','Showing the first changed lines','scout-change-detail'));
    list.append(row);
  }
  if(items.length>3){
    const rest=[...list.children].slice(3);
    const more=button('',()=>{
      const expand=more.getAttribute('aria-expanded')!=='true';
      more.setAttribute('aria-expanded',String(expand));
      more.textContent=expand?'Show less':'Show '+rest.length+' more '+noun+(rest.length===1?'':'s');
      more.append(outlineIcon('chevronDown'));
      for(const row of rest)row.hidden=!expand;
    },'scout-more-changes');
    more.setAttribute('aria-expanded','true');
    more.click();
    list.append(more);
  }
  card.append(header,error,list);
  entry.append(card);
}

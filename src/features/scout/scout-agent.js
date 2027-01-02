// Resolve editors in their own browsing context. Only Briq's same-origin app frames
// participate. File access is still restricted by the conversation's reading scope.
function scoutEditorHere(){return typeof activeEditor==='undefined'?null:activeEditor;}
function scoutHost(){
  return window.frameElement?.matches('iframe.live-tab-body, iframe#scout-chat-drawer') ? window.parent : window;
}
// The navigation focus can be on either side of a split. A visible chat
// owns the conversation, while its adjacent app provides page context.
function scoutVisiblePanes(){
  const host=scoutHost(),doc=host.document;
  const frames=[...doc.querySelectorAll('iframe.live-tab-body:not([hidden])')];
  const active=frames.find(frame=>frame.hasAttribute('data-nav-active'));
  const pane=frame=>frame ? frame.contentDocument?.defaultView : host;
  const primary=pane(active);
  if(!doc.body.classList.contains('tab-body-split') || doc.querySelector('#settings-dialog[open]'))return [primary];
  const other=frames.find(frame=>frame!==active);
  return [primary,pane(other)];
}
function scoutVisibleHome(){
  const grid=document.querySelector('.workspace-hub:not([hidden]) .hub-grid');
  return grid?.getClientRects().length?grid:null;
}
function scoutIsChatPane(pane){
  // The dashboard shares the Home route with chat. Never treat the hub
  // as a second conversation or read the chat underneath it.
  return pane?.tabNavigationController && pane.isFullPageScout?.() && !pane.scoutVisibleHome?.();
}
function scoutPageOwner(){
  const [primary,adjacent]=scoutVisiblePanes();
  // The frame scripts can be present before the new route has initialized.
  if(scoutIsChatPane(primary) && adjacent){
    if(!adjacent.tabNavigationController || scoutIsChatPane(adjacent) ||
      adjacent.document.querySelector('#settings-dialog[open]'))return null;
    return adjacent;
  }
  return primary;
}
function scoutCurrentEditor(){
  if(scoutHost().document.querySelector('#settings-dialog[open]'))return null;
  return scoutPageOwner()?.scoutEditorHere?.();
}
function scoutEditors(){
  const host=scoutHost();
  // Include call editors in the existing duplicate and unsaved-edit checks.
  return [host,...Array.from(host.document.querySelectorAll('iframe.live-tab-body,#scout-voice iframe[data-scout-view]'),frame=>frame.contentDocument?.defaultView)]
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
function scoutCheckReading(request){
  request.signal.throwIfAborted();
  if(request.dataWorkspace!==undefined&&request.dataWorkspace!==currentMessagesWorkspace())
    throw Error('Your workspace changed. Retry in the current workspace.');
  if(request.scopeMode && request.scopeMode!==assistantReadingMode())throw Error('Your reading scope changed. Retry with the new scope.');
  if(request.thread && !assistantConversation(request.thread.id))throw Error('This conversation is no longer available.');
}
function scoutCheckRequest(request){
  scoutCheckReading(request);
  if(!assistantActionsEnabled())throw Error('Enable workspace actions to make changes.');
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
  if(!autosaveEnabled())await scoutApprove(request,'Save your current changes to “'+editor.readFile().name+'” before Scout edits it?', 'Save and continue',{allowAuto:true});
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
async function scoutPdf(file,signal,readText=true,upload,forSearch=false){
  const engine=await pdfEngine();
  const data=await (upload || await savedOfficeBlob(file)).arrayBuffer();
  const loader=engine.getDocument({data,isEvalSupported:false});
  try{
    const doc=await loader.promise;
    const lines=[doc.numPages+' pages'];
    const maxPages=forSearch?200:40,maxChars=forSearch?1000000:11000;
    let length=0,partial=false;
    if(readText){
      for(let page=1;page<=doc.numPages;page++){
        signal.throwIfAborted();
        if(page>maxPages || length>=maxChars){partial=true;lines.push('[Excerpt only]');break;}
        const text=(await (await doc.getPage(page)).getTextContent()).items.map(t=>t.str).join(' ');
        if(!text.trim() || text.length>maxChars-length)partial=true;
        lines.push('Page '+page+': '+text.slice(0,maxChars-length));
        length+=text.length;
      }
      for(const mark of file.content.annotations)lines.push('Page '+mark.page+' '+mark.kind+': '+mark.text);
    }
    return {pages:doc.numPages,text:lines.join('\n'),partial};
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
function scoutEditPreview(file,edit,inCall=false){
  const change=String(edit.operation || 'edit').replaceAll('_',' ');
  const target=[edit.worksheet,edit.range || edit.startCell || edit.find].filter(Boolean).join(' · ');
  let detail=change[0].toUpperCase()+change.slice(1)+(target?' · '+target:'');
  if(edit.operation==='replace_text')detail='“'+edit.find+'” → “'+edit.text+'”';
  else if(inCall && edit.operation==='set_formula')detail='Set '+target+' to '+edit.text;
  else if(edit.operation==='append_text')detail='Add “'+edit.text+'”';
  else if(edit.operation==='set_cells' && edit.rows?.length===1 && edit.rows[0].length===1)
    detail='Set '+target+' to “'+edit.rows[0][0]+'”';
  return 'Edit “'+file.name+'”?\n'+detail;
}
async function scoutApplyEdit(file,edit,request,root){
  const preview=scoutEditPreview(file,edit,!!request.submission?.voice?.live);
  if(!request.createdIds?.has(file.id))await scoutApproveChange(request,preview,file.name);
  else scoutCheckRequest(request);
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
  const receipt=edit.operation==='create_table' && request.tableRange?'I added a table to “'+updated.name+'” ('+request.tableRange+').':'I updated “'+updated.name+'”.';
  const detail=edit.operation==='create_table'?receipt:preview.split('\n').slice(1).join('\n');
  if(!writeAssistantMessage(assistantConversation(request.thread.id),'assistant',receipt,{edits:[{before:file,after:saved,detail}],links:[{id:updated.id,name:updated.name}]}))
    throw Error('The file was saved, but the chat receipt could not be saved.');
  request.submission?.voice?.live?.saved?.(saved,{worksheet:edit.worksheet,range:request.tableRange});
  if(window.betaAccount)await betaFlush();
  return updated;
}

function scoutEventRef(record){
  const {id,type,title,when,end,allDay,availability,location}=record;
  return {id,type,title,when,end,allDay,availability,location,repeating:Boolean(record.series || record.repeat)};
}
// Use the same account-scoped, durable store as the other Scout preferences.
const scoutApprovalKey='synchronous.assistantApproval';
function scoutAutoApproval(){
  try{return workspaceStorage.getItem(scoutApprovalKey)==='auto';}
  catch{return false;}
}
function scoutReviewCommand(text){
  if(text.length>4000)return null;
  const command=text.trim().toLowerCase().replace(/\s+/g,' ').replace(/[.!]+$/,'').replace(/^please /,'').replace(/ please$/,'');
  // Broad recognition may stop an action. Keep permission to send narrow and explicit.
  // People repeat themselves when interrupting. Normalize only a complete
  // stop or hold command. Never turn a fragment or a correction into consent.
  const interruption=command.replace(/^(?:hey )?scout[, ]+/,'').replace(/^please[, ]+/,'')
    .replace(/^(?:(?:yes|ok|okay)[,.! ]+)?send (?:it|that|this|the (?:message|email))[,.! ]+(?=(?:no|wait|actually|stop|cancel|don['’]?t|do not)\b)/,'');
  if(/^(stop|cancel|no)(?:[,.! ]+\1)+(?:[,.! ]+(?:right )?now)?$/.test(interruption) ||
      /^(?:stop|cancel)(?: working)? (?:right )?now$/.test(interruption))return 'cancel';
  if(/^(?:no[,.! ]+)?(wait|hold on|pause)(?:[,.! ]+\1)*$/.test(interruption))return 'hold';
  const veto=interruption.replace(/^(?:(?:no|wait|actually|hold on|please|(?:can|could|would) you)[, ]+)+(?=please |cancel|stop|do[n ]|never|discard|abort|pause|wait|hold)/,'')
    .replace(/\?$/,'').replace(/[, ]+please$/,'');
  // An article without a target is a cut-off command, not a request to abort
  // whatever is running. Match the whole instruction, including its scope.
  if(/^(?:stop|cancel|abort|discard) (?:(?:the|my)(?: current)?|this current|current)$/.test(veto))return 'incomplete';
  const current=/^(?:stop|cancel|abort|discard|stop working on) (?:(?:the|my|this) )?current (?:task|request|action|run|job)(?: (?:immediately|(?:right )?now))?$/.test(veto);
  const halt=current || /^(?:stop (?:working(?: on (?:this|that|it))?|what you(?: are|['’]re) doing)|(?:don['’]?t|do not) (?:proceed|continue))(?: (?:immediately|(?:right )?now))?$/.test(veto);
  const cancel=halt || command==='no' || /^(?:never ?mind|(?:cancel|stop|discard|abort|(?:don['’]?t|do not|never) send)(?: (?:it|that|this|the))?(?: (?:message|email|draft|action|request|task))?(?: (?:now|(?:just )?yet|anymore|for now))?)$/.test(veto);
  if(/^(?:wait|hold off) until i (?:confirm|approve|say so)$/.test(veto))return 'hold';
  if(!cancel && /^(?:(?:stop|pause|wait|hold off)(?: (?:on )?(?:this|it|that))?|hold (?:on|up)|hang on|give me|one (?:moment|second))(?: (?:for )?(?:(?:a|one) )?(?:sec(?:ond)?|minute|moment|now))?$/.test(veto))return 'hold';
  if(!cancel && /^(?:before you (?:do that|send(?: it)?),? )?(?:check with me|ask me|let me review it)(?: first)?$/.test(veto))return 'hold';
  if(cancel)return 'cancel';
  if(scoutApprovalIntent(text)==='send')return 'send';
  if(/^(?:approve|confirm) this action$/.test(command))return 'approve';
  // A fresh question is its own turn. Only an explicit draft edit belongs
  // in the message rewriter, which has no access to normal Scout tools.
  const edit=command.replace(/^(?:can|could|would) (?:you|u) (?:please )?/,'');
  const direct=scoutMessageEdit(text);
  if(direct)return 'revise';
  const wording=/^(?:edit|revise|rewrite|reword|shorten|expand|rephrase|change|make|replace) (?:it|(?:this |that |the )?(?:message|draft|text|wording|tone))\b/;
  const detail=/^(?:add|remove|include|mention)\b.*\b(?:in|to|from) (?:it|(?:this |the )?(?:message|draft))\b/;
  return wording.test(edit) || detail.test(edit)?'revise':null;
}

// Only an affirmative, standalone instruction can authorize the visible action.
// Keep punctuation indicating a question, and never infer permission from “sent”.
function scoutApprovalIntent(text,action=''){
  if(text.length>160)return '';
  const words=text.trim().toLowerCase().replace(/\s+/g,' ').replace(/[.!]+$/,'')
    .replace(/^(?:hey )?scout[, ]+/,'').replace(/^please[, ]+/,'')
    .replace(/^(?:yes|yeah|yep|okay|ok|sure)[,.! ]+/,'')
    .replace(/^go ahead (?:and )?/,'').replace(/^please[, ]+/,'')
    .replace(/,? please$/,'').replace(/\be-mail\b/g,'email');
  const question=words.endsWith('?') || /^(?:can|could|would|will|did) you /.test(words);
  const verb=words.replace(/\?+$/,'').replace(/^(?:can|could|would|will|did) you (?:please )?/,'').replace(/,? please$/,'');
  const target=action.toLowerCase();
  const send=/^send(?: (?:it|(?:this|that)(?: one)?|(?:(?:the|this|that) )?(email|message)))?(?: now)?$/.exec(verb);
  const confirm=/^(?:approve|confirm)(?: it| (?:this|that|the)(?: action)?)?$/.test(verb);
  const exact=target && verb===target;
  const other=/^(?:save (?:the )?draft|create (?:the )?event|run (?:the )?plan|allow once)$/.test(verb);
  if(!send && !confirm && !exact && !other){
    return /^(?:yes|yeah|yep|okay|ok|sure|please|go ahead|do it|sent(?: it| that)?)$/.test(verb)?'clarify':'';
  }
  if(question)return 'clarify';
  if(send){
    if(target && (!/^send (email|message)$/.test(target) || (send[1] && target!=='send '+send[1])))return 'mismatch';
    return 'send';
  }
  return confirm || exact || verb.replace(' the ',' ')===target?'approve':'mismatch';
}

function scoutReviewFeedback(text,action,intent=scoutApprovalIntent(text,action)){
  if(intent==='mismatch')return 'Use the action shown on this card.';
  if(intent==='clarify')return 'Say “approve this action” or “cancel”.';
  if(/^send (email|message)$/i.test(action)){
    if(scoutAsksAboutSend(text))return 'This draft is still waiting for your confirmation.';
    if(/^(?:please )?send (?:it|this|that|the (?:email|message)) (?:later|when|after|if|unless|tomorrow|at)\b/i.test(text.trim()))
      return 'I’ll leave the draft here. Say “send it” when you’re ready.';
  }
  return '';
}

function scoutAsksAboutSend(text){
  return /^(?:did (?:you send (?:it|that|this|the (?:message|email))|(?:it|that|this) send)|(?:has|was|is) (?:it|this|that) (?:been )?sent)(?: yet)?[?.!]*$/i.test(text.trim());
}

// A past-tense transcript or a question during a send is never a queued retry.
function scoutSendCheck(text){
  return scoutAsksAboutSend(text) ||
    (/\b(?:send|sent)\b/i.test(text) && scoutApprovalIntent(text)==='clarify');
}

function scoutSendStatus(messages){
  // Completed work stays beside the original prompt. A side question may
  // appear below a send that actually finished more recently.
  const latest=messages.reduce((last,row)=>!last || row.at>=last.at?row:last,null);
  const item=latest?.role==='assistant' && Array.isArray(latest.deliveries) && latest.deliveries.at(-1);
  if(item?.target?.type==='Messages' || (item?.target?.type==='Email' && item.target.folder==='sent'))
    return 'Yes, I sent it'+(item.to?' to '+item.to:'')+'.';
  if(item?.target?.folder==='drafts')return 'I saved a draft. It hasn’t been sent.';
  return 'There’s no confirmed send on the last response.';
}

function scoutRunReview(run){
  if(!run?.review || !run.waiter)return;
  return {key:run.waiter,action:'Run plan',detail:[run.title,...run.plan.remaining,run.plan.check].filter(Boolean).join('\n'),
    ready:!run.editing,approve:run.card.querySelector('.scout-approve'),
    cancel:run.card.querySelector('.scout-review-actions button')};
}

// The pending decision belongs to the live request, never to a saved message.
// Re-rendering the thread can reattach it, but replaying history cannot run it.
function scoutReviewInChat(detail,action,label,{request,anchor,summary,draft,fields}){
  const id=request?.thread.id || assistantThreadId;
  if(request && (assistantRequests.get(id)!==request || request.review))throw Error('This request is no longer available.');
  const card=element('section','','scout-review');
  card.setAttribute('role','group');
  card.setAttribute('aria-label',label);
  const controls=element('div','','scout-review-actions');
  const message=element('div','',draft?'scout-draft-intro':'scout-review-message');
  message.setAttribute('role','status');
  let preview,resize;
  const sending=draft && (action==='Send message' || action==='Send email');
  if(draft){
    const intro=sending?'Here’s the draft. You can edit it or send it now.':
      action==='Save draft'?'Here’s the draft. You can edit it before saving.':'';
    preview=scoutDraftPane(draft,text=>{
      const next=intro || text;
      if(message.textContent!==next)message.textContent=next;
    });
    card.classList.add('scout-review-with-draft');
    preview.pane.append(controls);
    card.append(message,preview.pane);
  }else if(fields){
    card.classList.add('scout-review-with-draft');
    const pane=element('section','','scout-draft-pane');
    const header=element('header','','scout-draft-header');
    header.append(element('strong',label));
    const body=element('div','','scout-draft-fields');
    for(const [name,value] of fields){
      const row=element('div','','scout-draft-row');
      row.append(element('span',name,'scout-draft-field-label'),element('span',value,'scout-draft-value'));
      body.append(row);
    }
    pane.append(header,body,controls);
    card.append(pane);
  }else{
    const heading=element('strong','Awaiting approval');
    heading.prepend(outlineIcon('shield'));
    card.append(heading,message,controls);
    // Let keyboard and touch users expand a long or multi-step proposal.
    const blurb=element('span',summary || detail.trim().split('\n',1)[0],'scout-review-blurb');
    message.append(blurb);
    const disclosure=element('details');
    const toggle=element('summary');
    toggle.append(outlineIcon('chevronDown'));
    disclosure.append(toggle,element('div',detail,'scout-review-detail'));
    resize=new ResizeObserver(()=>{
      if(!message.clientWidth)return;
      const expand=detail!==blurb.textContent || blurb.scrollWidth>message.clientWidth;
      if(expand && !disclosure.parentNode){
        toggle.prepend(blurb);
        message.append(disclosure);
      }else if(!expand && disclosure.parentNode){
        disclosure.open=false;
        message.replaceChildren(blurb);
      }
    });
    resize.observe(message);
  }
  const indicator='review:'+(request?.promptId || id);
  return new Promise(resolve=>{
    let revision;
    function finish(approved){
      if(request){
        if(request.review!==card)return;
        revision?.abort();
        assistantHeldReviews.delete(request.promptId);
        delete request.setReviewBusy;
        delete request.respondToReview;
        delete request.voiceReview;
        delete request.canRevise;
        request.signal.removeEventListener('abort',abort);
        delete request.review;
        if(request.run || request.thread.agentRun)agentTools.runsChanged();
        if(assistantThreadId===id){
          renderAssistantQueue();
          updateAssistantSend();
        }
        window.removeEventListener('pagehide',abort);
        briqPreferences.setActivity('Scout',indicator,0);
        briqPreferences.dismissActivityNotice(indicator);
      }
      resize?.disconnect();
      card.remove();
      resolve(approved);
    }
    const abort=()=>finish(false);
    const claim=()=>assistantThreadId===id && card.isConnected &&
      (!request || (request.review===card && resumeScoutReview(request)));
    const approveLabel=sending?'Send':action==='Create event'?'Create':action;
    const approve=button(approveLabel,()=>{
      const approved=preview?preview.read():true;
      if(approved && claim())finish(approved);
    },'scout-approve');
    const cancel=button('Cancel',()=>{if(claim())finish(false);});
    if(approveLabel!==action)approve.setAttribute('aria-label',action);
    controls.append(cancel,approve);
    if(anchor){
      anchor.after(card);
      card.scrollIntoView({block:'nearest'});
      return;
    }
    for(const held of assistantHeldReviews.values())if(held.thread.id===id)held.returnToReview=false;
    request.review=card;
    if(request.run || request.thread.agentRun)agentTools.runsChanged();
    // The call uses the same live preview, validation and single-use approval
    // controls as chat. Never recreate an approval from a transcript or reply.
    request.voiceReview=()=>({
      key:card,action,approve,cancel,version:preview?.version(),
      title:draft?.title || (fields?label:action),
      fields:card.querySelector('.scout-draft-fields'),
      detail:preview?preview.describe():fields?fields.map(row=>row.join(': ')).join('\n'):detail,
      ready:!revision && !approve.disabled && !card.querySelector('input,textarea,select,[inert]') && card.isConnected,
      issue:card.querySelector('.scout-draft-error')?.textContent
    });
    request.setReviewBusy=busy=>{
      cancel.disabled=busy;
      approve.disabled=busy || !!revision;
    };
    const editable=draft?.title==='Email draft' || (action==='Send message' && !!preview);
    request.canRevise=text=>editable && !revision && !['cancel','hold','incomplete','send','approve'].includes(scoutReviewCommand(text));
    request.respondToReview=(text,typed)=>{
      if(assistantThreadId!==id || request.review!==card || !card.isConnected ||
         (assistantRequests.get(id)!==request && scoutHeldReview(id)!==request))return false;
      const command=scoutReviewCommand(text);
      if(command==='hold' && typed){
        $('assistant-status').textContent='Paused for your review.';
        return true;
      }
      if(command==='cancel' && typed){cancel.click();return true;}
      if(typed){
        const feedback=scoutReviewFeedback(text,action);
        if(feedback){$('assistant-status').textContent=feedback;return true;}
        if((command==='send' && sending) || command==='approve'){
          const live=request.voiceReview();
          if(!live.ready || live.issue || document.hidden)return false;
          approve.click();
          return true;
        }
      }
      if(revision)return false;
      // Steer explicitly targets this draft. Plain Enter only does so for a
      // recognized revision, never for a separate question.
      if(!request.canRevise(text) || (typed && command!=='revise'))return false;
      if(!claim())return false;
      revision=new AbortController();
      const {signal}=revision;
      approve.disabled=true;
      preview.setRevising(true);
      renderAssistantQueue();
      const intro=message.textContent;
      message.textContent='Revising message…';
      const issue=card.querySelector('.scout-draft-error');
      issue.textContent='';
      preview.revise(text,request,signal).catch(error=>{
        if(!signal.aborted)issue.textContent=error.name==='TimeoutError'?'The revision timed out. Try again.':scoutErrorMessage(error);
      }).finally(()=>{
        if(signal.aborted)return;
        revision=null;
        message.textContent=intro;
        preview.setRevising(false);
        approve.disabled=false;
        if(assistantThreadId===id){
          renderAssistantQueue();
          updateAssistantSend();
        }
      });
      return true;
    };
    renderAssistantQueue();
    if(assistantThreadId===id)updateAssistantSend();
    request.signal.addEventListener('abort',abort,{once:true});
    window.addEventListener('pagehide',abort,{once:true});
    briqPreferences.setActivity('Scout',indicator,1);
    if(!scoutChatVisible(id) || document.hidden)
      briqPreferences.activityNotice(indicator,'Scout needs approval','Review the proposed action.',{type:'Scout'},
        ()=>scoutHost().showScoutReceipt(id,request.promptId));
    if(assistantThreadId===id)renderAssistantProgress($('assistant-thread'),request);
  });
}
// Hold uncommitted work while an interruption is being transcribed. A live
// steering command aborts only the stale inference, never an external write.
async function scoutWaitForVoice(request){
  while(request.submission?.listening?.size){
    request.signal.throwIfAborted();
    const interrupted=Promise.withResolvers();
    const abort=()=>interrupted.reject(request.signal.reason);
    request.signal.addEventListener('abort',abort,{once:true});
    try{
      await Promise.race([Promise.all([...request.submission.listening]),interrupted.promise]);
    }finally{
      request.signal.removeEventListener('abort',abort);
    }
  }
  request.signal.throwIfAborted();
}
async function scoutApprove(request,detail,action,{allowAuto=false,label='Review Scout request',summary,draft,fields}={}){
  await scoutWaitForVoice(request);
  if(request.pauseGate)await scoutRuns.checkpoint(request);
  request.signal.throwIfAborted();
  // Only explicitly eligible steps may be delegated. Turning it off revokes pending steps too.
  if(allowAuto && request.autoApprove && scoutAutoApproval())return draft?.validate(draft.values);
  const approved=request.thread && assistantRequests.get(request.thread.id)===request
    ? await scoutReviewInChat(detail,action,label,{request,summary,draft,fields}) : await workspaceConfirm(draft?scoutDraftDetail(draft):detail,action);
  request.signal.throwIfAborted();
  if(!approved){
    request.cancelled=true;
    throw Error('Cancelled. No change was made for this step.');
  }
  if(draft)return approved===true?draft.validate(draft.values):approved;
}
// Existing-item edits can be delegated independently of final send reviews.
async function scoutApproveChange(request,detail,summary){
  scoutCheckRequest(request);
  await scoutApprove(request,detail,'Approve',{allowAuto:true,label:'Review changes',summary});
  scoutCheckRequest(request);
}
async function scoutInspect({source,start,end,id,query='',offset=0},request,scope){
  const signal=request.signal;
  if(source==='meeting_materials'){
    const record=request.events.get(id);
    if(!record || record.type!=='meeting')throw Error('Find this meeting on your Briq calendar first.');
    await scoutApprove(request,'Read saved notes and the latest available transcript for “'+record.title+'” with Scout?', 'Read materials',{allowAuto:true});
    scoutCheckReading(request);
    const notes=files.filter(f=>f.meetingId===id && !f.trash && f.type==='Note').map(noteText);
    const room=meetingRoomId(record.url);
    if(room && record.meetingArchiveAccess){
      const get=async path=>{
        const response=await fetch('/api/meetings/'+room+'/archive'+path,{signal,headers:{'X-Meeting-Archive':record.meetingArchiveAccess},cache:'no-store'});
        if(!response.ok)throw Error('Could not read the meeting archive.');
        return response.json();
      };
      const {sessions}=await get('');
      scoutCheckReading(request);
      const latest=sessions.sort((a,b)=>Date.parse(b.created)-Date.parse(a.created))[0];
      if(latest){
        const saved=await get('/'+encodeURIComponent(latest.id)+'/summary');
        scoutCheckReading(request);
        const highlights=typeof scoutEvidence==='undefined'?'':scoutEvidence.highlights(
          saved.transcriptLines,query||request.prompt||'');
        return {notes:[...notes,saved.notes],...(highlights?{highlights}:{}),transcript:saved.transcript};
      }
    }
    return {notes,transcript:null};
  }
  if(source==='messages'){
    if(!workspaceStaticPreview && !workspaceHasServer)throw Error('Messages is unavailable in this workspace.');
    const workspace=request.messagesWorkspace ?? currentMessagesWorkspace();
    const checkWorkspace=()=>{
      signal.throwIfAborted();
      if(currentMessagesWorkspace()!==workspace)throw Error('Your Messages workspace changed. Ask again in the selected workspace.');
    };
    checkWorkspace();
    if(typeof query!=='string' || query.length>300 || !Number.isSafeInteger(offset) || offset<0)
      throw Error('Choose a valid conversation search and offset.');
    const room=request.rooms.get(id);
    if(id && !room)throw Error('Look up the conversation first.');
    await scoutApprove(request,room?'Read the latest messages from “'+room.name+'” with Scout?':'Show Scout your Briq conversation names and participants?', 'Allow once',{allowAuto:true});
    checkWorkspace();
    if(room){
      const {items}=await collabRequest('history',{room:id,workspace},undefined,signal);
      checkWorkspace();
      return items.slice(-25).map(({author,message})=>({author,message}));
    }
    request.messagesWorkspace=workspace;
    const {rooms}=await collabRequest('inbox',{workspace},undefined,signal);
    checkWorkspace();
    const term=query.trim().toLowerCase();
    const matches=rooms.filter(r=>r.kind!=='board' && (!term ||
      [r.name,...(r.members || [])].some(name=>String(name).toLowerCase().includes(term))));
    const page=matches.slice(offset,offset+40).map(({id,name,members,kind})=>{
      const info={id,name,members,kind};
      request.rooms.set(id,info);
      return info;
    });
    const next=offset+page.length;
    return offset || matches.length>page.length ? {rooms:page,total:matches.length,next:next<matches.length?next:null} : page;
  }
  if(!['calendar','google','microsoft'].includes(source))throw Error('Choose a supported calendar.');
  const from=calendarDate(assistantCalendarValue(start)),until=calendarDate(assistantCalendarValue(end));
  if(!(until>from) || until-from>32*86400000)throw Error('Choose a date range of up to 31 days.');
  if(source==='calendar'){
    if(scope?.mode!=='workspace' && !(scope?.mode==='page' && ['Meetings','Calendar','Scheduled'].includes(view)))
      await scoutApprove(request,'Read Briq calendar titles and availability from '+start+' until '+end+' with Scout?', 'Allow once',{allowAuto:true});
    const events=[];
    for(const record of workspaceRecords){
      if(!['meeting','event'].includes(record.type)||record.trash||!visibleCalendarRecord(record))continue;
      for(const {item} of calendarOccurrences(record,from,until)){
        events.push({...scoutEventRef(record),when:item.when,end:item.end});
        request.events.set(record.id,record);
      }
    }
    return events.sort((a,b)=>calendarDate(a.when)-calendarDate(b.when));
  }
  const account=(await getCalendarAccounts())[source];
  if(!account?.connected)throw Error('Connect '+calendarNames[source]+' first.');
  await scoutApprove(request,'Read '+calendarNames[source]+' titles and availability from '+start+' until '+end+' with Scout?', 'Allow once',{allowAuto:true});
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
  if(emails.some(e=>!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(e)))throw Error('Check the recipient addresses.');
  return emails;
}
async function scoutMailSenders(provider,id,request){
  if(provider && !mailProviders.includes(provider))throw Error('Choose a connected Gmail or Outlook account.');
  const attached=[...request.mailProviders];
  const eligible=provider?[provider]:attached;
  const accounts=attached.length
    ? eligible.filter(key=>request.mailProviders.has(key) && pluginAccounts[key]?.connected).flatMap(key=>{
        const account=pluginAccounts[key],boxes=account.mailboxes?.length?account.mailboxes:[account];
        return boxes.map(box=>({...box,provider:key,connected:true}));
      })
    : (await getMailAccounts()).filter(account=>account.connected && (!provider || account.provider===provider));
  scoutCheckRequest(request);
  if(!accounts.length)throw Error('Connect a Gmail or Outlook account in Mail to send this email.');
  const senders=id?accounts.filter(account=>account.email?.toLowerCase()===id.toLowerCase()):accounts;
  if(!senders.length)throw Error('The requested sender is not connected. Choose a connected mailbox.');
  return senders;
}

// Inline plots have no Space file. Freeze just the plotted series and make
// the PNG on preview or approval. Both paths use the very same bytes.
function scoutInlineChartFiles(reply,request,images=scoutInline.chartImages(reply)){
  const names=new Set();
  return images.map(({title,render})=>{
    const base=title.replace(/[\x00-\x1f\x7f/\\]/g,'_').trim() || 'Chart';
    let name=base+'.png';
    for(let i=2;names.has(name);i++)name=base+' '+i+'.png';
    names.add(name);
    const check=()=>{
      scoutCheckRequest(request);
      const current=assistantConversation(request.thread.id)?.content.find(m=>m.id===reply.id);
      if(!current || current.undone || current.text!==reply.text || current.inlineKind!==reply.inlineKind)
        throw Error('The chart changed. Review the latest chart before sending it.');
    };
    let png;
    return {id:crypto.randomUUID(),type:'Chart',name,check,async export(){
      check();
      const blob=await (png??=render());
      check();
      return new File([blob],name,{type:'image/png'});
    }};
  });
}

async function scoutSendReplyFiles({ids,recipient,count,chartsOnly},request,scope){
  scoutCheckRequest(request);
  const available=()=>{
    const scoped=scope?.mode==='tabs' || scope?.mode==='folder' || scope?.mode==='page' && scope.parent;
    const current=scoped && assistantScope(request.scopeProject,scope.mode,false);
    const allowed=scoped && new Set([current?.item,...(current?.items || [])].map(file=>file?.id));
    return ids.map(id=>{
      const inline=request.chatCharts?.find(file=>file.id===id);
      if(inline)return inline;
      const file=scoutStoredFile(id);
      if(!file || file.assistantChat || isContainer(file) || (allowed && !allowed.has(id)))
        throw Error('A file from the previous reply is no longer available in this context. Choose the files to send.');
      return file;
    });
  };
  const selected=available().filter(file=>!chartsOnly || file.type==='Chart');
  if(!selected.length)return 'Which chart would you like to send?';
  if(count && selected.length!==count && selected.every(file=>file.type==='Chart'))
    return 'Which chart should I send to '+recipient+'?'+(selected.length===2?' Or should I send both?':'');
  if(count && selected.length!==count)return 'Which '+(count===2?'two files':'file')+' should I send to '+recipient+'?';
  const inbox=await scoutInspect({source:'messages',query:recipient},request,scope);
  const term=recipient.toLowerCase();
  const matches=(inbox.rooms || inbox).filter(room=>room.kind==='direct' && room.name &&
    (room.name.toLowerCase()===term || room.name.toLowerCase().startsWith(term+' ')));
  if(inbox.next || matches.length!==1)return 'Which conversation should I use for '+recipient+'? Please give the full name.';
  return scoutExternal({operation:'send_message',id:matches[0].id,body:'',
    attachment:selected.map(file=>file.id).join(',')},request,null,available);
}

// Send a portable rendering of the visible, filtered data. Reports with more
// than one figure need a slide per figure so none are silently left out.
function scoutChartAttachment(file){
  const report=chartReportView(file.content);
  const figures=report.pages.flatMap(page=>{
    const rows=chartFilteredRows(report,page);
    return page.visuals.flatMap(v=>{
      const measure=report.measures?.find(m=>m.id===v.measure);
      const shape={...v,title:chartTitle(v,report),y:measure?.name || v.y};
      return reportOfficeFigures(shape,chartGroups(report,v,rows),chartFacets(report,v,rows));
    });
  });
  if(!figures.length)throw Error('Add a visual to “'+file.name+'” before sending it.');
  if(figures.length===1 && figures[0].imageSource){
    return {ext:'png',mime:'image/png',async render(){
      return (await renderOfficeChartImage(figures[0].imageSource)).bytes;
    }};
  }
  return {ext:'pptx',mime:'application/vnd.openxmlformats-officedocument.presentationml.presentation',render(){
    const deck={type:'Slide',name:file.name,content:[[file.name,'','cover']]};
    return insertOfficeVisuals(deck,chartInsertFigures(figures,'image'),nativeExport.Slide[3](deck));
  }};
}

// Resolve a copy locally. Only safe export formats are supported here, never
// the raw workspace record (which can contain private sync or sharing fields).
function workspaceMessageAttachment(file,check){
  const {id,name,type,officeBlob}=file;
  const format=nativeExport[type];
  const chart=type==='Chart' && !officeBlob ? scoutChartAttachment(file) : null;
  const ext=officeBlob?file.officeExtension:chart?.ext || format?.[1] || ({Note:'txt',Snippet:'md'})[type];
  if(!ext || file.responseSourceForm || (officeBlob && !format && type!=='PDF'))throw Error('Choose a saved document, slide deck, sheet, chart, drawing, PDF, note or snippet.');
  const suffix='.'+ext;
  const base=name.toLowerCase().endsWith(suffix)?name.slice(0,-suffix.length):name;
  const filename=base.replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,200-suffix.length)+suffix;
  check();
  return {id,type,name:filename,check,async export(){
    check();
    const data=chart?await chart.render():officeBlob?await savedOfficeBlob(file):format?format[3](file):exportFormat(file)[3];
    check();
    return new File([data],filename,chart?{type:chart.mime}:undefined);
  }};
}

function scoutAttachmentPicker(request,available){
  const normalize=text=>text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const accessible=()=>available().filter(file=>!isContainer(file) && !file.assistantChat);
  function locate(key,direction){
    const candidates=accessible();
    const uploads=candidates.filter(file=>file.original && file.name===key);
    if(uploads.length>1)throw Error('More than one upload has that name. Choose one file to attach.');
    const exact=uploads[0] || candidates.find(file=>file.id===key);
    if(exact)return exact;
    const term=normalize(key.replace(/\.(?:pptx?|odp|docx?|odt|rtf|xlsx?|ods|odg|pdf|txt|md|png)$/i,''));
    if(!term)throw Error('Choose a file to attach.');
    const matches=list=>{
      const same=list.filter(f=>normalize(f.name)===term);
      if(same.length)return same;
      const title=term.replace(/ (?:slide deck|slides|presentation|deck)$/,'');
      return list.filter(f=>(title===term || f.type==='Slide') && (' '+normalize(f.name)+' ').includes(' '+title+' '));
    };
    let found=matches(candidates);
    // With the default blank chat, resolve only a filename explicitly supplied
    // by the user. Do not send a file index to the model or expand a chosen scope.
    if(!found.length && (request.scopeMode==='off' || request.scopeMode==='page' && request.scopeProject==='current') &&
      workspaceStorage.getItem('synchronous.assistantContext')===null &&
      (' '+normalize(direction)+' ').includes(' '+term+' ')){
      found=matches(files.filter(f=>!f.trash && !isContainer(f) && !f.assistantChat));
    }
    if(found.length>1)throw Error('More than one file matches. Choose the exact file to attach.');
    if(!found.length)throw Error('I couldn’t find that file in this chat or its workspace context. Choose the file in Scout and try again.');
    return found[0];
  }
  return (value,direction=request.prompt || '')=>{
    if(value==null || value==='')return [];
    if(typeof value!=='string')throw Error('Choose a saved file to attach.');
    const single=available().some(f=>f.name===value || f.type==='Chart' && f.name+'.png'===value);
    const refs=single?[value]:value.split(',').map(key=>key.trim());
    if(refs.length>8)throw Error('Choose up to eight files.');
    const selected=new Map();
    for(const key of refs){
      const file=locate(key,direction);
      const {id,name,type,updated,officeBlob}=file;
      if(request.chatCharts?.includes(file)){
        file.check();
        selected.set(id,file);
        continue;
      }
      if(file.original instanceof File){
        if(name.length>200)throw Error('Shorten the filename to 200 characters or fewer.');
        selected.set(id,{id,type,name,check:()=>scoutCheckRequest(request),export:()=>file.original});
        continue;
      }
      const check=()=>{
        scoutCheckRequest(request);
        const current=locate(key,direction);
        if(current.id!==id || current.name!==name || current.type!==type || current.updated!==updated ||
          current.officeBlob!==officeBlob || scoutEditors().some(({editor})=>editor.routeFile?.id===id && editor.dirty()))
          throw Error('Save and review the latest version of “'+name+'” before sending.');
      };
      selected.set(id,workspaceMessageAttachment(file,check));
    }
    return [...selected.values()];
  };
}

// POST the send exactly once. A missing response, or Outlook accepting a
// request for later processing, is not proof that a sent copy exists.
async function scoutSendDraft(provider,connectionId,draft){
  const payload={id:draft.id,connectionId,returnMessageId:true};
  try{
    const result=await accountRequest(provider,'send',payload,AbortSignal.timeout(30000));
    if(result?.ok===true && (!draft.lookup || (provider==='gmail' && result.messageId)))return result;
  }catch(error){
    if(error.status>=400 && error.status<500 && error.status!==408)throw error;
  }
  if(draft.lookup){
    const timeout=AbortSignal.timeout(8000);
    for(const delay of [0,400,1200,2400]){
      if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
      if(timeout.aborted)break;
      try{
        const status=await accountRequest(provider,'send-status',{id:draft.id,connectionId,lookup:draft.lookup},timeout);
        if(status?.ok===true && status.recovered===true && typeof status.messageId==='string' && status.messageId)return status;
      }catch(error){
        if(error.status>=400 && error.status<500 && ![404,408].includes(error.status))break;
      }
    }
  }
  throw Error('I couldn’t confirm the send. Check Drafts and Sent before retrying. I haven’t sent it again.');
}

async function scoutExternal(a,request,included,messageFiles){
  scoutCheckRequest(request);
  const {operation,provider,id,subject,body,to}=a;
  const confirm=async(detail,label,draft,allowAuto=false)=>{
    const approved=await scoutApprove(request,detail,label,{draft,allowAuto});
    scoutCheckRequest(request);
    request.committing=true;
    if(!['send_message','send_email','draft_email'].includes(operation))request.externalAttempt=true;
    return approved;
  };
  if(['start_live_notes','stop_live_notes'].includes(operation))return scoutLiveMeeting(a,request);
  const pickFiles=scoutAttachmentPicker(request,messageFiles || (()=>files.filter(f=>!f.trash && included?.has(f.id))));
  if(operation==='send_message'){
    if(!request.rooms.has(id))throw Error('Choose a conversation first.');
    const workspace=request.messagesWorkspace || currentMessagesWorkspace();
    const attachments=pickFiles(a.attachment);
    if(!body?.trim() && !attachments.length)throw Error('Provide a message or attach a file.');
    const preview=scoutMessageDraft(id,body || '',request.rooms,attachments,pickFiles);
    // Compare resolved recipients and file IDs, including any changes made during review.
    const sent=request.sentMessages??=new Set();
    const checkReplay=({roomId,body,files})=>{
      const key=JSON.stringify([workspace,roomId,body.trim(),files.map(file=>file.id).sort()]);
      if(sent.has(key))throw Error('Stopped before repeating a confirmed message.');
      return key;
    };
    checkReplay(preview.values);
    const final=await confirm(preview.summary(preview.values),'Send message',preview);
    const key=checkReplay(final);
    const room=request.rooms.get(final.roomId);
    const query={room:final.roomId,workspace};
    const verify=async()=>{
      const {rooms}=await collabRequest('inbox',{workspace},undefined,request.signal);
      const current=rooms?.find(r=>r.id===final.roomId&&r.kind!=='board');
      const identities=r=>JSON.stringify([...(r.members||[])].sort());
      if(currentMessagesWorkspace()!==workspace || !current || current.kind!==room.kind || current.name!==room.name || identities(current)!==identities(room))
        throw Error('The conversation or its participants changed. Nothing was sent. Review the recipients again.');
      scoutCheckRequest(request);
      for(const file of final.files)file.check();
    };
    const payload={id:crypto.randomUUID(),message:final.body,replyTo:null};
    if(final.files.length){
      setAssistantProgress(request,'Preparing attachments');
      const uploads=[];
      for(const file of final.files)uploads.push(await file.export());
      await verify();
      await uploadMessageFiles(final.roomId,payload.id,uploads,{workspace,signal:request.signal,
        onUpload:file=>setAssistantProgress(request,'Uploading '+file.name)});
      payload.uploaded=true;
    }
    await verify();
    request.externalAttempt=true;
    let receipt;
    try{
      receipt=await collabRequest('send',query,payload);
    }catch(error){
      if(error.status<500 && error.status!==408)throw error;
      // An acknowledgement can be lost after the server commits. Never submit
      // a second send. Resolve only a matching sender-scoped immutable event.
      setAssistantProgress(request,'Verifying the message');
      receipt=await collabRequest('send-status',{...query,requestId:payload.id},undefined,
        AbortSignal.timeout(6000)).catch(()=>null);
      if(!receipt?.id)throw Error('I couldn’t verify the send. Check the conversation before retrying.');
    }
    if(receipt?.ok!==true || (receipt.id!=null && receipt.id!==payload.id && !String(receipt.id).endsWith('-'+payload.id)))
      throw Error('Messages did not confirm this send. Check the conversation before retrying.');
    sent.add(key);
    request.notificationTarget={type:'Messages',roomId:final.roomId,workspace,messageId:receipt.id || payload.id};
    scoutActivity.record(request,request.notificationTarget,final,preview.values.from,room.name);
    const what=final.files.length>1?final.files.length+' files':final.files.length?'“'+final.files[0].name+'”':'the message';
    return 'I sent '+what+' to '+room.name+'.';
  }
  if(['create_event','move_event','cancel_event'].includes(operation)){
    if(!['google','microsoft'].includes(provider))throw Error('Choose a connected calendar.');
    const account=(await getCalendarAccounts())[provider];
    if(!account?.connected)throw Error('Connect '+calendarNames[provider]+' first.');
    const create=operation==='create_event',cancel=operation==='cancel_event';
    const prior=request.cloudEvents.get(id),event=prior?.event;
    if(!create && (!event?.editable || event.private || !event.etag || prior.source!==provider || account.email!==prior.account))
      throw Error('Choose an editable event from the selected calendar.');
    if(!create && to)throw Error('Moving an event keeps its original guest list.');
    const data={title:event?.title,id:event?.id,etag:event?.etag,requestId:crypto.randomUUID(),guests:event?.guests || [],description:body,video:a.video===true,changed:['start','end','allDay']};
    let timing='';
    if(!cancel){
      const start=assistantCalendarValue(a.start),end=assistantCalendarValue(a.end);
      if(start.length!==end.length || start>=end)throw Error('Choose an end after the start.');
      data.allDay=start.length===10;
      data.start=data.allDay?start:calendarDate(start).toISOString();
      data.end=data.allDay?end:calendarDate(end).toISOString();
      timing='\n'+start+' to '+end+' ('+Intl.DateTimeFormat().resolvedOptions().timeZone+')';
    }
    const calendar=[calendarNames[provider],account.email].filter(Boolean).join(' · ');
    if(create){
      const preview=scoutEventDraft({title:subject,to,body,calendar,when:timing.trim().replace(/(\d)T(?=\d)/g,'$1 '),video:data.video});
      Object.assign(data,await confirm(preview.summary(preview.values),'Create event',preview));
    }else{
      const label=cancel?'Cancel':'Reschedule';
      await confirm(label+' “'+data.title+'” on '+calendar+'?\nOriginally '+event.start+timing+
        (data.guests.length?'\nGuests may be notified: '+data.guests.join(', '):''),label+' event');
    }
    const result=await cloudCalendarRequest(provider+'/events',create?'POST':cancel?'DELETE':'PATCH',data);
    if(!result.ok)throw Error('Calendar did not confirm the change. Check it before retrying.');
    upcomingCalendarCache.delete(provider);
    request.cloudEvents.delete(id);
    calendarState.instance?.refetchEvents();
    const day=cancel && !event.allDay?localDayKey(new Date(event.start)):(cancel?event.start:a.start).slice(0,10);
    request.notificationTarget={type:'Calendar',provider,day};
    // A connected event has no local record. Keep only the confirmed title
    // and time for its receipt, never the provider payload or guest list.
    if(!cancel)(request.calendarReceipts??=[]).push({
      provider,title:data.title,when:data.start,end:data.end,allDay:data.allDay,type:data.video?'meeting':'event'
    });
    return (create?'Created':cancel?'Cancelled':'Rescheduled')+' “'+data.title+'” on '+calendarNames[provider]+'.';
  }
  if(['send_email','draft_email'].includes(operation)){
    const send=operation==='send_email';
    if(!send && (!request.mailProviders.has(provider) || !mailProviders.includes(provider)))
      throw Error('Choose a connected Gmail or Outlook mailbox in this reading scope.');
    const senders=await scoutMailSenders(provider,id,request);
    const labels=senders.map(account=>account.email || cloudApps[account.provider]);
    const senderOptions=send && senders.length>1?senders.map((account,index)=>({
      value:String(index),label:account.email?account.email+' · '+cloudApps[account.provider]:labels[index]
    })):null;
    if(!send && senders.length>1)throw Error('Choose the sender mailbox by email address.');
    const selected=pickFiles(a.attachment);
    const preview=scoutEmailDraft({to,subject,body,sender:senderOptions?'':labels[0],senderOptions,
      files:selected,send,connected:true});
    const final=await confirm(preview.summary(preview.values),send?'Send email':'Save draft',preview,!send);
    const {provider:destination,connectionId}=senders[senderOptions?Number(final.sender):0];
    const attachments=[];
    let bytes=0;
    for(const file of selected){
      const blob=await file.export();
      bytes+=blob.size;
      if(bytes>2*1024*1024)throw Error('Choose attachments totaling up to 2 MiB. Nothing was sent.');
      attachments.push({name:file.name,base64:await fileBase64(blob)});
    }
    scoutCheckRequest(request);
    for(const file of selected)file.check();
    request.externalAttempt=true;
    if(send){
      const attempts=request.mailAttempts??=new Set();
      const key=JSON.stringify([destination,connectionId,final.recipients.map(r=>r.trim().toLowerCase()).sort(),
        final.subject.trim(),final.body.trim(),selected.map(file=>file.id).sort()]);
      if(attempts.has(key))throw Error('This email was already attempted. Check Sent before retrying.');
      attempts.add(key);
    }
    const draft=await accountRequest(destination,'draft',{
      connectionId,attachments,to:final.recipients,subject:final.subject,body:final.body,html:false,returnMessageId:true
    });
    if(!draft.id)throw Error('The mailbox did not confirm saving the draft.');
    scoutCheckRequest(request);
    const receipt=send?await scoutSendDraft(destination,connectionId,draft):draft;
    request.notificationTarget={type:'Email',provider:destination,connectionId,folder:send?'sent':'drafts',messageId:receipt.messageId};
    request.submission?.voice?.mailEvent?.({...request.notificationTarget, type:'receipt'});
    scoutActivity.record(request,request.notificationTarget,{...final,files:selected},labels[senderOptions?Number(final.sender):0]);
    if(!send)return 'I saved “'+final.subject+'” in Drafts.';
    return 'I sent “'+final.subject+'” to '+(final.recipients.length===1?final.recipients[0]:final.recipients.length+' recipients')+'.';
  }
  if(!request.mailProviders.has(provider) || !mailProviders.includes(provider))throw Error('Choose a connected mailbox in this reading scope.');
  if(!pluginAccounts[provider]?.connected)throw Error('Connect your mailbox first.');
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
  request.submission?.voice?.mailEvent?.({...request.notificationTarget,type:'receipt'});
  return 'Applied “'+label+'” to “'+message.subject+'”.';
}

// Quoted commands also work without a model connection.
function scoutLiteralEdit(prompt,file,callSheet){
  let text=prompt.trim().replace(/^(?:(?:please|(?:can|could|would) (?:you|u))\s+)+/i,'');
  if(callSheet?.cell && /^[A-Z]{1,3}[1-9]\d*$/.test(callSheet.cell))
    text=text.replace(/^(set|change|update) (?:this|the selected|that) cell (?=to |= )/i,'$1 '+callSheet.cell+' ');
  const table=/^(?:(?:can|could|would) (?:you|u) )?(?:please )?(?:edit (?:this|the|my|the attached) (?:sheet|spreadsheet|file|workbook) and )?(?:add|insert|create|make) (?:a |an? excel )?table(?: (?:to|in|on|from|using) (?:this|the|my|the attached|the current) (?:sheet|spreadsheet|file|workbook|data))?(?: (?:in |on )?(?:worksheet |tab )?["“]([^"”]+)["”])?(?: (?:for |from |at |using |in )?([a-z]{1,3}\d+:[a-z]{1,3}\d+))?[.!?]*$/i.exec(text);
  if(file.type==='Sheet' && table)return {operation:'create_table',worksheet:table[1] || '',range:table[2] || ''};
  const replace=/^replace ["“]([^"”]+)["”] with ["“]([^"”]*)["”](?: in (?:this|the current) (?:doc(?:ument)?|file|presentation|note|drawing|snippet|code))?[.!?]?$/i.exec(text);
  if(replace)return {operation:'replace_text',find:replace[1],text:replace[2]};
  const append=/^append ["“]([^"”]+)["”](?: to (?:this|the current) (?:doc(?:ument)?|file|note|snippet|code))?[.!?]?$/i.exec(text);
  if(append)return {operation:'append_text',text:append[1]};
  const cell=/^set (?:cell )?([a-z]{1,3}\d+) to ["“]([^"”]*)["”][.!?]?$/i.exec(text);
  if(cell && file.type==='Sheet')return {operation:'set_cells',startCell:cell[1],worksheet:'',rows:[[cell[2]]]};
  if(callSheet && file.type==='Sheet'){
    const numeric=/^(?:set|change|update) (?:cell )?([a-z]{1,3}[1-9]\d*) (?:to|=) (-?(?:0|[1-9]\d*)(?:\.\d+)?)[.!?]?$/i.exec(text);
    if(numeric && numeric[2].replace(/\D/g,'').length<=15)
      return {operation:'set_cells',startCell:numeric[1].toUpperCase(),worksheet:'',rows:[[Number(numeric[2])]]};
    const formula=/^(?:set|change|update) (?:cell )?([a-z]{1,3}[1-9]\d*) to (=.+)$/i.exec(text);
    if(formula){
      scoutFormula(formula[2]);
      return {operation:'set_formula',startCell:formula[1].toUpperCase(),worksheet:'',text:formula[2]};
    }
  }
}

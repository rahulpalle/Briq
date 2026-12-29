// Queue receipts live with the account, so delivery also runs after a reload.
// Background work has read-only snapshot tools. Writes require local proposal review.
const scoutPendingKey='synchronous.scoutPending';
function scoutPending(){
  let items;
  try{items=JSON.parse(workspaceStorage.getItem(scoutPendingKey) || '[]');}catch{return [];}
  return Array.isArray(items)?items.filter(job=>job?.id && job.thread && Number.isFinite(job.at)):[];
}
let scoutPollTimer,scoutPolling=false;
function scoutPendingChange(id,entry){
  const rest=scoutPending().filter(job=>job.id!==id);
  workspaceStorage.setItem(scoutPendingKey,JSON.stringify(entry?[...rest,entry]:rest));
  agentTools.runsChanged();
  if(entry)scoutHost().scoutSchedulePoll();
}
function scoutSchedulePoll(){
  if(!scoutPollTimer && scoutPending().length)
    scoutPollTimer=setTimeout(()=>{scoutPollTimer=null;void scoutPollWork();},3500);
}
async function scoutJobCall(action,body,id){
  const response=await fetch(scoutEndpoint(action,id?'id='+encodeURIComponent(id):''),{
    cache:'no-store',signal:AbortSignal.timeout(15000),
    ...(body?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}:{})});
  const result=await response.json();
  if(!response.ok)throw Object.assign(Error(result.error || 'Could not check Scout task.'),{status:response.status});
  return result;
}
async function scoutQueueJob(thread,{model,reasoningEffort},prompt,context,meeting,project,promptId,independentReview=false,team=false,resumeId){
  if(model==='local')throw Error('Choose a connected model for background work.');
  const {id}=await scoutJobCall('jobs',{model,reasoningEffort,prompt,context,independentReview,team,resumeId});
  scoutPendingChange(id,{id,thread,meeting,project,promptId,at:Date.now()});
  return id;
}
async function scoutWorkCommand(prompt,request,scope,attached){
  const {model}=request;
  const id=request.thread.id;
  if(/^cancel (?:my )?background (?:task|job)[.!]?$/i.test(prompt)){
    const item=scoutPending().findLast(item=>item.thread===id && !item.live);
    if(!item)throw Error('No background assignment is pending in this chat.');
    await scoutJobCall('cancel-job',{id:item.id});
    scoutPendingChange(item.id);
    request.outcome='stopped';
    return 'Cancelled the background assignment. No result will be delivered.';
  }
  const match=/^(?:run |work )?(?:in (?:the )?)?background(?: task)?\s*:\s*(.+)$/is.exec(prompt);
  if(!match)return;
  if(scope?.mode==='selection' || attached.some(a=>a.image || a.plugin))
    throw Error('Use saved text or file sources for background work.');
  if(model==='local')throw Error('Choose a connected model for background work.');
  const team=/^team\s*:\s*\S/i.test(match[1]);
  const independentReview=/^independent review\s*:\s*\S/i.test(match[1]);
  const task=match[1].replace(/^(?:independent review|team)\s*:\s*(?=\S)/i,'');
  const selected=attached.slice();
  if(!selected.length && ['folder','workspace'].includes(scope?.mode)){
    const matches=scoutKnowledge.rank(scope.items.filter(f=>!isContainer(f)),task).filter(r=>r.score>0);
    for(const {file} of matches.slice(0,5))selected.push({name:file.name,file});
  }
  const sources=await assistantSources(task,scope,selected,request);
  const budget=Math.min(12000,Math.floor(26000/Math.max(1,sources.length)));
  const context=JSON.stringify({page:scope?.pageLabel || scope?.label,text:scoutKnowledge.excerpt(scope?.text||'',task,5500),
    sources:sources.map(s=>({name:s.name,text:scoutKnowledge.excerpt(s.text||'',task,budget)})),memories:scoutRecall(request.project,task)});
  if(context.length>40000)throw Error('Choose fewer sources for this background task.');
  const agent=chatAgent(id);
  const assignment=agent?chatAgentPrompt(agent,chatSkills(id),task):task;
  if(assignment.length>12000)throw Error('Shorten this task or the agent’s instructions before running it in the background.');
  await scoutApprove(request,(team?'Run up to three specialists with read-only snapshot tools and a final review (up to seven model calls) using ':independentReview?'Run two independent analyses and a final review using a snapshot of ':'Draft and review this assignment using a snapshot of ')+(sources.map(s=>s.name).join(', ') || scope?.label || 'your request')+
    '? The result will return to this chat when Briq is open. No external actions will run.','Run in background',{allowAuto:true});
  if(request.scopeMode!==assistantReadingMode())throw Error('The reading scope changed. Retry the task.');
  if(scope?.readRoot){
    const root=assistantProject(scope.readRoot);
    const allowed=new Set(root?fileTree(root).filter(f=>!f.trash).map(f=>f.id):[]);
    if(!root || selected.some(s=>s.file && !attached.includes(s) && !allowed.has(s.file.id)))throw Error('The selected folder changed. Retry the task.');
  }
  const recent=request.thread.content.findLast(m=>m.role==='assistant');
  const resumeId=recent?.resumeJob;
  await scoutQueueJob(id,request,assignment,context,null,request.project,request.promptId,independentReview,team,resumeId);
  request.background=true;
  return 'Working in the background. Return to this chat for the reviewed draft or say “Cancel background task”.';
}
async function scoutPollWork(){
  if(scoutPolling)return;
  scoutPolling=true;
  try{
    for(const item of scoutPending()){
      const poll=async()=>{
        if(!scoutPending().some(row=>row.id===item.id))return;
        const thread=assistantConversation(item.thread);
        if(!thread){
          if(files.find(f=>f.id===item.thread)?.trash || Date.now()-item.at>7*86400000)scoutPendingChange(item.id);
          return;
        }
        if(item.live)return scoutPollMeeting(item);
        let result;
        try{result=await scoutJobCall('job',null,item.id);}
        catch(error){
          if(error.status!==404 && Date.now()-item.at<7*86400000)throw error;
          result={state:'failed',error:error.message};
        }
        if(result.state==='working'){
          if(result.phase && result.phase!==item.phase && scoutPending().some(row=>row.id===item.id))
            scoutPendingChange(item.id,{...item,phase:result.phase});
          return;
        }
        const latest=assistantConversation(item.thread);
        if(!latest)return;
        if(!latest.content.some(m=>m.scoutJob===item.id)){
          const {text,proposal}=result.state==='done'?scoutDeliverables(result.text,item):
            {text:(result.error || 'Cancelled the background task.')+(result.resumable?' Repeat the same background request with unchanged sources to resume verification.':'')};
          const links=[],edits=[];
          if(result.state==='done' && item.meeting && assistantActionsEnabled()){
            const existing=files.find(f=>f.scoutJob===item.id);
            const note=existing || {...create('Note',item.meeting.title+' · Scout summary',text),
              meetingId:item.meeting.id,scoutJob:item.id,note:{labels:['Meetings'],items:[]}};
            if(!existing && !save([...files,note]))throw Error('Could not save the summary.');
            links.push({id:note.id,name:note.name});
            if(!existing)edits.push({after:note});
          }
          if(!writeAssistantMessage(latest,'assistant',text,{links,edits,scoutJob:item.id,replyTo:item.promptId,finalAnswer:true,proposal,...(result.resumable?{resumeJob:item.id}:{}),
            ...(latest.agentRun && result.state!=='done'?{agentFailed:true}:{})}))throw Error('Could not deliver the task.');
          syncAssistantConversation();
          if(latest.agentRun==='scheduled')agentTools.delivered(latest.id,result.state==='done');
          else if(!scoutChatVisible(latest.id)||document.hidden){
            const receipt=assistantConversation(latest.id)?.content.find(m=>m.scoutJob===item.id);
            if(receipt)briqPreferences.notify('reminders',result.state==='done'?'Scout finished a background task.':'A Scout task needs attention.',undefined,
              ()=>window.showScoutReceipt?window.showScoutReceipt(latest.id,receipt.id):openScoutHome(latest.id));
          }
        }
        scoutPendingChange(item.id);
      };
      try{
        if(navigator.locks)await navigator.locks.request('briq-scout-'+item.id,{ifAvailable:true},lock=>lock && poll());
        else await poll();
      }catch(error){
        if(Date.now()-item.at>7*86400000)scoutPendingChange(item.id);
        else if(item.thread===assistantThreadId && !assistantRequests.has(item.thread))$('assistant-status').textContent=error.message;
      }
    }
  }finally{scoutPolling=false;scoutSchedulePoll();}
}
if(window===top){
  addEventListener('load',scoutSchedulePoll);
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden && scoutPending().length)void scoutPollWork();
  });
  addEventListener('storage',e=>{if(e.key===scoutPendingKey)scoutSchedulePoll();});
}

// The call server only includes captions explicitly shared with this Scout session.
async function scoutLiveMeeting(action,request){
  const record=request.events.get(action.id),room=meetingRoomId(record?.url);
  if(record?.type!=='meeting' || !room || !record.meetingArchiveAccess)throw Error('Select an organizer-owned Briq meeting from your calendar.');
  const start=action.operation==='start_live_notes';
  const {model,reasoningEffort}=request.model?request:assistantRoute('Summarize meeting notes');
  const summarize=start && model!=='local';
  await scoutApprove(request,(start?'Take notes from captions participants explicitly share with Scout in “':'Stop Scout notes for “')+
    record.title+'”?'+(summarize?' The connected model will summarize shared captions and suggest action items after the session.':''),
    start?'Start notes':'Stop notes');
  scoutCheckRequest(request);
  if(!workspaceRecords.some(item=>item.id===record.id && item.url===record.url && item.meetingArchiveAccess===record.meetingArchiveAccess))
    throw Error('That meeting changed. Find it again before updating notes.');
  request.committing=true;
  const response=await fetch('/api/meetings/'+room+'/archive/scout/'+(start?'start':'stop'),{method:'POST',
    headers:{'X-Meeting-Archive':record.meetingArchiveAccess,'Content-Type':'application/json'},body:'{}'});
  const status=await response.json();
  if(!response.ok)throw Error(status.error || 'Could not update live notes.');
  if(start){
    const id=status.session;
    if(!id || !status.run)throw Error('The meeting server did not confirm Scout notes.');
    if(scoutPending().some(item=>item.id===id))return 'Scout is already taking notes in this meeting.';
    request.background=true;
    scoutPendingChange(id,{id,thread:request.thread.id,promptId:request.promptId,live:true,room,run:status.run,event:record.id,
      at:Date.now(),model,reasoningEffort,summary:summarize,project:request.project});
  }else scoutHost().scoutSchedulePoll();
  return start?'Scout notes are on for “'+record.title+'”. Participants must opt in to sharing captions.':'Stopped Scout notes for “'+record.title+'”.';
}
async function scoutPollMeeting(job){
  const event=workspaceRecords.find(item=>item.id===job.event);
  if(!event?.meetingArchiveAccess || job.room!==meetingRoomId(event.url) || !assistantActionsEnabled()){
    scoutPendingChange(job.id);
    return;
  }
  const result=await fetch('/api/meetings/'+job.room+'/archive/scout/'+job.run,{
    headers:{'X-Meeting-Archive':event.meetingArchiveAccess},cache:'no-store',signal:AbortSignal.timeout(10000)});
  if(!result.ok)throw Error('Could not sync the meeting captions. Check your organizer access.');
  const {entries,active}=await result.json();
  const previous=files.find(f=>f.scoutSession===job.id);
  if(previous?.trash){scoutPendingChange(job.id);return;}
  const lines=entries.filter(row=>row.scoutSession===job.id && row.sequence>(previous?.scoutSequence || 0));
  const finished=active!==job.id;
  if(!lines.length && !finished)return;
  if(!assistantActionsEnabled() || !scoutPending().some(item=>item.id===job.id))return;
  let note=previous;
  if(lines.length){
    if(previous && (previous.sharedDocument || existingSharedId(previous)))
      throw Error('Keep the live note private to continue syncing.');
    const extra=lines.map(entry=>entry.name+': '+entry.text).join('\n');
    note={...(previous || create('Note',event.title+' · Live notes')),content:[previous?.content,extra].filter(Boolean).join('\n'),
      meetingId:event.id,scoutSession:job.id,scoutSequence:lines.at(-1).sequence,updated:Date.now(),
      note:previous?.note || {labels:['Meetings'],items:[]}};
    if(previous){
      // Use the same version and unsaved-edit checks as an explicit Scout edit.
      // If the note is busy, retry from its last saved sequence on the next poll.
      const owner=scoutOwner(previous.id);
      owner.scoutCommitContent(previous,note);
      if(owner!==window)scoutSyncFiles();
    }else if(!save([...files,note]))throw Error('Could not save the live notes.');
  }
  if(!finished)return;
  const thread=assistantConversation(job.thread);
  if(!thread)return;
  if(note && job.summary && !scoutPending().some(j=>j.meeting?.session===job.id)){
    const text=entries.filter(row=>row.scoutSession===job.id).map(row=>row.name+': '+row.text).join('\n');
    if(text)await scoutQueueJob(job.thread,job,'Summarize the shared meeting captions. Separate decisions, unanswered questions and proposed tasks. Include owners and dates only when stated.',
      JSON.stringify({captions:text.slice(-18000)}),{id:event.id,title:event.title,session:job.id},job.project,job.promptId);
  }
  const latest=assistantConversation(job.thread);
  if(!latest)return;
  if(!writeAssistantMessage(latest,'assistant',note?'Saved the shared captions from “'+event.title+'”.':'The meeting ended without any captions shared with Scout.',
    {replyTo:job.promptId,scoutJob:job.id,finalAnswer:true,links:note?[{id:note.id,name:note.name}]:[]}))throw Error('Could not save the meeting receipt.');
  scoutPendingChange(job.id);
  syncAssistantConversation();
}

// A background review returns data only. Reconstruct a narrow set of new-file and
// task actions locally. No provider-supplied action, recipient or file id is executed.
function scoutDeliverables(raw,item){
  let bundle;
  try{bundle=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{return {text:raw};}
  if(!bundle || typeof bundle.text!=='string' || !bundle.text.trim() ||
    !Array.isArray(bundle.files) || !Array.isArray(bundle.tasks))return {text:raw};
  const proposal={files:item.meeting?[]:bundle.files,tasks:bundle.tasks,drafts:item.meeting?[]:bundle.drafts??[],project:item.project || null};
  if(!Array.isArray(proposal.drafts))return {text:raw};
  const count=proposal.files.length+proposal.tasks.length+proposal.drafts.length;
  if(!count)return {text:bundle.text};
  try{
    scoutProposalPlan(proposal,item.id);
    return {text:bundle.text,proposal};
  }catch(error){
    return {incomplete:true,text:bundle.text+'\n\nCould not prepare these suggestions for approval. '+error.message+'\n'+
      JSON.stringify({files:proposal.files,tasks:proposal.tasks,drafts:proposal.drafts})};
  }
}
function scoutProposalPlan(proposal,id){
  const parent=proposal.project,folder=parent && scoutStoredFile(parent);
  if(parent && (folder?.type!=='Folder' || existingSharedId(folder) || folder.sharedDocument))
    throw Error('Select a private project first.');
  if(proposal.files.length+proposal.tasks.length+(proposal.drafts?.length||0)>10)throw Error('Request up to ten files, tasks and drafts at a time.');
  const actions=[],preview=['Save to '+(folder?.name || 'Home')+'?'];
  for(const {type,name,content} of proposal.files){
    if(!['Note','Doc','Snippet','Sheet','Slide','Chart','Form'].includes(type) ||
      (type==='Note' && (typeof content!=='string' || !content.trim())))throw Error('Unsupported draft format.');
    if(['Sheet','Chart'].includes(type) && content.flat().some(c=>typeof c==='string' && /^\s*=/.test(c)))
      throw Error('Use an interactive edit to insert formulas.');
    const text=type==='Note'?content:JSON.stringify(content);
    actions.push(type==='Note'?{action:'create_note',name,text}:{action:'write_file',fileType:type,name,text});
    preview.push(type+' “'+name+'”\n'+(typeof content==='string'?content:text));
  }
  for(const draft of proposal.drafts||[]){
    const {to,subject,body}=draft;
    if(![to,subject,body].every(v=>typeof v==='string')||!subject.trim()||!body.trim()||
      /[\r\n]/.test(to+subject)||Object.keys(draft).some(k=>!['to','subject','body'].includes(k)))
      throw Error('Invalid email draft. No mail was sent.');
    actions.push({action:'draft_email',to,subject,body});
    preview.push('Unsent local draft · '+(to||'No recipient')+'\n'+subject+'\n'+body);
  }
  if(proposal.tasks.length){
    const target=parent || 'Scout follow-up '+id.slice(0,8);
    if(!parent){
      actions.push({action:'create_folder',name:target});
      preview.push('New task board “'+target+'”');
    }
    for(const {title,assignee='',due=''} of proposal.tasks){
      actions.push({action:'add_task',folder:target,title,assignee,due});
      preview.push([title,assignee,due].filter(Boolean).join(' · '));
    }
  }
  return {preview:preview.join('\n\n'),plan:prepareAssistantActions(actions,{parent},[])};
}
function scoutProposalButton(entry,message){
  const threadId=assistantThreadId;
  const label=message.proposal.drafts?.length?'Review suggested work':'Review files and tasks';
  const review=button(label,async()=>{
    review.disabled=true;
    try{
      if(!assistantActionsEnabled())throw Error('Enable workspace actions to save these suggestions.');
      const {preview}=scoutProposalPlan(message.proposal,message.scoutJob);
      if(!await scoutReviewInChat(preview,'Save to workspace',label,{anchor:review}))return;
      scoutSyncFiles();
      const thread=assistantConversation(threadId),current=thread?.content.find(row=>row.id===message.id);
      if(!assistantActionsEnabled() || threadId!==assistantThreadId || !current?.proposal ||
        JSON.stringify(current.proposal)!==JSON.stringify(message.proposal))throw Error('The proposal changed. Reopen this chat.');
      const checked=scoutProposalPlan(current.proposal,current.scoutJob);
      if(checked.preview!==preview)throw Error('The destination changed. Review again.');
      const saved={...current,proposal:undefined,links:[...current.links,...checked.plan.links],
        text:current.text+'\n\n'+checked.plan.text};
      scoutAttachChanges(saved,scoutPlanEdits(checked.plan));
      const updated={...thread,updated:Date.now(),content:thread.content.map(row=>row.id===message.id?saved:row)};
      commitScoutRecords(checked.plan.files.map(f=>f.id===threadId?updated:f),
        [...workspaceRecords,...checked.plan.records],checked.plan.records.length);
      render();syncAssistantConversation();
      if(window.betaAccount)await betaFlush();
    }catch(error){await workspaceAlert(error.message);}
    finally{review.disabled=false;}
  },'assistant-file-link');
  review.dataset.scoutReview='';
  entry.append(review);
}

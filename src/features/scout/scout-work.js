// Queue receipts live with the account, so delivery also runs after a reload.
// Background work has read-only snapshot tools. Writes require local proposal review.
const scoutPendingKey='synchronous.scoutPending';
function scoutPending(){
  let items;
  try{items=JSON.parse(workspaceStorage.getItem(scoutPendingKey) || '[]');}catch{return [];}
  return Array.isArray(items)?items.filter(job=>job?.id && job.thread && Number.isFinite(job.at)):[];
}
let scoutPollTimer,scoutPolling;
function scoutPendingChange(id,entry){
  // Status refreshes must preserve submission order for “cancel my background task”.
  const jobs=scoutPending(),index=jobs.findIndex(job=>job.id===id);
  if(index>=0)jobs.splice(index,1,...(entry?[entry]:[]));
  else if(entry)jobs.push(entry);
  workspaceStorage.setItem(scoutPendingKey,JSON.stringify(jobs));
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
// Update just the visible text. Never rebuild a form or announce every
// elapsed second to a screen reader. Detached cards release their timer.
function scoutLiveClock(node,read){
  node.dataset.scoutClock='';
  node.textContent=read();
  function tick(){
    if(!node.isConnected)return;
    if(!document.hidden)node.textContent=read();
    setTimeout(tick,1000);
  }
  setTimeout(tick,1000);
}
function scoutBackgroundLabel(job){
  const elapsed=Date.now()-(job.observedStart || job.at);
  const stale=Date.now()-(job.checkedAt || job.at)>20000;
  return [stale?'Checking status…':job.phase || 'Queued',job.execution==='hosted'?'Cloud':job.execution==='local'?'Local server':'',
    !stale && scoutRuns.duration(Math.max(0,elapsed)),job.stepCount && job.stepCount+(job.stepCount===1?' step':' steps'),job.usage?.measured && job.usage.tokens+' reported tokens'].filter(Boolean).join(' · ');
}
function scoutJobMetrics(result){
  const {at,finishedAt,stepCount,usage,origin,execution,retries,elapsedMs,expiresAt}=result;
  return {agentStartedAt:at,agentFinishedAt:finishedAt,agentUsage:usage,agentOrigin:origin,agentExecution:execution,
    agentStepCount:stepCount,agentRetries:retries,agentElapsedMs:elapsedMs,agentExpired:!!expiresAt};
}
async function scoutStopJob(item){
  const receipt=await scoutJobCall('cancel-job',{id:item.id});
  const thread=assistantConversation(item.thread);
  if(thread && !thread.content.some(m=>m.scoutJob===item.id) && !writeAssistantMessage(thread,'assistant','Stopped by you.',
    {replyTo:item.promptId,agentStopped:true,scoutJob:item.id,finalAnswer:true,...scoutJobMetrics(receipt)}))
    throw Error('Stopped the worker. Could not save its receipt.');
  scoutPendingChange(item.id);
}
async function scoutQueueJob(thread,{model,reasoningEffort,submission},prompt,context,meeting,project,promptId,independentReview=false,team=false,resumeId,agent){
  if(model==='local' && (!localReasoningAvailable || context!=='' || agent || meeting))
    throw Error('Choose a connected model for this background assignment.');
  const {missed,...details}=agent || {};
  const origin=agent || meeting?'automation':submission?.voice?'voice':'text';
  const requestId=crypto.randomUUID();
  const pending={id:requestId,thread,meeting,project,promptId,at:Date.now(),origin,
    phase:'Checking submission…',submitting:true,...(missed?{missed}:{})};
  // Only the handle and routing metadata survive a lost acknowledgement.
  // Do not retain or replay the original prompt, files or credentials.
  scoutPendingChange(requestId,pending);
  let result;
  try{
    result=await scoutJobCall('jobs',{model,reasoningEffort,prompt,context,independentReview,team,resumeId,...details,origin,requestId});
  }catch(error){
    if(error.status>=400 && error.status<500 && ![408,409].includes(error.status)){
      scoutPendingChange(requestId);
      throw error;
    }
    // The server may have started work. Only poll, never resubmit.
    return requestId;
  }
  const {id,phase,execution}=result;
  if(!id || !scoutPending().some(item=>item.id===requestId))return requestId;
  // An older server may still generate its own id.
  if(id!==requestId)scoutPendingChange(requestId);
  scoutPendingChange(id,{...pending,id,submitting:false,phase,execution});
  return id;
}
function scoutBackgroundAssignment(prompt){
  const clean=prompt.trim().replace(/^(?:(?:can|could|would) you |please )+/i,'');
  const match=/^(?:background(?: task)?\s*[:–—-]\s*|(?:run|work|do|handle|take care of)(?: (?:this|that|the following))? (?:in (?:the )?)?background(?: task)?(?:\s*[:,–—-]\s*|\s+(?:and |to )?)|in the background[, ]+)(.+)$/is.exec(clean) ||
    /^(.+?)(?:,? (?:and )?(?:keep (?:going|working) |work |do (?:it|this) |run (?:it|this) )?in the background|,? and keep (?:working|going) (?:after|when) I hang up)[.!]*$/is.exec(clean);
  if(!match || /^(?:don['’]t|do not|never|cancel|stop|no)\b/i.test(clean))return;
  const task=match[1].trim();
  if(!task || /^(?:work|run|do|keep going|keep working|continue)(?: (?:this|it))?[.!]?$/i.test(task))return;
  return task;
}
async function scoutWorkCommand(prompt,request,scope,attached){
  const {model}=request;
  const id=request.thread.id;
  if(/^cancel (?:my )?background (?:task|job)[.!]?$/i.test(prompt)){
    const item=scoutPending().findLast(item=>item.thread===id && !item.live);
    if(!item)throw Error('No background assignment is pending in this chat.');
    await scoutStopJob(item);
    request.outcome='stopped';
    return 'Cancelled the background assignment. No result will be delivered.';
  }
  if(/^(?:what(?:’s|'s| is) (?:the )?(?:status of )?my background (?:task|job)|(?:check|show) (?:my |the )?background (?:task|job)s?(?: status)?)[.!?]*$/i.test(prompt)){
    const jobs=scoutPending().filter(job=>job.thread===id && !job.live);
    return jobs.length?jobs.map(job=>scoutBackgroundLabel(job)+' · '+(request.thread.content.find(m=>m.id===job.promptId)?.text?.slice(0,120) || 'Background task')).join('\n'):'No background tasks are pending in this chat.';
  }
  const assignmentText=scoutBackgroundAssignment(prompt);
  if(!assignmentText)return;
  if(scope?.mode==='selection' || attached.some(a=>a.image || a.plugin))
    throw Error('Use saved text or file sources for background work.');
  if(model==='local'){
    if(!localReasoningAvailable)throw Error('Connect a model or start the local reasoning service to run background tasks.');
    if(attached.length || chatAgent(id) || chatSkills(id).length || !scoutStandaloneQuestion(assignmentText) ||
        /^(?:team|independent review)\s*:/i.test(assignmentText))
      throw Error('Use a standalone question of up to 4,000 characters or choose a connected model for this task.');
    await scoutApprove(request,'Answer just this question on the local server, without files, tools or account access? Keep the server and model running.\n\n'+assignmentText,'Run in background');
    scoutCheckRequest(request);
    request.backgroundId=await scoutQueueJob(id,request,assignmentText,'',null,request.project,request.promptId);
    request.background=true;
    return scoutPending().some(row=>row.id===request.backgroundId && row.submitting)
      ? 'I’ll check whether the local task started. I won’t submit it again.'
      : 'Working on the local server. Return to this chat for the answer or say “Cancel background task”.';
  }
  const team=/^team\s*:\s*\S/i.test(assignmentText);
  const independentReview=/^independent review\s*:\s*\S/i.test(assignmentText);
  const task=assignmentText.replace(/^(?:independent review|team)\s*:\s*(?=\S)/i,'');
  const selected=attached.slice();
  if(!selected.length && ['folder','workspace'].includes(scope?.mode)){
    const matches=scoutKnowledge.rank(scope.items.filter(f=>!isContainer(f)),task).filter(r=>r.score>0);
    for(const {file} of matches.slice(0,5))selected.push({name:file.name,file});
  }
  const sources=await assistantSources(task,scope,selected,request);
  const budget=Math.min(12000,Math.floor(26000/Math.max(1,sources.length)));
  const context=JSON.stringify({page:scope?.pageLabel || scope?.label,text:scoutKnowledge.excerpt(scope?.text||'',task,5500),
    sources:sources.map(s=>({name:s.name,text:scoutKnowledge.excerpt(s.text||'',task,budget)})),memories:scoutRecall(request.project,task,chatAgent(request.thread.id)?.id)});
  if(context.length>40000)throw Error('Choose fewer sources for this background task.');
  const agent=chatAgent(id),skills=chatSkills(id);
  const assignment=agent?chatAgentPrompt(agent,skills,task):skills.length?skillChatPrompt(skills,task):task;
  if(assignment.length>12000)throw Error('Shorten this task or the attached skill instructions before running it in the background.');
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
  request.backgroundId=await scoutQueueJob(id,request,assignment,context,null,request.project,request.promptId,independentReview,team,resumeId);
  request.background=true;
  if(scoutPending().some(row=>row.id===request.backgroundId && row.submitting))
    return 'I lost the submission response. I’ll check the task status here without starting it again.';
  return 'Working in the background. Return to this chat for the reviewed draft or say “Cancel background task”.';
}
function scoutPollWork(){
  // A restored tab and an explicit refresh must both wait for pending notes.
  if(scoutPolling)return scoutPolling;
  scoutPolling=Promise.resolve().then(async()=>{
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
          const age=Date.now()-item.at;
          if(item.submitting && error.status===404 && age<30000)return;
          if(error.status!==404 && age<7*86400000)throw error;
          result={state:'failed',error:item.submitting?'I couldn’t verify that this task started. No duplicate was submitted.':error.message};
        }
        if(result.state==='working'){
          const {phase,usage,stepCount,updatedAt,retries}=result;
          const changed=phase!==item.phase || updatedAt!==item.updatedAt;
          if((changed || !item.checkedAt || Date.now()-item.checkedAt>=10000) && scoutPending().some(row=>row.id===item.id)){
            const checkedAt=Date.now();
            scoutPendingChange(item.id,{...item,submitting:false,execution:result.execution || item.execution,
              phase,usage,stepCount,updatedAt,retries,checkedAt,
              observedStart:Number.isFinite(result.elapsedMs)?checkedAt-result.elapsedMs:item.at});
          }
          return;
        }
        const latest=assistantConversation(item.thread);
        if(!latest)return;
        if(result.state==='quiet' && (latest.agentRun==='scheduled' || latest.agentRun==='event')){
          agentTools.quietRun(latest);
          scoutPendingChange(item.id);
          return;
        }
        if(!latest.content.some(m=>m.scoutJob===item.id)){
          const {text,proposal}=result.state==='done'?(latest.agentRun?await scoutAgentOutcome(result,item):scoutDeliverables(result.text,item)):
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
            ...scoutJobMetrics(result),...(result.steps?.length?{agentSteps:result.steps}:{}),
            ...(result.state==='cancelled'?{agentStopped:true}:result.state!=='done'?{agentFailed:true}:{})}))throw Error('Could not deliver the task.');
          if(result.state==='done' && item.origin==='text')scoutChatStatus.delivered(latest.id);
          syncAssistantConversation();
          if(latest.agentRun==='scheduled' || latest.agentRun==='event')agentTools.delivered(latest.id,result.state==='done');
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
  }).finally(()=>{scoutPolling=null;scoutSchedulePoll();});
  return scoutPolling;
}
if(window===top){
  addEventListener('load',()=>{if(scoutPending().length)void scoutPollWork();});
  addEventListener('online',()=>{if(scoutPending().length)void scoutPollWork();});
  addEventListener('pageshow',event=>{if(event.persisted && scoutPending().length)void scoutPollWork();});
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

const scoutPlural=(n,word)=>n+' '+word+(n===1?'':'s');
// Adds the server's delivery and archive results to an agent outcome.
async function scoutAgentOutcome(result,item){
  let {text,proposal}=scoutDeliverables(result.text,item);
  const original=text,sent=result.delivery,notes=item.missed?[item.missed]:[];
  // Show the drafts in the chat so they can be read before review and remembered by later runs.
  const drafts=scoutSendPlan(proposal?.send || []).filter(draft=>!text.includes(draft.body.trim().slice(0,200)));
  if(drafts.length)text+='\n\n'+(drafts.length===1?'Draft for review:':'Drafts for review:')+'\n\n'+drafts.map(draft=>
    (draft.kind==='email'?'To '+draft.to+' · '+draft.subject:'To '+draft.room)+'\n'+draft.body).join('\n\n');
  const add=extra=>{proposal={files:[],tasks:[],send:[],project:item.project || null,...proposal,...extra};};
  let owner;
  try{owner=agentTools.find(item.agent || workspaceStorage.getItem(scoutAgentRefKey(item.thread)));}catch{}
  if(proposal?.crm?.length && owner?.autoCrm && assistantActionsEnabled()){
    try{
      const plan=scoutCrmPlan(proposal.crm,item.id);
      if(plan.changes){
        await crmCommit(plan.before,plan.next);
        window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:crmStorageKey()}));
        notes.push('Saved '+scoutPlural(plan.changes,'change')+' to CRM automatically:\n'+plan.preview);
      }
      delete proposal.crm;
      if(![proposal.files,proposal.tasks,proposal.drafts,proposal.send].some(list=>list?.length))proposal=undefined;
    }catch{/* Leave the changes for review. */}
  }
  if(result.archived?.length)notes.push('Archived '+scoutPlural(result.archived.length,'email')+':\n'+result.archived.map(row=>'• '+row.from+' · '+row.subject).join('\n'));
  const archive=(Array.isArray(result.archive)?result.archive:[]).filter(row=>/^(gmail|outlook):./.test(row?.id || '')).slice(0,30);
  if(archive.length){
    add({archive});
    if(result.held)notes.push('Didn’t archive email automatically. '+result.held);
  }
  let delivery,agentMemory;
  if(sent){
    delivery={state:sent.state,label:sent.label};
    if(sent.state==='sent' && sent.destination)delivery.preview=scoutActivity.automated(sent);
    if(!delivery.preview && sent.body && !text.includes(sent.body.trim().slice(0,200)))text+='\n\nMessage for '+sent.label+':\n'+(sent.kind==='email' && sent.subject?sent.subject+'\n\n':'')+sent.body;
    if(sent.body)agentMemory=(original===sent.body?original:original+'\n\n'+sent.body).slice(0,2500);
    if(sent.state==='sent')notes.push('Sent to '+sent.label+'.');
    if(sent.state==='review' && sent.note)notes.push('Held for your review. '+sent.note);
    if(sent.state==='failed')notes.push('Couldn’t send to '+sent.label+'. '+sent.note);
    if(sent.state==='unknown')notes.push(sent.note);
    if(['review','failed'].includes(sent.state) && sent.id)
      add({delivery:{id:sent.id,kind:sent.kind,label:sent.label,limit:sent.limit,subject:sent.subject,body:sent.body,from:sent.from || ''}});
  }
  return {text:[text,...notes].join('\n\n'),proposal,delivery,agentMemory};
}
function scoutDeliveryDraft(item){
  const email=item.kind==='email';
  const from=item.from || (email?'':scoutMessageSender());
  return {
    title:email?'Email draft':'Message draft',values:{to:item.label,from,subject:item.subject,body:item.body},
    fields:[{key:'to',label:'To',kind:email?undefined:'person',readOnly:true},
      ...(from?[{key:'from',label:'From',kind:email?undefined:'person',readOnly:true}]:[]),
      ...(email?[{key:'subject',label:'Subject',limit:200}]:[]),{key:'body',label:'Message',kind:'body',limit:item.limit}],
    summary:()=>'Send to '+item.label,
    validate:values=>{
      const body=values.body.trim(),subject=values.subject.trim();
      if(!body || body.length>item.limit)throw Error('Enter a message of up to '+item.limit.toLocaleString()+' characters.');
      if(/[\r\n]/.test(subject))throw Error('Keep the subject on one line.');
      return {subject,body};
    }
  };
}
async function scoutArchiveMail(rows){
  const accounts=(await getMailAccounts()).filter(account=>account.connected);
  if(!accounts.length)throw Error('Connect your mailbox in Mail to archive these emails.');
  let done=0,last='';
  for(const row of rows){
    const at=row.id.indexOf(':'),provider=row.id.slice(0,at),id=row.id.slice(at+1);
    const account=accounts.find(box=>box.provider===provider && (!row.box || box.connectionId===row.box));
    if(!account){last='The mailbox is no longer connected.';continue;}
    try{await accountRequest(provider,'archive',{id,undo:false,connectionId:account.connectionId});done++;}
    catch(error){last=error.message;}
  }
  if(!done)throw Error('No email was archived. '+last);
  return 'Archived '+scoutPlural(done,'email')+'.'+(done<rows.length?' '+(rows.length-done)+' couldn’t be archived. '+last:'');
}
// A background review returns data only. Reconstruct a narrow set of new-file and
// task actions locally. No provider-supplied action, recipient or file id is executed.
function scoutDeliverables(raw,item){
  let bundle;
  try{bundle=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{return {text:raw};}
  const send=Array.isArray(bundle?.send)?bundle.send:[];
  if(Array.isArray(bundle?.crm) && bundle.crm.length && typeof bundle.text==='string' && bundle.text.trim() && !item.meeting){
    let crmAllowed=false;
    try{crmAllowed=Boolean(agentTools.find(item.agent || workspaceStorage.getItem(scoutAgentRefKey(item.thread)))?.access?.includes('crm'));}catch{}
    if(crmAllowed){
      const proposal={files:Array.isArray(bundle.files)?bundle.files:[],tasks:Array.isArray(bundle.tasks)?bundle.tasks:[],send,crm:bundle.crm,project:item.project || null};
      try{
        if(proposal.files.length || proposal.tasks.length || proposal.drafts?.length)scoutProposalPlan(proposal,item.id);
        scoutSendPlan(send);
        if(!scoutCrmPlan(proposal.crm,item.id).changes){
          delete proposal.crm;
          return proposal.files.length || proposal.tasks.length || send.length?{text:bundle.text,proposal}:{text:bundle.text};
        }
        return {text:bundle.text,proposal};
      }catch(error){return {incomplete:true,text:bundle.text+'\n\nCould not prepare these suggestions for approval. '+error.message};}
    }
  }
  if(!bundle || typeof bundle.text!=='string' || !bundle.text.trim() ||
    !Array.isArray(bundle.files) || !Array.isArray(bundle.tasks)){
    if(send.length && typeof bundle?.text==='string' && bundle.text.trim()){
      try{scoutSendPlan(send);return {text:bundle.text,proposal:{files:[],tasks:[],send,project:item.project || null}};}
      catch{return {text:bundle.text};}
    }
    return {text:raw};
  }
  const proposal={files:item.meeting?[]:bundle.files,tasks:bundle.tasks,send,drafts:item.meeting?[]:bundle.drafts??[],project:item.project || null};
  if(!Array.isArray(proposal.drafts))return {text:raw};
  const count=proposal.files.length+proposal.tasks.length+proposal.drafts.length+proposal.send.length;
  if(!count)return {text:bundle.text};
  try{
    if(proposal.files.length || proposal.tasks.length || proposal.drafts?.length)scoutProposalPlan(proposal,item.id);
    scoutSendPlan(proposal.send);
    return {text:bundle.text,proposal};
  }catch(error){
    return {incomplete:true,text:bundle.text+'\n\nCould not prepare these suggestions for approval. '+error.message+'\n'+
      JSON.stringify({files:proposal.files,tasks:proposal.tasks,drafts:proposal.drafts,...(proposal.send.length?{send:proposal.send}:{})})};
  }
}
function scoutSendPlan(send){
  if(!Array.isArray(send) || send.length>3)throw Error('Prepare up to three messages at a time.');
  return send.map(item=>{
    if(!item || typeof item.body!=='string' || !item.body.trim())throw Error('Each message needs a body.');
    if(item.kind==='email'){
      if(typeof item.to!=='string' || typeof item.subject!=='string')throw Error('Each email needs recipients and a subject.');
      const link=item.thread;
      return {kind:'email',to:item.to.slice(0,300),subject:item.subject.slice(0,300),body:item.body.slice(0,12000),
        ...(typeof link?.id==='string' && /^(gmail|outlook):./.test(link.id) && typeof link.to==='string'?{thread:{id:link.id,box:String(link.box || ''),to:link.to.toLowerCase()}}:{})};
    }
    if(item.kind==='message'){
      if(typeof item.room!=='string' || !item.room.trim())throw Error('Each group update needs a conversation name.');
      return {kind:'message',room:item.room.trim().slice(0,120),body:item.body.slice(0,4000)};
    }
    throw Error('Messages can be email or a Briq conversation.');
  });
}
async function scoutReviewSend(send,anchor,sentSoFar,receipts={}){
  const notes=[];
  try{await scoutReviewEach(send,anchor,notes,receipts);}
  catch(error){if(notes.length)await sentSoFar?.(notes);throw notes.length?Error(error.message.replace(' No message was sent.','')+' '+notes.join(' ')):error;}
  return notes;
}
async function scoutReviewEach(send,anchor,notes,receipts){
  for(const item of scoutSendPlan(send)){
    if(item.kind==='email'){
      const senders=(await getMailAccounts()).filter(account=>account.connected);
      if(!senders.length)throw Error('Connect a Gmail or Outlook account in Mail to send this email.');
      const labels=senders.map(account=>account.email || cloudApps[account.provider]);
      const senderOptions=senders.length>1?senders.map((account,index)=>({
        value:String(index),label:account.email?account.email+' · '+cloudApps[account.provider]:labels[index]
      })):null;
      const cut=item.thread?item.thread.id.indexOf(':'):-1;
      const home=item.thread?senders.findIndex(box=>box.provider===item.thread.id.slice(0,cut) && (!item.thread.box || box.connectionId===item.thread.box)):-1;
      const preview=scoutEmailDraft({to:item.to,subject:item.subject,body:item.body,sender:senderOptions?(home<0?'':String(home)):labels[0],senderOptions,send:true,connected:true});
      const approved=await scoutReviewInChat(preview.summary(preview.values),'Send email','Review email',{anchor,draft:preview});
      if(!approved)throw Error('Cancelled. No message was sent.');
      const final=approved===true?preview.validate(preview.values):approved;
      const {provider,connectionId}=senders[senderOptions?Number(final.sender):0];
      const message={connectionId,to:final.recipients,subject:final.subject,body:final.body,html:false,returnMessageId:true};
      const reply=home>=0 && senders[home].provider===provider && senders[home].connectionId===connectionId && final.recipients.some(to=>to.toLowerCase()===item.thread.to);
      let draft;
      // Keep the reply in its thread. If the original email is gone, send it on its own.
      if(reply)try{draft=await accountRequest(provider,'draft',{...message,replyTo:item.thread.id.slice(cut+1)});}catch(error){if(![400,404,410].includes(error.status))throw error;}
      draft ||= await accountRequest(provider,'draft',message);
      if(!draft.id)throw Error('The mailbox did not confirm saving the draft.');
      const receipt=await scoutSendDraft(provider,connectionId,draft);
      scoutActivity.record(receipts,{type:'Email',provider,connectionId,folder:'sent',messageId:receipt.messageId},final,labels[senderOptions?Number(final.sender):0]);
      notes.push('Sent “'+final.subject+'”.');
    }else{
      if(!workspaceStaticPreview && !workspaceHasServer)throw Error('Messages is unavailable in this workspace.');
      const {rooms}=await collabRequest('inbox',{},undefined,AbortSignal.timeout(10000));
      const matches=rooms.filter(room=>room.kind!=='board' && (room.name || 'Conversation')===item.room);
      if(matches.length!==1)throw Error(matches.length?'More than one conversation is named “'+item.room+'”.':'No conversation named “'+item.room+'” is available.');
      const roomMap=new Map(matches.map(room=>[room.id,room]));
      const preview=scoutMessageDraft(matches[0].id,item.body,roomMap);
      const approved=await scoutReviewInChat(preview.summary(preview.values),'Send message','Review message',{anchor,draft:preview});
      if(!approved)throw Error('Cancelled. No message was sent.');
      const final=approved===true?preview.validate(preview.values):approved;
      const id=crypto.randomUUID(),workspace=currentMessagesWorkspace();
      const receipt=await collabRequest('send',{room:final.roomId,workspace},{id,message:final.body,replyTo:null});
      if(receipt?.ok!==true || (receipt.id && receipt.id!==id && !String(receipt.id).endsWith('-'+id)))
        throw Error('Messages did not confirm this send. Check the conversation before retrying.');
      scoutActivity.record(receipts,{type:'Messages',roomId:final.roomId,workspace,messageId:receipt.id || id},final,preview.values.from,matches[0].name);
      notes.push('Sent the message to “'+matches[0].name+'”.');
    }
  }
}
// Adds CRM records, or appends notes and moves deal stages on matching ones. Nothing is removed.
function scoutCrmPlan(rows,id){
  if(!Array.isArray(rows) || rows.length>10)throw Error('Suggest up to ten CRM changes at a time.');
  const clean=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
  const same=(a,b)=>Boolean(a && b) && a.toLowerCase()===b.toLowerCase();
  const order={company:0,person:1,deal:2};
  const wanted=rows.map((row,index)=>{
    const kind=row?.kind,name=clean(row?.name,200);
    if(!Object.hasOwn(order,kind) || !name)throw Error('Each CRM change needs a name and must be a person, company, or deal.');
    const email=clean(row.email,200),stage=crmStages.find(value=>same(value,clean(row.stage,20))) || '';
    return {id:id+'-crm-'+index,kind,name,email:/^[^\s<>@,;]+@[^\s<>@,;]+\.[^\s<>@,;]+$/.test(email)?email:'',
      domain:clean(row.domain,200),company:clean(row.company,200),stage,notes:clean(row.notes,1500)};
  }).sort((a,b)=>order[a.kind]-order[b.kind]);
  const before=crmRead(),next=before.slice(),preview=[];
  for(const row of wanted){
    const label=crmKinds[row.kind].label.toLowerCase();
    const pool=next.filter(record=>record.kind===row.kind);
    const found=(row.kind==='person' && pool.find(record=>same(record.email,row.email))) ||
      (row.kind==='company' && pool.find(record=>same(record.domain,row.domain))) ||
      pool.find(record=>same(record.name,row.name) && !(row.kind==='person' && record.email && row.email)) ||
      next.find(record=>record.id===row.id);
    const company=row.kind!=='company' && next.find(record=>record.kind==='company' && same(record.name,row.company));
    if(found){
      const record={...found},edits=[];
      if(row.notes && !(record.notes || '').includes(row.notes)){
        record.notes=[record.notes,row.notes].filter(Boolean).join('\n\n').slice(0,32000);edits.push('Add note: '+row.notes);
      }
      if(row.kind==='deal' && row.stage && row.stage!==record.stage){edits.push('Move from '+record.stage+' to '+row.stage);record.stage=row.stage;}
      if(row.kind==='person' && row.email && !record.email){record.email=row.email;edits.push('Add email: '+row.email);}
      if(row.kind==='company' && row.domain && !record.domain){record.domain=row.domain;edits.push('Add domain: '+row.domain);}
      if(company && !record.companyId){record.companyId=company.id;edits.push('Link to '+company.name);}
      if(!edits.length)continue;
      next[next.indexOf(found)]=record;
      preview.push(['Update '+label+' “'+found.name+'”',...edits].join('\n'));
      continue;
    }
    const record={id:row.id,kind:row.kind,name:row.name,notes:row.notes};
    if(row.kind==='person' && row.email)record.email=row.email;
    if(row.kind==='company' && row.domain)record.domain=row.domain;
    if(company)record.companyId=company.id;
    if(row.kind==='deal')Object.assign(record,{stage:row.stage || crmStages[0],currency:'USD'});
    next.push(record);
    preview.push(['New '+label+' “'+row.name+'”',[record.email,record.domain,company && company.name,record.stage].filter(Boolean).join(' · '),row.notes].filter(Boolean).join('\n'));
  }
  return {before,next,changes:preview.length,preview:preview.join('\n\n')};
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
// Background proposals anchor their approval to a saved result. Keep the
// existing live controls when a new turn rebuilds that result in the chat.
const scoutOpenProposals=new Map();
function scoutProposalButton(entry,message){
  const threadId=assistantThreadId;
  const open=scoutOpenProposals.get(message.id);
  if(open?.threadId===threadId && open.proposal===JSON.stringify(message.proposal)){
    const card=open.review.nextElementSibling;
    entry.append(open.review);
    if(card?.matches('.scout-review'))entry.append(card);
    return;
  }
  const send=message.proposal.send || [];
  const workspace=Boolean(message.proposal.files?.length || message.proposal.tasks?.length || message.proposal.drafts?.length);
  const saveLabel=message.proposal.drafts?.length?'Review suggested work':'Review files and tasks';
  const crm=message.proposal.crm || [],archive=message.proposal.archive || [],delivery=message.proposal.delivery;
  const kinds=[send,crm,archive,delivery?[delivery]:[],workspace?['files']:[]].filter(list=>list.length).length;
  const label=kinds>1?'Review results':send.length || delivery?(message.agentDelivery?.state==='failed'?'Review and retry':'Review and send'):
    crm.length?'Review CRM changes':archive.length?'Review emails to archive':saveLabel;
  // Record finished external steps so a later cancellation cannot repeat them.
  const receipts={deliveries:[...(message.deliveries || [])]};
  const progress=(change,notes,delivered)=>{
    const thread=assistantConversation(threadId),current=thread?.content.find(row=>row.id===message.id);
    if(!current?.proposal)return;
    const rest={...change(current.proposal)};
    const left=[rest.files,rest.tasks,rest.drafts,rest.send,rest.crm,rest.archive].some(list=>list?.length) || rest.delivery;
    const saved={...current,...receipts,proposal:left?rest:undefined,...(delivered?{agentDelivery:delivered}:{}),text:current.text+'\n\n'+notes.join('\n')};
    if(save(files.map(file=>file.id===threadId?{...thread,content:thread.content.map(row=>row.id===message.id?saved:row)}:file))){render();syncAssistantConversation();}
  };
  const review=button(label,async()=>{
    review.disabled=true;
    scoutOpenProposals.set(message.id,{threadId,review,proposal:JSON.stringify(message.proposal)});
    try{
      if(!assistantActionsEnabled())throw Error(label===saveLabel?'Enable workspace actions to save these suggestions.':'Enable workspace actions to save or send these suggestions.');
      const notes=[];
      let links=[],plan,crmChanges;
      if(workspace){
        const {preview}=scoutProposalPlan(message.proposal,message.scoutJob);
        if(!await scoutReviewInChat(preview,'Save to workspace',saveLabel,{anchor:review}))return;
        scoutSyncFiles();
        const thread=assistantConversation(threadId),current=thread?.content.find(row=>row.id===message.id);
        if(!assistantActionsEnabled() || threadId!==assistantThreadId || !current?.proposal ||
          JSON.stringify(current.proposal)!==JSON.stringify(message.proposal))throw Error('The proposal changed. Reopen this chat.');
        const checked=scoutProposalPlan(current.proposal,current.scoutJob);
        if(checked.preview!==preview)throw Error('The destination changed. Review again.');
        plan=checked.plan;
        links=plan.links;
        notes.push(plan.text);
      }
      if(crm.length){
        crmChanges=scoutCrmPlan(crm,message.scoutJob);
        if(crmChanges.changes){
          if(!await scoutReviewInChat('Save '+(crmChanges.changes===1?'this change':crmChanges.changes+' changes')+' to your CRM?\n\n'+crmChanges.preview,'Save to CRM','Review CRM changes',{anchor:review}))return;
          const current=assistantConversation(threadId)?.content.find(row=>row.id===message.id);
          if(!assistantActionsEnabled() || threadId!==assistantThreadId || !current?.proposal ||
            JSON.stringify(current.proposal)!==JSON.stringify(message.proposal))throw Error('The proposal changed. Reopen this chat.');
          const checked=scoutCrmPlan(crm,message.scoutJob);
          if(checked.preview!==crmChanges.preview)throw Error('The CRM changed. Review again.');
          crmChanges=checked;
        }else notes.push('The CRM is already up to date.');
      }
      let approvedDelivery,delivered;
      const done=[];
      const remember=()=>{if(done.length)progress(rest=>({...rest,archive:[],delivery:undefined,send:(rest.send || []).slice(done.length-(archive.length?1:0)-(delivered?1:0))}),done,delivered);};
      if(archive.length && !await scoutReviewInChat('Archive '+(archive.length===1?'this email':archive.length+' emails')+'? You can find them later in Archives.\n\n'+
          archive.map(row=>row.from+' · '+row.subject+(row.reason?'\n'+row.reason:'')).join('\n\n'),'Archive','Review emails to archive',{anchor:review}))return;
      if(delivery){
        const draft=scoutDeliveryDraft(delivery);
        approvedDelivery=await scoutReviewInChat(draft.summary(),delivery.kind==='email'?'Send email':'Send message','Review message',{anchor:review,draft});
        if(!approvedDelivery)return;
        if(approvedDelivery===true)approvedDelivery=draft.validate(draft.values);
      }
      if(archive.length){
        if(!assistantActionsEnabled())throw Error('Enable workspace actions to archive these emails.');
        done.push(await scoutArchiveMail(archive));
      }
      if(delivery){
        try{
          if(!assistantActionsEnabled())throw Error('Enable workspace actions to send this message.');
          const outcome=await agentAutomation.request('send',{id:delivery.id,...approvedDelivery});
          done.push('Sent to '+outcome.label+'.');
          delivered={state:'sent',label:outcome.label};
          if(outcome.destination)delivered.preview=scoutActivity.automated({...outcome,from:delivery.from});
        }catch(error){
          if(error.status===404 || error.status===409){done.push(error.message);delivered={state:'unknown',label:delivery.label};remember();}
          else if(done.length)progress(rest=>({...rest,archive:[]}),done);
          throw error;
        }
      }
      if(send.length){
        try{done.push(...await scoutReviewSend(send,review,sent=>{done.push(...sent);},receipts));}
        catch(error){remember();throw error;}
      }
      notes.push(...done);
      const thread=assistantConversation(threadId),current=thread?.content.find(row=>row.id===message.id);
      if(!current?.proposal || JSON.stringify(current.proposal)!==JSON.stringify(message.proposal))throw Error('The proposal changed. Reopen this chat.');
      const saved={...current,...receipts,proposal:undefined,links:[...current.links,...links],...(delivered?{agentDelivery:delivered}:{}),
        text:current.text+'\n\n'+notes.filter(Boolean).join('\n')};
      if(plan)scoutAttachChanges(saved,scoutPlanEdits(plan));
      if(crmChanges?.changes){
        await crmCommit(crmChanges.before,crmChanges.next);
        window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:crmStorageKey()}));
        saved.text=current.text+'\n\n'+[...notes,'Saved '+crmChanges.changes+(crmChanges.changes===1?' change':' changes')+' to CRM.'].filter(Boolean).join('\n');
      }
      const updated={...thread,updated:Date.now(),content:thread.content.map(row=>row.id===message.id?saved:row)};
      const next=(plan?.files || files).map(file=>file.id===threadId?updated:file);
      if(plan)commitScoutRecords(next,[...workspaceRecords,...plan.records],plan.records.length);
      else if(!save(next))return;
      render();syncAssistantConversation();
      if(window.betaAccount)await betaFlush();
    }catch(error){await workspaceAlert(error.message);}
    finally{
      if(scoutOpenProposals.get(message.id)?.review===review)scoutOpenProposals.delete(message.id);
      review.disabled=false;
    }
  },'assistant-file-link');
  review.dataset.scoutReview='';
  entry.append(review);
}

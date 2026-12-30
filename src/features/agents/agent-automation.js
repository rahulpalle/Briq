// Builds the workspace copy an unattended agent reads and keeps server-run agents in sync.
const agentAutomation=(()=>{
  const stateKey='synchronous.agentAutomation.v1';
  const triggers={
    webhook:'When a workspace webhook arrives',calendar_added:'When a calendar event is added',calendar_soon:'30 minutes before an event',crm_changed:'When a CRM record is added or changes stage',form_response:'When a form receives a response',
    meeting_ended:'When a meeting ends',task_overdue:'When a task becomes overdue',task_added:'When a task is added',
    task_done:'When a task is completed',file_created:'When a file is created',file_changed:'When a file changes',
    mail_received:'When new email arrives',message_received:'When a new message arrives'
  };
  const access={mail:'Recent email',calendar:'Google or Outlook calendar',messages:'Briq messages',crm:'CRM records'};
  const zone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const textCache=new Map(),sourceCache=new Map();
  function readState(){
    try{const value=JSON.parse(workspaceStorage.getItem(stateKey) || '{}');return value && typeof value==='object'?value:{};}catch{return {};}
  }
  function updateState(id,change){
    const state=readState();
    if(change===null)delete state[id];else state[id]={...state[id],...change};
    workspaceStorage.setItem(stateKey,JSON.stringify(state));
  }
  async function fileText(file){
    const cached=textCache.get(file.id);
    if(cached?.updated===file.updated)return cached.text;
    let text='';
    try{[{text}]=await assistantSources('',null,[{name:file.name,file}],new AbortController());}catch{}
    text=String(text || '').slice(0,8000);
    textCache.set(file.id,{updated:file.updated,text});
    return text;
  }
  async function cachedSource(name,load){
    const cached=sourceCache.get(name);
    if(cached && Date.now()-cached.at<300000)return cached.value;
    let value=[];
    try{value=await load();}catch{value=cached?.value || [];}
    sourceCache.set(name,{at:Date.now(),value});
    return value;
  }
  const mailAddress=value=>/[^\s<>,"]+@[^\s<>,"]+/.exec(String(value || ''))?.[0] || '';
  async function readMailboxes(folder,pages){
    const accounts=(await getMailAccounts()).filter(account=>account.connected).slice(0,3);
    const lists=await Promise.allSettled(accounts.map(async account=>{
      const rows=[];
      let cursor='';
      for(let page=0;page<pages;page++){
        const params=new URLSearchParams({folder,q:''});
        if(cursor)params.set('cursor',cursor);
        if(account.connectionId)params.set('connection',account.connectionId);
        let result;
        try{result=await accountRequest(account.provider,'list?'+params,undefined,AbortSignal.timeout(10000));}
        catch(error){if(page)break;throw error;}
        for(const item of result.items || [])rows.push({id:account.provider+':'+item.id,box:account.connectionId || '',from:item.fromName || item.from || '',
          address:mailAddress(item.from),...(folder==='sent'?{to:String(item.to || '')}:{}),thread:String(item.threadId || ''),
          subject:item.subject || '',date:item.date || '',at:Date.parse(item.date) || 0,unread:item.unread===true,starred:item.starred===true,
          body:String(item.preview || (item.body?plainMail(item):'')).slice(0,400)});
        if(!result.next || result.next===cursor)break;
        cursor=result.next;
      }
      return rows;
    }));
    if(lists.length && lists.every(list=>list.status==='rejected'))throw lists[0].reason;
    return lists.flatMap(list=>list.value || []).sort((a,b)=>b.at-a.at).slice(0,40);
  }
  const mailSource=()=>cachedSource('mail',()=>readMailboxes('inbox',2));
  const sentSource=()=>cachedSource('sent',()=>readMailboxes('sent',1));
  const calendarSource=()=>cachedSource('calendar',async()=>{
    const states=await getCalendarAccounts();
    const query=new URLSearchParams({start:new Date(Date.now()-2*86400000).toISOString(),end:new Date(Date.now()+14*86400000).toISOString()});
    const out=[];
    for(const [provider,name] of [['google','Google Calendar'],['microsoft','Outlook Calendar']]){
      if(!states[provider]?.connected)continue;
      const {events}=await cloudCalendarRequest(provider+'/events?'+query);
      for(const event of events || []){
        const startAt=new Date(event.allDay?event.start+'T00:00':event.start).getTime(),endAt=new Date(event.allDay?event.end+'T00:00':event.end).getTime();
        if(!Number.isFinite(startAt))continue;
        const until=endAt>startAt?endAt:startAt+1800000;
        out.push({id:(provider+':'+event.id).slice(0,80),title:event.title,type:!event.allDay && (event.join || event.guests?.length>1)?'meeting':'event',
          when:event.allDay?event.start:agentEvents.localClock(zone(),startAt).stamp,end:event.allDay?event.end:agentEvents.localClock(zone(),until).stamp,
          startAt,endAt:until,location:event.location || '',notes:[name,...(event.guests?.length?['Guests: '+event.guests.slice(0,15).join(', ')]:[])].join('. ')});
      }
    }
    return out;
  });
  function crmSource(){
    let records=[];
    try{records=crmRead();}catch{}
    const names=new Map(records.map(record=>[record.id,record.name]));
    return records.filter(record=>record.kind!=='list').slice(-200).reverse().map(record=>{
      let value='';
      try{if(record.kind==='deal')value=crmDealValue(record);}catch{}
      return {id:record.id,kind:record.kind,name:record.name,email:record.email || '',domain:record.domain || '',
        company:names.get(record.companyId) || '',person:names.get(record.personId) || '',stage:record.stage || '',value,
        date:record.when || record.closeDate || '',notes:String(record.notes || '').slice(-400)};
    });
  }
  const messageSource=()=>cachedSource('messages',async()=>{
    const {rooms}=await collabRequest('inbox',{},undefined,AbortSignal.timeout(10000));
    const recent=rooms.filter(room=>room.kind!=='board').slice(0,8);
    return Promise.all(recent.map(async room=>{
      let items=[],people={};
      try{({items=[],people={}}=await collabRequest('history',{room:room.id},undefined,AbortSignal.timeout(10000)));}catch{}
      return {id:room.id,name:room.name || 'Conversation',updated:room.updated || 0,unread:room.unread || 0,
        items:items.filter(item=>item.message && !item.deleted).slice(-12).map(item=>({author:String(people[item.author]?.name || item.author || ''),message:String(item.message).slice(0,600)}))};
    }));
  });
  function scopeItems(source){
    const folder=source.folder && assistantProject(source.folder);
    const items=(folder?fileTree(folder):files).filter(file=>file.id!==folder?.id && !file.trash && !file.assistantChat);
    return {folder,items};
  }
  function calendarEvents(items){
    const now=Date.now(),start=new Date(now-2*86400000),end=new Date(now+14*86400000),events=[];
    for(const record of workspaceRecords){
      if(!['event','meeting'].includes(record.type) || record.trash || !visibleCalendarRecord(record))continue;
      let occurrences=[];
      try{occurrences=calendarOccurrences(record,start,end);}catch{continue;}
      const notes=items.filter(file=>file.meetingId===record.id && file.type==='Note').map(noteText).join('\n').slice(0,4000);
      for(const {item} of occurrences){
        const from=calendarDate(item.when).getTime();
        if(!Number.isFinite(from))continue;
        const until=calendarDate(item.end).getTime();
        events.push({id:record.id,title:item.title || record.title || 'Untitled event',type:record.type,when:item.when,end:item.end || '',
          startAt:from,endAt:until>from?until:from+30*60000,location:record.location || '',notes});
      }
    }
    return events.sort((a,b)=>a.startAt-b.startAt).slice(0,200);
  }
  async function snapshot(item,source,{forServer=false}={}){
    const workspace={label:source.label,files:[],tasks:[],events:[],memories:scoutRecall(source.folder || null,item.task,item.id)};
    if(forServer){
      const expiry=scoutMemories().filter(m=>m.expires>Date.now() && workspace.memories.includes(m.text)).map(m=>m.expires);
      if(expiry.length)workspace.memoryUntil=Math.min(...expiry);
    }
    if(source.mode!=='off'){
      const {folder,items}=scopeItems(source);
      const names=new Map(files.map(file=>[file.id,file.name]));
      workspace.tasks=[folder,...items].filter(file=>file?.type==='Folder' && file.tasks?.length).flatMap(board=>board.tasks.map(task=>({
        id:task.id,title:task.title || '',board:board.name,status:task.status || 'To do',assignee:task.assignee || '',due:task.due || '',
        description:String(task.description || '').slice(0,400)}))).slice(0,300);
      if(!folder)workspace.events=calendarEvents(items);
      const task=item.task.toLowerCase();
      const readable=items.filter(file=>!isContainer(file));
      const named=(a,b)=>Number(task.includes(b.name.toLowerCase()))-Number(task.includes(a.name.toLowerCase()));
      const candidates=(readable.length>80?scoutKnowledge.rank(readable,item.task)
        .sort((a,b)=>named(a.file,b.file) || b.score-a.score || b.file.updated-a.file.updated).map(row=>row.file):
        readable.sort((a,b)=>named(a,b) || b.updated-a.updated)).slice(0,80);
      let budget=240000;
      for(const file of candidates){
        const text=budget>0?(await fileText(file)).slice(0,budget):'';
        budget-=text.length;
        workspace.files.push({...(file.type==="Form"?{responses:file.content?.responses?.length || 0}:{}),id:file.id,name:file.name,type:file.type,folder:names.get(file.parent) || '',created:file.created || file.updated || 0,updated:file.updated || 0,text});
      }
      if(source.folder){
        const current=assistantProject(source.folder),allowed=new Set(current?fileTree(current).filter(file=>!file.trash).map(file=>file.id):[]);
        if(!current || workspace.files.some(file=>!allowed.has(file.id)))throw Error('The scheduled folder changed during the read.');
      }
    }
    if(!forServer && item.access?.includes('calendar'))workspace.events=[...workspace.events,...await calendarSource()].sort((a,b)=>a.startAt-b.startAt).slice(0,200);
    if(item.access?.includes('mail'))[workspace.mail,workspace.sent]=await Promise.all([mailSource(),sentSource()]);
    if(item.access?.includes('crm'))workspace.crm=crmSource();
    if(item.access?.includes('messages'))workspace.messages=await messageSource();
    return workspace;
  }
  function memory(item){
    const since=item.memoryReset || 0;
    const runs=[];
    for(const file of files){
      if(!file.assistantChat || file.trash || !file.agentRun || workspaceStorage.getItem(scoutAgentRefKey(file.id))!==item.id)continue;
      const reply=file.content.findLast(message=>message.role==='assistant' && !message.agentFailed && !message.retryable && message.text);
      if(reply && reply.at>since)runs.push({at:reply.at,text:(reply.agentMemory || reply.text).slice(0,2500)});
    }
    return runs.sort((a,b)=>b.at-a.at).slice(0,5);
  }
  function changes(item,workspace){
    return agentEvents.changesSince(readState()[item.id]?.baseline,workspace);
  }
  function remember(item,workspace){
    updateState(item.id,{baseline:agentEvents.baselineOf(workspace)});
  }
  function forget(item){updateState(item.id,{baseline:null});}
  function manualContext(item){
    const runs=memory(item);
    let source;
    try{source=agentTools.source(item);}catch{return '';}
    const lines=runs.length?['Your previous run ('+new Date(runs[0].at).toLocaleString()+'):',runs[0].text.slice(0,1500)]:[];
    if(source.mode!=='off'){
      const {folder,items}=scopeItems(source);
      const current={files:items.filter(file=>!isContainer(file)).map(file=>({id:file.id,name:file.name,updated:file.updated || 0})),
        tasks:[folder,...items].filter(file=>file?.type==='Folder' && file.tasks?.length).flatMap(board=>board.tasks.map(task=>({
          id:task.id,title:task.title,status:task.status || 'To do',due:task.due || ''})))};
      const changed=changes(item,current);
      if(runs.length && changed.length)lines.push('Changed since then:',...changed.slice(0,20));
      remember(item,current);
    }
    return lines.join('\n');
  }
  // Opted-in sources for a run started by hand, where the chat does not have them by default.
  async function sourceContext(item){
    const lines=[];
    const line=values=>values.filter(Boolean).join(' · ').replace(/\s+/g,' ');
    if(item.access?.includes('mail')){
      const [mail,sent]=await Promise.all([mailSource(),sentSource()]);
      lines.push('Recent inbox email:\n'+(mail.length?mail.slice(0,25).map(row=>line([row.date.slice(0,16),row.from,!row.from.includes(row.address)?row.address:'',row.subject,row.unread?'unread':'',row.body.slice(0,140)])).join('\n').slice(0,5000):'None available. Check that a mailbox is connected.'));
      if(sent.length)lines.push('Recently sent email:\n'+sent.slice(0,12).map(row=>line([row.date.slice(0,16),'to '+row.to,row.subject,row.body.slice(0,100)])).join('\n').slice(0,2000));
    }
    if(item.access?.includes('calendar')){
      const events=(await calendarSource()).filter(event=>event.startAt>=Date.now()-86400000).sort((a,b)=>a.startAt-b.startAt);
      lines.push('Connected calendar events:\n'+(events.length?events.slice(0,40).map(event=>line([event.when,event.title,event.location,event.notes.slice(0,160)])).join('\n').slice(0,3000):'None in the next two weeks.'));
    }
    if(item.access?.includes('crm')){
      const records=crmSource();
      lines.push('CRM records:\n'+(records.length?records.slice(0,50).map(row=>line([row.kind,row.name,row.email,row.domain,row.company,row.person,row.stage,row.value,row.date,row.notes.slice(-160)])).join('\n').slice(0,3500):'The CRM is empty.'));
    }
    if(item.access?.includes('messages')){
      const rooms=await messageSource();
      lines.push('Recent Briq messages:\n'+(rooms.length?rooms.slice(0,6).map(room=>room.name+': '+room.items.slice(-6).map(entry=>line([entry.author+': '+entry.message.slice(0,200)])).join(' | ')).join('\n').slice(0,3500):'None available.'));
    }
    return lines.join('\n\n');
  }
  async function request(action,data,workspace,signal){
    if(activeOrganization)throw Error('Switch to Personal to manage external agent connections.');
    const deadline=AbortSignal.timeout(action==='tick' || action==='sync' || action==='ack'?20000:60000);
    const response=await fetch('/api/collab?'+new URLSearchParams({space:'agents',action,...(workspace?{workspace}:{})}),{method:data?'POST':'GET',credentials:'same-origin',
      cache:'no-store',signal:signal?AbortSignal.any([signal,deadline]):deadline,...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Object.assign(Error(result.error || 'Background agents are unavailable.'),{status:response.status});
    return result;
  }
  const hosted=item=>Boolean(item.task && item.background && (item.schedule && !item.schedule.paused || item.trigger && !item.trigger.paused));
  const synced=new Map();
  function signature(item,route){
    const source=agentTools.source(item);
    const {folder,items}=source.mode==='off'?{items:[]}:scopeItems(source);
    const sources=JSON.stringify([item.access?.includes('mail')?[sourceCache.get('mail')?.value,sourceCache.get('sent')?.value]:null,
      item.access?.includes('messages')?sourceCache.get('messages')?.value:null,item.access?.includes('crm')?crmSource():null]);
    return JSON.stringify([item,route.model,assistantActionsEnabled(),scoutRecall(agentTools.source(item).folder || null,item.task,item.id),sources,zone(),agentTools.prompt(item),folder?.updated,
      items.map(file=>file.id+file.updated).join(),source.mode==='workspace'?workspaceRecords.filter(r=>['event','meeting'].includes(r.type)).map(r=>r.id+r.when+r.end+r.title).join():'']);
  }
  const limited=new Map();
  async function sync(item,route,count=1){
    // Only resend when something changed, so several automations stay within the sync limit.
    await Promise.all([item.access?.includes('mail') && mailSource(),item.access?.includes('mail') && sentSource(),
      item.access?.includes('messages') && messageSource()]);
    const mark=signature(item,route),setup=JSON.stringify([item,route.model,assistantActionsEnabled(),scoutRecall(agentTools.source(item).folder || null,item.task,item.id),zone(),agentTools.prompt(item)]);
    const last=synced.get(item.id),now=Date.now();
    if((limited.get(item.id) || 0)>now && readState()[item.id]?.hosted)return;
    if(last?.mark===mark){if(readState()[item.id]?.error)updateState(item.id,{error:null});return;}
    // Steady editing refreshes the server's copy less often. Changes to the agent itself go at once.
    if(last?.setup===setup && readState()[item.id]?.hosted){
      const watches=/^(task|file)_/.test(item.trigger?.event || '');
      const gap=watches?Math.max(25000,count*15000):Math.max(60000,count*30000);
      const soon=item.schedule && agentEvents.dueOccurrence(item.schedule,zone(),now+gap);
      if(now-last.at<gap && !(soon && soon.at>last.at))return;
    }
    try{await request('sync',await payload(item,route),currentMessagesWorkspace());}
    catch(error){if(error.status===429 && readState()[item.id]?.hosted)limited.set(item.id,now+600000);throw error;}
    synced.set(item.id,{mark,setup,at:Date.now()});
    updateState(item.id,{hosted:true,error:null});
  }
  async function payload(item,route){
    const source=agentTools.source(item);
    const workspace=await snapshot(item,source,{forServer:true});
    return {id:item.id,dailyLimit:item.dailyLimit,tokenLimit:item.tokenLimit,scope:item.source || '',access:item.access || [],apps:(item.apps || []).map(app=>app.id),actions:assistantActionsEnabled(),name:item.name,task:item.task,prompt:agentTools.prompt(item),model:route.model,
      reasoningEffort:route.reasoningEffort,timeZone:item.schedule?.zone || zone(),project:source.folder || null,
      schedule:item.schedule && !item.schedule.paused?item.schedule:null,trigger:item.trigger && !item.trigger.paused?item.trigger:null,
      workspace,quiet:item.quiet===true,memory:memory(item),memoryReset:item.memoryReset || 0,lastDay:agentTools.lastDay(item.id)};
  }
  // Saves delivery permission together with the assignment it approves.
  async function grant(item,settings){
    const data={id:item.id,delivery:settings.delivery || null,archive:settings.archive===true};
    if(data.delivery || data.archive){
      const route=await agentTools.route(item);
      if(route.model==='local' || route.model.startsWith('personal:'))throw Error('Choose a built-in connected model in Settings → Chat to send results.');
      data.agent=await payload(item,route);
      const key=item.schedule?'schedule':'trigger';
      if(item[key]?.paused){data.paused=true;data.agent[key]={...item[key],paused:false};}
    }
    const target=settings.workspace || currentMessagesWorkspace();
    synced.delete(item.id);
    const saved=(await request('grant',data,target)).grant;
    if(data.agent && !data.paused)updateState(item.id,{hosted:true,error:null});
    return saved;
  }
  // Agents being approved right now in any tab, before they are saved in this browser.
  const holding={add:id=>updateState(id,{holdUntil:Date.now()+90000}),delete:id=>{if(readState()[id])updateState(id,{holdUntil:0});}};
  // A failed removal is retried by the next sync.
  function forgetGrant(id){synced.delete(id);updateState(id,{hosted:true,forget:true,holdUntil:0});return request('remove',{id,forget:true}).then(()=>updateState(id,null));}
  async function deliver(result){
    const item=agentTools.find(result.agent);
    if(!item)return true;
    if(files.some(file=>file.id===result.id))return true;
    const promptId=crypto.randomUUID();
    const thread={...create('Chat',agentTools.runTitle(item,result.at)),id:result.id,assistantChat:true,agentRun:result.kind==='event'?'event':'scheduled',
      parent:null,updated:result.at,...(result.kind==='event'?{agentReason:result.reason}:{})};
    thread.content=[{id:promptId,role:'user',text:result.task || item.task,links:[],at:result.at,scopeId:'current',contextLabel:'',attachmentNames:[],sources:[]}];
    const job={id:result.id,project:result.project,agent:item.id,thread:thread.id};
    const outcome=result.state==='done'?await scoutAgentOutcome(result,job):{text:result.error,proposal:undefined};
    const {text,proposal,delivery,agentMemory}=outcome;
    if(files.some(file=>file.id===result.id))return true;
    bindChatAgent(thread.id,item);
    if(!save([...files,thread]))return false;
    if(!writeAssistantMessage(assistantConversation(thread.id),'assistant',text,{links:[],edits:[],scoutJob:result.id,agentUsage:result.usage,agentFinishedAt:result.finishedAt,agentExpired:result.expired,
      agentStartedAt:result.at,agentStepCount:result.stepCount,agentLagMs:result.lagMs,agentRetries:result.attempt-1 || 0,
      agentExecution:readState()[item.id]?.execution,agentOrigin:'automation',agentStopped:result.state==="stopped",replyTo:promptId,finalAnswer:true,proposal,
      ...(delivery?{agentDelivery:delivery}:{}),...(agentMemory?{agentMemory}:{}),
      ...(result.steps?.length?{agentSteps:result.steps}:{}),...(result.state!=='done'?{agentFailed:true}:{})}))return false;
    syncAssistantConversation();
    agentTools.delivered(thread.id,result.state==='done' && !['failed','unknown'].includes(delivery?.state));
    return true;
  }
  // Returns the ids of agents the server is responsible for.
  async function syncHosted(agents){
    const handled=new Set();
    if(activeOrganization||(!workspaceHasServer && !workspaceStaticPreview))return handled;
    const state=readState();
    const wanted=agents.filter(hosted);
    const stale=Object.keys(state).filter(id=>state[id]?.hosted && !(state[id].holdUntil>Date.now()) && !wanted.some(item=>item.id===id));
    for(const id of stale){
      const saved=agents.some(item=>item.id===id),gone=!saved && Boolean(state[id].forget);
      try{await request('remove',gone?{id,forget:true}:{id});synced.delete(id);limited.delete(id);updateState(id,saved?{hosted:false}:null);}catch{}
    }
    if(!wanted.length)return handled;
    for(const item of wanted){
      if(state[item.id]?.holdUntil>Date.now()){handled.add(item.id);continue;}
      try{
        const route=await agentTools.route(item);
        if(route.model==='local' && state[item.id]?.hosted && workspacePreference('assistantModel')!=='local'){handled.add(item.id);continue;}
        if(route.model==='local' || route.model.startsWith('personal:')){
          if(state[item.id]?.hosted){await request('remove',{id:item.id});synced.delete(item.id);updateState(item.id,{hosted:false});}
          continue;
        }
        // The server must not keep running from a folder the user removed.
        if(item.source && files.some(file=>file.id===item.source && !assistantProject(file.id)))
          throw Object.assign(Error('The folder this agent reads is no longer available. Edit the agent to choose another.'),{status:400});
        await sync(item,route,wanted.length);
        handled.add(item.id);
      }catch(error){
        // Keep ownership on the server after a temporary failure so a run is not repeated here.
        if(state[item.id]?.hosted && ![400,401,404].includes(error.status))handled.add(item.id);
        else if(state[item.id]?.hosted){try{await request('remove',{id:item.id});synced.delete(item.id);updateState(item.id,{hosted:false});}catch{handled.add(item.id);}}
        if(state[item.id]?.error!==error.message){updateState(item.id,{error:error.message});agentTools.runsChanged();}
      }
    }
    if(!handled.size)return handled;
    await refreshStatus(handled,true);
    return handled;
  }
  // Only the scheduler dispatches work. A visible log can observe an existing
  // run without requesting a second run, granting access or uploading sources.
  async function refreshStatus(handled,tick=false){
    try{
      const {results,agents:running=[],grants=[]}=await request(tick?'tick':'status',tick?{}:undefined);
      agentConnect.observe(grants,running);
      for(const id of handled){
        const row=running.find(agent=>agent.id===id);
        if(row?.history && row.history[0]?.id!==readState()[id]?.history?.[0]?.id){
          updateState(id,{history:row.history,balance:row.balance});agentTools.runsChanged();
        }
        const previous=readState()[id] || {};
        const display={runningId:row?.runningId || null,runningAt:row?.runningAt || null,
          progress:row?.progress || null,execution:row?.execution || null};
        const changed=Object.entries(display).some(([key,value])=>!sameScoutValue(previous[key] ?? null,value));
        if(changed || row?.running){
          updateState(id,{...display,checkedAt:Date.now(),observedStart:row?.running?Date.now()-row.elapsedMs:null});
          if(changed)agentTools.runsChanged();
        }
        if(row?.lastDay)agentTools.ranOn(id,row.lastDay);
        // The server lost its copy, so send it again next time.
        if(!row && synced.get(id) && Date.now()-synced.get(id).at>60000)synced.delete(id);
      }
      const acks=new Map();
      for(const result of results){
        if(!await deliver(result))continue;
        acks.set(result.agent,[...(acks.get(result.agent) || []),result.id]);
      }
      for(const [agent,ids] of acks)await request('ack',{agent,ids});
      if(acks.size)agentTools.runsChanged();
    }catch{}
  }
  async function observeRuns(agents){
    const active=agents.filter(hosted).map(item=>item.id);
    if(!active.length || !workspaceHasServer && !workspaceStaticPreview)return;
    const observe=()=>refreshStatus(new Set(active));
    if(navigator.locks)await navigator.locks.request('briq-agent-schedule',{ifAvailable:true},lock=>lock && observe());
    else await observe();
  }
  // Event checks for agents that only run while Briq is open.
  async function localEvents(item){
    const plan=item.trigger;
    if(!plan || plan.paused)return null;
    const source=agentTools.source(item);
    const workspace=await snapshot(item,source);
    const state=readState()[item.id] || {};
    const now=Date.now();
    if(state.watchFor!==plan.event+plan.since){
      updateState(item.id,{watchFor:plan.event+plan.since,watch:agentEvents.watchState(workspace,zone(),now),pending:[]});
      return null;
    }
    const pending=[...(state.pending || [])];
    for(const event of agentEvents.detectEvents(plan.event,state.watch,workspace,zone(),now,plan.match || '',plan.conditions,plan.any))
      if(!pending.some(row=>row.key===event.key))pending.push(event);
    const today=localDayKey(new Date(now));
    const count=state.eventDay===today?state.eventCount || 0:0;
    if(!pending.length || count>=(item.dailyLimit || 8) || now-(state.lastEventAt || 0)<600000){
      if(pending.length!==(state.pending || []).length)updateState(item.id,{pending:pending.slice(-20),watch:agentEvents.watchState(workspace,zone(),now)});
      return null;
    }
    updateState(item.id,{pending:[],watch:agentEvents.watchState(workspace,zone(),now),eventDay:today,eventCount:count+1,lastEventAt:now});
    return {workspace,reason:pending.slice(-20).map(event=>event.text).join('\n').slice(0,2000)};
  }
  return {request,sync,grant,forgetGrant,holding,triggers,access,zone,snapshot,memory,changes,remember,forget,manualContext,sourceContext,syncHosted,observeRuns,localEvents,hosted,
    status:id=>readState()[id] || {},drop:id=>updateState(id,null)};
})();

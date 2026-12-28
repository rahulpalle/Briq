// Builds the workspace copy an unattended agent reads and keeps server-run agents in sync.
const agentAutomation=(()=>{
  const stateKey='synchronous.agentAutomation.v1';
  const triggers={
    meeting_ended:'When a meeting ends',task_overdue:'When a task becomes overdue',task_added:'When a task is added',
    task_done:'When a task is completed',file_created:'When a file is created',file_changed:'When a file changes',
    mail_received:'When new email arrives',message_received:'When a new message arrives'
  };
  const access={mail:'Recent email',messages:'Briq messages'};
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
  const mailSource=()=>cachedSource('mail',async()=>{
    const accounts=(await getMailAccounts()).filter(account=>account.connected).slice(0,3);
    const rows=[];
    for(const account of accounts){
      const params=new URLSearchParams({q:''});
      if(account.connectionId)params.set('connection',account.connectionId);
      const {items}=await accountRequest(account.provider,'list?'+params,undefined,AbortSignal.timeout(10000));
      for(const item of (items || []).slice(0,10))rows.push({id:account.provider+':'+item.id,from:item.fromName || item.from || '',
        subject:item.subject || '',date:item.date || '',at:Date.parse(item.date) || 0,unread:item.unread===true,
        body:String(item.preview || (item.body?plainMail(item):'')).slice(0,1500)});
    }
    return rows.sort((a,b)=>b.at-a.at).slice(0,20);
  });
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
  async function snapshot(item,source){
    const workspace={label:source.label,files:[],tasks:[],events:[],memories:scoutRecall(source.folder || null,item.task)};
    if(source.mode!=='off'){
      const {folder,items}=scopeItems(source);
      const names=new Map(files.map(file=>[file.id,file.name]));
      workspace.tasks=[folder,...items].filter(file=>file?.type==='Folder' && file.tasks?.length).flatMap(board=>board.tasks.map(task=>({
        id:task.id,title:task.title || '',board:board.name,status:task.status || 'To do',assignee:task.assignee || '',due:task.due || '',
        description:String(task.description || '').slice(0,400)}))).slice(0,300);
      if(!folder)workspace.events=calendarEvents(items);
      const task=item.task.toLowerCase();
      const candidates=items.filter(file=>!isContainer(file)).sort((a,b)=>
        Number(task.includes(b.name.toLowerCase()))-Number(task.includes(a.name.toLowerCase())) || b.updated-a.updated).slice(0,80);
      let budget=240000;
      for(const file of candidates){
        const text=budget>0?(await fileText(file)).slice(0,budget):'';
        budget-=text.length;
        workspace.files.push({id:file.id,name:file.name,type:file.type,folder:names.get(file.parent) || '',created:file.created || file.updated || 0,updated:file.updated || 0,text});
      }
    }
    if(item.access?.includes('mail'))workspace.mail=await mailSource();
    if(item.access?.includes('messages'))workspace.messages=await messageSource();
    return workspace;
  }
  function memory(item){
    const since=item.memoryReset || 0;
    const runs=[];
    for(const file of files){
      if(!file.assistantChat || file.trash || !file.agentRun || workspaceStorage.getItem(scoutAgentRefKey(file.id))!==item.id)continue;
      const reply=file.content.findLast(message=>message.role==='assistant' && !message.agentFailed && !message.retryable && message.text);
      if(reply && reply.at>since)runs.push({at:reply.at,text:reply.text.slice(0,2500)});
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
  async function request(action,data){
    const response=await fetch('/api/collab?'+new URLSearchParams({space:'agents',action}),{method:data?'POST':'GET',credentials:'same-origin',
      cache:'no-store',signal:AbortSignal.timeout(20000),...(data?{headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw Object.assign(Error(result.error || 'Background agents are unavailable.'),{status:response.status});
    return result;
  }
  const hosted=item=>Boolean(item.task && item.background && (item.schedule && !item.schedule.paused || item.trigger && !item.trigger.paused));
  const synced=new Map();
  function signature(item,route){
    const source=agentTools.source(item);
    const {folder,items}=source.mode==='off'?{items:[]}:scopeItems(source);
    return JSON.stringify([item,route.model,zone(),agentTools.prompt(item),folder?.updated,
      items.map(file=>file.id+file.updated).join(),source.mode==='workspace'?workspaceRecords.filter(r=>['event','meeting'].includes(r.type)).map(r=>r.id+r.when+r.end+r.title).join():'']);
  }
  async function sync(item,route){
    const mark=signature(item,route),previous=synced.get(item.id);
    const stale=item.access?.length && Date.now()-(previous?.at || 0)>300000;
    if(previous?.mark===mark && !stale)return;
    const source=agentTools.source(item);
    const workspace=await snapshot(item,source);
    await request('sync',{id:item.id,name:item.name,task:item.task,prompt:agentTools.prompt(item),model:route.model,
      reasoningEffort:route.reasoningEffort,timeZone:zone(),project:source.folder || null,
      schedule:item.schedule && !item.schedule.paused?item.schedule:null,trigger:item.trigger && !item.trigger.paused?item.trigger:null,
      workspace,memory:memory(item),memoryReset:item.memoryReset || 0,lastDay:agentTools.lastDay(item.id)});
    synced.set(item.id,{mark,at:Date.now()});
    updateState(item.id,{hosted:true,error:null});
  }
  function deliver(result){
    const item=agentTools.find(result.agent);
    if(!item)return true;
    if(files.some(file=>file.id===result.id))return true;
    const promptId=crypto.randomUUID();
    const thread={...create('Chat',agentTools.runTitle(item,result.at)),id:result.id,assistantChat:true,agentRun:result.kind==='event'?'event':'scheduled',
      parent:null,updated:result.at,...(result.kind==='event'?{agentReason:result.reason}:{})};
    thread.content=[{id:promptId,role:'user',text:result.task || item.task,links:[],at:result.at,scopeId:'current',contextLabel:'',attachmentNames:[],sources:[]}];
    bindChatAgent(thread.id,item);
    if(!save([...files,thread]))return false;
    const job={id:result.id,project:result.project};
    const {text,proposal}=result.state==='done'?scoutDeliverables(result.text,job):{text:result.error};
    if(!writeAssistantMessage(assistantConversation(thread.id),'assistant',text,{links:[],edits:[],scoutJob:result.id,replyTo:promptId,finalAnswer:true,proposal,
      ...(result.steps?.length?{agentSteps:result.steps}:{}),...(result.state!=='done'?{agentFailed:true}:{})}))return false;
    syncAssistantConversation();
    agentTools.delivered(thread.id,result.state==='done');
    return true;
  }
  // Returns the ids of agents the server is responsible for.
  async function syncHosted(agents){
    const handled=new Set();
    if(!workspaceHasServer && !workspaceStaticPreview)return handled;
    const state=readState();
    const wanted=agents.filter(hosted);
    const stale=Object.keys(state).filter(id=>state[id]?.hosted && !wanted.some(item=>item.id===id));
    for(const id of stale){
      try{await request('remove',{id});synced.delete(id);updateState(id,agents.some(item=>item.id===id)?{hosted:false}:null);}catch{}
    }
    if(!wanted.length)return handled;
    for(const item of wanted){
      try{
        const route=await agentTools.route(item);
        if(route.model==='local' && state[item.id]?.hosted && workspacePreference('assistantModel')!=='local'){handled.add(item.id);continue;}
        if(route.model==='local' || route.model.startsWith('personal:')){
          if(state[item.id]?.hosted){await request('remove',{id:item.id});synced.delete(item.id);updateState(item.id,{hosted:false});}
          continue;
        }
        await sync(item,route);
        handled.add(item.id);
      }catch(error){
        // Keep ownership on the server after a temporary failure so a run is not repeated here.
        if(state[item.id]?.hosted && ![400,401,404,429].includes(error.status))handled.add(item.id);
        else if(state[item.id]?.hosted){try{await request('remove',{id:item.id});updateState(item.id,{hosted:false});}catch{handled.add(item.id);}}
        if(state[item.id]?.error!==error.message)updateState(item.id,{error:error.message});
      }
    }
    if(!handled.size)return handled;
    try{
      const {results}=await request('tick',{});
      const acks=new Map();
      for(const result of results){
        if(!deliver(result))continue;
        acks.set(result.agent,[...(acks.get(result.agent) || []),result.id]);
      }
      for(const [agent,ids] of acks)await request('ack',{agent,ids});
      if(acks.size)agentTools.runsChanged();
    }catch{}
    return handled;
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
    for(const event of agentEvents.detectEvents(plan.event,state.watch,workspace,zone(),now))
      if(!pending.some(row=>row.key===event.key))pending.push(event);
    const today=localDayKey(new Date(now));
    const count=state.eventDay===today?state.eventCount || 0:0;
    if(!pending.length || count>=8 || now-(state.lastEventAt || 0)<600000){
      if(pending.length!==(state.pending || []).length)updateState(item.id,{pending:pending.slice(-20),watch:agentEvents.watchState(workspace,zone(),now)});
      return null;
    }
    updateState(item.id,{pending:[],watch:agentEvents.watchState(workspace,zone(),now),eventDay:today,eventCount:count+1,lastEventAt:now});
    return {workspace,reason:pending.slice(-20).map(event=>event.text).join('\n').slice(0,2000)};
  }
  return {triggers,access,zone,snapshot,memory,changes,remember,forget,manualContext,syncHosted,localEvents,hosted,
    status:id=>readState()[id] || {},drop:id=>updateState(id,null)};
})();

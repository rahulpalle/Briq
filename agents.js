// Each Briq tab owns its foreground requests. Keep only the existing chat
// history and pending job receipts on disk.
function liveScoutRequests(){
  return [...assistantRequests.values()].map(r=>({thread:r.thread.id,promptId:r.promptId,at:r.thread.updated}));
}

const agentTools=(()=>{
  const store=toolRecords('agentWorkflows');
  const agentsStore=toolRecords('agents');
  const sections=[
    ['agents','Agents','agents'],['','Workflows','workflow'],['skills','Skills','skill'],['logs','Logs','libraryList'],
    ['active-runs','Active runs','activity'],['triggers','Triggers','scheduledMail'],['memory','Memory','brain']
  ];
  const choices=[
    ['Agent','agents',()=>agentEditor(),'agents'],['Workflow','workflow',()=>workflow(),''],['Skill','skill',()=>skillEditor(),'skills'],
    ['Trigger','scheduledMail',()=>triggerEditor(),'triggers'],['Memory','brain',()=>memoryEditor(),'memory']
  ];
  const tool={icon:'agents',detail:'agent',store,sections,createMenu:()=>choices.map(row=>row.slice(0,3))};
  const observes=key=>[agentsStore.key,scoutSkillsKey,scoutMemoryKey,scoutPendingKey,'synchronous.assistantMemory'].includes(key) ||
    key?.startsWith('briq.preferences.') || key==='scout-runs' && ['active-runs','logs','agent'].includes(workspaceTools.selection('Agents').section);
  const stamp=at=>new Date(at).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
  const change=key=>window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:key}));
  const contexts=()=>{
    const host=scoutHost();
    return [host,...Array.from(host.document.querySelectorAll('iframe.live-tab-body,iframe#scout-chat-drawer'),frame=>frame.contentDocument?.defaultView).filter(Boolean)];
  };
  function runsChanged(){
    for(const owner of contexts())owner.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:'scout-runs'}));
  }
  function textField(form,label,value,max,multiline=false){
    const input=field(label,multiline?'textarea':'input',value || '',form);
    input.required=true;
    input.maxLength=max;
    if(multiline)input.rows=5;
    return input;
  }
  const repeats={daily:'Daily',weekdays:'Weekdays',weekly:'Weekly'};
  const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const scheduleKey='synchronous.agentSchedule.v1';
  const validSchedule=plan=>plan===undefined || plan && Object.hasOwn(repeats,plan.repeat) && /^([01]\d|2[0-3]):[0-5]\d$/.test(plan.time) &&
    Number.isInteger(plan.day) && plan.day>=0 && plan.day<=6 && Number.isFinite(plan.since);
  function savedAgents(){
    const rows=agentsStore.read();
    if(rows.some(row=>typeof row?.id!=='string' || typeof row?.name!=='string' || typeof row?.description!=='string' ||
      typeof row?.instructions!=='string' || !Array.isArray(row?.skills) || row.skills.some(id=>typeof id!=='string') ||
      (row.task!==undefined && typeof row.task!=='string') || (row.source!==undefined && typeof row.source!=='string') || !validSchedule(row.schedule)))
      throw Error('Could not read the saved agents.');
    return rows;
  }
  function scheduleLabel(plan){
    const [hour,minute]=plan.time.split(':').map(Number);
    const time=new Date(2000,0,1,hour,minute).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
    const when=plan.repeat==='weekly'?'Every '+weekdays[plan.day]:plan.repeat==='weekdays'?'Weekdays':'Every day';
    return when+' at '+time;
  }
  function agentSummary(item){
    const summary=item.description || item.task || item.instructions;
    return item.task && item.schedule?(item.schedule.paused?'Schedule paused':scheduleLabel(item.schedule))+' · '+summary:summary;
  }
  function attachedSkills(item){
    const selected=new Set(item.skills);
    return scoutSkills().filter(skill=>selected.has(skill.id));
  }
  function agentSource(item){
    if(!item.source)return {mode:'off',label:'No workspace files'};
    if(item.source==='workspace')return {mode:'workspace',label:'Entire workspace'};
    const folder=assistantProject(item.source);
    if(!folder)throw Error('The folder this agent reads is no longer available. Edit the agent to choose another.');
    return {mode:'folder',folder:folder.id,label:folder.name};
  }
  function agentEditor(existing){
    const before=savedAgents();
    if(existing && !before.some(row=>JSON.stringify(row)===JSON.stringify(existing)))
      return workspaceAlert('This agent changed. Reopen it to edit the latest version.');
    toolDialog(existing?'Edit agent':'New agent',existing?'Save changes':'Create agent',form=>{
      const name=textField(form,'Name',existing?.name,80);
      const description=field('Description','input',existing?.description || '',form);
      description.maxLength=160;
      const instructions=textField(form,'Instructions',existing?.instructions,4000,true);
      instructions.rows=3;
      instructions.placeholder='How this agent should work';
      const task=field('Task','textarea',existing?.task || '',form);
      task.maxLength=3000;
      task.rows=3;
      task.placeholder='Optional. A job this agent can run, like “Summarize my overdue tasks.”';
      const source=field('Reads from','select','',form);
      source.add(new Option('Entire workspace','workspace'));
      for(const folder of files.filter(isScoutWorkspace).sort((a,b)=>a.name.localeCompare(b.name)))source.add(new Option(folder.name,folder.id));
      source.add(new Option('No workspace files',''));
      source.value=existing?.task?existing.source || '':'workspace';
      if(source.selectedIndex<0)source.value='workspace';
      const plan=existing?.schedule;
      const repeat=field('Schedule','select','',form);
      repeat.add(new Option('Only when I run it',''));
      for(const [key,label] of Object.entries(repeats))repeat.add(new Option(label,key));
      repeat.value=plan?.repeat || '';
      const day=field('Day','select','',form);
      weekdays.forEach((label,index)=>day.add(new Option(label,String(index))));
      day.value=String(plan?.day ?? 1);
      const time=field('Local time','input',plan?.time || '09:00',form);
      time.type='time';
      const note=element('p','Scheduled runs start while Briq is open. They draft a result for you to review and don’t change your workspace on their own.');
      form.append(note);
      const sync=()=>{
        const hasTask=Boolean(task.value.trim());
        source.parentElement.hidden=repeat.parentElement.hidden=!hasTask;
        const scheduled=hasTask && Boolean(repeat.value);
        day.parentElement.hidden=!scheduled || repeat.value!=='weekly';
        time.parentElement.hidden=note.hidden=!scheduled;
        time.required=scheduled;
      };
      task.oninput=repeat.onchange=sync;
      sync();
      const skills=scoutSkills();
      const selected=skills.length?toolChecklist(form,'Skills',skills,existing?.skills || []):()=>existing?.skills || [];
      return ()=>{
        const job=task.value.trim();
        let schedule;
        if(job && repeat.value){
          const next={repeat:repeat.value,time:time.value,day:Number(day.value)};
          const same=plan && plan.repeat===next.repeat && plan.time===next.time && plan.day===next.day;
          schedule=same?plan:{...next,since:Date.now()};
        }
        return {
          id:existing?.id || crypto.randomUUID(),name:name.value.trim(),description:description.value.trim(),
          instructions:instructions.value.trim(),skills:selected(),
          ...(existing?.monitor && job===existing.task && source.value===existing.source?{monitor:existing.monitor}:{}),
          ...(job?{task:job,source:source.value}:{}),...(schedule?{schedule}:{}),updated:Date.now()
        };
      };
    },item=>{
      if(!item.name || !item.instructions)throw Error('Enter a name and instructions.');
      if(item.name.toLowerCase()==='scout')throw Error('Scout is already the workspace assistant.');
      if(before.some(row=>row.id!==item.id && row.name.toLowerCase()===item.name.toLowerCase()))throw Error('An agent with this name already exists.');
      if(!existing && before.length>=50)throw Error('Keep up to 50 agents.');
      if(item.schedule && !validSchedule(item.schedule))throw Error('Choose a time for the schedule.');
      if(item.task && chatAgentPrompt(item,attachedSkills(item),item.task).length>12000)throw Error('Shorten the task, instructions, or skills so this agent can run.');
      if(!agentsStore.saveChanges(before,existing?before.map(row=>row.id===item.id?item:row):[...before,item]))return false;
      refreshAssistantContext();
      workspaceTools.go('agent',item.id);
    });
  }
  function agentChats(item){
    return files.filter(file=>file.assistantChat && !file.trash && workspaceStorage.getItem(scoutAgentRefKey(file.id))===item.id)
      .sort((a,b)=>b.updated-a.updated);
  }
  function chatWithAgent(item){
    openScoutHome(null,{agent:item});
    if(chatAgent(assistantThreadId)?.id!==item.id)return;
    $('assistant-prompt').focus({preventScroll:true});
  }
  async function agentRoute(item){
    if((workspaceHasServer || workspaceStaticPreview) && (pendingAssistantModels || resolvedAssistantModel()==='local'))
      await (pendingAssistantModels || loadAssistantModels());
    return assistantRoute(item.task);
  }
  const runTitle=item=>item.name+' · '+new Date().toLocaleDateString(undefined,{month:'short',day:'numeric'});
  async function runAgent(item){
    let source;
    try{source=agentSource(item);}catch(error){return workspaceAlert(error.message);}
    const {model}=await agentRoute(item);
    if(model==='local')return workspaceAlert('Choose a connected model in Settings → Chat to run '+item.name+'.');
    if(!await workspaceConfirm(['Run “'+item.name+'” now?',item.task,'Reads from · '+source.label].join('\n\n'),'Run agent'))return;
    openScoutHome(null,{agent:item,run:{...source,title:runTitle(item)}});
    if(chatAgent(assistantThreadId)?.id!==item.id || !assistantAgentRuns.has(assistantThreadId))return;
    $('assistant-prompt').value=item.task;
    await sendAssistantMessage(item.task);
  }
  function overview(folder,items){
    const boards=[folder,...items].filter(file=>file?.type==='Folder' && file.tasks?.length);
    const tasks=boards.flatMap(board=>board.tasks.filter(task=>task.status!=='Done').map(task=>
      [task.title,board.name,task.status || 'To do',task.assignee,task.due && 'Due '+task.due].filter(Boolean).join(' · ')));
    const lines=['Open tasks:',...(tasks.length?tasks.slice(0,80):['None'])];
    if(!folder){
      const start=new Date(),end=new Date(start.getTime()+7*86400000),events=[];
      for(const record of workspaceRecords){
        if(!['event','meeting'].includes(record.type) || record.trash || !visibleCalendarRecord(record))continue;
        try{for(const {item} of calendarOccurrences(record,start,end))events.push(item);}catch{}
      }
      events.sort((a,b)=>calendarDate(a.when)-calendarDate(b.when));
      lines.push('Events in the next 7 days:',...(events.length?events.slice(0,40).map(event=>event.when+' · '+event.title):['None']));
    }
    return lines.join('\n').slice(0,8000);
  }
  async function agentSnapshot(item,source){
    const context={localDate:calendarTime(new Date(),false),page:source.label,text:'',sources:[],memories:scoutRecall(source.folder || null,item.task)};
    if(source.mode==='off')return JSON.stringify(context);
    const folder=source.folder && assistantProject(source.folder);
    if(source.folder&&!folder)throw Error('The scheduled folder is no longer available.');
    const items=(folder?fileTree(folder):files).filter(file=>file.id!==folder?.id && !file.trash && !file.assistantChat);
    context.text=[overview(folder,items),...items.map(file=>file.name+' · '+file.type)].join('\n').slice(0,12000);
    const candidates=scoutKnowledge.rank(items.filter(file=>!isContainer(file)),item.task)
      .sort((a,b)=>b.score-a.score || b.file.updated-a.file.updated).slice(0,6).map(row=>row.file);
    const request=new AbortController();
    for(const file of candidates){
      let text='';
      try{[{text}]=await assistantSources('',null,[{name:file.name,file}],request);}catch{continue;}
      if(!text)continue;
      if(folder && (!assistantProject(folder.id)||!fileTree(assistantProject(folder.id)).some(f=>f.id===file.id&&!f.trash)))
        throw Error('The scheduled folder changed during the read.');
      context.sources.push({id:file.id,name:file.name,text:scoutKnowledge.excerpt(text,item.task,4000)});
      if(JSON.stringify(context).length>38000){context.sources.pop();break;}
    }
    while(JSON.stringify(context).length>40000)context.text=context.text.slice(0,Math.floor(context.text.length*.8));
    return JSON.stringify(context);
  }
  function directory(){
    const latest=new Map();
    for(const thread of files){
      if(!thread.agentRun||thread.trash||!thread.assistantChat)continue;
      const ref=workspaceStorage.getItem(scoutAgentRefKey(thread.id));
      if(ref&&(!latest.has(ref)||latest.get(ref).updated<thread.updated))latest.set(ref,thread);
    }
    return savedAgents().map(({id,name,updated,schedule})=>{
      const run=latest.get(id);
      return {id,name,updated,repeat:schedule?.repeat||'manual',paused:Boolean(schedule?.paused),
        status:run?runStatus(run):'No runs',lastRun:run?.updated};
    });
  }
  async function createReviewedAgent(request,scope,{name,task,repeat,time}){
    scoutCheckRequest(request);
    if(typeof name!=='string'||!name.trim()||name.length>80||/[\r\n]/.test(name)||name.trim().toLowerCase()==='scout'||
      typeof task!=='string'||!task.trim()||task.length>3000)throw Error('Provide a short agent name and a task.');
    const items=savedAgents(),source=scope?.mode==='workspace'?'workspace':scope?.mode==='folder'?scope.readRoot:'';
    if(items.length>=50||items.some(item=>item.name.toLowerCase()===name.trim().toLowerCase()))throw Error('Check the agent limit and use a unique name.');
    const item={id:crypto.randomUUID(),name:name.trim(),description:'',skills:[],task:task.trim(),source,
      instructions:'Follow the task, cite the material used, and flag missing evidence.',updated:Date.now()};
    if(repeat!=='manual'){
      if(!['weekdays','daily'].includes(repeat)||typeof time!=='string')throw Error('Choose daily or weekdays with a local time.');
      item.schedule={repeat,time,day:1,since:Date.now()};
      if(!validSchedule(item.schedule))throw Error('Use a local time in HH:MM format.');
    }
    const reads=agentSource(item).label;
    const when=item.schedule?scheduleLabel(item.schedule)+' while Briq is open. Scheduled drafts use your connected model and can consume credits.':'Runs only when you choose Run.';
    await scoutApprove(request,['Create “'+item.name+'”?',item.task,'Reads from · '+reads,when].join('\n\n'),'Create agent');
    scoutCheckRequest(request);
    if(reads!==agentSource(item).label||!sameScoutValue(items,savedAgents()))throw Error('The agents or source changed. Review again.');
    if(!agentsStore.saveChanges(items,[...items,item])||!savedAgents().some(a=>sameScoutValue(a,item)))
      throw Error('Could not verify the agent. Check Agents before retrying.');
    request.applied=true;
    return {id:item.id,name:item.name,reads,when};
  }
  async function scheduleExceptions(request,repeat,time){
    scoutCheckRequest(request);
    const before=savedAgents(),name='Workspace exceptions';
    if(before.some(a=>a.name.toLowerCase()===name.toLowerCase()))throw Error('This report already exists. Manage it in Agents.');
    if(before.length>=50)throw Error('Keep up to 50 agents.');
    const details='Review overdue tasks, deals, agent runs and code issues locally, '+(repeat==='daily'?'daily':'weekdays')+' at '+time+' while Briq is open. Results stay in your workspace. Pause or remove it in Agents.';
    await scoutApprove(request,details,'Schedule report');
    scoutCheckRequest(request);
    if(!sameScoutValue(before,savedAgents()))throw Error('Your agents changed. Check them and try again.');
    const item={id:crypto.randomUUID(),name,description:details,instructions:'Report exceptions. Do not change records.',
      task:'Show workspace exceptions',source:'workspace',skills:[],monitor:'exceptions',
      schedule:{repeat,time,day:1,since:Date.now()},updated:Date.now()};
    if(!agentsStore.saveChanges(before,[...before,item])||!savedAgents().some(a=>a.id===item.id))
      throw Error('Check Agents before retrying. Could not verify the schedule.');
    return 'Scheduled “'+name+'”. '+details;
  }
  async function scheduledRun(item){
    const thread={...create('Chat',runTitle(item)),assistantChat:true,agentRun:'scheduled',parent:null};
    bindChatAgent(thread.id,item);
    const promptId=crypto.randomUUID();
    thread.content=[{id:promptId,role:'user',text:item.task,links:[],at:Date.now(),scopeId:'current',contextLabel:'',attachmentNames:[],sources:[]}];
    if(!save([...files,thread]))return;
    try{
      const source=agentSource(item);
      if(item.monitor==='exceptions'&&source.mode==='workspace'&&item.task==='Show workspace exceptions'){
        if(!writeAssistantMessage(assistantConversation(thread.id),'assistant',scoutExceptionReport(),{replyTo:promptId,finalAnswer:true}))
          throw Error('Could not deliver the exception report.');
        delivered(thread.id,true);
        return;
      }
      const route=await agentRoute(item);
      if(route.model==='local')throw Error('Choose a connected model in Settings → Chat so '+item.name+' can run on schedule.');
      const assignment=chatAgentPrompt(item,attachedSkills(item),item.task);
      if(assignment.length>12000)throw Error('Shorten this agent’s task, instructions, or skills before its next run.');
      await scoutQueueJob(thread.id,route,assignment,await agentSnapshot(item,source),null,source.folder || null,promptId);
    }catch(error){
      const latest=assistantConversation(thread.id);
      if(latest)writeAssistantMessage(latest,'assistant',error.message,{replyTo:promptId,agentFailed:true});
      delivered(thread.id,false);
    }
  }
  function delivered(id,ok){
    const thread=assistantConversation(id),agent=chatAgent(id);
    if(!thread || !agent)return;
    const last=thread.content.at(-1);
    briqPreferences.notify('reminders',agent.name+(ok?' finished its scheduled run.':' couldn’t finish its scheduled run.'),undefined,
      ()=>window.showScoutReceipt?window.showScoutReceipt(id,last.id):openScoutHome(id));
  }
  function scheduledDays(){
    try{const days=JSON.parse(workspaceStorage.getItem(scheduleKey) || '{}');return days && typeof days==='object'?days:{};}catch{return {};}
  }
  function dueToday(item,now,days){
    const plan=item.schedule;
    if(!item.task || !plan || plan.paused)return false;
    const weekday=now.getDay();
    if(plan.repeat==='weekdays' && (weekday===0 || weekday===6) || plan.repeat==='weekly' && weekday!==plan.day)return false;
    const [hour,minute]=plan.time.split(':').map(Number);
    const at=new Date(now.getFullYear(),now.getMonth(),now.getDate(),hour,minute).getTime();
    return at<=now.getTime() && at>plan.since && days[item.id]!==localDayKey(now);
  }
  let scheduling=false;
  async function runSchedules(){
    if(scheduling)return;
    scheduling=true;
    const check=async()=>{
      const now=new Date();
      for(const item of savedAgents()){
        // One scheduled run at a time keeps room for the user's own Scout requests.
        if(scoutPending().some(job=>Date.now()-job.at<180000 && assistantConversation(job.thread)?.agentRun==='scheduled'))return;
        const days=scheduledDays();
        if(!dueToday(item,now,days))continue;
        const live=new Set(savedAgents().map(row=>row.id));
        const kept=Object.fromEntries(Object.entries(days).filter(([id])=>live.has(id)));
        workspaceStorage.setItem(scheduleKey,JSON.stringify({...kept,[item.id]:localDayKey(now)}));
        await scheduledRun(item);
      }
    };
    try{
      if(navigator.locks)await navigator.locks.request('briq-agent-schedule',{ifAvailable:true},lock=>lock && check());
      else await check();
    }catch(error){console.warn('Agent schedule unavailable',error.name);}
    finally{scheduling=false;}
  }
  function toggleSchedule(item,items){
    const plan={...item.schedule,paused:!item.schedule.paused};
    if(!plan.paused)plan.since=Date.now();
    agentsStore.saveChanges(items,items.map(row=>row.id===item.id?{...row,schedule:plan}:row));
  }
  function runStatus(thread){
    const reply=thread.content.find(message=>message.role==='assistant');
    if(scoutPending().some(job=>job.thread===thread.id) || contexts().some(owner=>owner.liveScoutRequests?.().some(r=>r.thread===thread.id)))return 'Running';
    if(!reply)return 'Stopped';
    if(reply.agentFailed || reply.retryable)return 'Needs attention';
    return reply.proposal?'Ready for review':'Finished';
  }
  async function removeAgent(item,items=savedAgents()){
    const chats=agentChats(item);
    const message='Delete agent “'+item.name+'”?'+(chats.length?' Its chats will stay and continue with Scout.':'');
    if(!await workspaceConfirm(message,'Delete'))return;
    if(!agentsStore.saveChanges(items,items.filter(row=>row.id!==item.id)))return;
    for(const chat of chats)workspaceStorage.removeItem(scoutAgentRefKey(chat.id));
    refreshAssistantContext();
    workspaceTools.go('agents');
  }
  function workflow(existing){
    const before=store.read();
    if(existing && !before.some(row=>row.id===existing.id && row.prompt===existing.prompt && row.name===existing.name && row.skill===existing.skill))return workspaceAlert('This workflow changed. Reopen it to edit the latest version.');
    toolDialog(existing?'Edit workflow':'New workflow',existing?'Save changes':'Create workflow',form=>{
      const name=textField(form,'Name',existing?.name,120);
      const prompt=textField(form,'Scout prompt',existing?.prompt,4000,true);
      const skill=field('Skill','select','',form);
      skill.add(new Option('No skill',''));
      for(const item of scoutSkills())skill.add(new Option(item.name,item.id));
      skill.value=existing?.skill || '';
      return ()=>({id:existing?.id || crypto.randomUUID(),name:name.value.trim(),prompt:prompt.value.trim(),skill:skill.value});
    },item=>{
      if(!item.name || !item.prompt)throw Error('Enter a name and a prompt.');
      if(!store.saveChanges(before,existing?before.map(row=>row.id===item.id?item:row):[...before,item]))return false;
      workspaceTools.go();
    });
  }
  async function run(item){
    const skill=item.skill && scoutSkills().find(s=>s.id===item.skill);
    if(item.skill && !skill)return workspaceAlert('This skill was removed. Edit the workflow before running it.');
    if(!await workspaceConfirm(['Run “'+item.name+'” in a new Scout chat?',item.prompt,skill && 'Skill · '+skill.name].filter(Boolean).join('\n\n'),'Run workflow'))return;
    openScoutHome();
    if(skill)selectChatSkill(assistantThreadId,skill.id,true);
    $('assistant-prompt').value=item.prompt;
    await sendAssistantMessage(item.prompt);
  }
  function skillEditor(existing){
    toolDialog(existing?'Edit skill':'New skill',existing?'Save changes':'Create skill',form=>{
      const name=textField(form,'Name',existing?.name,80);
      const text=textField(form,'Instructions',existing?.instructions,4000,true);
      return ()=>[name.value.trim(),text.value.trim()];
    },([name,text])=>{
      saveScoutSkill(existing,name,text);
      workspaceTools.go('skills');
    });
  }
  function triggerEditor(existing){
    toolDialog(existing?'Edit trigger':'New trigger',existing?'Save changes':'Create trigger',form=>{
      const text=textField(form,'Reminder',existing?.message,140);
      const when=field('Trigger','select','',form);
      when.add(new Option('Daily','daily'));
      when.add(new Option('When Briq opens','startup'));
      when.value=existing?.trigger || 'daily';
      const time=field('Local time','input',existing?.time || '09:00',form);
      time.type='time';
      when.onchange=()=>{time.parentElement.hidden=when.value!=='daily';time.required=when.value==='daily';};
      when.onchange();
      form.append(element('p','Reminders run on this device while Briq is open.'));
      return ()=>[text.value.trim(),when.value,time.value];
    },values=>{
      briqPreferences.saveRule(existing,...values);
      workspaceTools.go('triggers');
    });
  }
  function memoryEditor(){
    toolDialog('New memory','Save memory',form=>{
      const text=textField(form,'Memory','',500,true);
      form.append(element('p','Scout uses this across chats when memory is enabled.'));
      return ()=>text.value.trim();
    },text=>{
      const rows=scoutMemories();
      if(!text || rows.length>=100)throw Error('Enter a memory and keep up to 100 entries.');
      if(rows.some(r=>r.text===text && !r.project))throw Error('This memory is already saved.');
      workspaceStorage.setItem(scoutMemoryKey,JSON.stringify([...rows,{text,project:null,at:Date.now()}]));
      workspaceTools.go('memory');
    });
  }
  function renderAgent(page,id){
    const {heading,empty,action,toolRow}=workspaceTools;
    const items=savedAgents();
    const item=items.find(row=>row.id===id);
    if(!item)return empty(page,'agents','Agent unavailable','This agent may have been removed.',action('All agents',()=>workspaceTools.go('agents')));
    heading(page,item.name,...(item.task?[action('Run',()=>runAgent(item),'play')]:[]),action('Chat',()=>chatWithAgent(item),'composeChat'),
      action('Edit',()=>agentEditor(item),'draft'),action('Delete',()=>removeAgent(item,items),'trash'));
    if(item.description)page.append(element('p',item.description,'tool-domain'));
    const chats=agentChats(item);
    if(item.task){
      const task=element('section','','tool-related');
      const plan=item.schedule;
      heading(task,'Task',...(plan?[action(plan.paused?'Resume schedule':'Pause schedule',()=>toggleSchedule(item,items),'scheduledMail')]:[]));
      task.append(element('p',item.task,'tool-notes'));
      let source;
      try{source=agentSource(item).label;}catch{source='Unavailable folder';}
      const when=!plan?'Runs only when you choose Run.':plan.paused?'Schedule paused · '+scheduleLabel(plan):scheduleLabel(plan)+' while Briq is open. Scheduled results are drafts for you to review.';
      task.append(element('p',(item.source?'Reads from '+source+'. ':'Doesn’t read workspace files. ')+when));
      page.append(task);
      const runs=chats.filter(chat=>chat.agentRun);
      const history=element('section','','tool-related');
      heading(history,'Runs');
      if(!runs.length)history.append(element('p','No runs yet.'));
      for(const run of runs.slice(0,20)){
        const reply=run.content.find(message=>message.role==='assistant');
        const status=runStatus(run);
        const detail=[status,run.agentRun==='scheduled'?'Scheduled':'Manual',stamp(run.content[0]?.at || run.updated)].join(' · ');
        const row=toolRow(history,'activity',reply && status!=='Running'?reply.text.replace(/\s+/g,' ').slice(0,120):item.task.slice(0,120),detail,()=>openScoutHome(run.id));
        row.dataset.agentRun=run.id;
      }
      page.append(history);
    }
    const instructions=element('section','','tool-related');
    heading(instructions,'Instructions');
    instructions.append(element('p',item.instructions,'tool-notes'));
    page.append(instructions);
    const skills=element('section','','tool-related');
    heading(skills,'Skills');
    const attached=attachedSkills(item);
    if(!attached.length)skills.append(element('p',item.skills.length?'The skills saved with this agent are no longer available.':'No skills attached.'));
    for(const skill of attached)toolRow(skills,'skill',skill.name,skill.instructions,()=>workspaceTools.go('skills'));
    page.append(skills);
    const conversations=item.task?chats.filter(chat=>!chat.agentRun):chats;
    if(conversations.length){
      const recent=element('section','','tool-related');
      heading(recent,'Chats');
      for(const chat of conversations.slice(0,20))toolRow(recent,'message',chat.name || 'Chat',stamp(chat.updated),()=>openScoutHome(chat.id));
      page.append(recent);
    }
  }
  function render(page,section,id){
    if(section==='agent')return renderAgent(page,id);
    const {heading,empty,action,toolRow}=workspaceTools;
    const [,title,icon]=sections.find(([key])=>key===section);
    const create=choices.find(row=>row[3]===section);
    const controls=create?[action('New '+create[0].toLowerCase(),create[2],'plus')]:[];
    const enabled=workspacePreference('assistantMemory')==='true';
    if(section==='memory')controls.push(action(enabled?'Disable memory':'Enable memory',()=>{
      setWorkspacePreference('assistantMemory',String(!enabled));
      change('synchronous.assistantMemory');
    },'brain'));
    heading(page,title,...controls);
    const hint=text=>page.append(element('p',text,'tool-domain'));
    const list=element('div','','tool-rows');
    const row=(...args)=>toolRow(list,icon,...args);
    let description;
    if(section==='agents'){
      workspaceTools.toolRow(list,'scout','Scout','Briq’s workspace assistant',()=>openScoutHome());
      const items=savedAgents();
      for(const item of items){
        toolRow(list,'agents',item.name,agentSummary(item),()=>workspaceTools.go('agent',item.id),
          item.task?action('Run',()=>runAgent(item),'play'):action('Chat',()=>chatWithAgent(item),'composeChat'));
      }
    }else if(!section){
      description='Save a prompt to run in a new Scout chat.';
      const items=store.read();
      for(const item of items){
        row(item.name,item.prompt,()=>workflow(item),action('Run',()=>run(item),'play'),action('Delete',async()=>{
          if(await workspaceConfirm('Delete workflow “'+item.name+'”?','Delete'))store.saveChanges(items,items.filter(r=>r.id!==item.id));
        },'trash'));
      }
    }else if(section==='skills'){
      description='Save instructions to reuse in Scout chats and workflows.';
      for(const item of scoutSkills()){
        row(item.name,item.instructions,()=>skillEditor(item),action('Edit',()=>skillEditor(item),'edit'),action('Delete',async()=>{
          if(!await workspaceConfirm('Delete “'+item.name+'” from your skills and chats?','Delete skill'))return;
          workspaceStorage.setItem(scoutSkillsKey,JSON.stringify(scoutSkills().filter(r=>r.id!==item.id)));
          refreshAssistantContext();
          change(scoutSkillsKey);
        },'trash'));
      }
    }else if(section==='triggers'){
      description='Create a daily reminder or show one when Briq opens.';
      if(briqPreferences.get('reminders')===false)hint('Reminders are off in Settings → Notifications.');
      for(const rule of briqPreferences.get('rules') || []){
        row(rule.message,(rule.trigger==='daily'?'Daily · '+rule.time:'When Briq opens')+(rule.enabled?'':' · Paused'),
          ()=>triggerEditor(rule),action(rule.enabled?'Pause':'Resume',()=>briqPreferences.changeRule(rule.id)),
          action('Remove',()=>briqPreferences.changeRule(rule.id,true),'trash'));
      }
    }else if(section==='memory'){
      description='Save details that Scout can use in future chats.';
      if(!enabled)hint('Memory is off. Saved memories will stay here until you enable it or remove them.');
      for(const item of scoutMemories()){
        const label=scoutMemoryLabel(item);
        const entry=row(item.text,label,null,action('Forget',async()=>{
          if(!await workspaceConfirm('Forget “'+item.text+'”?','Forget'))return;
          const keep=scoutMemories().filter(r=>r.at!==item.at || r.project!==item.project || r.text!==item.text);
          workspaceStorage.setItem(scoutMemoryKey,JSON.stringify(keep));
          change(scoutMemoryKey);
        },'trash'));
        entry.classList.add('agent-memory');
      }
    }else{
      const active=section==='active-runs';
      description=active?'Scout requests and background tasks appear here while running.':'Scout replies appear here with links to their chats.';
      const threads=new Map(files.filter(f=>f.assistantChat && !f.trash).map(f=>[f.id,f]));
      const entries=[];
      if(active){
        const requests=contexts().flatMap(owner=>owner.liveScoutRequests?.() || []);
        for(const job of [...scoutPending(),...requests]){
          const thread=threads.get(job.thread);
          if(!thread || entries.some(e=>e.id===job.thread && e.message===job.promptId))continue;
          const prompt=thread.content.find(m=>m.id===job.promptId);
          entries.push({id:thread.id,message:job.promptId,label:thread.name,at:prompt?.at || job.at,
            status:job.live?'Taking notes':job.id?job.phase||'Background task':'Running'});
        }
      }else{
        for(const thread of threads.values()){
          for(const m of thread.content){
            if(m.role==='assistant')entries.push({id:thread.id,message:m.id,label:thread.name,at:m.at || thread.updated,
              status:m.retryable?'Needs attention':m.scoutJob?'Background reply':'Scout reply'});
          }
        }
      }
      for(const entry of entries.sort((a,b)=>b.at-a.at).slice(0,100)){
        row(entry.label,entry.status+' · '+stamp(entry.at),()=>{
          openScoutHome(entry.id);
          if(entry.message)scoutFocusReceipt(entry.id,entry.message);
        });
      }
    }
    if(!list.childElementCount && !section)list.append(emptyPanel('workflow','No workflows yet','Create a workflow to run a saved prompt in Scout.'));
    else if(!list.childElementCount && section==='skills')list.append(emptyPanel('skill','No skills yet','Add a skill to use it in your workspace.'));
    else if(!list.childElementCount)empty(list,icon,section==='memory'?'No saved memories':'No '+title.toLowerCase(),description);
    page.append(list);
  }
  if(window===top)addEventListener('load',()=>{
    setTimeout(runSchedules,2000);
    setInterval(runSchedules,30000);
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)void runSchedules();});
  });
  return {tool,render,observes,runsChanged,overview,delivered,runSchedules,
    directory,scheduleExceptions,createReviewedAgent,
    openSkill(item){navigate('Agents',null,null,null,{section:'skills'});skillEditor(item);},
    openWorkflow(item){navigate('Agents');workflow(item);}
  };
})();

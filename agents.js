// Each Briq tab owns its foreground requests. Keep only the existing chat
// history and pending job receipts on disk.
function liveScoutRequests(){
  return [...assistantRequests.values()].map(r=>({thread:r.thread.id,promptId:r.promptId,at:r.thread.updated}));
}

const agentTools=(()=>{
  const store=toolRecords('agentWorkflows');
  const agentsStore=toolRecords('agents');
  const sections=[
    ['','Agents','agents'],['automations','Automations','scheduledMail'],['skills','Skills','skill'],
    ['memory','Memory','brain'],['logs','Logs','libraryList']
  ];
  const choices=[
    ['Agent','agents',()=>agentEditor(),''],['Skill','skill',()=>skillEditor(),'skills'],
    ['Reminder','scheduledMail',()=>triggerEditor(),'automations'],['Memory','brain',()=>memoryEditor(),'memory']
  ];
  const tool={icon:'agents',detail:'agent',store,sections,createMenu:()=>choices.map(row=>row.slice(0,3)),
    aliases:{agents:'',workflows:'',triggers:'automations','active-runs':'logs'}};
  const observes=key=>[agentsStore.key,scoutSkillsKey,scoutMemoryKey,scoutPendingKey,'synchronous.assistantMemory'].includes(key) ||
    key?.startsWith('briq.preferences.') || key==='scout-runs' && ['logs','agent','automations'].includes(workspaceTools.selection('Agents').section);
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
  const validTrigger=plan=>plan===undefined || plan && Object.hasOwn(agentAutomation.triggers,plan.event) && Number.isFinite(plan.since);
  function savedAgents(){
    const rows=agentsStore.read();
    if(rows.some(row=>typeof row?.id!=='string' || typeof row?.name!=='string' || typeof row?.description!=='string' ||
      typeof row?.instructions!=='string' || !Array.isArray(row?.skills) || row.skills.some(id=>typeof id!=='string') ||
      (row.task!==undefined && typeof row.task!=='string') || (row.source!==undefined && typeof row.source!=='string') ||
      (row.access!==undefined && (!Array.isArray(row.access) || row.access.some(key=>!Object.hasOwn(agentAutomation.access,key)))) ||
      !validSchedule(row.schedule) || !validTrigger(row.trigger)))
      throw Error('Could not read the saved agents.');
    return rows;
  }
  function scheduleLabel(plan){
    const [hour,minute]=plan.time.split(':').map(Number);
    const time=new Date(2000,0,1,hour,minute).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
    const when=plan.repeat==='weekly'?'Every '+weekdays[plan.day]:plan.repeat==='weekdays'?'Weekdays':'Every day';
    return when+' at '+time;
  }
  const automation=item=>item.schedule || item.trigger;
  const automationLabel=item=>item.schedule?scheduleLabel(item.schedule):item.trigger?agentAutomation.triggers[item.trigger.event]:'';
  function agentSummary(item){
    const summary=item.description || item.task || item.instructions;
    const plan=item.task && automation(item);
    return plan?(plan.paused?'Paused':automationLabel(item))+' · '+summary:summary;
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
  const templates=[
    {id:'daily',name:'Daily brief',icon:'calendar',description:'A short plan for the day ahead.',
      instructions:'Be brief and practical. Lead with what needs attention today. Name owners and due dates when they are known.',
      task:'Brief me on today: my meetings, overdue and due-soon tasks, and the three things I should focus on.',when:'weekdays',time:'08:30'},
    {id:'weekly',name:'Weekly review',icon:'chart',description:'What moved this week and what comes next.',
      instructions:'Write a clear weekly review with sections for progress, risks, and next steps. Compare with the previous review when there is one.',
      task:'Review this week across my workspace. Summarize progress, flag risks, and list priorities for next week.',when:'weekly',day:5,time:'16:00'},
    {id:'meeting',name:'Meeting follow-up',icon:'video',description:'Recaps a meeting and proposes follow-up tasks.',
      instructions:'Use only what the meeting notes say. Separate decisions from open questions and assign owners only when stated.',
      task:'Recap the meeting that just ended and propose follow-up tasks for the action items.',when:'meeting_ended'},
    {id:'overdue',name:'Overdue task check',icon:'form',description:'Suggests what to do when a task slips.',
      instructions:'Be direct. For each overdue task, suggest whether to do it now, reschedule it, or hand it off.',
      task:'Review the newly overdue tasks and suggest the next step for each one.',when:'task_overdue'},
    {id:'inbox',name:'Inbox digest',icon:'mail',description:'Highlights the email that needs a reply.',
      instructions:'Group email by urgency. Skip newsletters and notifications unless they need action.',
      task:'Summarize my recent email and list the messages that need a reply.',when:'daily',time:'09:00',access:['mail']},
    {id:'writer',name:'Writing partner',icon:'draft',description:'Helps draft and tighten documents.',
      instructions:'Write in plain, specific language. Keep my voice, cut filler, and explain major changes in one sentence.',task:''}
  ];
  async function draftInstructions({name,description,instructions,task}){
    const {model,reasoningEffort}=await agentRoute({task:'Write agent instructions'});
    if(model==='local')throw Error('Choose a connected model in Settings → Chat to get writing help.');
    const request='Write instructions for a custom assistant in an office workspace. Describe its role, tone, and how it should approach requests in 3 to 6 sentences of plain text. Return only the instructions.\n\n'+
      JSON.stringify({name,description,task,currentInstructions:instructions});
    const response=await fetch(scoutEndpoint(),{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(45000),
      body:JSON.stringify({model,reasoningEffort,suiteAgent:false,allowActions:false,allowRead:false,allowFileEdit:false,
        messages:[{role:'user',content:request.slice(0,12000)}],context:'',connectedApps:[]})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok || !result.text)throw Error(result.error || 'Couldn’t write instructions. Try again.');
    return String(result.text).trim().slice(0,4000);
  }
  function agentEditor(existing,preset){
    const before=savedAgents();
    if(existing && !before.some(row=>JSON.stringify(row)===JSON.stringify(existing)))
      return workspaceAlert('This agent changed. Reopen it to edit the latest version.');
    toolDialog(existing?'Edit agent':'New agent',existing?'Save changes':'Create agent',form=>{
      form.classList.add('agent-form');
      let template;
      if(!existing){
        template=field('Start from','select','',form);
        template.add(new Option('Blank agent',''));
        for(const item of templates)template.add(new Option(item.name,item.id));
      }
      const name=textField(form,'Name',existing?.name || preset?.name,80);
      const description=field('Description','input',existing?.description || '',form);
      description.maxLength=160;
      const instructions=textField(form,'Instructions',existing?.instructions || preset?.instructions,4000,true);
      instructions.rows=3;
      instructions.placeholder='How this agent should work';
      const help=element('div','','agent-help');
      const helpStatus=element('span');
      helpStatus.setAttribute('role','status');
      let undo;
      const writer=button('Write with AI',async()=>{
        if(undo!==undefined){instructions.value=undo;undo=undefined;labelWriter();helpStatus.textContent='';return;}
        const input={name:name.value.trim(),description:description.value.trim(),instructions:instructions.value.trim(),task:task.value.trim()};
        if(!Object.values(input).some(Boolean)){helpStatus.textContent='Add a name or description first.';return;}
        writer.disabled=true;helpStatus.textContent='Writing…';
        try{
          const draft=await draftInstructions(input);
          undo=instructions.value;instructions.value=draft;helpStatus.textContent='';
        }catch(error){helpStatus.textContent=error.message;}
        finally{writer.disabled=false;labelWriter();}
      },'agent-help-button');
      const labelWriter=()=>{writer.textContent=undo!==undefined?'Undo':instructions.value.trim()?'Improve with AI':'Write with AI';};
      instructions.addEventListener('input',()=>{undo=undefined;labelWriter();});
      labelWriter();
      help.append(writer,helpStatus);
      form.append(help);
      const task=field('Task','textarea',existing?.task || preset?.task || '',form);
      task.maxLength=3000;
      task.rows=3;
      task.placeholder='Optional. A job this agent can run, like “Summarize my overdue tasks.”';
      const source=field('Reads from','select','',form);
      source.add(new Option('Entire workspace','workspace'));
      for(const folder of files.filter(isScoutWorkspace).sort((a,b)=>a.name.localeCompare(b.name)))source.add(new Option(folder.name,folder.id));
      source.add(new Option('No workspace files',''));
      source.value=existing?.task?existing.source || '':'workspace';
      if(source.selectedIndex<0)source.value='workspace';
      const plan=existing?.schedule,event=existing?.trigger;
      const repeat=field('Schedule','select','',form);
      repeat.add(new Option('Only when I run it',''));
      const timed=element('optgroup');timed.label='On a schedule';
      for(const [key,label] of Object.entries(repeats))timed.append(new Option(label,key));
      const events=element('optgroup');events.label='When something happens';
      for(const [key,label] of Object.entries(agentAutomation.triggers))events.append(new Option(label,key));
      repeat.append(timed,events);
      repeat.value=plan?.repeat || event?.event || '';
      const day=field('Day','select','',form);
      weekdays.forEach((label,index)=>day.add(new Option(label,String(index))));
      day.value=String(plan?.day ?? 1);
      const time=field('Local time','input',plan?.time || '09:00',form);
      time.type='time';
      const access=toolChecklist(form,'Also read',Object.entries(agentAutomation.access).map(([id,name])=>({id,name})),existing?.access || []);
      const accessGroup=form.lastElementChild;
      const background=element('input');
      background.type='checkbox';
      background.checked=existing && automation(existing)?Boolean(existing.background):true;
      const backgroundLabel=element('label','','setting agent-background');
      backgroundLabel.append(background,element('span','Run when Briq is closed'));
      form.append(backgroundLabel);
      const note=element('p','','agent-note');
      form.append(note);
      const sync=()=>{
        const hasTask=Boolean(task.value.trim());
        source.parentElement.hidden=repeat.parentElement.hidden=!hasTask;
        const automated=hasTask && Boolean(repeat.value);
        const scheduled=automated && Object.hasOwn(repeats,repeat.value);
        day.parentElement.hidden=!scheduled || repeat.value!=='weekly';
        time.parentElement.hidden=!scheduled;
        time.required=scheduled;
        accessGroup.hidden=backgroundLabel.hidden=note.hidden=!automated;
        const needed=repeat.value==='mail_received'?'mail':repeat.value==='message_received'?'messages':null;
        for(const box of accessGroup.querySelectorAll('input')){
          box.disabled=box.value===needed;
          if(box.disabled)box.checked=true;
        }
        note.textContent=(background.checked?
          'Briq stores a copy of what this agent can read on its server so it can run while the app is closed. ':
          'This agent runs only while Briq is open. ')+'Results are drafts for you to review, and nothing in your workspace changes on its own.';
      };
      task.oninput=repeat.onchange=background.onchange=sync;
      const apply=item=>{
        name.value=item.name;description.value=item.description;instructions.value=item.instructions;task.value=item.task || '';
        source.value='workspace';repeat.value=item.when || '';day.value=String(item.day ?? 1);time.value=item.time || '09:00';
        for(const box of accessGroup.querySelectorAll('input'))box.checked=Boolean(item.access?.includes(box.value));
        undo=undefined;labelWriter();sync();
      };
      if(template){
        template.onchange=()=>{const item=templates.find(row=>row.id===template.value);if(item)apply(item);};
        if(preset?.id && templates.includes(preset)){template.value=preset.id;apply(preset);}
      }
      sync();
      const skills=scoutSkills();
      const selected=skills.length?toolChecklist(form,'Skills',skills,existing?.skills || preset?.skills || []):()=>existing?.skills || [];
      return ()=>{
        const job=task.value.trim();
        let schedule,trigger;
        if(job && Object.hasOwn(repeats,repeat.value)){
          const next={repeat:repeat.value,time:time.value,day:Number(day.value)};
          const same=plan && plan.repeat===next.repeat && plan.time===next.time && plan.day===next.day;
          schedule=same?plan:{...next,since:Date.now()};
        }else if(job && repeat.value)trigger=event?.event===repeat.value?event:{event:repeat.value,since:Date.now()};
        const automated=schedule || trigger;
        const extra=automated?access():[];
        return {
          id:existing?.id || crypto.randomUUID(),name:name.value.trim(),description:description.value.trim(),
          instructions:instructions.value.trim(),skills:selected(),
          ...(job?{task:job,source:source.value}:{}),...(schedule?{schedule}:{}),...(trigger?{trigger}:{}),
          ...(extra.length?{access:extra}:{}),...(automated && background.checked?{background:true}:{}),
          ...(existing?.memoryReset?{memoryReset:existing.memoryReset}:{}),updated:Date.now()
        };
      };
    },item=>{
      if(!item.name || !item.instructions)throw Error('Enter a name and instructions.');
      if(item.name.toLowerCase()==='scout')throw Error('Scout is already the workspace assistant.');
      if(before.some(row=>row.id!==item.id && row.name.toLowerCase()===item.name.toLowerCase()))throw Error('An agent with this name already exists.');
      if(!existing && before.length>=50)throw Error('Keep up to 50 agents.');
      if(item.schedule && !validSchedule(item.schedule))throw Error('Choose a time for the schedule.');
      if(item.trigger){
        const kind=item.trigger.event;
        if(kind==='meeting_ended' && item.source!=='workspace')throw Error('Meeting triggers need access to the entire workspace.');
        if(/^(task|file)_/.test(kind) && !item.source)throw Error('Choose a workspace or folder for this trigger to watch.');
      }
      if(item.task && chatAgentPrompt(item,attachedSkills(item),item.task).length>12000)throw Error('Shorten the task, instructions, or skills so this agent can run.');
      if(!agentsStore.saveChanges(before,existing?before.map(row=>row.id===item.id?item:row):[...before,item]))return false;
      if(preset?.workflow){
        const rows=store.read();
        store.saveChanges(rows,rows.filter(row=>row.id!==preset.workflow));
      }
      refreshAssistantContext();
      workspaceTools.go('agent',item.id);
      void scoutHost().runAgentSchedules?.();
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
  const runTitle=(item,at=Date.now())=>item.name+' · '+new Date(at).toLocaleDateString(undefined,{month:'short',day:'numeric'});
  async function runAgent(item){
    let source;
    try{source=agentSource(item);}catch(error){return workspaceAlert(error.message);}
    const {model}=await agentRoute(item);
    if(model==='local')return workspaceAlert('Choose a connected model in Settings → Chat to run '+item.name+'.');
    if(!await workspaceConfirm(['Run “'+item.name+'” now?',item.task,'Reads from · '+source.label].join('\n\n'),'Run agent'))return;
    const history=agentAutomation.manualContext(item);
    openScoutHome(null,{agent:item,run:{...source,title:runTitle(item),history}});
    if(chatAgent(assistantThreadId)?.id!==item.id || !assistantAgentRuns.has(assistantThreadId))return;
    $('assistant-prompt').value=item.task;
    await sendAssistantMessage(item.task);
  }
  function overview(folder,items,history=''){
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
    return [lines.join('\n').slice(0,6000),history].filter(Boolean).join('\n\n');
  }
  const agentPrompt=item=>chatAgentPrompt(item,attachedSkills(item),item.task);
  async function scheduledRun(item,event){
    const thread={...create('Chat',runTitle(item)),assistantChat:true,agentRun:event?'event':'scheduled',parent:null,
      ...(event?{agentReason:event.reason}:{})};
    bindChatAgent(thread.id,item);
    const promptId=crypto.randomUUID();
    thread.content=[{id:promptId,role:'user',text:item.task,links:[],at:Date.now(),scopeId:'current',contextLabel:'',attachmentNames:[],sources:[]}];
    if(!save([...files,thread]))return;
    try{
      const source=agentSource(item);
      const route=await agentRoute(item);
      if(route.model==='local')throw Error('Choose a connected model in Settings → Chat so '+item.name+' can run on schedule.');
      const assignment=agentPrompt(item);
      if(assignment.length>12000)throw Error('Shorten this agent’s task, instructions, or skills before its next run.');
      const workspace=event?.workspace || await agentAutomation.snapshot(item,source);
      await scoutQueueJob(thread.id,route,assignment,'',null,source.folder || null,promptId,{workspace,
        memory:agentAutomation.memory(item),changes:agentAutomation.changes(item,workspace),
        reason:event?.reason || 'Scheduled run',timeZone:agentAutomation.zone()});
      agentAutomation.remember(item,workspace);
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
    briqPreferences.notify('reminders',agent.name+(ok?' finished its run.':' couldn’t finish its run.'),undefined,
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
      const hosted=await agentAutomation.syncHosted(savedAgents());
      const now=new Date();
      for(const item of savedAgents()){
        if(hosted.has(item.id) || !item.task)continue;
        // One scheduled run at a time keeps room for the user's own Scout requests.
        if(scoutPending().some(job=>Date.now()-job.at<180000 && ['scheduled','event'].includes(assistantConversation(job.thread)?.agentRun)))return;
        if(item.trigger){
          let event;
          try{event=await agentAutomation.localEvents(item);}catch{continue;}
          if(event)await scheduledRun(item,event);
          continue;
        }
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
    const key=item.schedule?'schedule':'trigger';
    const plan={...item[key],paused:!item[key].paused};
    if(!plan.paused)plan.since=Date.now();
    if(agentsStore.saveChanges(items,items.map(row=>row.id===item.id?{...row,[key]:plan}:row)))void scoutHost().runAgentSchedules?.();
  }
  async function clearMemory(item,items){
    if(!await workspaceConfirm('Clear what “'+item.name+'” remembers from earlier runs? Its run history stays.','Clear memory'))return;
    if(!agentsStore.saveChanges(items,items.map(row=>row.id===item.id?{...row,memoryReset:Date.now()}:row)))return;
    agentAutomation.forget(item);
    void scoutHost().runAgentSchedules?.();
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
    if(!agentAutomation.status(item.id).hosted)agentAutomation.drop(item.id);
    void scoutHost().runAgentSchedules?.();
    refreshAssistantContext();
    workspaceTools.go();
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
    toolDialog(existing?'Edit reminder':'New reminder',existing?'Save changes':'Create reminder',form=>{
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
      workspaceTools.go('automations');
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
  const stepNames={search_files:'Searched files',read_files:'Read files',list_tasks:'Checked tasks',read_calendar:'Checked calendar',
    read_mail:'Read email',read_messages:'Read messages',previous_runs:'Reviewed earlier runs'};
  function renderAgent(page,id){
    const {heading,empty,action,toolRow}=workspaceTools;
    const items=savedAgents();
    const item=items.find(row=>row.id===id);
    if(!item)return empty(page,'agents','Agent unavailable','This agent may have been removed.',action('All agents',()=>workspaceTools.go()));
    heading(page,item.name,...(item.task?[action('Run',()=>runAgent(item),'play')]:[]),action('Chat',()=>chatWithAgent(item),'composeChat'),
      action('Edit',()=>agentEditor(item),'draft'),action('Delete',()=>removeAgent(item,items),'trash'));
    if(item.description)page.append(element('p',item.description,'tool-domain'));
    const chats=agentChats(item);
    if(item.task){
      const task=element('section','','tool-related');
      const plan=automation(item);
      const kind=item.schedule?'schedule':'trigger';
      heading(task,'Task',...(plan?[action((plan.paused?'Resume ':'Pause ')+kind,()=>toggleSchedule(item,items),'scheduledMail')]:[]));
      task.append(element('p',item.task,'tool-notes'));
      let source;
      try{source=agentSource(item).label;}catch{source='Unavailable folder';}
      const status=agentAutomation.status(item.id);
      const where=item.background && !status.error?'even when Briq is closed':'while Briq is open';
      const when=!plan?'Runs only when you choose Run.':plan.paused?'Paused · '+automationLabel(item):automationLabel(item)+', '+where+'. Results are drafts for you to review.';
      const reads=[...(item.source?[source]:[]),...(item.access || []).map(key=>agentAutomation.access[key].toLowerCase())];
      task.append(element('p',(reads.length?'Reads from '+reads.join(', ')+'. ':'Doesn’t read workspace files. ')+when));
      if(plan && !plan.paused && item.background && status.error)task.append(element('p','Background runs are unavailable right now. '+status.error));
      page.append(task);
      const runs=chats.filter(chat=>chat.agentRun);
      const history=element('section','','tool-related');
      const remembered=agentAutomation.memory(item).length;
      heading(history,'Runs',...(remembered?[action('Clear memory',()=>clearMemory(item,items),'brain')]:[]));
      if(!runs.length)history.append(element('p','No runs yet.'));
      else if(remembered)history.append(element('p','Each new run can refer to the last '+remembered+(remembered===1?' result.':' results.')));
      for(const run of runs.slice(0,20)){
        const reply=run.content.find(message=>message.role==='assistant');
        const state=runStatus(run);
        const steps=[...new Set(reply?.agentSteps || [])].map(step=>stepNames[step]).filter(Boolean);
        const detail=[state,{scheduled:'Scheduled',event:'Triggered'}[run.agentRun] || 'Manual',stamp(run.content[0]?.at || run.updated),
          run.agentReason?.split('\n')[0],steps.join(', ')].filter(Boolean).join(' · ');
        const row=toolRow(history,'activity',reply && state!=='Running'?reply.text.replace(/\s+/g,' ').slice(0,120):item.task.slice(0,120),detail,()=>openScoutHome(run.id));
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
  function related(page,title,...controls){
    const block=element('section','','tool-related');
    workspaceTools.heading(block,title,...controls);
    page.append(block);
    return block;
  }
  function convertWorkflow(item){
    agentEditor(null,{workflow:item.id,name:item.name.slice(0,80),instructions:'Carry out the saved task carefully and report what you did.',
      task:item.prompt.slice(0,3000),skills:item.skill?[item.skill]:[]});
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
    if(!section){
      workspaceTools.toolRow(list,'scout','Scout','Briq’s workspace assistant',()=>openScoutHome());
      const items=savedAgents();
      for(const item of items){
        toolRow(list,'agents',item.name,agentSummary(item),()=>workspaceTools.go('agent',item.id),
          item.task?action('Run',()=>runAgent(item),'play'):action('Chat',()=>chatWithAgent(item),'composeChat'));
      }
      page.append(list);
      const workflows=store.read();
      if(workflows.length){
        const block=related(page,'Saved workflows');
        block.append(element('p','Saved Scout prompts. Turn one into an agent to schedule it.'));
        for(const item of workflows)toolRow(block,'workflow',item.name,item.prompt,()=>workflow(item),
          action('Run',()=>run(item),'play'),action('Make agent',()=>convertWorkflow(item),'agents'),action('Delete',async()=>{
            if(await workspaceConfirm('Delete workflow “'+item.name+'”?','Delete'))store.saveChanges(workflows,workflows.filter(r=>r.id!==item.id));
          },'trash'));
      }
      const starters=related(page,'Start from a template');
      const grid=element('div','','agent-templates');
      for(const item of templates){
        const card=button('',()=>agentEditor(null,item),'agent-template');
        card.ariaLabel=item.name+' template';
        const text=element('span');
        text.append(element('strong',item.name),element('small',item.description));
        card.append(outlineIcon(item.icon),text);
        grid.append(card);
      }
      starters.append(grid);
      return;
    }else if(section==='skills'){
      description='Save instructions to reuse in Scout chats and agents.';
      for(const item of scoutSkills()){
        row(item.name,item.instructions,()=>skillEditor(item),action('Edit',()=>skillEditor(item),'edit'),action('Delete',async()=>{
          if(!await workspaceConfirm('Delete “'+item.name+'” from your skills and chats?','Delete skill'))return;
          workspaceStorage.setItem(scoutSkillsKey,JSON.stringify(scoutSkills().filter(r=>r.id!==item.id)));
          refreshAssistantContext();
          change(scoutSkillsKey);
        },'trash'));
      }
    }else if(section==='automations'){
      description='Give an agent a schedule or trigger, or add a reminder.';
      if(briqPreferences.get('reminders')===false)hint('Reminders are off in Settings → Notifications.');
      const items=savedAgents();
      for(const item of items){
        const plan=item.task && automation(item);
        if(!plan)continue;
        toolRow(list,'agents',item.name,automationLabel(item)+(plan.paused?' · Paused':''),()=>workspaceTools.go('agent',item.id),
          action(plan.paused?'Resume':'Pause',()=>toggleSchedule(item,items)));
      }
      for(const rule of briqPreferences.get('rules') || []){
        row(rule.message,'Reminder · '+(rule.trigger==='daily'?'Daily · '+rule.time:'When Briq opens')+(rule.enabled?'':' · Paused'),
          ()=>triggerEditor(rule),action(rule.enabled?'Pause':'Resume',()=>briqPreferences.changeRule(rule.id)),
          action('Remove',()=>briqPreferences.changeRule(rule.id,true),'trash'));
      }
    }else if(section==='memory'){
      description='Save details that Scout can use in future chats.';
      if(!enabled)hint('Memory is off. Saved memories will stay here until you enable it or remove them.');
      for(const item of scoutMemories()){
        const label=item.project?scoutStoredFile(item.project)?.name || 'Folder':'All chats';
        const entry=row(item.text,label,null,action('Forget',async()=>{
          if(!await workspaceConfirm('Forget “'+item.text+'”?','Forget'))return;
          const keep=scoutMemories().filter(r=>r.at!==item.at || r.project!==item.project || r.text!==item.text);
          workspaceStorage.setItem(scoutMemoryKey,JSON.stringify(keep));
          change(scoutMemoryKey);
        },'trash'));
        entry.classList.add('agent-memory');
      }
    }else{
      description='Scout replies and agent runs appear here with links to their chats.';
      const threads=new Map(files.filter(f=>f.assistantChat && !f.trash).map(f=>[f.id,f]));
      const active=[],entries=[];
      const requests=contexts().flatMap(owner=>owner.liveScoutRequests?.() || []);
      for(const job of [...scoutPending(),...requests]){
        const thread=threads.get(job.thread);
        if(!thread || active.some(e=>e.id===job.thread && e.message===job.promptId))continue;
        const prompt=thread.content.find(m=>m.id===job.promptId);
        active.push({id:job.thread,message:job.promptId,label:thread.name,at:prompt?.at || job.at,
          status:job.live?'Taking notes':job.id?'Background task':'Running'});
      }
      for(const thread of threads.values()){
        const agent=chatAgent(thread.id);
        for(const m of thread.content){
          if(m.role==='assistant')entries.push({id:thread.id,message:m.id,label:thread.name,at:m.at || thread.updated,
            status:m.retryable || m.agentFailed?'Needs attention':agent?agent.name+' reply':m.scoutJob?'Background reply':'Scout reply'});
        }
      }
      const open=entry=>()=>{
        openScoutHome(entry.id);
        if(entry.message)scoutFocusReceipt(entry.id,entry.message);
      };
      if(active.length){
        const block=related(page,'Active runs');
        for(const entry of active.sort((a,b)=>b.at-a.at))toolRow(block,'activity',entry.label,entry.status+' · '+stamp(entry.at),open(entry));
      }
      for(const entry of entries.sort((a,b)=>b.at-a.at).slice(0,100))row(entry.label,entry.status+' · '+stamp(entry.at),open(entry));
    }
    if(!list.childElementCount && section==='skills')list.append(emptyPanel('skill','No skills yet','Add a skill to use it in your workspace.'));
    else if(!list.childElementCount)empty(list,icon,section==='memory'?'No saved memories':'No '+title.toLowerCase(),description);
    page.append(list);
  }
  if(window===top){
    window.runAgentSchedules=runSchedules;
    addEventListener('load',()=>{
      setTimeout(runSchedules,2000);
      setInterval(runSchedules,30000);
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)void runSchedules();});
    });
  }
  return {tool,render,observes,runsChanged,overview,delivered,runSchedules,source:agentSource,route:agentRoute,prompt:agentPrompt,runTitle,
    find:id=>savedAgents().find(item=>item.id===id),lastDay:id=>scheduledDays()[id] || null,
    openSkill(item){navigate('Agents',null,null,null,{section:'skills'});skillEditor(item);},
    openWorkflow(item){navigate('Agents');workflow(item);}
  };
})();

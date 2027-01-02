// Each Briq tab owns its foreground requests. Keep only the existing chat
// history and pending job receipts on disk.
function stopBotRequest(id,prompt){
  const request=assistantRequests.get(id);
  if(!request || request.committing || request.promptId!==prompt)return false;
  request.botStop=true;
  request.abort();
  return true;
}
function liveScoutRequests(){
  return [...assistantRequests.values(),...assistantHeldReviews.values()].map(r=>({
    thread:r.thread.id,promptId:r.promptId,at:r.thread.updated,execution:'foreground',usage:r.agentUsage,retries:r.agentRetries,origin:r.submission?.voice?'voice':'text',
    phase:r.review || assistantHeldReviews.has(r.promptId) || r.run?.review?'Waiting for approval':
      r.run?.waiter?'Paused':r.committing?'Saving':r.run?.plan?.remaining[0] || r.progress || 'Working',stepCount:r.run?.done.length || 0,planned:!!r.run
  }));
}

const agentTools=(()=>{
  const store=toolRecords('agentWorkflows');
  const agentsStore=toolRecords('agents');
  const templateStore=toolRecords('agentTemplates');
  const bin=toolRecords('agentBin');
  const cleanupKey='synchronous.botCleanupSince';
  const hiddenKey='synchronous.automationSuggestionsHidden';
  const sections=[
    ['','Agents','agents'],['automations','Automations','scheduledMail'],['triggers','Triggers','activity'],['skills','Skills','skill'],
    ['memory','Memory','brain'],['logs','Logs','libraryList'],
    ['templates','Templates','libraryGrid',true],['archived','Archived','archive'],['trash','Trash','trash']
  ];
  const choices=[
    ['Agent','agents',()=>agentEditor(),''],['Skill','skill',()=>skillEditor(),'skills'],
    ['Reminder','scheduledMail',()=>triggerEditor(),'automations'],['Memory','brain',()=>memoryEditor(),'memory']
  ];
  const tool={icon:'agents',detail:'agent',details:sections.map(([key])=>key).filter(Boolean),store,sections,createMenu:()=>choices.map(row=>row.slice(0,3)),
    aliases:{agents:'',workflows:'','active-runs':'logs'}};
  const observes=key=>[agentsStore.key,bin.key,templateStore.key,scoutSkillsKey,scoutMemoryKey,scoutPendingKey,'synchronous.assistantMemory'].includes(key) ||
    key?.startsWith('briq.preferences.') || key===hiddenKey || key==='scout-runs' && ['logs','agent','automations','triggers'].includes(workspaceTools.selection('Agents').section);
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
  const repeats={daily:'Daily',once:'Once',weekdays:'Weekdays',weekly:'Weekly',monthly:'Monthly',custom:'Custom days'};
  const weekdays=['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const scheduleKey='synchronous.agentSchedule.v1';
  function singleDate(date,time,since){
    const at=new Date(date+'T'+time).getTime(),zone=agentAutomation.zone();
    if(!Number.isFinite(at) || agentEvents.localClock(zone,at).stamp!==date+'T'+time || at<=since)
      throw Error('Choose a valid future date and local time.');
    return {date,at,zone};
  }
  const validSchedule=plan=>plan===undefined || plan && Object.hasOwn(repeats,plan.repeat) && /^([01]\d|2[0-3]):[0-5]\d$/.test(plan.time) &&
    Number.isInteger(plan.day) && plan.day>=0 && plan.day<=6 && Number.isFinite(plan.since) && (plan.repeat!=='once' || (Number.isFinite(plan.at) && plan.at>plan.since && typeof plan.date==='string'));
  const validTrigger=plan=>plan===undefined || plan && Object.hasOwn(agentAutomation.triggers,plan.event) && Number.isFinite(plan.since) &&
    (plan.match===undefined || typeof plan.match==='string');
  function savedAgents(includeInactive=false){
    const rows=agentsStore.read();
    if(rows.some(row=>typeof row?.id!=='string' || typeof row?.name!=='string' || typeof row?.description!=='string' ||
      typeof row?.instructions!=='string' || !Array.isArray(row?.skills) || row.skills.some(id=>typeof id!=='string') ||
      (row.task!==undefined && typeof row.task!=='string') || (row.source!==undefined && typeof row.source!=='string') ||
      (row.access!==undefined && (!Array.isArray(row.access) || row.access.some(key=>!Object.hasOwn(agentAutomation.access,key)))) ||
      (row.apps!==undefined && (!Array.isArray(row.apps) || row.apps.some(app=>typeof app?.id!=='string' || typeof app.name!=='string'))) ||
      (row.quiet!==undefined && typeof row.quiet!=='boolean') || (row.template!==undefined && typeof row.template!=='string') ||
      !validSchedule(row.schedule) || !validTrigger(row.trigger)))
      throw Error('Could not read the saved agents.');
    return includeInactive?rows:rows.filter(item=>!item.agentState);
  }
  function scheduleTime(value){
    const [hour,minute]=value.split(':').map(Number);
    return new Date(2000,0,1,hour,minute).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
  }
  function scheduleLabel(plan){
    const time=scheduleTime(plan.time);
    if(plan.repeat==='once')return plan.date+' at '+time+' '+plan.zone;
    const when=plan.repeat==='monthly'?'Monthly on day '+plan.monthDay:plan.repeat==='custom'?plan.days.map(n=>weekdays[n].slice(0,3)).join(', '):plan.repeat==='weekly'?'Every '+weekdays[plan.day]:plan.repeat==='weekdays'?'Weekdays':'Every day';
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
  // Presets have stable chat identities but never register as scheduled jobs.
  // Alternate color families, including across the end of the cycle.
  const botColors=[
    {body:'9BC7FF',eyes:'102E56'},
    {body:'FFC995',eyes:'563210'},
    {body:'BBADFF',eyes:'1C1056'},
    {body:'CDEB92',eyes:'384D0F'},
    {body:'FFA7D5',eyes:'561034'},
    {body:'83E0D2',eyes:'0E4940'},
    {body:'EAC3FF',eyes:'40115A'},
    {body:'FFE99F',eyes:'514210'},
    {body:'B1EFFF',eyes:'104451'},
    {body:'FFACA2',eyes:'561710'},
    {body:'C3CBDA',eyes:'293956'},
    {body:'ACFAD0',eyes:'0F4D2C'}
  ];
  const presets=[
    ['executive','Executive assistant','Coordinate your calendar, inbox and priorities.',
      'Plan my day from my meetings, email and open tasks. Identify conflicts and propose a realistic order.',
      'Rank commitments by deadline and impact, cite the relevant threads and flag scheduling conflicts. Draft changes for review.', ['mail','calendar']],
    ['research','Research analyst','Compare sources and prepare cited reports.',
      'Research a topic using multiple sources and report the evidence with links.',
      'Break the question into claims, compare independent primary sources and dates, link each material claim and explain conflicting evidence.',[],true],
    ['data','Data analyst','Find trends in files and build charts.',
      'Analyze my latest relevant spreadsheet or dataset. Summarize trends and chart the most useful comparison.',
      'Inspect headers, units, dates and missing values first. Show reproducible calculations, label chart axes and cite source files. Request the dataset if unavailable.'],
    ['project','Project manager','Track milestones, owners and blockers.',
      'Review open projects and tasks. Identify milestones at risk, blockers and next steps by owner.',
      'Compare dependencies and deadlines to actual status. Separate confirmed owners from suggestions and propose task updates for review.'],
    ['finance','Finance analyst','Review expenses, budgets and cash flow.',
      'Compare actuals with my latest budget and prepare a cash flow outlook using the available records.',
      'Reconcile totals by period and currency. Separate transfers, income and expenses. Show variance calculations, assumptions and missing inputs.'],
    ['files','File organizer','Find duplicates and suggest folder cleanups.',
      'Review workspace files for potential duplicates and propose a folder cleanup plan.',
      'Compare paths, dates and file content where available. Distinguish similar names from verified duplicates. Show original and proposed paths before any move.'],
    ['inbox','Inbox manager','Sort incoming email and draft replies.',
      'Triage recent mail, highlight urgent threads and draft replies for unanswered requests.',
      'Check sent mail before suggesting replies. Group by urgency and include sender, subject and deadline. Leave unknown details as placeholders.', ['mail']],
    ['meetings','Meeting assistant','Prepare agendas and capture follow-up tasks.',
      'Prepare agendas for my next meetings and extract unresolved actions from recent meeting notes.',
      'Match notes and calendar entries by attendees and topic. Separate decisions, questions and follow-ups, with owners and dates only where documented.', ['calendar']],
    ['sales','Sales assistant','Track leads, deals and next steps.',
      'Review my pipeline, flag stalled deals and prepare follow-up drafts.',
      'Reconcile prospects with CRM records and email. Group deals by stage and currency. Use the last interaction to recommend a concrete next step.', ['crm','mail']],
    ['personal','Personal assistant','Plan appointments, reminders and errands.',
      'Organize my upcoming appointments, errands and personal reminders into a weekly plan.',
      'Use local time, account for travel and overlaps, and separate confirmed appointments from proposed reminders.', ['calendar']],
    ['content','Content creator','Draft posts, newsletters and campaign copy.',
      'Create a short post and a newsletter draft from my brief.',
      'Adapt tone to the audience and channel, preserve the source facts and distinguish proposed copy from approved material.',[],true],
    ['news','News monitor','Follow topics and deliver news briefs.',
      'Find recent news on a topic and summarize the important changes with dated links.',
      'Search the web for recent primary reporting, deduplicate stories, distinguish event dates from publication dates and flag unverified claims.',[],true]
  ].map(([key,name,description,task,instructions,access=[],ask],index)=>({
    id:'general-'+key,name,description,dark:botColors[index].body,light:botColors[index].body,task,instructions:instructions+' Ask for missing inputs instead of inventing results. Get confirmation before external or destructive actions.',
    skills:[],source:['research','news','inbox'].includes(key)?'':'workspace',access,ask
  }));
  const presetById=id=>presets.find(row=>row.id===id);
  const visibility=toolRecords('agentVisibility');
  const viewKey='synchronous.agentDirectoryView';

  function copyAgent(item){
    const names=new Set(savedAgents(true).map(row=>row.name.toLowerCase()));
    let name=item.name;
    for(let i=2;names.has(name.toLowerCase());i++)name=item.name.slice(0,73)+' ('+i+')';
    agentEditor(null,{name,description:item.description,instructions:item.instructions,task:item.task,
      source:item.source,access:item.access,skills:item.skills,
      schedule:item.schedule,trigger:item.trigger,template:presetById(item.id)?.id || item.template});
  }

  function setState(item,state){
    const next={...item,updated:Date.now()};
    delete next.deleteAfter;
    if(state)next.agentState=state;else delete next.agentState;
    if(state==='trash' && workspaceStorage.getItem(cleanupKey))next.deleteAfter=Date.now()+30*86400000;
    for(const key of ['schedule','trigger'])if(next[key])next[key]={...next[key],paused:true};
    return next;
  }
  async function cleanupSettings(){
    const active=workspaceStorage.getItem(cleanupKey);
    if(!await workspaceConfirm(active?'Turn off automatic deletion for all items?':'Permanently delete items moved to Bots Trash after today’s opt-in once they are 30 days old? Items already in Trash stay.','Confirm'))return;
    if(active)workspaceStorage.removeItem(cleanupKey);
    else workspaceStorage.setItem(cleanupKey,String(Date.now()));
    workspaceTools.go('trash');
  }
  function cleanupTrash(){
    const since=Number(workspaceStorage.getItem(cleanupKey));
    if(!since)return;
    const due=item=>item.agentState==='trash' && item.deleteAfter<=Date.now() && item.deleteAfter-30*86400000>=since;
    const rows=bin.read().filter(due);
    if(rows.length)bin.saveChanges(rows,[]);
    const expired=savedAgents(true).filter(due);
    if(expired.length && agentsStore.saveChanges(expired,[]))for(const item of expired)clearAgentRefs(item);
  }
  function putAway(kind,value,state){
    const entry=setState({id:crypto.randomUUID(),kind,value,name:value.name,description:kind+' · '+(value.description || value.instructions || value.prompt || '')},state);
    if(!bin.saveChanges([],[entry]))return false;
    try{
      if(kind==='Skills'){
        if(!scoutSkills().some(s=>JSON.stringify(s)===JSON.stringify(value)))throw Error('This skill changed. Reopen it.');
        removeScoutSkill(value.id);
        const samples=skillSamples.read().filter(s=>s.id===value.id);
        if(samples.length)skillSamples.saveChanges(samples,[]);
      }else if(!(kind==='Templates'?templateStore:store).saveChanges([value],[]))throw Error('Reopen the latest version.');
    }catch(error){bin.saveChanges([entry],[]);workspaceAlert(error.message);return false;}
    return true;
  }
  function moveResource(item,state){
    if(state)return bin.saveChanges([item],[setState(item,state)]);
    const value=item.value;
    if(item.kind==='Skills')saveScoutSkill(null,value.name,value.instructions,value.description);
    else{
      const target=item.kind==='Templates'?templateStore:store;
      if(target.read().some(r=>r.id===value.id || r.name.toLowerCase()===value.name.toLowerCase()))throw Error('Rename the active item before restoring.');
      if(!target.saveChanges([],[value]))return false;
    }
    return bin.saveChanges([item],[]);
  }
  async function moveAgent(item,state){
    if(item.kind){
      try{if(moveResource(item,state))workspaceTools.go(item.agentState);}
      catch(error){workspaceAlert(error.message);}
      return;
    }
    const plan=automation(item);
    if(state && !await workspaceConfirm((state==='trash'?'Move to Trash':'Archive')+' “'+item.name+'”?'+
      (plan?' Its automation will be paused.':'')+impact([item]),state==='trash'?'Move to Trash':'Archive'))return;
    if(!state && savedAgents().some(row=>row.name.toLowerCase()===item.name.toLowerCase()))
      return workspaceAlert('Rename the active agent with this name before restoring.');
    const next=setState(item,state);
    if(agentsStore.saveChanges([item],[next])){
      if(!state)workspaceStorage.setItem(viewKey,'Custom');
      const current=workspaceTools.selection('Agents');
      if(current.id===item.id)workspaceTools.go(current.section==='agent'?'':current.section);
      void scoutHost().runAgentSchedules?.();
      refreshAssistantContext();
    }
  }

  const templates=[
    {id:'daily',name:'Daily brief',icon:'calendar',description:'A short plan for the day ahead.',
      instructions:'Be brief and practical. Lead with what needs attention today. Name owners and due dates when they are known.',
      task:'Brief me on today: my meetings, overdue and due-soon tasks, and the three things I should focus on.',calendar:true,when:'weekdays',time:'08:30'},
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
      instructions:'Write in plain, specific language. Keep my voice, cut filler, and explain major changes in one sentence.',task:''},
    {id:'lookup',name:'Web lookup',icon:'globe',description:'Finds a public page and pulls the passage you asked for.',
      instructions:'Search the public web and read the page named in the task. Quote the requested passage. If it is missing, say so.',
      task:'Read https://en.wikipedia.org/wiki/Michael_Phelps and return the third paragraph word for word.'},
    {id:'brief-mail',name:'Morning brief email',icon:'mail',description:'Writes a morning brief and emails it to you or your team.',calendar:true,deliver:'email',
      instructions:'Be brief and practical. Lead with what needs attention today. Write it as an email the reader can scan in a minute.',
      task:'Write my morning brief from today’s meetings, overdue tasks, and priorities.',when:'weekdays',time:'08:00'},
    {id:'team-stats',name:'Team stats update',icon:'message',description:'Turns today’s numbers into a short update for your group chat.',appsFrom:'any',deliver:'group',
      instructions:'Read today’s figures from any connected apps first, then from workspace files or a named public page. Use only figures you found and compare with the previous period when you can. Keep the update short enough for a group chat.',
      task:'Summarize today’s business stats in a short update for the team.',when:'daily',time:'17:00'}
  ];
  const skillTemplates=[
    {id:'brief',name:'Concise briefs',icon:'draft',description:'Turns notes into a few short points.',
      instructions:'Write in a few short points. Lead with the decision or next step. Leave out filler, and name owners or dates only when they are known.'},
    {id:'meeting-notes',name:'Meeting notes',icon:'video',description:'Separates decisions, questions, and follow-ups.',
      instructions:'Use only what the notes or transcript say. Separate decisions, open questions, and follow-ups. Assign an owner only when one is stated.'},
    {id:'status',name:'Status update',icon:'message',description:'Writes a short update someone can scan quickly.',
      instructions:'Write a short status update. Cover what changed, what is blocked, and what happens next. Use plain language and keep it scannable.'},
    {id:'rewrite',name:'Clear rewrite',icon:'doc',description:'Tightens writing without changing the meaning.',
      instructions:'Rewrite in plain, specific language. Keep the original meaning and voice. Cut filler, and mention any change that affects a fact or commitment.'},
    {id:'checklist',name:'Action checklist',icon:'form',description:'Turns a plan into concrete next steps.',
      instructions:'Turn the request into a short checklist of concrete next steps. Put the most important item first. Do not invent owners, dates, or completed work.'}
  ];
  const library=[
    {id:'admin',rowTask:'Find routine tasks to delegate.',group:'Email',starter:true,source:'',name:'Daily admin check',icon:'checkboxField',description:'Finds the routine admin work in your email that an assistant could take off your plate.',
      instructions:'Act as a capable personal assistant. Look for concrete admin chores such as bills, renewals, forms, scheduling conflicts, receipts to file, and requests waiting on paperwork. Skip marketing and anything already handled or reported in an earlier run.',
      task:'Review my recent email for admin work I need to take care of. List up to five items with the sender, what needs doing, and any deadline.',when:'daily',time:'11:00',access:['mail'],quiet:true},
    {id:'cleanup',rowTask:'Review recurring mail for cleanup.',group:'Email',starter:true,source:'',name:'Weekly inbox cleanup',icon:'archive',description:'Reviews your inbox for recurring email you don’t need and clears out the clutter.',archive:true,
      instructions:'Look for senders that appear repeatedly or send bulk mail: newsletters, promotions, and automated notifications. Never suggest dropping or archiving banks, security alerts, bills, or messages from real people. Nothing is deleted or unsubscribed.',
      task:'Review my recent email and list the recurring senders I could unsubscribe from or filter, with one short reason for each. Archive the clear promotional and newsletter clutter.',when:'weekly',day:0,time:'17:00',access:['mail']},
    {id:'followup',rowTask:'Find emails awaiting a reply.',group:'Email',starter:true,source:'',name:'Follow-up digest',icon:'reply',description:'Finds email from the past week where you might have dropped the ball and need to follow up.',
      instructions:'Compare received and sent email to find threads where someone is waiting on me or where my message got no answer. Put the most important first and suggest one next step for each. Skip newsletters, receipts, and automated mail.',
      task:'Find email from the past week that I still owe a reply on, and email I sent that got no response. List each one with the person and the follow-up I should take.',when:'daily',time:'09:00',access:['mail']},
    {id:'urgent',rowTask:'Flag urgent incoming emails.',group:'Email',starter:true,source:'',name:'Urgent email alerts',icon:'bell',description:'Surfaces time-sensitive email when it arrives, so nothing urgent sits unread.',
      instructions:'Only flag email from real people or critical services that needs my attention today: a near deadline, an outage, a blocked customer, a payment failure, or a security problem. Ignore promotions, cold outreach, and manufactured urgency in marketing.',
      task:'Check the new email, or my latest unread email if I ran this myself, for anything urgent. For each urgent one, give the sender, why it matters, and what to do next.',when:'mail_received',access:['mail'],quiet:true,deliver:'alert'},
    {id:'vip',rowTask:'Flag messages from VIPs.',group:'Email',starter:true,source:'',name:'VIP contact alerts',icon:'star',description:'Surfaces email from your most important contacts, so their messages never go unnoticed.',
      instructions:'Only report email sent by one of my VIP contacts. Summarize what each person wants in one or two sentences and say whether a reply is needed.',
      ask:{label:'VIP contacts',placeholder:'Names or email addresses, separated by commas',match:true},
      task:'Tell me about new email from my VIP contacts ({input}), or their latest email if I ran this myself.',when:'mail_received',access:['mail'],quiet:true,deliver:'alert'},
    {id:'signature',rowTask:'Find requests for signatures.',group:'Email',starter:true,source:'',name:'Signature request alerts',icon:'signaturePen',description:'Catches requests to sign a document before they get buried in your inbox.',
      instructions:'Only flag email that asks me to sign, review for signature, or complete a document. Ignore ordinary email signatures, completed documents, and promotions. Mention when a request looks like phishing.',
      task:'Check the new email, or my recent email if I ran this myself, for documents waiting on my signature. Name the sender, the document, and any deadline.',
      when:'mail_received',match:'signature,sign the,please sign,to sign,e-sign,esign,docusign,hellosign,dropbox sign,pandadoc,signnow,adobe sign,adobe acrobat sign,countersign',access:['mail'],quiet:true},
    {id:'crm-log',rowTask:'Update CRM from mail and meetings.',group:'CRM and sales',starter:true,name:'CRM auto-log',icon:'people',description:'Keeps customer and prospect records current using your recent email and meetings.',
      instructions:'Focus on customers and prospects. Ignore newsletters, vendors’ bulk mail, and internal colleagues. Before adding anyone, search the CRM for an existing record. Write one dated, specific note per record. Only change a deal stage when the evidence is clear.',
      task:'Compare my recent email and today’s meetings with my CRM. Log or update CRM records for new contacts, new companies, and notable progress on deals, and summarize the changes.',when:'weekdays',time:'18:00',access:['mail','crm'],calendar:true,quiet:true},
    {id:'pipeline',group:'CRM and sales',source:'',name:'Pipeline review',icon:'chart',description:'A weekly look at open deals and the ones that need attention.',
      instructions:'Group open deals by stage and total their value per currency when values are known. Call out deals with a close date that is near or has passed.',
      task:'Review my open CRM deals. Summarize the pipeline by stage and name the three deals I should push forward this week.',when:'weekly',day:1,time:'09:00',access:['crm']},
    {id:'renewals',group:'Email',source:'',name:'Bills and renewal watch',icon:'currency',description:'Rounds up upcoming bills, renewals, and expiring accounts from your email.',
      instructions:'Include amounts, due dates, and the sender when known. Skip anything already paid.',
      task:'Find upcoming bills, subscription renewals, free trials ending, and expiring accounts or passwords in my recent email.',when:'weekly',day:1,time:'10:00',access:['mail'],quiet:true},
    {id:'replies',rowTask:'Draft replies for review.',group:'Email',starter:true,source:'',name:'Reply drafts',icon:'sentMail',description:'Drafts replies to the email that matters most, ready for you to review and send.',
      instructions:'Pick at most three emails from real people that clearly need a response and that I have not answered. Write short, natural replies. Leave a [bracketed placeholder] for any fact I need to fill in.',
      task:'Prepare email replies for up to three recent messages that need my response. Use the sender’s address and start each subject with “Re:”.',when:'weekdays',time:'14:00',access:['mail'],quiet:true},
    {id:'prep',group:'Meetings and work',name:'Meeting prep',icon:'calendarGrid',description:'Briefs you on tomorrow’s meetings using related files, tasks, and email.',
      instructions:'For each meeting, say who it involves, what it is about, and what I should prepare. Keep each one to a few lines.',
      task:'Prepare me for tomorrow’s meetings using related files, open tasks, and recent email.',when:'weekdays',time:'17:00',access:['mail'],calendar:true,quiet:true},
    {id:'triage',group:'Meetings and work',name:'New task triage',icon:'sort',description:'Suggests a priority and next step whenever a task is added.',
      instructions:'Be brief. Compare the new task with other open work and point out duplicates.',
      task:'Triage the newly added tasks. Suggest a priority, a sensible due date, and the first step for each.',when:'task_added'},
    {id:'catchup',group:'Team',source:'',name:'Messages catch-up',icon:'conversationStack',description:'Recaps what happened in your Briq conversations and what needs your reply.',
      instructions:'Lead with direct questions and decisions that involve me. Group the rest by conversation.',
      task:'Catch me up on my recent Briq messages and list anything waiting on me.',when:'weekdays',time:'16:30',access:['messages']},
    {id:'news',group:'Web research',source:'',name:'Industry news brief',icon:'globe',description:'A morning roundup of news on the topic you follow.',
      instructions:'Search the public web for news from the last day. Choose up to five distinct stories, explain in one sentence why each matters, and include the source link. Skip stories from earlier runs.',
      ask:{label:'Topic to follow',placeholder:'For example, commercial solar or fintech regulation'},
      task:'Search the web for the latest news about {input} and give me a short brief with links.',when:'weekdays',time:'07:30'},
    {id:'watch',group:'Web research',source:'',name:'Web page watch',icon:'find',description:'Checks a public page every day and tells you when it changes.',
      instructions:'Read the page and summarize the facts worth tracking, such as prices, dates, and announcements. If an earlier run exists and nothing meaningful changed, there is nothing to report. Always end with a compact record of the current facts for the next comparison.',
      ask:{label:'Page address',placeholder:'https://example.com/pricing',url:true},
      task:'Read {input} and report what changed since the last check. On the first check, summarize the page.',when:'daily',time:'09:00',quiet:true},
    {id:'stripe-revenue',group:'Business stats',source:'',name:'Daily revenue report',icon:'currency',description:'Yesterday’s revenue and subscriptions from Stripe, compared with the day before.',
      instructions:'Read revenue, subscriptions, and customers from Stripe for yesterday. Report each currency separately. Lead with total revenue and call out refunds or failed payments when they matter.',
      task:'Report yesterday’s revenue, number of payments, new customers, and active subscriptions from Stripe.',when:'daily',time:'08:00',appsFrom:'stripe',deliver:'share'},
    {id:'shopify-sales',group:'Business stats',source:'',name:'Daily sales report',icon:'tag',description:'Today’s Shopify sales, orders, and best sellers.',
      instructions:'Read today’s sales and top products from Shopify. Lead with total sales and orders, compare with the previous period, and name the top sellers.',
      task:'Report today’s sales, order count, average order value, and top products from Shopify.',when:'daily',time:'18:00',appsFrom:'shopify',deliver:'share'},
    {id:'hubspot-pipeline',group:'Business stats',source:'',name:'HubSpot pipeline review',icon:'people',description:'A weekly summary of your HubSpot pipeline and new deals.',
      instructions:'Read the pipeline, recent deals, and new contacts from HubSpot for the last 7 days. Summarize by stage and name the deals worth attention.',
      task:'Review my HubSpot pipeline and what changed in the last 7 days.',when:'weekly',day:1,time:'09:00',appsFrom:'hubspot',deliver:'share'},
    {id:'eng-digest',group:'Business stats',source:'',name:'Engineering digest',icon:'code',description:'What shipped and what is stuck in your GitHub repository this week.',
      instructions:'Read pull requests, issues, and releases from GitHub for the last 7 days. Group related work and point out anything waiting on review.',
      task:'Summarize this week’s engineering work in my GitHub repository: what shipped, what is in progress, and what is blocked.',when:'weekly',day:5,time:'15:00',appsFrom:'github',deliver:'share'}

  ];
  const groups={'inbox':'Email','daily':'Meetings and work','weekly':'Meetings and work','meeting':'Meetings and work','overdue':'Meetings and work','brief-mail':'Team','team-stats':'Team'};
  const catalog=['Email','Meetings and work','Business stats','CRM and sales','Team','Web research'].map(group=>[group,
    [...library,...templates.filter(item=>groups[item.id]).map(item=>({...(item.id==='meeting'?{calendar:true}:{}),...item,group:groups[item.id]}))].filter(item=>item.group===group)]);
  const allTemplates=[...templates,...library];
  const templateOf=id=>allTemplates.find(item=>item.id===id);
  const sourceNames={mail:'recent email',calendar:'your connected calendar',messages:'Briq messages',crm:'CRM records'};
  // Templates include a Google or Outlook calendar only when one is connected.
  const presetAccess=item=>[...(item.access || []),...(item.calendar && Object.values(cloudCalendars.accounts || {}).some(account=>account?.connected)?['calendar']:[])];
  const readsLabel=item=>{
    let source='';
    try{source=item.source?agentSource(item).label.toLowerCase():'';}catch{source='an unavailable folder';}
    const reads=[...(source?[source==='entire workspace'?'your entire workspace':source]:[]),
      ...(item.access || []).map(key=>sourceNames[key]),...(item.apps || []).map(app=>app.name),'the public web'];
    return reads.length>1?reads.slice(0,-1).join(', ')+' and '+reads.at(-1):reads[0];
  };
  const backgroundNote=on=>(on?'Briq keeps a copy of the workspace data this uses on its server, and checks email and connected apps live, so it can run while the app is closed. ':'This runs only while Briq is open. ')+
    'It can also search the public web. Files, tasks, and messages it suggests wait for your approval unless you choose otherwise below.';
  function checkbox(form,label,checked){
    const input=element('input'),wrapper=element('label','','setting agent-background');
    input.type='checkbox';input.checked=checked;
    wrapper.append(input,element('span',label));
    form.append(wrapper);
    return input;
  }
  function validateAgent(item,before,existing){
    if(!item.name || !item.instructions)throw Error('Enter a name and instructions.');
    if(item.name.toLowerCase()==='scout')throw Error('Scout is already the workspace assistant.');
    if(before.some(row=>row.id!==item.id && row.name.toLowerCase()===item.name.toLowerCase()))throw Error('An agent with this name already exists.');
    if(!existing && before.length>=50)throw Error('Keep up to 50 agents and automations.');
    if(item.schedule && !validSchedule(item.schedule))throw Error('Choose a time for the schedule.');
    if(item.trigger){
      const kind=item.trigger.event;
      if(kind==='webhook' && !item.background)throw Error('Enable background runs to receive webhooks.');
      if(kind==='meeting_ended' && item.source!=='workspace')throw Error('Meeting triggers need access to the entire workspace.');
      if(kind.startsWith('calendar_') && item.source!=='workspace' && !item.access?.includes('calendar'))throw Error('Choose the workspace or connect a calendar.');
      if(/^(task|file|form)_/.test(kind) && !item.source)throw Error('Choose a workspace or folder for this trigger to watch.');
    }
    try{if(item.task)agentSource(item);}catch{throw Error('The folder this agent reads is no longer available. Choose another under “Reads from”.');}
    if(item.task && chatAgentPrompt(item,attachedSkills(item),item.task).length>12000)throw Error('Shorten the task, instructions, or skills so this agent can run.');
  }

  async function draftInstructions({name,description,instructions,task,kind='agent'}){
    const {model,reasoningEffort}=await agentRoute({task:kind==='skill'?'Write skill instructions':'Write agent instructions'});
    if(model==='local')throw Error('Choose a connected model in Settings → Chat to get writing help.');
    const request=(kind==='skill'?
      'Write reusable instructions for a personal skill in an office workspace. Describe how to approach this kind of request in 3 to 6 sentences of plain text. Do not mention tools or extra permissions. Return only the instructions.\n\n':
      'Write instructions for a custom assistant in an office workspace. Describe its role, tone, and how it should approach requests in 3 to 6 sentences of plain text. Return only the instructions.\n\n')+
      JSON.stringify({name,description,task,currentInstructions:instructions});
    const response=await fetch(scoutEndpoint(),{method:'POST',headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(45000),
      body:JSON.stringify({model,reasoningEffort,suiteAgent:false,allowActions:false,allowRead:false,allowFileEdit:false,
        messages:[{role:'user',content:request.slice(0,12000)}],context:'',connectedApps:[]})});
    const result=await response.json().catch(()=>({}));
    if(!response.ok || !result.text)throw Error(result.error || 'Couldn’t write instructions. Try again.');
    return String(result.text).trim().slice(0,4000);
  }
  function newTemplate(seed={},edit=false){
    toolDialog(edit?'Edit template':'New template',edit?'Save':'Create template',form=>{
      form.classList.add('agent-form');
      const name=textField(form,'Name',seed.name?(edit?seed.name:seed.name+' copy'):'',80);
      const description=field('Description','input',seed.description || '',form);
      description.maxLength=160;
      const instructions=textField(form,'Instructions',seed.instructions || '',4000,true);
      const task=field('Task','textarea',seed.task || '',form);
      const example=field('Example output','textarea',seed.example || '',form);
      example.maxLength=3000;
      task.maxLength=3000;
      task.placeholder='Optional task for each run';
      return ()=>({id:edit?seed.id:crypto.randomUUID(),example:example.value.trim(),name:name.value.trim(),description:description.value.trim(),
        instructions:instructions.value.trim(),task:task.value.trim(),icon:'agents',source:'',updated:Date.now()});
    },item=>{
      const before=templateStore.read();
      if(!item.name || !item.instructions)throw Error('Enter a name and instructions.');
      if([...allTemplates,...before].some(t=>t.id!==item.id && t.name.toLowerCase()===item.name.toLowerCase()))
        throw Error('Choose a different template name.');
      if(!templateStore.saveChanges(edit?[seed]:[],[item]))return false;
      workspaceTools.go('templates');
    });
  }

  function agentEditor(existing,preset,auto=false,focus='',revision){
    const before=savedAgents();
    if(existing && !before.some(row=>JSON.stringify(row)===JSON.stringify(existing)))
      return workspaceAlert('This agent changed. Reopen it to edit the latest version.');
    let chosen=existing?.template || preset?.template;
    const origin=workspaceTools.selection('Agents').section;
    const noun=auto?'automation':'agent';
    let choice={};
    toolDialog((existing?'Edit ':'New ')+noun,existing?'Save changes':'Create '+noun,form=>{
      form.classList.add('agent-form');
      const pool=auto?catalog.flatMap(([,rows])=>rows):[...allTemplates,...templateStore.read()];
      let template;
      if(!existing){
        template=field('Start from','select','',form);
        template.add(new Option('Blank '+noun,''));
        if(auto)for(const [label,rows] of catalog){
          const group=element('optgroup');group.label=label;
          for(const item of rows)group.append(new Option(item.name,item.id));
          template.append(group);
        }
        else for(const item of pool)template.add(new Option(item.name,item.id));
      }
      const name=textField(form,'Name',existing?.name || preset?.name,80);
      const description=field('Description','input',existing?.description || preset?.description || '',form);
      description.maxLength=160;
      const instructions=textField(form,'Instructions',existing?.instructions || preset?.instructions,4000,true);
      if(auto)instructions.required=false;
      instructions.rows=3;
      instructions.placeholder=auto?'Optional. How this automation should work':'How this agent should work';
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
      task.required=auto;
      task.placeholder=auto?'What should happen each time, like “List the invoices in my inbox that are due this week.”':
        'Optional. A job this agent can run, like “Send my morning brief” or “Look up the third paragraph of a Wikipedia page.”';
      const source=field('Reads from','select','',form);
      source.add(new Option('Entire workspace','workspace'));
      for(const folder of files.filter(isScoutWorkspace).sort((a,b)=>a.name.localeCompare(b.name)))source.add(new Option(folder.name,folder.id));
      source.add(new Option('No workspace files',''));
      source.value=existing?.task?existing.source || '':preset?.source ?? 'workspace';
      // A missing folder stays selected until the user picks another, so saving cannot widen access.
      if(source.selectedIndex<0){source.add(new Option('Unavailable folder',existing?.source || ''));source.value=existing?.source || '';}
      const plan=existing?.schedule || preset?.schedule,event=existing?.trigger || preset?.trigger;
      const repeat=field('Schedule','select','',form);
      if(!auto)repeat.add(new Option('Only when I run it',''));
      const timed=element('optgroup');timed.label='On a schedule';
      for(const [key,label] of Object.entries(repeats))timed.append(new Option(label,key));
      const events=element('optgroup');events.label='When something happens';
      for(const [key,label] of Object.entries(agentAutomation.triggers))events.append(new Option(label,key));
      repeat.append(timed,events);
      repeat.value=plan?.repeat || event?.event || preset?.when || (auto?'daily':'');
      if(!existing && (plan || event))form.append(element('p','This copy starts paused. Review access and test it before enabling.','agent-note'));
      const date=field('Date','input',plan?.date || '',form);
      date.type='date';
      const day=field('Day','select','',form);
      weekdays.forEach((label,index)=>day.add(new Option(label,String(index))));
      day.value=String(plan?.day ?? preset?.day ?? 1);
      const time=field('Local time','input',plan?.time || preset?.time || '09:00',form);
      time.type='time';
      const match=field('Only for email mentioning','input',event?.match || preset?.match || '',form);
      match.maxLength=500;
      const monthDay=field('Day of month (uses last day in shorter months)','input',String(plan?.monthDay || 1),form);
      Object.assign(monthDay,{type:'number',min:1,max:31});
      const days=toolChecklist(form,'Repeat on',weekdays.map((name,i)=>({name,id:String(i)})),(plan?.days || []).map(String));
      const dayGroup=form.lastElementChild;
      const conditions=field('Event contains (comma-separated)','input',event?.conditions || '',form);
      conditions.maxLength=500;
      const any=checkbox(form,'Match any term instead of all',!!event?.any);
      const limit=field('Maximum event runs per day','input',String(existing?.dailyLimit || 8),form);
      Object.assign(limit,{type:'number',min:1,max:8});
      const notify=field('Run notifications','select','',form);
      for(const [key,label] of [['all','All results'],['failures','Failures only'],['off','Off']])notify.add(new Option(label,key));
      notify.value=existing?.notify || 'all';
      match.placeholder='Optional. Words or senders, separated by commas';
      const access=toolChecklist(form,'Also read',Object.entries(agentAutomation.access).map(([id,name])=>({id,name})),existing?.access || preset?.access || []);
      const accessGroup=form.lastElementChild;
      const apps=agentConnect.appPicker(form,{selected:existing?.apps || preset?.apps || [],prefer:preset?.chosen?preset.appsFrom:null});
      const quiet=checkbox(form,'Stay quiet when there is nothing to report',Boolean(existing?.quiet || preset?.quiet));
      const background=checkbox(form,'Run when Briq is closed',existing && automation(existing)?Boolean(existing.background):preset?.background ?? true);
      const budget=field('Daily background token threshold (optional)','input',existing?.tokenLimit || '',form);
      Object.assign(budget,{type:'number',min:1,max:100000000,placeholder:'Stops new runs after reported usage reaches this amount'});
      const backgroundLabel=background.parentElement;
      const note=element('p','','agent-note');
      form.append(note);
      const delivery=agentConnect.deliveryPicker(form,{existing,preset:preset?.chosen?preset:null,prefer:preset?.chosen?preset.deliver:null});
      const sync=()=>{
        const hasTask=auto || Boolean(task.value.trim());
        source.parentElement.hidden=repeat.parentElement.hidden=!hasTask;
        const automated=hasTask && Boolean(repeat.value);
        const scheduled=automated && Object.hasOwn(repeats,repeat.value);
        date.parentElement.hidden=!scheduled || repeat.value!=='once';
        date.required=!date.parentElement.hidden;
        day.parentElement.hidden=!scheduled || repeat.value!=='weekly';
        monthDay.parentElement.hidden=monthDay.disabled=!scheduled || repeat.value!=='monthly';
        dayGroup.hidden=!scheduled || repeat.value!=='custom';
        conditions.parentElement.hidden=any.parentElement.hidden=limit.parentElement.hidden=limit.disabled=!automated || scheduled;
        time.parentElement.hidden=!scheduled;
        time.required=scheduled;
        match.parentElement.hidden=!automated || repeat.value!=='mail_received';
        accessGroup.hidden=!hasTask;
        quiet.parentElement.hidden=backgroundLabel.hidden=note.hidden=!automated;
        const needed=repeat.value==='mail_received'?'mail':repeat.value==='message_received'?'messages':repeat.value==='crm_changed'?'crm':null;
        for(const box of accessGroup.querySelectorAll('input')){
          box.disabled=box.value===needed;
          if(box.disabled)box.checked=true;
        }
        budget.parentElement.hidden=budget.disabled=!automated || !background.checked;
        note.textContent=backgroundNote(background.checked);
        apps.show(hasTask);
        delivery.update({automated,background:background.checked,access:access(),
          archive:Boolean(templateOf(chosen)?.archive) || /\b(archiv|clean|clear|tidy|declutter)/i.test(task.value)});
      };
      task.oninput=repeat.onchange=background.onchange=accessGroup.onchange=sync;
      const apply=item=>{
        chosen=item.id;
        name.value=item.name;description.value=item.description;instructions.value=item.instructions;
        task.value=(item.filled || item.task || '').replace('{input}','['+item.ask?.label.toLowerCase()+']');
        source.value=item.source ?? 'workspace';repeat.value=item.when || '';day.value=String(item.day ?? 1);time.value=item.time || '09:00';
        match.value=item.match || '';quiet.checked=Boolean(item.quiet);
        const wanted=presetAccess(item);
        for(const box of accessGroup.querySelectorAll('input'))box.checked=wanted.includes(box.value);
        undo=undefined;labelWriter();sync();
        apps.prefer(item.appsFrom || null);delivery.prefer(item.deliver || null);
      };
      if(template){
        template.onchange=()=>{const item=pool.find(row=>row.id===template.value);if(item)apply(item);};
        if(preset?.id && pool.some(row=>row.id===preset.id)){template.value=preset.id;apply(preset);}
        else if(auto && preset?.chosen){chosen=preset.chosen;name.value=preset.name;description.value=preset.description || '';template.parentElement.hidden=true;}
      }
      sync();
      const skills=scoutSkills();
      const selected=skills.length?toolChecklist(form,'Skills',skills,revision?.skills || existing?.skills || preset?.skills || []):()=>[];
      if(revision){
        name.value=revision.name;description.value=revision.description;instructions.value=revision.instructions;
        task.value=revision.task || '';sync();
      }
      if(focus){
        const target=focus==='skills'?form.lastElementChild.querySelector('input'):task.value.trim()?repeat:task;
        requestAnimationFrame(()=>{target?.focus();target?.scrollIntoView({block:'center'});});
      }
      return ()=>{
        const job=task.value.trim();
        if(auto && !job)throw Error('Describe what this automation should do.');
        let schedule,trigger;
        if(job && Object.hasOwn(repeats,repeat.value)){
          const next={repeat:repeat.value,time:time.value,day:Number(day.value)};
          if(next.repeat==='once'){
            if(plan?.repeat==='once' && plan.date===date.value && plan.time===next.time)
              Object.assign(next,{date:plan.date,at:plan.at,zone:plan.zone});
            else Object.assign(next,singleDate(date.value,next.time,Date.now()));
          }
          if(next.repeat==='monthly')next.monthDay=Number(monthDay.value || 1);
          if(next.repeat==='custom'){
            next.days=days().map(Number);
            if(!next.days.length)throw Error('Choose at least one day.');
          }
          const same=plan && plan.date===next.date && plan.monthDay===next.monthDay && JSON.stringify(plan.days)===JSON.stringify(next.days) && plan.repeat===next.repeat && plan.time===next.time && plan.day===next.day;
          schedule=same?plan:{...next,since:Date.now()};
          if(!validSchedule(schedule))throw Error('Choose a valid date and time for this schedule.');
        }else if(job && repeat.value){
          trigger={...(event?.event===repeat.value?event:{event:repeat.value,since:Date.now()})};
          delete trigger.match;
          delete trigger.conditions;
          delete trigger.any;
          if(conditions.value.trim())Object.assign(trigger,{conditions:conditions.value.trim(),any:any.checked});
          if(trigger.event==='mail_received' && match.value.trim())trigger.match=match.value.trim();
          if(event && (trigger.conditions!==event.conditions || trigger.any!==event.any || trigger.match!==event.match))trigger.since=Date.now();
        }
        const automated=schedule || trigger;
        if(automated && (existing?automation(existing)?.paused:preset?.schedule || preset?.trigger)){
          // Never activate a duplicate or mutate the source plan.
          if(schedule)schedule={...schedule,paused:true};
          if(trigger)trigger={...trigger,paused:true};
        }
        const extra=job?access():[];
        const linked=job?apps.read():[];
        choice=delivery.read();
        return {
          ...(!budget.disabled && budget.value?{tokenLimit:Number(budget.value)}:{}),
          ...(trigger?{dailyLimit:Number(limit.value || 8)}:{}),notify:notify.value,
          id:existing?.id || crypto.randomUUID(),name:name.value.trim(),description:description.value.trim(),
          instructions:instructions.value.trim() || (auto?'Carry out the task carefully and report the result clearly.':''),skills:selected(),
          ...(existing?.monitor && job===existing.task && source.value===existing.source && !trigger && !extra.length && !linked.length && !quiet.checked && !background.checked?{monitor:existing.monitor}:{}),
          ...(job?{task:job,source:source.value}:{}),...(schedule?{schedule}:{}),...(trigger?{trigger}:{}),
          ...(extra.length?{access:extra}:{}),...(linked.length?{apps:linked}:{}),...(automated && background.checked?{background:true}:{}),
          ...(automated && quiet.checked?{quiet:true}:{}),...(chosen?{template:chosen}:{}),
          ...(existing?.memoryReset?{memoryReset:existing.memoryReset}:{}),updated:Date.now()
        };
      };
    },async item=>{
      validateAgent(item,before,existing);
      if(existing)item.revisions=rememberVersion(existing);
      if(!await agentConnect.commit(item,choice,existing,()=>agentsStore.saveChanges(before,existing?before.map(row=>row.id===item.id?item:row):[...before,item])))return false;
      if(preset?.workflow){
        const rows=store.read();
        store.saveChanges(rows,rows.filter(row=>row.id!==preset.workflow));
      }
      refreshAssistantContext();
      if(existing && automation(item) && (origin==='automations' || origin==='triggers' && item.trigger))workspaceTools.go(origin,item.id);
      else if(auto)showAutomations();else {workspaceStorage.setItem(viewKey,'Custom');workspaceTools.go('agent',item.id);}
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
    if(item.ask){
      const input=await workspacePrompt(item.name+' · '+(item.id==='general-content'?'What is your brief?':'Which topic should I cover?'));
      if(!input?.trim())return;
      item={...item,task:item.task+'\n'+input.trim()};
    }
    let source;
    try{source=agentSource(item);}catch(error){return workspaceAlert(error.message);}
    const {model}=await agentRoute(item);
    if(model==='local')return workspaceAlert('Choose a connected model in Settings → Chat to run '+item.name+'.');
    const reads=item.access?.length || item.apps?.length?readsLabel(item):source.label+' and the public web';
    const target=agentConnect.grantOf(item.id)?.delivery;
    if(!await workspaceConfirm(['Run “'+item.name+'” now?',item.task,'Reads from · '+reads,...(target?['Runs you start yourself answer here in chat. Only automatic runs send to '+target.label+'.']:[])].join('\n\n'),'Run agent'))return;
    const history=agentAutomation.manualContext(item);
    const extra=item.access?.length || item.apps?.length?[await agentAutomation.sourceContext(item),source.mode==='off'?history:''].filter(Boolean).join('\n\n'):'';
    openScoutHome(null,{agent:item,run:{...source,title:runTitle(item),history,extra}});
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
  function directory(){
    const latest=new Map();
    for(const thread of files){
      if(!thread.agentRun||thread.trash||!thread.assistantChat)continue;
      const ref=workspaceStorage.getItem(scoutAgentRefKey(thread.id));
      if(ref&&(!latest.has(ref)||latest.get(ref).updated<thread.updated))latest.set(ref,thread);
    }
    return savedAgents().map(({id,name,updated,schedule,trigger})=>{
      const run=latest.get(id);
      return {id,name,updated,repeat:schedule?.repeat||trigger?.event||'manual',paused:Boolean((schedule||trigger)?.paused),
        status:run?runStatus(run):'No runs',lastRun:run?.updated};
    });
  }
  async function createReviewedAgent(request,scope,{name,task,repeat,time,date,event,filter,access=[],background=false,quiet=false}){
    scoutCheckRequest(request);
    if(typeof name!=='string'||!name.trim()||name.length>80||/[\r\n]/.test(name)||name.trim().toLowerCase()==='scout'||
      typeof task!=='string'||!task.trim()||task.length>3000)throw Error('Provide a short agent name and a task.');
    const items=savedAgents(),source=scope?.mode==='workspace'?'workspace':scope?.mode==='folder'?scope.readRoot:'';
    if(items.length>=50||items.some(item=>item.name.toLowerCase()===name.trim().toLowerCase()))throw Error('Check the agent limit and use a unique name.');
    const item={id:crypto.randomUUID(),name:name.trim(),description:'',skills:[],task:task.trim(),source,
      instructions:'Follow the task, cite the material used, and flag missing evidence.',updated:Date.now()};
    if(!Array.isArray(access) || access.some(k=>typeof k!=='string' || !Object.hasOwn(agentAutomation.access,k)) ||
       typeof background!=='boolean' || typeof quiet!=='boolean')throw Error('Check the sources and schedule.');
    const since=Date.now();
    if(repeat==='event'){
      if(typeof event!=='string' || event==='webhook' || !Object.hasOwn(agentAutomation.triggers,event) ||
          typeof filter!=='string' || filter.length>500)throw Error('Choose a supported trigger and a short filter.');
      const needed={mail_received:'mail',message_received:'messages',crm_changed:'crm'}[event];
      if(needed && !access.includes(needed))throw Error('This trigger requires '+agentAutomation.access[needed]+'.');
      item.trigger={event,since,...(filter.trim()?{conditions:filter.trim()}:{})};
    }else if(repeat!=='manual'){
      if(!['weekdays','daily','once'].includes(repeat)||typeof time!=='string')throw Error('Choose a local date and time or recurring schedule.');
      item.schedule={repeat,time,day:1,since,...(repeat==='once'?singleDate(date,time,since):{})};
      if(!validSchedule(item.schedule))throw Error('Use a local time in HH:MM format.');
    }
    if(repeat!=='manual'){
      item.access=[...new Set(access)];
      item.background=background;
      item.quiet=quiet;
      item.instructions+=' Check the condition against fresh evidence at run time. If the condition is false, skip the follow-up. If evidence is incomplete, report the gap. Prepare drafts only. Never assume that missing data means nobody replied.';
    }
    validateAgent(item,items);
    const sourceLabel=agentSource(item).label;
    const reads=repeat==='manual'?sourceLabel:readsLabel(item);
    const triggerLabel=automationLabel(item)+(item.trigger?.conditions?' · '+item.trigger.conditions:'');
    let when=repeat==='manual'?'Runs only when you choose Run.':triggerLabel+'. '+
      (item.background?'Briq saves a server copy of the selected workspace data to run while the app is closed. ':'Runs only while Briq is open. ')+
      'Uses model credits. No automatic sending.'+(item.quiet?' Skip empty reports.':'');
    await scoutApprove(request,['Create “'+item.name+'”?',item.task,'Reads from · '+reads,when].join('\n\n'),'Create agent',{
      label:'New agent',fields:[['Name',item.name],['Task',item.task],['Reads',reads],['Schedule',when]]
    });
    scoutCheckRequest(request);
    if(item.schedule?.repeat==='once' && item.schedule.at<=Date.now())throw Error('The scheduled time passed during review. Choose a later time.');
    if(sourceLabel!==agentSource(item).label||!sameScoutValue(items,savedAgents()))throw Error('The agents or source changed. Review again.');
    if(!agentsStore.saveChanges(items,[...items,item])||!savedAgents().some(a=>sameScoutValue(a,item)))
      throw Error('Could not verify the agent. Check Agents before retrying.');
    request.applied=true;
    let confirmed=true;
    if(item.background){
      try{
        const route=await agentRoute(item);
        if(route.model==='local' || route.model.startsWith('personal:'))throw Error('No hosted model.');
        if(!savedAgents().some(a=>sameScoutValue(a,item)))throw Error('Schedule changed.');
        await agentAutomation.sync(item,route);
        when=triggerLabel+'. Background schedule confirmed. No automatic sending.';
      }catch{
        confirmed=false;
        when=triggerLabel+'. Saved in Bots. Background scheduling is unconfirmed. Check Bots before relying on it.';
      }
    }
    request.agentReceipt={id:item.id,name:item.name,task:item.task,when};
    return {id:item.id,name:item.name,reads,when,confirmed};
  }
  async function scheduleExceptions(request,repeat,time){
    scoutCheckRequest(request);
    const before=savedAgents(),name='Workspace exceptions';
    if(before.some(a=>a.name.toLowerCase()===name.toLowerCase()))throw Error('This report already exists. Manage it in Agents.');
    if(before.length>=50)throw Error('Keep up to 50 agents.');
    const details='Review overdue tasks, deals, agent runs and code issues locally, '+(repeat==='daily'?'daily':'weekdays')+' at '+time+' while Briq is open. Results stay in your workspace. Pause or remove it in Agents.';
    await scoutApprove(request,details,'Schedule report',{label:'Schedule report',fields:[['Report',name],['Schedule',details]]});
    scoutCheckRequest(request);
    if(!sameScoutValue(before,savedAgents()))throw Error('Your agents changed. Check them and try again.');
    const item={id:crypto.randomUUID(),name,description:details,instructions:'Report exceptions. Do not change records.',
      task:'Show workspace exceptions',source:'workspace',skills:[],monitor:'exceptions',
      schedule:{repeat,time,day:1,since:Date.now()},updated:Date.now()};
    if(!agentsStore.saveChanges(before,[...before,item])||!savedAgents().some(a=>a.id===item.id))
      throw Error('Check Agents before retrying. Could not verify the schedule.');
    request.agentReceipt={id:item.id,name:item.name,task:item.task,when:scheduleLabel(item.schedule)};
    return 'I scheduled **'+name+'**. '+details;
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
      if(item.monitor==='exceptions'&&source.mode==='workspace'&&item.task==='Show workspace exceptions'){
        if(!writeAssistantMessage(assistantConversation(thread.id),'assistant',scoutExceptionReport(),{replyTo:promptId,finalAnswer:true}))
          throw Error('Could not deliver the exception report.');
        delivered(thread.id,true);
        return;
      }
      const route=await agentRoute(item);
      if(route.model==='local')throw Error('Choose a connected model in Settings → Chat so '+item.name+' can run on schedule.');
      const assignment=agentPrompt(item);
      if(assignment.length>12000)throw Error('Shorten this agent’s task, instructions, or skills before its next run.');
      const workspace=event?.workspace || await agentAutomation.snapshot(item,source);
      await scoutQueueJob(thread.id,route,assignment,'',null,source.folder || null,promptId,false,false,undefined,{missed:agentAutomation.hosted(item) && item.linked?'Background runs were unavailable, so nothing was sent or archived automatically.':undefined,workspace,quiet:item.quiet===true,...(item.apps?.length?{apps:item.apps.map(app=>app.id)}:{}),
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
    if(!thread || !agent || agent.notify==='off' || (agent.notify==='failures' && ok))return;
    const last=thread.content.at(-1);
    briqPreferences.notify('reminders',agent.name+(ok?' finished its run.':' couldn’t finish its run.'),undefined,
      ()=>window.showScoutReceipt?window.showScoutReceipt(id,last.id):openScoutHome(id));
  }
  function quietRun(thread){
    const open=contexts().some(owner=>owner.liveAgentChat?.()===thread.id);
    if(!open && thread.content.length===1 && save(files.filter(file=>file.id!==thread.id))){
      workspaceStorage.removeItem(scoutAgentRefKey(thread.id));
      return;
    }
    writeAssistantMessage(thread,'assistant','Nothing to report this time.',{replyTo:thread.content[0]?.id,finalAnswer:true,links:[],edits:[]});
    syncAssistantConversation();
  }
  function scheduledDays(){
    try{const days=JSON.parse(workspaceStorage.getItem(scheduleKey) || '{}');return days && typeof days==='object'?days:{};}catch{return {};}
  }
  function dueToday(item,now,days){
    const plan=item.schedule;
    if(!item.task || !plan || plan.paused)return false;
    if(plan.repeat==='once')return !!agentEvents.dueOccurrence(plan,plan.zone,now.getTime()) && days[item.id]!==plan.date;
    const weekday=now.getDay();
    if(!agentEvents.matchesDay(plan,localDayKey(now),weekday))return false;
    const [hour,minute]=plan.time.split(':').map(Number);
    const at=new Date(now.getFullYear(),now.getMonth(),now.getDate(),hour,minute).getTime();
    return at<=now.getTime() && at>plan.since && days[item.id]!==localDayKey(now);
  }
  let scheduling=false;
  async function runSchedules(){
    if(scheduling)return;
    scheduling=true;
    const check=async()=>{
      cleanupTrash();
      const hosted=await agentAutomation.syncHosted(savedAgents());
      const now=new Date();
      for(const item of savedAgents()){
        if(hosted.has(item.id) || item.tokenLimit || item.trigger?.event==='webhook' || !item.task)continue;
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
        workspaceStorage.setItem(scheduleKey,JSON.stringify({...kept,[item.id]:item.schedule.date || localDayKey(now)}));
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
    if(!plan.paused){
      plan.since=Date.now();
      if(plan.repeat==='once' && plan.at<=plan.since)
        return workspaceAlert('This one-time check has passed. Edit it to choose a new date and time.');
    }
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
    if(!reply || reply.agentStopped)return 'Stopped';
    if(reply.agentFailed || reply.retryable || ['failed','unknown'].includes(reply.agentDelivery?.state))return 'Needs attention';
    return reply.proposal?'Ready for review':reply.agentDelivery?.state==='sent'?'Sent':'Finished';
  }
  async function detachPlan(item){
    if(!await workspaceConfirm('Remove the '+(item.trigger?'trigger':'schedule')+' from “'+item.name+'”? The agent, task and chats will stay in Custom.','Remove automation'))return;
    const {schedule,trigger,background,linked,autoCrm,quiet,...rest}=item;
    if(!agentsStore.saveChanges([item],[{...rest,updated:Date.now()}]))return;
    agentConnect.forget(item);
    void scoutHost().runAgentSchedules?.();
    workspaceTools.go(trigger && workspaceTools.selection('Agents').section==='triggers'?'triggers':'automations');
  }
  function clearAgentRefs(item){
    for(const chat of agentChats(item))workspaceStorage.removeItem(scoutAgentRefKey(chat.id));
    if(!agentConnect.forget(item) && !agentAutomation.status(item.id).hosted)agentAutomation.drop(item.id);
  }
  async function removeAgent(item,items=savedAgents()){
    if(item.kind){
      if(await workspaceConfirm('Permanently delete “'+item.name+'”?','Delete') && bin.saveChanges([item],[]))workspaceTools.go('trash');
      return;
    }
    const chats=agentChats(item);
    const message='Delete agent “'+item.name+'”?'+(chats.length?' Its chats will stay and continue with Scout.':'');
    if(!await workspaceConfirm(message+impact([item]),'Delete'))return;
    if(!agentsStore.saveChanges(items,items.filter(row=>row.id!==item.id)))return;
    clearAgentRefs(item);
    void scoutHost().runAgentSchedules?.();
    refreshAssistantContext();
    workspaceTools.go(item.agentState==='trash'?'trash':'');
  }
  // Revision snapshots deliberately omit source access, grants and schedules.
  const definition=({name,description,instructions,task})=>({name,description,instructions,task});
  function rememberVersion(existing){
    const revisions=[{...definition(existing),skills:existing.skills,at:Date.now()},...(existing.revisions || [])].slice(0,8);
    return revisions;
  }
  function versions(item){
    if(!item.revisions?.length)return workspaceAlert('The previous version appears here after you save an edit.');
    toolDialog('Version history','Review version',form=>{
      const select=field('Before edit','select','',form);
      const preview=field('Instructions and task','textarea','',form);
      preview.readOnly=true;
      for(const [index,row] of item.revisions.entries())select.add(new Option(stamp(row.at)+' · '+row.name,index));
      select.onchange=()=>{
        const row=item.revisions[select.selectedIndex];
        preview.value=[row.instructions,row.task].filter(Boolean).join('\n\n');
      };
      select.onchange();
      note(form,'Review the previous instructions, task and skills before saving. Current permissions and schedule stay in place.');
      return ()=>item.revisions[select.selectedIndex];
    },revision=>{agentEditor(item,null,false,'',revision);return false;});
  }
  function exportBot(item){
    const blob=new Blob([JSON.stringify({format:'briq-agent-1',...definition(item)},null,2)],{type:'application/json'});
    const link=element('a');
    link.href=URL.createObjectURL(blob);link.download=item.name+'.json';link.click();
    setTimeout(()=>URL.revokeObjectURL(link.href),30000);
  }
  async function teamLibrary(item){
    try{
      const workspace=currentMessagesWorkspace();
      const {rooms}=await collabRequest('inbox',{},undefined,AbortSignal.timeout(10000));
      const available=rooms.filter(room=>room.kind!=='board');
      if(!available.length)return workspaceAlert('Join a conversation in Messages first.');
      const call=data=>agentAutomation.request('team-agents',data,workspace);
      toolDialog(item?'Share agent':'Team agents',item?'Share':'Open',form=>{
        const room=field('Conversation','select','',form);
        for(const row of available)room.add(new Option(row.name || 'Conversation',row.id));
        if(item){
          note(form,'Members can read and copy these instructions and task. No permissions, schedules, history or skills are shared.');
          const preview=field('Shared definition','textarea',[item.name,item.description,item.instructions,item.task].filter(Boolean).join('\\n\\n'),form);
          preview.readOnly=true;preview.rows=7;
        }
        return ()=>room.value;
      },async room=>{
        if(item){
          await call({mode:'publish',room,id:crypto.randomUUID(),agent:definition(item)});
          return;
        }
        const {agents}=await call({mode:'list',room});
        if(!agents.length)throw Error('No shared agents in this conversation.');
        toolDialog('Team agents','Continue',form=>{
          const pick=field('Agent','select','',form);
          for(const row of agents)pick.add(new Option(row.name,row.id));
          const preview=field('Instructions and task','textarea','',form);
          preview.readOnly=true;
          const remove=checkbox(form,'Stop sharing this copy',false);
          pick.onchange=()=>{
            const row=agents[pick.selectedIndex];
            preview.value=[row.instructions,row.task].filter(Boolean).join('\\n\\n');
            remove.parentElement.hidden=!row.mine;remove.checked=false;
          };
          pick.onchange();
          note(form,'Review these instructions before creating a private copy. Copies do not receive later changes.');
          return ()=>[agents[pick.selectedIndex],remove.checked];
        },async ([row,withdraw])=>{
          if(withdraw)return call({mode:'remove',room,id:row.id});
          agentEditor(null,{...definition(row),source:''});
          return false;
        });
        return false;
      });
    }catch(error){workspaceAlert(error.message);}
  }
  function importBot(){
    toolDialog('Import agent','Review',form=>{
      const file=field('Agent file','input','',form);
      file.type='file';file.accept='.json';file.required=true;
      note(form,'Review imported instructions before saving. No permissions or automations are imported.');
      return ()=>file.files[0];
    },async file=>{
      if(!file || file.size>50000)throw Error('Choose a Briq agent JSON file.');
      const row=JSON.parse(await file.text());
      if(row?.format!=='briq-agent-1' || !row.name || !row.instructions ||
        Object.entries({name:80,description:160,task:3000,instructions:4000}).some(([key,max])=>row[key]!==undefined && (typeof row[key]!=='string' || row[key].length>max)))
        throw Error('Invalid agent definition.');
      agentEditor(null,{...definition(row),source:''});
      return false;
    });
  }

  const chains=toolRecords('agentChains');
  function chainLibrary(){
    const rows=chains.read();
    toolDialog('Agent chains','Continue',form=>{
      const select=field('Chain','select','',form);
      select.add(new Option('New chain',''));
      for(const row of rows)select.add(new Option(row.name,row.id));
      const mode=field('Action','select','',form);
      for(const name of ['Run','Edit','Delete'])mode.add(new Option(name,name));
      mode.parentElement.hidden=true;
      select.onchange=()=>mode.parentElement.hidden=!select.value;
      return ()=>[rows.find(r=>r.id===select.value),mode.value];
    },async ([row,mode])=>{
      if(!row || mode==='Edit')editChain(row);
      else if(mode==='Delete'){
        if(await workspaceConfirm('Delete “'+row.name+'”?','Delete'))return chains.saveChanges([row],[]);
      }else sampleRun(row,row.steps);
      return false;
    });
  }
  function editChain(row){
    toolDialog('Agent chain','Save',form=>{
      const name=textField(form,'Name',row?.name,80);
      note(form,'Each agent receives the last output. Optional filters skip a step when the text does not match.');
      const entries=[];
      const add=step=>{
        const number=entries.length+1;
        const select=field('Agent '+number,'select','',form);
        select.add(new Option('Choose an agent',''));
        for(const bot of [...presets,...savedAgents()])select.add(new Option(bot.name,bot.id));
        select.value=step?.id || '';
        const task=field('Assignment','input',step?.task || '',form);
        task.maxLength=1000;
        const condition=field('Only if input contains','input',step?.condition || '',form);
        condition.maxLength=120;
        const exclude=checkbox(form,'Run only when absent',!!step?.exclude);
        entries.push(()=>({id:select.value,task:task.value.trim(),condition:condition.value.trim(),exclude:exclude.checked}));
        more.hidden=number>=8;
        form.append(more);
      };
      const more=button('Add step',()=>{add();form.append(form.querySelector('.dialog-actions'));});
      for(const step of row?.steps || [null,null])add(step);
      return ()=>({id:row?.id || crypto.randomUUID(),name:name.value.trim(),steps:entries.map(read=>read()).filter(step=>step.id)});
    },next=>{
      if(!next.name || !next.steps.length)throw Error('Name the chain and choose an agent.');
      return chains.saveChanges(row?[row]:[],[next]);
    });
  }
  const skillSamples=toolRecords('botSkillSamples');
  function sampleRun(item,steps,skill=false){
    toolDialog(steps?item.name:'Test with sample',steps?'Run chain':'Test',form=>{
      note(form,'The selected model receives only the instructions, sample and previous output. No workspace tools or delivery. Normal model usage applies.');
      const sample=textField(form,'Sample input','',4000,true);
      const output=field('Output','textarea','',form);
      output.readOnly=true;output.rows=7;
      const remember=skill && checkbox(form,'Keep this output as the latest example for this skill',false);
      const dialog=$('file-action-dialog');
      const controller=new AbortController();
      dialog.addEventListener('close',()=>controller.abort(),{once:true});
      return ()=>({input:sample.value.trim(),output,controller,saveExample:remember?.checked});
    },async ({input,output,controller,saveExample})=>{
      if(!input)throw Error('Enter a sample.');
      output.value='';
      const {model,reasoningEffort}=await agentRoute({task:input});
      if(model==='local')throw Error('Choose a connected model for this test.');
      for(const step of steps || [{id:item.id}]){
        const bot=steps?agentTools.find(step.id):item;
        if(!bot)throw Error('An agent is unavailable. Edit the chain before running it.');
        if(step.condition && input.toLowerCase().includes(step.condition.toLowerCase())===!!step.exclude){
          output.value+=bot.name+' — skipped\n';continue;
        }
        const assignment=[bot.instructions,...attachedSkills(bot).map(s=>s.instructions),step.task || bot.task].filter(Boolean).join('\n');
        const content='Return a sample result only. You cannot perform actions or access other data.\n'+assignment+'\n\nInput:\n'+input;
        if(content.length>12000)throw Error('Shorten the assignment or sample.');
        output.value+=bot.name+'\n';
        const response=await fetch(scoutEndpoint(),{method:'POST',headers:{'Content-Type':'application/json'},
          signal:AbortSignal.any([controller.signal,AbortSignal.timeout(60000)]),
          body:JSON.stringify({model,reasoningEffort,suiteAgent:false,allowActions:false,allowRead:false,allowFileEdit:false,
            messages:[{role:'user',content}],context:'',connectedApps:[]})});
        const result=await response.json();
        if(!response.ok || !result.text)throw Error(result.error || 'No sample output.');
        input=String(result.text);
        output.value+=input+'\n\n';
        if(saveExample && scoutSkills().some(s=>s.id===item.id)){
          const previous=skillSamples.read().filter(s=>s.id===item.id);
          if(skillSamples.saveChanges(previous,[{id:item.id,at:Date.now(),text:input.slice(0,1800)}]))change(scoutSkillsKey);
        }
      }
      return false;
    });
  }
  function impact(items){
    const ids=new Set(items.filter(item=>!item.kind).map(item=>item.id));
    if(!ids.size)return '';
    const affected=chains.read().filter(chain=>chain.steps.some(step=>ids.has(step.id)));
    const memories=scoutMemories().filter(memory=>ids.has(memory.agentId)).length;
    return (affected.length?' Affected chains will need another agent: '+affected.map(row=>row.name).join(', ')+'.':'')+
      (memories?' Agent-specific memories that will be unavailable: '+memories+'.':'');
  }
  function bulkAgents(items,section){
    if(!items.length)return workspaceAlert('No items to manage.');
    toolDialog('Manage items','Apply',form=>{
      const mode=field('Action','select','',form);
      if(section)mode.add(new Option('Restore',''));
      if(section!=='archived')mode.add(new Option('Archive','archived'));
      if(section!=='trash')mode.add(new Option('Move to Trash','trash'));
      if(!section && items.some(item=>automation(item)))mode.add(new Option('Pause automations','pause'));
      const ids=toolChecklist(form,'Select items',items);
      return ()=>[mode.value,items.filter(i=>ids().includes(i.id))];
    },async ([state,rows])=>{
      if(!rows.length)throw Error('Select at least one item.');
      if(state==='pause'){
        const active=rows.filter(row=>automation(row) && !automation(row).paused);
        if(!active.length)throw Error('Select an active schedule or trigger.');
        if(!await workspaceConfirm('Pause '+active.length+' active automations? Other items will stay unchanged.','Pause'))return false;
        const paused=active.map(row=>{
          const key=row.schedule?'schedule':'trigger';
          return {...row,[key]:{...row[key],paused:true},updated:Date.now()};
        });
        if(!agentsStore.saveChanges(active,paused))return false;
        void scoutHost().runAgentSchedules?.();
        refreshAssistantContext();workspaceTools.go(section);
        return;
      }
      const names=new Set(savedAgents().map(r=>r.name.toLowerCase()));
      if(!state)for(const row of rows.filter(r=>!r.kind)){
        const name=row.name.toLowerCase();
        if(names.has(name))throw Error('An agent named '+row.name+' already exists.');
        names.add(name);
      }
      if(!await workspaceConfirm((state==='trash'?'Move to Trash':state?'Archive':'Restore')+' '+rows.length+' items? Automations will stay paused.'+(state?impact(rows):''),'Continue'))return false;
      const agents=rows.filter(r=>!r.kind);
      if(agents.length && !agentsStore.saveChanges(agents,agents.map(item=>setState(item,state))))return false;
      for(const row of rows.filter(r=>r.kind))if(!moveResource(row,state))return false;
      void scoutHost().runAgentSchedules?.();
      refreshAssistantContext();workspaceTools.go(section);
    });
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
  const skillSummary=item=>item.description || item.instructions;
  const skillUsers=id=>savedAgents().filter(item=>item.skills.includes(id));
  function forgetSkill(id){
    const before=savedAgents(true);
    if(before.some(item=>item.skills.includes(id)))agentsStore.saveChanges(before,before.map(item=>item.skills.includes(id)?{...item,skills:item.skills.filter(skill=>skill!==id),updated:Date.now()}:item));
    const workflows=store.read();
    if(workflows.some(item=>item.skill===id))store.saveChanges(workflows,workflows.map(item=>item.skill===id?{...item,skill:''}:item));
  }
  async function deleteSkill(item,after){
    const users=savedAgents(true).filter(row=>row.skills.includes(item.id));
    const linked=store.read().filter(row=>row.skill===item.id);
    const used=users.length?' It will also be removed from '+(users.length===1?users[0].name:users.length+' agents')+'.':'';
    if(!await workspaceConfirm('Delete “'+item.name+'” from your skills and chats?'+used+(linked.length?' Linked workflows: '+linked.map(w=>w.name).join(', ')+'.':''),'Delete skill'))return false;
    if(!putAway('Skills',item,'trash'))return false;
    after?.();
    return true;
  }
  function useSkillInChat(item){
    if(!assistantConversation())openScoutHome();
    try{selectChatSkill(assistantThreadId,item.id,true);}
    catch(error){return workspaceAlert(error.message);}
    openScoutHome(assistantThreadId);
    $('assistant-prompt').focus();
  }
  function skillEditor(existing,preset,options={}){
    if(preset && typeof preset.after==='function' && preset.name==null && preset.instructions==null){
      options=preset;
      preset=undefined;
    }
    const before=scoutSkills();
    if(existing && !before.some(row=>row.id===existing.id && row.name===existing.name && row.instructions===existing.instructions && (row.description || '')===(existing.description || '')))
      return workspaceAlert('This skill changed. Reopen it to edit the latest version.');
    toolDialog(existing?'Edit skill':'New skill',existing?'Save changes':'Create skill',form=>{
      form.classList.add('agent-form');
      let template;
      if(!existing){
        template=field('Start from','select','',form);
        template.add(new Option('Blank skill',''));
        for(const item of skillTemplates)template.add(new Option(item.name,item.id));
      }
      const name=textField(form,'Name',existing?.name || preset?.name,80);
      const description=field('Description','input',existing?.description || preset?.description || '',form);
      description.maxLength=160;
      const instructions=textField(form,'Instructions',existing?.instructions || preset?.instructions,4000,true);
      instructions.rows=5;
      instructions.placeholder='How this skill should work';
      const help=element('div','','agent-help');
      const helpStatus=element('span');
      helpStatus.setAttribute('role','status');
      let undo;
      const writer=button('Write with AI',async()=>{
        if(undo!==undefined){instructions.value=undo;undo=undefined;labelWriter();helpStatus.textContent='';return;}
        const input={name:name.value.trim(),description:description.value.trim(),instructions:instructions.value.trim(),kind:'skill'};
        if(!input.name && !input.description && !input.instructions){helpStatus.textContent='Add a name or description first.';return;}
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
      const apply=item=>{
        name.value=item.name;description.value=item.description;instructions.value=item.instructions;
        undo=undefined;labelWriter();
      };
      if(template){
        template.onchange=()=>{const item=skillTemplates.find(row=>row.id===template.value);if(item)apply(item);};
        if(preset?.id && skillTemplates.includes(preset)){template.value=preset.id;apply(preset);}
      }
      return ()=>[name.value.trim(),instructions.value.trim(),description.value.trim()];
    },([name,instructions,description])=>{
      const saved=saveScoutSkill(existing,name,instructions,description);
      if(options.after)options.after(saved);
      else workspaceTools.go('skills',saved.id);
    });
  }
  const goTo=(section,id)=>()=>{
    workspaceTools.go(section,id);
    workspaceNavigation.scroller().scrollTo(0,0);
  };
  function dates(at){
    if(!at)return '';
    const date=new Date(at),now=new Date(),yesterday=new Date(now);
    yesterday.setDate(now.getDate()-1);
    if(localDayKey(date)===localDayKey(yesterday))return 'Yesterday';
    return date.toLocaleString(undefined,localDayKey(date)===localDayKey(now)?
      {hour:'numeric',minute:'2-digit'}:{month:'short',day:'numeric',year:date.getFullYear()===now.getFullYear()?undefined:'numeric'});
  }
  const symbol=icon=>{
    if(typeof icon==='object')return face(icon);
    const badge=element('i','','bot-symbol');
    badge.append(outlineIcon(icon));
    return badge;
  };
  function optionsButton(title,options){
    const control=iconAction(title,'more',()=>{});
    bindWorksheetMenu(control,()=>options.map(([label,action])=>({label,action})),true,title,true);
    return control;
  }
  function detail(page,section,title,icon,controls=[],options=[]){
    page.classList.add('bot-detail');
    const label=sections.find(s=>s[0]===section)[1];
    const header=element('header','','bot-heading');
    const back=iconAction(label,'back',goTo(section));
    const name=element('h2',title);
    name.title=title;
    for(const control of controls){
      if(control.textContent){control.title=control.ariaLabel=control.textContent;if(control.title.includes('permanently'))control.classList.add('bot-danger');}
    }
    header.append(back,symbol(icon),name,...controls);
    if(options.length)header.append(optionsButton('More options',options));
    const columns=element('div','','bot-columns'),main=element('div'),aside=element('aside');
    columns.append(main,aside);
    page.append(header,columns);
    return {main,aside};
  }
  function note(host,text){
    if(text)host.append(element('p',text,'bot-note'));
  }
  function part(host,title,text){
    const block=element('section','','bot-part');
    block.append(element('h3',title));
    note(block,text);
    host.append(block);
    return block;
  }
  function fact(host,icon,label,value='',open){
    const row=open?button('',open,'bot-fact'):element('div','','bot-fact');
    if(open)row.ariaLabel=label;
    row.append(typeof icon==='string'?outlineIcon(icon):face(icon),element('span',label));
    if(value)row.append(element('small',value));
    else if(open)row.append(element('small','›'));
    host.append(row);
  }
  function unavailable(page,section){
    const [,title,icon]=sections.find(s=>s[0]===section);
    workspaceTools.empty(page,icon,'Item unavailable','This item may have been moved or removed.',workspaceTools.action(title,goTo(section),'back'));
  }
  function directoryRow(list,{icon,name,summary,meta,open,options=[],control,status,label=name}){
    const row=element('article','','agents-entry bot-row');
    const main=button('',open,'agents-open');
    main.ariaLabel=label;
    const text=element('small',summary);
    text.title=summary;
    main.append(symbol(icon),element('strong',name),text);
    const end=element('div','','bot-meta');
    if(status)end.append(element('span',status,'bot-status'));
    if(meta)end.append(element('span',meta));
    end.title=[status,meta].filter(Boolean).join(' · ');
    main.querySelector('strong').title=name;
    row.append(main,end);
    if(control)row.append(control);
    if(options.length)row.append(optionsButton('Options for '+name,options));
    list.append(row);
    return row;
  }
  function runPreview(thread){
    if(!thread)return '';
    const first=thread.content.find(m=>m.role==='assistant');
    return (first?.text || thread.agentReason || thread.name || '').replace(/\s+/g,' ').trim();
  }
  function statusLine(state,text){
    const line=element('small','','bot-outcome');
    if(state){
      const tag=element('b',state);
      tag.dataset.state=state;
      line.append(tag,'  ·  ');
    }
    line.append(text);
    line.title=line.textContent;
    return line;
  }
  function latestOutcome(main,thread,item){
    const live=agentAutomation.status(item.id).runningId && agentAutomation.hosted(item);
    if(!thread && !live)return;
    const state=live?'Running':runStatus(thread);
    const panel=part(main,'Latest run');
    panel.classList.add('bot-highlight');
    panel.append(statusLine(state,live?'Background run':stamp(thread.updated)));
    if(!live){
      const text=runPreview(thread);
      note(panel,text.length>250?text.slice(0,247)+'…':text);
      const failure=state==='Needs attention' && logRecords().find(row=>row.thread?.id===thread.id && row.state==='Failed');
      if(failure)fact(panel,'activity','Review failure','',goTo('logs',failure.id));
      else fact(panel,'message','View result','',()=>openScoutHome(thread.id));
    }
  }
  function triggerConditions(trigger){
    const rules=[];
    if(trigger.match)rules.push((trigger.match.includes(',')?'Email contains any of ':'Email contains ')+'“'+trigger.match.split(',').map(s=>s.trim()).join('”, “')+'”');
    if(trigger.conditions)rules.push('Event contains '+(trigger.any?'any':'all')+' of “'+trigger.conditions.split(',').map(s=>s.trim()).join('”, “')+'”');
    return rules.join(' and ') || 'No extra conditions';
  }
  function retention(item){
    const since=Number(workspaceStorage.getItem(cleanupKey));
    if(!since || !item.deleteAfter || item.deleteAfter-30*86400000<since)return 'No automatic deletion';
    const days=Math.ceil((item.deleteAfter-Date.now())/86400000);
    return days<1?'Due for deletion':days+' day'+(days===1?'':'s')+' left';
  }
  const examplesByTemplate={
    admin:'Two items need attention today. Approve the travel request by noon and confirm the vendor renewal before 4 PM.',
    cleanup:'Found 18 recurring newsletters from 4 senders. Review these before archiving.',
    followup:'Maya asked for the revised quote on Monday. The thread has no reply yet.',
    urgent:'The supplier needs a delivery address by 3 PM to ship today.',
    vip:'Jordan asked for feedback on the launch plan before Friday.',
    signature:'The vendor agreement is ready for signature. It expires on Friday.',
    'crm-log':'Proposed update for Northwind — move the opportunity to Proposal sent and add a Friday follow-up.',
    pipeline:'Three open proposals have no next step. The oldest was sent 12 days ago.',
    renewals:'The annual design subscription renews on May 15 for $240.',
    replies:'Hi Sam, Thursday at 2 PM works for me. I’ll bring the revised plan.',
    prep:'Decide on a release date. Bring the QA report and confirm who owns the rollout.',
    triage:'Start with the checkout bug. It blocks testing for two teams.',
    catchup:'The team chose Friday for the pilot. Maya still needs the final copy.',
    news:'Two vendors announced offline editing this week. Both updates are in public beta.',
    watch:'The pricing page now lists a 14-day trial. It previously listed 7 days.',
    'stripe-revenue':'Revenue was $12,400 this week, up 8% from last week.',
    'shopify-sales':'142 orders generated $9,840 in sales. The average order was $69.30.',
    'hubspot-pipeline':'Four deals entered negotiation. Two deals have no follow-up date.',
    'eng-digest':'Seven changes merged this week. Two pull requests are waiting for review.',
    writer:'We’re opening the pilot on Friday. Sign up by Thursday to join the first group.',
    lookup:'The help center lists a 30-day return window for unopened products.'
  };
  function nextSchedule(item,compact=false){
    const plan=item.schedule;
    if(plan.paused)return 'Paused';
    const now=new Date(),days=scheduledDays();
    if(plan.repeat==='once')return days[item.id]===plan.date?'Already run':plan.at>now?stamp(new Date(plan.at)):now-plan.at<86400000?'Due':'Past';
    const [hour,minute]=plan.time.split(':').map(Number);
    for(let i=0;i<=62;i++){
      const date=new Date(now.getFullYear(),now.getMonth(),now.getDate()+i,hour,minute);
      if(date>now && dueToday(item,date,days))return compact?date.toLocaleString(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):stamp(date);
    }
    return 'Pending';
  }
  async function testEvent(item){
    const input=await workspacePrompt('Enter a sample '+(item.trigger.event==='mail_received'?'email subject or sender':'event name')+'. This test won’t run the agent.');
    if(!input?.trim())return;
    const now=Date.now(),type=item.trigger.event;
    const before={calendar:[],forms:{sample:0},crm:[],at:now-1000,overdue:[],tasks:type==='task_done'?{sample:'Open'}:{},files:type==='file_changed'?{sample:now-2000}:{},rooms:{},mail:[]};
    const sample={id:'sample',name:input,title:input,updated:now};
    const workspace={tasks:[{...sample,status:type==='task_done'?'Done':'Open',due:'2000-01-01'}],
      events:[{...sample,type:'meeting',startAt:now+1799500,endAt:now}],crm:[sample],files:[{...sample,type:'Form',responses:1}],mail:[{...sample,subject:input,at:now}],messages:[{...sample,unread:1}]};
    const matches=type==='webhook'?agentEvents.matchesConditions(input,item.trigger.conditions,item.trigger.any):
      agentEvents.detectEvents(type,before,workspace,agentAutomation.zone(),now,item.trigger.match,item.trigger.conditions,item.trigger.any).length>0;
    workspaceAlert(matches?'Sample matches the trigger. No action was run.':'Sample does not match the trigger.');
  }
  function skillDetail(page,id){
    const preset=skillTemplates.find(s=>s.id===id);
    const item=preset || scoutSkills().find(s=>s.id===id);
    if(!item)return unavailable(page,'skills');
    const {action}=workspaceTools;
    const test=async()=>{
      const input=await workspacePrompt('Enter a sample for this skill. Open in a new chat for review before sending.');
      if(!input?.trim())return;
      openScoutHome();
      if(!preset)selectChatSkill(assistantThreadId,id,true);
      const prompt=$('assistant-prompt');
      prompt.value=(preset?item.instructions+'\n\n':'')+input.trim();
      prompt.dispatchEvent(new Event('input',{bubbles:true}));
      prompt.focus();
    };
    const controls=[action('Test',test,'play'),preset?action('Use skill',()=>skillEditor(null,item),'plus'):action('Edit',()=>skillEditor(item),'draft')];
    const {main,aside}=detail(page,'skills',item.name,item.icon || 'skill',controls,preset?[]:[
      ['Archive',async()=>{if(await workspaceConfirm('Archive and detach this skill?','Archive') && putAway('Skills',item,'archived'))workspaceTools.go('skills');}],
      ['Test with sample',()=>sampleRun(item,null,true)],['Use in this chat',()=>useSkillInChat(item)],['Delete',()=>deleteSkill(item,goTo('skills'))]]);
    const info=part(main,'Instructions',item.description);
    note(info,item.instructions);
    const example={
      brief:['The customer approved Friday. Send the plan today.','Launch approved for Friday. Send the plan today.'],
      'meeting-notes':['We agreed to launch Friday. Maya will send the plan.','Decision — Launch Friday. Follow-up — Maya sends the plan.'],
      status:['Design is ready. QA needs the build.','Design complete. QA is waiting for the build.'],
      rewrite:['We are writing to inform you that the meeting is canceled.','The meeting is canceled.'],
      checklist:['Review the budget and send it to Mia.','☐ Review the budget\n☐ Send it to Mia']
    }[id];
    if(example){part(main,'Example input',example[0]);part(main,'Example output',example[1]);}
    if(!preset){
      const recent=skillSamples.read().find(s=>s.id===item.id);
      const block=part(main,'Latest saved test',recent?.text || 'No saved sample yet.');
      if(recent){block.classList.add('bot-highlight');fact(block,'recent','Tested',stamp(recent.at));}
      fact(block,'play','Test with sample','',()=>sampleRun(item,null,true));
    }
    const used=part(aside,'Used by agents'),users=skillUsers(id);
    if(!users.length)note(used,'No agents use this skill yet.');
    for(const agent of users)fact(used,agent,agent.name,'',goTo('agent',agent.id));
    part(aside,'Permissions','Skills do not grant access to tools or accounts.');
  }

  const memoryId=(item,index)=>item.id || 'memory-'+item.at+'-'+index;
  function memoryEditor(existing){
    toolDialog(existing?'Edit memory':'New memory','Save memory',form=>{
      const title=textField(form,'Title',existing?.title,80);
      title.required=false;
      const text=textField(form,'Memory',existing?.text || '',500,true);
      const scope=field('Project','select','',form);
      scope.add(new Option('All projects',''));
      for(const folder of files.filter(isScoutWorkspace))scope.add(new Option(folder.name,folder.id));
      const agent=field('Use in','select','',form);
      agent.add(new Option('Scout and all agents',''));
      for(const bot of [...presets,...savedAgents()])agent.add(new Option(bot.name,bot.id));
      for(const [control,key] of [[scope,existing?.project],[agent,existing?.agentId]]){
        if(key && ![...control.options].some(o=>o.value===key))control.add(new Option('Unavailable',key));
        control.value=key || '';
      }
      const until=field('Expires after','input','',form);
      until.type='date';
      if(existing?.expires)until.value=localDayKey(new Date(existing.expires-1));
      form.append(element('p','Applies to future requests after sync. Existing chats and past results stay unchanged.'));
      return ()=>({text:text.value.trim(),title:title.value.trim(),project:scope.value || null,agentId:agent.value || null,
        expires:until.value?new Date(until.value+'T23:59:59.999').getTime()+1:null});
    },({text,title,project,agentId,expires})=>{
      const rows=scoutMemories();
      const index=existing?rows.findIndex(r=>JSON.stringify(r)===JSON.stringify(existing)):-1;
      if(existing && index<0)throw Error('This memory changed. Reopen it to edit the latest version.');
      if(!text || (!existing && rows.length>=100))throw Error('Enter a memory and keep up to 100 entries.');
      if(rows.some((r,i)=>i!==index && r.text===text && r.project===project && (r.agentId || null)===agentId))throw Error('This memory is already saved.');
      const next={...existing,project,agentId,expires,id:existing?.id || crypto.randomUUID(),title,text,at:Date.now()};
      if(existing)rows[index]=next;else rows.push(next);
      workspaceStorage.setItem(scoutMemoryKey,JSON.stringify(rows));
      change(scoutMemoryKey);void scoutHost().runAgentSchedules?.();
      workspaceTools.go('memory',existing?next.id:null);
    });
  }
  async function forgetMemory(item){
    if(!await workspaceConfirm('Forget “'+item.text+'”?','Forget'))return;
    const rows=scoutMemories();
    const index=rows.findIndex(r=>JSON.stringify(r)===JSON.stringify(item));
    if(index<0)return workspaceAlert('This memory changed. Reopen it to try again.');
    rows.splice(index,1);
    workspaceStorage.setItem(scoutMemoryKey,JSON.stringify(rows));
    change(scoutMemoryKey);void scoutHost().runAgentSchedules?.();
    workspaceTools.go('memory');
  }
  function memoryDetail(page,id){
    const item=scoutMemories().find((m,i)=>memoryId(m,i)===id);
    if(!item)return unavailable(page,'memory');
    const {action}=workspaceTools;
    const {main,aside}=detail(page,'memory',item.title || scoutMemoryLabel(item),'brain',[action('Edit',()=>memoryEditor(item),'draft')]);
    part(main,'Saved information',item.text);
    const source=files.find(f=>f.assistantChat && !f.trash && f.id===item.thread);
    if(source)fact(part(main,'Original conversation'),'message',source.name,'',()=>openScoutHome(source.id));
    const access=part(aside,'Access');
    fact(access,'profile','Scope',scoutMemoryLabel(item));
    if(!item.agentId)fact(access,'agents','Available to','Scout and all agents');
    fact(access,'recent','Origin',source?'Conversation':item.thread?'Conversation unavailable':'Saved memory');
    if(!item.expires)fact(access,'calendar','Expires','Never');
    if(item.agentId)fact(access,'agents','Agent',agentTools.find(item.agentId)?.name || 'Unavailable');
    if(item.expires)fact(access,'recent',item.expires<=Date.now()?'Expired':'Expires',stamp(item.expires));
    fact(access,'brain','Memory',workspacePreference('assistantMemory')==='true'?'On':'Off');
    if(item.at)fact(part(aside,'Details'),'recent','Updated',stamp(item.at));
    aside.append(action('Forget memory',()=>forgetMemory(item),'trash'));
  }

  const builtInTemplates=[...catalog.flatMap(([,rows])=>rows),...templates.filter(t=>['writer','lookup'].includes(t.id))];
  const templateRows=()=>[...templateStore.read(),...builtInTemplates];
  const useTemplate=item=>item.group && !templates.some(t=>t.id===item.id)?enableAutomation(item):agentEditor(null,item);
  function templateDetail(page,id,section){
    const item=templateRows().find(t=>t.id===id);
    if(!item)return unavailable(page,section);
    const preview=section==='automations';
    const {main,aside}=detail(page,section,item.name,item,[workspaceTools.action(preview?'Set up':'Use template',()=>preview?enableAutomation(item):useTemplate(item),'plus')],[
      ['Duplicate template',()=>newTemplate(item)],
      ...(templateStore.read().some(t=>t.id===id)?[['Edit template',()=>newTemplate(item,true)],['Archive',()=>{if(putAway('Templates',item,'archived'))workspaceTools.go('templates');}],['Delete template',async()=>{
        if(await workspaceConfirm('Delete this template? Existing agents will stay.','Delete') && putAway('Templates',item,'trash'))workspaceTools.go('templates');
      }]]:[])]);
    const example=item.example || examplesByTemplate[item.id];
    if(example)part(main,'Example output',example).classList.add('bot-highlight');
    part(main,'Overview',item.description || item.name);
    part(main,'Instructions',item.instructions);
    if(item.task)part(main,'Task',item.task);
    const sources=part(aside,'Connections');
    for(const key of item.access || [])fact(sources,'plug',agentAutomation.access[key] || key);
    if(item.calendar)fact(sources,'calendar','Calendar','If connected');
    if(item.appsFrom)fact(sources,'plug','Connected apps',item.appsFrom);
    if(sources.childElementCount===1)note(sources,'No additional connections required.');
    const defaults=part(aside,'Defaults');
    fact(defaults,'scheduledMail','Run',item.when?automationLabel(planOf(item)):'Manually');
    if(item.ask)fact(defaults,'draft','Required input',item.ask.label);
    if(item.quiet)note(defaults,'Stays quiet when there’s nothing to report.');
  }
  function inactiveDetail(page,id,section){
    const items=savedAgents(true),item=[...items,...bin.read()].find(r=>r.id===id && r.agentState===section);
    if(!item)return unavailable(page,section);
    const {action}=workspaceTools;
    const archived=section==='archived';
    if(item.kind){
      const {main,aside}=detail(page,section,item.name,item,[action('Restore',()=>moveAgent(item,null),'undo'),
        archived?action('Move to Trash',()=>moveAgent(item,'trash'),'trash'):action('Delete permanently',()=>removeAgent(item),'trash')]);
      part(main,item.kind,item.value.instructions || item.value.prompt);
      if(item.value.task)part(main,'Task',item.value.task);
      part(aside,archived?'Archived':'Deleted',stamp(item.updated));
      fact(aside,'folder','Original location',item.kind);
      if(!archived)fact(aside,'recent','Retention',retention(item));
      if(item.kind==='Skills')note(aside,'Restored skills must be reattached manually.');
      return;
    }
    const controls=[action('Restore',()=>moveAgent(item,null),'undo'),archived?action('Duplicate',()=>copyAgent(item),'copy'):
      action('Delete permanently',()=>removeAgent(item,items),'trash')];
    const {main,aside}=detail(page,section,item.name,item,controls);
    part(main,archived?'Archived agent':'Deleted agent','Read-only. Restore this agent to edit it or start a new chat.');
    part(main,'Instructions',item.instructions);
    if(item.task)part(main,'Task',item.task);
    const history=agentChats(item);
    if(history.length){
      const recent=part(main,'History');
      for(const chat of history.slice(0,20))fact(recent,'message',chat.name,dates(chat.updated));
    }
    const info=part(aside,'Details');
    if(item.updated)fact(info,archived?'archive':'trash',archived?'Archived':'Deleted',stamp(item.updated));
    fact(info,'folder','Original location','Custom');
    if(automation(item))fact(info,'scheduledMail',automationLabel(item),'Paused');
    if(archived)part(main,'After restoration',automation(item)?'Returns to Custom. The automation stays paused until you resume it.':'Returns to Custom with its instructions and existing chats.');
    else{
      fact(info,'recent','Retention',retention(item));
      part(main,'What stays in Briq',history.length?history.length+' conversation'+(history.length===1?' stays':'s stay')+' in Scout. Shared skills stay in your library.':'Shared skills stay in your library. No linked conversations were found.');
    }
    if(archived)aside.append(action('Move to Trash',()=>moveAgent(item,'trash'),'trash'));
    else part(aside,'Permanent deletion','Deleting this agent permanently cannot be undone. Its chats will stay in Scout.');
  }
  async function stopHosted(item,id){
    if(!await workspaceConfirm('Discard this run and block pending delivery? Processing may continue until the model returns.','Stop'))return;
    try{await agentAutomation.request('cancel',{id:item.id,run:id});void scoutHost().runAgentSchedules?.();}
    catch(error){workspaceAlert(error.message);}
  }
  async function webhookKey(item,revoke){
    if(!await workspaceConfirm(revoke?'Revoke access for the current webhook key?':'Issue a local webhook key? Anyone with it can trigger this agent. The previous key stops working.','Continue'))return;
    try{
      const {token}=await agentAutomation.request('webhook-key',{id:item.id,revoke});
      if(token)toolDialog('Local webhook','Done',form=>{
        note(form,'Save this authorization header now. Changing the trigger or pausing it invalidates this key.');
        const value=field('Authorization','input','Bearer '+token,form);
        value.readOnly=true;value.onclick=()=>value.select();
        return ()=>null;
      },()=>true);
    }catch(error){workspaceAlert(error.message);}
  }
  function logRecords(){
    const records=[];
    const jobs=[...scoutPending(),...contexts().flatMap(owner=>owner.liveScoutRequests?.() || [])];
    for(const thread of files){
      if(!thread.assistantChat || thread.trash)continue;
      const assigned=thread.agentRun || workspaceStorage.getItem(scoutAgentRefKey(thread.id));
      const pending=new Map(jobs.filter(job=>job.thread===thread.id && (assigned || job.planned || job.execution && job.execution!=='foreground')).map(job=>[job.promptId,job]));
      if(!assigned && !pending.size && !thread.content.some(m=>m.scoutJob || m.activity))continue;
      const agent=chatAgent(thread.id);
      let prompt;
      for(const message of thread.content){
        if(message.role==='user')prompt=message;
        const job=pending.get(message.id);
        // One log entry per request, even when an intermediate receipt
        // already exists while the worker or an approval is still pending.
        if(!job && (message.role!=='assistant' || pending.has(message.replyTo) ||
            !assigned && !message.scoutJob && !message.activity))continue;
        const source=message.replyTo?thread.content.find(m=>m.id===message.replyTo) || prompt:prompt;
        const at=message.agentFinishedAt || message.at || job?.at || thread.updated;
        const state=job?'Running':message.agentStopped?'Stopped':message.retryable || message.agentFailed || ['failed','unknown'].includes(message.agentDelivery?.state)?'Failed':'Completed';
        const id=thread.id+'_'+(source?.id || message.id);
        const name=agent?.name || thread.name || 'Scout';
        records.push({thread,message,source,agent,id,state,at,name,job});
      }
    }
    for(const agent of savedAgents().filter(agentAutomation.hosted)){
      const {runningId,runningAt,progress,execution,observedStart}=agentAutomation.status(agent.id);
      if(runningId && !files.some(f=>f.id===runningId))records.push({id:'running-'+runningId,hostedId:runningId,
        agent,name:agent.name,at:runningAt || agent.updated,state:'Running',message:{text:agent.task},
        job:{...progress,execution,observedStart,origin:'automation',at:runningAt,retries:(progress?.attempt || 1)-1}});
    }
    return records.sort((a,b)=>b.at-a.at);
  }
  function openLog(record){
    openScoutHome(record.thread.id);
    scoutFocusReceipt(record.thread.id,record.message.id);
  }
  function usageEstimate(host,usage){
    if(!usage.measured || !usage.tokens)return;
    const panel=element('details','','bot-estimate');
    panel.append(element('summary','Estimate token cost'));
    const split=usage.input+usage.output===usage.tokens;
    const cached=Math.min(usage.cached || 0,usage.input || 0);
    const counts=split?[['Input',usage.input-cached],['Cached input',cached],['Output',usage.output]]:[['Blended',usage.tokens]];
    note(panel,'Enter USD per million tokens. Excludes tools and unreported usage.');
    const result=element('output');
    const fields=[];
    for(const [name,count] of counts){
      if(!count)continue;
      const row=element('label',name+' · '+count.toLocaleString());
      const rate=element('input');
      rate.type='number';rate.min='0';rate.step='any';rate.placeholder='Rate';
      row.append(rate);panel.append(row);
      fields.push({rate,count});
    }
    panel.oninput=()=>{
      const total=fields.reduce((n,{rate,count})=>n+rate.valueAsNumber*count/1e6,0);
      result.textContent=Number.isFinite(total) && fields.every(({rate})=>rate.validity.valid)?
        'Estimated cost · '+total.toLocaleString('en-US',{style:'currency',currency:'USD',maximumFractionDigits:6}):'';
    };
    panel.append(result);host.append(panel);
  }
  function timing(host,record){
    const {job,agent,source,message}=record;
    const origin=job?.origin || message.agentOrigin;
    const execution=job?.execution || message.agentExecution;
    const start=job?.observedStart || message.agentStartedAt || (job?.execution==='foreground'?source?.at:job?.at) || source?.at;
    const end=message.agentFinishedAt || message.at;
    if(origin)fact(host,'message','Input',{voice:'Call Scout',text:'Chat',automation:'Automation'}[origin]);
    if(execution)fact(host,'activity','Worker',{local:'Local server',hosted:'Cloud',foreground:'This tab'}[execution]);
    if(job && start){
      fact(host,'recent','Elapsed','…');
      scoutLiveClock(host.lastElementChild.lastElementChild,()=>{
        const last=record.hostedId?agentAutomation.status(agent.id).checkedAt:
          job.id?scoutPending().find(item=>item.id===job.id)?.checkedAt || job.at:null;
        return last && Date.now()-last>20000?'Checking status…':scoutRuns.duration(Date.now()-start);
      });
      fact(host,'activity','Phase',job.phase || 'Running');
    }else if(message.agentExpired)fact(host,'recent','Worker','Timed out');
    else if(start && end>=start && (!message.scoutJob || message.agentFinishedAt)){
      const elapsed=message.agentElapsedMs ?? end-start;
      fact(host,'recent','Elapsed',elapsed<1000?'<1s':scoutRuns.duration(elapsed));
    }
    const count=job?.stepCount ?? message.agentStepCount ?? message.activity?.steps?.length;
    if(count!=null)fact(host,'checkmark','Steps',String(count));
    const lag=job?.lagMs ?? message.agentLagMs;
    if(lag!=null)fact(host,'scheduledMail','Start delay',Math.ceil(lag/1000)+' s');
    const retries=job?.retries ?? message.agentRetries;
    if(retries)fact(host,'recent','Retries',String(retries));
    const usage=job?.usage || message.agentUsage;
    if(usage){
      fact(host,'activity','Model responses',String(usage.requests));
      fact(host,'activity','Reported tokens',usage.measured?String(usage.tokens)+(usage.measured<usage.requests?' (partial)':''):'Unavailable');
      if(!job)usageEstimate(host,usage);
    }
  }
  function logDetail(page,id){
    const record=logRecords().find(row=>row.id===id || id==='running-'+row.thread?.id);
    if(!record)return unavailable(page,'logs');
    const {source,message,thread,agent,state,at,name}=record;
    const controls=[];
    if(record.hostedId){
      const {main,aside}=detail(page,'logs',name,agent,record.job.committing?[]:[workspaceTools.action('Stop',()=>stopHosted(agent,record.hostedId),'close')]);
      part(main,'Running',agent.task);
      fact(main,'recent','Started',stamp(at));
      timing(part(aside,'Run details'),record);
      return;
    }
    if(state==='Running')controls.push(workspaceTools.action('Stop',async()=>{
      if(!await workspaceConfirm('Stop this run? Completed actions cannot be undone.','Stop'))return;
      const job=scoutPending().find(j=>j.thread===thread.id && j.promptId===source?.id);
      if(contexts().some(c=>c.stopBotRequest?.(thread.id,source?.id)))return;
      if(job && !job.live){
        try{await scoutStopJob(job);}catch(error){return workspaceAlert(error.message);}
      }else return workspaceAlert('This run is committing an action or is active in another tab.');
      runsChanged();
    },'stop'));
    if(source?.text && state!=='Running')controls.push(workspaceTools.action('Rerun',async()=>{
      const prompt=agent?'Run this request in a new chat using current settings?':'The original agent is unavailable. Rerun this request with Scout instead?';
      if(!await workspaceConfirm(prompt+' Attachments are not copied.\n\n'+source.text,'Rerun'))return;
      openScoutHome(null,{agent});
      if(agent && chatAgent(assistantThreadId)?.id!==agent.id)return;
      $('assistant-prompt').value=source.text;
      await sendAssistantMessage(source.text);
    },'play'));
    const {main,aside}=detail(page,'logs',name,agent || 'activity',controls);
    part(main,'Original request',source?.text || thread.name);
    const activity=part(main,'Activity');
    activity.classList.add('bot-timeline');
    if(source?.at)fact(activity,'message','Request received',stamp(source.at));
    if(thread.agentReason)note(activity,thread.agentReason);
    for(const step of message.agentSteps || [])fact(activity,'checkmark',stepNames[step] || step);
    fact(activity,'activity',state,stamp(at));
    if(state!=='Running')part(main,state==='Failed'?'Error':'Result',message.text || 'Open the conversation to review this result.').classList.add('bot-highlight');
    if(state==='Failed'){
      const problem=message.text || '';
      const advice=message.agentDelivery?.state==='unknown'?'Check the destination before rerunning. Delivery could have succeeded.':
        /access|sign in|connect|permission/i.test(problem)?'Check the connected account and source permissions before rerunning.':
        /quota|limit|budget/i.test(problem)?'Review usage limits and wait for capacity before rerunning.':
        'Review the original request and available sources before rerunning.';
      note(main.lastElementChild,advice);
    }
    const sources=[...new Set([...(source?.attachmentNames || []),...(message.agentSteps || []).map(k=>({
      read_files:'Workspace files',search_files:'Workspace files',list_tasks:'Tasks',read_calendar:'Calendar',read_mail:'Email',read_sent_mail:'Sent mail',read_crm:'CRM',read_messages:'Messages',search_web:'Public web',read_web_page:'Public web',read_app:'Connected apps',find_email:'Email',open_email:'Email',previous_runs:'Previous runs'
    })[k]).filter(Boolean)])];
    if(sources.length)part(aside,'Sources',sources.join(' · '));
    const info=part(aside,'Run details');
    fact(info,'activity','Status',state);
    if(source?.at)fact(info,'recent','Started',stamp(message.agentStartedAt || source.at));
    timing(info,record);
    if(thread.agentRun)fact(info,'scheduledMail','Source',thread.agentRun);
    aside.append(workspaceTools.action('Open conversation',()=>openLog(record),'message'));
  }
  function reminderDetail(page,id,section){
    const rule=(briqPreferences.get('rules') || []).find(r=>r.id===id);
    if(!rule)return unavailable(page,section);
    const {main,aside}=detail(page,section,rule.message,'bell',[
      workspaceTools.action('Edit',()=>triggerEditor(rule),'draft'),
      switchControl(id,rule.message,rule.enabled,()=>briqPreferences.changeRule(id))
    ],[['Remove reminder',()=>{briqPreferences.changeRule(id,true);workspaceTools.go(section);}]]);
    part(main,'When',rule.trigger==='daily'?'Daily at '+scheduleTime(rule.time):'When Briq opens');
    part(main,'Then',rule.message);
    part(aside,'Delivery','Reminder on this device while Briq is open.');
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
  const stepNames={search_files:'Searched files',read_files:'Read files',list_tasks:'Checked tasks',read_calendar:'Checked calendar',
    read_mail:'Read email',read_sent_mail:'Read sent email',read_crm:'Checked CRM',read_messages:'Read messages',previous_runs:'Reviewed earlier runs',search_web:'Searched the web',read_web_page:'Read a web page',
    read_app:'Read a connected app',find_email:'Searched email',open_email:'Opened an email'};
  function unlinkApp(id){
    const before=savedAgents();
    if(!before.some(row=>row.apps?.some(app=>app.id===id)))return;
    agentsStore.saveChanges(before,before.map(row=>{
      if(!row.apps?.some(app=>app.id===id))return row;
      const {apps,...rest}=row,left=apps.filter(app=>app.id!==id);
      return left.length?{...rest,apps:left}:rest;
    }));
  }
  function renderAgent(page,id,section=''){
    const {action,heading,toolRow}=workspaceTools;
    const items=savedAgents(),preset=presetById(id);
    const item=preset || items.find(row=>row.id===id);
    if(!item || (section && !automation(item)) || (section==='triggers' && !item.trigger))return unavailable(page,section);
    const plan=automation(item),chats=agentChats(item),trigger=section==='triggers';
    const run=()=>runAgent(item).catch(e=>workspaceAlert(e.message));
    const controls=[],options=[['Chat',()=>chatWithAgent(item)]];
    options.push(['Test with sample',()=>sampleRun(item)],['Export agent',()=>exportBot(item)],['Share agent',()=>teamLibrary(item)]);
    if(!preset)options.push(['Duplicate',()=>copyAgent(item)],['Schedule',()=>agentEditor(item,null,false,'schedule')],
      ['Version history',()=>versions(item)]);
    if(trigger)controls.push(action('Test',()=>testEvent(item),'play'));
    else if(item.task)controls.push(action(section?'Run now':'Run',run,'play'));
    else controls.push(action('Chat',()=>chatWithAgent(item),'composeChat'));
    if(!preset){
      controls.push(action('Edit',()=>agentEditor(item),'draft'));
      options.push(['Archive',()=>moveAgent(item,'archived')],['Move to Trash',()=>moveAgent(item,'trash')]);
    }else controls.push(action('Customize',()=>copyAgent(item),'sliders'));
    if(section)controls.push(planSwitch(item,items));
    const {main,aside}=detail(page,section,item.name,trigger?triggerIcon(item):item,controls,options);
    if(!section){
      latestOutcome(main,chats.find(chat=>chat.agentRun),item);
      const info=part(main,'Instructions',item.description);
      note(info,item.instructions);
      if(item.task)part(main,'Task',item.task);
      const recent=part(main,'Recent conversations');
      const conversations=chats.filter(chat=>!chat.agentRun);
      if(!conversations.length)note(recent,'No conversations yet.');
      for(const chat of conversations.slice(0,20))fact(recent,'message',chat.name || 'Chat',dates(chat.updated),()=>openScoutHome(chat.id));
    }else{
      fact(part(aside,'Agent'),item,item.name,'',goTo('agent',id));
      if(trigger){
        const flow=part(main,'Trigger sequence');
        flow.classList.add('bot-sequence');
        for(const [title,text] of [['When',automationLabel(item).replace(/^When (.)/,(_,first)=>first.toUpperCase())],['If',triggerConditions(item.trigger)],['Then',item.task]]){
          const step=element('div');
          step.append(element('strong',title));
          note(step,text);
          flow.append(step);
        }
        latestOutcome(main,chats.find(chat=>chat.agentRun==='event'),item);
      }else{
        latestOutcome(main,chats.find(chat=>chat.agentRun),item);
        part(main,'Task',item.task);
        if(item.schedule){
          const schedule=part(main,'Schedule');
          fact(schedule,'recent','Repeat',repeats[item.schedule.repeat]+(item.schedule.repeat==='weekly'?' · '+weekdays[item.schedule.day]:''));
          fact(schedule,'calendar','Time',scheduleTime(item.schedule.time));
          fact(schedule,'globe','Time zone',agentAutomation.zone());
          fact(schedule,'scheduledMail','Next run',nextSchedule(item));
        }else fact(part(main,'Trigger'),'activity',automationLabel(item),'',goTo('triggers',item.id));
      }
    }
    const sources=part(aside,'Sources');
    if(item.source){
      try{fact(sources,'folder',agentSource(item).label);}catch{note(sources,'Unavailable folder');}
    }
    for(const key of item.access || [])fact(sources,{mail:'mail',calendar:'calendar',messages:'message',crm:'people'}[key] || 'plug',agentAutomation.access[key] || key);
    for(const app of item.apps || [])fact(sources,'plug',app.name);
    fact(sources,'globe','Public web',navigator.onLine?'':'Offline');
    if(item.access?.some(k=>['mail','calendar'].includes(k)))fact(sources,'plug','Check connections','',async()=>{
      const lines=[];
      for(const key of item.access.filter(k=>['mail','calendar'].includes(k))){
        try{
          const states=key==='mail'?await getMailAccounts():Object.values(await getCalendarAccounts());
          lines.push(agentAutomation.access[key]+' — '+(states.some(s=>s?.connected)?'Connected':'Connect in Settings'));
        }catch{lines.push(agentAutomation.access[key]+' — Could not check connection');}
      }
      workspaceAlert(lines.join('\n'));
    });
    if(!section){
      const skills=part(aside,'Skills');
      const attached=attachedSkills(item);
      if(!preset)fact(skills,'plus','Manage skills','',()=>scoutSkills().length?agentEditor(item,null,false,'skills'):skillEditor());
      if(!attached.length)note(skills,item.skills.length?'The saved skills are unavailable.':'No skills attached.');
      for(const skill of attached)fact(skills,'skill',skill.name,'',goTo('skills',skill.id));
    }
    if(plan){
      const kind=item.schedule?'schedule':'trigger';
      const task=part(aside,section?'Delivery':'Automations & triggers');
      if(!section)fact(task,'scheduledMail',automationLabel(item),plan.paused?'Paused':'Active',goTo(item.schedule?'automations':'triggers',item.id));
      if(plan.paused)fact(task,'play','Test with sample','',()=>sampleRun(item));
      const status=agentAutomation.status(item.id);
      if(!plan.paused)note(task,status.hosted && item.background?(status.execution==='hosted'?'Runs in the cloud while Briq is closed.':
        status.execution==='local'?'Runs while the local server is awake.':'Checking the background worker.'):
        item.tokenLimit || item.trigger?.event==='webhook'?'Waiting for background sync.':'Runs while Briq is open.');
      if(item.linked || item.background)agentConnect.peek();
      for(const line of agentConnect.describe(item))note(task,line);
      if(!agentConnect.automatic(item) && !item.autoCrm)note(task,'Results are drafts for you to review.');
      if(agentConnect.needsApproval(item))note(task,'Automatic actions are on hold. Choose Edit to approve the changes.');
      if(!plan.paused && agentConnect.problemOf(item.id))note(task,'Briq can’t check for new activity. '+agentConnect.problemOf(item.id));
      if(item.trigger?.conditions)note(task,'Match '+(item.trigger.any?'any':'all')+' of '+item.trigger.conditions);
      if(item.trigger)note(task,'Up to '+(item.dailyLimit || 8)+' event runs per day.');
      if(item.trigger?.event==='webhook'){
        note(task,'Authenticated workspace POST · /api/collab?space=agents&action=webhook');
        note(task,JSON.stringify({id:item.id,eventId:'unique UUID per event',text:'Event data'}));
        if(!plan.paused && ['localhost','127.0.0.1'].includes(location.hostname)){
          fact(task,'plug','Create local webhook key','',()=>webhookKey(item,false));
          fact(task,'close','Revoke local webhook key','',()=>webhookKey(item,true));
        }
      }
      if(item.tokenLimit)note(task,'Daily threshold · '+item.tokenLimit+' reported tokens. In-progress runs may exceed this amount.');
      if(status.history?.length){
        const usage=part(aside,'Background history');
        if(status.balance)note(usage,status.balance.day+' · '+status.balance.requests+' model requests · '+status.balance.tokens+' reported tokens');
        for(const row of status.history.slice(0,6)){
          const details=[row.state,Math.ceil((row.finishedAt-row.at)/1000)+' s',row.stepCount && row.stepCount+(row.stepCount===1?' step':' steps'),
            row.lagMs!=null && 'delay '+Math.ceil(row.lagMs/1000)+' s'].filter(Boolean);
          fact(usage,'recent',stamp(row.at),details.join(' · '));
        }
      }
      if(status.runningId){
        fact(task,'activity','Running',status.progress?.phase || 'Running',goTo('logs','running-'+status.runningId));
        if(!status.progress?.committing)task.append(action('Stop background run',()=>stopHosted(item,status.runningId),'close'));
      }
      if(item.trigger?.match && !trigger)note(task,'Only for email mentioning '+item.trigger.match+'.');
      if(item.quiet)note(task,'Quiet runs appear in background history without a new chat.');
      if(!plan.paused && item.background && status.error)note(task,(status.hosted?'The latest changes haven’t reached Briq’s server yet and will be retried. ':'Background runs are unavailable right now. ')+status.error+
        (item.linked && !status.hosted?' Runs made while Briq is open don’t send or archive anything automatically.':''));
      if(!section)task.append(action((plan.paused?'Resume ':'Pause ')+kind,()=>toggleSchedule(item,items),'scheduledMail'));
    }
    if(item.task){
      const runs=chats.filter(chat=>chat.agentRun);
      const history=element('section','','tool-related');
      const remembered=agentAutomation.memory(item).length;
      heading(history,'Runs',...(remembered && !preset?[action('Clear memory',()=>clearMemory(item,items),'brain')]:[]));
      if(!runs.length)history.append(element('p','No runs yet.'));
      else if(remembered)history.append(element('p','Each new run can refer to the last '+remembered+(remembered===1?' result.':' results.')));
      for(const run of runs.slice(0,20)){
        const reply=run.content.find(message=>message.role==='assistant');
        const state=reply?.agentStopped?'Stopped':runStatus(run);
        const steps=[...new Set(reply?.agentSteps || [])].map(step=>stepNames[step]).filter(Boolean);
        const elapsed=reply?.agentFinishedAt || (!reply?.scoutJob && reply?.at);
        const detail=[state,{scheduled:'Scheduled',event:'Triggered'}[run.agentRun] || 'Manual',elapsed && run.content[0]?.at && Math.max(0,Math.ceil((elapsed-run.content[0].at)/1000))+' s',stamp(run.content[0]?.at || run.updated),
          run.agentReason?.split('\n')[0],steps.join(', ')].filter(Boolean).join(' · ');
        const row=toolRow(history,'activity',reply && state!=='Running'?reply.text.replace(/\s+/g,' ').slice(0,120):item.task.slice(0,120),detail,()=>openScoutHome(run.id));
        row.dataset.agentRun=run.id;
      }
      main.append(history);
    }
  }
  function planSwitch(item,items){
    const plan=automation(item);
    const control=switchControl(item.id,item.name,!plan.paused,()=>toggleSchedule(item,items));
    control.title=(plan.paused?'Resume ':'Pause ')+(item.schedule?'schedule':'trigger');
    return control;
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
  let focusSwitch=null,libraryQuery='';
  function showAutomations(){
    const here=workspaceTools.selection('Agents');
    if(view==='Agents' && here.section==='automations' && !here.id)change(agentsStore.key);
    else workspaceTools.go('automations');
  }
  function openAutomation(item){
    goTo('automations',item.id)();
  }
  const planOf=(preset,time=preset.time || '09:00',day=preset.day ?? 1,match=preset.match || '')=>Object.hasOwn(repeats,preset.when)?
    {schedule:{repeat:preset.when,time,day,since:Date.now()}}:{trigger:{event:preset.when,since:Date.now(),...(match?{match}:{})}};
  const installed=(preset,items)=>items.find(item=>item.template===preset.id || item.name.toLowerCase()===preset.name.toLowerCase());
  function enableAutomation(preset){
    const ask=preset.ask,timed=Object.hasOwn(repeats,preset.when);

    const live=preset.when==='mail_received';
    const draft={source:preset.source ?? 'workspace',access:presetAccess(preset)};
    const required=['email','group'].includes(preset.deliver);
    const taskFor=value=>ask && value?preset.task.replace('{input}',()=>value):preset.task;
    const newId=crypto.randomUUID();
    toolDialog(preset.name,'Turn on',form=>{
      form.classList.add('agent-form','automation-setup');
      form.append(element('p',preset.description,'automation-intro'));
      let input;
      if(ask){
        input=textField(form,ask.label,'',300);
        input.placeholder=ask.placeholder;
      }
      let day,time;
      if(timed){
        const row=element('div','','automation-when');
        form.append(row);
        if(preset.when==='weekly'){
          day=field('Day','select','',row);
          weekdays.forEach((label,index)=>day.add(new Option('Every '+label,String(index))));
          day.value=String(preset.day ?? 1);
        }
        time=field(preset.when==='weekly'?'Local time':repeats[preset.when]+' at','input',preset.time,row);
        time.type='time';time.required=true;
      }else form.append(element('p','Runs '+agentAutomation.triggers[preset.when].toLowerCase()+'. At most 8 runs a day, at least 10 minutes apart.'));
      const apps=agentConnect.appPicker(form,{prefer:preset.appsFrom,show:Boolean(preset.appsFrom)});
      const mailbox=element('p','','automation-warning');
      mailbox.hidden=true;mailbox.setAttribute('role','status');
      form.append(mailbox);
      if(draft.access.includes('mail'))getMailAccounts().then(accounts=>{
        if(!accounts.some(account=>account.connected)){
          mailbox.textContent='No mailbox is connected yet. Connect Gmail or Outlook in Mail so this automation has email to read.';
          mailbox.hidden=false;
        }
      }).catch(()=>{});
      const extra=draft.access.includes('crm')?' Unless you allow automatic changes, CRM updates wait for your approval.':preset.archive?' You review what to archive unless you allow it automatically.':'';
      const sources=preset.appsFrom && preset.appsFrom!=='any'?{...draft,apps:[{name:{stripe:'Stripe',shopify:'Shopify',hubspot:'HubSpot',github:'GitHub'}[preset.appsFrom]}]}:draft;
      form.append(element('p','Reads from '+readsLabel(sources)+'.'+(preset.quiet?' You only hear from it when there is something to report.':'')+extra,'agent-note'));
      const background=checkbox(form,'Run when Briq is closed',true);
      const note=element('p','','agent-note');
      form.append(note);
      const delivery=agentConnect.deliveryPicker(form,{prefer:preset.deliver || null,require:required});
      const explain=()=>{
        note.textContent=background.checked?(draft.source || draft.access.includes('crm')?'Briq stores a copy of the workspace data this uses on its server so it can run while the app is closed.':'Briq runs this on its server, even while the app is closed.')+
          (draft.access.includes('mail')?' Each run reads fresh email.':'')+(/_received$/.test(preset.when)?' Briq checks for updates about every 15 minutes.':''):'This automation runs only while Briq is open.';
        delivery.update({automated:true,background:background.checked,access:draft.access,archive:Boolean(preset.archive)});
      };
      background.onchange=explain;explain();
      const values=()=>({value:(input?.value || '').trim(),time:time?.value,day:day?Number(day.value):undefined,background:background.checked});
      const read=()=>({...values(),apps:preset.appsFrom?apps.read():[],choice:delivery.read()});
      const more=element('div','','agent-help');
      more.append(button('Customize',()=>{
        const now=values();
        const match=ask?.match?now.value:preset.match || '';
        const task=ask && !now.value?preset.task.replace('{input}','['+ask.label.toLowerCase()+']'):taskFor(now.value);
        agentEditor(null,{...preset,...delivery.peek(),chosen:preset.id,task,access:draft.access,apps:apps.peek(),time:now.time || preset.time,day:now.day ?? preset.day,match,background:now.background},true);
      },'agent-help-button'));
      form.append(more);
      return read;
    },async values=>{
      if(ask && !values.value)throw Error('Fill in “'+ask.label+'”.');
      if(ask?.match && !values.value.split(',').some(word=>word.trim()))throw Error('Add at least one name or email address.');
      if(ask?.url){
        let url;
        try{url=new URL(/^[a-z]+:/i.test(values.value)?values.value:'https://'+values.value);}catch{}
        if(url?.protocol!=='https:' || !url.hostname.includes('.'))throw Error('Enter a public https address.');
        values.value=url.href;
      }
      if(preset.appsFrom && preset.appsFrom!=='any' && !values.apps.length)throw Error('Connect and select the app this automation reads.');
      const before=savedAgents();
      const item={id:newId,name:preset.name,description:preset.description,instructions:preset.instructions,skills:[],
        task:taskFor(values.value),source:draft.source,
        ...planOf(preset,values.time,values.day ?? preset.day ?? 1,ask?.match?values.value:preset.match || ''),
        ...(draft.access.length?{access:draft.access}:{}),...(values.apps.length?{apps:values.apps}:{}),...(values.background?{background:true}:{}),
        ...(preset.quiet?{quiet:true}:{}),template:preset.id,updated:Date.now()};
      validateAgent(item,before);
      if(values.background && before.filter(agentAutomation.hosted).length>=20)throw Error('Up to 20 automations can run while Briq is closed. Uncheck that option or turn another one off.');
      const {model}=await agentRoute(item);
      if(model==='local')throw Error('Choose a connected model in Settings → Chat to turn on automations.');
      const latest=savedAgents();
      validateAgent(item,latest);
      if(!await agentConnect.commit(item,values.choice,null,()=>agentsStore.saveChanges(latest,[...latest,item])))return false;
      refreshAssistantContext();
      showAutomations();
      void scoutHost().runAgentSchedules?.();
    });
  }
  function iconAction(label,icon,run){
    const control=button('',run,'automation-icon');
    control.ariaLabel=label;control.title=label;
    control.append(outlineIcon(icon));
    return control;
  }
  function switchControl(key,label,on,run){
    const control=button('',()=>{focusSwitch=key;run();focusSwitch=null;},'automation-switch');
    control.setAttribute('role','switch');
    control.setAttribute('aria-checked',String(on));
    control.ariaLabel=label;
    control.dataset.switch=key;
    control.append(element('span'));
    return control;
  }
  const templateColors=new Map(builtInTemplates
    .map((item,index)=>[item.id,index%botColors.length]));
  function face(item){
    const avatar=element('i','','agents-face');
    const key=item.template || item.id;
    const preset=presets.findIndex(row=>row.id===key);
    const index=preset>=0?preset:templateColors.get(key) ?? Array.from(key).reduce((n,c)=>n+c.charCodeAt(0),0)%botColors.length;
    avatar.dataset.botColor=index;
    paintFace(avatar,index);
    return avatar;
  }
  function paintFace(avatar,index){
    const {body,eyes}=botColors[index];
    avatar.style.setProperty('--face-dark','#'+body);
    avatar.style.setProperty('--face-light','#'+body);
    avatar.style.setProperty('--face-eyes','#'+eyes);
  }
  // Filtering or sorting can bring two related shades together.
  function separateBotColors(list){
    const families=['blue','warm','purple','green','pink','green','purple','warm','blue','pink','blue','green'];
    let previous;
    for(const avatar of list.querySelectorAll(':scope > :not([hidden]) .agents-open > .agents-face')){
      let index=Number(avatar.dataset.botColor);
      if(families[index]===previous)index=(index+1)%botColors.length;
      paintFace(avatar,index);
      previous=families[index];
    }
  }
  function compactSchedule(item){
    if(item.trigger)return ({
      mail_received:'New email',message_received:'New message',meeting_ended:'Meeting ends',
      task_overdue:'Task overdue',task_added:'Task added',task_done:'Task completed',
      file_created:'File created',file_changed:'File changed'
    })[item.trigger.event] || automationLabel(item);
    if(!item.schedule)return 'Never';
    const {repeat,day,time}=item.schedule;
    const frequency=repeat==='once'?item.schedule.date:repeat==='monthly'?'Monthly · '+item.schedule.monthDay:repeat==='custom'?item.schedule.days.map(d=>weekdays[d].slice(0,3)).join(', '):repeat==='weekly'?weekdays[day].slice(0,3):repeats[repeat];
    return frequency+' · '+scheduleTime(time).replace(/:00(?=\s)/,'');
  }
  function automationRow(list,item,task,when,toggle,actions,state=''){
    const row=element('article','','agents-entry automation-row');
    const name=item.name || item.message;
    const open=button('',actions[0].action,'agents-open');
    open.ariaLabel=actions[0].label+' '+name;
    const label=element('strong',name),summary=element('small',task);
    label.title=name;
    summary.title=task;
    if(state)summary.prepend(element('b',state),' · ');
    open.append(face(item),label,summary);
    const timing=element('span',when,'automation-timing');
    timing.title=automationLabel(item) || when;
    const more=iconAction('Options for '+name,'more',()=>{});
    bindWorksheetMenu(more,()=>actions,true,name,true);
    row.append(open,timing,toggle,more);
    list.append(row);
    return row;
  }
  function automationCard(grid,{title,icon,description,when,whenIcon,state,off,open,controls}){
    const card=element('article','','automation-card');
    if(off)card.dataset.off='';
    const head=element('h4');
    const link=button('',open,'automation-title');
    link.append(outlineIcon(icon),element('span',title));
    head.append(link);
    const foot=element('footer');
    const meta=element('span','','automation-meta');
    meta.append(outlineIcon(whenIcon),element('span',when));
    if(state)meta.append(element('em',state));
    const actions=element('span','','automation-actions');
    actions.append(...controls);
    foot.append(meta,actions);
    card.append(head,element('p',description,'automation-summary'),foot);
    grid.append(card);
  }
  const triggerIcon=plan=>plan.schedule?'recent':plan.trigger.event==='mail_received'?'mail':plan.trigger.event==='message_received'?'message':'workflow';
  const templateIcon=item=>catalog.flatMap(([,rows])=>rows).find(row=>row.id===item.template)?.icon || allTemplates.find(row=>row.id===item.template)?.icon || 'agents';
  function presetCard(grid,preset,items){
    const plan=planOf(preset),mine=installed(preset,items);
    const setup=()=>enableAutomation(preset);
    const controls=[mine?workspaceTools.action('Added',()=>openAutomation(mine),'checkmark'):workspaceTools.action('Add',setup,'plus')];
    controls[0].ariaLabel=mine?'Open '+preset.name:'Add '+preset.name;
    automationCard(grid,{title:preset.name,icon:preset.icon,description:preset.description,when:automationLabel(plan),
      whenIcon:triggerIcon(plan),open:mine?()=>openAutomation(mine):setup,controls});
  }
  function renderLibrary(page,items){
    const search=element('input','','automation-search');
    search.type='search';search.placeholder='Search automations';search.ariaLabel='Search automations';search.value=libraryQuery;
    const results=element('div');
    page.append(search,results);
    const draw=()=>{
      results.replaceChildren();
      libraryQuery=search.value;
      const query=libraryQuery;
      const words=query.toLowerCase().split(/\s+/).filter(Boolean);
      for(const [group,rows] of catalog){
        const shown=rows.filter(row=>{
          const hay=[group,row.name,row.description,automationLabel(planOf(row))].join(' ').toLowerCase();
          return words.every(word=>hay.includes(word));
        });
        if(!shown.length)continue;
        const block=element('section','','automation-group');
        const grid=element('div','','automation-grid');
        block.append(element('h3',group,'automation-heading'),grid);
        for(const row of shown)presetCard(grid,row,items);
        results.append(block);
      }
      if(!results.childElementCount)workspaceTools.empty(results,'find','No matching automations','Try another search or write your own.',
        workspaceTools.action('New automation',()=>agentEditor(null,null,true),'plus'));
    };
    search.oninput=draw;
    draw();
  }
  function renderAutomations(page,tabId,triggersOnly=false,grid){
    const section=triggersOnly?'triggers':'automations';
    page.classList.add('automations-page');
    const items=savedAgents();
    agentConnect.peek();
    getCalendarAccounts().catch(()=>{});
    if(tabId==='library')return renderLibrary(page,items);
    if(tabId==='apps')return agentConnect.renderApps(page,items);
    const mine=items.filter(item=>item.task && (triggersOnly?item.trigger:automation(item)));
    const rules=briqPreferences.get('rules') || [];
    if(rules.length && briqPreferences.get('reminders')===false)page.append(element('p','Reminders are off in Settings → Notifications.','tool-domain'));

    for(const item of mine){
      const plan=automation(item);
      const chats=agentChats(item);
      const last=chats.find(chat=>chat.agentRun);
      const state=last?runStatus(last):'';
      const warning=!plan.paused && agentConnect.needsApproval(item)?'Approve again':
        !plan.paused && agentConnect.problemOf(item.id)?'Needs attention':
        ['Running','Needs attention','Ready for review'].includes(state)?state:'';
      const open=goTo(section,item.id);
      const row=automationRow(grid,item,item.task,compactSchedule(item),
        planSwitch(item,items),[{label:'View',action:open},{label:'Edit',action:()=>agentEditor(item)},
          {label:'Remove automation',action:()=>detachPlan(item)}],warning);
      row.dataset.keywords=[relatedText(item),state,runPreview(last)].join(' ');
      const timing=row.querySelector('.automation-timing');
      if(item.schedule && !plan.paused)timing.title+=' · Next run '+nextSchedule(item);
      const target=!plan.paused && agentConnect.grantOf(item.id)?.delivery;
      if(item.trigger){
        const event=chats.find(chat=>chat.agentRun==='event');
        timing.title+=' · '+triggerConditions(item.trigger)+' · Last triggered: '+(event?stamp(event.content[0]?.at || event.updated):'Never');
      }
      if(target)timing.title+=' · '+(agentConnect.automatic(item)?'Sends to ':'For ')+target.label;
      if(state)timing.title+=' · '+state;
      row.dataset.keywords+=' '+timing.title;
      row.querySelector('.agents-open').ariaDescription=timing.title;
      row.dataset.category=plan.paused?'Paused':'Active';
      if(triggersOnly){
        row.querySelector('.agents-face').replaceWith(symbol(triggerIcon(item)));
        row.querySelector('.agents-open').title=triggerConditions(item.trigger);
      }
    }
    for(const rule of rules){
      const when=rule.trigger==='daily' && rule.time?compactSchedule({schedule:{repeat:'daily',time:rule.time}}):'On app open';
      const row=automationRow(grid,rule,'Reminder on this device while Briq is open.',when,
        switchControl(rule.id,rule.message,Boolean(rule.enabled),()=>briqPreferences.changeRule(rule.id)),[
          {label:'View',action:goTo(section,'reminder-'+rule.id)},
          {label:'Edit reminder',action:()=>triggerEditor(rule)},
          {label:'Remove reminder',action:()=>briqPreferences.changeRule(rule.id,true)}]);
      row.dataset.category=rule.enabled?'Active':'Paused';
      row.querySelector('.agents-face').replaceWith(symbol('bell'));
    }
    if(!triggersOnly && workspaceStorage.getItem(hiddenKey)!=='1'){
      for(const preset of library.filter(p=>p.starter && !installed(p,items))){
        const setup=()=>enableAutomation(preset);
        const row=automationRow(grid,preset,preset.rowTask || preset.description,compactSchedule(planOf(preset)),
          switchControl('preset-'+preset.id,preset.name,false,setup),[
            {label:'Preview',action:goTo(section,'preset-'+preset.id)},{label:'Set up',action:setup}]);
        row.dataset.category='Suggested';
      }
    }
    if(focusSwitch){const key=focusSwitch;queueMicrotask(()=>[...page.querySelectorAll('[data-switch]')].find(node=>node.dataset.switch===key)?.focus());}
  }
  let directoryRequest=null;
  function relatedText(item){
    return [item.name,item.description,item.instructions,item.task,item.schedule || item.trigger?compactSchedule(item):'',
      item.trigger?triggerConditions(item.trigger):'',...(item.skills?attachedSkills(item).map(skill=>skill.name):[])].join(' ');
  }
  function renderDirectory(page,section){

    const request=!section && directoryRequest;

    const {go,action,empty}=workspaceTools;
    const items=savedAgents(true);
    const active=items.filter(item=>!item.agentState);
    const initial=active.length && workspaceStorage.getItem(viewKey)==='Custom'?'Custom':'General';
    const viewName=section==='archived'?'Archived':section==='trash'?'Trash':request?.name || initial;
    const general=viewName==='General';
    const visible=general?presets:section?[...items,...bin.read()].filter(item=>item.agentState===section):active;
    const featured=new Set(presets.slice(0,6).map(item=>item.id));
    const selection=new Map(visibility.read().map(row=>[row.id,row.visible===true]));
    const isShown=item=>selection.get(item.id) ?? (!general || featured.has(item.id));
    let sort=request?.sort || 'default';
    const bar=element('header','','agents-bar'),list=element('div','','agents-list');
    const search=element('input','','automation-search');
    search.type='search';search.placeholder=search.ariaLabel='Search agents';search.hidden=true;
    const menu=(control,label,entries)=>{
      bindWorksheetMenu(control,()=>entries().map(([label,action])=>({label,action})),true,label,true);
      return control;
    };
    const choose=(name,options={})=>{
      workspaceStorage.setItem(viewKey,name);
      // Pass an explicit choice through this navigation only, including an empty Custom list.
      directoryRequest={name,...options};
      try{
        if(section)go();
        else {page.replaceChildren();renderDirectory(page,'');}
        workspaceNavigation.scroller().scrollTo(0,0);
      }finally{directoryRequest=null;}
    };
    const dropdown=(text,icon,label,entries)=>{
      const control=action(text,()=>{},icon);
      control.append(outlineIcon('chevronDown'));
      return menu(control,label,entries);
    };
    const duplicate=()=>toolDialog('Duplicate existing agent','Continue',form=>{
      const select=field('Agent','select','',form);
      const options=[...active,...presets];
      for(const item of options)select.add(new Option(item.name+(presetById(item.id)?' · General':' · Custom'),item.id));
      return ()=>options.find(item=>item.id===select.value);
    },item=>{copyAgent(item);return false;});
    const customize=iconAction('Organize','sliders',()=>{
      const dialog=element('dialog','','hub-picker agents-picker');
      const top=element('header');
      const close=iconAction('Close','close',()=>dialog.close());
      close.className='icon-button';
      dialog.ariaLabel='Organize';
      top.append(element('strong','Organize'),close);
      dialog.append(top);
      for(const item of visible){
        const entry=element('div','','agents-choice');
        const label=element('label'),toggle=element('input');
        toggle.type='checkbox';
        toggle.checked=isShown(item);
        toggle.onchange=()=>{
          const before=visibility.read();
          const after=before.filter(row=>row.id!==item.id);
          after.push({id:item.id,visible:toggle.checked});
          if(!visibility.saveChanges(before,after)){toggle.checked=isShown(item);return;}
          selection.set(item.id,toggle.checked);
          draw();
        };
        label.append(face(item),element('span',item.name),toggle);
        entry.append(label);
        if(general){
          const add=iconAction('Add '+item.name+' to Custom','plus',()=>{
            dialog.close();copyAgent(item);
          });
          add.className='icon-button';
          entry.append(add);
        }
        dialog.append(entry);
      }
      if(!visible.length)dialog.append(element('p','No custom agents yet.'));
      dialog.onclose=()=>dialog.remove();
      document.body.append(dialog);
      dialog.showModal();
    });
    customize.setAttribute('aria-haspopup','dialog');
    const find=iconAction('Search agents','find',()=>{

      search.hidden=!search.hidden;search.value='';draw();if(!search.hidden)search.focus();
    });
    search.oninput=()=>draw();
    search.onkeydown=e=>{if(e.key==='Escape'){find.click();find.focus();}};
    const createOptions=()=>[['New agent',()=>agentEditor()],['New template',()=>newTemplate()],
      ['Create from template',()=>go('templates')],['Duplicate existing agent',duplicate]];
    let type='';
    if(section){
      const icon=section==='trash'?'trash':'archive';
      const label='All '+viewName.toLowerCase();
      const selector=dropdown(label,icon,'Filter '+viewName,()=>
        [label,'Agents','Automations','Triggers'].map(name=>[name,()=>{
          type=name===label?'':name;
          selector.replaceChildren(outlineIcon(icon),document.createTextNode(name),outlineIcon('chevronDown'));
          draw();
        }]));
      bar.append(selector);
    }else bar.append(dropdown(viewName,'agents','Agent views',()=>
      ['General','Custom'].map(name=>[name,()=>choose(name)])));
    bar.append(dropdown('New','plus','Create agent',createOptions));
    if(!section)bar.append(customize);
    const order=value=>{

      sort=value;
      draw();
    };
    bar.append(find,menu(iconAction('Agent list options','more',()=>{}),'Agent list options',()=>
      [['Sort by name',()=>order('name')],['Last run',()=>order('last')],['Default order',()=>order('default')],
        ['Saved workflows',()=>showWorkflows(section, general?null:visible)]]));
    page.prepend(bar);

    const last=new Map(),latest=new Map();
    for(const file of files){
      if(!file.agentRun || !file.assistantChat || file.trash)continue;
      const id=workspaceStorage.getItem(scoutAgentRefKey(file.id));
      if(id && file.updated>(last.get(id)||0)){last.set(id,file.updated);latest.set(id,file);}
    }
    page.append(search,list);
    function draw(){
      list.replaceChildren();
      const query=search.value.trim().toLowerCase();
      const shown=visible.filter(item=>(section || isShown(item)) &&
        (!type || type===(item.kind || (item.trigger?'Triggers':item.schedule?'Automations':'Agents'))) &&
        (!query || [relatedText(item),agentSummary(item),runPreview(latest.get(item.id)),item.kind].join(' ').toLowerCase().includes(query)));
      if(sort==='name')shown.sort((a,b)=>a.name.localeCompare(b.name));
      if(sort==='last')shown.sort((a,b)=>(last.get(b.id)||0)-(last.get(a.id)||0));
      for(const item of shown){
        const row=element('div','','agents-entry');
        const show=goTo(section || 'agent',item.id);
        const open=button('',show,'agents-open');
        open.ariaLabel=item.name;
        const previous=latest.get(item.id);
        const state=section?'':agentAutomation.hosted(item) && agentAutomation.status(item.id).runningId?'Running':previous?runStatus(previous):'';
        const summary=section?(item.kind || (item.trigger?'Trigger':item.schedule?'Automation':'Agent')):
          item.description || item.task || item.instructions;
        const title=element('strong',item.name);
        title.title=item.name;
        open.append(face(item),title,statusLine(['Running','Needs attention','Ready for review'].includes(state)?state:'',summary));
        const at=section?item.updated:last.get(item.id);
        const time=element('time',section==='trash'?retention(item).replace('No automatic deletion','Kept'):dates(at));
        time.title=section==='trash'?retention(item):at?(section?'Archived · ':'Last run · ')+stamp(at):'No runs yet';
        row.append(open,time);
        const run=async()=>{
          try{if(item.task)await runAgent(item);else chatWithAgent(item);}
          catch(error){workspaceAlert(error.message);}
        };
        const primary=section?action('Restore',()=>moveAgent(item,null),'undo'):action('Run',run,'play');
        primary.ariaLabel=(section?'Restore ':'Run ')+item.name;
        primary.title=section?'Restore':'Run';
        const more=menu(iconAction('Options for '+item.name,'more',()=>{}),item.name,()=>{
          const trash=['Move to Trash',()=>moveAgent(item,'trash')];
          if(section)return [['Restore',()=>moveAgent(item,null)],section==='trash'?['Delete permanently',()=>removeAgent(item,items)]:trash];
          return [['Chat',()=>chatWithAgent(item)],['View details',show],...(general?[]:[
            ['Edit',()=>agentEditor(item)],['Duplicate',()=>copyAgent(item)],['Archive',()=>moveAgent(item,'archived')],trash])];
        });
        row.append(primary,more);
        list.append(row);
      }
      separateBotColors(list);
      if(!section && query){
        const other=general?active:presets.filter(isShown);
        const matches=other.filter(item=>relatedText(item).toLowerCase().includes(query));
        const related=[];
        for(const skill of scoutSkills())if([skill.name,skill.description,skill.instructions].join(' ').toLowerCase().includes(query))
          related.push({name:skill.name,icon:'skill',summary:skillSummary(skill),meta:'Skill',open:goTo('skills',skill.id)});
        for(const item of templateRows())if(relatedText(item).toLowerCase().includes(query))
          related.push({name:item.name,icon:item,summary:item.description || item.task,meta:'Template',open:goTo('templates',item.id)});
        for(const item of matches.reverse())related.unshift({name:item.name,icon:item,summary:item.description || item.task,
          meta:general?'Custom':'General',open:goTo('agent',item.id)});
        if(related.length){
          list.append(element('h3','Related results','bot-related'));
          for(const result of related)directoryRow(list,result);
          return;
        }
      }
      if(!section && !general && !visible.length){
        list.append(element('p','No custom agents yet','agents-empty'));
        return;
      }
      if(!shown.length)empty(list,'agents',query || type?'No matching agents':visible.length?'All agents hidden':'No agents here',
        query || type?'Try another filter or search.':visible.length?'Use Organize to show agents.':'Restored agents appear in Custom.');
    }
    draw();
    if(request?.search)find.click();
  }

  function showWorkflows(section='',items=null){
    const dialog=element('dialog','','agents-workflows');
    dialog.ariaLabel='Saved workflows';
    const body=element('section','','tool-page');
    const {heading,toolRow,action}=workspaceTools;
    heading(body,'Saved workflows',iconAction('Close','close',()=>dialog.close()));
    const workflows=store.read();
    if(!workflows.length)body.append(element('p','No saved workflows yet'));
    const open=fn=>()=>{dialog.close();fn();};
    for(const item of workflows)toolRow(body,'workflow',item.name,item.prompt,open(()=>workflow(item)),
      action('Run',open(()=>run(item)),'play'),action('Make agent',open(()=>convertWorkflow(item)),'agents'),
      action('Delete',open(async()=>{
        if(await workspaceConfirm('Move workflow “'+item.name+'” to Trash?','Delete'))putAway('Workflows',item,'trash');
      }),'trash'));
    const tools=element('div','','tool-row');
    tools.append(action('Agent chains',open(chainLibrary),'workflow'),action('Import agent',open(importBot),'plus'),
      action('Team agents',open(()=>teamLibrary()),'people'));
    if(items)tools.append(action('Manage items',open(()=>bulkAgents(items,section)),'sliders'));
    if(section==='trash')tools.append(action(workspaceStorage.getItem(cleanupKey)?'Disable 30-day cleanup':'Enable 30-day cleanup',open(cleanupSettings),'trash'));
    body.append(tools);
    dialog.append(body);
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);
    dialog.showModal();
  }

  function sectionList(page,section,id){
    const {action,go}=workspaceTools;
    const [,title,icon]=sections.find(s=>s[0]===section);
    const auto=section==='automations',trigger=section==='triggers';
    const filters={
      automations:['All automations','Active','Paused','Suggested'],
      triggers:['All triggers','Active','Paused'],skills:['All skills','General','Custom'],
      memory:['All memories','Personal','Workspace'],logs:['All logs','Running','Completed','Failed'],
      templates:['All templates','General','Custom']
    }[section];
    const extra=auto && id;
    const creates={
      automations:[['New automation',()=>agentEditor(null,null,true)],['New reminder',()=>triggerEditor()]],
      triggers:[['New trigger',()=>agentEditor(null,{when:'task_added'},true)],['New reminder',()=>triggerEditor()]],
      logs:[['New agent',()=>agentEditor()],['New automation',()=>agentEditor(null,null,true)]],
      skills:[['New skill',()=>skillEditor()]],memory:[['New memory',()=>memoryEditor()]],
      templates:[['New template',()=>newTemplate()],['New agent',()=>agentEditor()]]
    };
    const bar=element('header','','agents-bar');
    const menu=(control,entries)=>{
      bindWorksheetMenu(control,()=>entries.map(([label,action])=>({label,action})),true,control.ariaLabel || control.textContent,true);
      return control;
    };
    const dropdown=(label,icon,entries)=>{
      const control=action(label,()=>{},icon);
      control.append(outlineIcon('chevronDown'));
      return menu(control,entries);
    };
    const list=element('div','','automation-list'),search=element('input','','automation-search');
    search.type='search';search.hidden=true;
    search.ariaLabel=search.placeholder='Search '+title.toLowerCase();
    const blank=element('p','','agents-empty');
    const enabled=workspacePreference('assistantMemory')==='true';
    const hidden=workspaceStorage.getItem(hiddenKey)==='1';
    const options=[];
    if(auto){
      options.push(['My automations',goTo(section)],['Library',goTo(section,'library')]);
      if(agentConnect.supported())options.push(['Apps',goTo(section,'apps')]);
      options.push([hidden?'Show suggestions':'Hide suggestions',()=>{
        workspaceStorage.setItem(hiddenKey,hidden?'0':'1');change(hiddenKey);
      }]);
    }
    if(section==='memory')options.push([enabled?'Disable memory':'Enable memory',()=>{
      setWorkspacePreference('assistantMemory',String(!enabled));change('synchronous.assistantMemory');
    }]);
    let logAgent='',logStart='',logEnd='';
    const filterLogs=()=>toolDialog('Filter logs','Apply',form=>{
      const agent=field('Agent','select','',form);
      agent.add(new Option('All agents',''));
      const names=new Map(logRecords().filter(r=>r.agent).map(r=>[r.agent.id,r.agent.name]));
      for(const [key,name] of names)agent.add(new Option(name,key));
      agent.value=logAgent;
      const start=field('From','input',logStart,form),end=field('Through','input',logEnd,form);
      start.type=end.type='date';
      return ()=>[agent.value,start.value,end.value];
    },([key,from,to])=>{
      if(from && to && from>to)throw Error('Choose an end date on or after the start.');
      logAgent=key;logStart=from;logEnd=to;filter();
    });
    if(section==='templates')options.push(['Saved workflows',showWorkflows]);
    let selected=filters[0];
    const choose=value=>{
      selected=value;
      selector.replaceChildren(outlineIcon(icon),document.createTextNode(value),outlineIcon('chevronDown'));
      filter();
    };
    const selector=extra?dropdown(id==='apps'?'Apps':'Library',icon,options.slice(0,agentConnect.supported()?3:2)):
      dropdown(selected,icon,filters.map(value=>[value,()=>choose(value)]));
    bar.append(selector);
    if(creates[section])bar.append(dropdown('New','plus',creates[section]));
    page.append(bar);
    if(extra){
      bar.append(optionsButton('Agent list options',options));
      return renderAutomations(page,id);
    }
    const sort=byName=>{
      const ordered=[...list.children].sort((a,b)=>byName?a.textContent.localeCompare(b.textContent):Number(a.dataset.index)-Number(b.dataset.index));
      list.append(...ordered);
    };
    const orders=[['Sort by name',()=>sort(true)],['Default order',()=>sort(false)]];
    const find=iconAction(search.placeholder,'find',()=>{
      search.hidden=!search.hidden;search.value='';filter();if(!search.hidden)search.focus();
    });
    search.oninput=filter;
    search.onkeydown=e=>{if(e.key==='Escape'){find.click();find.focus();}};
    bar.append(menu(iconAction('Sort '+title.toLowerCase(),'sliders',()=>{}),orders),find,
      optionsButton(auto?'Agent list options':title+' options',[...options,...orders]));
    page.append(search);
    const logFilters=section==='logs'?element('div'):null;
    if(logFilters){
      logFilters.append(action('Filter by agent and date',filterLogs,'sliders'),
        action('Clear filters',()=>{logAgent=logStart=logEnd=search.value='';choose(filters[0]);},'close'));
      page.append(logFilters);
    }
    if(section==='memory' && !enabled)page.append(element('p','Memory is off. Saved memories are not used in chats.','tool-domain'));
    page.append(list,blank);
    function filter(){
      if(logFilters)logFilters.hidden=search.hidden && !logAgent && !logStart && !logEnd;
      const query=search.value.trim().toLowerCase();
      let count=0;
      for(const row of list.children){
        const category=row.dataset.category;
        const match=selected===filters[0] || category===selected;
        row.hidden=(section==='logs' && ((logAgent && row.dataset.agent!==logAgent) ||
          (logStart && row.dataset.date<logStart) || (logEnd && row.dataset.date>logEnd))) || !match || !(row.textContent+' '+(row.dataset.keywords || '')).toLowerCase().includes(query);
        if(!row.hidden)count++;
      }
      if(section==='templates')separateBotColors(list);
      blank.hidden=count>0;
      blank.textContent=query?'No matching '+title.toLowerCase():'No '+title.toLowerCase()+' here';
    }
    if(auto || trigger)renderAutomations(page,null,trigger,list);
    if(section==='skills'){
      const saved=scoutSkills();

      for(const item of [...saved,...skillTemplates.filter(t=>!saved.some(s=>s.name.toLowerCase()===t.name.toLowerCase()))]){
        const preset=skillTemplates.includes(item);
        const n=skillUsers(item.id).length;
        const open=goTo(section,item.id);
        const row=directoryRow(list,{icon:item.icon || 'skill',name:item.name,summary:skillSummary(item),

          meta:preset?'General':n+' agent'+(n===1?'':'s'),open,
          options:preset?[['View skill',open],['Use skill',()=>skillEditor(null,item)]]:
            [['Use in this chat',()=>useSkillInChat(item)],['Edit',()=>skillEditor(item)],['Delete',()=>deleteSkill(item)]]});
        row.dataset.category=preset?'General':'Custom';
        row.dataset.keywords=[item.instructions,...skillUsers(item.id).map(agent=>agent.name)].join(' ');
      }
    }
    if(section==='templates'){
      for(const item of templateRows()){
        const open=goTo(section,item.id);
        const row=directoryRow(list,{icon:item,name:item.name,summary:item.description || item.task || item.instructions,
          open,control:action('Use',()=>useTemplate(item)),options:[['Preview',open],['Use template',()=>useTemplate(item)]]});
        row.dataset.keywords=relatedText(item);
        row.dataset.category=templateOf(item.id)?'General':'Custom';
      }
    }
    if(section==='memory'){
      scoutMemories().forEach((item,index)=>{
        const open=goTo(section,memoryId(item,index));
        const row=directoryRow(list,{icon:'brain',name:item.title || scoutMemoryLabel(item),summary:item.text,meta:dates(item.at),open,
          status:item.expires && item.expires<=Date.now()?'Expired':item.thread?'Conversation':'Saved memory',
          options:[['View memory',open],['Edit',()=>memoryEditor(item)],['Forget',()=>forgetMemory(item)]]});
        if(item.expires && item.expires<=Date.now())row.dataset.expired='';
        row.dataset.keywords=item.agentId?agentTools.find(item.agentId)?.name || '':'';
        row.dataset.category=item.project?'Workspace':'Personal';
      });
    }
    if(section==='logs'){
      for(const record of logRecords()){
        const {agent,name,thread,state,at,message}=record;
        const open=goTo(section,record.id);
        const row=directoryRow(list,{icon:agent || 'activity',name,summary:message.text || thread.name,
          meta:dates(at),status:state,open,options:record.hostedId?(record.job.committing?[]:[['Stop',()=>stopHosted(agent,record.hostedId)]]):[['View details',open],['Open conversation',()=>openLog(record)]]});
        if(record.job){
          const clock=row.querySelector('.bot-meta span:last-child');
          if(clock)scoutLiveClock(clock,()=>scoutRuns.duration(Date.now()-(record.job.observedStart || at)));
        }
        row.dataset.keywords=[record.source?.text,agent?.task].join(' ');
        row.dataset.category=state;row.dataset.agent=agent?.id || '';row.dataset.date=localDayKey(new Date(at));
      }
    }
    Array.from(list.children).forEach((row,index)=>row.dataset.index=index);
    filter();
  }
  function render(page,section,id){
    page.classList.add('agents-page');
    if(!section)return renderDirectory(page,'');
    if(section==='agent')return renderAgent(page,id);
    if(section==='trash' || section==='archived')return id?inactiveDetail(page,id,section):renderDirectory(page,section);
    if(!id || section==='automations' && ['apps','library'].includes(id))return sectionList(page,section,id);
    if(section==='skills')return skillDetail(page,id);
    if(section==='templates')return templateDetail(page,id,section);
    if(section==='memory')return memoryDetail(page,id);
    if(section==='logs')return logDetail(page,id);
    if(id.startsWith('reminder-'))return reminderDetail(page,id.slice(9),section);
    if(id.startsWith('preset-'))return templateDetail(page,id.slice(7),section);
    return renderAgent(page,id,section);
  }
  if(window===top){
    window.runAgentSchedules=runSchedules;
    addEventListener('load',()=>{
      setTimeout(runSchedules,2000);
      setInterval(runSchedules,30000);
      let observing=false;
      async function observe(){
        if(observing || scheduling || document.hidden || !contexts().some(owner=>owner.document.querySelector('.agents-page')))return;
        observing=true;
        try{await agentAutomation.observeRuns(savedAgents());}
        finally{observing=false;}
      }
      setInterval(observe,4000);
      addEventListener('online',observe);
      document.addEventListener('visibilitychange',()=>{if(!document.hidden)void runSchedules();});
    });
  }
  return {tool,render,observes,unlinkApp,runsChanged,overview,delivered,quietRun,runSchedules,source:agentSource,route:agentRoute,prompt:agentPrompt,runTitle,
    face,presetById,find:id=>presetById(id) || savedAgents().find(item=>item.id===id),lastDay:id=>scheduledDays()[id] || null,
    ranOn(id,day){const days=scheduledDays();if(/^\d{4}-\d{2}-\d{2}$/.test(day) && !(days[id]>=day))workspaceStorage.setItem(scheduleKey,JSON.stringify({...days,[id]:day}));},
    directory,scheduleExceptions,createReviewedAgent,
    forgetSkill,editSkill:skillEditor,
    openSkill(item){navigate('Agents',null,null,null,{section:'skills',id:item.id});},
    openWorkflow(item){navigate('Agents');workflow(item);}
  };
})();

function liveAgentChat(){return assistantThreadId;}

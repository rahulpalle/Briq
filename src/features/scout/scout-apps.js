// The two Scout composers use the same action handlers and app stores.
// Only exact, named requests bypass model interpretation.
function scoutAppCommand(prompt){
  const text=prompt.trim().replace(/^(?:(?:please|(?:can|could|would) (?:you|u))\s+)+/i,'');
  const create=/^(?:create|make|add|log) (?:an? |new )*(?:crm |code )?(company|organization|person|contact|deal|call|issue|scenario|simulation|contact list) (?:called |named )?["“]([^"”]+)["”](?:\s*:\s*["“]([^"”]+)["”])?[.!?]*$/i.exec(text);
  if(create && !(create[3] && /^(?:scenario|simulation)$/i.test(create[1]))){
    const kind=create[1].toLowerCase();
    return {operation:({'contact list':'list',contact:'person',organization:'company',simulation:'scenario'})[kind] || kind,
      name:create[2],notes:create[3] || '',inputs:[]};
  }
  const execute=/^(run|queue) (?:the )?(?:scenario|simulation) ["“]([^"”]+)["”][.!?]*$/i.exec(text);
  if(execute)return {operation:execute[1].toLowerCase(),name:execute[2],notes:'',inputs:[]};
  if(/^(run|queue) (?:this|the current) (?:scenario|simulation)[.!?]*$/i.test(text))
    return {operation:text.split(' ')[0].toLowerCase(),name:'',notes:'',inputs:[]};
}

// Use the full authorized task store, independent of the visible list, its
// last-activity column, the date in Calendar and the eight-row lookup page.
function scoutTaskOverdue(task,today){
  return !task.trash && !task.archived && task.status!=='Done' && /^\d{4}-\d\d-\d\d$/.test(task.due) &&
    task.due<today && localDayKey(new Date(task.due+'T12:00:00'))===task.due;
}
function scoutCallTaskTotals(scope,today){
  if(!scope?.liveOverdue || scope.mode!=='workspace' || assistantReadingMode()!=='workspace')return;
  let overdue=0;
  for(const p of files){
    if(p.type!=='Folder' || p.trash || p.assistantChat)continue;
    for(const task of p.tasks||[])if(scoutTaskOverdue(task,today))overdue++;
  }
  return {scope:'All workspace tasks',asOf:today,overdue,rule:'Unfinished, unarchived tasks due before the local date, excluding trash'};
}

// Read plain summaries only. Never serialize raw CRM contacts, agent prompts,
// simulation attachments, deployment settings or credentials into model context.
function scoutBusinessRecords({source,query,offset},scope,{status}={}){
  if(scope?.mode!=='workspace'||assistantReadingMode()!=='workspace')throw Error('Choose Entire workspace to read business records.');
  if(typeof query!=='string'||query.length>160||!Number.isSafeInteger(offset)||offset<0)throw Error('Invalid business lookup.');
  let records;
  // Only interpret this term as a date filter for a live overdue request.
  // Other searches, including literal task titles, retain text matching.
  const dueBefore=source==='tasks' && scope.liveOverdue && /^(?:overdue|past due)(?: tasks?)?$/i.test(query.trim()) &&
    localDayKey(new Date());
  if(source==='deals'){
    records=crmRead().filter(r=>r.kind==='deal'&&!r.trash).map(({id,name,stage,currency,amount,updated,companyId,personId,closeDate})=>
      ({id,name,stage,companyId,personId,closeDate,currency:currency||'USD',amount:amount===''||amount==null?null:Number(amount),updated}));
  }else if(['companies','people','calls'].includes(source)){
    const kind={companies:'company',people:'person',calls:'call'}[source];
    records=crmRead().filter(r=>r.kind===kind&&!r.trash).map(({id,name,companyId,personId,when,updated})=>
      ({id,name,companyId,personId,when,updated}));
  }else if(source==='tasks'){
    records=files.filter(f=>f.type==='Folder'&&!f.trash&&!f.assistantChat).flatMap(p=>
      (p.tasks||[]).filter(task=>!task.trash&&(!dueBefore || scoutTaskOverdue(task,dueBefore))).map(({id,title,assignee,due,status})=>({id,name:title,project:p.name,projectId:p.id,assignee,due,status,updated:p.updated})));
  }else if(source==='issues'){
    records=codeTools.store.read().filter(r=>r.kind==='issue'&&!r.trash).map(({id,name,closed,updated})=>({id,name,status:closed?'closed':'open',updated}));
  }else if(source==='agents'){
    records=agentTools.directory();
  }else if(source==='simulations'){
    records=simulations.store.read().filter(r=>!r.trash&&['scenario','run','queue'].includes(r.kind)).map(r=>{
      const {id,name,kind,updated,templateId,scenarioId,periods}=r;
      const summary={id,name,kind,updated,templateId,scenarioId,periods};
      if(kind==='run'){
        if(Number.isFinite(r.analysis?.end?.[1]))summary.median=r.analysis.end[1];
        else if(!templateId)try{summary.finalValue=simulations.compute(r).at(-1);}catch{summary.unavailable=true;}
      }
      return summary;
    });
  }else throw Error('Unknown business source.');
  const term=dueBefore?'':query.trim().toLowerCase();
  const rows=records.filter(r=>!status || (status==='scheduled'?r.repeat!=='manual':r.kind===status||r.status===status))
    .filter(r=>!term||[r.name,r.id,r.kind,r.stage,r.status,r.repeat,r.project,r.assignee,r.companyId,r.personId].some(v=>String(v||'').toLowerCase().includes(term)))
    .sort((a,b)=>(b.updated||0)-(a.updated||0));
  const items=rows.slice(offset,offset+8);
  const result={source,items,total:rows.length,next:offset+items.length<rows.length?offset+items.length:null};
  if(dueBefore)result.overdueBefore=dueBefore;
  if(source==='deals'){
    const groups=new Map();
    for(const {stage,currency,amount} of rows){
      const key=JSON.stringify([stage,currency]);
      if(!groups.has(key))groups.set(key,{stage,currency,count:0,missing:0,amount:0});
      const group=groups.get(key);
      group.count++;
      if(!Number.isFinite(amount))group.missing++;
      else group.amount+=Math.round(amount*100);
    }
    result.byStage=[...groups.values()].map(g=>({...g,amount:g.amount/100}));
  }
  return result;
}

// Local title lookup for an explicit whole-workspace search. Keep draft
// bodies, participant lists, CRM fields and connection details out of results.
function scoutWorkspaceTitles(query,scope){
  if(scope?.mode!=='workspace'||assistantReadingMode()!=='workspace')return [];
  const term=query.trim().normalize('NFKC').toLowerCase();
  if(!term)return [];
  const sections=[];
  function collect(label,read){
    try{
      const matches=read().filter(name=>typeof name==='string'&&name.normalize('NFKC').toLowerCase().includes(term));
      if(matches.length)sections.push({label,total:matches.length,names:matches.slice(0,5).map(scoutSourceText)});
    }catch{sections.push({label,unavailable:true});}
  }
  collect('CRM',()=>crmRead().filter(r=>!r.trash&&['call','company','person','deal'].includes(r.kind)).map(r=>r.name));
  collect('Calendar and meetings',()=>workspaceRecords.filter(r=>!r.trash&&!r.private&&
    ['event','meeting'].includes(r.type)&&visibleCalendarRecord(r)).map(r=>r.title));
  collect('Saved drafts',()=>workspaceRecords.filter(r=>!r.trash&&r.type==='draft').map(r=>r.title));
  collect('Code issues',()=>codeTools.store.read().filter(r=>!r.trash&&r.kind==='issue').map(r=>r.name));
  collect('Bots',()=>agentTools.directory().map(r=>r.name));
  collect('Simulations',()=>simulations.store.read().filter(r=>!r.trash&&['scenario','run','queue'].includes(r.kind)).map(r=>r.name));
  collect('Added plugins',()=>pluginApps.filter(app=>addedPlugins.has(app.name)).map(app=>app.name));
  return sections;
}

function scoutBusinessSummary(message,scope){
  const ask=message.replace(/^(?:please )?(?:show|list|summari[sz]e|check)(?: me)? (?:the |our |my )?/,'');
  const source=/^(?:sales |deal |crm )?pipeline(?: summary| by stage)?$|^deal totals(?: by stage(?: and currency)?)?$/.test(ask)?'deals':
    /^(?:open )?(?:code )?issues$/.test(ask)?'issues':
    /^(?:recent |latest )?simulation runs$/.test(ask)?'simulations':
    /^(?:agent schedules|scheduled agents)$/.test(ask)?'agents':null;
  if(!source)return;
  if(scope?.mode!=='workspace')return 'Select Entire workspace in Settings → Chat → Workspace context to read those records.';
  const status=source==='issues'&&ask.startsWith('open ')?'open':source==='simulations'?'run':source==='agents'?'scheduled':null;
  const report=scoutBusinessRecords({source,query:'',offset:0},scope,{status});
  if(source==='deals'){
    const groups=report.byStage.map(({stage,currency,count,missing,amount})=>{
      const label=stage+' · '+count+(count===1?' deal':' deals');
      const total=missing===count?'No amounts recorded':new Intl.NumberFormat(undefined,{style:'currency',currency,currencyDisplay:'code'}).format(amount);
      return label+' · '+total+(missing?' · '+missing+' missing amount'+(missing===1?'':'s'):'');
    });
    return groups.join('\n')||'No saved deals.';
  }
  const rows=report.items.map(row=>{
    if(source==='agents')return [row.name,row.repeat];
    if(source==='issues')return [row.name,row.status];
    const value=row.median!=null?'median '+row.median:row.finalValue!=null?'final value '+row.finalValue:'result unavailable';
    return [row.name,value];
  });
  const label={issues:'issues',simulations:'simulation runs',agents:'scheduled agents'}[source];
  return rows.length?'Showing '+rows.length+' of '+report.total+' '+label+'\n'+rows.map(row=>row.join(' · ')).join('\n'):'No matching '+label+'.';
}

async function scoutAppAction(args,request,scope){
  scoutCheckRequest(request);
  const {operation,notes='',inputs=[]}=args;
  const name=typeof args.name==='string'?args.name.trim():'';
  const execute=operation==='run' || operation==='queue';
  if((!name && !execute) || name.length>120 || typeof notes!=='string' || notes.length>2000 ||
     !Array.isArray(inputs) || inputs.some(n=>!Number.isFinite(n)) || (inputs.length && (operation!=='scenario' || inputs.length!==5)))
    throw Error('Provide a short name and valid inputs for this action.');
  let target,reply,commit,created;
  const id=crypto.randomUUID();
  if(Object.hasOwn(crmKinds,operation)){
    const before=crmRead(),kind=operation;
    const item={id,kind,name,notes};
    created=item;
    if(kind==='deal')Object.assign(item,{stage:crmStages[0],currency:'USD'});
    if(kind==='list')item.members=[];
    if(kind==='call')item.when=calendarTime(new Date(),false);
    target={type:'CRM',section:kind,id};
    commit=async()=>{
      const result=await crmCommit(before,[...before,item]);
      window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:crmStorageKey()}));
      return result.some(row=>row.id===id);
    };
    reply='Created '+crmKinds[kind].label.toLowerCase()+' “'+name+'” in CRM.';
  }else if(operation==='issue'){
    const store=codeTools.store,before=store.read();
    const file=scope?.item?.type==='Snippet'?scope.item:null;
    const item={id,kind:'issue',name,notes,closed:false,fileId:file?.id || '',updated:Date.now()};
    created=item;
    target={type:'Code',section:'issues',id};
    commit=()=>store.saveChanges(before,[...before,item]);
    reply='Created issue “'+name+'”'+(file?' for '+file.name:' in Code')+'.';
  }else if(operation==='scenario' || execute){
    const store=simulations.store,before=store.read();
    let item;
    if(execute){
      const fromChat=new Set(request.thread.content.map(m=>m.appTarget)
        .filter(t=>t?.type==='Simulations').map(t=>t.section==='scenario'?t.id:t.scenarioId));
      const matches=before.filter(row=>row.kind==='scenario' &&
        (name?row.name.toLowerCase()===name.toLowerCase():row.id===scope?.scenarioId) &&
        (request.createdScenarios?.has(row.id) || scope?.mode==='workspace' || scope?.mode==='page' && scope.scenarioIds?.includes(row.id) ||
         fromChat.has(row.id) && workspaceStorage.getItem('synchronous.assistantContext')===null));
      if(matches.length!==1)throw Error('Open one matching scenario and choose This page, or use Entire workspace and give a unique scenario name.');
      const source=matches[0];
      item=simulations.run(source,operation);
      if(operation==='run' && item.templateId)item.analysis=await simulations.analyze(item);
      const finalValue=item.analysis?.end[1] ?? simulations.compute(source).at(-1);
      target={type:'Simulations',section:operation==='run'?'runs':'queue',id:operation==='run'?item.id:null,scenarioId:source.id};
      reply=operation==='run'?'Ran “'+source.name+'” for '+source.periods+' periods. Final value '+finalValue.toLocaleString(undefined,{maximumFractionDigits:4})+'.':
        'Added “'+source.name+'” to the simulation queue.';
    }else{
      const [initial=100,inflow=0,outflow=0,rate=0,periods=12]=inputs;
      item={id,kind:'scenario',name,initial,inflow,outflow,rate,periods,updated:Date.now()};
      simulations.compute(item);
      target={type:'Simulations',section:'scenario',id};
      reply='Created scenario “'+name+'” with a starting value of '+initial+', '+inflow+' added, '+outflow+' removed and '+rate+'% growth per period for '+periods+' periods.';
    }
    created=item;
    commit=()=>store.saveChanges(before,[...before,item]);
  }else throw Error('Unsupported workspace action.');
  if(!await commit())throw Error('The workspace could not save this change.');
  const stored=target.type==='CRM'?crmRead():(target.type==='Code'?codeTools:simulations).store.read();
  if(!stored.some(row=>row.id===created.id && row.kind===created.kind && row.name===created.name))
    throw Error('Could not verify the saved record. Check '+target.type+' before retrying.');
  if(operation==='scenario')(request.createdScenarios??=new Set()).add(id);
  request.applied=true;
  const kind=created.kind[0].toUpperCase()+created.kind.slice(1);
  (request.appEdits ||= []).push({app:target.type,after:created,detail:[target.type,kind,notes].filter(Boolean).join(' · ')});
  request.appTarget=target;
  if(window.betaAccount)await betaFlush();
  return reply;
}

// Build a read-only exception report from the user's existing Briq records.
// Scheduled runs have their own explicit grant. No model receives this report.
function scoutExceptionReport(today=localDayKey(new Date())){
  const projects=files.filter(f=>f.type==='Folder'&&!f.trash&&!f.assistantChat);
  const overdue=scoutKnowledge.taskReport(projects,'overdue tasks',today);
  const deals=crmRead().filter(r=>r.kind==='deal'&&!r.trash&&!['Won','Lost'].includes(r.stage));
  const automation=agentTools.directory().filter(r=>r.status==='Needs attention'||r.status==='Stopped');
  const issues=codeTools.store.read().filter(r=>r.kind==='issue'&&!r.trash&&!r.closed);
  const findings=[
    ['Overdue tasks',overdue.map(({p,t})=>[p.name,t.title,t.assignee||'Unassigned',t.due].join(' · '))],
    ['Open deals past close',deals.filter(r=>r.closeDate&&r.closeDate<today).map(r=>r.name+' · '+r.closeDate)],
    ['Deals missing amounts',deals.filter(r=>r.amount===''||r.amount==null).map(r=>r.name)],
    ['Agent runs to check',automation.map(r=>r.name+' · '+r.status)],
    ['Open code issues',issues.map(r=>r.name)]
  ];
  return ['Workspace exceptions · '+today,...findings.map(([label,rows])=>
    label+' ('+rows.length+')'+(rows.length?'\n'+rows.slice(0,12).map(r=>'• '+r).join('\n')+(rows.length>12?'\n… '+(rows.length-12)+' more':''):''))].join('\n\n');
}

async function scoutMonitorCommand(prompt,request,scope){
  if(/^(?:show |run |check )?(?:my |our )?(?:business |workspace )?(?:exception report|business exceptions|workspace exceptions)[.?!]?$/i.test(prompt)){
    if(scope?.mode!=='workspace'||assistantReadingMode()!=='workspace')throw Error('Choose Entire workspace for the exception report.');
    return scoutExceptionReport();
  }
  const match=/^(?:schedule|prepare|create|run) (?:a |an )?(daily |weekday )?(?:business |workspace )?exception report at (\d\d?)(?::(\d\d))? *(am|pm)?(?: (?:on |every )?(weekdays?|workdays?|daily|day))?[.!]?$/i.exec(prompt);
  if(!match)return;
  if(!match[1]&&!match[5])throw Error('Specify daily or weekdays to schedule this report.');
  if(scope?.mode!=='workspace'||assistantReadingMode()!=='workspace')throw Error('Choose Entire workspace to schedule this report.');
  const hour=Number(match[2]),minutes=Number(match[3]||0);
  if((match[4]?(hour<1||hour>12):hour>23)||minutes>59)throw Error('Specify a valid local time.');
  const time=[match[4]?hour%12+(/pm/i.test(match[4])?12:0):hour,minutes].map(n=>String(n).padStart(2,'0')).join(':');
  return agentTools.scheduleExceptions(request,/week|workday/i.test(prompt)?'weekdays':'daily',time);
}

// Only an inspected, unchanged deal can be advanced. Never accept a name as an ID.
async function scoutMoveDeal({id,stage},request){
  scoutCheckRequest(request);
  const entry=request.deals?.get(id);
  if(request.scopeMode!=='workspace'||!entry||!crmStages.includes(stage))throw Error('Inspect the deal in Entire workspace and choose a valid stage first.');
  const before=crmRead(),row=before.find(r=>r.kind==='deal'&&r.id===id&&!r.trash);
  const matches=r=>r&&['id','name','stage','updated','closeDate','companyId','personId'].every(k=>r[k]===entry[k])&&
    (r.currency||'USD')===entry.currency&&(r.amount===''||r.amount==null?null:Number(r.amount))===entry.amount;
  if(!matches(row))throw Error('The deal changed. Check the pipeline again.');
  if(stage===row.stage)return 'Already in '+stage+'. No changes made.';
  const detail='Move “'+row.name+'” from '+row.stage+' to '+stage+'? '+crmDealValue(row);
  // Closing a deal can affect reporting and always needs an explicit decision.
  if(['Won','Lost'].includes(stage)||['Won','Lost'].includes(row.stage))await scoutApprove(request,detail,'Update deal');
  else await scoutApproveChange(request,detail,row.name);
  scoutCheckRequest(request);
  if(!sameScoutValue(row,crmRead().find(d=>d.id===id)))throw Error('This deal changed during review.');
  const updated={...row,stage,updated:Date.now()};
  await crmCommit(before,before.map(d=>d.id===id?updated:d));
  request.applied=true;
  request.deals.delete(id);
  window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:crmStorageKey()}));
  if(!sameScoutValue(updated,crmRead().find(d=>d.id===id)))throw Error('Check CRM before retrying. Could not verify the stage.');
  request.appTarget={type:'CRM',section:'deal',id};
  return 'Verified “'+updated.name+'” in '+stage+'.';
}

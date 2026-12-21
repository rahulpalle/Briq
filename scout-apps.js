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

async function scoutAppAction(args,request,scope,review){
  scoutCheckRequest(request);
  const {operation,notes='',inputs=[]}=args;
  const name=typeof args.name==='string'?args.name.trim():'';
  const execute=operation==='run' || operation==='queue';
  if((!name && !execute) || name.length>120 || typeof notes!=='string' || notes.length>2000 ||
     !Array.isArray(inputs) || inputs.some(n=>!Number.isFinite(n)) || (inputs.length && (operation!=='scenario' || inputs.length!==5)))
    throw Error('Provide a short name and valid inputs for this action.');
  let target,reply,commit,scenarioName;
  const id=crypto.randomUUID();
  if(Object.hasOwn(crmKinds,operation)){
    const before=crmRead(),kind=operation;
    const item={id,kind,name,notes};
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
      scenarioName=source.name;
      item=simulations.run(source,operation);
      const result=simulations.compute(source);
      target={type:'Simulations',section:operation==='run'?'runs':'queue',id:operation==='run'?item.id:null,scenarioId:source.id};
      reply=operation==='run'?'Ran “'+source.name+'” for '+source.periods+' periods. Final value '+result.at(-1).toLocaleString(undefined,{maximumFractionDigits:4})+'.':
        'Added “'+source.name+'” to the simulation queue.';
    }else{
      const [initial=100,inflow=0,outflow=0,rate=0,periods=12]=inputs;
      item={id,kind:'scenario',name,initial,inflow,outflow,rate,periods,updated:Date.now()};
      simulations.compute(item);
      target={type:'Simulations',section:'scenario',id};
      reply='Created scenario “'+name+'” with a starting value of '+initial+', '+inflow+' added, '+outflow+' removed and '+rate+'% growth per period for '+periods+' periods.';
    }
    commit=()=>store.saveChanges(before,[...before,item]);
  }else throw Error('Unsupported workspace action.');
  if(review){
    const label=execute?(operation==='run'?'Run scenario':'Queue scenario'):'Create '+operation;
    await scoutApprove(request,[label+' “'+(name || scenarioName)+'”?',notes,inputs.length?'Starting value, inflow, outflow, growth (%) and periods\n'+inputs.join(', '):''].filter(Boolean).join('\n'),'Apply',{allowAuto:true});
  }
  scoutCheckRequest(request);
  if(!await commit())throw Error('The workspace could not save this change.');
  if(operation==='scenario')(request.createdScenarios??=new Set()).add(id);
  request.applied=true;
  request.appTarget=target;
  if(window.betaAccount)await betaFlush();
  return reply;
}

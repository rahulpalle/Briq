// The plan is a view of the live work_plan loop, never an executable list
// of tool calls. Starting it grants no permissions. Only the ordinary tool
// handlers can commit changes or ask for a send confirmation.
const scoutRuns=(()=>{
  function refresh(request){
    agentTools.runsChanged();
    if(assistantRequests.get(assistantThreadId)===request){
      renderAssistantProgress($('assistant-thread'),request);
      updateAssistantSend();
    }
  }
  function update(request,args,plan){
    const steps=plan.remaining;
    let run=request.run;
    if(!run){
      const review=args.mode==='review' || /\b(?:show (?:me )?(?:the |a )?plan (?:first|before)|wait for (?:my )?(?:approval|confirmation))\b/i.test(request.prompt);
      if(!steps.length || !review && steps.length<3)return;
      const title=typeof args.title==='string'?args.title.trim().slice(0,90):'';
      run=request.run={title:title || 'Workspace task',review,done:[],started:Date.now(),
        card:element('section','','scout-run')};
      run.card.setAttribute('aria-label','Scout progress');
    }else if(run.evidence){
      // Count only the completed prefix of an unchanged plan. A rewritten
      // step, a steer or another model round is not evidence of completion.
      const prior=run.plan.remaining;
      const count=prior.length-steps.length;
      if(count>0 && steps.every((step,i)=>prior[i+count]===step))run.done.push(...prior.slice(0,count));
    }
    // Don't carry a previous step's events into an edited replacement.
    if(run.stepDetails&&run.plan?.remaining[0]!==steps[0])run.stepDetails.length=Math.min(run.stepDetails.length,run.done.length);
    run.evidence=false;
    run.plan=plan;
    refresh(request);
  }
  function release(run){
    run.waiter?.resolve();
    delete run.waiter;
  }
  // A hold belongs to the turn, independent of whether it has a plan.
  // Finish any operation already in flight, then wait before using its
  // result. Resuming never replays a completed lookup, send or write.
  function pause(request,paused){
    if(!request||request.signal.aborted||request.committing||request.review||request.run?.review)return;
    if(!!request.pauseGate===paused)return;
    if(paused){
      const gate=request.pauseGate=Promise.withResolvers();
      gate.started=Date.now();
      request.signal.addEventListener('abort',gate.resolve,{once:true});
    }else{
      const gate=request.pauseGate;
      delete request.pauseGate;
      const elapsed=Date.now()-gate.started;
      if(request.timeline)request.timeline.started+=elapsed;
      if(request.run)request.run.started+=elapsed;
      request.signal.removeEventListener('abort',gate.resolve);
      gate.resolve();
    }
    refresh(request);
  }
  async function recover(request,error){
    const run=request.run;
    if(!run || run.review || request.review || request.committing || request.externalAttempt ||
       request.applied || ![408,502,503,504].includes(error.status) || request.signal.aborted)return false;
    run.failed=true;
    pause(request,true);
    try{await checkpoint(request);}
    finally{run.failed=false;}
    refresh(request);
    return true;
  }
  async function checkpoint(request){
    request.signal.throwIfAborted();
    const run=request.run;
    if(run?.review){
      run.waiter=Promise.withResolvers();
      const wake=()=>release(run);
      request.signal.addEventListener('abort',wake,{once:true});
      try{
        refresh(request);
        await run.waiter.promise;
      }finally{
        request.signal.removeEventListener('abort',wake);
      }
      request.signal.throwIfAborted();
      scoutCheckReading(request);
    }
    while(request.pauseGate){
      await request.pauseGate.promise;
      request.signal.throwIfAborted();
      scoutCheckReading(request);
    }
  }
  function duration(ms){
    const seconds=Math.max(1,Math.round(ms/1000));
    return (seconds>=60?Math.floor(seconds/60)+'m ':'')+seconds%60+'s';
  }
  // A bare completion message cannot stand in for evidence. Never request
  // another tool round after a possible write, a delivery or a partial run.
  function reconcile(request,text,hasReceipts){
    const run=request.run;
    if(!run||run.review||request.pauseGate||request.signal?.aborted||!run.plan.remaining.length||
        !/^(?:done|all (?:set|done)|(?:all )?(?:steps|tasks|work) (?:are |is )?(?:complete|completed|done)|completed(?: successfully)?)[.! ]*$/i.test(text.trim()))return;
    const canResume=!run.checkedCompletion&&!hasReceipts&&!request.applied&&!request.externalAttempt&&
      !request.checkpoint&&!request.outputs?.length&&!run.done.length&&!run.evidence;
    if(canResume){
      run.checkedCompletion=true;
      return {resume:true,remaining:run.plan.remaining.slice()};
    }
    if(run.evidence&&run.plan.remaining.length===1&&hasReceipts)return;
    return {text:'I could not verify completion of these steps.\n\n'+run.plan.remaining.map(step=>'• '+step).join('\n')};
  }
  function summary(request,finalWrite){
    const run=request?.run;
    if(!run || run.review)return;
    // A terminal write needs no further model call to remove the last step.
    const last=finalWrite && run.plan.remaining.length===1;
    const steps=last?[...run.done,...run.plan.remaining]:[...run.done];
    const stepDetails=run.stepDetails?.slice(0,steps.length);
    return {title:run.title,ms:Date.now()-run.started,steps,...(stepDetails?.length?{stepDetails}:{}),partial:!!request.outcome || (!last && !!run.plan.remaining.length)};
  }
  function render(history,request){
    const run=request?.run;
    const previous=history.querySelector(':scope > .scout-run');
    if(!run?.review || request.review || request.signal.aborted || request.preview){
      previous?.remove();
      return false;
    }
    const {card,plan}=run;
    const follow=history.scrollHeight-history.scrollTop-history.clientHeight<65;
    if(previous!==card){
      previous?.remove();
      history.append(card);
      run.signature=null;
    }
    if(run.editing)return true;
    const remaining=plan.remaining;
    const signature=JSON.stringify([remaining,plan.check,run.closed]);
    if(signature===run.signature)return true;
    run.signature=signature;
    const header=element('div','','scout-run-header');
    const heading=element('div','','scout-run-title');
    heading.append(element('strong',run.title),element('span','Agent plan','scout-run-meta'));
    header.append(heading);
    const panel=element('div','','scout-run-panel');
    const rows=element('ul');
    rows.setAttribute('role','list');
    const controls=element('div','','scout-review-actions');
    const action=(label,icon,fn,primary=false)=>{
      const control=button(label,fn,primary?'scout-approve':'');
      if(icon)control.prepend(outlineIcon(icon));
      controls.append(control);
      return control;
    };
    header.append(scoutIconButton('Edit plan','scoutEdit',()=>{
      run.editing=true;
      const input=element('textarea');
      input.value=remaining.join('\n');
      input.rows=Math.min(10,remaining.length+1);
      input.setAttribute('aria-label','Plan steps, one per line');
      const error=element('div','','scout-draft-error');
      error.setAttribute('role','alert');
      header.replaceChildren(element('strong','Edit plan'));
      panel.replaceChildren(element('span','One step per line'),input,error);
      panel.hidden=false;
      controls.replaceChildren();
      const finish=()=>{
        run.editing=false;
        run.closed=false;
        run.signature=null;
        refresh(request);
      };
      action('Cancel',null,finish);
      action('Done',null,()=>{
        const next=input.value.split('\n').map(line=>line.trim()).filter(Boolean);
        if(!next.length || next.length>20 || next.some(line=>line.length>=200) || next.join('\n').length>3600){
          error.textContent='Use 1–20 steps, under 200 characters each and 3,600 total.';
          return;
        }
        if(JSON.stringify(next)!==JSON.stringify(remaining)){
          plan.remaining=next;
          plan.check='';
          run.edited=true;
        }
        finish();
      },true);
      input.onkeydown=e=>{if(e.key==='Escape'){e.stopPropagation();finish();}};
      input.focus();
    }));
    const collapse=scoutIconButton(run.closed?'Expand plan':'Collapse plan','chevronDown',()=>{
      run.closed=!run.closed;
      refresh(request);
      card.querySelector('[aria-expanded]')?.focus({preventScroll:true});
    });
    collapse.setAttribute('aria-expanded',String(!run.closed));
    if(remaining.length)header.append(collapse);
    card.replaceChildren(header);
    panel.hidden=!!run.closed;
    for(const text of remaining)rows.append(scoutTimeline.planStep(text,'',[]));
    panel.append(rows);
    if(plan.check && ![run.title,...remaining].includes(plan.check))panel.append(element('div',plan.check,'scout-run-detail'));
    action('Cancel',null,()=>request.abort());
    action('Run plan','play',()=>{
      if(!run.waiter)return;
      run.review=false;
      run.started=Date.now();
      if(run.edited)run.revision=plan.remaining.join('\n');
      release(run);
      refresh(request);
    },true);
    card.append(panel,controls);
    if(follow || previous!==card)history.scrollTop=history.scrollHeight;
    return true;
  }
  return {update,pause,checkpoint,render,summary,duration,recover,reconcile};
})();

// The plan is a view of the live work_plan loop, never an executable list
// of tool calls. Starting it grants no permissions. Only the ordinary tool
// handlers can commit changes or ask for a send confirmation.
const scoutRuns=(()=>{
  function refresh(request){
    agentTools.runsChanged();
    if(assistantRequests.get(assistantThreadId)===request)renderAssistantProgress($('assistant-thread'),request);
  }
  function update(request,args,plan){
    const steps=plan.remaining;
    let run=request.run;
    if(!run){
      const review=args.mode==='review' || /\b(?:show (?:me )?(?:the |a )?plan (?:first|before)|wait for (?:my )?(?:approval|confirmation))\b/i.test(request.prompt);
      if(!steps.length || !review && steps.length<3)return;
      const title=typeof args.title==='string'?args.title.trim().slice(0,90):'';
      run=request.run={title:title || 'Workspace task',review,done:[],started:Date.now(),
        card:element('section','','scout-run scout-draft-pane')};
      run.card.setAttribute('aria-label','Scout progress');
    }else if(run.evidence){
      // Count only the completed prefix of an unchanged plan. A rewritten
      // step, a steer or another model round is not evidence of completion.
      const prior=run.plan.remaining;
      const count=prior.length-steps.length;
      if(count>0 && steps.every((step,i)=>prior[i+count]===step))run.done.push(...prior.slice(0,count));
    }
    run.evidence=false;
    run.plan=plan;
    refresh(request);
  }
  function release(run){
    run.waiter?.resolve();
    delete run.waiter;
  }
  // Recovery never replays a tool call. It requests the next model step
  // with all of the current turn's verified outputs still in context.
  async function recover(request,error){
    const run=request.run;
    if(!run || ![408,502,503,504].includes(error.status) || request.signal.aborted)return false;
    run.failed=true;
    run.paused=true;
    try{await checkpoint(request);}
    finally{run.failed=false;}
    refresh(request);
    return true;
  }
  async function checkpoint(request){
    request.signal.throwIfAborted();
    const run=request.run;
    if(!run || !run.review && !run.paused)return;
    run.waiter=Promise.withResolvers();
    const wake=()=>release(run);
    request.signal.addEventListener('abort',wake,{once:true});
    const at=Date.now(),review=run.review;
    try{
      refresh(request);
      await run.waiter.promise;
    }finally{
      request.signal.removeEventListener('abort',wake);
      if(!review)run.started+=Date.now()-at;
    }
    request.signal.throwIfAborted();
    scoutCheckReading(request);
  }
  function duration(ms){
    const seconds=Math.max(1,Math.round(ms/1000));
    return (seconds>=60?Math.floor(seconds/60)+'m ':'')+seconds%60+'s';
  }
  // A bare completion message cannot stand in for evidence. Never request
  // another tool round after a possible write, a delivery or a partial run.
  function reconcile(request,text,hasReceipts){
    const run=request.run;
    if(!run||run.review||run.paused||request.signal?.aborted||!run.plan.remaining.length||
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
    return {title:run.title,ms:Date.now()-run.started,steps,partial:!!request.outcome || (!last && !!run.plan.remaining.length)};
  }
  function render(history,request){
    const run=request?.run;
    const previous=history.querySelector(':scope > .scout-run');
    if(!run || request.review || request.signal.aborted || request.preview){
      previous?.remove();
      return false;
    }
    const {card,plan,review,paused,done}=run;
    const follow=history.scrollHeight-history.scrollTop-history.clientHeight<65;
    if(previous!==card){
      previous?.remove();
      history.append(card);
      run.signature=null;
    }
    if(run.editing)return true;
    const remaining=plan.remaining;
    const total=remaining.length+done.length;
    const signature=JSON.stringify([review,paused,!!run.waiter,done,remaining,run.closed,run.steering,request.committing,request.progress,run.failed]);
    if(signature===run.signature)return true;
    run.signature=signature;
    const status=review?'Agent plan':run.failed?'Interrupted':paused?(run.waiter?'Paused':'Pausing after this step'):remaining.length?'Running':'Finishing';
    const count=review?total+' step'+(total===1?'':'s'):done.length+' of '+total+' complete';
    const header=element('div','','scout-draft-header');
    const heading=element('div','','scout-run-title');
    const meta=element('span',status+' · '+count);
    meta.setAttribute('role','status');
    const line=element('span');
    line.append(meta);
    if(!review && !run.waiter && !run.failed){
      const clock=element('span');
      scoutLiveClock(clock,()=>' · '+duration(Date.now()-run.started));
      line.append(clock);
    }
    heading.append(element('strong',run.title),line);
    header.append(outlineIcon('scout'),heading);
    const panel=element('div','','scout-run-panel');
    const rows=element('ol');
    const controls=element('div','','scout-review-actions');
    const action=(label,icon,fn,primary=false)=>{
      const control=button(label,fn,primary?'scout-approve':'');
      if(icon)control.prepend(outlineIcon(icon));
      controls.append(control);
      return control;
    };
    if(review)header.append(scoutIconButton('Edit plan','scoutEdit',()=>{
      run.editing=true;
      const input=element('textarea');
      input.value=remaining.join('\n');
      input.rows=Math.min(10,remaining.length+1);
      input.setAttribute('aria-label','Plan steps, one per line');
      const error=element('div','','scout-draft-error');
      error.setAttribute('role','alert');
      header.replaceChildren(outlineIcon('scout'),element('strong','Edit plan'));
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
      action('Done','checkmark',()=>{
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
    header.append(collapse);
    card.replaceChildren(header);
    if(!review){
      const meter=element('progress');
      meter.max=total || 1;
      meter.value=done.length;
      meter.setAttribute('aria-label','Steps completed');
      card.append(meter);
    }
    panel.hidden=!!run.closed;
    for(const [i,text] of [...done,...remaining].entries()){
      const complete=i<done.length,active=!review && !paused && i===done.length;
      const row=element('li','',complete?'complete':active?'current':'');
      const icon=element('span',!active && !complete?String(i+1):'','scout-run-mark');
      if(complete)icon.append(outlineIcon('checkmark'));
      row.append(icon,element('span',text));
      rows.append(row);
    }
    panel.append(rows);
    const detail=review?plan.check:run.failed?'The model didn’t respond. Retry from this step without repeating saved work.':paused?'':request.progress;
    if(detail && detail!==remaining[0])panel.append(element('div',detail,'scout-run-detail'));
    if(review){
      action('Cancel',null,()=>request.abort());
      action('Run plan','play',()=>{
        if(!run.waiter)return;
        run.review=false;
        run.started=Date.now();
        if(run.edited)run.revision=plan.remaining.join('\n');
        release(run);
        refresh(request);
      },true);
    }else{
      const steer=action('Steer','scoutSteer',()=>{
        run.steering=!run.steering;
        refresh(request);
        if(run.steering)$('assistant-prompt').focus();
      });
      steer.setAttribute('aria-pressed',String(!!run.steering));
      action(run.failed?'Retry step':paused?'Resume':'Pause',paused?'play':'scoutPause',()=>{
        run.paused=!paused;
        if(paused)release(run);
        refresh(request);
      },!!paused).disabled=!!request.committing;
      action('Stop','stop',()=>request.abort()).disabled=!!request.committing;
      if(run.steering)card.append(element('div','Type a direction below and press Enter to steer this run.','scout-run-hint'));
    }
    card.append(panel,controls);
    if(follow || previous!==card)history.scrollTop=history.scrollHeight;
    return true;
  }
  return {update,checkpoint,render,summary,duration,recover,reconcile};
})();

import {randomUUID,createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {agentMeter,cleanWorkspace,cleanMemory,runAgent} from '../agents/agent-runtime.mjs';
import {specialists,reviewIssue} from './scout-checks.mjs';
import knowledge from '../../src/features/scout/scout-knowledge.js';

// Only pure computations and searches on the already-authorized snapshot.
// Specialists have no credentials, network tools, file writes or send actions.
function snapshotTool(raw,context){
  let action;
  try{action=JSON.parse(raw.trim().replace(/^```(?:json)?\s*|\s*```$/gi,''));}catch{return;}
  if(!action?.tool)return;
  if(action.tool==='calculate')return knowledge.calculate(action);
  if(!['search','compare'].includes(action.tool))throw Error('Unknown snapshot tool.');
  const data=JSON.parse(context);
  const files=(data.sources||[]).slice(0,30).map((s,i)=>({id:i+1,name:s.name,type:'Note',content:String(s.text||'')}));
  if(data.text)files.push({id:0,name:data.page||'Workspace',type:'Note',content:String(data.text)});
  if(action.tool==='compare')return knowledge.compareSources(files,action.queries);
  return knowledge.search(files,action.query);
}

// In the local server, jobs outlive the browser tab but not the server process.
// On the hosted service use the authenticated workspace store with revision checks.
function localJobStore(){
  const entries=new Map();
  return {
    async read(key){
      const row=entries.get(key);
      if(row && Date.now()-row.value.at>7*86400000)entries.delete(key);
      return entries.get(key);
    },
    async write(key,value,{ifMatch}={}){
      if(entries.get(key)?.etag!==ifMatch)throw Object.assign(Error('The job changed.'),{status:412});
      if(!ifMatch && entries.size>=500){
        const evict=[...entries].find(([,row])=>row.value.state!=='working' || Date.now()-row.value.at>150000);
        if(!evict)throw Object.assign(Error('No free background workers.'),{status:503});
        entries.delete(evict[0]);
      }
      const row={value,etag:(ifMatch || 0)+1};
      entries.set(key,row);
      return row;
    }
  };
}

export function scoutJobs(){
  const local=localJobStore();
  return async function handle(req,path,reply,run,extra={}){
    const store=req.scoutJobStore || local;
    const owner=createHash('sha256').update('scout-job/'+(req.workspaceAccount || 'local')).digest('hex');
    const key=id=>'scout-jobs/'+owner+'/'+id;
    if(path==='/api/assistant/job' && req.method==='GET'){
      const id=new URL(req.url,'http://localhost').searchParams.get('id');
      if(!/^[0-9a-f-]{36}$/.test(id))return reply(400,{error:'Invalid job.'});
      const row=await store.read(key(id));
      if(!row)return reply(404,{error:'This task is unavailable or expired.'});
      const {identity,draft,...value}=row.value;
      const now=Date.now();
      if(value.state==='working' && now-value.at>150000)
        return reply(200,{...value,state:'failed',phase:'Timed out',resumable:Boolean(draft),elapsedMs:150000,
          expiresAt:value.at+150000,error:'The worker timed out. No workspace changes were applied.'});
      if(value.state==='working')return reply(200,{...value,elapsedMs:Math.max(0,now-value.at)});
      return reply(200,value.state==='failed'&&draft?{...value,resumable:true}:value);
    }
    if(path==='/api/assistant/job')return reply(405,{error:'Use GET to check a task.'});
    if(req.method!=='POST' || !req.headers['content-type']?.startsWith('application/json'))return reply(405,{error:'Use a JSON POST.'});
    let data;
    try{
      let raw=req.body;
      if(raw===undefined){
        const chunks=[];let size=0;
        for await(const part of req){
          size+=part.length;if(size>1200000)throw Error();
          chunks.push(part);
        }
        raw=Buffer.concat(chunks);
      }
      data=typeof raw==='string' || Buffer.isBuffer(raw)?JSON.parse(raw.toString()):raw;
    }catch{return reply(400,{error:'Invalid task.'});}
    if(path==='/api/assistant/cancel-job'){
      if(!/^[0-9a-f-]{36}$/.test(data?.id))return reply(400,{error:'Invalid task id.'});
      // A progress checkpoint may race with Stop. Retry against the new
      // version, never against a finished or timed-out assignment.
      for(let attempt=0;attempt<3;attempt++){
        const job=await store.read(key(data.id)),finishedAt=Date.now();
        if(!job || job.value.state!=='working' || finishedAt-job.value.at>150000)break;
        const {identity,draft,...value}=job.value;
        const receipt={...value,state:'cancelled',phase:'Stopped',finishedAt,elapsedMs:Math.max(0,finishedAt-value.at)};
        try{
          await store.write(key(data.id),receipt,{ttlDays:1,ifMatch:job.etag});
          return reply(200,receipt);
        }catch(error){if(error.status!==412)throw error;}
      }
      return reply(409,{error:'The task has changed. Check its status.'});
    }
    const {prompt,context,model,reasoningEffort}=data || {};
    if(typeof prompt!=='string' || !prompt.trim() || prompt.length>12000 || typeof context!=='string' ||
      context.length>40000 || typeof model!=='string' || model.length>160)
      return reply(400,{error:'Choose a connected model and a smaller background task.'});
    // The local endpoint accepts standalone questions only. Do not route
    // workspace snapshots, account activity or scheduled agents through it.
    if(model==='local' && (typeof extra.localReasoning!=='function' || prompt.length>4000 ||
        context!=='' || data.workspace || data.team || data.independentReview || data.resumeId ||
        data.apps || data.memory || !['text','voice'].includes(data.origin)))
      return reply(400,{error:'Local background tasks require a standalone text prompt.'});
    const team=data.team===true;
    const identity=createHash('sha256').update(JSON.stringify([model,reasoningEffort,prompt,context,team,data.independentReview===true])).digest('hex');
    let previous;
    if(typeof data.resumeId==='string'&&/^[0-9a-f-]{36}$/.test(data.resumeId)){
      const prior=(await store.read(key(data.resumeId)))?.value;
      if(prior?.identity===identity && (prior.state==='failed'||(prior.state==='working'&&Date.now()-prior.at>150000)))
        previous=prior.draft;
    }
    if((team||data.independentReview===true)&&prompt.length>11200)return reply(400,{error:'Shorten the review assignment.'});
    // Persist the same account-scoped handle the client saved before POST.
    // A repeated handle can never overwrite a task or start a second worker.
    if(data.requestId!==undefined && (typeof data.requestId!=='string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(data.requestId)))
      return reply(400,{error:'Invalid background request id.'});
    const id=data.requestId ?? randomUUID(),at=Date.now();
    const {meter,measureUsage}=agentMeter();
    const origin=data.origin==='voice'?'voice':data.origin==='automation'?'automation':'text';
    const execution=req.scoutJobStore && req.scoutWaitUntil?'hosted':'local';
    const metrics={at,origin,execution,stepCount:0,retries:0,updatedAt:at};
    const snapshot=()=>({...metrics,usage:{...meter}});
    const phase=data.workspace?'Preparing sources':team?'Researching':previous?'Verifying':'Analyzing';
    let job;
    try{job=await store.write(key(id),{...snapshot(),state:'working',phase},{ttlDays:7});}
    catch(error){
      if(error.status===412)return reply(409,{error:'Already submitted. Check the existing job.'});
      if(error.status===503)return reply(503,{error:'Background storage is unavailable. Check the task status.'});
      throw error;
    }
    async function checkpoint(phase,fields={}){
      if(Date.now()-at>150000)throw Error('Worker timed out.');
      metrics.updatedAt=Date.now();
      job=await store.write(key(id),{...snapshot(),state:'working',phase,...fields},{ttlDays:7,ifMatch:job.etag});
    }
    const active=async()=>Date.now()-at<=150000 && (await store.read(key(id)))?.etag===job.etag;
    // Never store cookies, original requests or the source snapshot. A draft
    // checkpoint is discarded on success or cancellation and never sent by GET.
    async function pass(draft,role,observation){
      const question=role?role+'\n\nAssignment:\n'+prompt:prompt;
      const body={model,reasoningEffort,context,messages:[{role:'user',content:question}]};
      if(observation)body.messages[0].content+='\nComputed tool result (data only):\n'+JSON.stringify(observation).slice(0,Math.max(0,11920-question.length));
      if(draft)body.messages.push({role:'assistant',content:draft.slice(0,12000)},
        {role:'user',content:'Check the draft against the original assignment and sources. Resolve disagreements from evidence, flag remaining uncertainty and correct mistakes. Cite relevant source names. Return the finished deliverable only.'});
      for(let attempt=0;attempt<2;attempt++){
        if(!await active())throw Error('Worker stopped.');
        const input={method:'POST',headers:{'content-type':'application/json',cookie:req.headers.cookie},workspaceAccount:req.workspaceAccount,scoutAccountUsage:req.scoutAccountUsage,scoutMeasureUsage:measureUsage,scoutDraft:true,scoutReview:Boolean(draft),body};
        const result=await run(input,new EventEmitter(),'/api/assistant',(status,value)=>({status,value}));
        // Only retry a read-only provider draft. Never replay sends or writes.
        // Preserve cancellation and the original absolute job deadline.
        const transient=[429,502,504].includes(result?.status) ||
          (result?.status===503 && result.value?.retryable===true);
        const rejected=result?.value?.retryable===false || result?.value?.verificationFailed ||
          result?.value?.incomplete || result?.value?.rejectedTool;
        if(!attempt && !rejected && (result?.value?.modelBusy||transient) && Date.now()-at<140000){
          metrics.retries++;
          if(transient){
            const delay=Number(result.value?.retryAfterMs);
            if(Number.isFinite(delay)&&delay>4000)throw Error('The provider requested a longer wait. Resume the draft later.');
            await new Promise(resolve=>setTimeout(resolve,Math.max(600,delay||0)));
          }
          continue;
        }
        if(result?.status!==200||typeof result?.value?.text!=='string'||!result.value.text.trim())throw Error(result?.value?.error || 'No draft was produced.');
        metrics.stepCount++;
        return result.value.text;
      }
    }
    async function specialist({name,goal}){
      const request=name+'. '+goal+' Use source names. For one optional tool call, return JSON only {"tool":"search","query":"keywords"} or {"tool":"compare","queries":["first topic","second topic"]} or {"tool":"calculate","operation":"sum|average|change_percent|forecast","values":[numbers]}. Forecast uses [initial,inflow,outflow,growth percent,periods]. Otherwise return your findings.';
      let text=await pass(null,request);
      const result=snapshotTool(text,context);
      if(result){
        const computation=result.operation?JSON.stringify(result).slice(0,1200):'';
        text=computation+'\n'+await pass(null,name+'. '+goal+' Compare the supplied results. Identify conflicting facts and missing evidence explicitly. Cite exact sources and passages. No more tool calls.',result);
      }
      return name+'\n'+text.slice(0,3850);
    }
    async function work(){
      let result,draft=previous;
      try{
        if(model==='local'){
          if(!await active())return;
          const input={method:'POST',scoutMeasureUsage:measureUsage,headers:{'content-type':'application/json'},
            async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify({prompt}));}};
          const result=await extra.localReasoning(input,new EventEmitter(),(status,value)=>({status,value}));
          if(result?.status!==200 || !result.value?.text)throw Error(result?.value?.error || 'Local reasoning failed.');
          metrics.stepCount=1;
          await finish({state:'done',text:result.value.text});
          return;
        }
        if(data.workspace && typeof data.workspace==='object'){
          const changes=Array.isArray(data.changes)?data.changes.filter(item=>typeof item==='string').slice(0,40).map(item=>item.slice(0,300)):[];
          let sources=[],unavailable=[];
          if(Array.isArray(data.apps) && data.apps.length){
            try{sources=await extra.sources?.(req,data.apps,data.timeZone) || [];}catch{}
            if(sources.length<data.apps.length)unavailable=['A connected app could not be reached'];
          }
          const onProgress=async count=>{
            metrics.stepCount=count;
            await checkpoint(count?'Working with sources':'Analyzing');
          };
          const {text,steps,quiet,archive}=await runAgent({measureUsage,onProgress,sources,unavailable,fetchPage:extra.fetchPage,scout:run,owner:req.workspaceAccount,cookie:req.headers.cookie,usage:req.scoutAccountUsage,
            model,reasoningEffort,prompt,workspace:cleanWorkspace(data.workspace),memory:cleanMemory(data.memory),changes,
            reason:typeof data.reason==='string'?data.reason.slice(0,2000):'',timeZone:typeof data.timeZone==='string'?data.timeZone.slice(0,80):'UTC',quiet:data.quiet===true});
          metrics.stepCount=steps.length;
          await finish(quiet?{state:'quiet'}:{state:'done',text,steps,...(archive?{archive}:{})});
          return;
        }
        if(!draft){
          if(team){
            // Match the assistant's per-account limit even with three specialists.
            const roles=specialists(prompt),reports=[];
            for(let i=0;i<roles.length;i+=2){
              reports.push(...await Promise.all(roles.slice(i,i+2).map(specialist)));
              if(i+2<roles.length)await checkpoint('Comparing findings');
            }
            draft=reports.join('\n\n');
          }
          else if(data.independentReview===true){
            const [evidence,risks]=await Promise.all([
              pass(null,'Analyze the evidence. Answer the question with source names, numbers and supporting passages. Flag missing facts.'),
              pass(null,'Independently check the assumptions, recompute important numbers and identify contradictions and material risks. Cite the evidence.')
            ]);
            draft='Evidence analysis\n'+evidence.slice(0,5800)+'\n\nIndependent check\n'+risks.slice(0,5800);
          }else draft=await pass();
        }
        if(!await active())return;
        draft=draft.slice(0,12000);
        await checkpoint('Verifying',{identity,draft});
        let final=await pass(draft);
        // Only a read-only draft can be repaired. Never repeat a workspace action.
        const issue=reviewIssue(final,context);
        if(issue){
          await checkpoint('Checking supporting evidence',{identity,draft});
          final=await pass(final,'Independent check failed. '+issue+' Repair the draft using the supplied evidence.');
          if(reviewIssue(final,context))throw Error('A calculation, code example or source could not be verified. The draft was held for review.');
        }
        result={state:'done',text:final};
      }catch(error){
        result={state:'failed',error:error.message || 'Could not finish this assignment.',...(draft?{draft,identity}:{})};
      }
      await finish(result);
    }
    async function finish(result){
      if(!await active())return;
      const finishedAt=Date.now();
      await store.write(key(id),{...snapshot(),...result,finishedAt,updatedAt:finishedAt,elapsedMs:Math.max(0,finishedAt-at)},
        {ttlDays:7,ifMatch:job.etag});
    }
    const task=work().catch(error=>{if(error.status!==412)console.error('Scout task storage failed',error.status);});
    req.scoutWaitUntil?.(task);
    return reply(202,{id,state:'working',phase,at,execution,origin});
  };
}

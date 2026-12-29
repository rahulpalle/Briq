import {randomUUID,createHash} from 'node:crypto';
import {EventEmitter} from 'node:events';
import {cleanWorkspace,cleanMemory,runAgent} from './agent-runtime.mjs';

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
      if(!ifMatch && entries.size>=500)entries.delete(entries.keys().next().value);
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
      const value=row.value;
      if(value.state==='working' && Date.now()-value.at>150000)
        return reply(200,{state:'failed',error:'The worker timed out. No workspace changes were applied.'});
      return reply(200,value);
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
      const job=await store.read(key(data.id));
      if(!job || job.value.state!=='working')return reply(409,{error:'The task is no longer running.'});
      await store.write(key(data.id),{state:'cancelled',at:Date.now()},{ttlDays:1,ifMatch:job.etag});
      return reply(200,{state:'cancelled'});
    }
    const {prompt,context,model,reasoningEffort}=data || {};
    if(typeof prompt!=='string' || !prompt.trim() || prompt.length>12000 || typeof context!=='string' ||
      context.length>40000 || typeof model!=='string' || model.length>160 || model==='local')
      return reply(400,{error:'Choose a connected model and a smaller background task.'});
    const id=randomUUID(),at=Date.now(),job=await store.write(key(id),{state:'working',at},{ttlDays:7});
    const active=async()=>(await store.read(key(id)))?.etag===job.etag;
    // No request credentials, raw inputs, or executable actions are persisted.
    async function pass(draft){
      const body={model,reasoningEffort,context,messages:[{role:'user',content:prompt}]};
      if(draft)body.messages.push({role:'assistant',content:draft.slice(0,12000)},
        {role:'user',content:'Check the draft against the original assignment and sources. Correct mistakes and return the finished deliverable only.'});
      const input={method:'POST',headers:{'content-type':'application/json',cookie:req.headers.cookie},workspaceAccount:req.workspaceAccount,scoutAccountUsage:req.scoutAccountUsage,scoutDraft:true,scoutReview:Boolean(draft),body};
      const result=await run(input,new EventEmitter(),'/api/assistant',(status,value)=>({status,value}));
      if(!result?.value?.text)throw Error(result?.value?.error || 'No draft was produced.');
      return result.value.text;
    }
    async function work(){
      let result;
      try{
        if(data.workspace && typeof data.workspace==='object'){
          const changes=Array.isArray(data.changes)?data.changes.filter(item=>typeof item==='string').slice(0,40).map(item=>item.slice(0,300)):[];
          let sources=[],unavailable=[];
          if(Array.isArray(data.apps) && data.apps.length){
            try{sources=await extra.sources?.(req,data.apps,data.timeZone) || [];}catch{}
            if(sources.length<data.apps.length)unavailable=['A connected app could not be reached'];
          }
          const {text,steps,quiet,archive}=await runAgent({sources,unavailable,fetchPage:extra.fetchPage,scout:run,owner:req.workspaceAccount,cookie:req.headers.cookie,usage:req.scoutAccountUsage,
            model,reasoningEffort,prompt,workspace:cleanWorkspace(data.workspace),memory:cleanMemory(data.memory),changes,
            reason:typeof data.reason==='string'?data.reason.slice(0,2000):'',timeZone:typeof data.timeZone==='string'?data.timeZone.slice(0,80):'UTC',quiet:data.quiet===true});
          if(await active())await store.write(key(id),quiet?{state:'quiet',at}:{state:'done',text,steps,...(archive?{archive}:{}),at},{ttlDays:7,ifMatch:job.etag});
          return;
        }
        const draft=await pass();
        if(!await active() || Date.now()-at>150000)return;
        const final=await pass(draft);
        result={state:'done',text:final};
      }catch(error){result={state:'failed',error:error.message || 'Could not finish this assignment.'};}
      if(await active())await store.write(key(id),{...result,at},{ttlDays:7,ifMatch:job.etag});
    }
    const task=work().catch(error=>{if(error.status!==412)console.error('Scout task storage failed',error.status);});
    req.scoutWaitUntil?.(task);
    return reply(202,{id,state:'working'});
  };
}

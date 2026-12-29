import {randomUUID,timingSafeEqual} from 'node:crypto';
import {BlobPreconditionFailedError} from '@vercel/blob';
import engine from '../src/features/tools/simulations.js';

const root='collab-v1/';
const jobs='simulation-jobs/', results='simulation-results/', pending='simulation-pending/', schedules='simulation-schedules/';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validOwner=owner=>owner==='local'||uuid.test(owner);
const leaseMs=65_000, sliceMs=36_000;
const terminal=new Set(['completed','paused','failed','cancelled']);
const {simulationModels,simulationLegacySeries,simulationLegacyInputs}=engine;
const check=(ok,status,message)=>{
  if(!ok)throw Object.assign(Error(message),{status});
};
function snapshot(input,ids){
  check(input&&uuid.test(input.id)&&!ids.has(input.id),400,'Each case needs a unique ID.');
  ids.add(input.id);
  try{
    const model=input.templateId?simulationModels.normalize(input):simulationLegacyInputs(input);
    return {...model,id:input.id,kind:'run',name:String(input.name||'Scenario').slice(0,220),
      scenarioId:uuid.test(input.scenarioId)?input.scenarioId:null,
      decisionQuestion:String(input.decisionQuestion||'').slice(0,360),
      parentRunId:uuid.test(input.parentRunId)?input.parentRunId:undefined,
      scenarioUpdated:Number.isSafeInteger(input.scenarioUpdated)&&input.scenarioUpdated>0?input.scenarioUpdated:null,
      description:String(input.description||'').slice(0,1200),
      assumptionNotes:String(input.assumptionNotes||'').slice(0,2400),
      segment:String(input.segment||'').slice(0,100),
      derivedFrom:uuid.test(input.derivedFrom)?input.derivedFrom:undefined,
      caseName:input.caseName?String(input.caseName).slice(0,100):undefined,
      batchId:uuid.test(input.batchId)?input.batchId:undefined,
      batchName:input.batchName?String(input.batchName).slice(0,220):undefined,
      experimentId:uuid.test(input.experimentId)?input.experimentId:undefined,
      experimentBaseline:input.experimentBaseline===true};
  }catch(error){throw Object.assign(Error(error.message),{status:422});}
}
function validateBatch(data){
  check(uuid.test(data.id)&&Array.isArray(data.snapshots)&&data.snapshots.length>=1&&data.snapshots.length<=30,400,
    'Submit 1–30 cases with a valid batch ID.');
  const ids=new Set(),snapshots=data.snapshots.map(value=>snapshot(value,ids));
  check(snapshots.reduce((sum,item)=>sum+(item.periods+1)*(item.mode==='monte'?item.samples:1)*(item.templateId==='discrete-event-service-queue'?200:1),0)<=12_100_000,422,
    'This batch exceeds the simulation budget. Split it into smaller batches.');
  const now=Date.now();
  return {id:data.id,kind:'experimentBatch',snapshots,results:[],resultStorage:1,status:'queued',created:now,updated:now,revision:0,
    name:String(data.name||'Simulation batch').slice(0,220),notes:String(data.notes||'').slice(0,1200),
    experimentId:uuid.test(data.experimentId)?data.experimentId:null,
    baselineScenario:uuid.test(data.baselineScenario)?data.baselineScenario:null,
    version:Number.isSafeInteger(data.version)&&data.version>0?data.version:1,attempts:0,
    scheduleId:uuid.test(data.scheduleId)?data.scheduleId:null};
}
function publicJob(job,detail=false,includeResults=false){
  const {lease,results,snapshots,attempts,...info}=job;
  return {...info,count:snapshots.length,done:results.length,server:true,
    ...(detail?{snapshots}:{}),...(includeResults?{results}:{}),
    recovering:job.status==='running'&&lease?.until<=Date.now()};
}
function schedulerAllowed(req,secret){
  const supplied=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+secret);
  return Boolean(secret&&supplied.length===expected.length&&timingSafeEqual(supplied,expected));
}
export function createSimulationJobs({store,body,json,background,secret=process.env.CRON_SECRET,local=false,afterSlice}){
  const working=new Map();
  const key=(owner,id)=>jobs+owner+'/'+id, marker=(owner,id)=>pending+owner+'/'+id;
  const resultKey=(owner,id,caseId)=>results+owner+'/'+id+'/'+caseId;
  async function readResults(owner,job,offset=0,limit=job.results.length){
    return Promise.all(job.results.slice(offset,offset+limit).map(async result=>{
      if(!result.stored)return result;
      const entry=await store.read(resultKey(owner,job.id,result.id));
      check(entry,503,'A saved case could not be read. Retry the results page.');
      return entry.value;
    }));
  }
  async function jobResponse(url,owner,job){
    if(url.searchParams.get('view')==='summary')return publicJob(job,true);
    return publicJob({...job,results:await readResults(owner,job)},true,true);
  }
  async function update(path,transform){
    for(let i=0;i<6;i++){
      try{
        const current=await (store.readForUpdate||store.read).call(store,path);
        if(!current)return null;
        const change=transform(current.value);
        if(!change)return null;
        const next={...current.value,...change,updated:Date.now(),revision:current.value.revision+1};
        await store.write(path,next,{ifMatch:current.etag});
        return next;
      }catch(error){if(error.status!==412&&!(error instanceof BlobPreconditionFailedError))throw error;}
    }
    throw Object.assign(Error('The run changed. Retry the action.'),{status:409});
  }
  async function execute(owner,id){
    const path=key(owner,id),token=randomUUID(),started=Date.now();
    if(working.has(path))return;
    working.set(path,token);
    let continueWork=false;
    try{
      let job=await update(path,job=>{
        if(terminal.has(job.status)||job.lease?.until>Date.now())return null;
        if(job.attempts>=4)return {status:'failed',lease:null,error:'Execution was interrupted repeatedly. Resume to retry remaining cases.'};
        return {status:'running',lease:{token,until:Date.now()+leaseMs},attempts:job.attempts+1,error:null};
      });
      if(!job||job.lease?.token!==token)return;
      while(job.results.length<job.snapshots.length && Date.now()-started<sliceMs){
        const item=job.snapshots[job.results.length];
        const stored=job.resultStorage===1;
        const resultPath=resultKey(owner,id,item.id);
        let result=stored?(await store.read(resultPath))?.value:null;
        if(!result){
          try{
            const analysis=item.templateId?await simulationModels.analyze(item):(simulationLegacySeries(item),undefined);
            result={...item,updated:Date.now(),analysis};
          }catch(error){
            await update(path,current=>current.lease?.token===token?{status:'failed',lease:null,error:String(error.message).slice(0,240)}:null);
            return;
          }
          if(stored)result=await store.insert(resultPath,result);
        }
        if(stored)result={id:item.id,updated:result.updated,stored:true};
        job=await update(path,current=>{
          if(current.lease?.token!==token||current.status!=='running')return null;
          const results=[...current.results,result],finished=results.length===current.snapshots.length;
          return {results,attempts:0,status:finished?'completed':'running',lease:finished?null:{token,until:Date.now()+leaseMs},
            ...(finished?{completedAt:Date.now()}:{})};
        });
        if(!job)return;
      }
      if(job.status==='completed'){
        await store.del(marker(owner,id));
      }else{
        continueWork=Boolean(await update(path,current=>current.lease?.token===token?{status:'queued',lease:null}:null));
      }
    }finally{
      working.delete(path);
    }
    if(continueWork&&afterSlice)await afterSlice(owner,id);
  }
  function schedule(owner,id){
    background(execute(owner,id).catch(error=>console.error('Simulation processing:',error.name,error.status||'internal')));
  }
  const scheduleKey=(owner,id)=>schedules+owner+'/'+id;
  function scheduleSummary(item){
    const {batch,nextId,...summary}=item;
    return {...summary,caseCount:batch.snapshots.length};
  }
  async function runScheduled(owner,id,entry){
    if(!entry.enabled||entry.nextAt>Date.now())return;
    const jobId=entry.nextId,path=key(owner,jobId);
    let job=(await store.read(path))?.value;
    if(!job){
      await store.insert(marker(owner,jobId),{id:jobId,created:Date.now()});
      job=await store.insert(path,{...entry.batch,scheduleId:id,muteSuccess:entry.muteSuccess,created:Date.now(),updated:Date.now()});
    }
    const period=(entry.frequency==='weekly'?7:1)*86400000;
    const nextAt=entry.nextAt+(Math.floor((Date.now()-entry.nextAt)/period)+1)*period;
    const nextId=randomUUID();
    await update(scheduleKey(owner,id),current=>current.nextId===jobId?
      {nextAt,nextId,lastRun:jobId,batch:{...entry.batch,id:nextId,
        snapshots:entry.batch.snapshots.map(snapshot=>({...snapshot,id:randomUUID(),batchId:nextId}))}}:null);
  }
  async function dispatchSchedules(limit){
    let cursor;
    do{
      const page=await store.list(schedules,{cursor,limit:24});
      for(const entry of page.blobs){
        if(Date.now()>limit)return;
        const [owner,id,...rest]=entry.pathname.slice((root+schedules).length).split('/');
        if(rest.length||!validOwner(owner)||!uuid.test(id))continue;
        try{
          const row=(await store.read(scheduleKey(owner,id)))?.value;
          if(row)await runScheduled(owner,id,row);
        }catch(error){console.error('Simulation schedule failure:',error.name,error.status||'internal');}
      }
      cursor=page.hasMore?page.cursor:undefined;
    }while(cursor);
  }
  async function recover(){
    let cursor;
    const started=Date.now();
    await dispatchSchedules(started+7500);
    do{
      const page=await store.list(pending,{cursor,limit:24});
      for(let i=0;i<page.blobs.length;i+=4){
        if(Date.now()-started>=18000)return;
        await Promise.allSettled(page.blobs.slice(i,i+4).map(async entry=>{
          const [owner,id,...extra]=entry.pathname.slice((root+pending).length).split('/');
          if(extra.length||!validOwner(owner)||!uuid.test(id))return;
          const job=(await store.read(key(owner,id)))?.value;
          if(!job)return;
          if(job.status==='completed'||job.status==='cancelled'){await store.del(marker(owner,id));return;}
          if(!terminal.has(job.status)&&!(job.lease?.until>Date.now()))await execute(owner,id);
        }));
      }
      cursor=page.hasMore?page.cursor:undefined;
    }while(cursor);
  }
  if(local){
    const timer=setInterval(()=>recover().catch(error=>console.error('Simulation recovery:',error.name)),10_000);
    timer.unref();
  }
  async function handler(req,res,url,owner){
    const action=url.searchParams.get('action'),id=url.searchParams.get('id');
    if(action==='recover'||action==='continue'){
      check(!local&&req.method==='GET'&&schedulerAllowed(req,secret),401,'Scheduler authentication required.');
      if(action==='continue'){
        const account=url.searchParams.get('owner');
        check(validOwner(account)&&uuid.test(id),400,'Invalid simulation job.');
        schedule(account,id);
      }else background(recover().catch(error=>console.error('Simulation recovery:',error.name)));
      res.statusCode=202;
      return json(res,{accepted:true});
    }
    check(validOwner(owner),401,'Sign in to use background simulations.');
    if(req.method==='GET'&&action==='schedule-list'){
      const page=await store.list(schedules+owner+'/',{limit:25});
      const entries=await Promise.all(page.blobs.map(entry=>store.read(entry.pathname.slice(root.length))));
      return json(res,{schedules:entries.filter(Boolean).map(entry=>scheduleSummary(entry.value))});
    }
    if(req.method==='GET'&&action==='list'){
      const cursor=url.searchParams.get('cursor');
      check(!cursor||cursor.length<=8192,400,'Invalid cursor.');
      const page=await store.list(jobs+owner+'/',{limit:24,cursor:cursor||undefined});
      const entries=await Promise.all(page.blobs.map(entry=>store.read(entry.pathname.slice(root.length))));
      return json(res,{jobs:entries.filter(Boolean).map(entry=>publicJob(entry.value)),
        cursor:page.hasMore?page.cursor:null});
    }
    if(req.method==='GET'&&action==='results'){
      check(uuid.test(id),400,'Invalid simulation job.');
      const offset=Number(url.searchParams.get('offset')??0),limit=Number(url.searchParams.get('limit')??4);
      check(Number.isInteger(offset)&&offset>=0&&offset<=30&&Number.isInteger(limit)&&limit>=1&&limit<=5,
        400,'Choose a valid result page.');
      const job=(await store.read(key(owner,id)))?.value;
      check(job,404,'Simulation job unavailable.');
      const page=await readResults(owner,job,offset,limit);
      const next=offset+page.length;
      return json(res,{results:page,offset,total:job.results.length,next:next<job.results.length?next:null});
    }
    if(req.method==='GET'&&action==='job'){
      check(uuid.test(id),400,'Invalid simulation job.');
      const job=(await store.read(key(owner,id)))?.value;
      check(job,404,'Simulation job unavailable.');
      if(!terminal.has(job.status)&&!(job.lease?.until>Date.now()))schedule(owner,id);
      const since=url.searchParams.get('since');
      if(since!==null && Number(since)===job.revision)return json(res,{unchanged:true});
      return json(res,{job:await jobResponse(url,owner,job)});
    }
    check(req.method==='POST'&&req.headers.origin&&new URL(req.headers.origin).host===req.headers.host&&
      req.headers['sec-fetch-site']!=='cross-site',403,'Open this action in Briq.');
    if(action==='schedule'){
      const data=await body(req),start=Date.parse(data.firstAt);
      check(uuid.test(data.id)&&['daily','weekly'].includes(data.frequency)&&Number.isFinite(start)&&start>Date.now()&&
        start<Date.now()+366*86400000,422,'Choose a future UTC start and daily or weekly frequency.');
      await store.meter('simulation-schedule-'+owner,20);
      const available=await store.list(schedules+owner+'/',{limit:21});
      const path=scheduleKey(owner,data.id),existing=await store.read(path);
      check(existing||available.blobs.length<20,429,'Up to 20 saved simulation schedules per account.');
      const batch=validateBatch(data.batch||{});
      const scheduleRecord={id:data.id,name:batch.name,experimentId:batch.experimentId,frequency:data.frequency,enabled:true,muteSuccess:data.muteSuccess===true,
        nextAt:start,nextId:batch.id,batch,revision:existing?.value.revision??0,updated:Date.now()};
      const saved=existing?await update(path,()=>scheduleRecord):await store.insert(path,scheduleRecord);
      return json(res,{schedule:scheduleSummary(saved)});
    }
    if(action==='schedule-toggle'){
      check(uuid.test(id),400,'Invalid simulation schedule.');
      const data=await body(req);
      const changed=await update(scheduleKey(owner,id),current=>({
        enabled:data.enabled===true,nextAt:Math.max(current.nextAt,Date.now()+5000)
      }));
      check(changed,404,'Simulation schedule unavailable.');
      return json(res,{schedule:scheduleSummary(changed)});
    }
    if(action==='submit'){
      const data=await body(req),candidate=validateBatch(data);
      const path=key(owner,candidate.id);
      let job=(await store.read(path))?.value;
      if(!job){
        await store.meter('simulation-submit-'+owner,30);
        await store.insert(marker(owner,candidate.id),{id:candidate.id,created:Date.now()});
        job=await store.insert(path,candidate);
      }
      if(!terminal.has(job.status)){
        await store.insert(marker(owner,job.id),{id:job.id});
        schedule(owner,job.id);
      }
      res.statusCode=202;
      return json(res,{job:await jobResponse(url,owner,job)});
    }
    check(uuid.test(id),400,'Invalid simulation job.');
    const path=key(owner,id);
    const existing=await store.read(path);
    check(existing,404,'Simulation job unavailable.');
    if(action==='pause'){
      const job=await update(path,job=>terminal.has(job.status)?null:{status:'paused',lease:null});
      return json(res,{job:await jobResponse(url,owner,job||(await store.read(path)).value)});
    }
    if(action==='cancel'){
      const job=await update(path,job=>['completed','cancelled'].includes(job.status)?null:{status:'cancelled',lease:null});
      if(job)await store.del(marker(owner,id));
      return json(res,{job:await jobResponse(url,owner,job||(await store.read(path)).value)});
    }
    check(action==='resume',404,'Unknown simulation action.');
    const job=await update(path,job=>['paused','failed'].includes(job.status)?{status:'queued',lease:null,error:null,attempts:0}:null)
      || (await store.read(path)).value;
    if(!terminal.has(job.status)){
      await store.insert(marker(owner,id),{id});
      schedule(owner,id);
    }
    res.statusCode=202;
    return json(res,{job:await jobResponse(url,owner,job)});
  }
  return {handler,recover};
}

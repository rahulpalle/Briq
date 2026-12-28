import {randomUUID,timingSafeEqual} from 'node:crypto';
import {BlobPreconditionFailedError} from '@vercel/blob';
import {agentEventNames,baselineOf,changesSince,cleanMemory,cleanWorkspace,detectEvents,dueOccurrence,localClock,runAgent,watchState} from '../agent-runtime.mjs';

const root='collab-v1/',prefix='agent-schedules/';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validOwner=owner=>owner==='local' || uuid.test(owner || '');
const check=(ok,status,message)=>{if(!ok)throw Object.assign(Error(message),{status});};
const eventGap=10*60000,eventLimit=8,leaseMs=90000;

function cleanAgent(input){
  check(input && uuid.test(input.id),400,'Invalid agent.');
  check(typeof input.prompt==='string' && input.prompt.trim() && input.prompt.length<=12000,400,'Shorten this agent’s task or instructions.');
  check(typeof input.model==='string' && input.model && input.model.length<=160 && input.model!=='local' && !input.model.startsWith('personal:'),
    400,'Choose a built-in connected model to run agents while Briq is closed.');
  const plan=input.schedule;
  if(plan)check(['daily','weekdays','weekly'].includes(plan.repeat) && /^([01]\d|2[0-3]):[0-5]\d$/.test(plan.time) &&
    Number.isInteger(plan.day) && plan.day>=0 && plan.day<=6 && Number.isFinite(plan.since),400,'Invalid schedule.');
  const trigger=input.trigger;
  if(trigger)check(agentEventNames.includes(trigger.event) && Number.isFinite(trigger.since),400,'Invalid trigger.');
  check(plan || trigger,400,'Choose when this agent should run.');
  return {
    id:input.id,name:String(input.name || 'Agent').slice(0,80),task:String(input.task || '').slice(0,3000),prompt:input.prompt,
    model:input.model,reasoningEffort:['low','medium','high'].includes(input.reasoningEffort)?input.reasoningEffort:undefined,
    timeZone:localClock(String(input.timeZone || 'UTC').slice(0,80)).zone,
    project:typeof input.project==='string'?input.project.slice(0,80):null,
    schedule:plan?{repeat:plan.repeat,time:plan.time,day:plan.day,since:plan.since}:null,
    trigger:trigger?{event:trigger.event,since:trigger.since}:null,
    workspace:cleanWorkspace(input.workspace)
  };
}

export function createAgentSchedules({store,body,json,background,scout,usage=()=>undefined,secret=process.env.CRON_SECRET,local=false,now=Date.now}){
  const key=(owner,id)=>prefix+owner+'/'+id;
  const busy=new Set();
  async function update(path,change){
    for(let attempt=0;attempt<6;attempt++){
      try{
        const current=await (store.readForUpdate || store.read).call(store,path);
        if(!current)return null;
        const next=change(current.value);
        if(!next)return null;
        await store.write(path,next,{ifMatch:current.etag});
        return next;
      }catch(error){if(error.status!==412 && !(error instanceof BlobPreconditionFailedError))throw error;}
    }
    throw Object.assign(Error('This agent changed. Try again.'),{status:409});
  }
  async function owned(owner){
    const page=await store.list(prefix+owner+'/',{limit:60});
    return page.blobs.map(blob=>blob.pathname.slice((root+prefix+owner+'/').length)).filter(id=>uuid.test(id));
  }
  function nextRun(agent,at){
    if(agent.lease?.until>at)return null;
    const occurrence=dueOccurrence(agent.schedule,agent.timeZone,at);
    if(occurrence && agent.lastDay!==occurrence.day)return {kind:'schedule',day:occurrence.day,reason:'Scheduled run'};
    if(agent.trigger && agent.pending?.length){
      const today=localClock(agent.timeZone,at).day;
      const count=agent.eventDay===today?agent.eventCount || 0:0;
      if(count>=eventLimit || at-(agent.lastEventAt || 0)<eventGap)return null;
      return {kind:'event',day:today,count,events:agent.pending,reason:agent.pending.map(item=>item.text).join('\n').slice(0,2000)};
    }
    return null;
  }
  function observe(agent,at){
    if(!agent.trigger)return agent;
    const found=detectEvents(agent.trigger.event,agent.watch,agent.workspace,agent.timeZone,at);
    const pending=[...(agent.pending || [])];
    for(const item of found)if(!pending.some(row=>row.key===item.key))pending.push(item);
    return {...agent,watch:watchState(agent.workspace,agent.timeZone,at),pending:pending.slice(-20)};
  }
  async function execute(owner,id){
    const path=key(owner,id);
    if(busy.has(path))return false;
    busy.add(path);
    try{
      const at=now(),token=randomUUID();
      let run;
      const agent=await update(path,current=>{
        const seen=observe(current,at);
        run=nextRun(seen,at);
        if(!run)return seen.trigger && seen.pending.length!==(current.pending || []).length?seen:null;
        return {...seen,lease:{token,until:at+leaseMs},
          ...(run.kind==='schedule'?{lastDay:run.day}:{pending:[],eventDay:run.day,eventCount:run.count+1,lastEventAt:at})};
      });
      if(!agent || agent.lease?.token!==token)return false;
      const result={id:randomUUID(),agent:id,at,task:agent.task,project:agent.project,kind:run.kind,reason:run.reason};
      try{
        const output=await runAgent({scout:scout(),owner:owner==='local'?undefined:owner,usage:usage(owner),model:agent.model,
          reasoningEffort:agent.reasoningEffort,prompt:agent.prompt,workspace:agent.workspace,memory:agent.memory || [],
          changes:changesSince(agent.baseline,agent.workspace),reason:run.reason,timeZone:agent.timeZone,syncedAt:agent.syncedAt});
        Object.assign(result,{state:'done',text:output.text.slice(0,20000),steps:output.steps});
      }catch(error){
        Object.assign(result,{state:'failed',error:String(error.message || 'The agent could not finish.').slice(0,400)});
      }
      await update(path,current=>{
        if(current.lease?.token!==token)return null;
        const done=result.state==='done';
        return {...current,lease:null,results:[...(current.results || []),result].slice(-10),
          ...(done?{memory:cleanMemory([{at,text:result.text},...(current.memory || [])]),baseline:baselineOf(agent.workspace,at)}:{})};
      });
      return true;
    }finally{busy.delete(path);}
  }
  async function runOwner(owner,deadline){
    for(const id of await owned(owner)){
      if(Date.now()>deadline)return;
      try{await execute(owner,id);}catch(error){console.error('Agent schedule failure:',error.name,error.status || 'internal');}
    }
  }
  async function dispatch(){
    const deadline=Date.now()+20000;
    let cursor;
    do{
      const page=await store.list(prefix,{cursor,limit:50});
      const entries=page.blobs.map(blob=>blob.pathname.slice((root+prefix).length).split('/'))
        .filter(([owner,id,extra])=>!extra && validOwner(owner) && uuid.test(id));
      for(let i=0;i<entries.length;i+=4){
        if(Date.now()>deadline)return;
        await Promise.allSettled(entries.slice(i,i+4).map(([owner,id])=>execute(owner,id)));
      }
      cursor=page.hasMore?page.cursor:undefined;
    }while(cursor);
  }
  let timer;
  function startLocal(){
    if(!local || timer)return;
    timer=setInterval(()=>dispatch().catch(error=>console.error('Agent scheduler:',error.name)),30000);
    timer.unref();
  }
  async function status(owner){
    const rows=await Promise.all((await owned(owner)).map(id=>store.read(key(owner,id))));
    const agents=rows.filter(Boolean).map(row=>row.value);
    return {agents:agents.map(agent=>({id:agent.id,syncedAt:agent.syncedAt,running:agent.lease?.until>now(),lastDay:agent.lastDay || null})),
      results:agents.flatMap(agent=>agent.results || [])};
  }
  async function handler(req,res,url,owner){
    const action=url.searchParams.get('action');
    if(action==='dispatch'){
      const supplied=Buffer.from(req.headers.authorization || ''),expected=Buffer.from('Bearer '+secret);
      check(!local && req.method==='GET' && secret && supplied.length===expected.length && timingSafeEqual(supplied,expected),401,'Scheduler authentication required.');
      background(dispatch().catch(error=>console.error('Agent dispatch:',error.name)));
      res.statusCode=202;
      return json(res,{accepted:true});
    }
    check(validOwner(owner),401,'Sign in to run agents in the background.');
    startLocal();
    if(req.method==='GET' && action==='status')return json(res,await status(owner));
    check(req.method==='POST' && req.headers.origin && new URL(req.headers.origin).host===req.headers.host &&
      req.headers['sec-fetch-site']!=='cross-site',403,'Open this action in Briq.');
    const data=await body(req);
    if(action==='sync'){
      const agent=cleanAgent(data);
      await store.meter('agent-sync-'+owner,240);
      const path=key(owner,agent.id),at=now();
      const memory=cleanMemory(data.memory);
      const merge=current=>{
        const sameTrigger=current.trigger && agent.trigger && current.trigger.event===agent.trigger.event && current.trigger.since===agent.trigger.since;
        const reset=Number.isFinite(data.memoryReset) && data.memoryReset>(current.memoryReset || 0);
        const remembered=[...memory,...(reset?[]:current.memory || [])].sort((a,b)=>b.at-a.at).filter((run,index,all)=>all.findIndex(other=>other.text===run.text)===index);
        return {...current,...agent,syncedAt:at,memory:cleanMemory(remembered),
          ...(reset?{memoryReset:data.memoryReset,baseline:null}:{}),
          lastDay:current.lastDay || (typeof data.lastDay==='string'?data.lastDay.slice(0,10):null),
          watch:sameTrigger?current.watch:agent.trigger?watchState(agent.workspace,agent.timeZone,at):null,
          pending:sameTrigger?current.pending || []:[]};
      };
      if(!await update(path,merge)){
        check((await owned(owner)).length<20,429,'Up to 20 agents can run while Briq is closed.');
        await store.insert(path,{...merge({}),results:[]});
      }
      return json(res,{ok:true});
    }
    if(action==='remove'){
      check(uuid.test(data.id),400,'Invalid agent.');
      await store.del(key(owner,data.id));
      return json(res,{ok:true});
    }
    if(action==='ack'){
      check(uuid.test(data.agent) && Array.isArray(data.ids),400,'Invalid result.');
      await update(key(owner,data.agent),current=>({...current,results:(current.results || []).filter(result=>!data.ids.includes(result.id))}));
      return json(res,{ok:true});
    }
    if(action==='tick'){
      background(runOwner(owner,Date.now()+20000));
      return json(res,await status(owner));
    }
    check(false,404,'Unknown agent action.');
  }
  return {handler,dispatch,execute,startLocal};
}

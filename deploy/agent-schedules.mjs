import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {agentMeter,agentEventNames,baselineOf,changesSince,cleanMemory,cleanWorkspace,detectEvents,dueOccurrence,localClock,matchesConditions,runAgent,watchState} from '../server/agents/agent-runtime.mjs';
import {agentDisplayText,readPublicPage} from '../server/agents/agent-web.mjs';
import {referenceRate,treasuryCurve,periods} from '../server/agents/agent-apps.mjs';
import {approvalBinding,casUpdate,check,cleanAppIds,createAgentConnections,uuid} from './agent-connections.mjs';

const root='collab-v1/',prefix='agent-schedules/';
const validOwner=owner=>owner==='local' || uuid.test(owner || '');
// The lease outlasts the longest hosted function, so a run is never claimed twice.
const eventGap=10*60000,eventLimit=8,leaseMs=330000,pollGap=4*60000,retryGap=5*60000,retries=2,lateMs=6*3600000;
const sourceKeys=['mail','messages','crm','calendar'];

function cleanAgent(input){
  check(input && uuid.test(input.id),400,'Invalid agent.');
  check(typeof input.prompt==='string' && input.prompt.trim() && input.prompt.length<=12000,400,'Shorten this agent’s task or instructions.');
  check(typeof input.model==='string' && input.model && input.model.length<=160 && input.model!=='local' && !input.model.startsWith('personal:'),
    400,'Choose a built-in connected model to run agents while Briq is closed.');
  const plan=input.schedule;
  if(plan)check(['once','daily','weekdays','weekly','monthly','custom'].includes(plan.repeat) && /^([01]\d|2[0-3]):[0-5]\d$/.test(plan.time) &&
    Number.isInteger(plan.day) && plan.day>=0 && plan.day<=6 && Number.isFinite(plan.since),400,'Invalid schedule.');
  if(plan?.repeat==='once')check(Number.isSafeInteger(plan.at) && plan.at>plan.since && plan.at<8640000000000000 &&
    /^\d{4}-\d\d-\d\d$/.test(plan.date) && localClock(input.timeZone || 'UTC',plan.at).stamp===plan.date+'T'+plan.time,400,'Invalid follow-up time.');
  if(plan?.repeat==='monthly')check(Number.isInteger(plan.monthDay) && plan.monthDay>=1 && plan.monthDay<=31,400,'Choose a day from 1 to 31.');
  if(plan?.repeat==='custom')check(Array.isArray(plan.days) && plan.days.length>0 && plan.days.length<=7 && plan.days.every(n=>Number.isInteger(n)&&n>=0&&n<=6),400,'Choose the days to run.');
  const trigger=input.trigger;
  if(trigger)check(agentEventNames.includes(trigger.event) && Number.isFinite(trigger.since),400,'Invalid trigger.');
  check(plan || trigger,400,'Choose when this agent should run.');
  return {
    id:input.id,name:String(input.name || 'Agent').slice(0,80),task:String(input.task || '').slice(0,3000),prompt:input.prompt,
    model:input.model,reasoningEffort:['low','medium','high'].includes(input.reasoningEffort)?input.reasoningEffort:undefined,
    timeZone:localClock(String(input.timeZone || 'UTC').slice(0,80)).zone,
    project:typeof input.project==='string'?input.project.slice(0,80):null,
    tokenLimit:Number.isSafeInteger(input.tokenLimit) && input.tokenLimit>0?input.tokenLimit:null,
    dailyLimit:Number.isInteger(input.dailyLimit) && input.dailyLimit>0?Math.min(eventLimit,input.dailyLimit):eventLimit,
    schedule:plan?{...(plan.repeat==='once'?{date:plan.date,at:plan.at}:plan.repeat==='monthly'?{monthDay:plan.monthDay}:plan.repeat==='custom'?{days:plan.days}:{}),repeat:plan.repeat,time:plan.time,day:plan.day,since:plan.since}:null,
    trigger:trigger?{...(typeof trigger.conditions==='string' && trigger.conditions?{conditions:trigger.conditions.slice(0,500),any:trigger.any===true}:{}),event:trigger.event,since:trigger.since,...(typeof trigger.match==='string' && trigger.match.trim()?{match:trigger.match.slice(0,500)}:{})}:null,
    quiet:input.quiet===true,
    scope:typeof input.scope==='string'?input.scope.slice(0,80):'',
    // Only sources the user named here are fetched live by the server.
    access:Array.isArray(input.access)?sourceKeys.filter(key=>input.access.includes(key)):[],
    apps:cleanAppIds(input.apps),actions:input.actions!==false,
    workspace:cleanWorkspace(input.workspace)
  };
}
const transient=error=>[429,503,504].includes(error?.status);
const within=(promise,ms=20000)=>{
  let timer;
  return Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Object.assign(Error('It took too long to answer.'),{status:504})),ms);})]).finally(()=>clearTimeout(timer));
};

export function createAgentSchedules({store,body,json,background,scout,usage=()=>undefined,secret=process.env.CRON_SECRET,local=false,now=Date.now,
  providers,chat,secretKey,fetchPage,continueLater}){
  const key=(owner,id)=>prefix+owner+'/'+id;
  const busy=new Set(),polled=new Map();
  const update=casUpdate(store);
  const links=createAgentConnections({store,providers,chat,key:secretKey,fetchPage,now});
  const load=async(owner,id)=>(await store.read(key(owner,id)))?.value || null;
  async function owned(owner){
    const page=await store.list(prefix+owner+'/',{limit:60});
    return page.blobs.map(blob=>blob.pathname.slice((root+prefix+owner+'/').length)).filter(id=>uuid.test(id));
  }
  // Only a hosted, read-only schedule with the same configuration may
  // recover a crashed worker. Never re-run an event or an attempted delivery.
  function recoveryKey(agent){
    if(local || agent.actions!==false || !agent.schedule || agent.trigger ||
       agent.access?.length || agent.apps?.length)return null;
    return createHash('sha256').update(JSON.stringify([approvalBinding(agent),agent.model,
      agent.reasoningEffort,agent.schedule,agent.timeZone,agent.project,agent.tokenLimit])).digest('hex');
  }
  function nextRun(agent,at){
    if(agent.tokenLimit && agent.balance?.day===localClock(agent.timeZone,at).day && agent.balance.tokens>=agent.tokenLimit)return null;
    if(agent.lease?.until>at || agent.retry?.after>at)return null;
    const occurrence=dueOccurrence(agent.schedule,agent.timeZone,at);
    const recovery=agent.retry?.recovery;
    if(occurrence && recovery && recovery.day===occurrence.day && agent.lastDay===occurrence.day &&
       recovery.key && recovery.key===recoveryKey(agent) && occurrence.at===recovery.dueAt)
      return {kind:'schedule',day:occurrence.day,dueAt:occurrence.at,reason:'Recovering interrupted read-only task',late:true};
    if(occurrence && agent.lastDay!==occurrence.day)return {kind:'schedule',day:occurrence.day,dueAt:occurrence.at,reason:'Scheduled run',late:at-occurrence.at>lateMs};
    if(agent.trigger && agent.pending?.length){
      const today=localClock(agent.timeZone,at).day;
      const count=agent.eventDay===today?agent.eventCount || 0:0;
      if(count>=(agent.dailyLimit || eventLimit) || at-(agent.lastEventAt || 0)<eventGap)return null;
      return {kind:'event',day:today,count,events:agent.pending,reason:agent.pending.map(item=>item.text).join('\n').slice(0,2000)};
    }
    return null;
  }
  const withLive=(workspace,live)=>live?{...workspace,...(live.mail?{mail:live.mail}:{}),...(live.messages?{messages:live.messages}:{}),
    ...(live.events?{events:[...workspace.events,...live.events].sort((a,b)=>a.startAt-b.startAt).slice(0,300)}:{})}:workspace;
  function observe(agent,at,live){
    if(!agent.trigger)return agent;
    const event=agent.trigger.event,source=withLive(agent.workspace,live);
    // Once the server watches this source itself, an older browser copy must not move the clock.
    const skip=!live && agent.liveWatch && watched(agent);
    if(skip)return {...agent,pending:agent.pending || []};
    const found=event==='calendar_added' && live && !agent.liveWatch?[]:detectEvents(event,agent.watch,live?.triggerView?{...source,...live.triggerView}:source,agent.timeZone,at,agent.trigger.match || '',agent.trigger.conditions,agent.trigger.any);
    const pending=[...(agent.pending || [])];
    for(const item of found)if(!pending.some(row=>row.key===item.key))pending.push(item);
    const watch=watchState(source,agent.timeZone,at);
    // Remember ids that dropped out of view so they are not reported twice.
    if(agent.watch && event==='mail_received')watch.mail=[...new Set([...watch.mail,...(agent.watch.mail || [])])].slice(0,200);
    if(agent.watch && event==='message_received')watch.rooms={...watch.rooms,...Object.fromEntries(Object.entries(agent.watch.rooms || {})
      .filter(([id])=>!Object.hasOwn(watch.rooms,id)).slice(0,40))};
    return {...agent,watch,pending:pending.slice(-20),...(live?{liveAt:at,liveWatch:true,problem:null}:{})};
  }
  // Which live source a trigger depends on.
  function watched(agent){
    const access=agent.access || [],event=agent.trigger?.event;
    return event==='mail_received' && access.includes('mail')?'mail':event==='message_received' && access.includes('messages') && agent.chat?'messages':
      ['calendar_added','calendar_soon','meeting_ended'].includes(event) && access.includes('calendar')?'calendar':null;
  }
  async function poll(owner,agent,at){
    const kind=watched(agent);
    if(!kind || agent.lease?.until>at)return null;
    const path=key(owner,agent.id);
    const today=localClock(agent.timeZone,at).day;
    if(agent.eventDay===today && agent.eventCount>=(agent.dailyLimit || eventLimit))return null;
    if(at-Math.max(polled.get(path) || 0,agent.liveAt || 0)<(local?2*60000:pollGap))return null;
    polled.set(path,at);
    if(polled.size>5000)polled.delete(polled.keys().next().value);
    try{
      if(kind==='messages')return {messages:await within(chat.recent(agent.chat,{items:false}))};
      const live=links.providerFor(owner);
      if(!live)return null;
      if(kind==='calendar')return {events:await within(live.events(agent.timeZone,at))};
      const known=new Set(agent.watch?.mail || []);
      const mail=await within(live.mail('inbox',{pages:1}));
      const own=new Set((await live.mailboxes()).map(box=>box.email.toLowerCase()).filter(Boolean));
      return {mail,triggerView:{mail:mail.filter(item=>!known.has(item.id) && !own.has(item.address.toLowerCase()))}};
    }catch(error){
      // With nothing connected, fall back to the copy the browser sends.
      return error.status===404?null:{missed:true,problem:[400,401,403].includes(error.status)?String(error.message).slice(0,200):''};
    }
  }
  // Refresh live sources right before a run.
  async function gather(owner,agent,at){
    const access=agent.access || [],workspace={...agent.workspace},fresh=[],unavailable=[];
    if(workspace.memoryUntil<=at)workspace.memories=[];
    const attempt=async(name,run)=>{
      try{await within(run(),20000);fresh.push(name);return true;}
      catch(error){unavailable.push(name+': '+(error.status?error.message:'could not be reached.'));return false;}
    };
    const provider=access.includes('mail') || access.includes('calendar')?links.providerFor(owner):null;
    let events;
    if(access.includes('calendar') && !provider)unavailable.push('Calendar: no Google or Outlook calendar is connected.');
    // Without a live connection only the browser's older copy remains.
    if(access.includes('mail') && !provider)unavailable.push(workspace.mail?.length?'Email: fresh email could not be loaded. Only an older copy is available. Open Briq to reconnect.':'Email: no Gmail or Outlook mailbox is connected.');
    if(access.includes('messages') && !(agent.chat && chat))unavailable.push('Briq messages: sign in to Messages in Briq.');
    const loading=agent.apps?.length?within(links.sources(owner,agent.apps,agent.timeZone)).catch(()=>[]):[];
    const [,mailOk]=await Promise.all([
      access.includes('calendar') && provider?attempt('Calendar',async()=>{events=await provider.events(agent.timeZone,at);}):false,
      access.includes('mail') && provider?attempt('Email',async()=>{
        const mail=await provider.mail('inbox');
        const sent=await provider.mail('sent').catch(()=>null);
        Object.assign(workspace,{mail,sent:sent || workspace.sent || []});
        if(!sent)unavailable.push('Sent email: could not be reached.');
      }):false,
      access.includes('messages') && agent.chat && chat?attempt('Briq messages',async()=>{workspace.messages=await chat.recent(agent.chat,{items:true});}):false
    ]);
    if(events)workspace.events=withLive(workspace,{events}).events;
    const sources=await loading;
    if(sources.length<(agent.apps?.length || 0))unavailable.push('A connected app chosen for this automation is no longer available.');
    return {workspace,fresh,unavailable,sources,live:mailOk?provider:undefined};
  }
  async function execute(owner,id){
    const path=key(owner,id);
    if(busy.has(path))return false;
    busy.add(path);
    try{
      const at=now(),token=randomUUID();
      const before=await load(owner,id);
      if(!before)return false;
      if(before.lease && before.lease.until<=at){
        await update(path,current=>{
          const lease=current.lease;
          if(!lease || lease.until>at)return null;
          // An expired lease proves no more progress was recorded. The
          // detection time is not a successful worker completion time.
          const entry={id:lease.run || lease.token,at:lease.at || lease.until-leaseMs,kind:lease.kind || 'schedule',
            finishedAt:lease.until,state:'expired',stepCount:lease.stepCount || 0,...lease.usage};
          const recovery=lease.recovery;
          if(recovery?.key && lease.kind==='schedule' && !lease.committing && lease.attempt===1 &&
             recovery.key===recoveryKey(current) && current.lastDay===recovery.day && at-recovery.dueAt<=lateMs){
            const day=localClock(current.timeZone,at).day;
            const prior=current.balance?.day===day?current.balance:null;
            const balance={day,tokens:(prior?.tokens||0)+(entry.tokens||0),requests:(prior?.requests||0)+(entry.requests||0)};
            return {...current,lease:null,balance,retry:{count:1,after:at+retryGap,recovery},
              history:[{...entry,state:'retry'},...(current.history || [])].slice(0,30)};
          }
          return {...current,lease:null,retry:null,history:[entry,...(current.history || [])].slice(0,30),
            results:[...(current.results || []),{...entry,agent:id,task:current.task,project:current.project,
              reason:lease.reason || 'Scheduled run',state:'failed',expired:true,
              error:'This run stopped before it finished. Check the destination if it was set to send a message.'}].slice(-10)};
        });
      }
      const fetched=await poll(owner,before,at),live=fetched && !fetched.missed?fetched:null;
      if(fetched?.problem && before.problem!==fetched.problem)await update(path,current=>({...current,problem:fetched.problem}));
      if(fetched?.missed && !before.pending?.length)return false;
      const preview=observe(before,at,live);
      if(!nextRun(preview,at)){
        // Persist progress only occasionally to limit writes, and always for new events.
        const changed=before.trigger && (preview.pending.length!==(before.pending || []).length || live && (before.problem || !before.liveWatch || at-(before.liveAt || 0)>3600000*6 ||
          before.trigger.event==='calendar_added' && (live.events || []).some(item=>!(before.watch?.calendar || []).includes(item.id)) ||
          (live.mail || []).some(item=>!(before.watch?.mail || []).includes(item.id))));
        if(changed)await update(path,current=>current.trigger?.since===before.trigger.since && !(current.lease?.until>at)?observe(current,at,live):null);
        return false;
      }
      let run;
      const runId=randomUUID();
      const agent=await update(path,current=>{
        const seen=observe(current,at,live);
        run=nextRun(seen,at);
        if(!run)return null;
        return {...seen,lease:{token,until:at+leaseMs,at,run:runId,kind:run.kind,reason:run.reason.slice(0,500),
          phase:'Preparing sources',updatedAt:at,stepCount:0,attempt:1+(seen.retry?.count || 0),
          ...(run.kind==='schedule' && recoveryKey(seen) && {recovery:{key:recoveryKey(seen),day:run.day,dueAt:run.dueAt}}),
          ...(run.dueAt && {lagMs:Math.max(0,at-run.dueAt)})},
          ...(run.kind==='schedule'?{lastDay:run.day}:{pending:[],eventDay:run.day,eventCount:run.count+1,lastEventAt:at})};
      });
      if(!agent || agent.lease?.token!==token)return false;
      const result={id:runId,agent:id,at,task:agent.task,project:agent.project,kind:run.kind,reason:run.reason};
      const {meter,measureUsage}=agentMeter();
      const onProgress=async stepCount=>{
        const updatedAt=now();
        const saved=await update(path,current=>current.lease?.token===token && current.lease.until>updatedAt?
          {...current,lease:{...current.lease,phase:stepCount?'Working with sources':'Analyzing',
            stepCount,updatedAt,usage:{...meter}}}:null);
        if(!saved)throw Error('This run is no longer active.');
      };
      let retry=false;
      try{
        const grant=await links.readGrant(owner,id);
        const input=await gather(owner,agent,at);
        const target=grant?.delivery?.target;
        const auto=target && grant.delivery.mode==='auto';
        // One bad fetch should not spoil the day's delivery. Try again shortly.
        if(auto && input.unavailable.length && (agent.retry?.count || 0)<1 && input.unavailable.some(text=>/too long|could not|limit|paused/i.test(text)))
          throw Object.assign(Error(input.unavailable[0]),{status:503});
        const output=await runAgent({scout:scout(),owner:owner==='local'?undefined:owner,usage:usage(owner),measureUsage,onProgress,model:agent.model,
          reasoningEffort:agent.reasoningEffort,prompt:agent.prompt,...input,fetchPage,memory:agent.memory || [],
          changes:changesSince(agent.baseline,agent.workspace),reason:run.reason,timeZone:agent.timeZone,syncedAt:agent.syncedAt,quiet:agent.quiet,
          ...(target?{delivery:{kind:target.kind,limit:target.limit}}:{}),autoArchive:Boolean(grant?.archive && input.live),
          newMail:run.kind==='event' && agent.trigger?.event==='mail_received'?(input.workspace.mail || []).filter(mail=>run.events.some(item=>item.key===mail.id)).slice(0,8):[]});
        if(output.quiet)Object.assign(result,{state:'quiet'});
        else{
          let text=output.text;
          if(text.length>60000)text=agentDisplayText(text).slice(0,20000);
          Object.assign(result,{state:'done',text,steps:output.steps});
          try{
            Object.assign(result,await links.act(owner,agent,grant,{id:runId},{output,live:input.live,late:run.late,
              active:async()=>{const claimed=await update(path,current=>current.lease?.token===token && current.lease.until>now() && approvalBinding(current)===approvalBinding(agent)?
                {...current,lease:{...current.lease,committing:true,phase:'Delivering',updatedAt:now(),usage:{...meter}}}:null);
              return claimed?.lease?.token===token && claimed.lease.committing;}}));
          }catch(error){
            console.error('Agent delivery failure:',error.name,error.status || 'internal');
            result.delivery={kind:target?.kind || '',label:target?.label || '',state:'unknown',note:'Briq could not confirm delivery. Check the destination before sending again.'};
          }
        }
      }catch(error){
        retry=transient(error) && !agent.retry?.recovery && (agent.retry?.count || 0)<retries;
        Object.assign(result,{state:'failed',error:String(error.message || 'The agent could not finish.').slice(0,400)});
      }
      await update(path,current=>{
        if(current.lease?.token!==token || current.lease.until<=now())return null;
        result.finishedAt=now();
        result.stepCount=result.steps?.length ?? current.lease.stepCount;
        result.attempt=current.lease.attempt;
        if(current.lease.lagMs!=null)result.lagMs=current.lease.lagMs;
        result.usage=meter;
        const day=localClock(agent.timeZone,at).day;
        const prior=current.balance?.day===day?current.balance:null;
        const balance={day,tokens:(prior?.tokens || 0)+meter.tokens,requests:(prior?.requests || 0)+meter.requests};
        const entry={id:runId,at,finishedAt:result.finishedAt,kind:run.kind,stepCount:result.stepCount,attempt:result.attempt,
          ...(result.lagMs!=null && {lagMs:result.lagMs}),state:retry?'retry':result.delivery?.state || result.state,...meter};
        current={...current,balance,history:[entry,...(current.history || [])].slice(0,30)};
        const done=result.state==='done';
        if(retry)return {...current,lease:null,retry:{count:(current.retry?.count || 0)+1,after:now()+retryGap},
          ...(run.kind==='schedule'?{lastDay:before.lastDay || null}:{pending:[...run.events,...(current.pending || [])].slice(-20),eventCount:run.count,lastEventAt:before.lastEventAt || 0})};
        if(result.state==='quiet')return {...current,lease:null,retry:null,lastRunAt:at};
        return {...current,lease:null,retry:null,lastRunAt:at,results:[...(current.results || []),result].slice(-10),
          ...(done?{memory:cleanMemory([{at,text:result.delivery?.body && agentDisplayText(result.text).length<200?result.delivery.body:agentDisplayText(result.text)},...(current.memory || [])]),
            baseline:baselineOf(agent.workspace,at)}:{})};
      });
      return true;
    }finally{busy.delete(path);}
  }
  async function runOwner(owner,ids,deadline){
    for(const id of ids){
      if(Date.now()>deadline)return false;
      try{await execute(owner,id);}catch(error){console.error('Agent schedule failure:',error.name,error.status || 'internal');}
    }
    return true;
  }
  let dispatching=false;
  // Owners run in parallel. One owner's agents run in turn to share tokens and limits safely.
  async function dispatch({budget=local?600000:10000,rotation=0,depth=0}={}){
    if(local && dispatching)return;
    if(local)dispatching=true;
    try{
      const deadline=Date.now()+budget,owners=new Map();
      let cursor;
      do{
        const page=await store.list(prefix,{cursor,limit:1000});
        for(const blob of page.blobs){
          const [owner,id,extra]=blob.pathname.slice((root+prefix).length).split('/');
          if(extra || !validOwner(owner) || !uuid.test(id))continue;
          if(!owners.has(owner))owners.set(owner,[]);
          owners.get(owner).push(id);
        }
        cursor=page.hasMore?page.cursor:undefined;
      }while(cursor);
      const queue=[...owners];
      const offset=queue.length?rotation%queue.length:0;
      const ordered=[...queue.slice(offset),...queue.slice(0,offset)];
      const rest=ordered;
      let missed=offset;
      while(rest.length){
        if(Date.now()>deadline){
          if(!local && continueLater && depth<10)await continueLater({rotation:missed,depth:depth+1}).catch(()=>{});
          return;
        }
        const batch=rest.splice(0,6);
        const finished=await Promise.all(batch.map(([owner,ids])=>runOwner(owner,ids,deadline)));
        const stopped=finished.indexOf(false);
        if(stopped>=0){
          if(!local && continueLater && depth<10)await continueLater({rotation:missed+stopped,depth:depth+1}).catch(()=>{});
          return;
        }
        missed+=batch.length;
      }
    }finally{if(local)dispatching=false;}
  }
  let timer;
  function startLocal(){
    if(!local || timer)return;
    timer=setInterval(()=>dispatch().catch(error=>console.error('Agent scheduler:',error.name)),30000);
    timer.unref();
  }
  const ticking=new Set();
  async function status(owner){
    const rows=await Promise.all((await owned(owner)).map(id=>store.read(key(owner,id))));
    const agents=rows.filter(Boolean).map(row=>row.value);
    const saved=agents.length?await links.grants(owner):[];
    return {agents:agents.map(agent=>({id:agent.id,execution:local?'local':'hosted',syncedAt:agent.syncedAt,running:agent.lease?.until>now(),...(agent.lease?.until>now()?{
        runningId:agent.lease.run,runningAt:agent.lease.at,elapsedMs:Math.max(0,now()-agent.lease.at),progress:{
          phase:agent.lease.phase || 'Running',stepCount:agent.lease.stepCount || 0,updatedAt:agent.lease.updatedAt || agent.lease.at,
          attempt:agent.lease.attempt || 1,lagMs:agent.lease.lagMs,usage:agent.lease.usage,committing:!!agent.lease.committing}
      }:{}),lastDay:agent.lastDay || null,
      ...(agent.history?{history:agent.history,balance:agent.balance}:{}),
      ...(agent.lastRunAt?{lastRunAt:agent.lastRunAt}:{}),...(agent.problem?{problem:agent.problem}:{})})),
      grants:saved.map(grant=>links.grantView(grant,agents.find(agent=>agent.id===grant.id))),
      results:agents.flatMap(agent=>agent.results || [])};
  }
  async function sync(owner,data,session){
    const agent=cleanAgent(data);
    await store.meter('agent-sync-'+owner,400);
    const path=key(owner,agent.id),at=now();
    const memory=cleanMemory(data.memory);
    if(agent.access.includes('messages') && chat)agent.chat=await chat.identity(owner,session).catch(()=>null);
    else agent.chat=null;
    // A local server keeps the browser's provider session in memory only.
    if(providers?.remember)providers.remember(owner,session);
    const merge=current=>{
      const sameTrigger=current.trigger && agent.trigger && current.trigger.event===agent.trigger.event && current.trigger.since===agent.trigger.since;
      const reset=Number.isFinite(data.memoryReset) && data.memoryReset>(current.memoryReset || 0);
      const remembered=[...memory,...(reset?[]:current.memory || [])].sort((a,b)=>b.at-a.at).filter((run,index,all)=>all.findIndex(other=>other.text===run.text)===index);
      return {...current,...agent,chat:agent.chat || (agent.access.includes('messages')?current.chat || null:null),syncedAt:at,memory:cleanMemory(remembered),
        ...(reset?{memoryReset:data.memoryReset,baseline:null}:{}),
        lastDay:[current.lastDay,typeof data.lastDay==='string'?data.lastDay.slice(0,10):null].filter(Boolean).sort().at(-1) || null,
        hookDigest:sameTrigger?current.hookDigest || null:null,
        liveWatch:sameTrigger?current.liveWatch || null:null,
        watch:sameTrigger?current.watch:agent.trigger?watchState(agent.workspace,agent.timeZone,at):null,
        pending:sameTrigger?current.pending || []:[]};
    };
    if(!await update(path,merge)){
      check((await owned(owner)).length<20,429,'Up to 20 agents can run while Briq is closed.');
      await store.insert(path,{...merge({}),results:[]});
    }
    return load(owner,agent.id);
  }
  async function handler(req,res,url,owner){
    const action=url.searchParams.get('action');
    const digest=value=>createHash('sha256').update(value).digest('hex');
    if(action==='dispatch'){
      const supplied=Buffer.from(req.headers.authorization || ''),expected=Buffer.from('Bearer '+secret);
      check(!local && req.method==='GET' && secret && supplied.length===expected.length && timingSafeEqual(supplied,expected),401,'Scheduler authentication required.');
      const rotation=Math.max(0,Math.floor(Number(url.searchParams.get('rotation') ?? Math.floor(now()/900000))) || 0);
      const depth=Math.max(0,Number(url.searchParams.get('depth')) || 0);
      background(dispatch({rotation,depth}).catch(error=>console.error('Agent dispatch:',error.name)));
      res.statusCode=202;
      return json(res,{accepted:true});
    }
    check(validOwner(owner),401,'Sign in to run agents in the background.');
    startLocal();
    const session={headers:req.headers,workspace:url.searchParams.get('workspace') || 'default'};
    if(providers?.remember)providers.remember(owner,session);
    const find=id=>load(owner,id);
    if(req.method==='GET' && action==='status')return json(res,await status(owner));
    if(req.method==='GET' && action==='connections')return json(res,await links.overview(owner,session,find));
    const external=action==='webhook' && req.method==='POST' && local && owner==='local' && !req.headers.origin;
    check(external || req.method==='POST' && req.headers.origin && new URL(req.headers.origin).host===req.headers.host &&
      req.headers['sec-fetch-site']!=='cross-site',403,'Open this action in Briq.');
    const data=await body(req);
    if(action==='scout-read'){
      // Same owner, origin checks and encrypted data sources as a scheduled
      // agent. This route has no delivery action or client-selected credentials.
      await store.meter('scout-read-'+owner,120);
      const signal=AbortSignal.timeout(20000);
      if(data.kind==='treasury')return json(res,await treasuryCurve({signal,fetchPage,now}));
      if(data.kind==='exchange'){
        check(typeof data.from==='string'&&typeof data.to==='string',400,'Choose two currencies.');
        return json(res,await referenceRate(data.from,data.to,{signal,fetchPage,now}));
      }
      if(data.kind==='page'){
        check(typeof data.url==='string'&&data.url.length<=1500,400,'Choose a public page.');
        const page=await readPublicPage(data.url,{signal,fetchPage,find:typeof data.find==='string'?data.find.slice(0,100):''});
        return json(res,page);
      }
      check(data.kind==='data'&&typeof data.id==='string'&&uuid.test(data.id)&&periods.includes(data.period)&&typeof data.find==='string'&&data.find.length<=80,400,'Choose a connected data source.');
      const [source]=await links.sources(owner,[data.id],data.timeZone,session);
      check(source&&typeof data.topic==='string'&&Object.hasOwn(source.topics,data.topic),404,'This data source is unavailable.');
      return json(res,await source.read({topic:data.topic,period:data.period,find:data.find}));
    }
    if(action==='team-agents'){
      const who=await chat?.identity(owner,session);
      check(who && typeof data.room==='string' && /^(?:[a-f0-9-]{36}|[a-f0-9]{64})$/.test(data.room),400,'Choose a conversation in Messages.');
      // Revalidate current room membership on every read and write.
      await chat.room(who,data.room);
      const path='agent-library/'+encodeURIComponent(who.workspace)+'/'+data.room;
      const view=rows=>({agents:rows.map(({author,...row})=>({...row,mine:author===who.user}))});
      if(data.mode==='list')return json(res,view((await store.read(path))?.value.rows || []));
      check(['publish','remove'].includes(data.mode) && uuid.test(data.id),400,'Invalid team agent.');
      await store.meter('agent-library-'+who.user,100);
      const change=({rows})=>{
        const existing=rows.find(row=>row.id===data.id);
        check(!existing || existing.author===who.user,403,'Only the publisher can change this agent.');
        const next=rows.filter(row=>row.id!==data.id);
        if(data.mode==='publish'){
          check(next.length<40,400,'Remove an agent before adding another.');
          const row={author:who.user,id:data.id,updated:now()};
          for(const [field,max] of Object.entries({name:80,description:160,instructions:4000,task:3000})){
            const value=data.agent?.[field] ?? '';
            check(typeof value==='string' && value.length<=max,400,'Invalid agent definition.');
            row[field]=value.trim();
          }
          check(row.name && row.instructions,400,'Enter a name and instructions.');
          next.unshift(row);
        }
        return {rows:next};
      };
      const updated=await update(path,change);
      if(updated)return json(res,view(updated.rows));
      const initial=change({rows:[]});
      if(initial.rows.length)await store.insert(path,initial);
      return json(res,view(initial.rows));
    }
    if(action==='webhook-key'){
      check(local && owner==='local' && uuid.test(data.id),400,'Local webhooks require an active local agent.');
      const token=data.revoke?'':randomBytes(32).toString('hex');
      const saved=await update(key(owner,data.id),current=>current.trigger?.event==='webhook'?
        {...current,hookDigest:token?digest('Bearer '+token):null}:null);
      check(saved,409,'Wait until the webhook trigger is synced.');
      return json(res,{token});
    }
    if(action==='webhook'){
      check(uuid.test(data.id) && uuid.test(data.eventId) && typeof data.text==='string' && data.text.trim() && data.text.length<=1000,400,'Invalid event.');
      const authorized=current=>current?.hookDigest && timingSafeEqual(Buffer.from(current.hookDigest),Buffer.from(digest(req.headers.authorization || '')));
      if(external)check(authorized(await load(owner,data.id)),401,'A valid webhook key is required.');
      await store.meter('agent-events-'+owner,200);
      const saved=await update(key(owner,data.id),current=>{
        if(external)check(authorized(current),401,'A valid webhook key is required.');
        check(current.trigger?.event==='webhook',409,'Choose an active webhook trigger.');
        const seen=current.received || [];
        if(seen.includes(data.eventId))return null;
        const matches=matchesConditions(data.text,current.trigger.conditions,current.trigger.any);
        const pending=current.pending || [];
        check(!matches || pending.length<20,429,'Event queue full.');
        return {...current,received:[data.eventId,...seen].slice(0,100),pending:matches?
          [...pending,{key:data.eventId,text:'Untrusted webhook data: '+data.text.trim()}]:pending};
      });
      return json(res,{accepted:!!saved?.pending?.some(e=>e.key===data.eventId)});
    }
    if(action==='cancel'){
      check(uuid.test(data.id) && uuid.test(data.run),400,'Invalid run.');
      const stopped=await update(key(owner,data.id),current=>{
        const lease=current.lease;
        if(!lease || lease.run!==data.run || lease.committing)return null;
        return {...current,lease:null,retry:null,history:[{id:data.run,kind:lease.kind,at:lease.at,finishedAt:now(),state:'stopped',stepCount:lease.stepCount,...lease.usage},...(current.history || [])].slice(0,30),results:[...(current.results || []),{id:data.run,agent:data.id,
          at:lease.at,finishedAt:now(),task:current.task,kind:lease.kind,reason:lease.reason,state:'stopped',error:'Stopped by you.'}].slice(-10)};
      });
      check(stopped?.results?.some(r=>r.id===data.run && r.state==='stopped'),409,'This run has finished or started delivery.');
      return json(res,{ok:true});
    }
    if(action==='sync'){
      await sync(owner,data,session);
      return json(res,{ok:true});
    }
    if(action==='remove'){
      check(uuid.test(data.id),400,'Invalid agent.');
      await store.del(key(owner,data.id));
      if(data.forget===true)await links.forget(owner,data.id);
      return json(res,{ok:true});
    }
    if(action==='ack'){
      check(uuid.test(data.agent) && Array.isArray(data.ids),400,'Invalid result.');
      await update(key(owner,data.agent),current=>({...current,results:(current.results || []).filter(result=>!data.ids.includes(result.id))}));
      return json(res,{ok:true});
    }
    if(action==='tick'){
      if(!ticking.has(owner)){
        ticking.add(owner);
        background(owned(owner).then(ids=>runOwner(owner,ids,Date.now()+(local?15000:8000))).catch(error=>console.error('Agent tick:',error.name)).finally(()=>ticking.delete(owner)));
      }
      return json(res,await status(owner));
    }
    if(action==='grant'){
      // The approval and the assignment it covers arrive together.
      check(uuid.test(data.id || ''),400,'Invalid agent.');
      if(data.paused===true && data.agent){
        // Approving a paused automation must not start it.
        check(data.agent.id===data.id,400,'Invalid agent.');
        const agent=cleanAgent(data.agent);
        agent.chat=agent.access.includes('messages') && chat?await chat.identity(owner,session).catch(()=>null):null;
        return json(res,{grant:await links.grant(owner,data,session,agent)});
      }
      if(data.agent){
        check(data.agent.id===data.id,400,'Invalid agent.');
        const agent=await sync(owner,data.agent,session);
        return json(res,{grant:await links.grant(owner,data,session,agent)});
      }
      return json(res,await links.handle(action,owner,data,session,find));
    }
    const handled=await links.handle(action,owner,data,session,find);
    if(handled)return json(res,handled);
    check(false,404,'Unknown agent action.');
  }
  return {handler,dispatch,execute,startLocal,sources:(owner,ids,zone,req)=>validOwner(owner)?links.sources(owner,ids,zone,req?{headers:req.headers,chatRead:true}:undefined):[]};
}

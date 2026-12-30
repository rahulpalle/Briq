import {randomUUID,createHash} from 'node:crypto';
import {BlobPreconditionFailedError} from '@vercel/blob';
import {encryptGrant,decryptGrant} from '../beta/provider-grants.mjs';
import {appCatalog,formatFor,appKind,appLimit,appName,appTopics,clip,prepareApp,readApp,sendToApp,verifyApp} from '../server/agents/agent-apps.mjs';
import {localClock} from '../server/agents/agent-runtime.mjs';

const root='collab-v1/';
export const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
export const check=(ok,status,message)=>{if(!ok)throw Object.assign(Error(message),{status});};
const perAgentDaily=8,perOwnerDaily=40;
const emailPattern=/^[^\s,;<>@"()\\:]{1,64}@[^\s,;<>@"()\\:]+\.[^\s,;<>@"()\\:]+$/;
const reasonOf=(error,fallback)=>String(error?.status && error.message || fallback).slice(0,300);
const line=value=>String(value || '').replace(/[\r\n\t\x00-\x1f]+/g,' ').trim().slice(0,200);

export function casUpdate(store){
  return async function update(path,change,options={}){
    for(let attempt=0;attempt<6;attempt++){
      try{
        const current=await (store.readForUpdate || store.read).call(store,path);
        if(!current)return null;
        const next=change(current.value);
        if(!next)return null;
        await store.write(path,next,{...options,ifMatch:current.etag});
        return next;
      }catch(error){if(error.status!==412 && !(error instanceof BlobPreconditionFailedError))throw error;}
    }
    throw Object.assign(Error('This changed while saving. Try again.'),{status:409});
  };
}
export const cleanAppIds=value=>Array.isArray(value)?[...new Set(value.filter(id=>id==='notion' || typeof id==='string' && uuid.test(id)))].slice(0,8):[];

// Approval covers this exact assignment and these sources. Changing either asks again.
export function approvalBinding(agent){
  return createHash('sha256').update(JSON.stringify([agent.prompt,agent.scope ?? (agent.project || agent.workspace?.label || ''),
    [...(agent.access || [])].sort(),[...(agent.apps || [])].sort(),agent.trigger?.event || 'schedule',agent.trigger?.match || '',...(agent.trigger?.conditions?[agent.trigger.conditions,!!agent.trigger.any]:[]),
    agent.access?.includes('messages')?[agent.chat?.user || '',agent.chat?.workspace || '']:null])).digest('hex');
}

export function createAgentConnections({store,providers,chat,key,fetchPage,now=Date.now}){
  const update=casUpdate(store);
  const appsPath=owner=>'agent-apps/'+owner,grantPath=(owner,id)=>'agent-grants/'+owner+'/'+id,outboxPath=(owner,id)=>'agent-outbox/'+owner+'/'+id;
  const env=extra=>({fetchPage,now,...extra});
  const secretKey=async()=>{try{return await (typeof key==='function'?key():key) || null;}catch{return null;}};
  async function listApps(owner){return (await store.read(appsPath(owner)))?.value?.apps || [];}
  async function mutateApps(owner,change){
    await store.insert(appsPath(owner),{apps:[]});
    return update(appsPath(owner),current=>({apps:change(current.apps || [])}));
  }
  async function openApp(owner,app){
    const secret=await secretKey();
    check(secret,503,'Connected apps are unavailable on this server.');
    try{return decryptGrant(secret,owner+'/'+app.id+'/'+app.type,Buffer.from(app.sealed,'base64'));}
    catch{check(false,409,'Reconnect '+app.name+' from Automations → Apps.');}
  }
  const summary=({id,type,name,detail,at})=>({id,type,kind:appKind(type),service:appName(type),name,detail:detail || '',at});
  const providerFor=(owner,session)=>providers?.(owner,session) || null;

  async function sources(owner,ids,timeZone,session){
    // A chat can reference all 20 of the owner's data connections. Stored
    // automations still have their explicitly selected, bounded list.
    const wanted=session?.chatRead&&Array.isArray(ids)
      ?[...new Set(ids.filter(id=>id==='notion'||typeof id==='string'&&uuid.test(id)))].slice(0,21)
      :cleanAppIds(ids);
    if(!wanted.length)return [];
    const apps=wanted.some(id=>id!=='notion')?await listApps(owner):[];
    const out=[];
    for(const id of wanted){
      const handle='app'+(out.length+1);
      if(id==='notion'){
        const live=providerFor(owner,session);
        if(!live || !(await live.connected().catch(()=>({}))).notion)continue;
        out.push({key:handle,name:'Notion',topics:{pages:'a list of pages; pass a page id as topic to read it'},
          read:({topic,find})=>live.notion({id:/^[0-9a-f-]{32,36}$/i.test(topic || '')?topic:'',find})});
        continue;
      }
      const app=apps.find(item=>item.id===id && appKind(item.type)==='data');
      if(!app)continue;
      const name=app.name===appName(app.type)?app.name:app.name+' ('+appName(app.type)+')';
      out.push({key:handle,name,topics:appTopics(app.type),
        read:async args=>readApp(app.type,await openApp(owner,app),env({timeZone:localClock(typeof timeZone==='string'?timeZone.slice(0,80):'UTC').zone,signal:AbortSignal.timeout(25000)}),args)});
    }
    return out;
  }

  async function cleanTarget(owner,input,session){
    check(input && typeof input==='object',400,'Choose where to send the result.');
    if(input.kind==='email'){
      const to=[...new Set(String(input.to || '').split(/[,;\s]+/).map(value=>value.trim()).filter(Boolean))];
      check(to.length && to.length<=10 && to.every(value=>value.length<=254 && emailPattern.test(value)),400,'Enter up to 10 email addresses, separated by commas.');
      const box=(await providerFor(owner,session)?.mailboxes() || []).find(item=>item.provider===input.provider && item.box===input.box);
      check(box,400,'Choose a connected mailbox to send from.');
      return {kind:'email',provider:box.provider,box:box.box,from:box.email,to,label:to.join(', '),limit:12000};
    }
    if(input.kind==='room'){
      const who=await chat?.identity(owner,session);
      check(who,400,'Sign in to Messages to post to a conversation.');
      const room=await chat.room(who,String(input.room || ''));
      return {kind:'room',room:room.id,chat:who,label:String(room.name || 'Conversation').slice(0,120),limit:4000};
    }
    check(input.kind==='app' && uuid.test(input.app || ''),400,'Choose where to send the result.');
    const app=(await listApps(owner)).find(item=>item.id===input.app && appKind(item.type)==='destination');
    check(app,400,'That app is no longer connected.');
    const service=appName(app.type);
    return {kind:'app',app:app.id,type:app.type,label:app.name===service?service:app.name+' ('+service+')',limit:appLimit(app.type)};
  }
  async function transmit(owner,target,message,session){
    const body=clip(message.body.trim(),target.limit);
    if(target.kind==='email'){
      const live=providerFor(owner,session);
      check(live,503,'Email is unavailable on this server.');
      const result=await live.sendMail(target,{subject:message.subject,body});
      return {type:'Email',provider:target.provider,connectionId:target.box,folder:'sent',messageId:result?.messageId};
    }
    if(target.kind==='room'){
      check(chat,503,'Messages is unavailable on this server.');
      // Automated posts never notify a whole channel.
      const result=await chat.send(target.chat,target.room,message.id,body.replace(/@(channel|here)\b/gi,'$1'));
      return {type:'Messages',roomId:target.room,messageId:result?.id || message.id};
    }
    const app=(await listApps(owner)).find(item=>item.id===target.app);
    check(app,409,target.label+' is no longer connected.');
    try{await sendToApp(app.type,await openApp(owner,app),env({signal:AbortSignal.timeout(25000)}),{...message,body});}
    catch(error){check(false,error.status || 502,reasonOf(error,'The message could not be sent.'));}
  }
  // Claims one automatic send for this run before anything leaves, so it happens at most once.
  async function claim(owner,agent,run,zone){
    const path='agent-sends/'+owner,day=localClock(zone,now()).day,utcDay=new Date(now()).toISOString().slice(0,10);
    await store.insert(path,{runs:[]});
    let refusal='';
    const done=await update(path,current=>{
      refusal='';
      const runs=(current.runs || []).filter(item=>now()-item.at<3*86400000);
      if(runs.some(item=>item.id===run)){refusal='duplicate';return null;}
      if(runs.filter(item=>item.agent===agent && item.day===day).length>=perAgentDaily){refusal='This automation already sent '+perAgentDaily+' messages today.';return null;}
      if(runs.filter(item=>item.utc===utcDay).length>=perOwnerDaily){refusal='Your automations already sent '+perOwnerDaily+' messages today.';return null;}
      return {runs:[...runs,{id:run,agent,day,utc:utcDay,at:now()}]};
    });
    return done?'':refusal || 'Sending is unavailable right now.';
  }

  const readGrant=async(owner,id)=>(await store.read(grantPath(owner,id)))?.value || null;
  async function grants(owner){
    const page=await store.list('agent-grants/'+owner+'/',{limit:100});
    const rows=await Promise.all(page.blobs.map(blob=>blob.pathname.slice(root.length)).filter(path=>uuid.test(path.split('/').at(-1))).map(path=>store.read(path)));
    return rows.filter(Boolean).map(row=>row.value);
  }
  const grantView=(grant,agent)=>({id:grant.id,approvedAt:grant.approvedAt,archive:grant.archive===true,
    stale:Boolean(agent && grant.binding!==approvalBinding(agent)),
    delivery:grant.delivery?{mode:grant.delivery.mode,...publicTarget(grant.delivery.target)}:null});
  function publicTarget(target){
    const {kind,label,limit}=target;
    return {kind,label,limit,...(kind==='email'?{to:target.to.join(', '),provider:target.provider,box:target.box,from:target.from}:
      kind==='room'?{room:target.room,workspace:target.chat.workspace}:{app:target.app,type:target.type})};
  }
  async function grant(owner,data,session,agent){
    check(uuid.test(data.id || ''),400,'Invalid agent.');
    const path=grantPath(owner,data.id),input=data.delivery;
    check(!input || ['auto','review'].includes(input.mode),400,'Choose how to send the result.');
    const archive=data.archive===true;
    if(!input && !archive){await store.del(path);return null;}
    check(agent,400,'Turn on “Run when Briq is closed” to use this option.');
    check(!archive || agent.access?.includes('mail'),400,'Allow this automation to read email first.');
    const target=input?await cleanTarget(owner,input,session):null;
    const value={id:data.id,version:randomUUID(),approvedAt:now(),binding:approvalBinding(agent),archive,
      delivery:target?{mode:input.mode,target}:null};
    check(await store.read(path) || (await store.list('agent-grants/'+owner+'/',{limit:60})).blobs.length<50,429,'Too many automations have delivery settings.');
    await store.write(path,value);
    return grantView(value,agent);
  }

  // Runs after a finished result. `active` confirms the run still owns this agent.
  async function act(owner,agent,grant,run,{output,live,active,late}){
    const result={};
    if(output.archive?.length)result.archive=output.archive;
    if(!grant)return result;
    const current=await readGrant(owner,agent.id);
    if(!current || current.version!==grant.version)return result;
    const hold=agent.actions===false?'Workspace actions were turned off in Settings.':
      current.binding!==approvalBinding(agent)?'This automation changed after you approved it.':
      !await active()?'This automation was paused or changed during the run.':
      output.incomplete?'Some information was unavailable during this run.':
      late?'This run started more than 6 hours late.':'';
    if(result.archive && current.archive){
      if(hold || !live)result.held=hold || 'Email was unavailable.';
      else{
        const done=[],left=[];
        const deadline=Date.now()+20000;
        for(const item of result.archive){
          if(Date.now()>deadline){left.push(item);continue;}
          try{await live.archive(item);done.push(item);}catch{left.push(item);}
        }
        result.archived=done.map(({from,subject})=>({from,subject}));
        if(left.length)result.archive=left;else delete result.archive;
      }
    }
    if(current.delivery && output.message){
      const {target,mode}=current.delivery;
      const subject=line(output.message.subject) || line(agent.name);
      const body=clip(formatFor(target,output.message.body),target.limit);
      const delivery={id:run.id,kind:target.kind,label:target.label,limit:target.limit,subject,body,state:'review',
        ...(target.from?{from:target.from}:{})};
      await store.insert(outboxPath(owner,run.id),{id:run.id,agent:agent.id,automation:agent.name,target,subject,body,state:mode==='auto' && !hold?'sending':'review',at:now()},{ttlDays:30});
      if(mode==='auto'){
        const refused=hold || await claim(owner,agent.id,run.id,agent.timeZone).catch(()=>'Sending was unavailable.');
        if(refused==='duplicate'){Object.assign(delivery,{state:'unknown',note:'This message may already have been sent.'});}
        else if(refused){
          delivery.note=refused;
          await update(outboxPath(owner,run.id),item=>({...item,state:'review'}),{ttlDays:30});
        }else{
          try{
            delivery.destination=await transmit(owner,target,{id:run.id,subject,body,automation:agent.name});
            delivery.sentAt=now();
            delivery.state='sent';
          }catch(error){
            delivery.state='failed';delivery.note=reasonOf(error,'The message could not be sent.');
          }
          await update(outboxPath(owner,run.id),item=>({...item,state:delivery.state}),{ttlDays:30}).catch(()=>{});
        }
      }
      result.delivery=delivery;
    }
    return result;
  }
  async function approve(owner,data,session){
    check(uuid.test(data.id || ''),400,'Invalid message.');
    const stored=(await store.read(outboxPath(owner,data.id)))?.value;
    check(stored,404,'This message expired. Messages wait up to 30 days.');
    check(stored.state!=='sent',409,'This message was already sent.');
    check(['review','failed'].includes(stored.state),409,'This message may already have been sent. Check before trying again.');
    const body=typeof data.body==='string'?data.body.trim():stored.body;
    check(body && body.length<=stored.target.limit,400,'Enter a message of up to '+stored.target.limit.toLocaleString('en-US')+' characters.');
    const subject=line(data.subject) || stored.subject;
    await store.meter('agent-send-'+owner,60);
    const taken=await update(outboxPath(owner,data.id),item=>['review','failed'].includes(item.state)?{...item,state:'sending'}:null,{ttlDays:30});
    check(taken,409,'This message is already being sent.');
    let destination;
    try{destination=await transmit(owner,taken.target,{id:taken.id,subject,body,automation:taken.automation},session);}
    catch(error){
      await update(outboxPath(owner,data.id),item=>({...item,state:'failed'}),{ttlDays:30}).catch(()=>{});
      check(false,error.status>=400 && error.status<500?422:502,reasonOf(error,'The message could not be sent.'));
    }
    await update(outboxPath(owner,data.id),item=>({...item,state:'sent',body:''}),{ttlDays:30}).catch(()=>{});
    return {ok:true,label:taken.target.label,...(destination?{destination,subject,body}: {})};
  }

  async function overview(owner,session,findAgent){
    const [apps,secret,saved,connected]=await Promise.all([listApps(owner),secretKey(),grants(owner),
      providerFor(owner,session)?.connected().catch(()=>null) ?? null]);
    const list=apps.map(summary);
    if(connected?.notion)list.push({id:'notion',type:'notion',kind:'data',service:'Notion',name:'Notion',detail:'Connected in Briq',builtin:true});
    return {available:Boolean(secret),catalog:appCatalog(),apps:list,mailboxes:connected?.mail || [],calendars:connected?.calendar || [],
      grants:await Promise.all(saved.map(async item=>grantView(item,await findAgent(item.id))))};
  }
  async function handle(action,owner,data,session,findAgent){
    if(action==='connect'){
      const secret=await secretKey();
      check(secret,503,'Connected apps are not set up on this server.');
      check((await listApps(owner)).length<20,429,'You can connect up to 20 apps.');
      await store.meter('agent-connect-'+owner,30);
      const {config,detail}=await prepareApp(data.type,data.values,env({signal:AbortSignal.timeout(20000)}));
      const id=randomUUID();
      const app={id,type:data.type,name:line(data.name).slice(0,60) || appName(data.type),detail:String(detail).slice(0,200),at:now(),
        sealed:encryptGrant(secret,owner+'/'+id+'/'+data.type,config).toString('base64')};
      await mutateApps(owner,apps=>{check(apps.length<20,429,'You can connect up to 20 apps.');return [...apps,app];});
      return {app:summary(app)};
    }
    if(action==='disconnect'){
      check(uuid.test(data.id || ''),400,'Invalid app.');
      await update(appsPath(owner),current=>({apps:(current.apps || []).filter(app=>app.id!==data.id)}));
      for(const saved of await grants(owner))if(saved.delivery?.target.app===data.id){
        if(saved.archive)await update(grantPath(owner,saved.id),item=>({...item,delivery:null,version:randomUUID()}));
        else await store.del(grantPath(owner,saved.id));
      }
      return {ok:true};
    }
    if(action==='test'){
      const app=(await listApps(owner)).find(item=>item.id===data.id);
      check(app,404,'That app is no longer connected.');
      await store.meter('agent-test-'+owner,20);
      if(appKind(app.type)==='data'){await verifyApp(app.type,await openApp(owner,app),env({signal:AbortSignal.timeout(20000)}));return {ok:true};}
      await transmit(owner,{kind:'app',app:app.id,label:app.name,limit:appLimit(app.type)},{subject:'Test from Briq',body:'This is a test message from Briq.',automation:''},session);
      return {ok:true};
    }
    if(action==='grant')return {grant:await grant(owner,data,session,uuid.test(data.id || '')?await findAgent(data.id):null)};
    if(action==='send')return approve(owner,data,session);
    return undefined;
  }
  return {providerFor,sources,readGrant,grants,grantView,grant,act,overview,handle,forget:(owner,id)=>store.del(grantPath(owner,id))};
}

import {mailIcon} from '../server/integrations/mail-icons.mjs';
import {messageLinkPreview} from '../server/integrations/message-links.mjs';
import {mediaService} from '../server/scout/scout-media.mjs';
import {scoutVoice} from '../server/scout/scout-voice.mjs';
import {waitUntil} from '@vercel/functions';
import {createSimulationJobs} from './simulation-jobs.mjs';
import {createAgentSchedules} from './agent-schedules.mjs';
import {providerBridge} from '../server/agents/agent-providers.mjs';
import {simulationBlobCas} from './simulation-blob-cas.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
import {randomBytes, createHash, scrypt, timingSafeEqual} from 'node:crypto';
import {upgradeFileIdentity} from './file-identity-upgrade.mjs';
import {sharedFileAction} from './shared-files.mjs';
import {readSharedFileLive,readSharedFilePeople,sharedFileLive} from './file-live.mjs';
import {workspaceFileStore} from './workspace-storage.mjs';
import {attachAgentSources,createScoutHandler,hostedScoutModels} from '../server/scout/scout-server.mjs';
import {scoutAccountUsage} from '../server/scout/scout-account-usage.mjs';
import {createCalendarProviders} from '../server/integrations/calendar-providers.mjs';
import {providerBrowserSession} from './provider-session.mjs';
import {promisify} from 'node:util';
import {Readable} from 'node:stream';
import {pipeline} from 'node:stream/promises';
import {generateClientTokenFromReadWriteToken} from '@vercel/blob/client';
import {get, put, list, del, head, setTtl, BlobNotFoundError, BlobStoreSuspendedError} from '@vercel/blob';

const derive=promisify(scrypt);
const sha=value=>createHash('sha256').update(value).digest('hex');
const root='collab-v1/';
const privateBlob={access:'private',addRandomSuffix:false};
function messagesBlobToken(){
  return process.env.SYNCHRONOUS_MESSAGES_BLOB_TOKEN || process.env.BLOB_READ_WRITE_TOKEN || '';
}
let preferredMessagesBlobAuth=null;
function blobAuthKey(auth){return auth?.token || '';}
function blobAuthAttempts(){
  const token=messagesBlobToken();
  const defaults=token?[{token},{}]:[{}];
  if(!preferredMessagesBlobAuth)return defaults;
  return [preferredMessagesBlobAuth,...defaults.filter(item=>blobAuthKey(item)!==blobAuthKey(preferredMessagesBlobAuth))];
}
function blobDenied(error){
  return /Failed to fetch blob: 403\b/.test(String(error?.message)) || error?.status===403 || /forbidden|access denied/i.test(String(error?.message || ''));
}
async function withMessagesBlob(run){
  let last;
  const attempts=blobAuthAttempts();
  for(let i=0;i<attempts.length;i++){
    try{
      const result=await run(attempts[i]);
      preferredMessagesBlobAuth=attempts[i];
      return result;
    }
    catch(error){
      last=error;
      if(error instanceof BlobNotFoundError || !blobDenied(error) || i===attempts.length-1)throw error;
    }
  }
  throw last;
}
const handlePattern=/^[a-z][a-z0-9_-]{2,31}$/;
const uuidPattern=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const idPattern=/^[a-f0-9-]{36}$/;
const roomPattern=/^[a-f0-9-]{36}$|^[a-f0-9]{64}$/;
const hex=/^[a-f0-9]{64}$/;
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const maxFile=2*1024*1024, maxBundle=64*1024*1024;
const defaultWorkspaceId='default';
const workspaceAls=new AsyncLocalStorage();
const workspacePattern=/^[a-z][a-z0-9._-]{1,80}$/;
function workspaceId(){return workspaceAls.getStore()?.id || defaultWorkspaceId;}
function personalWorkspaceId(user){return 'personal-'+String(user).toLowerCase();}
function roomWorkspace(room){return room?.workspace || defaultWorkspaceId;}
function check(ok,status,message){if(!ok)throw Object.assign(Error(message),{status});}
function validUser(value){return handlePattern.test(value) || uuidPattern.test(value);}
function eventIdPattern(id){return typeof id==='string' && /^(?:[a-z][a-z0-9_-]{2,31}|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-[a-f0-9-]{36}$/.test(id);}

async function blobRead(path){
  let result;
  try{result=await withMessagesBlob(auth=>get(root+path,{access:'private',useCache:false,...auth}));}
  catch(error){
    if(error instanceof BlobNotFoundError)return null;
    if(blobDenied(error) || /Failed to fetch blob: 403\b/.test(String(error.message)))throw Object.assign(Error('Workspace storage is unavailable. The workspace owner can check the private store in Vercel.'),{status:503,storageDenied:true});
    throw error;
  }
  if(!result?.stream)return null;
  return {value:await new Response(result.stream).json(),etag:result.blob.etag};
}
async function blobPut(path,value,options={}){
  return withMessagesBlob(auth=>put(root+path,JSON.stringify(value),{...privateBlob,contentType:'application/json',...options,...auth}));
}
async function blobWrite(path,value,options={}){
  // Hosted blob storage rejects a second put to the same path unless overwrite is explicit.
  return blobPut(path,value,{allowOverwrite:true,...options});
}
async function blobInsert(path,value,options){
  const existing=await blobRead(path);
  if(existing)return existing.value;
  try{await blobPut(path,value,{allowOverwrite:false,...options});return value;}
  catch(error){const raced=await blobRead(path);if(raced)return raced.value;throw error;}
}
async function blobMeter(key,limit,amount=1){
  const bucket='meter/'+key+'/'+Math.floor(Date.now()/3600000)+'/';
  let cursor,total=0;
  do{
    const page=await withMessagesBlob(auth=>list({prefix:root+bucket,limit:1000,cursor,...auth}));
    for(const entry of page.blobs)total+=Number(entry.pathname.split('-').at(-1));
    check(total+amount<=limit,429,'Hourly limit reached. Try again later.');
    cursor=page.hasMore?page.cursor:undefined;
  }while(cursor);
  await blobWrite(bucket+randomBytes(16).toString('hex')+'-'+amount,true,{ttlDays:1});
}
const blobStore={
  clientUpload:true,
  read:blobRead,write:blobWrite,insert:blobInsert,meter:blobMeter,
  list:(prefix,options={})=>withMessagesBlob(auth=>list({prefix:root+prefix,...options,...auth})),
  del:path=>withMessagesBlob(auth=>del(root+path,auth)),
  head:async path=>{try{return await withMessagesBlob(auth=>head(root+path,auth));}catch(error){if(error instanceof BlobNotFoundError)return null;throw error;}},
  putBytes:(path,bytes,options={})=>withMessagesBlob(auth=>put(root+path,bytes,{...privateBlob,...options,...auth})),
  getBytes:path=>withMessagesBlob(auth=>get(root+path,{access:'private',useCache:false,...auth})),
  setTtl:(path,options)=>withMessagesBlob(auth=>setTtl(root+path,{...options,...auth}))
};

async function body(req){
  check((req.headers['content-type'] || '').startsWith('application/json'),415,'Send JSON.');
  check(Number(req.headers['content-length'] || 0)<=3*1024*1024,413,'Attachment too large.');
  let value=req.body;
  if(value===undefined){const chunks=[];let size=0;for await(const chunk of req){size+=chunk.length;check(size<=3*1024*1024,413,'Attachment too large.');chunks.push(chunk);}value=Buffer.concat(chunks);}
  try{if(typeof value==='string'||Buffer.isBuffer(value))value=JSON.parse(value.toString());}catch{check(false,400,'Invalid request.');}
  check(value && typeof value==='object'&&!Array.isArray(value),400,'Invalid request.');return value;
}
function json(res,value){res.setHeader('Content-Type','application/json');res.end(JSON.stringify(value));}
const legacyAuth={read:blobRead,write:blobWrite,insert:blobInsert,meter:blobMeter,cookie:'__Host-synchronous-chat'};
function cookie(res,value,age,auth=legacyAuth){
  const secure=auth.secure===false?'':' Secure;';
  res.setHeader('Set-Cookie',auth.cookie+'='+value+'; Path=/; HttpOnly;'+secure+' SameSite=Lax; Max-Age='+age);
}
function cookieToken(req,auth){
  const prefix=auth.cookie+'=';
  const secret=(req.headers.cookie || '').split(';').map(s=>s.trim()).find(s=>s.startsWith(prefix))?.slice(prefix.length);
  if(!secret || !hex.test(secret))return null;
  return secret;
}
function sessionKey(req,auth=legacyAuth){
  const token=cookieToken(req,auth);
  return token?'sessions/'+sha(token):null;
}
async function session(req,auth=legacyAuth){const key=sessionKey(req,auth);const data=key && (await auth.read(key))?.value;return data?.expires>Date.now()?data.user:null;}
async function login(req,res,data,action,auth=legacyAuth){
  const user=String(data.user || '').trim().toLowerCase(),password=data.password;
  check(handlePattern.test(user),400,'Use 3–32 letters, numbers, underscores or hyphens, starting with a letter.');
  check(typeof password==='string' && password.length>=12 && password.length<=128,400,'Use a password of 12–128 characters.');
  const ip=req.headers['x-vercel-forwarded-for'] || req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '';
  await auth.meter('auth-'+sha(String(ip)),60);
  const path='users/'+user;
  const account=(await auth.read(path))?.value;
  const salt=account?.salt ?? randomBytes(16).toString('hex');
  const hash=(await derive(password,salt,32)).toString('hex');
  if(action==='signup'){
    check(auth===legacyAuth || auth.local || !/^guest-[a-f0-9]{24}$/.test(user),400,'Choose a different username.');
    check(!account,409,'That username is already in use.');
    const saved=await auth.insert(path,{salt,hash});
    check(saved.salt===salt && saved.hash===hash,409,'That username is already in use.');
  }else check(typeof account?.hash==='string' && timingSafeEqual(Buffer.from(hash,'hex'),Buffer.from(account.hash,'hex')),401,'The username or password is incorrect.');
  const token=randomBytes(32).toString('hex'),age=30*86400;
  await auth.write('sessions/'+sha(token),{user,expires:Date.now()+age*1000},{ttlDays:30});
  cookie(res,token,age,auth);json(res,{user});
}

export function createCollabApi(store=blobStore, options={}){
  const simulationJobs=createSimulationJobs({store:store===blobStore?simulationBlobCas(store):store,body,json,local:Boolean(options.local),
    background:options.local?()=>{}:waitUntil,
    afterSlice:options.local?null:async(owner,id)=>{
      const secret=process.env.CRON_SECRET;
      if(!secret||process.env.VERCEL_ENV&&process.env.VERCEL_ENV!=='production')return;
      const configured=process.env.VERCEL_PROJECT_PRODUCTION_URL;
      const host=['briq.sh','www.briq.sh'].includes(configured)?'www.briq.sh':
        configured==='synchronousoffice.vercel.app'?configured:'www.briq.sh';
      const query=new URLSearchParams({space:'simulations',action:'continue',owner,id});
      const response=await fetch('https://'+host+'/api/collab?'+query,{
        redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+secret}
      });
      if(response.status!==202)throw Error('Could not continue the simulation slice.');
    }});
  const providerKey=/^[0-9a-f]{64}$/i.test(process.env.SYNCHRONOUS_PROVIDER_KEY || '')?Buffer.from(process.env.SYNCHRONOUS_PROVIDER_KEY,'hex'):null;
  let hostedProviders;
  const agentProviders=options.local?options.agentProviders:owner=>{
    if(!providerKey || !uuidPattern.test(owner || ''))return null;
    try{hostedProviders ||= providerBridge({origin:'https://briq.internal',handle:createCalendarProviders({workspaceOrigin:'https://briq.internal',
      browserSession:providerBrowserSession(workspaceFileStore(),providerKey)})});}catch{return null;}
    return hostedProviders(owner);
  };
  const inChat=(who,run)=>workspaceAls.run({id:who.workspace},run);
  const agentChat={
    async identity(owner,from){
      if(!from?.headers)return null;
      const workspace=from.workspace || defaultWorkspaceId;
      check(workspacePattern.test(workspace),400,'Choose a valid workspace.');
      const user=options.local?await session({headers:from.headers},localAuth):owner;
      return user?{user,workspace}:null;
    },
    room:(who,id)=>inChat(who,async()=>{
      const room=await openRoom(who.user,id);
      check(room.kind!=='board',400,'Choose a conversation.');
      await checkDirectMessaging(who.user,room);
      return summary(room,who.user,undefined,{people:await peopleMap(roomMembers(room))});
    }),
    send:(who,id,request,message)=>inChat(who,()=>append(who.user,id,{id:request,message})),
    recent:(who,{items})=>inChat(who,async()=>{
      const rooms=(await inbox(who.user)).filter(room=>room.kind!=='board').slice(0,items?8:20);
      return Promise.all(rooms.map(async room=>{
        let list=[];
        if(items){
          const page=foldEvents((await loadEvents(await openRoom(who.user,room.id))).items).filter(item=>item.message && !item.deleted).slice(-12);
          const people=await peopleMap(page.map(item=>item.author));
          list=page.map(item=>({author:String(people[item.author]?.name || item.author || '').slice(0,120),message:String(item.message).slice(0,600)}));
        }else if(room.last)list=[{author:'',message:String(room.last).slice(0,600)}];
        return {id:room.id,name:String(room.name || 'Conversation').slice(0,200),updated:room.updated || 0,unread:room.unread || 0,items:list};
      }));
    })
  };
  const agentSchedules=createAgentSchedules({providers:agentProviders,chat:agentChat,secretKey:options.local?options.agentKey:providerKey,fetchPage:options.agentFetch,
    continueLater:options.local?null:async({rotation,depth})=>{
      const secret=process.env.CRON_SECRET;
      if(!secret || process.env.VERCEL_ENV && process.env.VERCEL_ENV!=='production')return;
      const configured=process.env.VERCEL_PROJECT_PRODUCTION_URL;
      const host=configured==='synchronousoffice.vercel.app'?configured:'www.briq.sh';
      await fetch('https://'+host+'/api/collab?'+new URLSearchParams({space:'agents',action:'dispatch',rotation,depth}),
        {redirect:'error',signal:AbortSignal.timeout(8000),headers:{Authorization:'Bearer '+secret}});
    },store:store===blobStore?simulationBlobCas(store):store,body,json,local:Boolean(options.local),
    background:options.local?task=>{task.catch(()=>{});}:waitUntil,
    scout:()=>options.scout || scout,
    usage:owner=>{
      if(options.local)return undefined;
      try{return scoutAccountUsage(workspaceFileStore(),owner);}catch{return undefined;}
    }});
  if(options.agentScheduler)agentSchedules.startLocal();
  const authCookie=options.cookie || '__Host-synchronous-chat';
  const localAuth={read:store.read.bind(store),write:store.write.bind(store),insert:store.insert.bind(store),meter:store.meter.bind(store),cookie:authCookie,secure:options.secure,local:Boolean(options.local)};
  const read=path=>store.read(path);
  const write=(path,value,opts)=>store.write(path,value,opts);
  const insert=(path,value,opts)=>store.insert(path,value,opts);
  const meter=(key,limit,amount)=>store.meter(key,limit,amount);
  const eventCache=new Map();

  async function listAll(prefix){
    let cursor;const blobs=[];
    do{const page=await store.list(prefix,{cursor,limit:1000});blobs.push(...page.blobs);cursor=page.hasMore?page.cursor:undefined;}while(cursor);
    return blobs;
  }
  async function localFileLibrary(user,after=''){
    const items=[];
    for(const blob of await listAll('shared-files/')){
      const id=blob.pathname.split('/').pop();
      if(after && id<=after)continue;
      const record=(await read('shared-files/'+id))?.value;
      if(!record?.file)continue;
      const role=record.owner===user?'owner':record.members?.[user];
      if(!role)continue;
      items.push({id:record.id,name:record.file.name,type:record.file.type,role,owner:record.owner});
    }
    return items.sort((a,b)=>a.id.localeCompare(b.id));
  }
  async function profile(user){
    return (await read('profiles/'+user))?.value || {id:user,name:user,email:''};
  }
  async function saveProfile(user,info={}){
    const stored=(await read('profiles/'+user))?.value;
    const current=stored || {id:user,name:user,email:''};
    const next={id:user,name:String(info.name || current.name || user).slice(0,80),email:String(info.email || current.email || '').toLowerCase(),handle:info.handle || current.handle || (handlePattern.test(user)?user:current.handle)};
    if(!stored || stored.name!==next.name || stored.email!==next.email || stored.handle!==next.handle)await write('profiles/'+user,next);
    if(next.email)await insert('emails/'+sha(next.email),{id:user});
    return next;
  }
  async function aliasesFor(user){
    const ids=new Set([user]);
    const mapped=(await read('aliases/'+user))?.value;
    if(mapped?.id)ids.add(mapped.id);
    if(mapped?.handle)ids.add(mapped.handle);
    return ids;
  }
  function roomMembers(room){return Array.isArray(room?.members)?room.members:[];}
  function isMember(room,ids){return roomMembers(room).some(member=>ids.has(member));}
  async function openRoom(user,id,{joinPublic=false}={}){
    check(roomPattern.test(id),400,'Invalid conversation.');
    const room=(await read('rooms/'+id+'/head'))?.value;
    if(room && !Array.isArray(room.members))room.members=[];
    if(room && !Array.isArray(room.items))room.items=[];
    if(room?.kind==='group' && !room.owner)room.owner=(await read('rooms/'+id+'/manager'))?.value.user;
    if(room && ['group','channel'].includes(room.kind) && (room.owner || room.kind==='channel')){
      const members=new Set(roomMembers(room)),changes=[];
      for(const blob of await listAll('rooms/'+id+'/members/'))changes.push(blob.pathname.split('/').pop());
      for(const entry of changes.sort()){const parts=entry.split('~');const grant=parts[2],member=parts[3];if(grant==='add')members.add(member);else members.delete(member);}
      room.members=[...members].sort();
    }
    const ids=await aliasesFor(user);
    if(room && roomWorkspace(room)!==workspaceId())check(false,404,'Conversation unavailable.');
    if(room && isMember(room,ids))return room;
    if(joinPublic && room?.kind==='channel' && room.visibility==='public' && (await read('workspace/'+workspaceId()+'/members/'+user)))return room;
    check(false,404,'Conversation unavailable.');
  }
  async function directContact(user,room){
    check(room.kind==='direct',400,'Choose a direct conversation.');
    const ids=await aliasesFor(user);
    const member=roomMembers(room).find(id=>!ids.has(id));
    check(member,400,'Choose a direct conversation.');
    const [owner,peer]=await Promise.all([read('aliases/'+user),read('aliases/'+member)]);
    const id=owner?.value.id || user, other=peer?.value.id || member;
    return {member,other,key:'message-blocks/'+id+'/'+other,reverse:'message-blocks/'+other+'/'+id};
  }
  async function messagingAllowed({key,reverse}){
    const [own,peer]=await Promise.all([read(key),read(reverse)]);
    return !own?.value.blocked && !peer?.value.blocked;
  }
  async function checkDirectMessaging(user,room){
    if(room.kind==='direct')check(await messagingAllowed(await directContact(user,room)),403,'Messaging is unavailable for this conversation.');
  }
  async function conversationContact(user,room){
    const {member,other,key}=await directContact(user,room);
    const [contact,block]=await Promise.all([profile(other),read(key)]);
    return {id:member,name:contact.name,blocked:Boolean(block?.value.blocked)};
  }
  async function recentRoom(room){
    const page=await store.list('rooms/'+room.id+'/events/',{limit:8});
    const events=await Promise.all(page.blobs.map(blob=>readEvent(blob.pathname.replace(/^collab-v1\//,''))));
    let last=(room.items || []).at(-1);
    for(const event of events){
      if(!event.type || event.type==='message'){last=event;break;}
    }
    return {last,events};
  }
  async function latest(room){
    return (await recentRoom(room)).last;
  }
  function summary(room,user,last=(room.items || []).at(-1),extra={}){
    const members=roomMembers(room);
    const other=members.find(member=>member!==user);
    const name=room.kind==='direct'? (extra.people?.[other]?.name || other) : room.kind==='dm'? members.filter(m=>m!==user).map(m=>extra.people?.[m]?.name || m).join(', ') : room.name;
    return {id:room.id,name,kind:room.kind,visibility:room.visibility,topic:room.topic || '',
      hasSent:last?.author===user || (room.items || []).some(item=>item.author===user),
      hasShared:[...(room.items || []),last].some(item=>item && (item.file || /https?:\/\//i.test(item.message || ''))),
      members,owner:room.owner,last:last?.deleted?'Message deleted':last?.message || last?.file?.name || '',updated:last?.sent || room.created,
      unread:extra.unread || 0,mentions:extra.mentions || 0,...(extra.attentionId && {attentionId:extra.attentionId}),
      ...(extra.unread && last?.author!==user && receiptMessage(room,last) && {deliveryId:last.id})};
  }
  async function peopleMap(ids){
    const people={};
    await Promise.all([...new Set(ids)].map(async id=>{people[id]=await profile(id);}));
    return people;
  }
  async function addWorkspaceMember(id,user){
    await insert('workspace/'+id+'/members/'+user,{id:user,joined:Date.now()});
    await insert('user-workspaces/'+user+'/'+id,{id});
  }
  function organizationTopic(kind){
    return kind==='personal'?'Notes and messages for yourself':'Announcements and conversation';
  }
  async function ensureGeneral(user,id){
    const generalId=id===defaultWorkspaceId?sha('channel:general'):sha('channel:'+id+':general');
    const kind=(await read('workspace/'+id+'/head'))?.value?.kind || (id===defaultWorkspaceId?'work':'shared');
    const topic=organizationTopic(kind);
    let general=await insert('rooms/'+generalId+'/head',{id:generalId,kind:'channel',visibility:'public',name:'general',topic,owner:user,createdBy:user,members:[user],created:Date.now(),items:[],archive:null,workspace:id});
    const staleTopics=new Set(['','Workspace announcements and conversation','Announcements and conversation','Notes and messages for yourself']);
    if(!Array.isArray(general.members) || !Array.isArray(general.items) || (general.topic!==topic && staleTopics.has(general.topic || ''))){
      general={...general,members:roomMembers(general),items:Array.isArray(general.items)?general.items:[],topic:general.topic!==topic && staleTopics.has(general.topic || '')?topic:general.topic,workspace:id};
      await write('rooms/'+generalId+'/head',general);
    }
    if(!roomMembers(general).includes(user)){
      await insert('rooms/'+generalId+'/members/'+[String(Date.now()).padStart(13,'0'),user,'add',user].join('~'),true);
    }
    await insert('inbox/'+user+'/'+generalId,{id:generalId});
    await indexPublicChannel({id:generalId,kind:'channel',visibility:'public',workspace:id});
    return generalId;
  }
  async function workspaceReady(user,id){
    const generalId=id===defaultWorkspaceId?sha('channel:general'):sha('channel:'+id+':general');
    const [head,member,inboxEntry,general]=await Promise.all([
      read('workspace/'+id+'/head'),
      read('workspace/'+id+'/members/'+user),
      read('inbox/'+user+'/'+generalId),
      read('rooms/'+generalId+'/head')
    ]);
    return Boolean(head && member && inboxEntry && Array.isArray(general?.value?.members));
  }
  async function ensureNamedWorkspace(user,id,name,kind){
    if(await workspaceReady(user,id))return;
    const head=await insert('workspace/'+id+'/head',{id,name,kind,created:Date.now()});
    if(head.name!==name || head.kind!==kind)await write('workspace/'+id+'/head',{...head,name,kind});
    await addWorkspaceMember(id,user);
    await ensureGeneral(user,id);
  }
  async function listWorkspaces(user){
    const ids=new Set([personalWorkspaceId(user),defaultWorkspaceId]);
    for(const blob of await listAll('user-workspaces/'+user+'/'))ids.add(blob.pathname.split('/').pop());
    const items=(await Promise.all([...ids].map(async id=>{
      if(!workspacePattern.test(id))return null;
      const [member,head]=await Promise.all([
        read('workspace/'+id+'/members/'+user),
        read('workspace/'+id+'/head')
      ]);
      if(!member)return null;
      const value=head?.value;
      return {id,name:value?.name || (id===defaultWorkspaceId?'Work':'Organization'),kind:value?.kind || (id===defaultWorkspaceId?'work':'shared')};
    }))).filter(Boolean);
    return items.sort((a,b)=>Number(b.kind==='personal')-Number(a.kind==='personal') || Number(b.id===defaultWorkspaceId)-Number(a.id===defaultWorkspaceId) || a.name.localeCompare(b.name));
  }
  const readyWorkspaces=new Map();
  async function ensureWorkspace(user,req){
    const key=user+'|'+workspaceId();
    const cached=readyWorkspaces.get(key);
    if(cached && Date.now()-cached.at<30000)return cached.info;
    const existing=await profile(user);
    const info=await saveProfile(user,{email:req.briqAccountEmail,name:req.briqAccountName || existing.name || user,handle:handlePattern.test(user)?user:undefined});
    const personalId=personalWorkspaceId(user);
    await Promise.all([
      ensureNamedWorkspace(user,personalId,'Personal','personal'),
      ensureNamedWorkspace(user,defaultWorkspaceId,'Work','work')
    ]);
    const current=workspaceId();
    if(current!==personalId && current!==defaultWorkspaceId){
      check(workspacePattern.test(current) && await read('workspace/'+current+'/members/'+user),403,'Join this workspace first.');
      await ensureGeneral(user,current);
    }
    const pending=(await read('invites/'+sha(info.email || '')))?.value;
    if(pending?.email===info.email)await addWorkspaceMember(defaultWorkspaceId,user);
    readyWorkspaces.set(key,{at:Date.now(),info});
    return info;
  }
  async function createWorkspace(user,data){
    const name=String(data.name || '').trim();
    check(name.length>0 && name.length<=80,400,'Enter an organization name of up to 80 characters.');
    await meter('workspace-'+user,20);
    const id='w-'+randomBytes(8).toString('hex');
    await write('workspace/'+id+'/head',{id,name,kind:'shared',created:Date.now(),owner:user});
    await addWorkspaceMember(id,user);
    await ensureGeneral(user,id);
    return {id,name,kind:'shared'};
  }
  async function includeWorkspaceMember(actor,member){
    if(member===actor)return;
    check(validUser(member),400,'Choose a valid recipient.');
    if(await read('workspace/'+workspaceId()+'/members/'+member))return;
    check(workspaceId()!==personalWorkspaceId(actor),403,'Invite people from a shared organization.');
    await addWorkspaceMember(workspaceId(),member);
  }
  async function localAccountForEmail(email){
    const indexed=(await read('emails/'+sha(email)))?.value.id;
    if(indexed)return indexed;
    const local=email.split('@')[0].toLowerCase().replace(/[^a-z0-9_-]/g,'').slice(0,32);
    let handle=handlePattern.test(local)?local:'u'+sha(email).slice(0,11);
    const taken=await read('users/'+handle) || await read('profiles/'+handle);
    if(taken){
      const existing=await profile(handle);
      if(!existing.email || existing.email===email){
        await saveProfile(handle,{email,name:existing.name || local,handle});
        return handle;
      }
      handle='u'+sha(email).slice(0,11);
    }
    await insert('users/'+handle,{local:true});
    await saveProfile(handle,{name:email.split('@')[0],handle,email});
    await ensureNamedWorkspace(handle,personalWorkspaceId(handle),'Personal','personal');
    await addWorkspaceMember(defaultWorkspaceId,handle);
    return handle;
  }
  async function resolveMember(actor,value,req){
    const raw=String(value || '').trim().toLowerCase().replace(/^@/,'');
    if(emailPattern.test(raw)){
      if(req.resolveBriqEmail){
        const id=await req.resolveBriqEmail(raw);
        await saveProfile(id,{email:raw});
        return id;
      }
      const found=(await read('emails/'+sha(raw)))?.value.id;
      if(found)return found;
      if(options.local)return localAccountForEmail(raw);
      check(false,404,'No Messages account has that email.');
    }
    if(uuidPattern.test(raw) || handlePattern.test(raw)){
      if(await read('users/'+raw) || await read('profiles/'+raw) || await read('workspace/'+workspaceId()+'/members/'+raw) || raw===actor)return raw;
      const alias=(await read('aliases/'+raw))?.value.id;
      if(alias)return alias;
    }
    check(false,404,'No workspace member named '+raw+'.');
  }
  async function createRoom(user,data,req){
    const kind=data.kind==='channel'?'channel':data.kind;
    check(['direct','group','board','channel','dm'].includes(kind) && idPattern.test(data.id),400,'Invalid conversation.');
    check(Array.isArray(data.members) && data.members.length<=30,400,'Choose up to 30 people.');
    const resolved=[];
    for(const value of data.members)resolved.push(await resolveMember(user,value,req));
    const members=[...new Set([user,...resolved])].sort();
    check(members.every(validUser) && (['board','channel'].includes(kind) || members.length>=2) && (kind!=='direct' || members.length===2) && (kind!=='dm' || members.length>=3),400,'Choose a valid recipient.');
    for(const member of members)await includeWorkspaceMember(user,member);
    const name=String(data.name || '').trim();
    check(['direct','dm'].includes(kind) || (name.length>0 && name.length<=100),400,'Enter a name of up to 100 characters.');
    await meter('create-'+user,60);
    const space=workspaceId();
    const id=kind==='direct'||kind==='dm'?sha(JSON.stringify(space===defaultWorkspaceId?members:[space,...members])):kind==='channel'&&data.slug?sha(space===defaultWorkspaceId?'channel:'+name.toLowerCase():'channel:'+space+':'+name.toLowerCase()):data.id;
    const visibility=kind==='channel'?(data.visibility==='private'?'private':'public'):'private';
    const room=await insert('rooms/'+id+'/head',{id,kind,visibility,topic:String(data.topic || '').slice(0,250),owner:kind==='group' && data.manager==='vote'?undefined:user,createdBy:user,members,name:['direct','dm'].includes(kind)?'':name,created:Date.now(),items:[],archive:null,workspace:space});
    check(room.kind===kind,409,'Conversation already exists.');
    if(kind==='channel' && room.name===name && !roomMembers(room).includes(user)){
      await insert('rooms/'+id+'/members/'+[String(Date.now()).padStart(13,'0'),data.id,'add',user].join('~'),true);
    }
    const current=await openRoom(user,id,{joinPublic:true}).catch(()=>room);
    await Promise.all((current.members || members).map(m=>insert('inbox/'+m+'/'+id,{id})));
    if(kind==='channel' && (current.visibility || visibility)==='public')await indexPublicChannel(current);
    const people=await peopleMap(current.members || members);
    return summary(current,user,undefined,{people});
  }
  async function readState(user){
    return (await read('reads/'+user))?.value || {};
  }
  async function unreadFor(user,room,last,reads,events){
    const seen=(reads || await readState(user))[room.id] || 0;
    if(!last || last.sent<=seen)return {unread:0,mentions:0};
    const items=foldEvents(events || (await loadEvents(room)).items);
    let unread=0,mentions=0,attentionId;
    const isDirect=['direct','dm','group'].includes(room.kind);
    for(const item of items){
      if(item.deleted || item.author===user || item.sent<=seen)continue;
      unread++;
      const mentioned=Array.isArray(item.mentions) && (item.mentions.includes(user) || item.mentions.includes('channel') || item.mentions.includes('here'));
      if(mentioned)mentions++;
      if(isDirect || mentioned || item.quote?.author===user)attentionId=item.id;
    }
    return {unread,mentions,attentionId};
  }
  async function inbox(user,recoverDelivery=false){
    const ids=(await listAll('inbox/'+user+'/')).map(b=>b.pathname.split('/').pop());
    const reads=await readState(user);
    const people={};
    async function cachedPeople(memberIds){
      await Promise.all([...new Set(memberIds)].filter(id=>!people[id]).map(async id=>{people[id]=await profile(id);}));
      return people;
    }
    const result=[];
    for(let i=0;i<ids.length;i+=12)result.push(...await Promise.all(ids.slice(i,i+12).map(async id=>{
      try{
        const room=await openRoom(user,id);
        if(roomWorkspace(room)!==workspaceId())return null;
        const {last,events}=await recentRoom(room);
        if(room.kind==='board')return summary(room,user,last);
        await cachedPeople(roomMembers(room));
        const view=summary(room,user,last,{people,...await unreadFor(user,room,last,reads,events)});
        // A browser can close between the private read cursor and the
        // independent delivery POST. On startup offer the latest missing
        // receipt again. A fetch alone never changes the sender's status.
        if(recoverDelivery && !view.deliveryId && room.kind==='direct' && last?.author!==user &&
           receiptMessage(room,last) && !await read(receiptPath(room,last,user)+'delivered'))
          view.deliveryId=last.id;
        return view;
      }catch(e){if(e.status===404)return null;throw e;}
    })));
    return result.filter(Boolean).sort((a,b)=>b.updated-a.updated);
  }
  // Private Mail matches never enter shared workspace profiles or directory responses.
  async function mailMatches(user,data){
    const path='mail-matches/'+sha(JSON.stringify([workspaceId(),user]));
    const entries=new Map((await read(path))?.value || []);
    if(data){
      check(data.owner===user && Array.isArray(data.entries) && data.entries.length<=2000,400,'Invalid contact matches.');
      for(const entry of data.entries){
        check(Array.isArray(entry) && entry.length===2 && typeof entry[0]==='string' && entry[0].length>0 &&
          entry[0].length<=200 && typeof entry[1]==='string' && /^(?:[a-f0-9]{64})?$/.test(entry[1]),400,'Invalid contact match.');
        // Import old device-only contacts once. Only an explicit edit replaces a match.
        if(!entries.has(entry[0]) || data.edit===true)entries.set(...entry);
      }
      check(entries.size<=10000,400,'Too many contact matches.');
      await write(path,[...entries]);
    }
    return {entries:[...entries]};
  }
  async function directory(user){
    const members=(await listAll('workspace/'+workspaceId()+'/members/')).map(b=>b.pathname.split('/').pop());
    const people=await peopleMap(members);
    const presence={};
    await Promise.all(members.map(async id=>{
      const beat=(await read('presence/'+id))?.value;
      presence[id]=beat && Date.now()-beat.at<45000?beat.state:'offline';
    }));
    return {members:members.filter(id=>id!==user).map(id=>({...people[id],presence:presence[id]})).sort((a,b)=>a.name.localeCompare(b.name)),self:{...(await profile(user)),presence:'active'}};
  }
  async function indexPublicChannel(room){
    if(room?.kind!=='channel' || room.visibility!=='public' || !room.id)return;
    await insert('workspace/'+roomWorkspace(room)+'/channels/'+room.id,{id:room.id});
  }
  async function rebuildChannelIndex(){
    const space=workspaceId();
    if(await read('workspace/'+space+'/channels-indexed'))return;
    for(const blob of await listAll('rooms/')){
      if(!blob.pathname.endsWith('/head'))continue;
      const room=(await read(blob.pathname.replace(/^collab-v1\//,'')))?.value;
      if(room?.kind==='channel' && room.visibility==='public' && roomWorkspace(room)===space)await indexPublicChannel(room);
    }
    await write('workspace/'+space+'/channels-indexed',{at:Date.now()});
  }
  async function browseChannels(user){
    await rebuildChannelIndex();
    const rooms=[];
    const indexed=await listAll('workspace/'+workspaceId()+'/channels/');
    await Promise.all(indexed.map(async blob=>{
      const id=blob.pathname.split('/').pop();
      if(!roomPattern.test(id))return;
      const room=(await read('rooms/'+id+'/head'))?.value;
      if(room?.kind==='channel' && room.visibility==='public' && roomWorkspace(room)===workspaceId()){
        const members=roomMembers(room);
        const joined=members.includes(user) || Boolean(await read('inbox/'+user+'/'+room.id));
        rooms.push({id:room.id,name:room.name,topic:room.topic || '',members:members.length,joined});
      }
    }));
    return rooms.sort((a,b)=>a.name.localeCompare(b.name));
  }
  async function joinChannel(user,id){
    const room=await openRoom(user,id,{joinPublic:true});
    check(room.kind==='channel' && room.visibility==='public',403,'This channel is private.');
    if(!roomMembers(room).includes(user)){
      check(roomMembers(room).length<200,400,'This channel is full.');
      await insert('rooms/'+id+'/members/'+[String(Date.now()).padStart(13,'0'),cryptoRandom(),'add',user].join('~'),true);
    }
    await insert('inbox/'+user+'/'+id,{id});
    return summary(await openRoom(user,id),user);
  }
  function cryptoRandom(){return randomBytes(16).toString('hex').replace(/(.{8})(.{4})(.{4})(.{4})(.{12})/,'$1-$2-$3-$4-$5');}
  async function leaveChannel(user,id){
    const room=await openRoom(user,id);
    check(['channel','group','dm'].includes(room.kind),400,'Leave a channel or group.');
    check(roomMembers(room).includes(user),404,'Conversation unavailable.');
    await insert('rooms/'+id+'/members/'+[String(Date.now()).padStart(13,'0'),cryptoRandom(),'remove',user].join('~'),true);
    await store.del('inbox/'+user+'/'+id);
    return {ok:true};
  }
  async function voteForManager(user,id,data){
    const room=await openRoom(user,id);
    check(room.kind==='group',400,'Choose a group conversation.');
    if(room.owner)return {owner:room.owner};
    const candidate=String(data.member || '').trim().toLowerCase();
    check(roomMembers(room).includes(candidate),400,'Choose a current group member.');
    await meter('manager-vote-'+user,40);
    const base='rooms/'+id+'/';
    await insert(base+'endorse/'+candidate+'/'+user,true);
    const votes=await listAll(base+'endorse/'+candidate+'/');
    const count=new Set(votes.map(b=>b.pathname.split('/').pop()).filter(m=>roomMembers(room).includes(m))).size;
    const needed=Math.floor(roomMembers(room).length/2)+1;
    if(count<needed)return {count,needed};
    const winner=await insert(base+'manager',{user:candidate});
    return {owner:winner.user,count,needed};
  }
  async function prepareFiles(user,id,data){
    const room=await openRoom(user,id);check(room.kind!=='board' && idPattern.test(data.id),400,'Invalid upload.');
    await checkDirectMessaging(user,room);
    check(Array.isArray(data.files) && data.files.length>0 && data.files.length<=8,400,'Choose up to eight files.');
    let total=0;
    const files=data.files.map(({name,size,digest},index)=>{
      check(typeof name==='string' && name.length>0 && name.length<=200 && Number.isSafeInteger(size) && size>=0 && hex.test(digest),400,'Invalid file.');
      total+=size;
      return {name:name.replace(/[\x00-\x1f\x7f/\\]/g,'_'),size,key:sha([user,id,data.id,index,digest].join(':'))};
    });
    check(total<=maxBundle,413,'Choose files totaling up to 64 MB.');
    const base='rooms/'+id+'/',planKey=base+'uploads/'+user+'-'+data.id;
    const previous=await read(planKey);
    if(!previous)await meter('large-uploads-'+user,256*1024*1024,Math.max(total,1));
    const plan=previous?.value || await insert(planKey,{files},{ttlDays:1});
    check(JSON.stringify(plan.files)===JSON.stringify(files),409,'This upload already contains other files.');
    return {uploads:await Promise.all(files.map(async file=>{
      const pathname=base+'files/'+file.key;
      const stored=await store.head(pathname);
      if(stored && stored.size===file.size)return {ready:true,pathname:root+pathname};
      if(!store.clientUpload)return {ready:false,local:true,pathname,key:file.key};
      const blobToken=messagesBlobToken();
      const token=await generateClientTokenFromReadWriteToken({pathname:root+pathname,maximumSizeInBytes:Math.max(file.size,1),validUntil:Date.now()+600000,
        addRandomSuffix:false,allowOverwrite:false,allowedContentTypes:['application/octet-stream'],ttlDays:1,...(blobToken?{token:blobToken}:{})});
      return {pathname:root+pathname,token};
    }))};
  }
  async function changeGroupMember(user,id,data,req){
    const room=await openRoom(user,id),member=await resolveMember(user,data.member,req);
    check(['group','channel'].includes(room.kind) && (room.owner===user || room.createdBy===user),403,'Only the group manager can change members.');
    check(idPattern.test(data.id) && validUser(member) && member!==user && ['add','remove'].includes(data.change),400,'Choose a member and an action.');
    if(data.change==='add')await includeWorkspaceMember(user,member);
    check(data.change!=='add' || roomMembers(room).includes(member) || roomMembers(room).length<200,400,'This group is full.');
    await meter('members-'+user,120);
    const path='rooms/'+id+'/',receipt=await insert(path+'member-requests/'+data.id,{member,change:data.change,sent:Date.now()});
    check(receipt.member===member && receipt.change===data.change,409,'This request was already used.');
    if(data.change==='add')await insert('inbox/'+member+'/'+id,{id});
    else await store.del('inbox/'+member+'/'+id);
    await insert(path+'members/'+[String(receipt.sent).padStart(13,'0'),data.id,data.change,member].join('~'),true);
    const next=await openRoom(user,id);
    return summary(next,user,undefined,{people:await peopleMap(next.members)});
  }
  function checkedShape(shape){
    check(shape && idPattern.test(shape.id) && ['note','rect','line','arrow','ellipse','pen','erase'].includes(shape.type),400,'Invalid board item.');
    if(shape.type==='erase')return {type:'erase',id:shape.id};
    const bounded=n=>Number.isFinite(n) && Math.abs(n)<=1e7;
    check([shape.x,shape.y,shape.w,shape.h].every(bounded) && typeof shape.text==='string' && shape.text.length<=2000,400,'Invalid board coordinates or text.');
    if(shape.color!==undefined)check(/^#[0-9a-f]{6}$/i.test(shape.color),400,'Invalid drawing color.');
    if(shape.type==='pen')check(Array.isArray(shape.points) && shape.points.length>=2 && shape.points.length<=512 &&
      shape.points.every(p=>Array.isArray(p) && p.length===2 && p.every(bounded)),400,'Invalid pen stroke.');
    return {type:shape.type,id:shape.id,color:shape.color,points:shape.type==='pen'?shape.points:undefined,x:shape.x,y:shape.y,w:shape.w,h:shape.h,text:shape.text};
  }
  function eventName(id,sent){return String(9999999999999-sent).padStart(13,'0')+'-'+sha(id);}
  async function readEvent(key){
    const path=key.startsWith('collab-v1/')?key.slice(10):key;
    if(eventCache.has(path))return eventCache.get(path);
    const event=(await read(path))?.value;
    check(event,503,'Message history is updating. Try again.');
    if(eventCache.size>=512)eventCache.delete(eventCache.keys().next().value);
    eventCache.set(path,event);return event;
  }
  async function sentEvent(room,id){
    check(eventIdPattern(id),400,'Invalid reply.');
    const base='rooms/'+room.id+'/';
    const receipt=(await read(base+'requests/'+id))?.value;
    if(receipt){
      const key=base+'events/'+eventName(id,receipt.started);
      const event=eventCache.get(key) || (await read(key))?.value;
      if(event)return event;
    }
    let old=room;
    while(old){
      const found=old.items.find(m=>m.id===id);if(found)return found;
      old=old.archive?(await read(base+'pages/'+old.archive))?.value:null;
    }
    check(false,400,'The quoted message is unavailable.');
  }
  function parseMentions(message,members){
    const mentions=new Set();
    for(const match of String(message || '').matchAll(/@([a-z0-9._-]{2,80}|channel|here)/gi)){
      const token=match[1].toLowerCase();
      if(token==='channel' || token==='here')mentions.add(token);
      else{
        const hit=members.find(member=>member===token || member.startsWith(token));
        if(hit)mentions.add(hit);
      }
    }
    return [...mentions];
  }
  async function loadEvents(room,before){
    if(before==='legacy' || (before && hex.test(before))){
      const page=before==='legacy'?room:(await read('rooms/'+room.id+'/pages/'+before))?.value;
      check(page,404,'Page unavailable.');return {items:page.items,before:page.archive,raw:page.items};
    }
    check(!before || (before.startsWith('events-') && before.length<2048),400,'Invalid history cursor.');
    const prefix='rooms/'+room.id+'/events/';
    const page=await store.list(prefix,{limit:64,cursor:before?before.slice(7):undefined});
    const items=[];
    for(let i=0;i<page.blobs.length;i+=12){
      const blobs=page.blobs.slice(i,i+12);
      items.push(...await Promise.all(blobs.map(b=>readEvent(b.pathname.replace(/^collab-v1\//,'')))));
    }
    const last=items[0];items.reverse();
    if(!page.hasMore)items.unshift(...room.items);
    return {items,before:page.hasMore?'events-'+page.cursor:room.archive,last};
  }
  function foldEvents(events){
    const messages=new Map();
    const reactions=new Map();
    for(const event of events){
      if(!event.type || event.type==='message' || event.shape){
        messages.set(event.id,{...event,reactions:{}});
        continue;
      }
      if(event.type==='edit'){
        const current=messages.get(event.target);
        if(current && current.author===event.author && !current.deleted){current.message=event.message;current.edited=event.sent;current.editId=event.id;current.mentions=event.mentions;}
      }
      if(event.type==='delete'){
        const current=messages.get(event.target);
        if(current && current.author===event.author){current.deleted=true;current.message='';current.files=[];current.file=undefined;}
      }
      if(event.type==='reaction'){
        const key=event.target+'|'+event.emoji;
        const set=reactions.get(key) || new Set();
        if(event.remove)set.delete(event.author);else set.add(event.author);
        reactions.set(key,set);
      }
    }
    for(const [key,set] of reactions){
      const [target,emoji]=key.split('|');
      const current=messages.get(target);
      if(current && set.size)current.reactions[emoji]=[...set];
    }
    return [...messages.values()];
  }
  async function typingState(roomId,items){
    const rows=[];
    await Promise.all((await listAll('typing/'+roomId+'/')).map(async blob=>{
      const value=(await read(blob.pathname.replace(/^collab-v1\//,'')))?.value;
      if(value?.until>Date.now() && !items.some(item=>item.author===value.user && item.sent>=value.started))rows.push(value.user);
    }));
    return rows;
  }
  // Unread counters are private. Only an explicit recipient acknowledgement
  // can create a receipt, never a history fetch, search, or background agent.
  function receiptMessage(room,event){
    return ['direct','dm','group'].includes(room.kind) && eventIdPattern(event?.id) &&
      (!event.type || event.type==='message') && !event.scout && !event.call && !event.deleted;
  }
  const receiptSetting=user=>'receipt-settings/'+user;
  const receiptPath=(room,event,user)=>'rooms/'+room.id+'/receipts/'+event.id+'/'+user+'/';
  async function receiptSettings(user){
    return (await read(receiptSetting(user)))?.value || {enabled:false};
  }
  async function acknowledge(user,id,data){
    const messages=data.messageIds ?? [data.messageId];
    check(Array.isArray(messages) && messages.length>0 && messages.length<=16 &&
      messages.every(eventIdPattern),400,'Choose valid messages.');
    const room=await openRoom(user,id);
    await checkDirectMessaging(user,room);
    const [ids,events,setting]=await Promise.all([
      aliasesFor(user),Promise.all([...new Set(messages)].map(message=>sentEvent(room,message))),
      data.seen===true?receiptSettings(user):null
    ]);
    check(events.every(event=>receiptMessage(room,event) && !ids.has(event.author)),403,'Only recipients can acknowledge messages.');
    await Promise.all(events.map(async event=>{
      const path=receiptPath(room,event,user);
      await insert(path+'delivered',{at:Date.now()});
      // Never publish a view retroactively or record a private read time.
      if(setting?.enabled && event.sent>=setting.enabledAt)
        await insert(path+'seen',{at:Date.now(),version:setting.version});
    }));
    return {ok:true};
  }
  async function recipientStatus(room,event,user){
    const path=receiptPath(room,event,user);
    const [delivery,view]=await Promise.all([read(path+'delivered'),read(path+'seen')]);
    if(!delivery)return {};
    const status={deliveredAt:delivery.value.at};
    if(view?.value.at){
      const setting=await receiptSettings(user);
      if(setting.enabled && view.value.version===setting.version)status.readAt=view.value.at;
    }
    return status;
  }
  async function groupReceipts(user,room,messageId){
    const event=await sentEvent(room,messageId);
    check(['dm','group'].includes(room.kind) && receiptMessage(room,event) && event.author===user,403,'Choose a message you sent.');
    const ids=await aliasesFor(user);
    const members=roomMembers(room).filter(member=>!ids.has(member));
    const recipients=await Promise.all(members.map(async member=>({
      id:member,...await recipientStatus(room,event,(await read('aliases/'+member))?.value.id || member)
    })));
    return {recipients};
  }
  async function senderReceipts(room,user,items,thread){
    if(room.kind!=='direct')return;
    const latest=[items.findLast(m=>!m.threadId)];
    if(thread)latest.push(items.findLast(m=>m.threadId===thread));
    const sent=latest.filter(m=>m?.author===user && receiptMessage(room,m));
    if(!sent.length)return;
    const peer=await directContact(user,room);
    if(!await messagingAllowed(peer))return;
    await Promise.all(sent.map(async event=>{event.receipt=await recipientStatus(room,event,peer.other);}));
  }
  async function eventHistory(room,user,before,since,thread){
    const loaded=await loadEvents(room,before);
    let items=foldEvents(loaded.items);
    if(since){
      const newer=[];
      let cursor;
      do{
        const page=await store.list('rooms/'+room.id+'/events/',{limit:64,cursor});
        const events=await Promise.all(page.blobs.map(blob=>readEvent(blob.pathname.replace(/^collab-v1\//,''))));
        for(const event of events){
          if(event.sent<=Number(since)){cursor=undefined;break;}
          newer.push(event);
        }
        if(cursor===undefined)break;
        cursor=page.hasMore?page.cursor:undefined;
      }while(cursor);
      items=foldEvents([...loaded.items,...newer.reverse()]);
    }
    const last=items.at(-1);
    const [people,typing,reads]=await Promise.all([
      peopleMap([...room.members,...items.map(item=>item.author)]),
      typingState(room.id,items),
      readState(user),
      senderReceipts(room,user,items,thread)
    ]);
    return {room:summary(room,user,last,{people,...await unreadFor(user,room,last,reads,loaded.items)}),items,before:loaded.before,typing,people,since:last?.sent || room.created};
  }
  // A ringing call is an authenticated, short-lived pointer to a direct
  // conversation. Never accept a caller name, recipient or URL from the client.
  const ringKey=user=>'incoming-calls/'+workspaceId()+'/'+user;
  async function incomingCall(user){
    const ring=(await read(ringKey(user)))?.value;
    if(!ring || ring.expires<=Date.now())return {call:null};
    const room=await openRoom(user,ring.conversation);
    const party=await directContact(user,room);
    if((await read('answered-calls/'+sha(ring.id+'|'+user)))?.value)return {call:null};
    await checkDirectMessaging(user,room);
    const person=await profile(party.other);
    return {call:{...ring,name:person.name || party.member,recipient:user,remaining:ring.expires-Date.now()}};
  }
  async function append(user,id,data){
    const room=await openRoom(user,id);
    await checkDirectMessaging(user,room);
    check(idPattern.test(data.id),400,'Invalid send request.');
    let call;
    if(data.call!=null){
      const {room:meeting,media}=data.call;
      check(typeof meeting==='string' && uuidPattern.test(meeting) && meeting[14]==='4' &&
        ['audio','video'].includes(media) && !data.scout && room.kind!=='board' &&
        !data.file && !data.files && !data.uploaded && !data.replyTo,400,'Invalid call invitation.');
      call={room:meeting,media};
      await meter('call-'+user,40);
    }
    const message=call ? (call.media==='video'?'Video call':'Audio call') : String(data.message || '').trim();
    const scout=data.scout===true;
    const shape=room.kind==='board'?checkedShape(data.shape):null;
    const base='rooms/'+id+'/',key=user+'-'+data.id;
    let prepared;
    if(data.uploaded){
      const sent=await read(base+'requests/'+key);
      prepared=(await read(base+'uploads/'+key))?.value.files || sent?.value.prepared;
      check(room.kind!=='board' && prepared?.length && !data.files && !data.file,400,'Upload the selected files first.');
      await Promise.all(prepared.map(async f=>{const stored=await store.head(base+'files/'+f.key);check(stored && stored.size===f.size,409,'The uploaded file is incomplete.');}));
    }
    const attachments=data.files ?? (data.file?[data.file]:[]);
    check(Array.isArray(attachments) && attachments.length<=8 && (room.kind!=='board'||!attachments.length),400,'Select up to eight files.');
    check(message.length<=4000 && (message || attachments.length || prepared || shape),400,'Add a message or file.');
    let total=0;
    const uploads=attachments.map(input=>{
      check(input && typeof input.name==='string' && typeof input.base64==='string' && input.base64.length<=Math.ceil(maxFile/3)*4,400,'Invalid attachment.');
      const bytes=Buffer.from(input.base64,'base64'),name=input.name.replace(/[\x00-\x1f\x7f/\\]/g,'_').slice(0,200);
      total+=bytes.length;check(name && total<=maxFile,400,'Choose files up to 2 MB combined.');
      return {file:{name,size:bytes.length,key:sha(key+':'+sha(bytes))},bytes};
    });
    const files=prepared || uploads.map(u=>u.file),file=files[0];
    const mentions=parseMentions(message,room.members);
    const signature=sha(JSON.stringify({message,call,file,...(files.length>1?{files}:{}),shape,reply:data.replyTo || null,scout}));
    await meter('send-'+user,400);
    const receipt=await insert(base+'requests/'+key,{signature,started:Date.now(),prepared});
    check(receipt.signature===signature,409,'This send request was already used.');
    if(total)await meter('uploads-'+user,24*1024*1024,total);
    for(const {file,bytes} of uploads){
      const path=base+'files/'+file.key;
      try{await store.putBytes(path,bytes,{contentType:'application/octet-stream'});}
      catch(error){const exists=await store.getBytes(path);if(!exists)throw error;if(exists.stream)await exists.stream.cancel();}
    }
    if(prepared && store.setTtl)await Promise.all(prepared.map(f=>store.setTtl(base+'files/'+f.key,{ttlDays:null})));
    const quote=data.replyTo?await sentEvent(room,data.replyTo):null;
    const event={type:'message',id:key,author:scout?'scout':user,sent:receipt.started,message,call,file,...(files.length>1?{files}:{}),shape,mentions,
      threadId:quote?(quote.threadId || quote.id):undefined,
      quote:quote?{id:quote.id,author:quote.author,message:quote.message || quote.file?.name}:undefined,
      ...(scout?{scout:true}:{})};
    await insert(base+'events/'+eventName(key,receipt.started),event);
    if(call && room.kind==='direct' && Date.now()-receipt.started<35000){
      const {other}=await directContact(user,room);
      await write(ringKey(other),{...call,id:key,conversation:id,expires:receipt.started+35000},{ttlDays:1});
    }
    const beat=(await read('presence/'+user))?.value;
    if(!beat || Date.now()-beat.at>=45000)await write('presence/'+user,{user,state:'active',at:Date.now()});
    return {ok:true,id:key};
  }
  async function mutateMessage(user,roomId,data,type){
    const room=await openRoom(user,roomId);
    check(idPattern.test(data.id) && eventIdPattern(data.target),400,'Invalid message action.');
    const target=await sentEvent(room,data.target);
    check(target.author===user,403,'You can only change your own messages.');
    const key=user+'-'+data.id,base='rooms/'+roomId+'/';
    const event={type,id:key,author:user,sent:Date.now(),target:data.target,message:type==='edit'?String(data.message || '').trim():undefined,mentions:type==='edit'?parseMentions(data.message,room.members):undefined};
    if(type==='edit')check(event.message.length>0 && event.message.length<=4000,400,'Enter a message of up to 4,000 characters.');
    await insert(base+'requests/'+key,{signature:sha(JSON.stringify(event)),started:event.sent});
    await insert(base+'events/'+eventName(key,event.sent),event);
    return {ok:true};
  }
  async function react(user,roomId,data){
    const room=await openRoom(user,roomId);
    check(idPattern.test(data.id) && eventIdPattern(data.target),400,'Invalid reaction.');
    const emoji=String(data.emoji || '').trim();
    check(emoji.length>0 && emoji.length<=16,400,'Choose an emoji.');
    await sentEvent(room,data.target);
    const key=user+'-'+data.id,base='rooms/'+roomId+'/';
    const event={type:'reaction',id:key,author:user,sent:Date.now(),target:data.target,emoji,remove:Boolean(data.remove)};
    await insert(base+'requests/'+key,{signature:sha(JSON.stringify(event)),started:event.sent});
    await insert(base+'events/'+eventName(key,event.sent),event);
    return {ok:true};
  }
  async function markRead(user,roomId,data){
    await openRoom(user,roomId);
    const reads=await readState(user);
    reads[roomId]=Math.max(reads[roomId] || 0,Number(data.at) || Date.now());
    if(data.thread)reads[data.thread]=Math.max(reads[data.thread] || 0,Number(data.at) || Date.now());
    await write('reads/'+user,reads);
    return {ok:true};
  }
  async function searchMessages(user,term){
    check(term.length>=2 && term.length<=160,400,'Search with 2 to 160 characters.');
    const needle=term.toLowerCase();
    const rooms=await inbox(user);
    const matches=[];
    for(const room of rooms.filter(item=>item.kind!=='board').slice(0,40)){
      const page=await eventHistory(await openRoom(user,room.id),user);
      for(const item of page.items){
        if(item.deleted)continue;
        if((item.message || '').toLowerCase().includes(needle) || (item.file?.name || '').toLowerCase().includes(needle)){
          matches.push({room:room.id,name:room.name,id:item.id,author:item.author,message:item.message,sent:item.sent});
          if(matches.length>=50)return {matches,more:true};
        }
      }
    }
    return {matches,more:false};
  }
  async function invite(user,data,req){
    const value=String(data.email || data.member || '').trim().toLowerCase();
    check(emailPattern.test(value) || handlePattern.test(value) || uuidPattern.test(value),400,'Enter an email address or username.');
    check(workspaceId()!==personalWorkspaceId(user),403,'Invite people from a shared organization.');
    await meter('invite-'+user,40);
    try{
      const id=await resolveMember(user,value,req);
      await saveProfile(id,emailPattern.test(value)?{email:value}:{});
      await addWorkspaceMember(workspaceId(),id);
      return {ok:true,id};
    }catch(error){
      if(error.status!==404 || !emailPattern.test(value))throw error;
      await write('invites/'+sha(value),{email:value,from:user,sent:Date.now()});
      return {ok:true,pending:true};
    }
  }

  async function handler(req,res){
    res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
    try{
      const url=new URL(req.url,'https://local.invalid'),action=url.searchParams.get('action'),id=url.searchParams.get('room') || '';
      if(url.searchParams.get('space')==='simulations'||url.pathname==='/api/simulation-recovery'){
        if(url.pathname==='/api/simulation-recovery')url.searchParams.set('action','recover');
        return await simulationJobs.handler(req,res,url,req.briqAccountId||req.workspaceAccount||(options.local?'local':null));
      }
      if(url.searchParams.get('space')==='agents'||url.pathname==='/api/agent-schedules'){
        if(url.pathname==='/api/agent-schedules')url.searchParams.set('action','dispatch');
        return await agentSchedules.handler(req,res,url,req.briqAccountId||req.workspaceAccount||(options.local?'local':null));
      }
      if(!workspaceAls.getStore()){
        const requestedWorkspace=url.searchParams.get('workspace') || defaultWorkspaceId;
        check(workspacePattern.test(requestedWorkspace),400,'Choose a valid workspace.');
        return await workspaceAls.run({id:requestedWorkspace},()=>handler(req,res));
      }
      const workspace=url.searchParams.get('space')==='files';
      const providerPath=url.pathname.match(/^\/api\/((?:accounts|calendars|onenote|notion)\/.+)$/)?.[1] ||
        (url.searchParams.get('space')==='providers' && url.searchParams.get('route'));
      if(providerPath){
        check(/^(?:(?:accounts|calendars)\/(?:status|[a-z]+\/[a-z]+)|(?:onenote|notion)\/[a-z]+)$/.test(providerPath),404,'Unknown app action.');
        const origin='https://'+req.headers.host;
        const fileStore=workspaceFileStore();
        const key=process.env.SYNCHRONOUS_PROVIDER_KEY;
        const configured=hex.test(key || '');
        const handle=createCalendarProviders({workspaceOrigin:origin,env:configured?process.env:{},
          browserSession:providerBrowserSession(fileStore,configured?Buffer.from(key,'hex'):null)});
        let input=req;
        if(req.body!==undefined && !['GET','HEAD'].includes(req.method)){
          const raw=Buffer.isBuffer(req.body)?req.body:Buffer.from(typeof req.body==='string'?req.body:JSON.stringify(req.body));
          input=Object.assign(Readable.from([raw]),{method:req.method,headers:req.headers,url:req.url});
        }
        input.workspaceAccount=req.briqAccountId;
        return await handle(input,res,'/api/'+providerPath);
      }
      if(workspace && action==='billing'){
        check(req.briqAccountId,401,'Sign in to Briq.');
        check(req.method==='GET',405,'Billing action unavailable.');
        return json(res,{plan:'Free',monthlyPrice:0,currency:'USD'});
      }
      const scoutRoute=workspace && scoutRoutes.get(action);
      const localFiles=Boolean(options.local) && !workspace;
      const localFileActions=['file-open','file-head','file-list','file-create','file-save','file-access','file-presence','file-live'];
      if(workspace && !scoutRoute)check(['session','file-open','file-head','file-list','file-create','file-save','file-access','file-presence','file-live'].includes(action),404,'File action unavailable.');
      if(localFiles && action?.startsWith('file-'))check(localFileActions.includes(action),404,'File action unavailable.');
      const auth=workspace?{...workspaceFileStore(),cookie:'__Host-synchronous-files'}:localAuth;
      const fileRoute=action?.startsWith('file-') && (workspace || localFiles || ['file-open','file-head','file-save','file-access','file-create','file-presence','file-live'].includes(action));
      if((workspace || fileRoute) && !localFiles)check(req.briqAccountId,401,'Sign in to Briq.');
      const fileStore=localFiles?{...localAuth,validUser:value=>handlePattern.test(value),
        resolveMember:async value=>{
          const raw=String(value || '').trim().toLowerCase().replace(/^@/,'');
          if(emailPattern.test(raw))return resolveMember(await currentUser(),raw,req);
          check(handlePattern.test(raw),400,'Use a username or email.');
          await insert('users/'+raw,{local:true});
          return raw;
        }}:{...auth,validUser:value=>uuidPattern.test(value),
        resolveMember:email=>req.resolveBriqEmail(email)};
      const aliases=[];
      if(fileRoute && !localFiles){
        const registered=await session(req,auth);
        if(registered)aliases.push(registered);
        const oldCookie='__Host-synchronous-guest-files';
        const token=workspace && cookieToken(req,{cookie:oldCookie});
        if(token)aliases.push('guest-'+sha(oldCookie+':'+token).slice(0,24));
        const fileId=url.searchParams.get('id');
        if(fileId && idPattern.test(fileId))await upgradeFileIdentity(auth,fileId,req.briqAccountId,aliases);
      }
      if(scoutRoute){
        const [method,path]=scoutRoute;
        check(req.method===method,405,'Scout action unavailable.');
        const user=req.briqAccountId;
        if(method==='POST'){
          const origin=req.headers.origin;
          check(origin && new URL(origin).host===req.headers.host && req.headers['sec-fetch-site']!=='cross-site',403,'Open Scout in the workspace.');
          if(action==='scout-voice'){
            await auth.meter('scout-voice-'+sha(user),80);
            await auth.meter('scout-voice-global',800);
            res.setHeader('Cache-Control','no-store');
            return json(res,await scoutVoice(await body(req),process.env.OPENAI_API_KEY));
          }
          await auth.meter('scout-'+sha(user),40);
          await auth.meter('scout-global',400);
        }
        if(path==='/api/assistant/media'){
          res.setHeader('Cache-Control','no-store');
          return await scoutMedia(req,res,(status,value)=>{res.statusCode=status;json(res,value);});
        }
        req.workspaceAccount=user;
        req.scoutJobStore=auth;
        req.scoutAccountUsage=scoutAccountUsage(auth,user);
        req.scoutWaitUntil=waitUntil;
        attachAgentSources(scout,(input,ids,zone)=>agentSchedules.sources(input.workspaceAccount,ids,zone,input));
        return await scout(req,res,path,(status,value)=>{res.statusCode=status;json(res,value);});
      }
      async function currentUser(){
        if(req.briqAccountId && !workspace){
          const legacy=await session(req,localAuth);
          if(legacy){
            const mapped=(await read('aliases/'+req.briqAccountId))?.value;
            if(mapped?.id!==req.briqAccountId || mapped?.handle!==legacy){
              await write('aliases/'+req.briqAccountId,{id:req.briqAccountId,handle:legacy});
              await write('aliases/'+legacy,{id:req.briqAccountId,handle:legacy});
            }
          }
          return req.briqAccountId;
        }
        if(localFiles && fileRoute)return session(req,localAuth);
        if(workspace || fileRoute)return req.briqAccountId;
        return session(req,localAuth);
      }
      if(req.method==='POST'){
        const origin=req.headers.origin;
        check(origin && new URL(origin).host===req.headers.host && req.headers['sec-fetch-site']!=='cross-site',403,'Open this action in the workspace.');
        if(action==='upload'){
          const user=await currentUser();
          check(user,401,'Sign in to your workspace account.');
          await checkDirectMessaging(user,await openRoom(user,id));
          const key=url.searchParams.get('key');check(hex.test(key),400,'Invalid attachment.');
          const chunks=[];let size=0;
          for await(const chunk of req){size+=chunk.length;check(size<=maxBundle,413,'Attachment too large.');chunks.push(chunk);}
          await store.putBytes('rooms/'+id+'/files/'+key,Buffer.concat(chunks));
          return json(res,{ok:true});
        }
        const data=await body(req);
        if(options.local && action==='enter'){
          const handle=String(data.user || '').trim().toLowerCase();
          check(handlePattern.test(handle),400,'Use 3–32 letters, numbers, underscores or hyphens, starting with a letter.');
          await insert('users/'+handle,{local:true});
          const token=randomBytes(32).toString('hex'),age=30*86400;
          await write('sessions/'+sha(token),{user:handle,expires:Date.now()+age*1000});
          cookie(res,token,age,localAuth);
          const email=String(data.email || '').trim().toLowerCase();
          await saveProfile(handle,{name:String(data.name || handle),handle,...(emailPattern.test(email)?{email}:{})});
          await ensureWorkspace(handle,req);
          return json(res,{user:handle,name:data.name || handle,workspace:workspaceId(),workspaces:await listWorkspaces(handle)});
        }
        if((action==='signup' || action==='login') && !req.briqAccountId)return await login(req,res,data,action,localAuth);
        const user=await currentUser();
        check(user,401,'Sign in to your workspace account.');
        if(!workspace)await ensureWorkspace(user,req);
        if(['file-create','file-access','file-save'].includes(action)){
          return json(res,await sharedFileAction(fileStore,user,action,url.searchParams.get('id'),data));
        }
        if(action==='file-presence'){
          const fileId=url.searchParams.get('id');
          check(idPattern.test(fileId || ''),404,'Shared file unavailable.');
          const opened=await sharedFileAction(fileStore,user,'file-open',fileId);
          const info=await profile(user);
          const live=await sharedFileLive(fileStore,fileId,user,opened.role,info?.name || req.briqAccountName || user,{presence:data?.presence || {}});
          return json(res,{ok:true,memberCount:opened.memberCount,people:live.people});
        }
        if(action==='file-live'){
          const fileId=url.searchParams.get('id');
          check(idPattern.test(fileId || ''),404,'Shared file unavailable.');
          const opened=await sharedFileAction(fileStore,user,'file-open',fileId);
          const info=await profile(user);
          const since=Number(url.searchParams.get('since') || data.since || 0);
          return json(res,{...await sharedFileLive(fileStore,fileId,user,opened.role,info?.name || req.briqAccountName || user,data,since),role:opened.role,memberCount:opened.memberCount});
        }
        if(action==='logout'){const key=sessionKey(req,localAuth);if(workspace)await auth.remove?.(key);else await store.del(key);cookie(res,'',0,localAuth);return json(res,{ok:true});}
        if(action==='workspace-create')return json(res,await createWorkspace(user,data));
        if(action==='create')return json(res,await createRoom(user,data,req));
        if(action==='manager-vote')return json(res,await voteForManager(user,id,data));
        if(action==='prepare-files')return json(res,await prepareFiles(user,id,data));
        if(action==='member')return json(res,await changeGroupMember(user,id,data,req));
        if(action==='send')return json(res,await append(user,id,data));
        if(action==='message-link'){
          // Resolve the saved message after checking membership. A client
          // cannot provide an arbitrary URL to fetch or a different domain.
          const room=await openRoom(user,id);
          const event=await sentEvent(room,data.messageId);
          if(event.call || event.deleted || !['message','edit'].includes(event.type))return json(res,{});
          res.setHeader('Cache-Control','private, no-store');
          return json(res,await messageLinkPreview(event.message,{icon:data.icon===true}));
        }
        if(action==='answer-call'){
          const ring=(await read(ringKey(user)))?.value;
          if(ring && ring.id===data.id && ring.expires>Date.now()){
            await insert('answered-calls/'+sha(ring.id+'|'+user),{at:Date.now()},{ttlDays:1});
          }
          return json(res,{ok:true});
        }
        if(!workspace && action==='mail-matches')return json(res,await mailMatches(user,data));
        if(action==='conversation-block'){
          check(typeof data.blocked==='boolean',400,'Choose whether to block this contact.');
          const {key}=await directContact(user,await openRoom(user,id));
          await write(key,{blocked:data.blocked});
          return json(res,{blocked:data.blocked});
        }
        if(action==='edit')return json(res,await mutateMessage(user,id,data,'edit'));
        if(action==='delete')return json(res,await mutateMessage(user,id,data,'delete'));
        if(action==='react')return json(res,await react(user,id,data));
        if(action==='read')return json(res,await markRead(user,id,data));
        if(action==='message-ack')return json(res,await acknowledge(user,id,data));
        if(action==='read-receipts'){
          check(typeof data.enabled==='boolean',400,'Choose a read receipt setting.');
          const current=await receiptSettings(user);
          if(current.enabled!==data.enabled)await write(receiptSetting(user),{
            enabled:data.enabled,version:randomBytes(16).toString('hex'),enabledAt:data.enabled?Date.now():null
          });
          return json(res,{enabled:data.enabled});
        }
        if(action==='join')return json(res,await joinChannel(user,id));
        if(action==='leave')return json(res,await leaveChannel(user,id));
        if(action==='invite')return json(res,await invite(user,data,req));
        if(action==='presence'){
          const state=['away','dnd'].includes(data.state)?data.state:'active';
          await write('presence/'+user,{user,state,at:Date.now()});
          return json(res,{ok:true});
        }
        if(action==='typing'){
          await checkDirectMessaging(user,await openRoom(user,id));
          const started=Date.now();
          await write('typing/'+id+'/'+user,{user,started,until:data.active===false?0:started+4000});
          return json(res,{ok:true});
        }
        if(action==='topic'){const room=await openRoom(user,id);check(room.owner===user || room.createdBy===user,403,'Only the channel manager can set a topic.');room.topic=String(data.topic || '').slice(0,250);await write('rooms/'+id+'/head',room);return json(res,summary(room,user));}
      }else if(req.method==='GET'){
        const user=await currentUser();
        if(!user && !workspace && options.local && action==='mail-icon' && await options.mailSession?.(req,res)){
          return json(res,{icon:await mailIcon(url.searchParams.get('domain'))});
        }
        if(action==='session'){
          if(user && !workspace)await ensureWorkspace(user,req);
          const info=user?await profile(user):null;
          return json(res,{user,name:info?.name,email:info?.email,briq:Boolean(req.briqAccountId),workspace:workspaceId(),workspaces:user?await listWorkspaces(user):[]});
        }
        check(user,401,'Sign in to your workspace account.');
        if(action==='incoming-call')return json(res,await incomingCall(user));
        if(!workspace)await ensureWorkspace(user,req);
        if(action==='bootstrap'){
          const roomId=url.searchParams.get('room') || '';
          const [info,workspaces,rooms,history]=await Promise.all([
            profile(user),
            listWorkspaces(user),
            inbox(user,true),
            roomId?openRoom(user,roomId).then(opened=>eventHistory(opened,user)).catch(error=>{if(error.status===404)return null;throw error;}):null
          ]);
          return json(res,{user,name:info?.name,email:info?.email,briq:Boolean(req.briqAccountId),workspace:workspaceId(),workspaces,rooms,history});
        }
        if(action==='workspaces')return json(res,{workspace:workspaceId(),workspaces:await listWorkspaces(user)});
        if((workspace || localFiles) && action==='file-list'){
          const after=url.searchParams.get('after') || '';
          check(!after || idPattern.test(after),400,'Invalid file cursor.');
          if(localFiles){
            const items=await localFileLibrary(user,after);
            return json(res,{items:items.slice(0,100),next:items.length>100?items[99].id:null});
          }
          const previous=await Promise.all(aliases.map(alias=>auth.library(alias,after)));
          const ids=new Set(previous.flat().map(item=>item.id));
          for(const fileId of ids)await upgradeFileIdentity(auth,fileId,user,aliases);
          const items=await auth.library(user,after);
          return json(res,{items:items.slice(0,100),next:items.length>100?items[99].id:null});
        }
        if(action==='file-head'){
          const fileId=url.searchParams.get('id');
          check(idPattern.test(fileId || ''),404,'Shared file unavailable.');
          if(workspace && auth.revision){
            const revision=await auth.revision(fileId,user);
            check(revision,404,'Shared file unavailable.');
            return json(res,{...revision,people:await readSharedFilePeople(fileStore,fileId)});
          }
          const opened=await sharedFileAction(fileStore,user,'file-open',fileId);
          return json(res,{id:opened.id,role:opened.role,revision:opened.revision,contentVersion:opened.contentVersion,memberCount:opened.memberCount,people:await readSharedFilePeople(fileStore,fileId)});
        }
        if(action==='file-open'){
          const opened=await sharedFileAction(fileStore,user,action,url.searchParams.get('id'));
          // Always authorize against the current record. An editor which already
          // holds this immutable version only needs fresh permissions and presence.
          const known=url.searchParams.get('knownVersion');
          const unchanged=known && Number.isInteger(opened.contentVersion) && known===String(opened.contentVersion);
          return json(res,{...opened,...(unchanged?{file:undefined,unchanged:true}:{}),
            people:await readSharedFilePeople(fileStore,opened.id)});
        }
        if(action==='file-live'){
          const fileId=url.searchParams.get('id');
          check(idPattern.test(fileId || ''),404,'Shared file unavailable.');
          const opened=await sharedFileAction(fileStore,user,'file-open',fileId);
          return json(res,{...await readSharedFileLive(fileStore,fileId,user,Number(url.searchParams.get('since') || 0)),role:opened.role,memberCount:opened.memberCount});
        }
        if(action==='read-receipts')return json(res,{enabled:(await receiptSettings(user)).enabled});
        if(action==='inbox')return json(res,{rooms:await inbox(user)});
        if(!workspace && action==='mail-icon')return json(res,{icon:await mailIcon(url.searchParams.get('domain'))});
        if(!workspace && action==='mail-matches')return json(res,await mailMatches(user));
        if(action==='directory')return json(res,await directory(user));
        if(action==='channels')return json(res,{channels:await browseChannels(user)});
        if(action==='search')return json(res,await searchMessages(user,String(url.searchParams.get('q') || '').trim()));
        if(action==='mentions'){
          const rooms=await inbox(user);
          const mentions=[];
          for(const room of rooms.filter(item=>item.kind!=='board')){
            const page=await eventHistory(await openRoom(user,room.id),user);
            for(const item of page.items)if(item.mentions?.includes(user) || item.mentions?.includes('channel') || item.mentions?.includes('here'))mentions.push({...item,room:room.id,roomName:room.name});
          }
          return json(res,{mentions:mentions.slice(-50)});
        }
        const room=await openRoom(user,id);
        if(action==='conversation-contact')return json(res,await conversationContact(user,room));
        if(action==='send-status'){
          // Reconcile a lost acknowledgement without exposing message content
          // or recording read receipts. Only the original sender can look up this ID.
          const requestId=url.searchParams.get('requestId');
          check(typeof requestId==='string' && idPattern.test(requestId),400,'Invalid send request.');
          const messageId=user+'-'+requestId,base='rooms/'+room.id+'/';
          const ack=(await read(base+'requests/'+messageId))?.value;
          const event=ack && (await read(base+'events/'+eventName(messageId,ack.started)))?.value;
          res.setHeader('Cache-Control','private, no-store');
          return json(res,event?.author===user && event.id===messageId && event.type==='message'?
            {ok:true,id:messageId}:{ok:false});
        }
        if(action==='message-receipts')return json(res,await groupReceipts(user,room,url.searchParams.get('messageId')));
        if(action==='history')return json(res,await eventHistory(room,user,url.searchParams.get('before'),url.searchParams.get('since'),url.searchParams.get('thread')));
        if(action==='file'){
          const key=url.searchParams.get('key');check(hex.test(key),400,'Invalid attachment.');
          const blob=await store.getBytes('rooms/'+id+'/files/'+key);
          check(blob,404,'File unavailable.');res.setHeader('Content-Type','application/octet-stream');
          res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent((url.searchParams.get('name') || 'Attachment').slice(0,200)).replace(/'/g,'%27'));
          return await pipeline(Readable.fromWeb(blob.stream),res);
        }
      }
      check(false,404,'Action unavailable.');
    }catch(error){
      if(res.headersSent){res.destroy();return;}
      if(error instanceof BlobStoreSuspendedError || /store has been suspended/i.test(error.message)){
        res.statusCode=503;
        return json(res,{error:'Workspace storage is suspended by the hosting provider. Shared files and Messages are unavailable until storage resumes.'});
      }
      res.statusCode=error.status || 503;
      if(!error.status)console.error('Collaboration storage:',error.name,String(error.message).replace(/vercel_blob_rw_\S+/gi,'[redacted]').slice(0,240));
      json(res,{error:error.status?error.message:'Workspace storage is temporarily unavailable. Please retry.'});
    }
  }
  return {handler,session:(req)=>session(req,localAuth),auth:localAuth,agentSchedules};
}

// Only enable reviewed media when a dedicated generation key is configured.
const scoutMedia=mediaService(process.env.SCOUT_MEDIA_GEMINI_KEY);
const scoutRoutes=new Map([
  ['scout-media-status',['GET','/api/assistant/media']],
  ['scout-media',['POST','/api/assistant/media']],
  ['scout-voice',['POST','/api/assistant/voice']],
  ['scout-jobs',['POST','/api/assistant/jobs']],
  ['scout-job',['GET','/api/assistant/job']],
  ['scout-cancel-job',['POST','/api/assistant/cancel-job']],
  ['scout-models',['GET','/api/assistant/models']],
  ['scout-usage',['GET','/api/assistant/usage']],
  ['scout',['POST','/api/assistant']]
]);
const scout=createScoutHandler({
  apiKey:process.env.OPENAI_API_KEY,
  anthropicKey:process.env.ANTHROPIC_API_KEY || process.env.Claudekey,
  geminiKey:process.env.GEMINI_API_KEY,
  models:hostedScoutModels(),
  secure:true
});
const defaultApi=createCollabApi();
export default defaultApi.handler;
export {session,body,check,json};
// Only the private scheduled function calls this. No public route reaches it.
export const runScheduledAgents=()=>defaultApi.agentSchedules.dispatch({budget:90000,rotation:Math.floor(Date.now()/900000)});
export {blobRead as read, blobWrite as write, blobMeter as meter, withMessagesBlob};

import {readFile,writeFile,rename} from 'node:fs/promises';
import {join as filePath} from 'node:path';
import {participantService} from './participant.mjs';
import { randomUUID, randomBytes, createHmac } from 'node:crypto';
import {createMeetingArchive} from './meeting-archive.mjs';
import {transcribeMeetingAudio} from './meeting-transcribe.mjs';
import {answerMeetingQuestion,meetingAskHistory,meetingCalculation} from './meeting-ask.mjs';

const roomKey = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function captionWords(text) {
  return String(text || '').toLowerCase().replace(/[^\p{L}\p{N}\s']/gu,' ').replace(/\s+/g,' ').trim().split(' ').filter(Boolean);
}
function captionPhraseContinues(previous, next) {
  const before=String(previous || '').replace(/\s+/g,' ').trim();
  const after=String(next || '').replace(/\s+/g,' ').trim();
  if(!before || !after || after.length<before.length)return false;
  if(after===before)return true;
  if(!after.toLowerCase().startsWith(before.toLowerCase()))return false;
  const boundary=after.charAt(before.length);
  return !boundary || /[\s\p{P}]/u.test(boundary) || /[\s\p{P}]$/u.test(before);
}
function captionPhraseContains(full, part) {
  const haystack=captionWords(full), needle=captionWords(part);
  if(!needle.length || needle.length>haystack.length)return false;
  for(let index=0;index<=haystack.length-needle.length;index++){
    if(needle.every((word,offset)=>haystack[index+offset]===word))return true;
  }
  return false;
}
function lastPeerTranscript(peer) {
  const entries=peer.room.transcript;
  if(!entries)return;
  for(let index=entries.length-1;index>=0;index--)if(entries[index].id===peer.id)return entries[index];
}
function captionContinuesPeer(peer, text, at) {
  const last=lastPeerTranscript(peer);
  if(!last?.text)return;
  const delay=at-(last.revisedAt || last.at);
  if(delay<0 || delay>2500)return;
  if(captionPhraseContinues(last.text, text) || captionPhraseContains(last.text, text) || captionPhraseContains(text, last.text))return last;
}
function captionEchoesRoom(peer, text, at) {
  const spoken=captionWords(text).join(' ');
  if(!spoken)return false;
  for(const other of peer.room.values()){
    if(other===peer)continue;
    const last=lastPeerTranscript(other);
    if(!last)continue;
    const heard=captionWords(last.text).join(' ');
    const delay=at-(last.revisedAt || last.at);
    if(delay<0 || delay>2500)continue;
    if(spoken!==heard && captionPhraseContains(heard, spoken))return true;
    if(spoken===heard && delay>=250)return true;
  }
  return false;
}
const documentName = /\.(pdf|docx?|xlsx?|pptx?|odt|ods|odp|txt|csv|md)$/i;
const assetLimit = 8*1024*1024;
const roomAssetLimit = 24*1024*1024;
const serviceAssetLimit = 96*1024*1024;

export function meetingNetwork(env=process.env) {
  const iceServers=JSON.parse(env.SYNCHRONOUS_ICE_SERVERS || '[]');
  const turnUrls=(env.SYNCHRONOUS_TURN_URLS || '').split(',').map(uri=>uri.trim()).filter(Boolean);
  const turnSecret=env.SYNCHRONOUS_TURN_SECRET;
  if (turnUrls.length && (!turnSecret || turnSecret.length<32 || turnUrls.some(uri=>!/^turns?:[^\s@]+$/i.test(uri)))) throw Error('Configure TURN addresses and a secret of at least 32 characters.');
  const cloudflareKey=env.CLOUDFLARE_TURN_KEY_ID, cloudflareToken=env.CLOUDFLARE_TURN_KEY_API_TOKEN;
  if(Boolean(cloudflareKey)!==Boolean(cloudflareToken))throw Error('Configure both Cloudflare TURN credentials.');
  return {iceServers,turnUrls,turnSecret,cloudflareKey,cloudflareToken};
}
export function createMeetingService({iceServers=[],turnUrls=[],turnSecret,cloudflareKey,cloudflareToken,archiveDirectory,meetingParticipant,apiKey,askModel,askShared,transcribeFetch=fetch} = {}) {
  const bot=meetingParticipant && participantService({broadcast,deliver,shareEntry,apiKey,askModel,askShared,transcribeFetch,voice:meetingParticipant.voice});
  function connections(id){
    if(!turnUrls.length)return iceServers;
    const username=Math.floor(Date.now()/1000+12*3600)+':'+id;
    const credential=createHmac('sha1',turnSecret).update(username).digest('base64');
    return [...iceServers,{urls:turnUrls,username,credential}];
  }
  const rooms = new Map();
  const archive=archiveDirectory?createMeetingArchive(archiveDirectory):null;
  let archiveSweep;
  let activeAssetUploads=0;
  function reapRooms(){
    // An open long poll is a live connection even after a delayed server timer.
    for(const [key,room] of rooms){
      if(!room.finishing){
        for(const peer of room.values())if(!peer.flush && performance.now()-peer.seen>75000)remove(peer);
        if(!room.size && room.archiveRun && !room.finishing)finishRoom(key,room).catch(()=>{});
      }
    }
    if(archiveSweep && ![...rooms.values()].some(room=>room.archiveRun)){
      clearInterval(archiveSweep);archiveSweep=null;
    }
  }
  function reply(res, code, body) {
    res.writeHead(code, {'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify(body));
  }
  function deliver(peer, item) {
    if (peer.queue.length >= 256) { remove(peer); return; }
    peer.queue.push(item);
    peer.flush?.();
  }
  function broadcast(room, except, item) {
    for (const peer of room.values()) if (peer !== except) deliver(peer,item);
  }
  function remove(peer) {
    const hadSpeech=speechRequested(peer.room);
    const hadTranscript=transcriptRequested(peer.room);
    if (!peer.room.delete(peer.id)) return;
    bot?.left(peer);
    finalizeTranscriptDrafts(peer);
    peer.flush?.();
    broadcast(peer.room, peer, {type:'left',id:peer.id});
    if (!peer.room.size) {
      peer.room.endedAt ??= Date.now();
      if(peer.room.archiveRun)finishRoom(peer.key,peer.room).catch(()=>{});
      else rooms.delete(peer.key);
    }
    else if (peer.room.host === peer.id) {
      peer.room.host = peer.room.keys().next().value;
      if (peer.room.recording && peer.room.recordingStartedAt) {
        peer.room.recordingWindows ||= [];
        peer.room.recordingWindows.push({startedAt:peer.room.recordingStartedAt,endedAt:Date.now()});
      }
      peer.room.recording = false;
      peer.room.transcribing = false;
      peer.room.scoutNotes=null;
      finishTranscriptIfIdle(peer.room);
      broadcast(peer.room,null,roomState(peer.room));notifyHost(peer.room);
    }else if(hadSpeech!==speechRequested(peer.room) || hadTranscript!==transcriptRequested(peer.room)){
      finishTranscriptIfIdle(peer.room);
      broadcast(peer.room,null,roomState(peer.room));
    }
  }
  function finishRoom(key,room) {
    if(room.finishing)return room.finishing;
    room.endedAt ??= Date.now();
    room.finishing=Promise.resolve().then(async()=>{
      finalizeRoomTranscript(room);
      const meeting=completedAttendance(room);
      if(room.recordingUpload)await room.recordingUpload.catch(()=>{});
      let archived;
      try{
        archived=Boolean(room.archiveRun && await archive.finalize(key,room));
      }finally{
        if(room.attendanceToken)await archive.saveAttendance(key,room.attendanceToken,meeting,[...room.attendees.values()]);
      }
      rooms.delete(key);
      bot?.remove(room);
      broadcast(room,null,{type:'ended',archived,meeting});
      room.clear();
      return archived;
    }).catch(error=>{room.finishing=null;throw error;});
    return room.finishing;
  }
  function finalizeTranscriptDrafts(peer) {
    for(const entry of peer.transcriptDrafts || []){
      entry.type='caption';
      broadcast(peer.room,null,{...entry,transcriptOnly:true});
    }
    peer.transcriptDrafts?.clear();
  }
  function finalizeRoomTranscript(room) {
    for(const peer of room.values())finalizeTranscriptDrafts(peer);
  }
  function finishTranscriptIfIdle(room) {
    if(!room.transcribing && !speechRequested(room))finalizeRoomTranscript(room);
  }
  function speechRequested(room) {
    return [...room.values()].some(peer=>peer.wantsCaptions || peer.wantsTranscript);
  }
  function transcriptRequested(room) {
    return [...room.values()].some(peer=>peer.wantsTranscript);
  }
  function roomState(room) {return {type:'room',host:room.host,waitingRoom:!!room.waitingRoom,locked:!!room.locked,recording:!!room.recording,recordingStartedAt:room.recordingStartedAt || null,transcribing:!!room.transcribing,speechRequested:speechRequested(room),transcriptRequested:transcriptRequested(room),scoutNotes:room.scoutNotes || undefined};}
  function shareEntry(room, key, limit, entry) {
    const history = room[key] ||= [];
    if(bot&&key==='chat'){entry.messageId=randomUUID();bot.retain(room,entry);}
    history.push(entry);
    if(history.length>limit){
      const oldest=history.shift();
      if(key==='chat')room.scoutStore?.retainMessage(oldest);
    }
    broadcast(room,null,entry);
  }
  function notifyHost(room) {
    const host=room.get(room.host);
    if(host)deliver(host,{type:'lobby',guests:[...(room.waiting?.values() || [])].filter(g=>g.decision==='pending').map(({id,name})=>({id,name}))});
  }
  function enter(key,members,name,res,organizer=false,attendanceId,email) {
    members.startedAt ??= Date.now();
    members.attendees ||= new Map();
    const attendee=email ? {name,email} : name;
    members.attendees.set(organizer && !attendanceId.startsWith('account:') ? 'host' : attendanceId,attendee);
    const peer={key,room:members,id:randomUUID(),token:randomBytes(32).toString('hex'),name,attendee,seen:performance.now(),queue:[],state:{audio:false,video:false,screen:false,hand:false}};
    const others=[...members.values()].map(publicInfo);
    if(!members.size)members.host=peer.id;
    if(organizer)members.organizerId=peer.id;
    members.waiting ||= new Map();
    rooms.set(key,members);members.set(peer.id,peer);bot?.joined(peer);
    broadcast(members,peer,{type:'joined',peer:publicInfo(peer)});
    return reply(res,201,{id:peer.id,token:peer.token,name:peer.name,peers:others,participant:bot?.state(members),room:roomState(members),iceServers:connections(peer.id),managedRelay:Boolean(cloudflareKey),
      scoutControls:bot?true:undefined,chat:members.chat || [],transcript:members.transcript || [],notes:members.notes || {text:'',revision:0},
      assets:Array.from(members.assets?.values() || [],asset=>asset.info),archiveEnabled:Boolean(members.archiveRun),
      archiveRun:organizer?members.archiveRun:undefined,
      attendanceToken:members.attendanceToken,startedAt:members.startedAt,serverNow:Date.now()});
  }
  function publicInfo(peer) { return {id:peer.id,name:peer.name,state:peer.state}; }
  async function meetingAsset(req,res,room,peer,assetId) {
    if(req.method==='GET' && assetId){
      const asset=room.assets?.get(assetId);
      if(!asset)return reply(res,404,{error:'Meeting document unavailable.'});
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':asset.bytes.length,
        'Content-Disposition':'attachment','X-Content-Type-Options':'nosniff','Cache-Control':'no-store',
        'Cross-Origin-Resource-Policy':'cross-origin'});
      return res.end(asset.bytes);
    }
    if(req.method!=='POST' || assetId)return reply(res,405,{error:'Method unavailable.'});
    if(req.headers['content-type']!=='application/octet-stream')return reply(res,415,{error:'Expected a document upload.'});
    let name;
    try{name=decodeURIComponent(req.headers['x-asset-name'] || '').trim();}
    catch{return reply(res,400,{error:'Invalid document name.'});}
    if(name.length>160 || /[\u0000-\u001f\u007f/\\]/.test(name) || !documentName.test(name)){
      return reply(res,400,{error:'Choose a PDF, Office document, OpenDocument, text, Markdown, or CSV file.'});
    }
    if(Number(req.headers['content-length'])>assetLimit)return reply(res,413,{error:'Meeting documents must be 8 MB or smaller.'});
    if(activeAssetUploads>=4)return reply(res,429,{error:'The meeting service is busy. Try uploading again in a moment.'});
    const chunks=[];
    let size=0;
    activeAssetUploads++;
    try{
      for await(const chunk of req.iterator({destroyOnReturn:false})){
        size+=chunk.length;
        if(size>assetLimit){
          req.resume();
          return reply(res,413,{error:'Meeting documents must be 8 MB or smaller.'});
        }
        chunks.push(chunk);
      }
    }catch{return reply(res,400,{error:'The upload was interrupted.'});}
    finally{activeAssetUploads--;}
    if(rooms.get(peer.key)!==room || room.get(peer.id)!==peer || room.finishing)return reply(res,403,{error:'Your meeting session ended during the upload.'});
    if(!size)return reply(res,400,{error:'Choose a document that is not empty.'});
    const used=room.assetBytes || 0;
    const serviceUsed=[...rooms.values()].reduce((total,item)=>total+(item.assetBytes || 0),0);
    if(room.assets?.size>=20 || used+size>roomAssetLimit || serviceUsed+size>serviceAssetLimit){
      return reply(res,413,{error:'Meeting document storage is full.'});
    }
    const info={id:randomUUID(),name,size,by:peer.name};
    room.assets ||= new Map();
    room.assets.set(info.id,{info,bytes:Buffer.concat(chunks,size)});
    room.assetBytes=used+size;
    broadcast(room,null,{type:'asset',asset:info});
    return reply(res,201,info);
  }
  function liveAttendance(room){
    if(!room?.archiveRun || room.finishing || !room.size)return null;
    return {startedAt:room.startedAt,participantCount:room.size};
  }
  function completedAttendance(room){
    if(!room?.endedAt)return;
    return {startedAt:room.startedAt,endedAt:room.endedAt,participantCount:room.attendees.size};
  }
  function readAttendanceToken(req){
    const token=req.headers.authorization?.match(/^Bearer ([a-f0-9-]{36})$/i)?.[1];
    return token && roomKey.test(token) ? token : null;
  }
  async function attendeeArchive(req,res,key,run,file){
    const token=readAttendanceToken(req);
    const unavailable=()=>reply(res,404,{error:'Meeting archive unavailable.'});
    if(!token || !archive)return unavailable();
    const attendance=await archive.attendance(key,token);
    if(!attendance)return unavailable();
    const sessions=(await archive.list(key)).filter(session=>
      session.startedAt===attendance.startedAt && session.endedAt===attendance.endedAt);
    if(sessions.length!==1)return unavailable();
    const [session]=sessions;
    if(!run)return reply(res,200,{sessions:sessions.map(({scoutPages,scoutCount,materialsSize,...publicInfo})=>publicInfo)});
    if(run!==session.id)return unavailable();
    if(file==='summary'){
      const saved=await archive.summary(key,run);
      if(!saved)return unavailable();
      const {startedAt,endedAt,recordings,transcript,transcriptLines}=saved;
      return reply(res,200,{startedAt,endedAt,recordings,transcript,
        transcriptLines:transcriptLines?.map(({id,name,at,text,timing,scout,scoutPrompt,type})=>({
          id,name,at,text,timing,...(scout?{scout:true}:{}),...(scoutPrompt?{scoutPrompt:true}:{}),
          ...(type==='caption-interim'?{type}:{})
        }))});
    }
    if(/^recording-[a-f0-9-]{36}\.(webm|mp4)$/i.test(file || '') &&
      await archive.download(res,key,run,file))return;
    return unavailable();
  }
  async function handleMeeting(req,res,pathname) {
    const [, , , key, action, assetId, downloadFile] = pathname.split('/');
    if (!roomKey.test(key)) return reply(res,404,{error:'Invalid meeting link.'});
    reapRooms();
    let room = rooms.get(key);
    if(action==='attendance' && req.method==='GET'){
      const token=readAttendanceToken(req);
      if(token && archive){
        if(room?.attendanceToken===token && liveAttendance(room))return reply(res,200,{active:true,...liveAttendance(room),participants:[...room.values()].map(peer=>peer.attendee)});
        const stats=await archive.attendance(key,token);
        if(stats)return reply(res,200,stats);
      }
      return reply(res,404,{error:'Meeting attendance unavailable.'});
    }
    if(action==='role' && req.method==='GET'){
      const reservation=req.workspaceAccount && await archive?.reservation(key);
      const active=rooms.get(key);
      const participants=active?.endedAt ? 0 : active?.size || 0;
      const completed=participants ? undefined : completedAttendance(active) || await archive?.latestAttendance(key);
      return reply(res,200,{participants,startedAt:participants ? active.startedAt : undefined,completed,
        host:Boolean(reservation && reservation.account===req.workspaceAccount)});
    }
    if(action==='archive' && assetId==='scout' && req.method==='POST'){
      if(!archive || !archive.owns(await archive.reservation(key),req.headers['x-meeting-archive'],req.workspaceAccount))
        return reply(res,403,{error:'Only the meeting organizer can manage Scout notes.'});
      if(!room?.archiveRun || !room.host || room.finishing)return reply(res,409,{error:'Start the scheduled meeting first.'});
      if(downloadFile==='start'){
        if(!room.transcribing)return reply(res,409,{error:'Enable transcription in the meeting first.'});
        if(!room.scoutNotes)room.scoutNotes=randomUUID();
      }else if(downloadFile==='stop')room.scoutNotes=null;
      else return reply(res,400,{error:'Unknown notes action.'});
      broadcast(room,null,roomState(room));
      return reply(res,200,{run:room.archiveRun,session:room.scoutNotes});
    }
    if(action==='archive' && req.method==='GET'){
      if(!archive || !archive.owns(await archive.reservation(key),req.headers['x-meeting-archive'],req.workspaceAccount)){
        return attendeeArchive(req,res,key,assetId,downloadFile);
      }
      if(assetId==='scout' && downloadFile){
        if(room?.archiveRun===downloadFile)return reply(res,200,{active:room.scoutNotes || null,entries:(room.transcript || []).filter(t=>t.scoutSession)});
        const summary=await archive.summary(key,downloadFile);
        return summary?reply(res,200,{active:null,entries:summary.scoutEntries || []}):reply(res,404,{error:'No notes for this meeting session.'});
      }
      if(!assetId){
        const sessions=await archive.list(key);
        const current=rooms.get(key);
        const live=liveAttendance(current);
        if(live)live.participants=[...current.values()].map(peer=>peer.attendee);
        return reply(res,200,{sessions,activeRun:current?.archiveRun || null,live});
      }
      const page=/^scout-(\d+)$/.exec(downloadFile||'');
      if(page){
        const items=await archive.artifacts(key,assetId,Number(page[1]));
        return items?reply(res,200,items):reply(res,404,{error:'Meeting artifacts unavailable.'});
      }
      if(downloadFile==='summary'){
        const summary=await archive.summary(key,assetId);
        return summary?reply(res,200,summary):reply(res,404,{error:'Meeting summary unavailable.'});
      }
      if(await archive.download(res,key,assetId,downloadFile || 'materials.zip'))return;
      return reply(res,404,{error:'This meeting recording or archive is unavailable.'});
    }
    if(room?.finishing && !['events','leave'].includes(action))return reply(res,409,{error:'The meeting is ending.'});
    if(room?.waiting?.size) {
      let changed=false;
      for(const [id,g] of room.waiting) if(performance.now()-g.seen>45000) {room.waiting.delete(id);changed=true;}
      if(changed)notifyHost(room);
    }
    if(action==='assets'){
      const participant=room?.get(req.headers['x-participant']);
      if(!participant || req.headers.authorization!=='Bearer '+participant.token){
        return reply(res,403,{error:'Join the meeting to access its documents.'});
      }
      participant.seen=performance.now();
      return await meetingAsset(req,res,room,participant,assetId);
    }
    if(action==='recording-file' && req.method==='POST'){
      const participant=room?.get(req.headers['x-participant']);
      if(!archive || !participant || room.host!==participant.id || req.headers.authorization!=='Bearer '+participant.token){
        return reply(res,403,{error:'Only the host can save this recording.'});
      }
      const {status,...result}=await archive.recording(req,key,room,assetId);
      return reply(res,status,result);
    }
    let data = {};
    if (req.method === 'POST') {
      if (!req.headers['content-type']?.startsWith('application/json')) return reply(res,415,{error:'Expected JSON.'});
      try {
        const chunks = []; let length = 0;
        const limit=action==='transcribe'?2000000:65536;
        for await (const chunk of req) {
          length += chunk.length;
          if (length > limit) return reply(res,413,{error:'Message is too large.'});
          chunks.push(chunk);
        }
        data = JSON.parse(Buffer.concat(chunks).toString());
        if (!data || typeof data !== 'object') throw Error();
      } catch { return reply(res,400,{error:'Invalid message.'}); }
    }
    if(bot && archive && action==='participant-plan'){
      if(!archive.owns(await archive.reservation(key),req.headers['x-meeting-archive'],req.workspaceAccount))
        return reply(res,403,{error:'Only the organizer can change Scout invitations.'});
      const path=filePath(archiveDirectory,key,'participant.json');
      if(req.method==='POST'){
        if(!['','Notes only','On demand','Participate'].includes(data.mode))return reply(res,400,{error:'Invalid mode.'});
        const temp=path+'.'+randomUUID();
        await writeFile(temp,JSON.stringify({mode:data.mode}),{mode:0o600});
        await rename(temp,path);
        return reply(res,200,{mode:data.mode});
      }
      if(req.method==='GET'){
        try{return reply(res,200,JSON.parse(await readFile(path,'utf8')));}
        catch(error){if(error.code==='ENOENT')return reply(res,200,{mode:null});throw error;}
      }
      return reply(res,405,{error:'Method unavailable.'});
    }
    if(action==='reserve' && req.method==='POST'){
      if(!archive)return reply(res,503,{error:'Meeting archives are unavailable.'});
      if(room && !room.archiveRun)return reply(res,409,{error:'This room is in use. Schedule a new room for automatic archiving.'});
      return await archive.reserve(key,data.secret,req.workspaceAccount)
        ? reply(res,200,{reserved:true}):reply(res,403,{error:'This meeting already has an owner.'});
    }
    if (action === 'join' && req.method === 'POST') {
      const name = typeof data.name === 'string' ? data.name.trim().slice(0,80) : '';
      const email=req.workspaceAccount && req.workspaceEmail;
      if (!name) return reply(res,400,{error:'Enter a name to join.'});
      // Only count admissions, including guests who leave before the call ends.
      const attendanceId=req.workspaceAccount ? 'account:'+req.workspaceAccount :
        roomKey.test(data.attendanceId) ? data.attendanceId : randomUUID();
      const wantsHost=data.start===true || typeof data.hostKey==='string';
      if(req.meetingGuest && wantsHost)return reply(res,403,{error:'Sign in to the Synchronous account that created this meeting, then reopen it from Meetings.'});
      if(!room && req.meetingGuest)return reply(res,403,{error:'The host hasn’t started this meeting yet. Try again once they’re in.'});
      const reservation=archive && (!room || wantsHost) ? await archive.reservation(key) : null;
      const organizer=Boolean(reservation && (
        archive.owns(reservation,data.hostKey,reservation.account ? req.workspaceAccount : undefined) ||
        (req.workspaceAccount && reservation.account===req.workspaceAccount)
      ));
      room=rooms.get(key);
      if(room?.finishing)return reply(res,409,{error:'The meeting is ending.'});
      if(wantsHost && !organizer)return reply(res,403,{error:'Open Start as host from your Meetings workspace. Sign in with the account that created the invite.'});
      if(!room && reservation && !organizer)return reply(res,403,{error:'The organizer needs to start this meeting first.'});
      if(!room && archive && !reservation){
        return reply(res,404,{error:'This server does not have that meeting. Open the exact invite link copied by the host.'});
      }
      if (organizer && room?.has(room.organizerId)) return reply(res,409,{error:'You already have a host session in this meeting.'});
      if (room?.locked && !organizer) return reply(res,403,{error:'The host has locked this meeting.'});
      if (room?.size >= 8 || (!room && rooms.size >= 128)) return reply(res,429,{error:'This meeting service is at capacity.'});
      if (room?.waitingRoom && !organizer) {
        if(room.waiting.size>=64)return reply(res,429,{error:'The waiting room is full.'});
        const guest={id:randomUUID(),token:randomBytes(32).toString('hex'),seen:performance.now(),name,attendanceId,email,decision:'pending'};
        room.waiting.set(guest.id,guest);notifyHost(room);
        return reply(res,202,{id:guest.id,token:guest.token,waiting:true});
      }
      if(room)return enter(key,room,name,res,organizer,attendanceId,email);
      const members=new Map();
      // Only the verified organizer can opt into direct entry at room creation.
      members.waitingRoom=organizer && data.access!=='public';
      if(reservation){
        members.archiveRun=randomUUID();
        archive.begin(key,members);
        members.attendanceToken=randomUUID();
        archiveSweep ||= setInterval(reapRooms,15000).unref();
      }
      return enter(key,members,name,res,organizer,attendanceId,email);
    }
    if((action==='admission' && req.method==='GET') || (action==='cancel-admission' && req.method==='POST')) {
      const guest=room?.waiting.get(req.headers['x-participant']);
      if(!guest || req.headers.authorization!=='Bearer '+guest.token)return reply(res,403,{error:'The waiting session has ended.'});
      guest.seen=performance.now();
      if(action==='cancel-admission') {room.waiting.delete(guest.id);notifyHost(room);return reply(res,200,{cancelled:true});}
      if(guest.decision==='pending')return reply(res,200,{waiting:true});
      if(guest.decision==='admit' && !room.host)return reply(res,200,{waiting:true});
      room.waiting.delete(guest.id);
      if(guest.decision==='decline')return reply(res,403,{error:'The host declined your request.'});
      if(room.size>=8)return reply(res,429,{error:'This meeting is full.'});
      return enter(key,room,guest.name,res,false,guest.attendanceId,guest.email);
    }
    const peer = room?.get(req.headers['x-participant']);
    if (!peer || req.headers.authorization !== 'Bearer ' + peer.token) return reply(res,403,{error:'Your session ended. Rejoin the meeting.'});
    peer.seen = performance.now();
    if(action==='ice-servers' && req.method==='GET' && cloudflareKey){
      if(!peer.relayCredentials){
        peer.relayCredentials=fetch('https://rtc.live.cloudflare.com/v1/turn/keys/'+encodeURIComponent(cloudflareKey)+'/credentials/generate-ice-servers',{
          method:'POST',headers:{Authorization:'Bearer '+cloudflareToken,'Content-Type':'application/json'},
          body:JSON.stringify({ttl:43200}),signal:AbortSignal.timeout(8000)
        }).then(async response=>{
          if(!response.ok)throw Error('TURN unavailable');
          const {iceServers}=await response.json();
          if(!Array.isArray(iceServers) || !iceServers.some(server=>[server.urls].flat().some(url=>/^turns?:/.test(url))))throw Error('Missing TURN URLs');
          return iceServers;
        });
      }
      try{return reply(res,200,{iceServers:await peer.relayCredentials});}
      catch{delete peer.relayCredentials;return reply(res,503,{error:'The meeting relay is unavailable. Please try again.'});}
    }
    if(bot && action==='participant'){
      if(req.method==='GET' && assetId){
        const bytes=bot.audio(room,assetId);
        if(!bytes)return reply(res,404,{error:'Speech ended.'});
        res.writeHead(200,{'Content-Type':'audio/wav','Cache-Control':'no-store'});
        return res.end(bytes);
      }
      if(req.method==='GET')return reply(res,200,{recap:bot.summary(room)});
      if(req.method==='POST'){
        const result=bot.command(peer,data,req.meetingWeb);
        return reply(res,result.error?403:200,result);
      }
    }
    if(action==='materials' && req.method==='GET'){
      return reply(res,200,{participant:bot?.state(room),notes:room.notes?.text || '',chat:room.chat || [],transcript:room.transcript || [],
        assets:Array.from(room.assets?.values() || [],asset=>asset.info)});
    }
    if(action==='transcribe' && req.method==='GET'){
      return reply(res,200,{available:Boolean(apiKey)});
    }
    if (action === 'events' && req.method === 'GET') {
      peer.flush?.();
      const flush = () => { cleanup(); peer.seen=performance.now(); reply(res,200,peer.queue.splice(0)); };
      const timer = setTimeout(flush,18000);
      function cleanup() { clearTimeout(timer); if (peer.flush === flush) peer.flush = null; }
      peer.flush = flush;
      res.once('close',cleanup);
      if (peer.queue.length) flush();
      return;
    }
    if (req.method !== 'POST') return reply(res,405,{error:'Method unavailable.'});
    if (action === 'leave') {
      remove(peer);
      if(room.finishing)await room.finishing;
      return reply(res,200,{ok:true,participants:room.size,
        meeting:completedAttendance(room)});
    }
    else if (['lock','remove','recording','transcribing','waiting-room','admit','decline','mute','end'].includes(action)) {
      if (room.host !== peer.id) return reply(res,403,{error:'Only the host can use this control.'});
      if(action==='end'){
        const archived=await finishRoom(key,room);
        return reply(res,200,{ok:true,archived,meeting:completedAttendance(room)});
      } else if (action==='admit' || action==='decline') {
        const guest=room.waiting.get(data.id);
        if(guest?.decision!=='pending')return reply(res,404,{error:'This guest is no longer waiting.'});
        guest.decision=action;notifyHost(room);
      } else if(action==='mute') {
        const member=room.get(data.id);
        if(!member || member===peer)return reply(res,400,{error:'Choose another participant.'});
        deliver(member,{type:'mute'});
      } else if (action === 'remove') {
        const other = room.get(data.id);
        if (!other || other === peer) return reply(res,400,{error:'Choose another participant.'});
        deliver(other,{type:'removed'}); remove(other);
      } else {
        if (action === 'lock') room.locked = data.enabled === true;
        else if(action==='waiting-room'){
          if(room.organizerId && data.enabled!==true)return reply(res,400,{error:'Hosted meetings require host approval.'});
          room.waitingRoom=data.enabled===true;
        }
        else if(action==='transcribing'){
          room.transcribing=data.enabled===true;
          if(!room.transcribing)room.scoutNotes=null;
          finishTranscriptIfIdle(room);
        }
        else if(Boolean(room.recording)!==(data.enabled===true)){
          room.recording = data.enabled === true;
          if (room.recording) room.recordingStartedAt = Date.now();
          else if (room.recordingStartedAt) {
            room.recordingWindows ||= [];
            room.recordingWindows.push({startedAt:room.recordingStartedAt,endedAt:Date.now()});
            room.recordingStartedAt=null;
          }
          finishTranscriptIfIdle(room);
        }
        const current=roomState(room);
        broadcast(room,null,current);
        if(action==='recording' || action==='transcribing')return reply(res,200,{ok:true,room:current});
      }
    } else if (action === 'state') {
      const changedAudio=peer.state.audio!==(data.audio===true);
      if(peer.state.audio && data.audio!==true)finalizeTranscriptDrafts(peer);
      peer.state = Object.fromEntries(['audio','video','screen','hand'].map(key => [key,data[key] === true]));
      if(changedAudio&&!peer.state.audio)bot?.muted(peer);
      if(changedAudio&&bot?.consent(peer))broadcast(room,null,{type:'scout-state',value:bot.state(room)});
      broadcast(room,peer,{type:'state',id:peer.id,state:peer.state});
    } else if (action === 'chat' && typeof data.text === 'string' && data.text.trim() && data.text.length <= 4000) {
      const scout=data.scout===true;
      // Rooms without the participant service relay Scout via ordinary chat.
      // Display hints must not affect the sender, recap or action routing.
      shareEntry(room,'chat',100,{type:'chat',id:scout?'scout':peer.id,name:scout?'Scout':peer.name,text:data.text.trim(),at:Date.now(),
        ...(scout?{scout:true}:{}),...(scout&&data.literal===true?{literal:true}:{}),
        ...(!scout&&data.displayAsPrompt===true?{displayAsPrompt:true}:{})});
    } else if (action === 'speech') {
      const before=speechRequested(room), beforeTranscript=transcriptRequested(room);
      peer.wantsCaptions=data.captions===true;
      peer.wantsTranscript=data.transcript===true;
      const active=speechRequested(room);
      if(before && !active)finishTranscriptIfIdle(room);
      const current=roomState(room);
      if(before!==active || beforeTranscript!==current.transcriptRequested)broadcast(room,null,current);
      return reply(res,200,{ok:true,room:current});
    } else if (action === 'caption' && typeof data.text === 'string' && data.text.trim() && data.text.length <= 1000) {
      if(!peer.state.audio || (!room.transcribing && !speechRequested(room) && !bot?.consent(peer))){
        return reply(res,409,{error:'Unmute to share speech when captions or transcript are active.'});
      }
      const text=data.text.trim(),at=Date.now();
      if(captionEchoesRoom(peer, text, at))return reply(res,200,{ok:true});
      const caption={id:peer.id,name:peer.name,text,at};
      if(Array.isArray(data.timing) && data.timing.length>0 && data.timing.length<=text.length){
        let lastOffset=-1,lastAt=room.startedAt;
        const timing=[];
        for(const segment of data.timing){
          if(!Array.isArray(segment))break;
          const [offset,reportedAt]=segment;
          if(!Number.isSafeInteger(offset) || offset<=lastOffset || offset>=text.length ||
            (lastOffset<0 && offset!==0) || !Number.isSafeInteger(reportedAt))break;
          const segmentAt=Math.min(at,Math.max(lastAt,reportedAt));
          timing.push([offset,segmentAt]);
          lastOffset=offset;
          lastAt=segmentAt;
        }
        if(timing.length===data.timing.length)caption.timing=timing;
      }
      const interim=data.final===false;
      const hasUtterance=typeof data.utterance==='string' && roomKey.test(data.utterance);
      let utterance=hasUtterance ? data.utterance : peer.legacyUtterance || randomUUID();
      const revision=hasUtterance && Number.isSafeInteger(data.revision) && data.revision>0 ? data.revision : 0;
      let previous=peer.transcriptEntries?.get(utterance);
      const continued=!previous && captionContinuesPeer(peer, text, at);
      if(continued){
        previous=continued;
        utterance=continued.utterance || utterance;
        caption.correction=true;
      }
      if(previous && ((revision>0 && revision<previous.revision) ||
        (interim && previous.type==='caption')))return reply(res,200,{ok:true});
      if(hasUtterance || continued){
        caption.utterance=utterance;
        caption.revision=revision;
        caption.correction=!interim && (caption.correction===true || data.correction===true) &&
          Boolean(previous || peer.previewedUtterance===utterance);
        if(interim)peer.previewedUtterance=utterance;
      }
      if(!previous && !room.transcribing && !transcriptRequested(room)){
        const event={type:interim?'caption-interim':'caption',...caption,liveOnly:true};
        bot?.caption(peer,event,data);
        for(const viewer of room.values()){
          if(viewer.wantsCaptions)deliver(viewer,event);
        }
        return reply(res,200,{ok:true});
      }
      if(!hasUtterance)peer.legacyUtterance=interim ? utterance : null;
      const entry=previous || {transcriptId:randomUUID()};
      // Recognition sometimes revises a running utterance with only its trailing words.
      // Keep the already published text when a revision would drop words or timed rows.
      if(previous && ((caption.timing?.length || 1)<(previous.timing?.length || 1) ||
        text.split(/\s+/).length<previous.text.split(/\s+/).length)){
        caption.text=previous.text;
        caption.timing=previous.timing;
      }
      if(previous)caption.at=previous.at;
      Object.assign(entry,caption,{revision,type:interim?'caption-interim':'caption',revisedAt:at});
      if(hasUtterance)(peer.transcriptEntries ||= new Map()).set(data.utterance,entry);
      const consent=!interim && room.scoutNotes && data.scoutSession===room.scoutNotes;
      if(consent && !entry.scoutSession){
        entry.scoutSession=room.scoutNotes;
        entry.sequence=room.scoutSequence=(room.scoutSequence || 0)+1;
      }
      if(!previous){
        (peer.transcriptEntries ||= new Map()).set(utterance,entry);
        (room.transcript ||= []).push(entry);
      }
      if(interim)(peer.transcriptDrafts ||= new Set()).add(entry);
      else peer.transcriptDrafts?.delete(entry);
      broadcast(room,null,{...entry});
      bot?.caption(peer,entry,data);
    } else if (action === 'transcribe') {
      if(!apiKey)return reply(res,503,{error:'Meeting transcription is unavailable.'});
      if(!peer.state.audio || (!room.transcribing && !speechRequested(room) && !bot?.consent(peer))){
        return reply(res,409,{error:'Unmute to share speech when captions or transcript are active.'});
      }
      const now=Date.now();
      peer.transcribeWindow=peer.transcribeWindow?.filter(at=>now-at<60000) || [];
      if(peer.transcribing || peer.transcribeWindow.length>=60)return reply(res,429,{error:'Wait a moment before sending more speech.'});
      peer.transcribing=true;
      peer.transcribeWindow.push(now);
      try{
        const text=await transcribeMeetingAudio({apiKey,fetchImpl:transcribeFetch,audio:data.audio,mime:data.mime,language:data.language});
        return reply(res,200,{text});
      }catch(error){
        return reply(res,error.status || 502,{error:error.message || 'Could not transcribe that speech. Try again.'});
      }finally{peer.transcribing=false;}
    } else if (action === 'ask') {
      const now=Date.now();
      peer.askWindow=peer.askWindow?.filter(at=>now-at<60000) || [];
      if(peer.asking || peer.askWindow.length>=24)return reply(res,429,{error:'Wait a moment before asking another meeting question.'});
      peer.asking=true;
      peer.askWindow.push(now);
      try{
        if(askShared){
          const question=typeof data.question==='string'?data.question.trim():'';
          if(!question||question.length>4000)return reply(res,400,{error:'Ask a question of up to 4,000 characters.'});
          const history=meetingAskHistory(data.history);
          const entries=[...(room.transcript||[]),...(room.chat||[]).filter(e=>!e.scout&&!e.scoutPrompt)].sort((a,b)=>a.at-b.at);
          if(room.notes?.text)entries.push({name:'Shared notes',text:room.notes.text});
          const answer=meetingCalculation(question,history)??await askShared({question,history,entries,signal:AbortSignal.timeout(30000)});
          return answer?reply(res,200,{answer}):reply(res,503,{error:'Scout couldn’t answer. Try again.'});
        }
        const answer=await answerMeetingQuestion({
          apiKey,fetchImpl:transcribeFetch,model:askModel || 'gpt-4.1-mini',
          question:data.question,history:data.history,
          transcript:room.transcript || [],notes:room.notes?.text || '',chat:room.chat || []
        });
        return reply(res,200,{answer});
      }catch(error){
        return reply(res,error.status || 502,{error:error.message || 'Could not answer that meeting question. Try again.'});
      }finally{peer.asking=false;}
    } else if (action === 'notes' && typeof data.text === 'string' && data.text.length <= 12000) {
      const revision=room.notes?.revision || 0;
      if(data.revision!==revision)return reply(res,409,{error:'Meeting notes changed. Review the latest version before saving.'});
      room.notes={text:data.text,revision:revision+1};
      broadcast(room,null,{type:'notes',...room.notes});
      return reply(res,200,room.notes);
    } else if (action === 'signal') {
      const target = room.get(data.to);
      if (!target) return reply(res,410,{error:'Participant has left.'});
      if (!['offer','answer','ice'].includes(data.kind)) return reply(res,400,{error:'Unknown signal.'});
      deliver(target,{type:'signal',id:peer.id,kind:data.kind,value:data.value});
    } else return reply(res,400,{error:'Invalid meeting action.'});
    reply(res,200,{ok:true});
  }
  return async (req,res,path)=>{
    try{return await handleMeeting(req,res,path);}
    catch{if(!res.headersSent)reply(res,500,{error:'The meeting service could not save or load its materials. Try again.'});else res.end();}
  };
}

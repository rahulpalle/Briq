'use strict';
const byId = id => document.getElementById(id);
const meetingServiceOrigin=document.querySelector('meta[name="briq-meeting-origin"]')?.content || location.origin;
const [room,linkHostKey] = location.pathname==='/call.html' ? location.hash.slice(1).split('~') : [meetingLinks.fromPath(location)];
const storedHostKey=(()=>{try{return sessionStorage.getItem('briq.meetingHost.'+room) || undefined;}catch{return undefined;}})();
const hostKey=linkHostKey || (history.state?.room===room ? history.state.hostKey : undefined) || storedHostKey;
if(hostKey){
  history.replaceState({room,hostKey},'','#'+room);
  try{sessionStorage.setItem('briq.meetingHost.'+room,hostKey);}catch{}
}
const validRoom = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(room);
// Resolve the recipient's workspace session only on the workspace origin.
const meetingHost=location.hostname==='meet.briq.sh';
const directInvite=location.pathname==='/call.html' && document.querySelector('meta[name="briq-meeting-origin"]');
const resolvingInvite=window.top===window && validRoom && !hostKey && Boolean(meetingHost || directInvite);
if(resolvingInvite){
  const workspace=meetingHost ? 'https://www.briq.sh' : location.origin;
  location.replace(workspace+'/join/'+meetingLinks.encode(room));
}
let session, sharing, polling, generation = 0, hand = false, selectedPanel = '';
let transcriptionEnabled=false;
const peers = new Map();
// Keep departed participants in the host's total, but never count lobby tickets.
let hostAttendance;
const blockedPlayback = new Set();
const assets = new Map();
let roomInfo = {}, recording, waitingTicket;
let recordingStarted, recordingStopped, pendingRecording, savingRecording;
let recognition, captionTimer, latestCaption, captionWanted=false, captionPaused=false, captionRestartTimer, captionNotice='';
let captionStartupTimer, captionFallback, captionUsesTrack;
let captionsVisible=false;
let speechPreferences=Promise.resolve();
let pendingCaption, captionCommitTimer;
const captionSaves=new Set();
let savedNotes={text:'',revision:0}, notesConflict=false;
let transcriptEntries=[], meetingChatEntries=[], captionTranslator, captionTranslateKey='', speakingTimers=new Map();
let lastLocalCaption, recentRemoteCaptions=[];
const transcriptIndices=new Map();
const speakingMeters=new Map();
let speakingContext, speakingInterval;
let activeSpeakerTile;
let changingTranscription=false, addingTranscriptSummary=false;
let openaiCaptions=false;
let scoutCaptionConsent;
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const captionLanguages=[['en-US','English (US)'],['en-GB','English (UK)'],['es-ES','Spanish'],['fr-FR','French'],['de-DE','German'],['it-IT','Italian'],['pt-BR','Portuguese (Brazil)'],['hi-IN','Hindi'],['zh-CN','Chinese (Simplified)'],['ja-JP','Japanese'],['ko-KR','Korean'],['ar-SA','Arabic']];
const local = new MediaStream();
const preview = byId('preview');
const localVideo = byId('local-video');

const badge = document.createElement('span'); badge.className = 'badge'; preview.append(badge);
const say = message => {
  const inLobby=!byId('lobby').hidden;
  byId('status').textContent=inLobby?'':message;
  byId('join-status').textContent=inLobby?message:'';
  byId('join-status').hidden=!inLobby || !message;
};
let organizer=Boolean(hostKey);
// Avoid flashing the guest field before the workspace sends the display name.
let signedInParticipant=false;
if(window.parent!==window){
  try{signedInParticipant=Boolean(window.parent.briqIdentity?.id || window.parent.betaAccount?.id);}catch{}
}
function syncNameField(){
  const name=byId('name');
  const guest=!resolvingInvite && !organizer && !signedInParticipant;
  name.hidden=!guest || Boolean(session) || !waitingScreen.hidden;
  name.required=guest;
  name.readOnly=!guest;
  if(!guest && !name.value.trim()){
    name.value=organizer?'Host':'Participant';
    preview.querySelector('.initial').textContent=initials(name.value);
  }
}
function showJoinRole(){
  syncNameField();
  byId('join-title').textContent=organizer?'Ready to start?':'Ready to join?';
  byId('join-submit').textContent=organizer?'Start meeting':'Join now';
  byId('meeting-access').hidden=!organizer;
}
const glyphs = {
  ...iconPaths,
  speaker:'M3 9h4l5-4v14l-5-4H3zM16 8q4 4 0 8m3-11q7 7 0 14',
  fullscreen:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  invite:'M14 20v-2a5 5 0 0 0-5-5H7a5 5 0 0 0-5 5v2M12 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M19 8v8m-4-4h8',
  lobby:'M3 21h15M6 21V3l10 2v16m-4-8h1m5-6 3 3-3 3m-2-3h5',
  unlock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0m-4 7v3',
  lock:'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 4v3',
  record:'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0zM16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0z',
  audio:'M9 7a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 12a7 7 0 0 0 14 0m-7 7v3m-4 0h8',
  video:'M3 6h12v12H3zM15 9l6-3v12l-6-3',screen:'M2 4h20v14H2zM8 21h8m-4-3v3m0-7V7m-3 3 3-3 3 3',
  hand:'M8 13V6a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-12 5l-5-6a1.6 1.6 0 0 1 2-2l3 2',
  chat:'M21 11.5a9 9 0 0 1-13 8L3 21l1.3-5A9 9 0 1 1 21 11.5Z M8 11.5h.1m3.8 0h.1m3.8 0h.1',
  ask:'M12 3a7 7 0 0 1 7 7c0 4-3 6-7 9-4-3-7-5-7-9a7 7 0 0 1 7-7Zm0 4v4m0 3h.01',
  captions:'M3 5h18v14H3zM10 10H6v4h4m8-4h-4v4h4',
  check:'m5 12 4 4L19 6',
  transcript:'M3 5h18v14H3zM7 9h10M7 12h10M7 15h6',
  notes:'M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5',
  assets:'M3 7V5h7l2 2h9v12H3zM3 10h18',
  leave:iconPaths.hangup
};
function meetingIcon(key, slash=false) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  svg.setAttribute('viewBox','0 0 24 24'); svg.setAttribute('aria-hidden','true');
  const path = document.createElementNS(svg.namespaceURI,'path'); path.setAttribute('d',glyphs[key]); svg.append(path);
  if(slash){
    const line=document.createElementNS(svg.namespaceURI,'path');
    line.setAttribute('d','M3 3l18 18');
    line.setAttribute('class','device-slash');
    svg.append(line);
  }
  return svg;
}
function control(key,label,action,group) {
  const button = document.createElement('button'); button.type = 'button'; button.id = key==='lobby'?'lobby-mode':key;
  button.setAttribute('aria-label',label); button.title = label;
  button.append(meetingIcon(key,key==='audio' || key==='video'));
  button.onclick = async () => { button.disabled = true; try { await action(); } catch (e) { say(e.message); } finally { button.disabled = false; } };
  byId(group).append(button); return button;
}
function meetingApiUrl(action) {
  const direct=meetingServiceOrigin!==location.origin && /^(?:recording-file\/|assets(?:\/|$))/.test(action);
  return (direct?meetingServiceOrigin:'')+'/api/meetings/'+room+'/'+action;
}
async function meetingResponse(action,owner,{headers={},...options}={}) {
  const response = await fetch(meetingApiUrl(action),{
    cache:'no-store',...options,
    headers:{...headers,...(owner ? {'X-Participant':owner.id,Authorization:'Bearer ' + owner.token} : {})}
  });
  if (!response.ok) {
    const result=await response.json().catch(()=>({}));
    const fallback=response.status===413
      ? 'This recording is too large to save through the workspace.'
      : 'Meeting request failed.';
    throw Object.assign(Error(result.error || fallback),{status:response.status});
  }
  return response;
}
async function request(action,data,owner=session,options={}) {
  const response=await meetingResponse(action,owner,{
    method:data === undefined ? 'GET' : 'POST',headers:{'Content-Type':'application/json'},
    body:data === undefined ? undefined : JSON.stringify(data),...options
  });
  return response.json();
}
function localTrack(kind) { return local.getTracks().find(track => track.kind === kind); }
function state() { return {audio:!!localTrack('audio'),video:!!localTrack('video'),screen:!!sharing,hand}; }
function alignTileStatus(tile) {
  const video=tile.querySelector('video.on');
  const width=video?.clientWidth,height=video?.clientHeight;
  const videoWidth=video?.videoWidth,videoHeight=video?.videoHeight;
  const scale=width && height && videoWidth && videoHeight?Math.min(width/videoWidth,height/videoHeight):0;
  const x=scale?Math.max(0,(width-videoWidth*scale)/2):0;
  const y=scale?Math.max(0,(height-videoHeight*scale)/2):0;
  tile.style.setProperty('--picture-inset-x',x+'px');
  tile.style.setProperty('--picture-inset-y',y+'px');
}
const tileSizeObserver=new ResizeObserver(entries=>{
  for(const {target} of entries)alignTileStatus(target);
});
function observeMeetingTile(tile,video){
  tileSizeObserver.observe(tile);
  video.addEventListener('resize',()=>{
    alignTileStatus(tile);
    syncCompactPicture();
  });
}
function appearance(tile,name,flags) {
  tile.querySelector('.initial').textContent=initials(name.replace(/ \(you\)$/,''));
  tile.classList.toggle('presenting',!!flags.screen);
  tile.querySelector('video').classList.toggle('on',flags.video || flags.screen);
  alignTileStatus(tile);
  syncCompactPicture();
  tile.querySelector('.badge').textContent = name+(flags.screen ? ' · Presenting' : '');
  let indicators=tile.querySelector('.tile-indicators');
  if(!indicators){
    indicators=document.createElement('div');
    indicators.className='tile-indicators';
    for(const [kind,label] of [['audio','Microphone off'],['video','Camera off'],['hand','Hand raised']]){
      const mark=document.createElement('span');
      mark.dataset.indicator=kind;
      mark.title=label;
      mark.setAttribute('role','img');
      mark.setAttribute('aria-label',label);
      mark.append(meetingIcon(kind,kind!=='hand'));
      indicators.append(mark);
    }
    const status=document.createElement('div');
    status.className='tile-status';
    status.append(tile.querySelector('.badge'),indicators);
    tile.append(status);
  }
  indicators.querySelector('[data-indicator=audio]').hidden=flags.audio;
  indicators.querySelector('[data-indicator=video]').hidden=flags.video;
  indicators.querySelector('[data-indicator=hand]').hidden=!flags.hand;
}
function captionLanguage() {
  return byId('caption-language')?.value || localStorage.getItem('briq.captionLanguage') || navigator.language || 'en-US';
}
function localCaptionSpeaker() {
  return session?.name || byId('name')?.value.trim() || 'You';
}
function microphoneConstraints() {
  const id=byId('mics').value;
  const audio={echoCancellation:true,noiseSuppression:true,autoGainControl:true};
  if(id)audio.deviceId={exact:id};
  return audio;
}
function clearSpeaking(id,tile) {
  clearTimeout(speakingTimers.get(id));
  speakingTimers.delete(id);
  tile?.classList.remove('speaking');
}
function markSpeaking(id) {
  const member=peers.get(id);
  const self=id===session?.id;
  const tile=self ? preview : member?.tile;
  if(!tile || (self ? !localTrack('audio') : !member.state.audio))return;
  tile.classList.add('speaking');
  clearTimeout(speakingTimers.get(id));
  speakingTimers.set(id,setTimeout(()=>clearSpeaking(id,tile),650));
  // Keep the current speaker through brief overlaps and keep their tile visible during pauses.
  if(activeSpeakerTile!==tile && !activeSpeakerTile?.classList.contains('speaking')){
    activeSpeakerTile=tile;
    syncCompactPicture();
  }
}
function clearSpeakingMeter(id) {
  const meter=speakingMeters.get(id);
  if(!meter)return;
  meter.source.disconnect();
  meter.analyser.disconnect();
  speakingMeters.delete(id);
  if(!speakingMeters.size){
    clearInterval(speakingInterval);
    speakingInterval=null;
  }
}
function monitorSpeaking(id,track) {
  if(speakingMeters.get(id)?.track===track)return;
  clearSpeakingMeter(id);
  if(track?.readyState!=='live' || !speakingContext)return;
  const source=speakingContext.createMediaStreamSource(new MediaStream([track]));
  const analyser=speakingContext.createAnalyser();
  analyser.fftSize=512;
  source.connect(analyser);
  speakingMeters.set(id,{track,source,analyser,samples:new Float32Array(analyser.fftSize)});
  if(!speakingInterval)speakingInterval=setInterval(()=>{
    if(speakingContext?.state!=='running')return;
    const now=performance.now();
    for(const [speaker,meter] of speakingMeters){
      if(meter.track.muted || meter.track.readyState!=='live')continue;
      meter.analyser.getFloatTimeDomainData(meter.samples);
      const power=meter.samples.reduce((sum,sample)=>sum+sample*sample,0)/meter.samples.length;
      meter.sampledAt=now;
      meter.power=power;
      if(power>0.000225){
        meter.voiceAt=now;
        meter.voicePower=power;
        markSpeaking(speaker);
      }
    }
    const localMeter=speakingMeters.get(session?.id);
    if(localMeter?.sampledAt===now && localMeter.power>0.000036 &&
       localMeter.power>=remoteVoicePower(session.id,now,250)*0.16){
      localMeter.independentVoiceAt=now;
    }
  },100);
}
function remoteVoicePower(id,now,windowMs){
  let power=0;
  for(const [speaker,meter] of speakingMeters){
    if(speaker!==id && peers.get(speaker)?.state.audio && now-meter.voiceAt<windowMs){
      power=Math.max(power,meter.voicePower);
    }
  }
  return power;
}
function hearingRemoteSpeechWithoutLocalVoice(id,track,now){
  const localMeter=speakingMeters.get(id);
  if(localMeter?.track!==track || !(now-localMeter.sampledAt<350))return false;
  if(now-localMeter.independentVoiceAt<1100)return false;
  return remoteVoicePower(id,now,1700)>0;
}
function resumeSpeakingContext() {
  if(!window.AudioContext)return;
  try{speakingContext ||= new AudioContext();}
  catch{return;}
  if(speakingContext.state==='suspended')speakingContext.resume().catch(()=>{});
}
function fillCaptionLanguages() {
  const spoken=byId('caption-language'), translate=byId('caption-translate');
  if(!spoken || spoken.options.length)return;
  const preferred=localStorage.getItem('briq.captionLanguage') || navigator.language || 'en-US';
  for(const [value,label] of captionLanguages){
    spoken.append(new Option(label,value));
    if(value!=='en-US')translate.append(new Option(label,value));
  }
  spoken.value=[...spoken.options].some(option=>option.value===preferred)?preferred:'en-US';
  translate.value=localStorage.getItem('briq.captionTranslate') || '';
}
function people() {
  byId('people-button').dataset.count=peers.size+1;
  const names = session ? [[session.id,byId('name').value + ' (you)',state()], ...[...peers.values()].map(p => [p.id,p.name,p.state])] : [];
  byId('people').replaceChildren(...names.map(([id,name,flags]) => {
    const row = document.createElement('li'); const label=document.createElement('span');row.append(label);label.textContent = name + (flags.hand ? ' · Hand raised' : '') + (roomInfo.host === id ? ' · Host' : ' · Participant');
    if (roomInfo.host === session?.id && id !== session.id) {
      const remove = document.createElement('button');remove.type='button';remove.textContent='Remove';
      remove.setAttribute('aria-label','Remove ' + name);
      remove.onclick = async () => { if (await workspaceConfirm('Remove ' + name + ' from this meeting?', 'Remove')) request('remove',{id}).catch(e => say(e.message)); };
      if(flags.audio) {
        const mute=document.createElement('button');mute.type='button';mute.textContent='Mute';mute.setAttribute('aria-label','Mute '+name);
        mute.onclick=()=>request('mute',{id}).catch(e=>say(e.message));row.append(mute);
      }
      row.append(remove);
    }
    const tile=peers.get(id)?.tile;
    if(tile){
      const pin=document.createElement('button');
      pin.type='button';
      pin.setAttribute('aria-label','Pin '+name+' in your view');
      const update=()=>{
        pin.textContent=tile.classList.contains('pinned')?'Unpin':'Pin';
        pin.setAttribute('aria-pressed',String(tile.classList.contains('pinned')));
      };
      pin.onclick=()=>{tile.classList.toggle('pinned');update();syncCompactPicture();};
      update();
      row.append(pin);
    }
    return row;
  }));
  window.roomScout?.people();
}
async function syncState() {
  const owner=session;
  const flags = state();
  if (!flags.audio) {
    stopSharingCaptions();
    clearSpeaking(owner?.id,preview);
  }
  if(owner)monitorSpeaking(owner.id,localTrack('audio'));
  renderTranscriptControls();
  appearance(preview,session ? byId('name').value + ' (you)' : byId('name').value,flags);
  for (const key of Object.keys(flags)) byId(key).setAttribute('aria-pressed',String(flags[key]));
  byId('audio').title=flags.audio?'Mute microphone':'Unmute microphone';
  byId('video').title=flags.video?'Turn camera off':'Turn camera on';
  const raise=byId('hand');
  raise.title=flags.hand?'Lower hand':'Raise hand';
  raise.setAttribute('aria-label',raise.title);
  raise.textContent=raise.title;
  localVideo.srcObject = sharing ? new MediaStream([sharing]) : local.getTracks().length ? local : null;
  people();
  if(owner){
    await request('state',flags,owner);
    if(session===owner)maybeStartCaptions();
  }
}
async function refreshDevices() {
  if (!navigator.mediaDevices?.enumerateDevices) return;
  const list = await navigator.mediaDevices.enumerateDevices();
  for (const [id,kind] of [['mics','audioinput'],['cameras','videoinput'],['speakers','audiooutput']]) {
    const select = byId(id), selected = select.value;
    if(select.disabled)continue;
    select.replaceChildren(new Option(({mics:'Mic',speakers:'Speaker',cameras:'Camera'})[id],''));
    for (const item of list.filter(d => d.kind === kind && d.deviceId)) select.add(new Option(item.label || (kind+' ') + select.length,item.deviceId));
    if ([...select.options].some(option => option.value === selected)) select.value = selected;
  }
}
async function broadcastTrack(kind) {
  const track = kind === 'video' && sharing ? sharing : localTrack(kind) || null;
  await Promise.all([...peers.values()].map(p => p.senders[kind]?.replaceTrack(track)));
}
let rawCamera,effect,cameraVersion=0;
function clearCameraOutput(){
  cameraVersion++;
  const output=localTrack('video');
  if(output)local.removeTrack(output);
  effect?.stop();effect=null;
}
function stopCamera(){
  clearCameraOutput();
  rawCamera?.stop();rawCamera=null;
}
async function updateCamera(){
  clearCameraOutput();
  const source=rawCamera,version=cameraVersion,style=byId('background').value;
  const fail=()=>{
    if(version!==cameraVersion)return;
    stopCamera();
    say('Camera paused. Choose no background or try again.');
    broadcastTrack('video').then(syncState).catch(e=>say(e.message));
  };
  if(source && style){
    await broadcastTrack('video');
    try{
      const {replaceBackground}=await import('./camera-background.js');
      if(version!==cameraVersion)return;
      const processed=await replaceBackground(source,style,fail);
      if(version!==cameraVersion){processed.stop();return;}
      effect=processed;
    }catch{fail();return;}
  }
  if(source)local.addTrack(effect?.track || source);
  await broadcastTrack('video');await syncState();
}
async function toggleCamera(change,allowed=()=>true){
  if(rawCamera && !change)stopCamera();
  else{
    const id=byId('cameras').value,version=cameraVersion;
    const stream=await navigator.mediaDevices.getUserMedia({video:id?{deviceId:{exact:id}}:true});
    const track=stream.getVideoTracks()[0];
    if(version!==cameraVersion||!allowed()){track.stop();return;}
    stopCamera();rawCamera=track;
    track.onended=()=>{if(rawCamera===track)toggleCamera(false).catch(e=>say(e.message));};
  }
  await updateCamera();await refreshDevices();
}
async function toggleDevice(kind,change=false,allowed=()=>true) {
  if(kind==='video')return toggleCamera(change,allowed);
  const old = localTrack(kind);
  if (!old || change) {
    const media = navigator.mediaDevices;
    if (!media?.getUserMedia) throw Error('A secure browser connection is required for this device.');
    const select = byId(kind === 'audio' ? 'mics' : 'cameras'), before = generation;
    const chosen=kind==='audio' ? microphoneConstraints() : (select.value ? {deviceId:{exact:select.value}} : true);
    const stream = await media.getUserMedia({[kind]:chosen});
    if (generation !== before||!allowed()) { stream.getTracks().forEach(t => t.stop()); return; }
    const track = stream.getTracks()[0]; local.addTrack(track);
    track.onended = async () => { local.removeTrack(track); try { await broadcastTrack(kind); await syncState(); } catch(e) { say(e.message); } };
  }
  const resumeCaptions=kind==='audio' && old && (captionWanted || recognition) && !captionPaused;
  if(resumeCaptions)stopSharingCaptions();
  if (old) { local.removeTrack(old); old.stop(); }
  await broadcastTrack(kind); await syncState(); await refreshDevices();
  if(resumeCaptions && localTrack('audio')){
    captionPaused=false;
    maybeStartCaptions();
  }
}
async function toggleScreen(surface,allowed=()=>true,onStart) {
  if (sharing) { sharing.stop(); sharing = null; }
  else {
    if (!navigator.mediaDevices?.getDisplayMedia) throw Error('Screen sharing is unavailable in this browser.');
    const before = generation;
    const capture = await navigator.mediaDevices.getDisplayMedia({video:surface?{displaySurface:surface}:true});
    if (generation !== before || sharing || !allowed()) { capture.getTracks().forEach(t => t.stop()); return; }
    sharing = capture.getVideoTracks()[0];
    onStart?.(sharing);
    sharing.onended = () => { if (sharing) toggleScreen().catch(e => say(e.message)); };
  }
  const present=document.querySelector('.ms-preview .ms-present');
  if(present)present.textContent=sharing?'Stop presenting':'Present…';
  await broadcastTrack('video'); await syncState();
}
function updateSpeechPreferences() {
  const owner=session;
  if(!owner)return;
  const preferences={captions:captionsVisible,transcript:transcriptionEnabled};
  speechPreferences=speechPreferences.then(async()=>{
    if(session!==owner)return;
    const result=await request('speech',preferences,owner);
    if(session===owner && result.room && transcriptionEnabled===preferences.transcript &&
      captionsVisible===preferences.captions)roomControls(result.room);
  }).catch(error=>{
    if(session===owner)say(error.message);
  });
}
function panel(which) {
  selectedPanel = selectedPanel === which ? '' : which;
  if(document.body.classList.contains('meeting-compact'))notifyCompactPanel();
  byId('end-meeting').hidden=selectedPanel!=='people' || !session || roomInfo.host!==session.id;
  byId('side').hidden = !selectedPanel;
  byId('side').dataset.panel=selectedPanel;
  byId('people-button').setAttribute('aria-expanded',String(selectedPanel==='people'));
  byId('side-title').textContent = {settings:'Settings',chat:'Meeting chat',people:'Participants',transcript:'Transcript',notes:'Meeting notes',assets:'Assets'}[selectedPanel] || '';
  byId('meeting-conversation-tabs').hidden=!['transcript','chat'].includes(selectedPanel);
  for(const name of ['transcript','chat']){
    const tab=byId('meeting-'+name+'-tab'), active=selectedPanel===name;
    tab.setAttribute('aria-selected',String(active));
    tab.tabIndex=active?0:-1;
  }
  for (const name of ['chat','people','transcript','notes','assets','settings']) {
    byId(name).hidden = selectedPanel !== name;
    if(name!=='transcript')byId(name+'-button').setAttribute('aria-pressed',String(selectedPanel === name));
  }
  if(selectedPanel!=='chat')stopChatDictation();
  if(selectedPanel==='chat'){
    byId('chat-button').removeAttribute('data-unread');
    const messages=byId('messages');
    messages.scrollTop=messages.scrollHeight;
  }
  if(selectedPanel==='transcript'){
    renderTranscriptControls();
  }
}

const chatTime = new Intl.DateTimeFormat('en-US',{hour:'numeric',minute:'2-digit',hour12:true});
const logTime = new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit',second:'2-digit'});
const meetingLogPause=5*60*1000;
function transcriptLineVisible(entry) {
  const query=byId('transcript-search')?.value.trim().toLowerCase() || '';
  const speaker=byId('transcript-speaker')?.value || '';
  const haystack=(entry.name+' '+entry.text+' '+(entry.translated || '')).toLowerCase();
  return (!speaker || entry.name===speaker) && (!query || haystack.includes(query));
}
function transcriptSecond(at) {
  const start=session?.startedAt || transcriptEntries[0]?.at || at;
  return Math.max(0,Math.floor((at-start)/1000));
}
function transcriptLineNode(entry, continuation, interim=false) {
  const line=document.createElement('li');
  const at=new Date(entry.at || Date.now());
  const seconds=transcriptSecond(at.getTime());
  const timestamp=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
  const time=document.createElement('time'),text=document.createElement('div');
  time.className='transcript-time';
  time.dateTime=at.toISOString();
  time.textContent=timestamp;
  time.title=logTime.format(at);
  text.className='transcript-text';
  const button=document.createElement('button');
  button.type='button';
  button.className='transcript-line';
  const scout=entry.scout===true || entry.id==='scout';
  if(scout)scoutMath.show(button,entry.text);
  else button.textContent=entry.text;
  button.setAttribute('aria-label',entry.name+', '+timestamp+': '+(scout?scoutMath.speech(entry.text):entry.text));
  button.title=roomInfo.recordingStartedAt && entry.at ? 'Copy line · '+Math.max(0,Math.round((entry.at-roomInfo.recordingStartedAt)/1000))+'s into the recording' : 'Copy line';
  button.onclick=()=>copyTranscriptText(entry.name+': '+entry.text);
  text.append(button);
  if(entry.translated){
    const translated=document.createElement('small');
    translated.className='transcript-translation';
    translated.textContent=entry.translated;
    text.append(translated);
  }
  if(continuation)line.classList.add('transcript-continuation');
  else{
    const speaker=document.createElement('strong');
    speaker.className='transcript-speaker';
    speaker.textContent=entry.name;
    line.append(speaker);
  }
  line.append(text,time);
  if(interim)line.classList.add('transcript-interim');
  if(!interim && byId('transcript-search')?.value.trim())line.classList.add('transcript-match');
  line.dataset.speaker=entry.name;
  return line;
}
function visibleTranscriptText() {
  return transcriptEntries.filter(transcriptLineVisible).sort((a,b)=>a.at-b.at).map(entry=>{
    const translated=entry.translated ? ' ('+entry.translated+')' : '';
    return '['+new Date(entry.at).toISOString()+'] '+entry.name+': '+entry.text+translated;
  }).join('\n');
}
async function copyTranscriptText(text) {
  try{await navigator.clipboard.writeText(text);say('Transcript copied.');}
  catch{workspacePrompt('Copy transcript',text);}
}
function refreshSpeakerFilter() {
  const select=byId('transcript-speaker');
  if(!select)return;
  const current=select.value;
  const names=[...new Set(transcriptEntries.map(entry=>entry.name))];
  select.replaceChildren(new Option('Everyone',''),...names.map(name=>new Option(name,name)));
  select.value=names.includes(current)?current:'';
}
function renderTranscriptLists() {
  const lines=byId('transcript-lines');
  const scroll=lines.scrollTop;
  const follow=lines.scrollHeight-scroll-lines.clientHeight<=44;
  let previousSpeaker,previousAt;
  function addLine(entry,interim=false){
    const gap=entry.at-previousAt>=meetingLogPause;
    previousAt=entry.at;
    const speaker=entry.id || entry.name;
    const line=transcriptLineNode(entry,previousSpeaker===speaker,interim);
    previousSpeaker=speaker;
    if(gap){
      const marker=document.createElement('time');
      const at=new Date(entry.at);
      marker.className='transcript-gap';
      marker.dateTime=at.toISOString();
      marker.textContent=chatTime.format(at);
      line.prepend(marker);
    }
    return line;
  }
  const entries=[];
  for(const entry of transcriptEntries){
    if(transcriptLineVisible(entry))entries.push(...transcriptRows(entry));
  }
  const rows=entries.sort((a,b)=>a.at-b.at).map(entry=>addLine(entry,entry.type==='caption-interim'));
  lines.replaceChildren(...rows);
  refreshSpeakerFilter();
  renderTranscriptEmpty();
  lines.scrollTop=follow ? lines.scrollHeight : scroll;
}
async function translateEntry(entry) {
  const target=byId('caption-translate')?.value;
  if(!target || !entry?.text)return;
  const source=(captionLanguage() || 'en').split('-')[0];
  const dest=target.split('-')[0];
  if(source===dest)return;
  try{
    if(window.Translator?.create){
      const key=source+'>'+dest;
      if(!captionTranslator || captionTranslateKey!==key){
        captionTranslator=await Translator.create({sourceLanguage:source,targetLanguage:dest});
        captionTranslateKey=key;
      }
      entry.translated=await captionTranslator.translate(entry.text);
      renderTranscriptLists();
    }
  }catch{}
}
function renderMeetingScoutText(line,button,source,literal) {
  button.dataset.source=source;
  scoutMath.show(button,source,undefined,{literal});
  button.setAttribute('aria-label','Scout, '+line.dataset.time+': '+(literal?source:scoutMath.speech(source)));
  line.querySelector(':scope > .scout-work-toggle')?.remove();
  scoutMath.work(button,line);
}
function rememberMeetingMessage(entry){
  meetingChatEntries.push(entry);
  if(meetingChatEntries.length>100)meetingChatEntries.shift();
  publishMeetingScoutContext();
}
function appendMeetingEntry(entry, live=false) {
  if(window.roomScout&&entry.messageId&&meetingChatEntries.some(e=>e.messageId===entry.messageId)){
    if(entry.draft)window.roomScout.updateDraft(entry);
    return;
  }
  const chat=entry.type==='chat', log=byId(chat?'messages':'transcript-lines');
  if(chat){
    const line=document.createElement('li'), speaker=document.createElement('strong'), time=document.createElement('time');
    const scout=entry.scout===true || entry.id==='scout';
    if(session && entry.id===session.id && !scout)line.classList.add('own-message');
    if(scout)line.classList.add('scout-reply');
    const at=new Date(entry.at);
    const thinking=log.querySelector('.scout-thinking');
    thinking?.remove();
    const previous=log.lastElementChild;
    // A code fence, table or equation may straddle transport entries. Only
    // join contiguous parts of the same answer. Keep the raw events for sync.
    if(scout && entry.answerId && previous?.dataset.answerId===entry.answerId){
      const original=previous.querySelector(':scope > button[data-source]');
      if(original && original.dataset.source.length===entry.offset){
        const follow=log.scrollHeight-log.scrollTop-log.clientHeight<44;
        renderMeetingScoutText(previous,original,original.dataset.source+entry.text,entry.literal);
        if(thinking)log.append(thinking);
        if(follow)log.scrollTop=log.scrollHeight;
        rememberMeetingMessage(entry);
        return;
      }
    }
    if(scout && entry.answerId && entry.offset===0)line.dataset.answerId=entry.answerId;
    line.dataset.sender=scout?'scout':entry.id;
    line.dataset.at=String(at.getTime());
    if(previous && at.getTime()-Number(previous.dataset.at)>=meetingLogPause){
      line.classList.add('chat-break');
    }else if(previous && previous.dataset.sender===line.dataset.sender){
      line.classList.add('chat-continuation');
    }
    time.dateTime=at.toISOString();
    time.textContent=chatTime.format(at);
    line.dataset.time=time.textContent;
    speaker.textContent=scout?'Scout':entry.name;
    const text=document.createElement('button');
    text.type='button';
    if(!scout){
      if(entry.displayAsPrompt||entry.scoutPrompt||meetingScoutParts(entry.text)){
        text.dataset.source=entry.text;
        scoutMath.prompt(text,entry.text);
      }else text.textContent=entry.text;
      text.setAttribute('aria-label',entry.name+', '+time.textContent+': '+entry.text);
    }
    // Consecutive messages share the first row's header. Keep each export timestamp intact.
    function revealTime(show){
      let first=line;
      while(first.previousElementSibling && first.classList.contains('chat-continuation')){
        first=first.previousElementSibling;
      }
      const stamp=first.querySelector('time');
      stamp.textContent=show ? line.dataset.time : first.dataset.time;
      stamp.classList.toggle('show-time',show);
    }
    let tapped=false;
    line.onpointerenter=e=>{if(e.pointerType==='mouse')revealTime(true);};
    line.onpointerleave=e=>{if(e.pointerType==='mouse')revealTime(false);};
    text.onfocus=()=>{if(text.matches(':focus-visible'))revealTime(true);};
    text.onclick=e=>{
      if(e.pointerType!=='mouse'){
        tapped=!tapped;
        revealTime(tapped);
      }
    };
    text.onblur=()=>{tapped=false;revealTime(false);};
    line.append(speaker,time);
    if(scout&&entry.worklog)line.append(scoutTimeline.view(entry.worklog));
    line.append(text);
    if(scout)renderMeetingScoutText(line,text,entry.text,entry.literal);
    if(scout&&entry.report)window.roomScout?.renderReport(line,entry.report,entry.messageId||entry.at);
    const atBottom=log.scrollHeight-log.scrollTop-log.clientHeight<44;
    if(scout&&entry.draft&&window.roomScout)window.roomScout.renderDraft(entry,live);
    else log.append(line);
    if(thinking)log.append(thinking);
    if(log.childElementCount>100)log.firstElementChild.remove();
    if(atBottom)log.scrollTop=log.scrollHeight;
    byId('export-chat').hidden=false;
    rememberMeetingMessage(entry);
  } else {
    if(!entry.liveOnly){
      const key=entry.transcriptId || 'draft:'+entry.id;
      const index=transcriptIndices.get(key);
      if(index===undefined){
        if(entry.transcriptId || entry.type==='caption-interim')transcriptIndices.set(key,transcriptEntries.length);
        transcriptEntries.push(entry);
      }else{
        const previous=transcriptEntries[index];
        if((entry.revision || 0)<(previous.revision || 0) ||
          (entry.type==='caption-interim' && previous.type==='caption'))return;
        if(!entry.transcriptId && entry.type==='caption')transcriptIndices.delete(key);
        transcriptEntries[index]=entry;
      }
      if(live)renderTranscriptLists();
      byId('export-transcript').hidden=false;
      if(entry.type==='caption')translateEntry(entry);
      publishMeetingScoutContext();
    }
  }
  if(!live)return;
  if(chat){
    if(selectedPanel!=='chat' && entry.id!==session?.id)byId('chat-button').dataset.unread='';
    return;
  }
  if(entry.transcriptOnly || (entry.id===session?.id && (entry.utterance || entry.type==='caption-interim')))return;
  if(!entry.correction)markSpeaking(entry.id);
  showLiveCaption(entry,entry.translated || entry.text);
}

function showLiveCaption(entry,text=entry.text){
  const sameUtterance=entry.utterance && latestCaption?.id===entry.id && latestCaption.utterance===entry.utterance;
  if(entry.correction && !sameUtterance)return;
  if(sameUtterance && entry.revision<latestCaption.revision)return;
  latestCaption={id:entry.id,utterance:entry.utterance,revision:entry.revision,name:entry.name,text};
  renderLiveCaption();
  clearTimeout(captionTimer);
  captionTimer=setTimeout(()=>{
    latestCaption=undefined;
    renderLiveCaption();
  },6500);
}

function renderLiveCaption() {
  byId('caption-speaker').textContent=latestCaption?.name || '';
  const words=byId('caption-words');
  if(latestCaption?.scout===true || latestCaption?.id==='scout')scoutMath.show(words,latestCaption.text);
  else words.textContent=latestCaption?.text || '';
  byId('live-caption').hidden=!latestCaption || !captionsVisible;
}

function renderTranscriptEmpty() {
  const empty=byId('transcript-empty');
  if(empty)empty.hidden=byId('transcript-lines').childElementCount>0;
}

function meetingNeedsSpeech() {
  return Boolean(roomInfo.transcribing || roomInfo.speechRequested || window.roomScout?.sharing());
}
function transcriptionSelected() {
  return transcriptionEnabled || Boolean(session && roomInfo.host===session.id && roomInfo.transcribing);
}
function captionsAvailable() {
  return Boolean(openaiCaptions || SpeechRecognition);
}
function renderTranscriptControls() {
  const share=byId('transcription-share');
  const sharingCaptions=Boolean(recognition || captionWanted);
  share.disabled=!meetingNeedsSpeech() || !captionsAvailable() || !localTrack('audio');
  share.setAttribute('aria-pressed',String(sharingCaptions));
  share.textContent=sharingCaptions?'Stop sharing my captions':'Share my captions';
  const transcribing=Boolean(roomInfo.transcribing || roomInfo.transcriptRequested);
  const indicator=byId('transcript-indicator');
  indicator.textContent=roomInfo.scoutNotes?'Transcribing · Scout notes':'Transcribing';
  indicator.hidden=!transcribing;
  transcriptButton.setAttribute('aria-pressed',String(transcriptionSelected()));
  if(transcribing)transcriptButton.setAttribute('aria-describedby',indicator.id);
  else transcriptButton.removeAttribute('aria-describedby');
  byId('typed-caption').hidden=!meetingNeedsSpeech() || !localTrack('audio');
  if(roomInfo.scoutNotes && !recognition)share.textContent='Share captions with meeting and Scout';
  byId('transcription-feedback').textContent=!meetingNeedsSpeech()?'Turn on captions or transcription to start listening.':

    !captionsAvailable()?'This browser can show shared captions. Type a caption if speech recognition is unavailable.':
    !localTrack('audio')?'Turn on your microphone to see your speech in the transcript.':
    sharingCaptions?'Listening for speech…':
    captionNotice || 'Click Share my captions to start live transcription.';
  syncCaptionButton();
  renderLiveCaption();
  renderTranscriptEmpty();
}

function captionErrorMessage(error) {
  if(error==='not-allowed' || error==='service-not-allowed')return 'Microphone access is needed for live transcription.';
  if(error==='audio-capture')return 'The microphone could not be used for live transcription.';
  if(error==='network')return 'Speech recognition could not reach the browser speech service. Check your connection and try again.';
  return 'Speech recognition stopped. Check microphone permissions and try again.';
}

function timedCaption(text, previous, at, segmenter, startedAt) {
  const words=segmenter ? Array.from(segmenter.segment(text)).filter(part=>part.isWordLike) :
    Array.from(text.matchAll(/\S+/g),match=>({segment:match[0],index:match.index}));
  const timing=[];
  if(!words.length)return {text,at,timing:[[0,at]]};
  const wordTimes=[];
  let lastSecond;
  // Interim recognition can revise words that were already reported.
  for(const [index,word] of words.entries()){
    const wordAt=previous?.wordTimes?.[index] ?? at;
    wordTimes.push(wordAt);
    const second=Math.floor((wordAt-startedAt)/1000);
    if(second!==lastSecond){
      timing.push([index===0 ? 0 : word.index,wordAt]);
      lastSecond=second;
    }
  }
  return {text,wordTimes,timing,at:timing[0][1]};
}
function rememberRemoteCaption(entry) {
  if(!session || !entry?.text || entry.id===session.id)return;
  recentRemoteCaptions.push({text:entry.text,at:Date.now()});
  const cutoff=Date.now()-4000;
  recentRemoteCaptions=recentRemoteCaptions.filter(item=>item.at>=cutoff);
}
function captionEchoesRemote(text) {
  const spoken=String(text || '').trim();
  if(!spoken)return false;
  const now=Date.now();
  return recentRemoteCaptions.some(item=>{
    const delay=now-item.at;
    if(delay<0 || delay>2500)return false;
    if(captionPhraseContains(item.text, spoken) && spoken.toLowerCase()!==item.text.toLowerCase())return true;
    return delay>=250 && captionWords(spoken).join(' ')===captionWords(item.text).join(' ');
  });
}
function continueLocalCaption(caption) {
  if(!caption?.text || !lastLocalCaption?.text)return caption;
  if(Date.now()-(lastLocalCaption.sharedAt || 0)>2500)return caption;
  const before=lastLocalCaption.text, next=caption.text;
  const related=captionPhraseContinues(before, next) || captionPhraseContains(before, next) || captionPhraseContains(next, before);
  if(!related)return caption;
  const keepPrevious=captionWords(next).length<captionWords(before).length;
  return {
    ...caption,
    text:keepPrevious?before:next,
    timing:keepPrevious?lastLocalCaption.timing:caption.timing,
    utterance:lastLocalCaption.utterance || caption.utterance,
    revision:Math.max(caption.revision || 0, (lastLocalCaption.revision || 0)+1),
    correction:true
  };
}
function commitMeetingCaption(caption, owner=session, scoutSession=scoutCaptionConsent) {
  pendingCaption=null;
  clearTimeout(captionCommitTimer);
  captionCommitTimer=null;
  if(!caption || !owner || !meetingNeedsSpeech())return;
  if(captionEchoesRemote(caption.text))return;
  caption=continueLocalCaption(caption);
  const correction=Boolean(caption.correction || (caption.utterance && lastLocalCaption?.utterance===caption.utterance));
  const {text,timing,utterance,revision}=caption;
  lastLocalCaption={...caption,correction,sharedAt:Date.now()};
  showLiveCaption({...caption,id:owner.id,name:owner.name || localCaptionSpeaker(),correction});
  if(!correction)markSpeaking(owner.id);
  const save=request('caption',{text,timing,utterance,revision,correction,scoutSession,participant:window.roomScout?.sharing()},owner,
    {signal:AbortSignal.timeout(5000)}).catch(error=>{
      if(session===owner && error.status!==409)say(error.message);
    }).finally(()=>captionSaves.delete(save));
  captionSaves.add(save);
}
async function flushMeetingCaptions(){
  await recognition?.flush?.();
  if(pendingCaption)commitMeetingCaption(pendingCaption);
  await Promise.all(captionSaves);
}
function previewMeetingCaption(caption, owner) {
  if(captionEchoesRemote(caption.text))return;
  caption=continueLocalCaption(caption);
  pendingCaption=caption;
  lastLocalCaption={...caption,sharedAt:Date.now()};
  showLiveCaption({...caption,id:owner.id,name:owner.name});
  markSpeaking(owner.id);
  clearTimeout(captionCommitTimer);
}
function stopSharingCaptions() {
  if(pendingCaption)commitMeetingCaption(pendingCaption);
  captionWanted=false;
  clearTimeout(captionRestartTimer);
  clearTimeout(captionStartupTimer);
  captionRestartTimer=null;
  clearTimeout(captionCommitTimer);
  captionCommitTimer=null;
  const active=recognition;
  recognition=null;
  active?.abort();
}

async function serverCaptionsAvailable(owner) {
  if(!window.createOpenAICaptionCapture)return false;
  try{
    const result=await request('transcribe',undefined,owner,{signal:AbortSignal.timeout(3000)});
    return result.available===true;
  }catch{return false;}
}

async function blobBase64(blob) {
  const bytes=new Uint8Array(await blob.arrayBuffer());
  let binary='';
  for(let index=0;index<bytes.length;index+=0x8000)binary+=String.fromCharCode(...bytes.subarray(index,index+0x8000));
  return btoa(binary);
}

function startOpenAICaptions() {
  if(recognition || !captionWanted)return;
  const owner=session, track=localTrack('audio'), scoutSession=scoutCaptionConsent;
  if(!owner || !meetingNeedsSpeech() || !track || !window.createOpenAICaptionCapture){
    captionWanted=false;
    return;
  }
  const language=(captionLanguage() || 'en').split('-')[0];
  const segmenter=Intl.Segmenter && new Intl.Segmenter(captionLanguage(),{granularity:'word'});
  let utterance=crypto.randomUUID(), revision=0, currentCaption;
  const capture=createOpenAICaptionCapture({
    track,
    transcribe:async blob=>{
      const audio=await blobBase64(blob);
      if(session!==owner || recognition!==capture || localTrack('audio')!==track || !meetingNeedsSpeech())return '';
      const result=await request('transcribe',{audio,mime:blob.type,language},owner,{signal:AbortSignal.timeout(25000)});
      return result.text || '';
    },
    onText:(text,final)=>{
      if(session!==owner || recognition!==capture || !meetingNeedsSpeech() || localTrack('audio')!==track)return;
      if(!text && final)text=currentCaption?.text;
      if(!text)return;
      const at=Math.floor(owner.serverNow+performance.now()-owner.joinedAt);
      const caption={
        ...timedCaption(text,currentCaption,at,segmenter,owner.startedAt),
        utterance, revision:++revision, correction:final && Boolean(currentCaption)
      };
      currentCaption=caption;
      if(final){
        commitMeetingCaption(caption,owner,scoutSession);
        utterance=crypto.randomUUID();
        revision=0;
        currentCaption=undefined;
      }else{
        previewMeetingCaption(caption,owner);
        request('caption',{text,timing:caption.timing,utterance:caption.utterance,revision:caption.revision,final:false,participant:window.roomScout?.sharing()},owner).catch(()=>{});
      }
    },
    onError:error=>{
      if(recognition!==capture)return;
      noteCaptionProblem(error.message || 'Could not transcribe meeting speech. Try again.');
    }
  });
  recognition=capture;
  captionUsesTrack=true;
  try{capture.start();}
  catch(error){
    recognition=null;
    capture.abort();
    throw error;
  }
  captionNotice='';
  renderTranscriptControls();
}

function noteCaptionProblem(message) {
  captionPaused=true;
  if(window.roomScout?.sharing())request('participant',{op:'consent',enabled:false,id:window.roomScout.sharing()}).catch(()=>{});
  captionNotice=message;
  stopSharingCaptions();
  renderTranscriptControls();
}

function startCaptionSharing() {
  if(recognition || !captionWanted)return;
  if(!session || !meetingNeedsSpeech() || !localTrack('audio') || !captionsAvailable()){
    captionWanted=false;
    return;
  }
  if(openaiCaptions)return startOpenAICaptions();
  const owner=session, recognizer=new SpeechRecognition(),scoutSession=scoutCaptionConsent;
  const track=localTrack('audio');
  const selectedMicrophone=Boolean(byId('mics').value);
  const alternate=captionFallback?.track===track;
  const useTrack=peers.size>0 || (alternate ? captionFallback.useTrack : selectedMicrophone);
  recognizer.continuous=true;
  recognizer.interimResults=true;
  recognizer.lang=captionLanguage();
  const segmenter=Intl.Segmenter && new Intl.Segmenter(recognizer.lang,{granularity:'word'});
  let audioStarted=false, soundStarted=false, receivedSpeech=false, partial, partialIndex, fallback, fallbackIndex, lastInterim=-Infinity;
  recognizer.onaudiostart=()=>{
    if(recognition!==recognizer)return;
    audioStarted=true;
    if(!soundStarted)clearTimeout(captionStartupTimer);
  };
  function retryCaptionInput(){
    if(alternate || selectedMicrophone || (peers.size && useTrack) || recognition!==recognizer || session!==owner || localTrack('audio')!==track)return false;
    captionFallback={track,useTrack:!useTrack};
    clearTimeout(captionStartupTimer);
    recognition=null;
    try{recognizer.abort();}catch{}
    try{startCaptionSharing();}
    catch(error){noteCaptionProblem(error.message);}
    return true;
  }
  recognizer.onsoundstart=()=>{
    if(recognition!==recognizer || alternate || selectedMicrophone || receivedSpeech || soundStarted)return;
    soundStarted=true;
    audioStarted=true;
    clearTimeout(captionStartupTimer);
    captionStartupTimer=setTimeout(retryCaptionInput,2500);
  };
  recognizer.onresult=event=>{
    if(session!==owner || recognition!==recognizer || !meetingNeedsSpeech() || !localTrack('audio'))return;
    receivedSpeech=true;
    clearTimeout(captionStartupTimer);
    const now=performance.now();
    const at=Math.floor(owner.serverNow+now-owner.joinedAt);
    const remoteOnly=hearingRemoteSpeechWithoutLocalVoice(owner.id,track,now);
    if(fallback && fallbackIndex>=event.results.length)fallback=undefined;
    for(let index=event.resultIndex;index<event.results.length;index++){
      const result=event.results[index];
      const text=String(result[0]?.transcript || '').replace(/\s+/g,' ').trim().slice(0,1000).trim();
      if(!text)continue;
      if(fallback && index===fallbackIndex && text!==fallback.text &&
        !text.startsWith(fallback.text) && !fallback.text.startsWith(text))fallback=undefined;
      // A late revision at the same result index still belongs to the saved draft.
      const earlier=index===partialIndex && partial ? partial :
        (index===fallbackIndex ? fallback : undefined);
      if(remoteOnly){
        // Keep the accepted local words when a delayed result adds remote audio.
        if(result.isFinal && earlier && earlier===partial){
          partial=undefined;
          commitMeetingCaption(earlier,owner,scoutSession);
        }
        continue;
      }
      const caption={
        ...timedCaption(text,earlier,at,segmenter,owner.startedAt),
        utterance:earlier?.utterance || crypto.randomUUID(),
        revision:(earlier?.revision || 0)+1,
        correction:result.isFinal && Boolean(earlier)
      };
      if(result.isFinal){
        if(index===fallbackIndex)fallback=undefined;
        partial=undefined;
        commitMeetingCaption(caption,owner,scoutSession);
      }else{
        partial=caption;
        partialIndex=index;
        previewMeetingCaption(caption,owner);
        if(!earlier || at-lastInterim>=150){
          lastInterim=at;
          request('caption',{text,timing:caption.timing,utterance:caption.utterance,revision:caption.revision,final:false,participant:window.roomScout?.sharing()},owner).catch(()=>{});
        }
      }
    }
  };
  recognizer.onspeechend=()=>{
    if(recognition!==recognizer || !pendingCaption)return;
    clearTimeout(captionCommitTimer);
    captionCommitTimer=setTimeout(()=>{
      if(recognition!==recognizer || !pendingCaption)return;
      fallback={...pendingCaption,revision:pendingCaption.revision+1};
      fallbackIndex=partialIndex;
      partial=undefined;
      commitMeetingCaption(fallback,owner,scoutSession);
    },1200);
  };
  recognizer.onerror=event=>{
    if(recognition!==recognizer)return;
    if(['no-speech','audio-capture','network','service-not-allowed','language-not-supported'].includes(event.error) &&
      retryCaptionInput())return;
    if(event.error==='no-speech' || event.error==='aborted')return;
    noteCaptionProblem(captionErrorMessage(event.error));
  };
  recognizer.onend=()=>{
    if(recognition!==recognizer)return;
    if(!receivedSpeech && retryCaptionInput())return;
    clearTimeout(captionStartupTimer);
    if(pendingCaption)commitMeetingCaption(pendingCaption, owner, scoutSession);
    recognition=null;
    if(captionWanted && session===owner && meetingNeedsSpeech() && localTrack('audio')){
      clearTimeout(captionRestartTimer);
      captionRestartTimer=setTimeout(()=>{
        try{startCaptionSharing();}
        catch(error){
          noteCaptionProblem(error.message || 'Click Share my captions to start live transcription.');
        }
      },250);
      return;
    }
    renderTranscriptControls();
  };
  recognition=recognizer;
  captionUsesTrack=useTrack;
  try{
    if(useTrack)recognizer.start(track);
    else recognizer.start();
  }catch(error){
    if(retryCaptionInput())return;
    recognition=null;
    throw error;
  }
  if(!alternate && !audioStarted && !selectedMicrophone && recognition===recognizer){
    captionStartupTimer=setTimeout(retryCaptionInput,1500);
  }
  captionNotice='';
  renderTranscriptControls();
}

async function addSummaryToNotes() {
  if(!session || addingTranscriptSummary)return;
  addingTranscriptSummary=true;
  try{
    let summary=summarizeMeetingTranscript(transcriptEntries,savedNotes.text);
    try{
      const models=await (await fetch('/api/assistant/models',{cache:'no-store'})).json();
      const model=models.models?.[0];
      if(model && transcriptEntries.length){
        const response=await fetch('/api/assistant',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({
          model,context:'',messages:[{role:'user',content:('Summarize this meeting transcript with Decisions and Action items.\n'+meetingTranscriptText(transcriptEntries)).slice(0,11000)}]
        })});
        const result=await response.json().catch(()=>({}));
        if(response.ok && (result.reply || result.text || result.message))summary=String(result.reply || result.text || result.message).slice(0,4000);
      }
    }catch{}
    const next=(savedNotes.text?savedNotes.text.trim()+'\n\n':'')+summary;
    byId('notes-text').value=next.slice(0,12000);
    updateNotesActions();
    await saveMeetingNotes(session);
    if(selectedPanel!=='notes')panel('notes');
    say('Meeting summary added to notes.');
  }catch(error){say(error.message);}
  finally{addingTranscriptSummary=false;}
}
function maybeStartCaptions() {
  if(captionPaused || captionWanted || recognition)return;
  if(roomInfo.scoutNotes && scoutCaptionConsent!==roomInfo.scoutNotes)return;
  if(!session || !meetingNeedsSpeech() || !localTrack('audio') || !captionsAvailable())return;
  captionWanted=true;
  try{startCaptionSharing();}
  catch(error){
    captionWanted=false;
    captionNotice=error.message || 'Click Share my captions to start live transcription.';
    renderTranscriptControls();
  }
}

function toggleCaptionSharing() {
  if(recognition || captionWanted){
    captionPaused=true;
    stopSharingCaptions();
    scoutCaptionConsent=undefined;
    renderTranscriptControls();
    return;
  }
  scoutCaptionConsent=roomInfo.scoutNotes;
  captionPaused=false;
  captionNotice='';
  maybeStartCaptions();
}

function receiveNotes(next) {
  if(next.revision<savedNotes.revision)return;
  const editor=byId('notes-text');
  const dirty=editor.value!==savedNotes.text;
  savedNotes={text:next.text,revision:next.revision};
  notesConflict=dirty && editor.value!==next.text;
  if(!notesConflict)editor.value=next.text;
  byId('notes-conflict').hidden=!notesConflict;
  byId('notes-latest').textContent=next.text || 'The saved notes are empty.';
  byId('notes-status').textContent=notesConflict?'Someone saved changes. Your draft is still here. Review and merge the latest notes before saving.':'';
  updateNotesActions();
  publishMeetingScoutContext();
}

function updateNotesActions() {
  byId('notes-save').disabled=!session || byId('notes-text').disabled || byId('notes-text').value===savedNotes.text;
  byId('notes-save').textContent=notesConflict?'Save merged notes':'Save notes';
  byId('export-notes').hidden=!byId('notes-text').value.trim() && !savedNotes.text.trim();
}

function exportMeetingText(name,text) {
  downloadMeetingBlob(name+'.txt',new Blob([text],{type:'text/plain;charset=utf-8'}));
}
function downloadMeetingBlob(name,blob) {
  const url=URL.createObjectURL(blob);
  const link=document.createElement('a');
  link.href=url;
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function showAsset(asset,initial=false) {
  if(assets.has(asset.id))return;
  assets.set(asset.id,asset);
  const owner=session;
  const load=async()=>{
    if(!owner || session!==owner)throw Error('Meeting ended');
    const blob=await (await meetingResponse('assets/'+asset.id,owner)).blob();
    if(session!==owner)throw Error('Meeting ended');
    return blob;
  };
  const log=byId('messages'),at=new Date();
  const bottom=log.scrollHeight-log.scrollTop-log.clientHeight<24;
  for(const host of [byId('asset-list'),log]){
    const row=document.createElement('li'),sender=document.createElement('strong');
    sender.textContent=asset.by;
    row.className='meeting-attachment';
    row.dataset.at=String(at.getTime());
    row.dataset.time=chatTime.format(at);
    row.append(sender,meetingAttachments.card(asset,load));
    host.append(row);
  }
  if(bottom)log.scrollTop=log.scrollHeight;
  if(!initial && selectedPanel!=='chat' && selectedPanel!=='assets')byId('chat-button').setAttribute('data-unread','');
}
async function playRemoteMedia(member) {
  try {
    await member.tile.querySelector('video').play();
    blockedPlayback.delete(member.id);
  } catch(error) {
    if(error.name==='NotAllowedError' && peers.get(member.id)===member)blockedPlayback.add(member.id);
  }
  byId('enable-meeting-audio').hidden=!blockedPlayback.size;
}
byId('enable-meeting-audio').onclick=()=>{
  resumeSpeakingContext();
  for(const id of blockedPlayback){
    const member=peers.get(id);
    if(member)playRemoteMedia(member);
  }
};
// Transient visuals stay out of meeting state, chat, and the archive.
const reactionChoices=[
  '👍','❤️','👏','😂','🎉','👋',
  '😮','😢','🤔','😍','😅','🤣',
  '🙌','🙏','💯','🔥','🚀','✨',
  '👌','✌️','🤞','💪','👀','👎',
  '😊','😎','🥳','🤯','🫶','✅'
];
let selectedReaction='';
function showReaction(tile,emoji){
  tile.querySelector('.reaction')?.remove();
  if(!emoji)return;
  const mark=document.createElement('span');
  mark.className='reaction';
  mark.textContent=emoji;
  tile.querySelector('.tile-indicators').append(mark);
}
function sendVisual(member,message){
  const channel=member.visual;
  if(channel?.readyState==='open' && channel.bufferedAmount<4096)channel.send(message);
}
function bindVisuals(member,channel){
  if(channel.label!=='briq-display' || member.visual)return;
  member.visual=channel;
  channel.onopen=()=>{
    if(selectedReaction)sendVisual(member,selectedReaction);
    sendVisual(member,'background:'+byId('background').value);
    if(session && roomInfo.host===session.id)sendVisual(member,'elapsed:'+Math.floor(performance.now()-meetingStart));
  };
  channel.onmessage=({data})=>{
    if(!session || peers.get(member.id)!==member || typeof data!=='string' || data.length>40)return;
    if(data==='reaction:clear')showReaction(member.tile,'');
    else if(reactionChoices.includes(data))showReaction(member.tile,data);
    else if(/^background:(blur|slate|forest|dusk)?$/.test(data))member.tile.dataset.background=data.slice(11);
    else if(member.id===roomInfo.host && /^elapsed:[0-9]{1,10}$/.test(data)){
      meetingStart=Math.min(meetingStart,performance.now()-Number(data.slice(8)));
      renderDuration();
      reportLiveParticipants();
    }
  };
}
function reportLiveParticipants(){
  if(!session || window.parent===window)return;
  window.parent.postMessage({type:'briq-meeting-live',room,occurrence:callOccurrence,startedAt:session.startedAt || Math.round(Date.now()-(performance.now()-meetingStart)),
    participants:[byId('name').value,...Array.from(peers.values(),peer=>peer.name)]},location.origin);
}
function addPeer(info,offering=false) {
  if(hostAttendance && !hostAttendance.people.has(info.id)){
    hostAttendance.people.set(info.id,info.name);
    reportAttendance();
  }
  if (peers.has(info.id)) return peers.get(info.id);
  const pc = new RTCPeerConnection({iceServers:session.iceServers});
  const remote = new MediaStream(), tile = document.createElement('div'); tile.className = 'tile';
  const video = document.createElement('video'); video.autoplay = true; video.playsInline = true; video.srcObject = remote;
  observeMeetingTile(tile,video);
  const initial = document.createElement('span'); initial.className = 'initial'; initial.textContent = info.name.slice(0,1).toUpperCase();
  const caption = document.createElement('span'); caption.className = 'badge'; tile.append(video,initial,caption); byId('tiles').append(tile);
  applySpeaker(video);
  const member = {...info, pc, tile,offering,senders:{},pending:[],restartCount:0};
  if(offering && pc.createDataChannel)bindVisuals(member,pc.createDataChannel('briq-display'));
  else pc.ondatachannel=event=>bindVisuals(member,event.channel);
  for (const kind of offering ? ['audio','video'] : []) {
    const track = kind === 'video' && sharing ? sharing : localTrack(kind);
    const transceiver = pc.addTransceiver(track || kind,{direction:'sendrecv'});
    member.senders[kind] = transceiver.sender;
  }
  pc.ontrack=e=>{
    remote.addTrack(e.track);
    if(e.track.kind==='audio')monitorSpeaking(member.id,e.track);
    playRemoteMedia(member);
  };
  pc.onicecandidate = e => { if (e.candidate && session) request('signal',{to:info.id,kind:'ice',value:e.candidate.toJSON()}).catch(e => say(e.message)); };
  pc.onconnectionstatechange = () => {
    tile.dataset.connection = pc.connectionState;
    if(pc.connectionState==='connected'){clearTimeout(member.restartTimer);member.restartTimer=null;member.restartCount=0;}
    else if(['disconnected','failed'].includes(pc.connectionState))scheduleIceRecovery(member);
  };
  peers.set(info.id,member); appearance(tile,info.name,info.state); people();reportLiveParticipants();
  if(recognition && !captionUsesTrack){
    stopSharingCaptions();
    maybeStartCaptions();
  }
  return member;
}
// Only the peer that originated this connection reoffers, avoiding offer collisions.
function scheduleIceRecovery(member){
  if(!member.offering || member.restartTimer || !session || !navigator.onLine)return;
  if(member.restartCount>=3){say('Media connection to '+member.name+' was interrupted. Leave and rejoin to retry.');return;}
  const owner=session;
  member.restartTimer=setTimeout(async()=>{
    member.restartTimer=null;
    if(session!==owner || peers.get(member.id)!==member || !navigator.onLine)return;
    const pc=member.pc;
    try{
      member.restartCount++;
      if(pc.signalingState==='have-local-offer')await pc.setLocalDescription({type:'rollback'});
      if(pc.signalingState!=='stable')return;
      await pc.setLocalDescription(await pc.createOffer({iceRestart:true}));
      await request('signal',{to:member.id,kind:'offer',value:pc.localDescription},owner);
    }catch(e){if(session===owner)say('Reconnecting to '+member.name+'…');}
    finally{if(peers.get(member.id)===member && pc.connectionState!=='connected')scheduleIceRecovery(member);}
  },member.restartCount?5000*member.restartCount:2000);
}
window.addEventListener('online',()=>{
  for(const member of peers.values()){member.restartCount=0;scheduleIceRecovery(member);}
});
function removePeer(id) {
  const member = peers.get(id);
  blockedPlayback.delete(id);
  byId('enable-meeting-audio').hidden=!blockedPlayback.size;
  if (member) { clearSpeakingMeter(id);clearSpeaking(id,member.tile);clearTimeout(member.restartTimer);member.pc.close(); tileSizeObserver.unobserve(member.tile); member.tile.remove(); peers.delete(id); syncCompactPicture();people();reportLiveParticipants(); }
}
function roomControls(info) {
  if(!info.scoutNotes)scoutCaptionConsent=undefined;
  if(info.scoutNotes && roomInfo.scoutNotes!==info.scoutNotes){
    stopSharingCaptions();
    scoutCaptionConsent=undefined;
    say('Scout is taking notes. Turn caption sharing on to include your speech in AI notes.');
  }
  roomInfo = info;
  window.roomScout?.permissionsChanged?.();
  const host = Boolean(session && info.host === session.id);
  const access=byId('meeting-access-status');
  access.hidden=!session;
  access.textContent=info.waitingRoom?'Private · Host approval':'Public link';
  byId('end-meeting').hidden=!host || selectedPanel!=='people';
  byId('lobby-mode').hidden=!host;
  if(!host)byId('waiting-menu').hidePopover();
  byId('lock').hidden = !host;
  byId('lock').setAttribute('aria-pressed',String(!!info.locked));
  const canRecord=host && window.MediaRecorder && window.AudioContext;
  for(const id of ['record','record-options']){
    const button=byId(id);
    button.disabled=!canRecord;
    button.title=canRecord ? button.getAttribute('aria-label') :
      host ? 'Recording unavailable in this browser' : 'Only the host can control recording';
  }
  byId('record').setAttribute('aria-pressed',String(!!info.recording));
  byId('record-indicator').hidden = !info.recording;
  if(!meetingNeedsSpeech()){
    captionPaused=false;
    captionNotice='';
    stopSharingCaptions();
    clearTimeout(captionTimer);
    latestCaption=undefined;
  } else maybeStartCaptions();
  renderTranscriptControls();
  people();
}
async function toggleRecording(allowed=()=>true) {
  if(recordingStarted)return recordingStarted;
  if(recording || pendingRecording){await saveStoppedRecording();return;}
  if(!session)return;
  recordingStarted=startRecording(session,allowed).finally(()=>{recordingStarted=null;});
  return recordingStarted;
}
async function startRecording(owner,allowed) {
  let stopped,discard=false;
  recordingStopped=new Promise(resolve=>{stopped=resolve;});
  try {
    recording = await captureMeeting(() => [...byId('tiles').querySelectorAll('.tile')],
      () => [...local.getAudioTracks(), ...(window.roomScout?.tracks()||[]), ...[...peers.values()].flatMap(peer => peer.tile.querySelector('video').srcObject?.getAudioTracks() || [])],
      (blob,picture) => {
        recording = null;
        if(discard){stopped();recordingStopped=null;return;}
        if(session===owner && blob && owner.archiveEnabled){
          pendingRecording={owner,blob,picture,id:crypto.randomUUID(),offset:0};
        }else if(session===owner)request('recording',{enabled:false}).catch(e=>say(e.message));
        stopped();
        recordingStopped=null;
        say(blob ? 'Recording ready to download.' : 'No recording data was captured.');
      });
    if(session!==owner||!allowed()){discard=true;recording.stop();return;}
    const result=await request('recording',{enabled:true},owner);
    if(session===owner && result.room)roomControls(result.room);
  } catch(error) {
    if(recording?.state==='recording')recording.stop();
    else{stopped();recordingStopped=null;}
    throw error;
  }
}
async function saveStoppedRecording() {
  if(recordingStarted)await recordingStarted;
  if (recording && recording.state!=='inactive')recording.stop();
  if(recordingStopped)await recordingStopped;
  if(savingRecording)return savingRecording;
  const item=pendingRecording;
  if(!item || session!==item.owner)return;
  say('Saving recording to the meeting…');
  savingRecording=(async()=>{
    if(!item.stopped){
      await flushMeetingCaptions();
      const result=await request('recording',{enabled:false},item.owner);
      if(session===item.owner && result.room)roomControls(result.room);
      item.stopped=true;
    }
    const headers={'Content-Type':item.blob.type.split(';')[0]};
    if(item.picture){
      const {left,right,top,bottom,audioOnly,grid}=item.picture;
      headers['X-Recording-Picture']=left+','+right+',trim'+(audioOnly?',audio':'');
      if(top>0 || bottom<1000)headers['X-Recording-Picture']+=',y,'+top+','+bottom;
      if(grid)headers['X-Recording-Picture']+=',grid,'+grid;
    }
    const chunkSize=4*1024*1024,total=item.blob.size;
    while(item.offset<total){
      const end=Math.min(item.offset+chunkSize,total);
      if(total>chunkSize)headers['Content-Range']='bytes '+item.offset+'-'+(end-1)+'/'+total;
      const response=await meetingResponse('recording-file/'+item.id,item.owner,{
        method:'POST',headers,body:item.blob.slice(item.offset,end),signal:AbortSignal.timeout(120000)
      });
      const {nextOffset,recording:saved}=await response.json();
      if(saved?.size===total)item.offset=total;
      else if(nextOffset===end)item.offset=end;
      else throw Error('The recording could not be saved completely.');
    }
    pendingRecording=null;
    say('Recording saved to the meeting.');
  })().catch(error=>{
    say(error.message || 'Could not save the recording to the meeting.');
    throw error;
  }).finally(()=>{savingRecording=null;});
  return savingRecording;
}
async function handleEvent(event) {
  if(event.type.startsWith('scout-') && window.roomScout){
    try{window.roomScout.event(event);}catch{say('Scout controls unavailable.');}
    return;
  }
  if(event.type==='lobby') {
    renderWaitingRoom(event.guests);
    say(event.guests.length?event.guests.length+' waiting to join':'');
    return;
  }
  if(event.type==='mute') {
    const track=localTrack('audio');
    if(track) {local.removeTrack(track);track.stop();await broadcastTrack('audio');await syncState();say('The host muted your microphone.');}
    return;
  }
  if (event.type === 'room') {roomControls(event);return;}
  if (event.type === 'ended') {
    leave({meeting:event.meeting,notify:true,ended:true});
    return;
  }
  if (event.type === 'removed') {leave();say('The host removed you from the meeting.');return;}
  if (event.type === 'joined') { addPeer(event.peer); return; }
  if (event.type === 'left') { removePeer(event.id); return; }
  if(event.type==='chat' || event.type==='caption' || event.type==='caption-interim'){
    if(event.type!=='chat')rememberRemoteCaption(event);
    appendMeetingEntry(event,true);
    return;
  }
  if (event.type === 'notes') {receiveNotes(event);return;}
  if (event.type === 'asset') {showAsset(event.asset);return;}
  const member = peers.get(event.id); if (!member) return;
  if (event.type === 'state') {
    member.state=event.state;
    if(!member.state.audio)clearSpeaking(member.id,member.tile);
    appearance(member.tile,member.name,member.state);
    people();
    return;
  }
  if (event.type !== 'signal') return;
  const pc = member.pc;
  if (event.kind === 'ice') {
    const fragment=event.value.usernameFragment;
    if(pc.remoteDescription && (!fragment || pc.remoteDescription.sdp.includes('a=ice-ufrag:'+fragment+'\r\n')))await pc.addIceCandidate(event.value);
    else if(member.pending.length<128)member.pending.push(event.value);
  } else {
    await pc.setRemoteDescription(event.value);
    for(const candidate of member.pending.splice(0)){
      if(!candidate.usernameFragment || pc.remoteDescription.sdp.includes('a=ice-ufrag:'+candidate.usernameFragment+'\r\n'))await pc.addIceCandidate(candidate);
    }
    if (event.kind === 'offer') {
      // Attach to the transceivers negotiated by the offer, including when both devices are off.
      for (const transceiver of pc.getTransceivers()) {
        const kind = transceiver.receiver.track.kind;
        member.senders[kind] = transceiver.sender;
        transceiver.direction = 'sendrecv';
        await transceiver.sender.replaceTrack(kind === 'video' && sharing ? sharing : localTrack(kind) || null);
      }
      await pc.setLocalDescription(await pc.createAnswer());
      await request('signal',{to:event.id,kind:'answer',value:pc.localDescription});
    }
  }
}
async function listen(owner) {
  polling = new AbortController();
  const signal = polling.signal;
  const signaling=new Map();
  let restoreTranscript=false;
  const handleError=error=>{if(session===owner)say(error.message);};
  while (session === owner) {
    try {
      if(restoreTranscript && window.roomScout){
        const restored=await request('materials',undefined,owner,{signal});
        if(session!==owner)return;
        window.roomScout.event({type:'scout-state',value:restored.participant});
        for(const entry of restored.chat||[]){
          if(entry.messageId||!meetingChatEntries.some(old=>old.at===entry.at&&old.id===entry.id&&old.text===entry.text))
            appendMeetingEntry(entry);
        }
        for(const entry of restored.transcript||[])if(entry.transcriptId)appendMeetingEntry(entry);
        renderTranscriptLists();
        restoreTranscript=false;
      }
      const batch = await request('events',undefined,owner,{signal});
      for(const item of batch){
        if(session!==owner)return;
        if(item.type==='signal'){
          const task=(signaling.get(item.id) || Promise.resolve()).then(()=>{
            if(session===owner)return handleEvent(item);
          }).catch(handleError).finally(()=>{
            if(signaling.get(item.id)===task)signaling.delete(item.id);
          });
          signaling.set(item.id,task);
        }else{
          try{await handleEvent(item);}catch(error){handleError(error);}
        }
      }
      if(restoreTranscript && session===owner){
        const {transcript,participant}=await request('materials',undefined,owner,{signal});
        if(session!==owner)return;
        if(participant!==undefined)window.roomScout?.event({type:'scout-state',value:participant});
        for(const entry of transcript || []){
          if(entry.transcriptId)appendMeetingEntry(entry);
        }
        renderTranscriptLists();
        restoreTranscript=false;
      }
    } catch (e) {
      if (signal.aborted || session !== owner) return;
      if (e.status === 403) { leave({notify:true}); return; }
      restoreTranscript=true;
      say('Connection interrupted. Reconnecting…'); await new Promise(resolve => setTimeout(resolve,1500));
    }
  }
}
// Save successful admissions even when the iframe closes before leave() can report.
function reportAttendance(departing=false){
  if(!hostAttendance)return;
  const {startedAt,people}=hostAttendance;
  const elapsed=Math.round(performance.now()-meetingStart);
  hostAttendance.nextReport=elapsed+30000;
  window.parent.postMessage({
    type:departing?'briq-meeting-finished':'briq-meeting-progress',room,startedAt,archiveRun:session?.archiveRun,
    endedAt:startedAt+elapsed,participantCount:people.size,participants:[...people.values()]
  },location.origin);
}
function exitDetails(owner){
  return {room,startedAt:callOccurrence,serverStart:Boolean(owner.startedAt),
    title:byId('meeting-code').textContent || 'Untitled meeting'};
}
function showStandaloneExit(details,reason){
  meetingExit.show(details,reason,()=>byId('name').focus());
}
function showCallExit(details,reason){
  if(window.parent===window)showStandaloneExit(details,reason);
  else window.parent.postMessage({type:'briq-meeting-exit',details,reason},'*');
}
// A keepalive leave can be lost during navigation. Only retry for the exact
// participant this tab just left, never for another active organizer session.
const departedHostKey='briq.departedHost.'+room;
function departedHost(){
  try{
    const proof=JSON.parse(sessionStorage.getItem(departedHostKey));
    if(proof?.id && proof.token && Date.now()-proof.at<120000)return proof;
    sessionStorage.removeItem(departedHostKey);
  }catch{}
}
function forgetDepartedHost(id){
  try{if(departedHost()?.id===id)sessionStorage.removeItem(departedHostKey);}catch{}
}
function leave({meeting,notify=false,ended=false,unloading=false}={}) {
  const exitGeneration=++generation;
  if(waitingTicket)request('cancel-admission',{},waitingTicket,{keepalive:true}).catch(()=>{});
  resetWaitingScreen();
  byId('join-submit').disabled=false;
  renderWaitingRoom([]);
  if (recording && recording.state !== 'inactive') recording.stop();
  selectedReaction='';
  showReaction(preview,'');
  reportAttendance(true);
  hostAttendance=null;
  const previous=session,remainingPeers=peers.size;
  const details=previous && exitDetails(previous);
  if(previous){
    if(unloading)meetingExit.remember({...details,unloadedAt:Date.now()});
    else meetingExit.forget(room);
  }
  meetingAttachments.close();
  window.roomScout?.leave();
  session=null;
  activeSpeakerTile=null;
  openaiCaptions=false;
  if(previous)clearSpeakingMeter(previous.id);
  clearSpeaking(previous?.id,preview);
  speakingContext?.close().catch(()=>{});
  speakingContext=null;
  captionsVisible=false;
  transcriptionEnabled=false;
  speechPreferences=Promise.resolve();
  polling?.abort();
  function reportDeparture(participants,result){
    if(window.parent!==window)window.parent.postMessage({
      type:'briq-meeting-departed',room,occurrence:details.startedAt,participants,meeting:result
    },location.origin);
  }
  if(previous && (meeting || ended)){
    reportDeparture(0,meeting);
    if(notify)showCallExit(details,'ended');
  }else if(previous){
    if(organizer){
      try{sessionStorage.setItem(departedHostKey,JSON.stringify({id:previous.id,token:previous.token,at:Date.now()}));}catch{}
    }
    request('leave',{},previous,{keepalive:true}).then(async result=>{
      if(organizer)forgetDepartedHost(previous.id);
      let {participants,meeting:completed}=result;
      if(!Number.isSafeInteger(participants)){
        const presence=await request('role',undefined,undefined,{signal:AbortSignal.timeout(5000)}).catch(()=>null);
        participants=Number.isSafeInteger(presence?.participants) ? presence.participants : remainingPeers;
        if(presence?.completed?.startedAt===details.startedAt)completed=presence.completed;
      }
      reportDeparture(participants,completed);
      if(notify && generation===exitGeneration)showCallExit(details,completed || participants===0 ? 'ended' : 'left');
    }).catch(async()=>{
      if(!notify)return;
      const reason=await meetingExit.status(details);
      if(generation===exitGeneration)showCallExit(details,reason);
    });
  }
  for (const id of [...peers.keys()]) removePeer(id);
  stopCamera();
  for (const track of local.getTracks()) { track.stop(); local.removeTrack(track); }
  sharing?.stop(); sharing = null; hand = false;
  byId('stage').hidden = true; byId('lobby').hidden = false; byId('room-controls').hidden = true;
  byId('setup').prepend(preview);setCallView(false); panel('');
  roomControls({});
  byId('message').value = '';
  meetingChatEntries=[];
  closeMeetingScoutSummon();
  byId('export-meeting').hidden=true;
  byId('transcript-options').hidden=true;
  byId('asset-upload').reset();
  byId('chat-button').removeAttribute('data-unread');
  updateNotesActions();
  syncState().catch(e => say(e.message));
  say('');
}
control('audio','Microphone',() => {
  resumeSpeakingContext();
  return toggleDevice('audio');
},'media-controls');
control('video','Camera',() => toggleDevice('video'),'media-controls');
control('screen','Share screen',toggleScreen,'room-controls');
control('hand','Raise hand',async () => { hand = !hand; await syncState(); },'room-controls');
control('people','Participants',() => panel('people'),'room-controls').id = 'people-button';
control('chat','Meeting chat',() => panel('chat'),'room-controls').id = 'chat-button';
function syncCaptionButton(){
  captionsButton.setAttribute('aria-pressed',String(captionsVisible));
  byId('settings-captions').querySelector('span').textContent=captionsVisible?'On':'Off';
}
function setCaptionVisibility(visible){
  if(captionsVisible===visible)return;
  captionsVisible=visible;
  syncCaptionButton();
  renderLiveCaption();
  updateSpeechPreferences();
}
const captionsButton=control('captions','Captions',() => setCaptionVisibility(!captionsVisible),'room-controls');
captionsButton.setAttribute('aria-pressed','false');
captionsButton.setAttribute('aria-controls','live-caption');
const transcriptButton=control('transcript','Transcript',toggleMeetingTranscription,'room-controls');
transcriptButton.id='transcript-button';
transcriptButton.setAttribute('aria-pressed','false');
control('notes','Meeting notes',() => panel('notes'),'room-controls').id = 'notes-button';
control('assets','Assets',() => panel('assets'),'room-controls').id = 'assets-button';
let scoutWaitingGuests=[];
function renderWaitingRoom(guests){
  scoutWaitingGuests=guests;
  const list=byId('waiting-list'),door=byId('lobby-mode');
  list.replaceChildren();
  if(guests.length)door.dataset.waiting=guests.length;
  else {
    delete door.dataset.waiting;
    list.textContent='No one is waiting';
  }
  for(const guest of guests){
    const row=document.createElement('div'),name=document.createElement('span');
    name.textContent=guest.name;
    row.append(name);
    for(const action of ['Admit','Decline']){
      const button=document.createElement('button');
      button.type='button';
      button.textContent=action;
      button.setAttribute('aria-label',action+' '+guest.name);
      button.onclick=async()=>{
        const buttons=row.querySelectorAll('button');
        buttons.forEach(b=>b.disabled=true);
        try{await request(action.toLowerCase(),{id:guest.id});}
        catch(error){buttons.forEach(b=>b.disabled=false);say(error.message);}
      };
      row.append(button);
    }
    list.append(row);
  }
}
control('lobby','Waiting room',null,'room-controls').onclick=null;
renderWaitingRoom([]);
control('lock','Lock meeting',() => request('lock',{enabled:!roomInfo.locked}),'room-controls');
control('record','Record meeting',toggleRecording,'room-controls');
// Keep the same attendee identity when an invite is reopened in this browser.
function meetingAttendanceId(){
  const key='briq.attendance.'+room;
  let account;
  try{account=window.parent.briqIdentity?.id;}catch{}
  const browserKey=account ? key+'.'+account : key;
  try{
    const id=localStorage.getItem(browserKey) || sessionStorage.getItem(key) || crypto.randomUUID();
    localStorage.setItem(browserKey,id);
    return id;
  }catch{
    try{
      const id=sessionStorage.getItem(key) || crypto.randomUUID();
      sessionStorage.setItem(key,id);
      return id;
    }catch{return crypto.randomUUID();}
  }
}
async function leaveMeeting(){
  const owner=session;
  if(!owner || !await saveNotesBeforeExit(owner) || session!==owner)return;
  try{await saveStoppedRecording();}
  catch(error){if(!await workspaceConfirm(error.message+' Leave with the recording available as a download?', 'Leave meeting'))return;}
  if(session===owner)await flushMeetingCaptions();
  if(session===owner)await window.roomScout?.save();
  if(session===owner)leave({notify:true});
  return true;
}
control('leave','Leave meeting',leaveMeeting,'room-controls').className = 'leave';
const messageCallMode=hostKey && new URLSearchParams(location.search).get('messageCall');
const manualCallMedia=new Set();
if(['audio','video'].includes(messageCallMode)){
  for(const kind of ['audio','video'])byId(kind).addEventListener('click',()=>manualCallMedia.add(kind));
}
async function startMessageCallMedia(joined){
  const devices=messageCallMode==='video'?['audio','video']:messageCallMode==='audio'?['audio']:[];
  const unavailable=[];
  for(const kind of devices){
    if(session!==joined)return;
    if(manualCallMedia.has(kind) || localTrack(kind))continue;
    try{await toggleDevice(kind);}
    catch{unavailable.push(kind==='audio'?'microphone':'camera');}
  }
  if(session===joined && unavailable.length)say('Could not turn on your '+unavailable.join(' or ')+'. Check access in your browser.');
}

const waitingScreen=byId('waiting-screen');
byId('waiting-settings').append(meetingIcon('settings'));
byId('cancel-wait').append(meetingIcon('leave'));

function showWaitingScreen(title,detail){
  if(waitingScreen.hidden){
    byId('join').hidden=true;
    byId('name').hidden=true;
    const label=document.createElement('span');
    label.id='waiting-label';
    label.textContent=byId('meeting-code').textContent.trim() || 'Waiting room';
    preview.append(label);
    byId('waiting-copy').after(byId('join-status'));
    byId('waiting-controls').prepend(byId('preview-tools'));
    byId('waiting-devices').append(byId('device-row'));
    waitingScreen.hidden=false;
    say('');
  }
  const dots=document.createElement('span');
  dots.textContent='…';
  byId('waiting-title').replaceChildren(title,dots);
  byId('compact-title').textContent=waitingTicket?'Waiting for admission…':'Waiting for host…';
  byId('waiting-detail').textContent=detail;
}
function resetWaitingScreen(restoreWindow=false){
  waitingTicket=null;
  if(waitingScreen.hidden)return;
  byId('waiting-devices').hidePopover();
  byId('popup').hidePopover();
  byId('waiting-label').remove();
  byId('compact-menu').hidePopover();
  byId('compact-title').textContent=byId('meeting-code').textContent || 'Untitled meeting';
  if(restoreWindow && compactRequested)byId('compact-title').click();
  byId('open-local-meetings').before(byId('join-status'));
  preview.append(byId('preview-tools'));
  byId('setup').append(byId('device-row'));
  waitingScreen.hidden=true;
  byId('join').hidden=false;
  syncNameField();
}
async function pollWaitingRoom(action,epoch){
  let retries=0;
  while(generation===epoch){
    await new Promise(resolve=>setTimeout(resolve,action==='role'?2000:900));
    if(generation!==epoch)return;
    try{
      const result=await request(action,undefined,action==='role'?undefined:waitingTicket,{signal:AbortSignal.timeout(5000)});
      if(generation!==epoch)return result;
      if(action==='role' && result.completed && !result.participants)throw Error('This meeting has ended.');
      if(action==='role'?result.participants>0:!result.waiting)return result;
      if(retries)byId('waiting-detail').textContent=waitingDetail(action);
      retries=0;
    }catch(error){
      if(generation!==epoch)return;
      if(error.status===403 && error.message==='The waiting session has ended.'){
        const info=await request('role',undefined,undefined,{signal:AbortSignal.timeout(5000)});
        if(!info.participants)throw Error('This meeting has ended.');
      }
      if(!(error instanceof TypeError || error.name==='TimeoutError' || error.status>=500) || ++retries>3)throw error;
      byId('waiting-detail').textContent='Reconnecting…';
    }
  }
}
function waitingDetail(action){
  return action==='role'?'We’ll connect you when the meeting starts.':'You’ll join automatically once admitted.';
}

byId('join').onsubmit = async event => {
  event.preventDefault();
  resumeSpeakingContext();
  const button = byId('join-submit');
  if(button.disabled || session)return;
  button.disabled=true;
  const epoch=generation;
  try {
    if (!validRoom || !window.RTCPeerConnection) throw Error('Use a valid meeting link and a browser with WebRTC.');
    say(organizer?'Starting meeting…':'Joining meeting…');
    const joinData={attendanceId:meetingAttendanceId(),name:byId('name').value,hostKey,start:organizer,access:byId('access-public').getAttribute('aria-pressed')==='true'?'public':'private'};
    const joinRoom=async()=>{
      const start=()=>request('join',joinData,undefined,{signal:AbortSignal.timeout(15000)});
      try{return await start();}
      catch(error){
        const previous=organizer && error.status===409 && departedHost();
        if(!previous || generation!==epoch || !/already have a host session/i.test(error.message))throw error;
        // Retry the authenticated leave before joining. A 403 here means the
        // old participant already expired or the original leave won the race.
        try{await request('leave',{},previous,{signal:AbortSignal.timeout(5000)});}
        catch(retry){if(retry.status!==403)throw retry;}
        forgetDepartedHost(previous.id);
        if(generation!==epoch)throw error;
        return start();
      }
    };
    let joined;
    try{joined=await joinRoom();}
    catch(error){
      if(generation!==epoch)return;
      if(error.status!==403 || error.message!=='The organizer needs to start this meeting first.')throw error;
      showWaitingScreen('Waiting for the host to start',waitingDetail('role'));
      await pollWaitingRoom('role',epoch);
      if(generation!==epoch)return;
      joined=await joinRoom();
    }
    if(generation!==epoch && joined.waiting){
      await request('cancel-admission',{},joined);
      return;
    }
    if(joined.waiting){
      waitingTicket=joined;
      showWaitingScreen('Waiting for the host to admit you',waitingDetail('admission'));
      joined=await pollWaitingRoom('admission',epoch);
      if(!joined)return;
    }
    if(generation!==epoch) {
      if(joined.id && !joined.waiting)await request('leave',{},joined);
      return;
    }
    joined.joinedAt=performance.now();
    joined.serverNow ??= Date.now();
    if(joined.managedRelay){
      try{
        const relay=await request('ice-servers',undefined,joined);
        joined.iceServers.push(...relay.iceServers);
      }catch(error){
        await request('leave',{},joined).catch(()=>{});
        throw error;
      }
      if(generation!==epoch){await request('leave',{},joined);return;}
    }
    const serverCaptions=await serverCaptionsAvailable(joined);
    if(generation!==epoch){await request('leave',{},joined);return;}
    openaiCaptions=serverCaptions;
    byId('stage').classList.toggle('waiting-entry',!waitingScreen.hidden);
    session=joined;session.name ||= byId('name').value.trim();resetWaitingScreen();
    if(pendingRecording?.owner!==joined)pendingRecording=null;
    byId('export-meeting').hidden=false;
    byId('messages').replaceChildren();
    byId('transcript-lines').replaceChildren();
    meetingChatEntries=[];
    meetingScoutHistory=[];
    meetingScoutBusy=false;
    meetingScoutPending=null;
    meetingAttachments.close();
    assets.clear();
    byId('asset-list').replaceChildren();
    byId('asset-status').textContent='';
    for(const asset of joined.assets || [])showAsset(asset,true);
    byId('export-chat').hidden=byId('export-transcript').hidden=true;
    byId('notes-text').value='';
    savedNotes={text:'',revision:0};
    for(const entry of joined.chat || [])appendMeetingEntry(entry);
    transcriptEntries=[];transcriptIndices.clear();
    byId('transcript-lines').replaceChildren();
    for(const entry of joined.transcript || [])appendMeetingEntry(entry);
    renderTranscriptLists();
    receiveNotes(joined.notes || savedNotes);
    fillCaptionLanguages();
    byId('tiles').prepend(preview); byId('stage').hidden = false; byId('room-controls').hidden = false; byId('lobby').hidden = true;
    meetingExit.clear();
    setCallView(true);roomControls(joined.room);say('');
    window.roomScout?.join(joined);
    publishMeetingScoutContext();
    await syncState();
    for (const info of joined.peers) {
      if(session!==joined)return;
      const {pc}=addPeer(info,true);
      await pc.setLocalDescription(await pc.createOffer());
      if(session!==joined)return;
      await request('signal',{to:info.id,kind:'offer',value:pc.localDescription},joined);
    }
    if(session===joined){listen(joined);void startMessageCallMedia(joined);}
  } catch (error) {
    if(generation!==epoch)return;
    if(waitingTicket)request('cancel-admission',{},waitingTicket).catch(()=>{});
    resetWaitingScreen(true);
    if(session)leave();
    say(error instanceof TypeError?'Could not connect to the meeting. Try joining again.':error.message);
  } finally { if(generation===epoch){resetWaitingScreen();button.disabled=false;} }
};
byId('cancel-wait').onclick=()=>{
  ++generation;
  if(waitingTicket)request('cancel-admission',{},waitingTicket,{keepalive:true}).catch(()=>{});
  resetWaitingScreen(true);
  byId('join-submit').disabled=false;
  byId('join-submit').focus({preventScroll:true});
  say('Join request cancelled.');
};
for(const [id,key] of [['chat-add','plus'],['chat-mic','microphone'],['chat-send','send']]){
  byId(id).append(meetingIcon(key));
}
byId('chat-add').onclick=()=>{
  panel('assets');
  byId('asset-file').click();
};
const chatMic=byId('chat-mic');
let chatDictation;
function stopChatDictation(){
  const active=chatDictation;
  chatDictation=null;
  chatMic.setAttribute('aria-pressed','false');
  active?.abort();
}
chatMic.onclick=()=>{
  if(chatDictation){stopChatDictation();return;}
  if(!SpeechRecognition){say('Voice typing is unavailable in this browser.');return;}
  if(recognition || captionWanted){say('Stop sharing captions before dictating a message.');return;}
  const speech=new SpeechRecognition();
  speech.lang=navigator.language;
  speech.onresult=event=>{
    if(chatDictation!==speech)return;
    const input=byId('message');
    const text=event.results[0][0].transcript;
    input.value=[input.value.trimEnd(),text].filter(Boolean).join(' ').slice(0,input.maxLength);
    input.focus();
  };
  speech.onerror=event=>{
    if(chatDictation===speech)say(event.error==='no-speech'?'No speech detected. Try again.':'Voice typing failed. Check microphone access.');
  };
  speech.onend=()=>{if(chatDictation===speech){chatDictation=null;chatMic.setAttribute('aria-pressed','false');}};
  try{
    speech.start();
    chatDictation=speech;
    chatMic.setAttribute('aria-pressed','true');
  }catch{say('Could not start voice typing.');}
};
byId('message').onkeydown=event=>{
  if(event.key==='Enter' && !event.shiftKey && !event.isComposing){
    event.preventDefault();
    byId('write').requestSubmit(byId('chat-send'));
  }
};
byId('write').onsubmit = async event => {
  event.preventDefault();
  const input=byId('message'), submit=event.submitter, message=input.value;
  if(takeMeetingScoutAsk(input))return;
  if (!message.trim() || submit.disabled)return;
  stopChatDictation();
  submit.disabled=true;
  try {await request('chat',{text:message});if(input.value===message)input.value='';}
  catch(error){say(error.message);}
  finally{submit.disabled=false;}
};
byId('people-button').setAttribute('aria-controls','side');
document.addEventListener('pointerdown',event=>{
  if(selectedPanel==='people' && !event.target.closest('#side,#people-button,dialog'))panel('');
});
document.addEventListener('keydown',event=>{
  if(event.key==='Escape' && selectedPanel==='people' && !document.querySelector('dialog[open]'))byId('close-panel').click();
});
byId('close-panel').onclick=()=>{
  const trigger=byId(selectedPanel==='transcript'?'transcript-button-options':selectedPanel+'-button');
  panel('');
  trigger?.focus();
};
for(const name of ['transcript','chat']){
  byId('meeting-'+name+'-tab').onclick=()=>{
    if(selectedPanel!==name)panel(name);
  };
}
byId('meeting-conversation-tabs').onkeydown=event=>{
  const tabs=['transcript','chat'];
  const index=tabs.indexOf(selectedPanel);
  let next;
  if(event.key==='Home')next=tabs[0];
  else if(event.key==='End')next=tabs.at(-1);
  else if(event.key==='ArrowLeft')next=tabs[(index+tabs.length-1)%tabs.length];
  else if(event.key==='ArrowRight')next=tabs[(index+1)%tabs.length];
  if(!next)return;
  event.preventDefault();
  if(selectedPanel!==next)panel(next);
  byId('meeting-'+next+'-tab').focus();
};
const meetingScoutMentionToken=/(^|\s)@(?:scout|briq)(?![a-z0-9_-]|\.[a-z0-9])/i;
let meetingScoutHistory=[], meetingScoutBusy=false, meetingScoutPending=null;
function meetingScoutContext(){
  if(!session)return null;
  const title=byId('live-title')?.value.trim() || byId('compact-title')?.textContent.trim() || 'Live meeting';
  const people=[byId('name').value,...Array.from(peers.values(),peer=>peer.name)].map(name=>String(name||'').trim()).filter(Boolean);
  const transcript=transcriptEntries.filter(entry=>entry && entry.type!=='caption-interim' && entry.text)
    .map(entry=>(entry.name || 'Speaker')+': '+String(entry.text).trim());
  const chat=meetingChatEntries.filter(entry=>entry && entry.text)
    .map(entry=>(entry.name || 'Speaker')+': '+String(entry.text).trim());
  const notes=(byId('notes-text').value || savedNotes.text || '').trim();
  const caption=byId('live-caption').hidden?'':[byId('caption-speaker').textContent,byId('caption-words').textContent].filter(Boolean).join(': ');
  const parts=['Live meeting: '+title];
  if(people.length)parts.push('Participants: '+people.join(', '));
  if(transcript.length)parts.push('Transcript:\n'+transcript.join('\n'));
  else if(caption)parts.push('Live caption: '+caption);
  if(chat.length)parts.push('Chat:\n'+chat.join('\n'));
  if(notes)parts.push('Notes:\n'+notes);
  return {label:title,text:parts.join('\n\n').slice(-14000)};
}
window.meetingScoutContext=meetingScoutContext;
function publishMeetingScoutContext(){
  if(window.parent===window)return;
  const context=meetingScoutContext();
  if(context)window.parent.postMessage({type:'briq-meeting-scout-context',context},'*');
}
function meetingScoutParts(value){
  const text=String(value || '');
  const match=meetingScoutMentionToken.exec(text);
  if(!match)return null;
  const start=match.index+(match[1]?match[1].length:0);
  let end=match.index+match[0].length;
  if(text[end]===' ')end+=1;
  return {rest:text.slice(0,start)+text.slice(end)};
}
function clearMeetingScoutMention(field,clearValue=false){
  if(!field)return;
  field._scoutMention?.remove();
  field._scoutMention=null;
  field.classList?.remove('scout-asking');
  if(field.dataset && 'scoutPlaceholder' in field.dataset){
    field.placeholder=field.dataset.scoutPlaceholder;
    delete field.dataset.scoutPlaceholder;
  }
  if(clearValue){
    field.value='';
    field.dispatchEvent(new Event('input',{bubbles:true}));
  }
}
function activateMeetingScoutMention(field){
  if(!field || field.disabled || field.readOnly || typeof field.value!=='string')return false;
  if(field._scoutMention)return true;
  const parts=meetingScoutParts(field.value);
  if(!parts)return false;
  const chip=document.createElement('span');
  chip.className='scout-mention';
  chip.textContent='@scout';
  chip.setAttribute('aria-label','Asking Scout');
  const host=field.closest('form') || field.parentElement;
  host?.insertBefore(chip,host.firstChild);
  field._scoutMention=chip;
  field.classList.add('scout-asking');
  if('placeholder' in field){
    field.dataset.scoutPlaceholder=field.placeholder || '';
    field.placeholder='Ask a question';
  }
  if(field.value!==parts.rest){
    field.value=parts.rest;
    field.dispatchEvent(new Event('input',{bubbles:true}));
  }
  return true;
}
function showMeetingScoutReply(text,prompt){
  const reply=byId('scout-reply'), line=byId('scout-reply-text');
  if(!reply || !line)return;
  scoutMath.show(line,text,undefined,{prompt});
  reply.hidden=false;
}
function closeMeetingScoutSummon(){
  meetingScoutHistory=[];
  meetingScoutBusy=false;
  meetingScoutPending=null;
  showMeetingScoutThinking(false);
  const reply=byId('scout-reply');
  if(reply){
    reply.hidden=true;
    byId('scout-reply-text').textContent='';
  }
}
function showMeetingScoutThinking(on){
  const log=byId('messages');
  if(!log)return;
  log.querySelector('.scout-thinking')?.remove();
  if(!on)return;
  if(selectedPanel!=='chat')panel('chat');
  const line=document.createElement('li');
  line.className='scout-thinking';
  line.classList.add('scout-worklog');
  scoutTimeline.render(line,{started:Date.now(),steps:[{label:'Thinking'}]});
  log.append(line);
  log.scrollTop=log.scrollHeight;
}
async function publishMeetingScoutChat(text,scout=false,literal=false){
  const owner=session;
  if(!owner)return;
  await request('chat',{text,scout,...(scout?{literal}:{displayAsPrompt:true})},owner);
}
async function finishMeetingScoutAsk(id,question,text){
  if(meetingScoutPending && meetingScoutPending.id!==id)return;
  if(meetingScoutPending){
    clearTimeout(meetingScoutPending.timer);
    meetingScoutPending=null;
  }
  const answer=String(text || '').trim() || 'Scout couldn’t answer. Try again.';
  showMeetingScoutThinking(false);
  try{
    await publishMeetingScoutChat(answer,true,scoutFormat.exact(question));
    if(!/^Scout couldn’t|^Could not|^Ask |^Wait |^Nothing |^Meeting questions/.test(answer))
      meetingScoutHistory=[...meetingScoutHistory,{role:'user',content:question},{role:'assistant',content:answer}].slice(-8);
  }catch(error){
    say(error.message);
    showMeetingScoutReply(answer,question);
  }finally{meetingScoutBusy=false;}
}
async function answerMeetingScoutAsk(question,id){
  const prompt=String(question || '').trim(), owner=session;
  if(!prompt || !owner)return;
  try{
    const result=await request('ask',{question:prompt,history:meetingScoutHistory},owner,{signal:AbortSignal.timeout(40000)});
    if(session!==owner)return;
    const answer=String(result.answer || '').trim();
    if(!answer)throw Error('Could not answer that meeting question. Try again.');
    await finishMeetingScoutAsk(id,prompt,answer);
  }catch(error){
    if(session===owner)await finishMeetingScoutAsk(id,prompt,error.message);
  }
}
async function beginMeetingScoutAsk(question,id){
  const prompt=String(question || '').trim(), owner=session;
  if(!prompt || !owner)return;
  meetingScoutBusy=true;
  try{
    if(selectedPanel!=='chat')panel('chat');
    await publishMeetingScoutChat(prompt);
    if(session!==owner)return;
    showMeetingScoutThinking(true);
    if(window.parent!==window){
      meetingScoutPending={id,owner,question:prompt,timer:setTimeout(()=>{
        if(meetingScoutPending?.id!==id)return;
        meetingScoutPending=null;
        void answerMeetingScoutAsk(prompt,id);
      },48000)};
      window.parent.postMessage({type:'briq-meeting-scout',question:prompt,id},location.origin);
      return;
    }
    await answerMeetingScoutAsk(prompt,id);
  }catch(error){
    meetingScoutBusy=false;
    meetingScoutPending=null;
    showMeetingScoutThinking(false);
    say(error.message);
  }
}
function takeMeetingScoutAsk(field){
  if(!field || field.disabled || field.readOnly)return false;
  activateMeetingScoutMention(field);
  if(!field._scoutMention)return false;
  const question=String(field.value || '').trim();
  if(!question)return true;
  if(/\b(?:privately|private chat|private scout|in my workspace)\b/i.test(question)&&(!session?.scoutControls||!window.roomScout)){
    say('Private Scout is unavailable in this room. Your message has not been shared.');
    return true;
  }
  if(meetingScoutBusy&&!window.roomScout?.isInvite(question))return true;
  clearMeetingScoutMention(field,true);
  if(!window.roomScout?.mention(question))void beginMeetingScoutAsk(question,crypto.randomUUID());
  return true;
}
addEventListener('message',event=>{
  if(event.data?.type!=='briq-meeting-scout-reply' || event.source!==window.parent)return;
  const pending=meetingScoutPending;
  if(!pending || pending.owner!==session || event.data.id!==pending.id)return;
  void finishMeetingScoutAsk(pending.id,pending.question,event.data.error || event.data.answer);
});
document.__scoutSummon=true;
document.addEventListener('input',event=>activateMeetingScoutMention(event.target),true);
document.addEventListener('keydown',event=>{
  const field=event.target;
  if(event.key==='Backspace' && field?._scoutMention && field.selectionStart===0 && field.selectionEnd===0 && !field.value){
    event.preventDefault();
    clearMeetingScoutMention(field);
    return;
  }
  if(event.key==='Escape' && field?._scoutMention){
    event.preventDefault();
    clearMeetingScoutMention(field);
    return;
  }
  if(event.key!=='Enter' || event.shiftKey || event.isComposing)return;
  if(field===byId('message') && takeMeetingScoutAsk(field)){
    event.preventDefault();
    event.stopPropagation();
  }
},true);
byId('scout-reply-close').onclick=()=>{
  byId('scout-reply').hidden=true;
  byId('scout-reply-text').textContent='';
};

byId('end-meeting').onclick=async event=>{
  const control=event.currentTarget, owner=session;
  if(!owner || control.disabled || !await workspaceConfirm('End the meeting for everyone?','End meeting') || owner!==session)return;
  control.disabled=true;
  try{
    if(!await saveNotesBeforeExit(owner) || session!==owner)return;
    try{await saveStoppedRecording();}
    catch(error){
      if(!await workspaceConfirm(error.message+' End with the recording available as a download?', 'End without saving recording'))return;
    }
    if(session!==owner)return;
    await flushMeetingCaptions();
    await window.roomScout?.save();
    if(session!==owner)return;
    const result=await request('end',{},owner);
    if(session===owner)leave({meeting:result.meeting,notify:true,ended:true});
  }catch(error){if(session===owner)say(error.message);}
  finally{control.disabled=false;}
};
byId('side').onkeydown=event=>{
  if(event.key==='Escape'){event.preventDefault();byId('close-panel').click();}
};
fillCaptionLanguages();
byId('caption-language').onchange=()=>{
  localStorage.setItem('briq.captionLanguage',byId('caption-language').value);
  captionTranslator=null;
  if(recognition || captionWanted){
    stopSharingCaptions();
    captionPaused=false;
    maybeStartCaptions();
  }
};
byId('caption-translate').onchange=()=>{
  localStorage.setItem('briq.captionTranslate',byId('caption-translate').value);
  captionTranslator=null;
  for(const entry of transcriptEntries)translateEntry(entry);
};
byId('transcript-search').oninput=renderTranscriptLists;
byId('transcript-speaker').onchange=renderTranscriptLists;
byId('typed-caption').onsubmit=async event=>{
  event.preventDefault();
  const input=byId('typed-caption-text'), text=input.value.trim();
  if(!session || !text || !meetingNeedsSpeech() || !localTrack('audio'))return;
  try{
    await request('caption',{text,scoutSession:scoutCaptionConsent});
    if(input.value.trim()===text)input.value='';
  }catch(error){say(error.message);}
};
byId('asset-upload').onreset=()=>byId('asset-draft').replaceChildren();
byId('asset-file').onchange=event=>{
  const file=event.target.files[0];
  const draft=byId('asset-draft');
  draft.replaceChildren();
  if(file?.size && file.size<=8*1024*1024)draft.append(meetingAttachments.card(file,()=>file,()=>byId('asset-upload').reset()));
};
byId('asset-upload').onsubmit=async event=>{
  event.preventDefault();
  const form=event.currentTarget, submit=event.submitter, owner=session;
  const file=byId('asset-file').files[0], status=byId('asset-status');
  if(!owner || !file || submit.disabled)return;
  if(!file.size || file.size>8*1024*1024){
    status.textContent='Choose a non-empty document up to 8 MB.';
    return;
  }
  submit.disabled=true;
  status.textContent='Uploading document…';
  try{
    const response=await meetingResponse('assets',owner,{method:'POST',body:file,
      headers:{'Content-Type':'application/octet-stream','X-Asset-Name':encodeURIComponent(file.name)}});
    const asset=await response.json();
    if(session!==owner)return;
    showAsset(asset);
    form.reset();
    status.textContent='Document added to Assets.';
  }catch(error){if(session===owner)status.textContent=error.message;}
  finally{submit.disabled=false;}
};
async function toggleMeetingTranscription(){
  if(!session || changingTranscription)return;
  if(roomInfo.host!==session.id || transcriptionEnabled){
    transcriptionEnabled=!transcriptionEnabled;
    if(transcriptionEnabled){captionPaused=false;captionNotice='';}
    renderTranscriptControls();
    updateSpeechPreferences();
    return;
  }
  const owner=session;
  changingTranscription=true;
  try{
    const enabled=!roomInfo.transcribing;
    if(enabled){captionPaused=false;captionNotice='';}
    const result=await request('transcribing',{enabled},owner);
    if(session===owner && result.room)roomControls(result.room);
  }
  catch(error){say(error.message);}
  finally{changingTranscription=false;}
}
byId('transcription-share').onclick=()=>{
  try{toggleCaptionSharing();}
  catch(error){byId('transcription-feedback').textContent=error.message;}
};
byId('notes-text').oninput=updateNotesActions;
byId('notes-use-latest').onclick=()=>{
  byId('notes-text').value=savedNotes.text;
  receiveNotes(savedNotes);
  byId('notes-text').focus();
};
let notesSaving;
function saveMeetingNotes(owner) {
  const editor=byId('notes-text');
  if(notesSaving)return notesSaving;
  if(!owner || editor.value===savedNotes.text)return Promise.resolve();
  editor.disabled=true;
  updateNotesActions();
  notesSaving=request('notes',{text:editor.value,revision:savedNotes.revision},owner).then(next=>{
    if(session!==owner)return;
    receiveNotes(next);
    if(!notesConflict)byId('notes-status').textContent='Notes saved.';
  }).finally(()=>{
    notesSaving=null;editor.disabled=false;updateNotesActions();
  });
  return notesSaving;
}
async function saveNotesBeforeExit(owner){
  try{
    if(notesConflict)throw Error('Review and merge the latest meeting notes before leaving.');
    await saveMeetingNotes(owner);
    return true;
  }catch(error){
    if(session===owner){
      if(selectedPanel!=='notes')panel('notes');
      byId('notes-status').textContent=error.message;
    }
    return false;
  }
}
byId('notes-form').onsubmit=async event=>{
  event.preventDefault();
  if(takeMeetingScoutAsk(byId('notes-text')))return;
  const owner=session;
  try{await saveMeetingNotes(owner);}
  catch(error){if(session===owner)byId('notes-status').textContent=error.message;}
};
for(const [action,log] of [['chat','messages'],['transcript','transcript-lines']]){
  byId('export-'+action).onclick=()=>exportMeetingText('meeting-'+action,action==='transcript'?meetingTranscriptText(transcriptEntries):[...byId(log).children].filter(line=>!line.matches('.scout-thinking,.meeting-attachment,.ms-card')).map(line=>{
    const [speaker,time,first]=line.children;
    const text=line.querySelector(':scope > button[data-source]')||first;
    return '['+time.dateTime+'] '+speaker.textContent+': '+(text.dataset.source??text.textContent);
  }).join('\n'));
}
byId('export-notes').onclick=()=>exportMeetingText('meeting-notes',byId('notes-text').value || savedNotes.text);
byId('export-meeting').onclick=async event=>{
  const control=event.currentTarget, owner=session;
  if(!owner || control.disabled)return;
  control.disabled=true;
  say('Preparing meeting archive…');
  try{
    const {notes,chat,transcript,assets:documents}=await request('materials',undefined,owner);
    const created=new Date().toISOString();
    const log=entries=>entries.map(entry=>'['+new Date(entry.at).toISOString()+'] '+entry.name+': '+entry.text).join('\n');
    const parts={
      'meeting.json':JSON.stringify({version:1,room,created}),
      'notes.txt':notes,'chat.txt':log(chat),'transcript.txt':log(transcript)
    };
    for(const [index,document] of documents.entries()){
      const response=await meetingResponse('assets/'+document.id,owner,{signal:AbortSignal.timeout(30000)});
      const bytes=new Uint8Array(await response.arrayBuffer());
      if(bytes.length!==document.size)throw Error('Could not download '+document.name+'. Try again before leaving.');
      const filename=document.name.replace(/[<>:"/\\|?*]/g,'_');
      parts['assets/'+(index+1)+'-'+filename]=bytes;
    }
    downloadMeetingBlob('Meeting archive '+created.slice(0,10)+'.zip',writeStoredZip(parts,'application/zip'));
    say('Meeting archive downloaded.');
  }catch(error){say(error.message);}
  finally{control.disabled=false;}
};
async function copyInvite(){
  const invite=new URL(meetingLinks.invite(room));
  const localInvite=['localhost','127.0.0.1'].includes(invite.hostname);
  const message=localInvite?'Local invite copied. It opens on this device only.':'Invite link copied.';
  try { await navigator.clipboard.writeText(invite.href); say(message); } catch {
    workspacePrompt(localInvite?'Copy local invite for this device':'Copy meeting link',invite.href);
  }
};
for (const [id,kind] of [['mics','audio'],['cameras','video']]) byId(id).onchange = () => {
  if (localTrack(kind)) toggleDevice(kind,true).catch(e => say(e.message));
};
let durationTimer,meetingStart,callOccurrence,compactRequested=false,barOnlyRequested=false;
observeMeetingTile(preview,localVideo);
setupMeetingUI();
addEventListener('beforeunload',e => {if (recordingStarted || recordingStopped || pendingRecording) e.preventDefault();});
addEventListener('pagehide',()=>leave({unloading:true}));
if (window.parent !== window) {
  document.body.classList.add('embedded-meeting');
  const back = byId('leave-workspace');
  let parentHasBack = true;
  try { parentHasBack = Boolean(window.parent.document.getElementById('meeting-call-back')); } catch {}
  back.hidden = parentHasBack;
  const header=document.querySelector('header');
  const titleField=document.createElement('input');
  titleField.id='live-title';
  titleField.maxLength=160;
  titleField.placeholder='Untitled meeting';
  titleField.setAttribute('aria-label','Meeting name');
  titleField.hidden=true;
  titleField.onkeydown=event=>{
    if(event.key==='Escape')titleField.value=titleField.defaultValue;
    if(['Enter','Escape'].includes(event.key))titleField.blur();
  };
  titleField.onblur=()=>{
    if(titleField.value!==titleField.defaultValue)window.parent.postMessage({type:'briq-meeting-title',title:titleField.value},'*');
  };
  back.replaceChildren(meetingIcon('back'));
  back.title='Back to meetings';
  back.setAttribute('aria-label',back.title);
  header.prepend(back,titleField);
  if(!parentHasBack)document.querySelector('header').hidden=false;

  addEventListener('message',event=>{
    if(event.source!==window.parent)return;
    if(event.data?.type==='briq-direct-join' && event.origin===location.origin && event.data.room===room){
      if(!session && (organizer || signedInParticipant || byId('name').value.trim()))byId('join').requestSubmit();
      else byId('name').focus();
      return;
    }
    if(event.data?.type!=='briq-meeting-display')return;
    const {theme,title,displayName,signedIn}=event.data;
    signedInParticipant=signedIn===true;
    const name=byId('name');
    if(!session && !name.dataset.edited && typeof displayName==='string' && displayName.trim()){
      name.value=displayName.trim().slice(0,80);
      preview.querySelector('.initial').textContent=initials(name.value);
    }
    syncNameField();
    if(theme==='dark'||theme==='light'){
      const root=document.documentElement;
      const paint=()=>{root.dataset.theme=theme;root.style.colorScheme=theme};
      if(root.dataset.theme && root.dataset.theme!==theme && window===top && document.startViewTransition && !matchMedia('(prefers-reduced-motion: reduce)').matches){
        document.startViewTransition(paint);
      }else{
        if(root.dataset.theme && root.dataset.theme!==theme)window.synchronousTheme?.fade();
        paint();
      }
    }
    if(waitingScreen.hidden)byId('compact-title').textContent=title || 'Untitled meeting';
    titleField.hidden=!event.data.editable;
    if(document.activeElement!==titleField){
      titleField.defaultValue=titleField.value=title && !['Instant meeting','Untitled meeting'].includes(title)?title:'';
    }
    document.body.classList.toggle('has-title-field',!titleField.hidden);
    if(typeof title==='string' && title){
      byId('meeting-code').textContent=title;
      if(session)meetingExit.remember(exitDetails(session));
    }
  });
  addEventListener('message',event=>{
    if(event.source!==window.parent || event.data?.type!=='briq-meeting-compact')return;
    compactRequested=Boolean(event.data.compact);
    barOnlyRequested=Boolean(event.data.barOnly);
    syncCompactView();
  });

}
showJoinRole();
if(validRoom){
  const code=byId('meeting-code');
  code.textContent='Meeting '+room.slice(-8).toUpperCase();
  try {
    const records=JSON.parse(localStorage.getItem('synchronous.records') || '[]');
    const scheduled=records.find(item=>item.type==='meeting' && (item.url===meetingLinks.invite(room) || [location.origin,meetingServiceOrigin].some(origin=>item.url===origin+'/call.html#'+room)));
    if(scheduled?.title)code.textContent=scheduled.title;
  } catch {}
  code.title=location.host;
  code.hidden=false;
}
if (!validRoom || location.protocol==='file:') {
  byId('join-submit').disabled=byId('invite').disabled=true;
  byId('open-local-meetings').hidden=location.protocol!=='file:';
  say('Open Meetings from the running Synchronous workspace, then use Start meeting or an invite link.');
} else {
  async function refreshLobby(){
    try {
      if(organizer || session || byId('join-submit').disabled || document.hidden)return;
      const info=await request('role',undefined,undefined,{signal:AbortSignal.timeout(5000)});
      if(session || byId('join-submit').disabled)return;
      if(info.host && !organizer){organizer=true;showJoinRole();}
    } catch {
      // The next check can still discover that this account owns the meeting.
    } finally {
      if(!organizer)setTimeout(refreshLobby,4000);
    }
  }
  refreshLobby();
}
syncState();
const reloadedCall=window===top && validRoom ? meetingExit.takeReload(room) : null;
if(reloadedCall)void meetingExit.afterReload(reloadedCall).then(reason=>{
  if(!session && !waitingTicket && !byId('join-submit').disabled)showStandaloneExit(reloadedCall,reason);
});

function initials(name){
  return name.trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0)).join('').toUpperCase();
}
function renderDuration(){
  if(hostAttendance && performance.now()-meetingStart>=hostAttendance.nextReport)reportAttendance();
  const elapsed=Math.floor((performance.now()-meetingStart)/1000);
  const parts=[Math.floor(elapsed/60)%60,elapsed%60];
  if(elapsed>=3600)parts.unshift(Math.floor(elapsed/3600));
  byId('duration').textContent=parts.map(n=>String(n).padStart(2,'0')).join(':');
  byId('clock').dateTime='PT'+elapsed+'S';
}
function notifyCompactPanel(){
  if(window.parent===window || !document.body.classList.contains('meeting-compact'))return;
  const barOnly=document.body.classList.contains('meeting-bar-only');
  const menu=barOnly ? document.querySelector(':popover-open') : null;
  const height=menu && !selectedPanel ? menu.scrollHeight+52 : 480;
  window.parent.postMessage({type:'briq-meeting-panel',open:Boolean(selectedPanel || menu),height},'*');
}
function syncCompactPicture(){
  const body=document.body;
  const tiles=byId('tiles');
  const current=tiles.querySelector(':scope > [data-mini-speaker]');
  const compact=body.matches('.meeting-compact:not(.meeting-bar-only)') && !byId('stage').hidden;
  const selected=compact ? (activeSpeakerTile?.parentElement===tiles ? activeSpeakerTile :
    current || tiles.querySelector('.tile:has(video.on)') || tiles.querySelector('.tile')) : null;
  if(selected!==current){
    current?.removeAttribute('data-mini-speaker');
    selected?.setAttribute('data-mini-speaker','');
  }
  const video=selected?.querySelector('video.on');
  const ratio=video?.videoWidth && video.videoHeight ? video.videoWidth/video.videoHeight : null;
  const value=ratio ? String(ratio) : '';
  if(body.style.getPropertyValue('--meeting-mini-aspect')===value)return;
  body.style.setProperty('--meeting-mini-aspect',value);
  body.toggleAttribute('data-mini-picture',Boolean(ratio));
  if(window.parent!==window)window.parent.postMessage({type:'briq-meeting-mini-picture',ratio},'*');
}
let compactDragMoved=false, compactPointer=null, standaloneCompactPosition=null, standaloneCompactDrag=null;
function compactDragPoint(event){
  return window.parent!==window ? {x:event.screenX,y:event.screenY} : {x:event.clientX,y:event.clientY};
}
function sendCompactDrag(phase,x,y){
  if(window.parent!==window){
    window.parent.postMessage({type:'briq-meeting-drag',phase,x,y},'*');
    return;
  }
  moveStandaloneCompact(phase,x,y);
}
function clampStandaloneCompact(left,top){
  const main=document.querySelector('main');
  const inset=12;
  return {
    left:Math.min(Math.max(inset,left),Math.max(inset,innerWidth-main.offsetWidth-inset)),
    top:Math.min(Math.max(inset,top),Math.max(inset,innerHeight-main.offsetHeight-inset))
  };
}
function placeStandaloneCompact(){
  if(window.parent!==window)return;
  const main=document.querySelector('main');
  if(!document.body.classList.contains('meeting-compact') || !standaloneCompactPosition){
    main.style.left=main.style.top=main.style.right=main.style.bottom='';
    return;
  }
  standaloneCompactPosition=clampStandaloneCompact(standaloneCompactPosition.left,standaloneCompactPosition.top);
  main.style.left=standaloneCompactPosition.left+'px';
  main.style.top=standaloneCompactPosition.top+'px';
  main.style.right='auto';
  main.style.bottom='auto';
}
function moveStandaloneCompact(phase,x,y){
  if(!document.body.classList.contains('meeting-compact'))return;
  const main=document.querySelector('main');
  if(phase==='start'){
    const box=main.getBoundingClientRect();
    standaloneCompactDrag={dx:x-box.left,dy:y-box.top};
    return;
  }
  if(!standaloneCompactDrag)return;
  if(phase==='move' || phase==='end'){
    standaloneCompactPosition=clampStandaloneCompact(x-standaloneCompactDrag.dx,y-standaloneCompactDrag.dy);
    placeStandaloneCompact();
  }
  if(phase==='end')standaloneCompactDrag=null;
}
function setupCompactDrag(){
  const ignore='button:not(#compact-title),input,select,textarea,a,#side,#compact-menu,#popup,#waiting-menu,#link-menu,#extras';
  addEventListener('pointerdown',event=>{
    if(!document.body.classList.contains('meeting-compact') || event.button!==0 || !event.isPrimary)return;
    if(event.target.closest(ignore))return;
    const point=compactDragPoint(event);
    compactPointer={id:event.pointerId,x:point.x,y:point.y,clientX:event.clientX,clientY:event.clientY,moved:false};
    compactDragMoved=false;
  });
  addEventListener('pointermove',event=>{
    if(!compactPointer || event.pointerId!==compactPointer.id)return;
    if(!compactPointer.moved){
      if(Math.hypot(event.clientX-compactPointer.clientX,event.clientY-compactPointer.clientY)<4)return;
      compactPointer.moved=true;
      compactDragMoved=true;
      document.body.classList.add('meeting-dragging');
      try{document.documentElement.setPointerCapture(event.pointerId);}catch{}
      sendCompactDrag('start',compactPointer.x,compactPointer.y);
    }
    const point=compactDragPoint(event);
    sendCompactDrag('move',point.x,point.y);
  });
  const end=event=>{
    if(!compactPointer || event.pointerId!==compactPointer.id)return;
    const point=compactDragPoint(event);
    if(compactPointer.moved)sendCompactDrag('end',point.x,point.y);
    compactPointer=null;
    document.body.classList.remove('meeting-dragging');
  };
  addEventListener('pointerup',end);
  addEventListener('pointercancel',end);
  addEventListener('resize',placeStandaloneCompact);
}
function syncCompactView(){
  const compact=compactRequested && !document.fullscreenElement && !document.body.classList.contains('expanded');
  const barOnly=compact && barOnlyRequested;
  if(compact===document.body.classList.contains('meeting-compact') &&
     barOnly===document.body.classList.contains('meeting-bar-only'))return;
  document.body.classList.toggle('meeting-bar-only',barOnly);
  if(compact && selectedPanel)panel('');
  document.body.classList.toggle('meeting-compact',compact);
  syncCompactPicture();
  for(const id of ['popup','extras','waiting-menu','link-menu','compact-menu'])byId(id).hidePopover();
  if(!compact){
    document.body.classList.remove('meeting-dragging');
    compactPointer=null;
    placeStandaloneCompact();
  }
  if(compact)notifyCompactPanel();
}
function setCallView(active){
  byId('popup').hidePopover();
  for(const id of ['extras','waiting-menu','link-menu'])byId(id).hidePopover();
  if(active)byId('settings').prepend(byId('device-row'));
  else byId('setup').append(byId('device-row'));
  document.querySelector('footer').hidden=!active;
  if(window.parent!==window){
    byId('leave-workspace').hidden=!active;
    // A preview or waiting ticket has no admitted participant in this room.
    const joined=Boolean(active && session?.id && !session.waiting && !byId('stage').hidden);
    window.parent.postMessage({type:'briq-meeting-active',active:joined,room},'*');
  }
  document.querySelector('header').hidden=!active && byId('leave-workspace').hidden;
  byId('call-info').hidden=!active;
  syncCompactPicture();
  clearInterval(durationTimer);
  if(active){
    callOccurrence=session.startedAt || Date.now();
    meetingStart=performance.now()-Math.max(0,Date.now()-callOccurrence);
    meetingExit.remember(exitDetails(session));
    if(!hostKey && window.parent!==window){
      window.parent.postMessage({type:'briq-meeting-admitted',room,startedAt:callOccurrence,
        attendanceToken:session.attendanceToken,participants:[byId('name').value,...session.peers.map(peer=>peer.name)]},location.origin);
    }
    if(hostKey && window.parent!==window){
      hostAttendance={startedAt:callOccurrence,people:new Map([
        [session.id,byId('name').value],...session.peers.map(peer=>[peer.id,peer.name])
      ])};
      reportAttendance();
    }
    reportLiveParticipants();
    renderDuration();
    durationTimer=setInterval(renderDuration,1000);
  }
  syncNameField();
  byId('compact-menu').hidePopover();
  if(active)byId('clock').after(byId('lobby-mode'),byId('invite'),byId('chat-button'),byId('more'));
  else byId('invite-team').after(byId('invite'));
  const invite=byId('invite');
  invite.onclick=active?null:copyInvite;
  invite.popoverTargetElement=active?byId('link-menu'):null;
  if(!active)invite.removeAttribute('aria-expanded');
  invite.lastChild.textContent=active?'':'Copy link';
  invite.title=active?'Invite link':'Copy link';
  invite.setAttribute('aria-label',invite.title);
  if(!active){
    if(document.fullscreenElement)document.exitFullscreen().catch(()=>{});
    document.body.classList.remove('expanded');
    for(const id of ['audio','video'])byId('preview-tools').insertBefore(byId(id),byId('picture'));
    byId('extras').hidden=true;
    document.querySelector('main').append(byId('downloads'));
  }else{
    byId('audio-options').before(byId('audio'));
    byId('video-options').before(byId('video'));
    byId('extras').hidden=false;byId('extras').append(byId('downloads'));
  }
}
async function applySpeaker(video){
  if(video.setSinkId && video.sinkId!==byId('speakers').value)try{await video.setSinkId(byId('speakers').value);}catch(error){say(error.message);}
}
function setupMeetingUI(){
  const name=byId('name'),popup=byId('popup'),extras=byId('extras');
  if(!document.querySelector('meta[name="briq-meeting-origin"]') && location.hostname!=='meet.briq.sh'){
    try { name.value=localStorage.getItem('synchronous.displayName') || ''; } catch {}
  }
  const identity=()=>preview.querySelector('.initial').textContent=initials(name.value);
  name.oninvalid=event=>{
    event.preventDefault();
    name.setAttribute('aria-invalid','true');
    say('Enter your name to join.');
    name.focus();
  };
  name.oninput=()=>{
    name.dataset.edited='true';
    if(name.hasAttribute('aria-invalid')){name.removeAttribute('aria-invalid');say('');}
    identity();
  };
  identity();
  byId('clock').prepend(meetingIcon('recent'));
  byId('close-panel').replaceChildren(meetingIcon('close'));
  const settingsTranscript=byId('settings-transcript'), settingsCaptions=byId('settings-captions');
  settingsTranscript.prepend(meetingIcon('transcript'));
  settingsTranscript.append(meetingIcon('chevronDown'));
  settingsCaptions.prepend(meetingIcon('captions'));
  settingsCaptions.append(meetingIcon('chevronDown'));
  for(const [id,key] of Object.entries({'invite-team':'invite',invite:'link'}))byId(id).prepend(meetingIcon(key));
  byId('invite-team').disabled=!validRoom || location.protocol==='file:';
  byId('invite-team').onclick=async()=>{
    const url=new URL(meetingLinks.invite(room));
    if(navigator.share){
      try{await navigator.share({title:'Briq meeting',url:url.href});return;}
      catch(error){if(error.name==='AbortError')return;}
    }
    location.href='mailto:?subject=Briq%20meeting&body='+encodeURIComponent('Join my meeting: '+url.href);
  };
  const mirror=byId('mirror');
  const syncMirror=()=>preview.classList.toggle('mirrored',mirror.checked);
  mirror.onchange=syncMirror;
  syncMirror();
  byId('test-sound').onclick=async()=>{
    const ctx=new AudioContext();
    try{
      if(ctx.setSinkId && byId('speakers').value)await ctx.setSinkId(byId('speakers').value);
      const tone=ctx.createOscillator(),volume=ctx.createGain();
      volume.gain.value=.05;tone.connect(volume).connect(ctx.destination);
      tone.onended=()=>ctx.close();tone.start();tone.stop(ctx.currentTime+.35);
    }catch(e){ctx.close();say(e.message);}
  };
  for(const [id,key] of Object.entries({mics:'audio',speakers:'speaker',cameras:'video',background:'picture'})){
    const select=byId(id);
    select.before(meetingIcon(key));select.after(meetingIcon('chevronDown'));
  }
  byId('speakers').onchange=()=>peers.forEach(p=>applySpeaker(p.tile.querySelector('video')));
  byId('background').onchange=()=>{
    preview.dataset.background=byId('background').value;
    if(rawCamera)updateCamera().catch(e=>say(e.message));
    peers.forEach(member=>sendVisual(member,'background:'+preview.dataset.background));
  };
  if(!HTMLMediaElement.prototype.setSinkId){
    byId('speakers').disabled=true;
    byId('speakers').title='Select the output device in system settings';
  }
  const update=()=>refreshDevices().catch(e=>say(e.message));
  update();navigator.mediaDevices?.addEventListener('devicechange',update);
  const privateMode=byId('access-private'),publicMode=byId('access-public');
  privateMode.prepend(meetingIcon('lock'));
  publicMode.prepend(meetingIcon('unlock'));
  function setAccess(locked){
    privateMode.setAttribute('aria-pressed',String(locked));
    publicMode.setAttribute('aria-pressed',String(!locked));
    byId('meeting-access-help').textContent=locked?'Guests will join the waiting room.':'Guests will join the meeting.';
  }
  privateMode.onclick=()=>setAccess(true);
  publicMode.onclick=()=>setAccess(false);
  let menuTrigger;
  popup.addEventListener('beforetoggle',event=>{
    if(event.newState==='closed')menuTrigger?.setAttribute('aria-expanded','false');
  });
  function menu(anchor,items){
    if(popup.matches(':popover-open'))popup.hidePopover();
    const settingsPicker=byId('settings').contains(anchor);
    popup.classList.toggle('settings-picker',settingsPicker);
    popup.style.minWidth=settingsPicker?anchor.offsetWidth+'px':'';
    popup.classList.toggle('reaction-picker',anchor.id==='smile' || anchor.id==='smile-options');
    popup.replaceChildren();
    for(const [label,action,selected] of items){
      const button=document.createElement('button');button.textContent=label;
      if(selected!==undefined)button.setAttribute('aria-pressed',String(selected));
      if(settingsPicker && selected)button.append(meetingIcon('check'));
      button.onclick=async()=>{popup.hidePopover();try{await action();}catch(error){say(error.message);}};
      popup.append(button);
    }
    menuTrigger=anchor;
    anchor.setAttribute('aria-expanded','true');
    popup.showPopover();
    const r=(document.body.classList.contains('meeting-compact') && !settingsPicker ? byId('compact-more') : anchor).getBoundingClientRect();
    popup.style.left=Math.max(6,Math.min(r.left,innerWidth-popup.offsetWidth-6))+'px';
    const below=r.bottom+6;
    const placeAbove=r.top>popup.offsetHeight+10 && (!settingsPicker || below+popup.offsetHeight>innerHeight-4);
    popup.style.top=(placeAbove?r.top-popup.offsetHeight-6:Math.max(4,Math.min(innerHeight-popup.offsetHeight-4,below)))+'px';
  }
  function transcriptItems(){
    const items=[[selectedPanel==='transcript'?'Close transcript':'Open transcript',()=>panel('transcript')]];
    if(session)items.push([
      transcriptionSelected()?'Stop transcription':'Enable transcription',toggleMeetingTranscription
    ]);
    if(transcriptEntries.length)items.push(
      ['Copy transcript',()=>copyTranscriptText(visibleTranscriptText() || 'No transcript')],
      ['Add summary to notes',addSummaryToNotes]
    );
    const options=byId('transcript-options');
    items.push(['Transcript options',()=>{
      if(selectedPanel!=='settings')panel('settings');
      options.hidden=false;
      options.scrollIntoView({block:'nearest'});
    }]);
    return items;
  }
  settingsTranscript.onclick=()=>menu(settingsTranscript,transcriptItems());
  settingsCaptions.onclick=()=>menu(settingsCaptions,[
    ['On',()=>setCaptionVisibility(true),captionsVisible],
    ['Off',()=>setCaptionVisibility(false),!captionsVisible]
  ]);
  function choices(id){
    const select=byId(id);
    return [...select.options].map(o=>[(o.selected?'✓ ':'')+(o.value?o.text:id==='background'?'None':'System default'),()=>{
      select.value=o.value;select.dispatchEvent(new Event('change'));
    }]);
  }
  const picture=control('picture','Choose background',()=>menu(picture,choices('background')),'preview-tools');
  const backgrounds=control('picture','Backgrounds',()=>menu(backgrounds,choices('background')),'media-controls');
  backgrounds.id='backgrounds';
  const full=control('fullscreen','Fullscreen',async()=>{
    if(document.fullscreenElement)return document.exitFullscreen();
    if(document.fullscreenEnabled)return document.documentElement.requestFullscreen();
    full.setAttribute('aria-pressed',String(document.body.classList.toggle('expanded')));
    syncCompactView();
  },'room-controls');
  document.onfullscreenchange=()=>{
    syncCompactView();
    full.setAttribute('aria-pressed',String(Boolean(document.fullscreenElement)));
    full.title=document.fullscreenElement?'Exit fullscreen':'Fullscreen';
    full.setAttribute('aria-label',full.title);
  };
  async function setView(mode){
    if(mode==='Fullscreen'){
      if(!document.fullscreenElement && !document.body.classList.contains('expanded'))full.click();
      return;
    }
    if(document.fullscreenElement)await document.exitFullscreen();
    document.body.classList.remove('expanded');
    full.setAttribute('aria-pressed','false');
    const barOnly=mode==='Minimize';
    const minimize=barOnly || mode==='Miniplayer';
    if(window.parent!==window){
      window.parent.postMessage({type:minimize?'briq-meeting-minimize':'briq-meeting-expand',barOnly},'*');
    }else{
      compactRequested=minimize;
      barOnlyRequested=barOnly;
      syncCompactView();
    }
  }
  addEventListener('message',async event=>{
    if(window.parent===window || event.source!==window.parent || event.data?.type!=='briq-close-meeting-tab')return;
    if(!session)return closeMeetingView();
    if(!await leaveMeeting())window.parent.postMessage({type:'briq-meeting-close-canceled'},event.origin);
  });
  async function closeMeetingView(){
    if(session){
      // The workspace closes the frame when it receives the normal exit notice.
      if(!await leaveMeeting() || window.parent!==window)return;
    }else{
      leave();
      if(window.parent!==window){
        window.parent.postMessage({type:'briq-meeting-closed'},'*');
        return;
      }
    }
    location.replace('/meetings');
  }
  const viewItems=()=>['Fullscreen','Window','Miniplayer','Minimize'].map(mode=>[mode,()=>setView(mode)]);
  const waitingView=byId('waiting-view');
  waitingView.append(meetingIcon('fullscreen'));
  waitingView.onclick=()=>menu(waitingView,viewItems());
  const back=byId('leave-workspace');
  back.onclick=()=>{
    if(session)return setView('Miniplayer');
    window.parent.postMessage({type:'briq-meeting-closed'},'*');
  };
  const reactionItems=()=>reactionChoices.map(emoji=>[emoji,()=>{
    selectedReaction=selectedReaction===emoji?'':emoji;
    showReaction(preview,selectedReaction);
    peers.forEach(member=>sendVisual(member,selectedReaction || 'reaction:clear'));
  },selectedReaction===emoji]);
  const reactions=control('smile','Reactions',()=>menu(reactions,reactionItems()),'room-controls');
  const bar=byId('media-controls');
  for(const [id,label,items] of [
    ['record','Recording options',()=>[[recording?'Stop recording':'Start recording',()=>byId('record').click()],['Download meeting archive',()=>byId('export-meeting').click()]]],
    ['audio','Audio options',()=>[['Test speaker',()=>byId('test-sound').click()],...choices('mics').map(([k,a])=>['Mic · '+k,a]),...choices('speakers').map(([k,a])=>['Speaker · '+k,a])]],
    ['video','Camera options',()=>[...choices('cameras'),['Backgrounds',()=>menu(byId('video-options'),choices('background'))],[(mirror.checked?'✓ ':'')+'Mirror my camera',()=>mirror.click()]]],
    ['backgrounds','Background options',()=>choices('background')],
    ['screen','Sharing options',()=>sharing?[['Stop sharing',()=>toggleScreen()]]:['browser','window','monitor'].map((surface,i)=>[['Share tab','Share window','Share screen'][i],()=>toggleScreen(surface)])],
    ['fullscreen','Fullscreen options',viewItems],
    ['smile','Reaction options',reactionItems],
    ['transcript-button','Transcript options',transcriptItems]
  ]){
    const pair=document.createElement('div');pair.className='pair';
    const arrow=document.createElement('button');arrow.id=id+'-options';arrow.title=label;
    arrow.setAttribute('aria-label',label);arrow.append(meetingIcon('chevronDown'));
    arrow.onclick=()=>menu(arrow,items());pair.append(byId(id),arrow);bar.append(pair);
  }

  const more=control('more','More options',()=>{},'room-controls');
  more.onclick=null;
  function anchorMenu(trigger,menu){
    trigger.popoverTargetElement=menu;
    function position(){
      const rect=(document.body.classList.contains('meeting-compact')?byId('compact-more'):trigger).getBoundingClientRect(),above=rect.top>innerHeight/2;
      menu.style.right=Math.max(6,Math.min(innerWidth-rect.right,innerWidth-menu.offsetWidth-6))+'px';
      menu.style.top=above?'auto':rect.bottom+6+'px';
      menu.style.bottom=above?innerHeight-rect.top+6+'px':'auto';
      menu.style.maxHeight=Math.max(0,(above?rect.top:innerHeight-rect.bottom)-12)+'px';
    }
    menu.addEventListener('beforetoggle',event=>{
      trigger.setAttribute('aria-expanded',String(event.newState==='open'));
      if(event.newState==='open')requestAnimationFrame(position);
    });
    addEventListener('resize',()=>{if(menu.matches(':popover-open'))position();});
  }
  const mini=byId('compact-menu'),miniMore=byId('compact-more');
  const restore=()=>setView('Window');
  const fullscreen=()=>document.fullscreenEnabled ? full.click() : restore();
  const displayOptions=()=>menu(miniMore,viewItems());
  byId('compact-title').onclick=()=>{
    if(compactDragMoved){compactDragMoved=false;return;}
    restore();
  };
  const compactFull=byId('compact-full'),compactOptions=byId('compact-options');
  compactFull.append(meetingIcon('fullscreen'));
  compactFull.onclick=fullscreen;
  compactOptions.append(meetingIcon('chevronDown'));
  compactOptions.onclick=()=>menu(compactOptions,viewItems());
  setupCompactDrag();
  miniMore.append(meetingIcon('more'));
  anchorMenu(miniMore,mini);
  mini.addEventListener('toggle',notifyCompactPanel);
  for(const id of ['popup','waiting-menu','link-menu','extras']){
    byId(id).addEventListener('toggle',()=>{
      if(document.body.classList.contains('meeting-bar-only'))notifyCompactPanel();
    });
  }
  // Keep device selection, host permissions and session state in the main controls.
  mini.addEventListener('beforetoggle',event=>{
    if(event.newState!=='open')return;
    mini.replaceChildren();
    function item(icon,label,action,options){
      const row=document.createElement('div');
      function add(name,run){
        const button=document.createElement('button');
        button.type='button';
        button.setAttribute('aria-label',name);
        if(icon==='record' && byId('record').disabled){
          button.disabled=true;
          button.title=byId('record').title;
        }
        button.onclick=()=>{mini.hidePopover();run();};
        row.append(button);
        return button;
      }
      const button=add(label,action);
      button.append(meetingIcon(icon),label);
      if(options)add(label+' options',options).append(meetingIcon('chevronDown'));
      if(icon==='leave')row.className='compact-exit';
      mini.append(row);
      return button;
    }
    const click=id=>()=>byId(id).click();
    const media=(id,label)=>item(id,label,click(id),click(id+'-options'));
    if(session){
      media('audio',byId('audio').title);
      media('video',byId('video').title);
      media('screen',sharing?'Stop sharing':'Share screen');
      if(!byId('record').hidden)media('record',recording?'Stop recording':'Record meeting');
      item('chat','Meeting chat',click('chat-button'));
      item('people','Participants · '+(peers.size+1),click('people-button'));
      if(!byId('lobby-mode').hidden)item('lobby','Waiting room',click('lobby-mode'));
      item('link','Invite link',click('invite'));
      item('smile','Reactions',click('smile-options'));
      item('settings','Settings',click('settings-button'));
      item('hand',raise.title,click('hand'));
      if(!byId('lock').hidden)item('lock',roomInfo.locked?'Unlock meeting':'Lock meeting',click('lock'));
      const downloads=[...byId('downloads').querySelectorAll('button:not([hidden])')];
      if(downloads.length)item('assets','Downloads',()=>menu(miniMore,downloads.map(b=>[b.textContent,click(b.id)])));
    }else{
      item('audio',byId('audio').title,click('audio'),click('audio-options'));
      item('video',byId('video').title,click('video'),click('video-options'));
      if(waitingScreen.hidden)item('invite','Invite teammates',click('invite-team'));
    }
    if(waitingScreen.hidden)item('link','Copy link',copyInvite);
    if(session)item('picture','Backgrounds',click('backgrounds'),click('backgrounds-options'));
    else item('picture','Backgrounds',click('picture'));
    item('fullscreen','Fullscreen',fullscreen,displayOptions);
    item('back','Open meeting',restore);
    if(!waitingScreen.hidden)item('leave','Cancel request',click('cancel-wait'));
    if(session){
      if(roomInfo.host===session.id)item('leave','End meeting for everyone',click('end-meeting'));
      item('leave','Leave meeting',click('leave'));
    }
    requestAnimationFrame(()=>mini.scrollTop=0);
  });
  anchorMenu(more,extras);
  anchorMenu(byId('lobby-mode'),byId('waiting-menu'));
  anchorMenu(byId('invite'),byId('link-menu'));
  byId('link-menu').addEventListener('beforetoggle',e=>{
    if(e.newState==='open')byId('invite-url').value=new URL(meetingLinks.invite(room)).href;
  });
  byId('copy-link').onclick=()=>{
    byId('link-menu').hidePopover();
    return copyInvite();
  };
  control('settings','Settings',()=>panel('settings'),'room-controls').id='settings-button';
  for(const id of ['settings-button','notes-button','assets-button','lock']){
    const button=byId(id);button.append(button.title);extras.append(button);
  }
  extras.addEventListener('click',e=>{if(e.target.closest('button,a'))extras.hidePopover();});
  byId('call-attendance').append(byId('people-button'));
  byId('clock').after(byId('lobby-mode'),byId('chat-button'),more);
  byId('room-controls').append(captionsButton,byId('leave'));
  const raise=byId('hand');
  raise.replaceChildren(raise.title);
  extras.append(raise);
  setCallView(false);
}

// On the workspace domain the client and meeting service deploy separately.
// Older hosts keep the original chat and participant controls.
if(document.querySelector('meta[name="briq-meeting-origin"]')){
  fetch('/api/meeting-settings',{cache:'no-store',signal:AbortSignal.timeout(4500)})
    .then(r=>r.ok?r.json():null).then(settings=>{
      if(!settings?.participant||window.roomScout)return;
      const css=document.createElement('link');
      css.rel='stylesheet';css.href='/participant.css';
      const script=document.createElement('script');
      script.src='/participant.js';
      script.onload=()=>{if(session)window.roomScout?.join(session);};
      document.head.append(css,script);
    }).catch(()=>{});
}

scoutMath.bindComposer(byId('message'),(field,chunk)=>
  !!field._scoutMention||!!meetingScoutParts(field.value)||!!meetingScoutParts(chunk));

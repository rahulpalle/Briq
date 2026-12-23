let meetingOrigin = null;
function isLocalRoom(url) {
  return url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname) && (Boolean(meetingLinks.fromPath(url)) || (url.pathname === '/call.html' && /^#[a-f0-9-]{36}$/i.test(url.hash)));
}
// The workspace serves the current lobby and proxies calls to the configured service.
function meetingPageOrigin(origin) {
  return origin === window.briqMeetingOrigin ? location.origin : origin;
}
function newMeetingLink() {
  const room=crypto.randomUUID();
  const origin=meetingPageOrigin(meetingOrigin || location.origin);
  return origin===location.origin ? meetingLinks.invite(room) : new URL('/call.html#'+room,origin).href;
}
async function loadSynchronousMeetingOrigin(cancel) {
  const timeout=AbortSignal.timeout(8000);
  const signal=cancel?AbortSignal.any([cancel,timeout]):timeout;
  const response=await fetch('/api/meeting-settings',{cache:'no-store',signal});
  if(!response.ok)throw Error('Meeting service unavailable. Try again or enter a meeting URL.');
  const config=await response.json();
  meetingOrigin=config.origin || location.origin;
  if(!safeMeetingUrl(newMeetingLink()))throw Error('The meeting service needs a secure address.');
}
async function createSynchronousRoom() {
  await loadSynchronousMeetingOrigin();
  return newMeetingLink();
}
function meetingRoomId(link) {
  try{
    const target=new URL(link);
    const room=meetingLinks.fromPath(target);
    if(room)return room;
    if(target.pathname==='/call.html' &&
      /^#[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(target.hash))return target.hash.slice(1);
  }catch{}
}
async function reserveScheduledRoom(record, signal) {
  const room=meetingRoomId(record.url);
  if(!room || record.meetingArchiveAccess)return;
  const target=new URL(record.url);
  if(!meetingOrigin)await loadSynchronousMeetingOrigin(signal);
  if(target.origin===location.origin && target.origin!==meetingPageOrigin(meetingOrigin)){
    throw Error('This invite points to the workspace. Create a new Synchronous meeting link to use the configured meeting server.');
  }
  if(target.origin!==meetingOrigin && target.origin!==meetingPageOrigin(meetingOrigin))return;
  const secret=crypto.randomUUID();
  const response=await fetch('/api/meetings/'+room+'/reserve',{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({secret}),signal:signal?AbortSignal.any([signal,AbortSignal.timeout(8000)]):AbortSignal.timeout(8000)
  });
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(result.error || 'Could not reserve the meeting archive.');
  record.meetingArchiveAccess=secret;
}
function organizerMeetingLink(record) {
  const room=meetingRoomId(record.url);
  return room && record.meetingArchiveAccess
    ? new URL('/call.html#'+room+'~'+record.meetingArchiveAccess, new URL(record.url).origin).href
    : record.url;
}
function showAutomaticMeetingArchives(record,area,material) {
  const room=meetingRoomId(record.url);
  if(!room || !record.meetingArchiveAccess)return;
  const section=element('section','','meeting-archives');
  const status=element('p');status.setAttribute('role','status');
  const items=element('div','','record-actions');
  const refresh=button('Refresh meeting materials',load);
  if(!material)section.append(element('h3','Saved meeting materials'));
  section.append(refresh,status,items);
  area.append(section);
  const address='/api/meetings/'+room+'/archive';
  const previews=[];
  let lifetime=new AbortController();
  const dialog=area.closest('dialog');
  dialog?.addEventListener('close',clearPreviews,{once:true});
  function clearPreviews(){
    lifetime.abort();
    for(const clear of previews.splice(0))clear();
  }
  async function read(suffix='',signal=lifetime.signal,timeout=30000){
    const response=await fetch(address+suffix,{headers:{'X-Meeting-Archive':record.meetingArchiveAccess},
      cache:'no-store',signal:AbortSignal.any([signal,AbortSignal.timeout(timeout)])});
    if(!response.ok)throw Error('Could not open saved meeting materials.');
    return response;
  }
  async function download(suffix,name){
    try{
      const blob=await (await read(suffix)).blob();
      downloadFile(name,blob.type,blob);
    }catch(error){status.textContent=error.message;}
  }
  async function load(){
    if(refresh.disabled)return;
    clearPreviews();
    lifetime=new AbortController();
    refresh.disabled=true;
    status.textContent='Checking meeting materials…';
    try{
      const {sessions}=await (await read()).json();
      status.textContent=sessions.length?'':'Materials appear here after a call ends.';
      items.replaceChildren();
      for(const session of sessions){
        if(material==='recordings' && !session.recordings.length)continue;
        const entry=element('details');
        const date=new Date(session.created);
        entry.append(element('summary',date.toLocaleString()));
        if(!material)entry.append(button('Download notes, transcript, chat and files',()=>download('/'+session.id,record.title+' '+date.toISOString().slice(0,10)+'.zip')));
        const sessionPath='/'+session.id;
        const videoPane=element('div','','meeting-recording-preview');
        if((!material || material==='recordings') && session.recordings.length){
          const controls=element('div','','meeting-preview-actions');
          const player=element('div');
          const show=meetingPreviewSlot(player,previews);
          controls.append(element('h4','Recordings'));
          for(const [index,recording] of session.recordings.entries()){
            const name='Recording '+(index+1);
            const play=button('Play '+name.toLowerCase(),()=>show(play,'Loading recording…',async(region,signal,setSource)=>{
              const content=await (await read(sessionPath+'/'+recording.file,signal,120000)).blob();
              const video=element('video');
              video.controls=true;video.playsInline=true;video.preload='metadata';
              video.setAttribute('aria-label',name);
              video.addEventListener('error',()=>{
                if(!signal.aborted)region.replaceChildren(element('p','This recording could not be played in this browser.'));
              },{once:true});
              setSource(video,content.slice(0,content.size,recording.extension==='mp4'?'video/mp4':'video/webm'));
              if(entry.open)video.play().catch(()=>{}); // Native controls are still available if autoplay is blocked.
            }));
            controls.append(play,button('Download '+name.toLowerCase(),()=>download(sessionPath+'/'+recording.file,
              record.title+' recording '+(index+1)+'.'+recording.extension)));
          }
          videoPane.append(controls,player);
        }
        const notes=element('div'), attachments=element('div','','meeting-attachment-pane');
        const discussion=element('div');
        const layout=element('div','','meeting-review-layout');
        layout.append(discussion,attachments);
        const view=button('Retry meeting details',async()=>{
          if(view.disabled)return;
          view.disabled=true;
          try{
            const saved=await (await read(sessionPath+'/summary')).json();
            const transcriptView=meetingTranscriptReview(saved,videoPane);
            if(material)notes.replaceChildren(material==='notes' ? element('pre',saved.notes || 'No notes') : transcriptView);
            else notes.replaceChildren(element('h4','Summary'),element('pre',summarizeMeetingTranscript(saved.transcriptLines || parseMeetingTranscript(saved.transcript),saved.notes || '')),
              element('h4','Notes'),element('pre',saved.notes || 'No notes'),
              element('h4','Transcript'),transcriptView,
              element('h4','Chat'),element('pre',saved.chat || 'No messages'));
            if(!material && saved.files?.length){
              const list=element('div','','meeting-preview-actions'),viewer=element('div');
              const show=meetingPreviewSlot(viewer,previews);
              let archive;
              for(const file of saved.files){
                const open=button(file.name,()=>show(open,'Opening '+file.name+'…',async(region,signal,setSource)=>{
                  archive ||= await (await read(sessionPath,signal)).blob();
                  const zip=await readOfficeArchive(archive,{onlyMember:file.path});
                  const asset=await zip.read(file.path,file.size);
                  if(!asset)throw Error('Could not open '+file.name+'.');
                  await previewMeetingFile(file.name,asset,region,signal,setSource);
                }));
                list.append(open);
              }
              attachments.replaceChildren(element('h4','Assets'),list,viewer);
            }
            view.hidden=true;
          }catch(error){status.textContent=error.message;view.hidden=false;}
          finally{view.disabled=false;}
        });
        view.hidden=true;
        discussion.append(videoPane,view,notes);
        entry.addEventListener('toggle',()=>{
          if(!entry.open)videoPane.querySelector('video')?.pause();
          else if(material!=='recordings' && !notes.childElementCount)view.click();
        });
        entry.append(layout);items.append(entry);
      }
      if(material && !items.childElementCount)status.textContent='No saved '+material+'.';
    }catch(error){status.textContent=error.message;}
    finally{refresh.disabled=false;}
  }
  load();
  return clearPreviews;
}
function meetingTranscriptReview(saved,videoPane){
  const lines=saved.transcriptLines?.length ? saved.transcriptLines : parseMeetingTranscript(saved.transcript);
  if(!lines.length)return element('pre',saved.transcript || 'No transcript');
  const list=element('ol','','meeting-transcript-review');
  const recordings=saved.recordings || [];
  for(const line of lines){
    const item=element('li');
    const seek=recordings.map(recording=>({recording,offset:recordingOffsetMs(line.at,recording)})).find(item=>item.offset!=null);
    const label=element(seek?'button':'span',(line.name || 'Speaker')+': '+line.text);
    if(seek){
      label.type='button';
      label.className='transcript-line';
      label.title='Play from this line';
      label.onclick=async()=>{
        let video=videoPane.querySelector('video');
        if(!video){
          const play=[...videoPane.querySelectorAll('button')].find(button=>/^Play recording/.test(button.textContent));
          play?.click();
          await new Promise(resolve=>{
            const start=Date.now();
            const timer=setInterval(()=>{
              video=videoPane.querySelector('video');
              if(video || Date.now()-start>8000){clearInterval(timer);resolve();}
            },100);
          });
        }
        video=videoPane.querySelector('video');
        if(!video)return;
        const jump=()=>{video.currentTime=seek.offset/1000;video.play().catch(()=>{});};
        if(video.readyState>=1)jump();
        else video.addEventListener('loadedmetadata',jump,{once:true});
      };
    }
    item.append(label);
    list.append(item);
  }
  return list;
}
let meetingArchiveImporting;
async function importFinishedMeetingArchives(){
  if(!workspaceHasServer)return;
  if(meetingArchiveImporting)return meetingArchiveImporting;
  meetingArchiveImporting=(async()=>{
    const snapshot=()=>files.map(file=>file.id+':'+file.updated).join('|');
    const before=snapshot();
    const records=(typeof workspaceRecords==='undefined'?[]:workspaceRecords).filter(record=>record.type==='meeting' && record.meetingArchiveAccess && meetingRoomId(record.url));
    for(const record of records){
      try{
        const room=meetingRoomId(record.url);
        const response=await fetch('/api/meetings/'+room+'/archive',{headers:{'X-Meeting-Archive':record.meetingArchiveAccess},cache:'no-store',signal:AbortSignal.timeout(8000)});
        if(!response.ok)continue;
        const {sessions}=await response.json();
        for(const session of sessions || []){
          const zip=await fetch('/api/meetings/'+room+'/archive/'+session.id,{headers:{'X-Meeting-Archive':record.meetingArchiveAccess},cache:'no-store',signal:AbortSignal.timeout(30000)});
          if(!zip.ok)continue;
          await saveMeetingArchive(record,await zip.blob(),{background:true});
          const summary=await fetch('/api/meetings/'+room+'/archive/'+session.id+'/summary',{headers:{'X-Meeting-Archive':record.meetingArchiveAccess},cache:'no-store',signal:AbortSignal.timeout(8000)});
          if(summary.ok)await saveMeetingRecapNote(record,await summary.json(),session.created,{background:true});
        }
      }catch{}
    }
    if(snapshot()!==before && view==='Meetings' && !$('file-action-dialog')?.open)render();
  })().finally(()=>{meetingArchiveImporting=null;});
  return meetingArchiveImporting;
}
async function saveMeetingRecapNote(record,saved,created,{background=false}={}){
  const transcript=(saved.transcript || '').trim();
  const notes=(saved.notes || '').trim();
  if(!transcript && !notes)return null;
  const body=meetingNoteBody({notes:saved.notes,transcript:saved.transcript,entries:saved.transcriptLines});
  const stamp=created ? new Date(created).toLocaleString() : new Date().toLocaleString();
  const previous=files.find(file=>file.meetingId===record.id && !file.trash && file.type==='Note' && !file.meetingArchiveKey);
  if(previous){
    const current=previous.content || '';
    if(current.includes(body) || (transcript && current.includes(transcript)))return previous;
    if(!transcript && notes && current.includes(notes) && !/No transcript/.test(current))return previous;
    const content=!current.trim() || /No transcript/.test(current) && /No notes/.test(current)
      ? body
      : current.trim()+'\n\n'+stamp+'\n'+body;
    const next={...previous,content,updated:Date.now()};
    save(files.map(file=>file.id===previous.id?next:file),{background});
    return next;
  }
  const note=create('Note',record.title+' · Meeting notes',body);
  note.meetingId=record.id;
  note.note={labels:['Meetings'],items:[]};
  save([...files,note],{background});
  return note;
}
function meetingPreviewSlot(host,cleanups){
  let current, selected;
  function clear(){
    host.querySelector('video')?.pause();
    current?.abort();
    if(selected){
      selected.setAttribute('aria-pressed','false');
      selected=null;
    }
    host.replaceChildren();
  }
  cleanups.push(clear);
  return async (trigger,message,render)=>{
    clear();
    selected=trigger;trigger.setAttribute('aria-pressed','true');
    current=new AbortController();
    const signal=current.signal;
    const status=element('p',message);status.setAttribute('role','status');
    host.replaceChildren(status);
    function setSource(view,blob,fragment=''){
      signal.throwIfAborted();
      const url=URL.createObjectURL(blob);
      signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
      view.src=url+fragment;
      host.replaceChildren(view);
    }
    try{await render(host,signal,setSource);}
    catch(error){
      if(!signal.aborted)host.replaceChildren(element('p',error.message || 'Preview unavailable.'));
    }
  };
}
async function previewMeetingFile(name,asset,region,signal,setSource){
  const extension=name.split('.').at(-1).toLowerCase();
  if(['txt','md','csv'].includes(extension)){
    const text=await asset.text();
    signal.throwIfAborted();
    const preview=extension==='csv'?meetingCsvPreview(text):element('pre',text || 'Empty file');
    region.replaceChildren(element('h5',name),preview);
    return;
  }
  const pdf=extension==='pdf'?asset:await officePreviewPdf(asset,extension,AbortSignal.any([signal,AbortSignal.timeout(90000)]));
  if(await pdf.slice(0,5).text()!=='%PDF-')throw Error('This file could not be rendered as a PDF.');
  const frame=element('iframe','','meeting-file-preview');
  frame.title=name+' preview';
  setSource(frame,pdf.slice(0,pdf.size,'application/pdf'),'#navpanes=0&view=FitH');
}
function meetingCsvPreview(text){
  try{
    const [columns,...rows]=parseCSV(text);
    const region=element('div');
    region.append(reportTable(columns.slice(0,40),rows.slice(0,200).map(row=>row.slice(0,40))));
    if(rows.length>200 || [columns,...rows].some(row=>row.length>40))region.append(element('p','Showing the first 200 rows and 40 columns.'));
    return region;
  }catch{return element('pre',text || 'Empty file');}
}
function meetingDestination(value) {
  const raw = value.trim();
  if(meetingLinks.decode(raw))return meetingLinks.invite(meetingLinks.decode(raw));
  if (/^[a-z]{3}-[a-z]{4}-[a-z]{3}$/i.test(raw)) return 'https://meet.google.com/' + raw.toLowerCase();
  try {
    const url = new URL(raw);
    return safeMeetingUrl(url.href) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}
function nativeCallUrl(link) {
  try {
    const target = new URL(link, location.href);
    const codeRoom=meetingLinks.fromPath(target);
    if(codeRoom)return new URL('/call.html#'+codeRoom,location.origin);
    const [room] = target.hash.slice(1).split('~');
    if (target.pathname !== '/call.html' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(room)) return null;
    if (target.username || target.password) return null;
    if (!(target.protocol === 'https:' || isLocalRoom(new URL('/call.html#' + room, target.origin)))) return null;
    return target;
  } catch { return null; }
}
function meetingCallStage() {
  return document.getElementById('meeting-call-stage');
}
function meetingCallOpen() {
  const stage = meetingCallStage();
  return Boolean(stage && !stage.hidden);
}
let meetingCallMinimized = false;
let lastMeetingCallView = null;
function postMeetingCallState(stage=meetingCallStage()) {
  if (!stage || stage.hidden) return;
  const frame = stage.querySelector('iframe');
  const target = nativeCallUrl(frame?.src);
  if (!target || ![location.origin, meetingOrigin].includes(target.origin)) return;
  const room = target.hash.slice(1).split('~')[0];
  const title = workspaceRecords.find(item => item.type === 'meeting' && meetingRoomId(item.url) === room)?.title;
  const displayName = workspaceStorage.getItem('synchronous.displayName') || window.briqIdentity?.name || '';
  const compact = stage.classList.contains('meeting-call-compact');
  frame.contentWindow.postMessage({type:'briq-meeting-display', displayName, theme:document.documentElement.dataset.theme, title}, target.origin);
  frame.contentWindow.postMessage({type:'briq-meeting-compact', compact}, target.origin);
}
function fitMeetingCallStage(stage=meetingCallStage()) {
  if (!stage || stage.hidden) return;
  if (stage.classList.contains('meeting-call-compact')) {
    const narrow = matchMedia('(max-width:700px)').matches;
    const inset = narrow ? 10 : 16;
    stage.style.left = 'auto';
    stage.style.right = inset + 'px';
    stage.style.top = 'auto';
    stage.style.bottom = inset + 'px';
    stage.style.width = narrow ? 'min(280px, calc(100vw - 20px))' : 'min(360px, calc(100vw - 32px))';
    stage.style.height = narrow ? '188px' : '228px';
    return;
  }
  const bounds = $('workspace-content').getBoundingClientRect();
  if (!bounds.width) return;
  stage.style.left = Math.max(0, bounds.left) + 'px';
  stage.style.right = Math.max(0, innerWidth - bounds.right) + 'px';
  stage.style.top = Math.max(0, bounds.top) + 'px';
  stage.style.bottom = '0px';
  stage.style.width = '';
  stage.style.height = '';
}
function syncMeetingCallStage() {
  const stage = meetingCallStage();
  if (!stage || stage.hidden) {
    document.body.classList.remove('meeting-call-open', 'meeting-call-compact-open');
    return;
  }
  if (view === 'Meetings' && lastMeetingCallView && lastMeetingCallView !== 'Meetings') meetingCallMinimized = false;
  lastMeetingCallView = view;
  const compact = meetingCallMinimized || view !== 'Meetings';
  stage.classList.toggle('meeting-call-compact', compact);
  document.body.classList.toggle('meeting-call-open', !compact);
  document.body.classList.toggle('meeting-call-compact-open', compact);
  const back = stage.querySelector('#meeting-call-back');
  const expand = stage.querySelector('#meeting-call-expand');
  if (back) back.hidden = compact;
  if (expand) expand.hidden = !compact;
  fitMeetingCallStage(stage);
  postMeetingCallState(stage);
}
function expandMeetingCall() {
  if (!meetingCallOpen()) return;
  meetingCallMinimized = false;
  if (view !== 'Meetings') navigate('Meetings');
  else syncMeetingCallStage();
}
function minimizeMeetingCall() {
  if (!meetingCallOpen()) return;
  meetingCallMinimized = true;
  syncMeetingCallStage();
}
function closeNativeMeeting() {
  const stage = meetingCallStage();
  if (!stage) return;
  const frame = stage.querySelector('iframe');
  frame.src = 'about:blank';
  stage.hidden = true;
  stage.classList.remove('meeting-call-compact');
  meetingCallMinimized = false;
  delete stage.dataset.code;
  workspaceNavigation.changed();
  document.body.classList.remove('meeting-call-open', 'meeting-call-compact-open');
  importFinishedMeetingArchives().catch(()=>{});
}
function ensureMeetingCallStage() {
  let stage = document.getElementById('meeting-call-stage');
  if (stage) return stage;
  stage = element('section', '', 'meeting-call-stage');
  stage.id = 'meeting-call-stage';
  stage.hidden = true;
  stage.setAttribute('aria-label', 'Video meeting');
  const bar = element('div', '', 'meeting-call-bar');
  const back = button('Back to meetings', closeNativeMeeting);
  back.id = 'meeting-call-back';
  const expand = button('Return to meeting', expandMeetingCall);
  expand.id = 'meeting-call-expand';
  expand.hidden = true;
  const minimize = button('Minimize meeting', minimizeMeetingCall);
  minimize.id = 'meeting-call-minimize';
  bar.append(back, expand, minimize);
  const frame = element('iframe');
  frame.id = 'meeting-call-frame';
  function syncDisplay(){
    postMeetingCallState(stage);
  }
  frame.addEventListener('load',syncDisplay);
  addEventListener('synchronous-theme',syncDisplay);
  frame.title = 'Video meeting';
  frame.allow = 'camera; microphone; display-capture; autoplay; fullscreen; clipboard-write';
  frame.setAttribute('allowfullscreen', '');
  stage.append(bar, frame);
  document.body.append(stage);
  // Direct meeting routes share the window with the workspace navigation.
  // Split tabs already have their own viewport below the tab strip.
  const fit=()=>fitMeetingCallStage(stage);
  const observer=new ResizeObserver(fit);
  observer.observe($('workspace-content'));
  observer.observe(document.body);
  new MutationObserver(fit).observe(stage,{attributeFilter:['hidden']});
  addEventListener('resize',fit);
  addEventListener('message', event => {
    if (event.data?.type !== 'briq-meeting-closed') return;
    const current = document.getElementById('meeting-call-frame');
    if (!current || event.source !== current.contentWindow) return;
    try { if (event.origin !== new URL(current.src).origin) return; } catch { return; }
    closeNativeMeeting();
  });
  return stage;
}
function openNativeMeeting(href) {
  const target = nativeCallUrl(href);
  if (!target) return false;
  const stage = ensureMeetingCallStage();
  const frame = stage.querySelector('iframe');
  frame.dataset.meetingOrigin = target.origin;
  frame.src = meetingPageOrigin(target.origin) === target.origin
    ? target.href : new URL('/call.html' + target.hash, location.origin).href;
  if(target.origin===location.origin || target.origin===window.briqMeetingOrigin){
    stage.dataset.code=meetingLinks.encode(target.hash.slice(1).split('~')[0]);
  }else delete stage.dataset.code;
  stage.hidden = false;
  meetingCallMinimized = false;
  workspaceNavigation.changed();
  syncMeetingCallStage();
  $('file-action-dialog')?.close();
  return true;
}
window.syncMeetingCallStage = syncMeetingCallStage;
window.meetingCallOpen = meetingCallOpen;
document.addEventListener('workspace-page-navigated', () => syncMeetingCallStage());
async function ensureBriqMeetingLink(record) {
  if (nativeCallUrl(record.url) || nativeCallUrl(organizerMeetingLink(record))) {
    if (meetingRoomId(record.url) && !record.meetingArchiveAccess) {
      await reserveScheduledRoom(record);
      const saved = persistRecords(recordsKey, workspaceRecords, workspaceRecords.map(item => item.id === record.id ? record : item));
      if (saved) workspaceRecords = saved;
    }
    return organizerMeetingLink(record);
  }
  const next = {...record, url: await createSynchronousRoom()};
  delete next.meetingArchiveAccess;
  await reserveScheduledRoom(next);
  if (record.id) {
    const saved = persistRecords(recordsKey, workspaceRecords, workspaceRecords.map(item => item.id === record.id ? next : item));
    if (!saved) throw Error('Could not save the meeting room.');
    workspaceRecords = saved;
    Object.assign(record, next);
  }
  return organizerMeetingLink(record);
}
function meetingAnchor(name,url) {
  const link = element('a',name,'join-meeting'); link.href = url;
  const target=nativeCallUrl(url);
  if (target) {
    if (meetingPageOrigin(target.origin)!==target.origin) link.href=new URL('/call.html'+target.hash,location.origin).href;
    link.addEventListener('click', event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button) return;
      event.preventDefault();
      openNativeMeeting(url);
    });
  } else {
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
  }
  return link;
}
function renderMeetingLobby(host, toolbar, meetingSaved) {
  const canHost = workspaceHasServer || window.briqNativeMeetings;
  const trigger = ribbonTool('Host meeting','video',()=>{
    if(canHost)saveRoom(true);
    else workspaceAlert(location.protocol==='file:'?'Open Meetings from the running workspace to start a video call.':'The meeting service is unavailable.');
  });
  trigger.classList.add('meeting-launch-trigger');
  const invite = element('div','','meeting-invite'); invite.hidden = true;
  const later = ribbonTool('Create invite link','link',() => saveRoom(false),true);
  async function saveRoom(startNow) {
    trigger.disabled=later.disabled=true;
    try{
      const now=new Date(), end=new Date(now.getTime()+(parseInt(briqPreferences.get('duration'),10)||60)*60000);
      const record={id:crypto.randomUUID(),type:'meeting',title:'Instant meeting',
        when:calendarTime(now,false),end:calendarTime(end,false),allDay:false,url:await createSynchronousRoom()};
      await reserveScheduledRoom(record);
      const saved=persistRecords(recordsKey,workspaceRecords,[...workspaceRecords,record]);
      if(!saved)return;
      workspaceRecords=saved;
      meetingSaved();
      trigger.focus({preventScroll:true});
      const organizer=organizerMeetingLink(record);
      if(startNow){openNativeMeeting(organizer);return;}
      invite.hidden=false;invite.replaceChildren();
      const address=field('Meeting link','input',record.url,invite);address.readOnly=true;
      invite.append(button('Copy link',async()=>{
        try{await navigator.clipboard.writeText(record.url);}catch{address.select();}
      }),meetingAnchor('Start as host',organizer));
      if(isLocalRoom(new URL(record.url)))invite.append(element('p','This room is accessible on this computer.'));
    }catch(error){workspaceAlert(error.message || 'Could not create the meeting.');}
    finally{trigger.disabled=later.disabled=false;}
  }
  const providers = element('div','','meeting-providers');

  const join = element('form','','meeting-join');
  const address = element('input'); address.required = true; address.placeholder = 'Meeting link or Google Meet code'; address.setAttribute('aria-label',address.placeholder);
  address.oninput = () => address.setCustomValidity('');
  const submit = element('button','Join'); submit.type = 'submit';
  const joinMenu=libraryPopup('Join a meeting','link');
  joinMenu.panel.classList.add('meeting-join-popup');
  join.append(address,submit);
  let joinPopupAnchor=joinMenu.trigger;
  function placeJoinPopup(){
    const row=joinPopupAnchor.closest('.empty-meeting-actions') || joinPopupAnchor.closest('.call-hub-actions') || joinPopupAnchor;
    const rect=row.getBoundingClientRect();
    const width=Math.min(360,window.innerWidth-16);
    const centered=Boolean(joinPopupAnchor.closest('.empty-meeting-actions'));
    const left=centered
      ? Math.max(8,Math.min(rect.left+(rect.width-width)/2,window.innerWidth-width-8))
      : Math.max(8,Math.min(rect.right-width,window.innerWidth-width-8));
    joinMenu.panel.style.width=width+'px';
    joinMenu.panel.style.left=left+'px';
    joinMenu.panel.style.top=rect.bottom+8+'px';
    joinMenu.panel.style.bottom='auto';
    joinMenu.panel.style.maxHeight=Math.max(64,window.innerHeight-rect.bottom-16)+'px';
  }
  function openJoinPopup(anchor=joinMenu.trigger){
    joinPopupAnchor=anchor;
    if(joinMenu.panel.matches(':popover-open'))placeJoinPopup();
    else joinMenu.trigger.click();
  }
  joinMenu.trigger.addEventListener('click',event=>{if(event.isTrusted)joinPopupAnchor=joinMenu.trigger;});
  joinMenu.panel.addEventListener('beforetoggle',event=>{if(event.newState==='open')placeJoinPopup();});
  joinMenu.panel.addEventListener('toggle',()=>{if(joinMenu.panel.matches(':popover-open')){placeJoinPopup();address.focus();}});
  join.onsubmit = e => { e.preventDefault(); const link = meetingDestination(address.value); if (link) {
      if (nativeCallUrl(link)) openNativeMeeting(link);
      else meetingAnchor('Join meeting',link).click();
      joinMenu.panel.hidePopover();
    }
    else {address.setCustomValidity('Enter a valid meeting link or Google Meet code.');address.reportValidity();} };
  if (workspaceHasProviderAPI) providers.append(button('Calendar accounts',calendarAccounts));
  joinMenu.panel.append(join,providers);
  toolbar.append(trigger,joinMenu.trigger,joinMenu.panel);
  host.append(invite);
  return {providers,hostOptions:canHost?[later]:[],openJoinPopup};
}
function openMeetingNote(record, title, body) {
  const previous = files.find(file => file.meetingId === record.id && !file.trash && file.type === 'Note' && !file.meetingArchiveKey);
  if (previous) { $('file-action-dialog').close(); openWorkspaceFile(previous); return; }
  const note = create('Note',title + ' · Meeting notes',body);
  note.meetingId = record.id;
  note.note = {labels:['Meetings'],items:[]};
  if (save([...files,note])) { $('file-action-dialog').close(); openWorkspaceFile(note); }
}

async function saveMeetingArchive(record,blob,{background=false}={}) {
  if(blob.size>30*1024*1024)throw Error('Choose a Synchronous meeting archive up to 30 MB.');
  const archive=await readOfficeArchive(blob);
  const metadata=await archive.read('meeting.json',4096);
  const notes=await archive.read('notes.txt',64000);
  if(!metadata || !notes)throw Error('Choose a ZIP downloaded with Download meeting archive.');
  let details;
  try{details=JSON.parse(await metadata.text());}catch{throw Error('Invalid meeting archive.');}
  const {version,room,created}=details || {};
  if(version!==1 || typeof room!=='string' || !/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(room) ||
    typeof created!=='string' || !Number.isFinite(Date.parse(created))){
    throw Error('Invalid meeting archive.');
  }
  if(record.url){
    const link=new URL(record.url);
    if(meetingRoomId(link.href)!==room)throw Error('This archive belongs to a different meeting room.');
  }
  const digest=archiveHex(await archiveHash(blob));
  const existing=()=>files.find(file=>!file.trash && file.meetingId===record.id && file.meetingArchiveDigest===digest);
  const saved=existing();
  if(saved)return saved;
  const transcript=await archive.read('transcript.txt',200000);
  const note=create('Note',record.title+' · Archive · '+new Date(created).toLocaleString(),meetingNoteBody({
    notes:await notes.text(),transcript:transcript?await transcript.text():''
  }));
  const key=crypto.randomUUID();
  Object.assign(note,{meetingId:record.id,meetingArchiveKey:key,meetingArchiveDigest:digest,
    note:{labels:['Meetings'],items:[]}});
  await writeOfficeRevision(key,blob);
  let committed=false;
  try{
    const duplicate=existing();
    if(duplicate)return duplicate;
    if(!workspaceRecords.some(item=>item.id===record.id))throw Error('This meeting was removed.');
    if(!save([...files,note],{background}))throw Error('The meeting archive could not be saved.');
    committed=true;
    if(window.betaAccount)await betaFlush();
    return note;
  }finally{if(!committed)await removeUnusedOfficeBlob(key).catch(()=>{});}
}

async function downloadMeetingArchive(file) {
  const blob=await readOfficeRevision(file.meetingArchiveKey);
  const url=URL.createObjectURL(blob), link=element('a');
  link.href=url;
  link.download=file.name+'.zip';
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}

function meetingRecordId(record) {
  if (record.provider) return record.provider + ':' + record.remote.id;
  return record.id + (record.scheduleOccurrence ? ':' + record.scheduleOccurrence : '');
}

function localMeetingPeriods() {
  const now = new Date();
  return {
    upcoming: localRecordsFor('Scheduled').filter(record => record.type === 'meeting'),
    past: localRecordsFor('Meetings').filter(record => calendarDate(record.end || record.when) < now).reverse()
  };
}

async function connectedMeetingRecords(provider, period) {
  const start = new Date(), end = new Date();
  if (period !== 'past') end.setDate(end.getDate() + 90);
  if (period !== 'upcoming') start.setDate(start.getDate() - 90);
  const params = new URLSearchParams({start:start.toISOString(), end:end.toISOString()});
  const result = await cloudCalendarRequest(provider + '/events?' + params);
  return result.events.filter(event => safeMeetingUrl(event.join)).map(event => ({
    provider, remote:event, title:event.title, when:event.start, end:event.end,
    allDay:event.allDay, guests:event.guests, url:event.join, location:event.location
  }));
}

const meetingServices=[
  ['Zoom','zoom.us',['zoom.us','zoom.com','zoomgov.com']],
  ['Google Meet','meet.google.com',['meet.google.com']],
  ['Microsoft Teams','teams.microsoft.com',['teams.microsoft.com','teams.live.com','teams.cloud.microsoft']]
];
const hiddenMeetingServices=new Set(JSON.parse(workspaceStorage.getItem('briq.hiddenMeetingServices') || '[]'));
function matchesMeetingServices(record){
  let host;
  try{host=new URL(record.url || record.location).hostname}catch{return true}
  const service=meetingServices.find(([, ,domains])=>domains.some(domain=>host===domain || host.endsWith('.'+domain)));
  return !service || !hiddenMeetingServices.has(service[0]);
}
function renderMeetingsNavigation(ui) {
  const controller = view === 'Meetings' && !activeEditor ? $('local-workspace').querySelector('.call-hub')?.navigation : null;
  const state = controller?.state();
  function invoke(action) {
    if (!closeEditor(() => invoke(action))) return;
    if (view !== 'Meetings' || !$('local-workspace').querySelector('.call-hub')) ui.go('Meetings');
    const current = $('local-workspace').querySelector('.call-hub')?.navigation;
    if (current) action(current);
  }
  const create = ui.disclosure('New', 'plus');
  const instant = create.item('New meeting', 'video', () => invoke(current => current.start()));
  instant.parentElement.classList.add('sidebar-create-menu');
  create.item('Scheduled meeting', 'calendar', () => invoke(current => current.schedule()));
  const period = value => invoke(current => current.period(value));
  const periods = ui.disclosure('All meetings', 'video');
  for(const [name,domain] of meetingServices){
    const input=periods.checkbox(name,workspaceAppIcons[domain],!hiddenMeetingServices.has(name),checked=>{
      if(checked)hiddenMeetingServices.delete(name);else hiddenMeetingServices.add(name);
      workspaceStorage.setItem('briq.hiddenMeetingServices',JSON.stringify([...hiddenMeetingServices]));
      for(const box of document.querySelectorAll('input[data-meeting-service]')){
        if(box.dataset.meetingService===name)box.checked=checked;
      }
      document.querySelector('.call-hub')?.navigation?.updateFilters();
      window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Meetings'}));
    });
    input.dataset.meetingService=name;
  }
  for(const [id,label,icon] of [
    ['all','Directory','directory'],
    ['upcoming','Upcoming','calendar'],
    ['past','Past','recent'],
    ['recordings','Recordings','video'],
    ['transcripts','Transcripts','doc'],
    ['notes','Notes','note']
  ]){
    const row=ui.item(label,icon,()=>period(id),state?.period===id);
    if(id==='past')row.style.marginBottom='12px';
  }
}

function renderMeetings(host) {
  const sources = new Map();
  let requestNumber = 0;
  const status = element('div','','calendar-warning');status.setAttribute('role','status');
  let account='all';
  const accountsMenu=libraryPopup('Accounts','profile','start');
  const accountLabel=element('span','Accounts');
  accountsMenu.trigger.classList.add('meeting-action','meeting-accounts');
  accountsMenu.trigger.append(accountLabel,outlineIcon('chevronDown'));
  function fillAccounts(connected={}){
    const options=[['all','All accounts'],['local',window.briqIdentity?.email || window.betaAccount?.email || 'Briq']];
    for(const [id,label] of Object.entries(calendarNames)){
      if(connected[id]?.connected)options.push([id,connected[id].email || label]);
    }
    if(!options.some(([id])=>id===account))account='all';
    accountsMenu.panel.replaceChildren(...options.map(([id,label])=>{
      const option=button(label,()=>{
        accountsMenu.panel.hidePopover();
        account=id;
        accountLabel.textContent=id==='all'?'Accounts':label;
        fillAccounts(connected);
        selected=key='';
        draw();
      });
      option.setAttribute('aria-pressed',String(id===account));
      if(id===account)accountLabel.textContent=id==='all'?'Accounts':label;
      if(calendarNames[id])option.title=calendarNames[id];
      return option;
    }));
    if(workspaceHasProviderAPI)accountsMenu.panel.append(button('Manage accounts',()=>{
      accountsMenu.panel.hidePopover();calendarAccounts();
    }));
  }
  fillAccounts();
  const search = element('input');
  search.type = 'search';search.placeholder = 'Search meetings';search.setAttribute('aria-label',search.placeholder);
  const saved=workspaceNavigation.restoringPosition?.meeting;
  let period = saved?.period || 'upcoming', sort=saved?.sort || 0;
  search.value=saved?.query || '';
  const actions=element('header','','call-hub-actions');
  actions.append(accountsMenu.trigger,accountsMenu.panel);
  const schedule = ribbonTool('Schedule meeting','calendar',() => editRecord({type:'meeting'}),true);
  const page=element('section','','call-hub');host.append(page);
  const [find,searchField]=agendaSearch(search);
  page.append(actions,searchField);
  const list = element('div','','meeting-list');
  const {providers,hostOptions,openJoinPopup}=renderMeetingLobby(page,actions,draw);
  const launch=actions.querySelector('.meeting-launch-trigger');
  const create=libraryPopup('New meeting options','plus');
  create.trigger.classList.add('meeting-action','page-create');
  create.trigger.append(element('span','New'),outlineIcon('chevronDown'));
  launch.replaceWith(create.trigger,create.panel);
  launch.classList.remove('page-create');
  launch.setAttribute('aria-label','New meeting');
  launch.title='New meeting';
  launch.append(element('span','New meeting'));
  create.panel.append(launch,schedule);
  create.panel.addEventListener('click',()=>create.panel.hidePopover(),true);
  const join=actions.querySelector('[aria-label="Join a meeting"]');
  join.append(element('span','Join'));
  const [more,menu]=toolbarMore('More meeting actions', [
    ['Refresh meetings',refresh],
    ['Export agenda',()=>chartExportCsv('Meeting agenda',[
      ['Meeting','Start','End','Location'],...visibleMeetings().map(r=>[r.title,r.when,r.end,r.location])])],
    ['Open calendar',()=>navigate('Calendar')]
  ]);
  menu.classList.add('agenda-more');
  const sorting=toolbarChoiceMenu('Sort meetings','sort',['By period','Earliest first','Latest first','Title A–Z'],index=>{sort=index;draw()});
  sorting[0].append(element('span','Sort meetings'));
  const layouts=recordViewButtons('Meetings',list);
  for(const control of layouts)control.append(element('span',control.title));
  join.classList.add('meeting-action');
  menu.prepend(...sorting,...layouts);
  menu.append(...hostOptions);
  for(const option of hostOptions)option.addEventListener('click',()=>menu.hidePopover());
  actions.append(find,more,menu);
  const toolbarObserver=new ResizeObserver(()=>{
    actions.classList.remove('icon-only-actions');
    actions.classList.toggle('icon-only-actions',actions.scrollWidth>actions.clientWidth ||
      accountsMenu.trigger.getBoundingClientRect().left<actions.getBoundingClientRect().left-0.5);
  });
  toolbarObserver.observe(actions);
  const inspector=element('section','','call-inspector');
  const body=element('div','','call-index');body.append(list);page.append(status,body);
  const rows=new Map();
  const dateText=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
  function meetingSnippet(record,notes){
    const content=notes?.trim() || '';
    // Recap files start with section labels and a speaker list. Skip those and the raw transcript.
    let preview=content;
    if(content.startsWith('Meeting summary\n')){
      preview=content.split('\nTranscript\n',1)[0].split('\n').map(line=>line.trim())
        .find(line=>line && !/^(Meeting summary|Notes|Decisions|Action items|Questions|Recent points|- None marked)$|^Speakers:/.test(line)) || '';
    }
    const text=(preview || record.body || record.remote?.description || '').replace(/\s+/g,' ').trim().replace(/^[-•] /,'');
    return text===record.title?'':text.slice(0,240);
  }
  function meetingSummary(record,date,today,notes){
    const open=button('',()=>inspect(record,true,true),'meeting-entry-title');
    open.dataset.key=keyOf(record);
    open.setAttribute('aria-expanded','false');
    const label=element('span','','meeting-name');
    const subject=element('span',record.title,'meeting-subject');
    if(record.provider)subject.append(element('small',calendarNames[record.provider]));
    subject.title=subject.textContent;
    label.append(subject);
    const snippet=meetingSnippet(record,notes);
    if(snippet)label.append(element('span',snippet,'meeting-snippet'));
    const people=element('span','','meeting-count');
    const count=record.guests?.length ? record.guests.length+(record.provider?0:1) : null;
    people.append(outlineIcon('people'),String(count || '—'));
    people.title=!count?'Participant count unavailable':record.provider?'Calendar guests':'Organizer and invited guests';
    const duration=element('span','','meeting-length');
    const minutes=record.end && Math.round((calendarDate(record.end)-date)/60000);
    duration.append(outlineIcon('scheduledMail'),record.allDay?'All day':minutes>0?minutes+' min':'—');
    duration.title='Scheduled duration';
    const time=element('time',!record.allDay && date.toDateString()===today ? agendaClock(date) : dateText.format(date));
    time.title=record.allDay ? date.toLocaleDateString() : date.toLocaleString();
    time.dateTime=record.when;
    open.append(label,people,duration,time,outlineIcon('chevronDown'));
    rows.set(open.dataset.key,open);
    return open;
  }
  let key='', selected=saved?.selected || '', navigationVersion='';
  const keyOf=meetingRecordId;
  function navigationChanged(){
    const version=JSON.stringify([period,selected,...[...sources.values()].flat().map(r=>[keyOf(r),r.title,r.when]), ...workspaceRecords.filter(r=>r.type==='meeting').map(r=>[r.id,r.title,r.when])]);
    if(version===navigationVersion)return;
    navigationVersion=version;
    queueMicrotask(()=>window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Meetings'})));
  }
  function showPeriod(next) {
    period=next;
    workspaceNavigation.changed();
    selected=key='';
    search.value='';
    refresh();
  }
  function inspect(record, explicit=false, toggle=false){
    const id=keyOf(record), row=rows.get(id);
    if(!row)return;
    rows.get(key)?.setAttribute('aria-expanded','false');
    inspector.remove();
    key=toggle && key===id?'':id;
    if(explicit){selected=key;workspaceNavigation.changed();}
    navigationChanged();
    if(!key)return;
    row.setAttribute('aria-expanded','true');
    row.after(inspector);
    const start=calendarDate(record.when);
    inspector.hidden=false;
    inspector.replaceChildren();
    const metadata=element('dl','','schedule-detail');
    const field=(name,value)=>{if(value)metadata.append(element('dt',name),element('dd',value))};
    const finish=record.end ? calendarDate(record.end) : null;
    const sameDay=finish && localDayKey(start)===localDayKey(finish);
    field('When', start.toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric'})+' · '+(record.allDay?'All day':agendaClock(start)+(finish?' – '+(sameDay?agendaClock(finish):finish.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})):'')));
    field('Location',record.location);
    field('Guests',(record.guests || []).join(', '));
    field('Notes',record.body);
    inspector.append(metadata);
    const edit=button(record.provider && !record.remote.editable?'View event':'Edit meeting',()=>record.provider?editCloudEvent(record.provider,record.remote):editRecord(record));
    inspector.append(edit);
    if(!record.provider){
      if(nativeCallUrl(record.url) || record.meetingArchiveAccess){
        inspector.append(meetingAnchor(record.meetingArchiveAccess?'Start as host':'Join',organizerMeetingLink(record)));
      }else{
        const join=button('Join here',async()=>{
          join.disabled=true;
          try{openNativeMeeting(await ensureBriqMeetingLink(record));}
          catch(error){workspaceAlert(error.message || 'Could not start the meeting.');}
          finally{join.disabled=false;}
        });
        join.classList.add('join-meeting');
        inspector.append(join);
      }
    } else if(safeMeetingUrl(record.url)) inspector.append(meetingAnchor('Join',record.url));
    if(!record.provider){
      const materials=files.filter(f=>!f.trash&&f.meetingId===record.id);
      if(materials.length){inspector.append(element('h3','Meeting materials'));for(const f of materials)inspector.append(button(f.name,()=>openWorkspaceFile(f)))}
      if(!materials.some(f=>f.type==='Note'&&!f.meetingArchiveKey))inspector.append(button('Create meeting notes',()=>openMeetingNote(record,record.title,record.body || '')));
    }
  }
  async function refresh() {
    const generation = ++requestNumber;
    sources.clear();status.replaceChildren();draw();
    if (!workspaceHasServer || isMaterialView()) return;
    try {
      const accounts = await cloudCalendarRequest('status');
      if (!list.isConnected || requestNumber !== generation) return;
      fillAccounts(accounts);
      providers.querySelectorAll('[data-schedule-provider]').forEach(node => node.remove());
      await Promise.all(Object.keys(calendarNames).filter(p => accounts[p]?.connected).map(async provider => {
        const scheduleCloud = button(provider === 'google' ? 'Schedule Google Meet' : 'Schedule Teams meeting',() => {
          editCloudEvent(provider,null,new Date(),null,false,true);
        });
        scheduleCloud.dataset.scheduleProvider = provider;providers.append(scheduleCloud);
        try {
          const records = await connectedMeetingRecords(provider, period);
          if (!list.isConnected || requestNumber !== generation) return;
          sources.set(provider,records);
          draw();
        } catch(error) {if (list.isConnected && requestNumber === generation) status.append(element('p',calendarNames[provider] + ' · ' + error.message));}
      }));
    } catch(error) {if (list.isConnected && requestNumber === generation) status.textContent = error.message;}
  }
  function visibleMeetings() {
    if(isMaterialView())return [];
    const periods = localMeetingPeriods();
    const records = period === 'all' ? [...periods.upcoming, ...periods.past] : periods[period];
    const query = search.value.trim().toLowerCase();
    return [...records,...[...sources.values()].flat()].filter(record=>account==='all' || (record.provider || 'local')===account).filter(matchesMeetingServices).sort((a,b) => sort===3 ? libraryCollator.compare(a.title,b.title) : (sort===1 || (!sort && period==='upcoming') ? 1 : -1) * (calendarDate(a.when) - calendarDate(b.when))).filter(record => [record.title,record.location,record.body,...(record.guests || [])].some(value => value?.toLowerCase().includes(query)));
  }
  function isMaterialView(){return ['recordings','transcripts','notes'].includes(period);}
  let releasePreview;
  function draw() {
    releasePreview?.();
    releasePreview=null;
    list.replaceChildren();
    navigationChanged();
    inspector.remove();
    rows.clear();
    key='';
    body.classList.toggle('meeting-agenda',!isMaterialView());
    if(isMaterialView()){
      body.append(inspector);
      inspector.hidden=true;
      const query=search.value.trim().toLowerCase();
      if(period!=='recordings')list.append(element('h2',period==='notes'?'Notes':'Transcripts'));
      const entries=[];
      if(period==='notes')for(const file of files.filter(f=>f.meetingId && !f.trash && f.type==='Note')){
        if(file.name.toLowerCase().includes(query))entries.push(button(file.name,()=>openWorkspaceFile(file),'meeting-entry-title'));
      }
      for(const record of workspaceRecords.filter(r=>r.type==='meeting' && r.meetingArchiveAccess && meetingRoomId(r.url))){
        if(!record.title.toLowerCase().includes(query))continue;
        entries.push(button(record.title,()=>{
          releasePreview?.();inspector.replaceChildren();inspector.hidden=false;
          inspector.append(element('h2',record.title));
          releasePreview=showAutomaticMeetingArchives(record,inspector,period);
        },'meeting-entry-title'));
      }
      list.append(...entries);
      if(!entries.length)list.append(element('p',query?'No matching results.':'No saved '+period+'.','meeting-empty'));
      return;
    }
    const found=visibleMeetings(), query=search.value.trim();
    const notes=new Map();
    for(const file of files){
      if(file.type!=='Note' || file.trash || !file.meetingId || !file.content)continue;
      if(!file.meetingArchiveKey || !notes.has(file.meetingId))notes.set(file.meetingId,file.content);
    }
    const today=new Date().toDateString();
    for(const record of found){
      const row=element('div','','meeting-entry');
      row.append(meetingSummary(record,calendarDate(record.when),today,notes.get(record.id)));
      list.append(row);
      if(selected===keyOf(record))inspect(record);
    }
    if (!found.length) {
      inspector.hidden=true;
      const empty = element('div','','meeting-empty');
      if (!query && period === 'upcoming') {
        empty.classList.add('upcoming-empty');
        const art=emptyArt('video');
        const controls = element('div','','empty-meeting-actions');
        const create = button('Schedule meeting', () => schedule.click());
        create.prepend(outlineIcon('plus'));
        const enter = button('Join with a link', () => openJoinPopup(enter));
        const arrow = element('span','↗');
        arrow.setAttribute('aria-hidden','true');
        enter.append(arrow);
        controls.append(create,enter);
        empty.append(art,element('h2','No upcoming meetings'),element('p','Schedule a meeting or join one with a link.'),controls);
      } else {
        empty.append(query ? outlineIcon('find') : emptyArt('video'),element('p',query ? 'No matching meetings.' : period === 'past' ? 'No past meetings' : 'No meetings yet'));
        if (!query && period !== 'past') empty.append(button('Schedule meeting',() => schedule.click()));
      }
      list.append(empty);
    }
  }
  page.navigation={
    position:()=>({period,selected,sort,query:search.value}),
    state:()=>({period,selected,remote:[...sources.values()].flat()}),
    updateFilters:draw, period:showPeriod, start:()=>launch.click(), join:()=>join.click(), schedule:()=>schedule.click(),
    inspect(record,targetPeriod){
      search.value='';
      if(period!=='all' && period!==targetPeriod){period=targetPeriod;refresh();}
      else draw();
      selected=keyOf(record);
      inspect(record,true);
      rows.get(selected)?.scrollIntoView({block:'nearest'});
    }
  };
  search.oninput = draw;refresh();
  importFinishedMeetingArchives().catch(()=>{});
}

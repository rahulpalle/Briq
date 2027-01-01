let meetingOrigin = null;
const reloadedMeeting=window===top ? meetingExit.takeReload() : null;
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
  if(config.origin)window.briqMeetingOrigin=config.origin;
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
function renderMeetingParticipants(slot,record,roster){
  const run=meetingRun(record);
  const account=window.briqIdentity || window.betaAccount;
  // Only the organizer's embedded call writes meetingStats. Never assign the
  // viewer's email to a guest or to another occurrence of the same room.
  const local=record.meetingStats;
  const ownRun=!run?.live && record.meetingArchiveAccess && local && run && local.room===meetingRoomId(record.url) &&
    (run===local || Math.abs(Date.parse(run.created)-local.endedAt)<30000) && (!local.organizerId || local.organizerId===account?.id);
  const people=roster ?? run?.participants ?? [];
  const labels=people.map((person,index)=>{
    const name=typeof person==='string'?person:person?.name;
    const email=person?.email || (ownRun && run.participantCount===1 && index===0 ? account?.email : '');
    return meetingParticipantLabel(name,email);
  });
  if(!labels.length && ownRun && run.participantCount===1){
    labels.push(meetingParticipantLabel(workspaceStorage.getItem('synchronous.displayName') || account?.name,account?.email));
  }
  slot.replaceChildren(...labels.filter(Boolean).map(label=>element('div',label)));
  if(!slot.childElementCount)slot.textContent=!run && record.guests?.length ?
    'Invited · '+record.guests.join(', '):'No participant list available.';
}
function meetingParticipantLabel(name,email){
  if(!email)return name || '';
  return (name && name!==email ? name : email.split('@')[0])+' ('+email+')';
}
function meetingSections(record){
  const localFiles=()=>record.provider?[]:files.filter(file=>!file.trash && ((record.id && file.meetingId===record.id) || (file.scoutArtifact?.room && !file.meetingId && file.scoutArtifact.room===meetingRoomId(record.url))));
  const isNote=file=>file.type==='Note'&&!file.scoutArtifact&&!file.meetingArchiveKey;
  const notes=localFiles().filter(isNote);
  function updateCounts(saved={}){
    const values={
      artifacts:localFiles().filter(file=>!isNote(file)).length+(saved.files?.length || 0)+Number(Boolean(slots.archivePages?.childElementCount)),
      chat:saved.chatCount ?? (saved.chat?.match(/^\[\d{4}-\d\d-\d\dT/gm)?.length || 0),
      transcript:Number(Boolean(saved.transcriptLines?.length || saved.transcript?.trim())),
      notes:notes.length+Number(Boolean(saved.notes?.trim() || record.remote?.description))
    };
    for(const [key,value] of Object.entries(values)){
      slots[key].parentElement.hidden=value===0;
    }
  }
  const slots={updateCounts};
  slots.review=createMeetingReviewTabs(slots);
  updateCounts();
  slots.refreshTasks=meetingTasks.attach(record,slots.tasks,(rows,pending)=>slots.refreshSummary?.(rows,pending));
  if(!record.provider){
    const artifacts=element('div','','attachment-group');
    for(const file of notes){
      const cards=element('div','','attachment-group');
      cards.append(scoutAttachmentViews.fileCard({file},{label:file.name,open:()=>openWorkspaceFile(file)}));
      slots.notes.parentElement.append(cards);
    }
    const pages=slots.archivePages=element('div');
    slots.artifacts.after(pages);
    function renderFiles(visible=new Set()){
      artifacts.replaceChildren();
      for(const file of localFiles()){
        if(isNote(file)||visible.has(file.scoutArtifact?.sourceId))continue;
        const meta=file.scoutArtifact;
        const label=meta?file.name+' · '+meta.state:file.name;
        const card=scoutAttachmentViews.fileCard({file},{label,open:()=>openWorkspaceFile(file)});
        if(meta){
          const detail=card.querySelector('.scout-file-footer small');
          detail.replaceWith(element('small',meta.state+' · '+meta.label));
        }
        artifacts.append(card);
      }
      if(artifacts.childElementCount)pages.after(artifacts);
    }
    renderFiles();
    slots.refreshArtifacts=renderFiles;
  }else slots.notes.textContent=record.remote?.description || '';
  return slots;
}

let meetingReviewId=0;
function createMeetingReviewTabs(slots){
  const review=element('div','','meeting-review-materials');
  const tablist=element('div','','meeting-review-tabs');
  tablist.setAttribute('role','tablist');
  tablist.setAttribute('aria-label','Meeting materials');
  const prefix='meeting-review-'+(++meetingReviewId);
  const tabs=[];
  function select(index){
    tabs.forEach(({tab,panel},i)=>{
      tab.setAttribute('aria-selected',String(i===index));
      tab.tabIndex=i===index?0:-1;
      panel.hidden=i!==index;
      if(i===index && ['tasks','summary'].includes(panel.dataset.material))slots.refreshTasks?.();
    });
  }
  review.append(tablist);
  for(const [index,[key,label,emptyText]] of [
    ['summary','Summary','No summary available'],
    ['transcript','Transcript','No transcript available'],
    ['chat','Chat','No chat messages'],
    ['tasks','Tasks','No linked tasks'],
    ['notes','Notes','No notes available'],
    ['artifacts','Artifacts','No artifacts available']
  ].entries()){
    const panel=element('section','','meeting-review-tab-panel');
    const tab=button(label,()=>select(index));
    const body=element('div','','meeting-section-body');
    slots[key]=element('div');
    body.append(slots[key]);
    body.hidden=true;
    tab.id=prefix+'-tab-'+key;
    panel.id=prefix+'-panel-'+key;
    panel.dataset.material=key;
    tab.setAttribute('role','tab');
    tab.setAttribute('aria-controls',panel.id);
    panel.setAttribute('role','tabpanel');
    panel.setAttribute('aria-labelledby',tab.id);
    panel.tabIndex=0;
    panel.append(body,element('p',emptyText,'meeting-review-empty'));
    tablist.append(tab);
    review.append(panel);
    tabs.push({tab,panel});
  }
  select(1);
  tablist.addEventListener('keydown',event=>{
    const current=tabs.findIndex(({tab})=>tab===event.target);
    if(current<0)return;
    let next;
    switch(event.key){
      case 'ArrowLeft': next=(current+tabs.length-1)%tabs.length;break;
      case 'ArrowRight': next=(current+1)%tabs.length;break;
      case 'Home': next=0;break;
      case 'End': next=tabs.length-1;break;
      default:return;
    }
    event.preventDefault();
    select(next);
    tabs[next].tab.focus();
  });
  return review;
}

function emptyMeetingPlayer(message,review){
  const player=meetingPlayer(element('video'),{},review);
  const screen=element('div','','meeting-video-empty');
  screen.setAttribute('role','status');
  screen.append(outlineIcon('video'),element('span',message));
  player.querySelector('video').replaceWith(screen);
  for(const control of player.querySelectorAll('button,input')){
    if(!control.matches('.playback-fullscreen[aria-pressed=true]'))control.disabled=true;
  }
  for(const options of player.querySelectorAll('details'))options.inert=true;
  return player;
}

function meetingPlayer(video,recording,review,participantCount){
  const player=element('div','','meeting-player');
  player.classList.toggle('meeting-player-audio-only',Boolean(recording.picture?.audioOnly));
  const picture=recording.picture?.trimSafe ? recording.picture : null;
  const {left=0,right=1000,top=0,bottom=1000}=picture || {};
  const grid=picture?.grid;
  if(grid)player.dataset.recordingGrid=grid;
  const trimPadding=!grid && (left>0 || right<1000 || top>0 || bottom<1000);
  if(trimPadding)player.classList.add('meeting-player-trim-padding');
  const updatePicture=()=>{
    const {videoWidth:width,videoHeight:height}=video;
    if(!width || !height)return;

    let topInset=top/1000, bottomInset=(1000-bottom)/1000;
    const twoCameraTop=(height-width*3/8)/2;
    // Older two-camera recordings rounded their picture bounds outward to whole permille.
    const packedPair=participantCount===2 && left===0 && right===1000 && Number.isInteger(twoCameraTop) && twoCameraTop>0 &&
      top===Math.floor(twoCameraTop/height*1000) && bottom===Math.ceil((height-twoCameraTop)/height*1000);
    if(grid===2 || (!grid && packedPair)){
      // Start sampling at the center of the first camera pixel so scaling cannot blend in black padding.
      topInset=bottomInset=(grid===2 ? 0.25 : twoCameraTop/height)+0.5/height;
    }
    if((trimPadding && (top || bottom<1000)) || grid===2){
      video.style.setProperty('--recording-top',topInset*100+'%');
      video.style.setProperty('--recording-bottom',bottomInset*100+'%');
    }
    if(trimPadding){
      video.style.setProperty('--recording-top-by-width',topInset*height/width);
      video.style.setProperty('--recording-bottom-by-width',bottomInset*height/width);
    }
    if(review){
      const span=(right-left)/1000;
      const aspect=width*span/(height*(grid?1:1-topInset-bottomInset));
      review.style.setProperty('--fullscreen-picture-aspect',aspect);
      player.style.setProperty('--fullscreen-picture-span',span);
    }
  };
  video.addEventListener('loadedmetadata',updatePicture);
  video.addEventListener('resize',updatePicture);
  updatePicture();
  const controls=element('div','','meeting-playback-controls');
  const bar=element('div','','playback-bar');
  const playback=element('div','','playback-main'), actions=element('div','','playback-actions');
  bar.append(playback,actions);
  const range=(label,max,step)=>{
    const input=element('input');
    input.type='range';input.min=0;input.max=max;input.step=step;input.value=0;
    input.setAttribute('aria-label',label);
    return input;
  };
  const seek=range('Seek',1,0.01);
  controls.append(seek,bar);
  player.append(video,controls);
  const paths={
    play:'M6 4 19 12 6 20Z',pause:'M8 5v14M16 5v14',
    volume:'M3 9h4l5-4v14l-5-4H3ZM16 8q4 4 0 8M19 5q6 7 0 14',
    muted:'M3 9h4l5-4v14l-5-4H3ZM16 9l6 6m0-6-6 6',
    back:'M4 11a8 8 0 1 1 1 6M4 5v6h6',
    forward:'M20 11a8 8 0 1 0-1 6m1-12v6h-6',
    captions:'M2 5h20v14H2ZM10 10H6v4h4m8-4h-4v4h4',
    fullscreen:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5'
  };
  function icon(node,key,label){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const path=document.createElementNS(svg.namespaceURI,'path');
    svg.setAttribute('viewBox','0 0 24 24');
    path.setAttribute('d',paths[key]);svg.append(path);node.replaceChildren(svg);
    node.title=label;node.setAttribute('aria-label',label);
  }
  function action(group,key,label,fn){
    const node=button('',fn);
    icon(node,key,label);group.append(node);return node;
  }
  const toggle=()=>video.paused?video.play().catch(()=>{play.title='Playback unavailable';}):video.pause();
  const play=action(playback,'play','Play',toggle);
  video.onclick=toggle;
  video.onplay=()=>icon(play,'pause','Pause');
  video.onpause=()=>icon(play,'play','Play');
  const volumeOptions=element('details','','playback-volume');
  const volumeToggle=element('summary');
  const volumePanel=element('div');
  icon(volumeToggle,'volume','Volume controls');
  const volume=range('Volume',1,0.01);
  volume.value=1;
  volume.oninput=()=>{video.volume=volume.valueAsNumber;video.muted=!video.volume;};
  video.onvolumechange=()=>{
    volume.value=video.muted?0:video.volume;
    const silent=video.muted || !video.volume;
    icon(volumeToggle,silent?'muted':'volume','Volume controls');
  };
  volumePanel.append(volume);
  volumeOptions.append(volumeToggle,volumePanel);
  volumeOptions.onkeydown=event=>{
    if(event.key==='Escape' && volumeOptions.open){
      volumeOptions.open=false;
      volumeToggle.focus();
    }
  };
  volumeOptions.onfocusout=event=>{if(!volumeOptions.contains(event.relatedTarget))volumeOptions.open=false;};
  playback.append(volumeOptions);
  function jump(seconds){
    if(seek.disabled)return;
    video.currentTime=Math.max(0,Math.min(Number(seek.max),video.currentTime+seconds));
    update();
  }
  const back=action(playback,'back','Back 10 seconds',()=>jump(-10));
  const forward=action(playback,'forward','Forward 10 seconds',()=>jump(10));
  const time=element('span');
  const elapsedTime=element('span');
  const totalTime=element('span','','playback-duration');
  time.append(elapsedTime,totalTime);
  playback.append(time);
  const fmt=t=>Math.floor(t/60)+':'+String(Math.floor(t%60)).padStart(2,'0');
  function update(){
    const duration=Number.isFinite(video.duration)?video.duration:
      Math.max(0,(recording.endedAt-recording.startedAt)/1000 || 0,video.currentTime);
    seek.disabled=!duration;seek.max=duration;seek.value=video.currentTime;
    back.disabled=forward.disabled=seek.disabled;
    elapsedTime.textContent=fmt(video.currentTime);
    totalTime.textContent=' / '+fmt(Math.ceil(duration));
    seek.style.setProperty('--seek-fill', (duration ? 100 * seek.valueAsNumber / duration : 0)+'%');
    seek.setAttribute('aria-valuetext',time.textContent);
  }
  seek.oninput=()=>{video.currentTime=seek.valueAsNumber;update();};
  video.ontimeupdate=video.ondurationchange=video.onloadedmetadata=update;
  update();
  const cc=action(actions,'captions','No timed captions available',()=>{
    const track=video.textTracks[0];
    track.mode=track.mode==='showing'?'hidden':'showing';
    cc.setAttribute('aria-pressed',String(track.mode==='showing'));
  });
  cc.disabled=true;
  player.setCaptions=lines=>{
    const cues=lines.map(line=>({at:recordingOffsetMs(line.at,recording),text:line.text}))
      .filter(line=>line.at!=null && line.text);
    if(!cues.length)return;
    const track=video.addTextTrack('captions','Meeting captions');
    track.mode='hidden';
    cues.forEach(({at,text},i)=>{
      const end=Math.min(at+5000,cues[i+1]?.at ?? Infinity);
      if(end<=at)return;
      const cue=new VTTCue(at/1000,end/1000,text.replaceAll('&','&amp;').replaceAll('<','&lt;'));
      cue.line=-3;
      if(picture){
        cue.position=grid===3?25:(left+right)/20;
        cue.size=grid===3?48:(right-left)/10;
        if(bottom<1000){
          cue.snapToLines=false;
          cue.line=(top+0.9*(bottom-top))/10;
        }
      }
      track.addCue(cue);
    });
    cc.disabled=false;cc.title='Captions';cc.setAttribute('aria-label','Captions');cc.setAttribute('aria-pressed','false');
  };
  const rates=element('details','','playback-speed'),speed=element('summary','1×'),menu=element('div');
  speed.setAttribute('aria-label','Playback speed');
  for(let n=1;n<=8;n++){
    const rate=n/4;
    const option=button(rate+'×',()=>{
      video.playbackRate=rate;speed.textContent=option.textContent;rates.open=false;speed.focus();
    });
    menu.append(option);
  }
  rates.append(speed,menu);actions.append(rates);
  rates.onkeydown=e=>{if(e.key==='Escape'){rates.open=false;speed.focus();}};
  rates.onfocusout=e=>{if(!rates.contains(e.relatedTarget))rates.open=false;};
  const fullscreenTarget=()=>review?.closest('.reading-meeting') || review || player;
  function updateFullscreen(){
    const active=document.fullscreenElement===fullscreenTarget();
    fullscreen.setAttribute('aria-pressed',String(active));
    fullscreen.title=fullscreen.ariaLabel=active?'Exit fullscreen':'Fullscreen';
    if(!active){
      if(review && !player.contains(video))fullscreen.disabled=!review.querySelector('.meeting-live-badge');
      document.removeEventListener('fullscreenchange',updateFullscreen);
    }
  }
  const fullscreen=action(actions,'fullscreen','Fullscreen',()=>{
    const target=fullscreenTarget();
    if(document.fullscreenElement===target){
      document.exitFullscreen().catch(()=>{});
    }else if(target.requestFullscreen){
      document.addEventListener('fullscreenchange',updateFullscreen);
      target.requestFullscreen().catch(()=>updateFullscreen());
    }
  });
  fullscreen.classList.add('playback-fullscreen');
  fullscreen.setAttribute('aria-pressed','false');
  if(document.fullscreenElement===fullscreenTarget()){
    updateFullscreen();
    document.addEventListener('fullscreenchange',updateFullscreen);
  }
  return player;
}
function showAutomaticMeetingArchives(record,area,material,slots) {
  const room=meetingRoomId(record.url);
  const headers=meetingArchiveHeaders(record);
  if(!room || !headers)return;
  const section=element('section','','meeting-archives');
  const status=element('p');status.setAttribute('role','status');
  const items=element('div','','record-actions');
  const refresh=button('Refresh meeting materials',load);
  const inline=area.classList.contains('call-inspector') && !material;
  if(!inline){
    if(!material)section.append(element('h3','Saved meeting materials'));
    section.append(refresh);
  }
  section.append(status,items);
  area.append(section);
  let readerPlayer=slots?.placeholder;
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
    const response=await fetch(address+suffix,{headers,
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
    status.textContent=inline?'':'Checking meeting materials…';
    if(slots){
      slots.reader.style.removeProperty('--recording-left');
      slots.reader.style.removeProperty('--recording-right');
      slots.reader.style.removeProperty('--recording-trim-left');
      slots.reader.style.removeProperty('--recording-trim-right');
    }
    if(readerPlayer && readerPlayer!==slots.placeholder){
      readerPlayer.replaceWith(slots.placeholder);
      readerPlayer=slots.placeholder;
    }
    try{
      const {sessions}=await (await read()).json();
      status.textContent=sessions.length?'':'Materials appear here after a call ends.';
      items.replaceChildren();
      // The reader shows the latest call. If that call saved no recording,
      // keep the newest recording from an earlier call in the same room.
      const recorded=inline ? sessions.find(item=>item.recordings?.length) : null;
      for(const session of inline ? sessions.slice(0,1) : sessions){
        if(material==='recordings' && !session.recordings?.length)continue;
        const current=slots && session===sessions[0];
        const entry=current ? null : element('details');
        const date=new Date(session.created);
        if(!current)entry.append(element('summary',date.toLocaleString()));
        if(!material && !current)entry.append(button('Download notes, transcript, chat and files',()=>download('/'+session.id,record.title+' '+date.toISOString().slice(0,10)+'.zip')));
        const sessionPath='/'+session.id;
        const clip=current && recorded ? recorded : session;
        const clipPath='/'+clip.id;
        const videoPane=element('div','','meeting-recording-preview');
        let captions=[];
        if((!material || material==='recordings') && clip.recordings?.length){
          const controls=current ? null : element('div','','meeting-preview-actions');
          const player=element('div');
          const show=meetingPreviewSlot(player,previews,current?emptyMeetingPlayer:null);
          const playButtons=[];
          videoPane.playButtons=playButtons;
          if(current)videoPane.recordingDownloads=[];
          else controls.append(element('h4','Recordings'));
          for(const [index,recording] of clip.recordings.entries()){
            const name='Recording '+(index+1);
            const play=button('Play '+name.toLowerCase(),()=>{
              if(current){
                const {left=0,right=1000,trimSafe}=recording.picture || {};
                slots.reader.style.setProperty('--recording-left',left/10+'%');
                slots.reader.style.setProperty('--recording-right',(1000-right)/10+'%');
                slots.reader.style.setProperty('--recording-trim-left',trimSafe ? left/1000 : 0);
                slots.reader.style.setProperty('--recording-trim-right',trimSafe ? (1000-right)/1000 : 0);
              }
              return show(play,'Loading recording…',async(region,signal,setSource)=>{
                const content=await (await read(clipPath+'/'+recording.file,signal,120000)).blob();
                const video=element('video');
                video.dataset.clip=index;
                video.controls=!current;video.playsInline=true;video.preload='metadata';
                video.setAttribute('aria-label',name);
                video.addEventListener('error',()=>{
                  if(!signal.aborted)region.replaceChildren(current?emptyMeetingPlayer('Recording unavailable'):element('p','This recording could not be played in this browser.'));
                },{once:true});
                setSource(video,content.slice(0,content.size,recording.extension==='mp4'?'video/mp4':'video/webm'));
                if(current){
                  const ui=meetingPlayer(video,recording,slots.reader,clip.participantCount || clip.participants?.length);
                  ui.setCaptions(captions);
                  region.replaceChildren(ui);
                }
                if(entry?.open)video.play().catch(()=>{}); // Native controls are still available if autoplay is blocked.
              });
            });
            playButtons.push(play);
            const downloadRecording=()=>download(clipPath+'/'+recording.file,
              record.title+' recording '+(index+1)+'.'+recording.extension);
            if(current)videoPane.recordingDownloads.push(downloadRecording);
            else controls.append(play,button('Download '+name.toLowerCase(),downloadRecording));
          }
          if(current){
            if(clip!==session)videoPane.append(element('p',new Date(clip.created).toLocaleString(),'meeting-recording-when'));
            videoPane.append(player);
            readerPlayer.replaceWith(videoPane);
            readerPlayer=videoPane;
            playButtons[0].click();
            if(clip!==session)read(clipPath+'/summary').then(response=>response.json()).then(savedClip=>{
              captions=savedClip.transcriptLines?.length?savedClip.transcriptLines:parseMeetingTranscript(savedClip.transcript || '');
              videoPane.querySelector('.meeting-player')?.setCaptions(captions);
            }).catch(()=>{});
          }else videoPane.append(controls,player);
        }
        const notes=element('div'), attachments=element('div','','meeting-attachment-pane');
        const discussion=element('div');
        const layout=element('div','','meeting-review-layout');
        layout.append(discussion,attachments);
        const view=button('Retry meeting details',async()=>{
          if(view.disabled)return;
          view.disabled=true;status.textContent='';
          try{
            const saved=await (await read(sessionPath+'/summary')).json();
            const transcriptView=meetingTranscriptReview(saved,videoPane,session.startedAt);
            if(current){
              let fallback;
              if(saved.scoutArtifacts?.length){
                try{importScoutArtifacts(record,session,saved);}
                catch{fallback=saved.scoutArtifacts;}
                slots.refreshArtifacts?.();
              }
              if(slots.archivePages&&record.meetingArchiveAccess){
                slots.archivePages.replaceChildren();
                const large=sessions.filter(s=>s.scoutPages);
                if(fallback||large.length){
                  showScoutPages(record,slots,large,read,fallback,session,lifetime.signal);
                }
              }
              slots.updateCounts(saved);
            }
            if(current){
              if(clip===session){
                captions=saved.transcriptLines?.length?saved.transcriptLines:parseMeetingTranscript(saved.transcript || '');
                videoPane.querySelector('.meeting-player')?.setCaptions(captions);
              }
              if(slots.participants && saved.participants?.length)renderMeetingParticipants(slots.participants,record,saved.participants);
              slots.transcript.replaceChildren(transcriptView);
              slots.refreshSummary=meetingRecap(record,saved,slots,session);
              slots.refreshTasks(saved);
            }else if(material)notes.replaceChildren(material==='notes' ? element('pre',saved.notes || 'No notes') : transcriptView);
            else notes.replaceChildren(element('h4','Summary'),element('pre',summarizeMeetingTranscript(saved.transcriptLines || parseMeetingTranscript(saved.transcript),saved.notes || '',saved.chatLines??saved.chat)),
              element('h4','Notes'),element('pre',saved.notes || 'No notes'),
              element('h4','Transcript'),transcriptView,
              element('h4','Chat'),element('pre',saved.chat || 'No messages'));
            if(!material && saved.files?.length){
              const list=element('div','','attachment-group'),viewer=element('div');
              const show=meetingPreviewSlot(viewer,previews);
              let archive;
              for(const file of saved.files){
                const load=async()=>{
                  archive??=read(sessionPath).then(response=>response.blob()).catch(error=>{archive=null;throw error;});
                  const zip=await readOfficeArchive(await archive,{onlyMember:file.path});
                  const asset=await zip.read(file.path,file.size);
                  if(!asset)throw Error('Could not open '+file.name+'.');
                  return asset;
                };
                const card=scoutAttachmentViews.fileCard({...file,load},{label:file.name,open:event=>
                  show(event.currentTarget,'Opening '+file.name+'…',async(region,signal,setSource)=>{
                    const asset=await load();
                    signal.throwIfAborted();
                    await previewMeetingFile(file.name,asset,region,signal,setSource);
                  })});
                list.append(card);
              }
              if(current)slots.artifacts.replaceChildren(list,viewer);
              else attachments.replaceChildren(element('h4','Assets'),list,viewer);
            }
            view.hidden=true;
            if(current)status.textContent='';
          }catch(error){status.textContent=error.message;view.hidden=false;}
          finally{view.disabled=false;}
        });
        view.hidden=true;
        if(current){
          items.append(view);
          view.click();
          continue;
        }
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
function meetingTranscriptReview(saved,videoPane,sessionStartedAt){
  const lines=saved.transcriptLines?.length ? saved.transcriptLines : parseMeetingTranscript(saved.transcript);
  if(!lines.length)return element('pre',saved.transcript || 'No transcript');
  const list=element('ol','','meeting-transcript-review');
  const recordings=saved.recordings || [];
  const rows=lines.flatMap(transcriptRows).sort((a,b)=>a.at-b.at);
  const startedAt=saved.startedAt ?? sessionStartedAt ?? rows.find(row=>Number.isFinite(row.at))?.at;
  let previousSpeaker;
  for(const line of rows){
    const item=element('li');
    const name=line.name || 'Speaker';
    const speaker=line.id || name;
    if(speaker!==previousSpeaker)item.append(element('strong',name,'transcript-speaker'));
    else item.classList.add('transcript-continuation');
    previousSpeaker=speaker;
    const seek=recordings.map(recording=>({recording,offset:recordingOffsetMs(line.at,recording)})).find(item=>item.offset!=null);
    const label=element(seek?'button':'span',line.text,'transcript-line');
    if(seek){
      label.type='button';
      label.title='Play from this line';
      label.onclick=async()=>{
        const disclosure=videoPane.closest('details');
        if(disclosure)disclosure.open=true;
        let video=videoPane.querySelector('video');
        const index=recordings.indexOf(seek.recording);
        if(video?.dataset.clip!==String(index)){
          videoPane.playButtons?.[index]?.click();
          await new Promise(resolve=>{
            const start=Date.now();
            const timer=setInterval(()=>{
              video=videoPane.querySelector('video');
              if(video || Date.now()-start>8000){clearInterval(timer);resolve();}
            },100);
          });
        }
        video=videoPane.querySelector('video');
        if(video?.dataset.clip!==String(index))return;
        const jump=()=>{video.currentTime=seek.offset/1000;video.play().catch(()=>{});};
        if(video.readyState>=1)jump();
        else video.addEventListener('loadedmetadata',jump,{once:true});
      };
    }
    item.append(label);
    if(Number.isFinite(line.at) && Number.isFinite(startedAt)){
      const seconds=Math.max(0,Math.floor((line.at-startedAt)/1000));
      const time=element('time',Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0'),'transcript-time');
      time.dateTime=new Date(line.at).toISOString();
      item.append(time);
    }
    list.append(item);
  }
  return list;
}
// The hosted workspace proxies organizer archives but does not import ZIPs.
// Read just the latest completed run for each room, including legacy archives.
const meetingRuns=new Map();
const liveMeetings=new Map();
const directoryPresence=new Map();
function directoryMeetingRoom(record){
  if(record.scheduleOccurrence || !record.url)return;
  try{
    const url=new URL(record.url);
    const room=meetingLinks.fromPath(url);
    if(room)return room;
    if([location.origin,window.briqMeetingOrigin,'https://meet.briq.sh'].includes(url.origin) &&
      !url.username && !url.password)return meetingRoomId(record.url);
  }catch{}
}
function updateLiveMeeting(record,live){
  if(!record?.meetingStats?.pending || !Number.isFinite(live?.startedAt) || !live.participantCount)return;
  const previous=liveMeetings.get(record.id);
  const snapshot={...live,live:true,occurrence:record.meetingStats.startedAt,created:new Date(live.startedAt).toISOString(),sampledAt:Date.now()};
  snapshot.peakCount=Math.max(live.participantCount,previous?.occurrence===snapshot.occurrence?previous.peakCount || 0:0);
  if(previous?.occurrence===snapshot.occurrence && previous.participantCount===live.participantCount){
    if(!live.participants)snapshot.participants=previous.participants;
    if(previous.startedAt===live.startedAt && JSON.stringify(previous.participants)===JSON.stringify(snapshot.participants))return;
  }
  liveMeetings.set(record.id,snapshot);
  document.querySelector('.call-hub')?.navigation?.updateDuration(record,record.meetingStats);
}
function liveClock(start){
  const seconds=Math.max(0,Math.floor((Date.now()-start)/1000));
  const parts=[Math.floor(seconds/60)%60,seconds%60];
  if(seconds>=3600)parts.unshift(Math.floor(seconds/3600));
  return parts.map(n=>String(n).padStart(2,'0')).join(':');
}
function meetingRun(record){
  let run=meetingRuns.get(record.meetingArchiveAccess);
  // Older meeting hosts only return the archive creation time. Match the
  // organizer's measurements to this occurrence, never a previous call in the same room.
  const local=record.meetingStats;
  if(local && local.room===meetingRoomId(record.url)){
    const finished=Date.parse(run?.created);
    if(local.archiveRun && run){
      if(local.archiveRun===run.id)run={...local,...run};
      else if((run.startedAt ?? finished)<local.startedAt)run=local;
    }else if(!run || finished<local.startedAt ||
      (Number.isFinite(run.startedAt) && run.startedAt!==local.startedAt))run=local;
    else if(Math.abs(finished-(local.endedAt ?? local.sampledAt))<30000)run={...local,...run};
  }
  const presence=directoryPresence.get(directoryMeetingRoom(record));
  const live=liveMeetings.get(record.id);
  if(local?.pending && live?.occurrence===local.startedAt && local.room===meetingRoomId(record.url) &&
    (live.sampledAt>=presence?.sampledAt || !presence))return live;
  if(presence?.live && Date.now()-presence.sampledAt<20000)return presence;
  if(!run)return;
  // A completed occurrence must not hide the next meeting in a series.
  if(!run.live && (record.repeat || record.series || record.scheduleOccurrence) && calendarDate(record.when)>new Date(run.created))return;
  return run;
}
async function readMeetingRun(record,session,read){
  if(!session)return;
  const previous=meetingRuns.get(record.meetingArchiveAccess);
  const update=()=>document.querySelector('.call-hub')?.navigation?.updateFilters();
  const same=previous?.id===session.id;
  const run=same ? {...previous,...session} : {...session};
  const changed=()=>!same || ['participantCount','startedAt','endedAt'].some(key=>previous[key]!==run[key]);
  meetingRuns.set(record.meetingArchiveAccess,run);
  if(changed())update();
  const needsPreview=run.preview===undefined && session.hasDiscussion!==false;
  const needsTiming=!Number.isFinite(run.startedAt) || !Number.isFinite(run.endedAt);
  if(!needsPreview && run.participantCount && !needsTiming && !needsScoutArtifacts(session))return;
  const saved=await read('/'+session.id+'/summary');
  importScoutArtifacts(record,session,saved);
  const {participantCount,startedAt,endedAt}=run;
  const count=saved.participantCount || saved.participants?.length;
  if(!run.participantCount && count)run.participantCount=count;
  if(needsTiming && Number.isFinite(saved.startedAt) && Number.isFinite(saved.endedAt)){
    run.startedAt=saved.startedAt;
    run.endedAt=saved.endedAt;
  }
  if(run.participantCount!==participantCount || run.startedAt!==startedAt || run.endedAt!==endedAt)update();
  if(!needsPreview)return;
  run.preview=await meetingDiscussionPreview(saved);
  if(run.preview)update();
}
function meetingArchiveHeaders(record){
  if(record.meetingArchiveAccess)return {'X-Meeting-Archive':record.meetingArchiveAccess};
  const token=record.meetingStats?.attendanceToken;
  if(token)return {Authorization:'Bearer '+token};
}
function meetingArchiveReader(record){
  const path='/api/meetings/'+meetingRoomId(record.url)+'/archive';
  return async (suffix='',zip=false)=>{
    const response=await fetch(path+suffix,{headers:meetingArchiveHeaders(record),
      cache:'no-store',signal:AbortSignal.timeout(zip?30000:8000)});
    if(!response.ok)throw Error('Meeting archive unavailable');
    return zip ? response.blob() : response.json();
  };
}
// Attendance is written automatically during a call. If localStorage fills up,
// keep only the pending change in a separate, account-scoped IndexedDB store.
const attendanceBackup=(()=>{
  const identity=window.briqIdentity || window.betaAccount;
  const account=identity?.id || identity?.email || 'local';
  let database,reported=false;
  function open(){
    return database ||= new Promise((resolve,reject)=>{
      const request=indexedDB.open('briq.meeting-history.'+account,1);
      request.onupgradeneeded=()=>request.result.createObjectStore('updates',{keyPath:'id'});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
  }
  async function write(update){
    const db=await open();
    return new Promise((resolve,reject)=>{
      const tx=db.transaction('updates','readwrite');
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error);
      update(tx.objectStore('updates'));
    });
  }
  function warn(){
    if(reported)return;
    reported=true;
    const notice=element('div','Browser storage is full. Meeting history could not be saved.','pref-toast');
    notice.role='status';
    (document.getElementById('workspace-alert-stack') || document.body).append(notice);
    setTimeout(()=>notice.remove(),8000);
  }
  function defer(record,existing){
    const {id,url,meetingStats}=record;
    // Never duplicate the organizer key or an entire calendar entry.
    const entry={id,url,meetingStats,...(!existing && {create:{id,url,type:'meeting',title:record.title,when:record.when,allDay:false}})};
    write(store=>{
      const read=store.get(id);
      read.onsuccess=()=>{
        const old=read.result;
        if(old && (old.meetingStats.startedAt>meetingStats.startedAt ||
            old.meetingStats.startedAt===meetingStats.startedAt && !old.meetingStats.pending && meetingStats.pending))return;
        store.put(entry);
      };
    }).catch(warn);
    return null;
  }
  function restore(){
    if(document.hidden)return;
    write(store=>{
      const read=store.getAll();
      read.onsuccess=()=>{
        if(!read.result.length)return;
        const latest=JSON.parse(workspaceStorage.getItem(recordsKey) || '[]');
        const records=new Map(latest.map(r=>[r.id,r]));
        for(const {id,url,meetingStats,create} of read.result){
          const current=records.get(id) || create;
          const old=current?.meetingStats;
          if(!current || current.url!==url || current.trash ||
             old && (old.startedAt>meetingStats.startedAt || old.startedAt===meetingStats.startedAt &&
                (!old.pending || meetingStats.pending && old.sampledAt>meetingStats.sampledAt)))continue;
          records.set(id,{...current,meetingStats});
        }
        const next=[...records.values()];
        // Leave the pending updates intact if localStorage still has no room.
        try{workspaceStorage.setItem(recordsKey,JSON.stringify(next));}catch{return;}
        workspaceRecords=next;
        store.clear();
        for(const r of next)if(r.type==='meeting' && r.meetingStats?.pending)checkMeetingCompletion(r);
        document.querySelector('.call-hub')?.navigation?.updateFilters();
      };
    }).catch(()=>{});
  }
  if(window===top){
    window.addEventListener('load',restore);
    window.addEventListener('focus',restore);
    window.addEventListener('storage',e=>{if(e.newValue===null)restore();});
  }
  return {defer,restore};
})();
function persistAttendance(record){
  const existing=workspaceRecords.find(r=>r.id===record.id);
  const next=existing?workspaceRecords.map(r=>r===existing?record:r):[...workspaceRecords,record];
  return persistRecords(recordsKey,workspaceRecords,next,{onQuota:()=>attendanceBackup.defer(record,existing)});
}
// An organizer leaving is only a checkpoint. Guests can keep the room alive.
function rememberGuestMeeting({room,startedAt,attendanceToken,participants}){
  if(!meetingLinks.encode(room) || !Number.isSafeInteger(startedAt) || startedAt<=0 || startedAt>Date.now()+60000)return;
  const token=typeof attendanceToken==='string' && meetingLinks.encode(attendanceToken) ? attendanceToken : undefined;
  const existing=workspaceRecords.find(r=>r.type==='meeting' && meetingRoomId(r.url)===room &&
    (r.meetingArchiveAccess || r.meetingStats?.startedAt===startedAt || !r.meetingStats));
  const current=existing?.meetingStats;
  if(current?.pending && current.room===room &&
    (!token || current.startedAt===startedAt && (current.attendanceToken===token || current.archiveRun))){
    if(Array.isArray(participants) && participants.length<=8 && participants.every(name=>typeof name==='string')){
      updateLiveMeeting(existing,{startedAt:Math.min(startedAt,current.startedAt),participants,participantCount:participants.length});
    }
    return existing.id;
  }
  const when=new Date(startedAt).toISOString();
  const record={...(existing || {id:crypto.randomUUID(),type:'meeting',title:'Untitled meeting',
    when,allDay:false,url:meetingLinks.invite(room)}),
    meetingStats:{room,startedAt,created:when,pending:true,attendanceToken:token,legacyAttendance:!token}};
  const saved=persistAttendance(record);
  if(!saved)return;
  workspaceRecords=saved;
  if(Array.isArray(participants) && participants.length<=8 && participants.every(name=>typeof name==='string')){
    updateLiveMeeting(record,{startedAt,participants,participantCount:participants.length});
  }
  checkMeetingCompletion(record);
  document.querySelector('.call-hub')?.navigation?.updateFilters();
  return record.id;
}
function saveMeetingCompletion(record,session,summary={}){
  const stats=record.meetingStats || {room:meetingRoomId(record.url)};
  const startedAt=session.startedAt ?? summary.startedAt;
  const endedAt=session.endedAt ?? summary.endedAt;
  const previous=stats.startedAt===startedAt ? stats : {};
  const participants=session.participants ?? summary.participants ?? (session.participantCount===previous.participantCount?previous.participants:undefined);
  const participantCount=session.participantCount || summary.participantCount || participants?.length;
  if(!Number.isSafeInteger(startedAt) || startedAt<=0 || !Number.isSafeInteger(endedAt) || endedAt<startedAt ||
    !Number.isSafeInteger(participantCount) || participantCount<1)return false;
  const meetingStats={room:stats.room,archiveRun:session.id || previous.archiveRun,startedAt,endedAt,participantCount,
    participants,created:session.created || new Date(endedAt).toISOString(),organizerId:previous.organizerId,
    attendanceToken:previous.attendanceToken};
  const saved=persistAttendance({...record,meetingStats});
  if(!saved)return false;
  workspaceRecords=saved;
  liveMeetings.delete(record.id);
  if(directoryPresence.get(stats.room)?.startedAt===startedAt)directoryPresence.delete(stats.room);
  if(record.meetingArchiveAccess && session.id)meetingRuns.set(record.meetingArchiveAccess,{...session,...meetingStats});
  document.querySelector('.call-hub')?.navigation?.updateFilters();
  return true;
}
function observedMeetingEnd(record,endedAt=Date.now()){
  const stats=record.meetingStats;
  const live=liveMeetings.get(record.id);
  const recent=live?.occurrence===stats.startedAt?live:null;
  return {startedAt:recent?.startedAt ?? stats.startedAt,endedAt,
    participantCount:Math.max(recent?.peakCount || 0,stats.participantCount || 0,1)};
}
async function meetingCompletion(record){
  const stats=record.meetingStats;
  if(stats.attendanceToken){
    const response=await fetch('/api/meetings/'+stats.room+'/attendance',{
      headers:{Authorization:'Bearer '+stats.attendanceToken},cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('Meeting attendance unavailable');
    const timing=await response.json();
    if(timing.active)return {active:true,live:timing};
    return {session:{...timing,created:new Date(timing.endedAt).toISOString()}};
  }
  if(stats.legacyAttendance){
    const response=await fetch('/api/meetings/'+stats.room+'/role',{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if(!response.ok)throw Error('Meeting presence unavailable');
    const {participants,completed}=await response.json();
    if(completed?.startedAt===stats.startedAt)return {session:completed};
    if(!Number.isSafeInteger(participants) || participants<0)throw Error('Meeting presence unavailable');
    const timing=observedMeetingEnd(record);
    if(participants)return {active:true,live:{startedAt:timing.startedAt,participantCount:participants}};
    return {session:timing};
  }
  const read=meetingArchiveReader(record);
  const {sessions,activeRun,live}=await read();
  const session=stats.archiveRun ? sessions.find(s=>s.id===stats.archiveRun) :
    sessions.find(s=>Date.parse(s.created)>=stats.startedAt && (!s.startedAt || s.startedAt<=stats.sampledAt+2000));
  if(!session)return {active:Boolean(activeRun && activeRun===stats.archiveRun),live};
  const summary=await read('/'+session.id+'/summary').catch(()=>({}));
  return {session,summary};
}
const attendanceChecks=new Map();
function checkMeetingCompletion(record){
  const keyOf=item=>item.meetingArchiveAccess || item.meetingStats?.attendanceToken || (item.meetingStats?.legacyAttendance?item.id:null);
  const access=keyOf(record);
  if(!access || attendanceChecks.has(access))return;
  const current=()=>workspaceRecords.find(r=>r.id===record.id && keyOf(r)===access);
  let attempts=0;
  async function check(){
    const latest=current(), stats=latest?.meetingStats;
    if(!stats?.pending || stats.room!==meetingRoomId(latest.url)){
      attendanceChecks.delete(access);
      return;
    }
    try{
      const {active,session,summary={},live}=await meetingCompletion(latest);
      if(session){
        const item=current();
        if(item?.meetingStats?.startedAt!==stats.startedAt || !item.meetingStats.pending){
          attendanceChecks.delete(access);
          if(item?.meetingStats?.pending)checkMeetingCompletion(item);
          return;
        }
        if(saveMeetingCompletion(item,session,summary)){
          if(summary.participants && session.id && item.meetingArchiveAccess)readMeetingRun(item,session,async()=>summary).catch(()=>{});
          attendanceChecks.delete(access);
          return;
        }
      }
      if(active){
        if(current()?.meetingStats?.startedAt===stats.startedAt)updateLiveMeeting(latest,live);
        attempts=0;
        attendanceChecks.set(access,setTimeout(check,document.hidden?15000:3000));
        return;
      }
    }catch{/* The final archive can still be uploading or temporarily unavailable. */}
    if(++attempts>12){attendanceChecks.delete(access);return;}
    attendanceChecks.set(access,setTimeout(check,attempts===1?1000:Math.min(30000,attempts*2500)));
  }
  attendanceChecks.set(access,setTimeout(check,300));
}
let meetingArchiveImporting;
async function importFinishedMeetingArchives(){
  if(!workspaceHasServer && !window.briqNativeMeetings)return;
  if(meetingArchiveImporting)return meetingArchiveImporting;
  meetingArchiveImporting=(async()=>{
    const snapshot=()=>files.map(file=>file.id+':'+file.updated).join('|');
    const before=snapshot();
    const meetings=(typeof workspaceRecords==='undefined'?[]:workspaceRecords).filter(record=>record.type==='meeting' && meetingRoomId(record.url));
    for(const record of meetings)if(record.meetingStats?.pending)checkMeetingCompletion(record);
    const records=meetings.filter(record=>record.meetingArchiveAccess);
    const pending=records.sort((a,b)=>calendarDate(b.when)-calendarDate(a.when)).values();
    async function worker(){
      for(const record of pending){
        const read=meetingArchiveReader(record);
        try{
          const {sessions=[]}=await read();
          const summaries=new Map();
          const summary=path=>{
            if(!summaries.has(path))summaries.set(path,read(path));
            return summaries.get(path);
          };
          await readMeetingRun(record,sessions[0],summary).catch(()=>{});
          // Include earlier calls that finished while this workspace was closed.
          for(const session of sessions.slice(1)){
            if(needsScoutArtifacts(session))importScoutArtifacts(record,session,await summary('/'+session.id+'/summary'));
          }
          if(!workspaceHasServer)continue;
          for(const session of sessions){
            // Large archives remain available on the meeting server. Do not
            // fetch the entire ZIP during startup just to build a recap note.
            if(!session.scoutPages&&!(session.materialsSize>30*1024*1024)){
              await saveMeetingArchive(record,await read('/'+session.id,true),{background:true}).catch(()=>{});
            }
            await saveMeetingRecapNote(record,await summary('/'+session.id+'/summary'),session.created,{background:true});
          }
        }catch{}
      }
    }
    await Promise.all(Array.from({length:workspaceHasServer?1:3},worker));
    if(snapshot()!==before && view==='Meetings' && !$('file-action-dialog')?.open)render();
  })().finally(()=>{meetingArchiveImporting=null;});
  return meetingArchiveImporting;
}
async function saveMeetingRecapNote(record,saved,created,{background=false}={}){
  const transcript=(saved.transcript || '').trim();
  const notes=(saved.notes || '').trim();
  if(!transcript && !notes && !saved.chat?.trim() && !saved.transcriptLines?.length)return null;
  const body=meetingNoteBody({notes:saved.notes,transcript:saved.transcript,entries:saved.transcriptLines,chat:saved.chatLines??saved.chat});
  const stamp=created ? new Date(created).toLocaleString() : new Date().toLocaleString();
  const previous=files.find(file=>file.meetingId===record.id && !file.trash && file.type==='Note' && !file.scoutArtifact && !file.meetingArchiveKey);
  if(previous){
    const current=previous.content || '';
    if(current.includes(body) || (transcript && current.includes(transcript)))return previous;
    if(!transcript && notes && current.includes(notes) && !/No transcript/.test(current))return previous;
    // A chat-only recap uses both empty placeholders but still has content.
    const content=!current.trim() || current.trim()===meetingNoteBody().trim()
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
function meetingPreviewSlot(host,cleanups,placeholder){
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
    host.replaceChildren(placeholder?placeholder(message):status);
    function setSource(view,blob,fragment=''){
      signal.throwIfAborted();
      const url=URL.createObjectURL(blob);
      signal.addEventListener('abort',()=>URL.revokeObjectURL(url),{once:true});
      view.src=url+fragment;
      host.replaceChildren(view);
    }
    try{await render(host,signal,setSource);}
    catch(error){
      if(!signal.aborted)host.replaceChildren(placeholder?placeholder('Recording unavailable'):element('p',error.message || 'Preview unavailable.'));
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
  if(window.name==='briq-split-tab' && window.parent.meetingCallOpen)return window.parent.meetingCallOpen();
  const stage = meetingCallStage();
  return Boolean(stage && !stage.hidden);
}
function postMeetingCallState(stage=meetingCallStage()) {
  if (!stage || stage.hidden) return;
  const frame = stage.querySelector('iframe');
  const target = nativeCallUrl(frame?.src);
  if (!target || ![location.origin, meetingOrigin].includes(target.origin)) return;
  const room = target.hash.slice(1).split('~')[0];
  const title = workspaceRecords.find(item => item.type === 'meeting' && meetingRoomId(item.url) === room)?.title;
  const account=window.briqIdentity || window.betaAccount;
  const displayName = workspaceStorage.getItem('synchronous.displayName')?.trim() || account?.name?.trim() || '';
  const compact = stage.classList.contains('meeting-call-compact');
  frame.contentWindow.postMessage({type:'briq-meeting-display', displayName,signedIn:Boolean(account?.id), theme:document.documentElement.dataset.theme, title,editable:Boolean(stage.querySelector('#meeting-call-title').dataset.record)}, target.origin);
  frame.contentWindow.postMessage({type:'briq-meeting-compact', compact,barOnly:stage.dataset.minimized==='bar'}, target.origin);
}
let compactCallPosition=null, compactCallDrag=null, compactCallMove=null, compactCallMoveFrame=0;
function compactCallInset() {
  return matchMedia('(max-width:700px)').matches ? 10 : 16;
}
function clampCompactCallPosition(stage, left, top, size=compactCallDrag) {
  const inset=compactCallInset();
  const width=size?.width ?? stage.offsetWidth, height=size?.height ?? stage.offsetHeight;
  return {
    left:Math.min(Math.max(inset, left), Math.max(inset, innerWidth-width-inset)),
    top:Math.min(Math.max(inset, top), Math.max(inset, innerHeight-height-inset))
  };
}
function applyCompactCallPosition(stage) {
  stage.style.transform='';
  if (compactCallPosition) {
    compactCallPosition=clampCompactCallPosition(stage, compactCallPosition.left, compactCallPosition.top);
    stage.style.left=compactCallPosition.left+'px';
    stage.style.top=compactCallPosition.top+'px';
    stage.style.right='auto';
    stage.style.bottom='auto';
    return;
  }
  const inset=compactCallInset();
  stage.style.left='auto';
  stage.style.right=inset+'px';
  stage.style.top='auto';
  stage.style.bottom=inset+'px';
}
function paintCompactCallDrag(stage) {
  compactCallMoveFrame=0;
  if (!compactCallDrag || !compactCallMove) return;
  compactCallPosition=clampCompactCallPosition(
    stage,
    compactCallDrag.originLeft+(compactCallMove.x-compactCallDrag.screenX),
    compactCallDrag.originTop+(compactCallMove.y-compactCallDrag.screenY),
    compactCallDrag
  );
  stage.style.transform='translate('+(compactCallPosition.left-compactCallDrag.originLeft)+'px,'+(compactCallPosition.top-compactCallDrag.originTop)+'px)';
}
function stopCompactCallDrag(stage) {
  if (compactCallMoveFrame) cancelAnimationFrame(compactCallMoveFrame);
  compactCallMoveFrame=0;
  compactCallMove=null;
  compactCallDrag=null;
  stage?.classList.remove('meeting-call-dragging');
  if (stage?.classList.contains('meeting-call-compact')) applyCompactCallPosition(stage);
  else if (stage) stage.style.transform='';
}
function moveCompactCallStage(stage, phase, screenX, screenY) {
  if (!stage.classList.contains('meeting-call-compact')) return;
  const x=Number(screenX), y=Number(screenY);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return;
  if (phase==='start') {
    const box=stage.getBoundingClientRect();
    compactCallDrag={screenX:x, screenY:y, originLeft:box.left, originTop:box.top, width:box.width, height:box.height};
    compactCallPosition={left:box.left, top:box.top};
    compactCallMove={x,y};
    stage.style.left=box.left+'px';
    stage.style.top=box.top+'px';
    stage.style.right='auto';
    stage.style.bottom='auto';
    stage.style.transform='';
    stage.classList.add('meeting-call-dragging');
    return;
  }
  if (!compactCallDrag) return;
  if (phase==='move' || phase==='end') {
    compactCallMove={x,y};
    if (phase==='move') {
      if (!compactCallMoveFrame) compactCallMoveFrame=requestAnimationFrame(()=>paintCompactCallDrag(stage));
      return;
    }
    if (compactCallMoveFrame) cancelAnimationFrame(compactCallMoveFrame);
    paintCompactCallDrag(stage);
    stopCompactCallDrag(stage);
  }
}
function fitMeetingCallStage(stage=meetingCallStage()) {
  if (!stage || stage.hidden) return;
  if (compactCallDrag && stage.classList.contains('meeting-call-compact')) return;
  if (stage.classList.contains('meeting-call-compact')) {
    const narrow = matchMedia('(max-width:700px)').matches;
    const inset = narrow ? 10 : 16;
    const barOnly=stage.dataset.minimized==='bar';
    const defaultHeight=narrow ? 188 : 228;
    const maxWidth=narrow ? 280 : 360;
    const ratio=barOnly ? 0 : Number(stage.dataset.miniAspect);
    const width=Math.min(maxWidth, Math.max(0,innerWidth-2*inset),
      ratio ? Math.max(0,innerHeight-72)*ratio+2 : Infinity);
    stage.style.width = width+'px';
    const height=stage.dataset.panel==='open' ? Number(stage.dataset.panelHeight) || 480
      : barOnly ? 40 : ratio ? 40+(width-2)/ratio : defaultHeight;
    stage.style.height = 'min('+height+'px, 100dvh - 32px)';
    applyCompactCallPosition(stage);
    return;
  }
  const ownerFrame=meetingOwnerTab?.matches('iframe.live-tab-body') ? meetingOwnerTab : null;
  const frameBounds=ownerFrame?.getBoundingClientRect();
  const content=ownerFrame?.contentDocument?.getElementById('workspace-content') || $('workspace-content');
  const bounds = content.getBoundingClientRect();
  if (!bounds.width) return;
  stage.style.left = Math.max(0, bounds.left + (frameBounds?.left || 0)) + 'px';
  stage.style.right = Math.max(0, innerWidth - bounds.right - (frameBounds?.left || 0)) + 'px';
  stage.style.top = Math.max(0, bounds.top + (frameBounds?.top || 0)) + 'px';
  stage.style.bottom = '0px';
  stage.style.width = '';
  stage.style.height = '';
}
let meetingOwnerTab;
window.replaceMeetingTab=(oldTab,replacement)=>{
  if(oldTab && meetingOwnerTab===oldTab)meetingOwnerTab=replacement;
};
function syncMeetingTabIndicator(stage){
  const button=stage?.hasAttribute('data-active') && !stage.hidden && stage.dataset.room
    ? window.meetingIndicatorButton?.(meetingOwnerTab) : null;
  for(const tab of document.querySelectorAll('[data-live-meeting-tab]')){
    if(tab!==button)tab.removeAttribute('data-live-meeting-tab');
  }
  if(button)button.toggleAttribute('data-live-meeting-tab',true);
}
function syncMeetingCallStage() {
  if(window.name==='briq-split-tab' && window.parent.syncMeetingCallStage)return window.parent.syncMeetingCallStage();
  const stage = meetingCallStage();
  syncMeetingTabIndicator(stage);
  if (!stage || stage.hidden) {
    document.body.classList.remove('meeting-call-open', 'meeting-call-compact-open');
    return;
  }
  const activeTab=window.activeMeetingWorkspaceTab?.();
  const activeDocument=activeTab?.matches('iframe.live-tab-body') ? activeTab.contentDocument : document;
  const route=activeDocument?.body?.dataset.route;
  const meetingPage=route==='Meetings' && !activeDocument.querySelector('.tab-search-page:not([hidden])');
  // A newly opened Meetings page must never inherit a detached owner's call.
  const ownerButton=window.meetingTabButton?.(meetingOwnerTab);
  const otherTab=activeTab!==meetingOwnerTab &&
    (!ownerButton || window.meetingTabButton?.(activeTab)!==ownerButton);
  // A sidebar change replaces the page in this tab. Only switching tabs hides the call.
  stage.toggleAttribute('data-outside-tab',otherTab);
  if(otherTab){
    stopCompactCallDrag(stage);
    document.body.classList.remove('meeting-call-open','meeting-call-compact-open');
    return;
  }
  const compact = !meetingPage || stage.hasAttribute('data-minimized') || $('settings-dialog').open;
  stage.classList.toggle('meeting-call-compact', compact);
  document.body.classList.toggle('meeting-call-open', !compact);
  document.body.classList.toggle('meeting-call-compact-open', compact);
  const back = stage.querySelector('#meeting-call-back');
  if (back) back.hidden = compact;
  if(!compact){
    delete stage.dataset.panel;
    stopCompactCallDrag(stage);
  }
  fitMeetingCallStage(stage);
  postMeetingCallState(stage);
}
function expandMeetingCall() {
  if (!meetingCallOpen()) return;
  if($('settings-dialog').open)window.hideSettingsPage?.(true);
  const owner=window.restoreMeetingWorkspaceTab?.(meetingOwnerTab) || window;
  meetingCallStage().removeAttribute('data-minimized');
  if(owner.document.body.dataset.route!=='Meetings' || owner.document.querySelector('.tab-search-page:not([hidden])')){
    (owner.showTabRoute || owner.navigate)('Meetings');
  }
  syncMeetingCallStage();
}
function minimizeMeetingCall(stage,barOnly=false){
  stage.dataset.minimized=barOnly?'bar':'player';
  delete stage.dataset.panel;
  syncMeetingCallStage();
}
function showWorkspaceMeetingExit(details,reason,href){
  const record=workspaceRecords.find(item=>item.type==='meeting' && meetingRoomId(item.url)===details.room);
  const meeting={...details,title:record?.title || details.title};
  meetingExit.show(meeting,reason,()=>{
    const target=href || (record?.meetingArchiveAccess ? organizerMeetingLink(record) : '/call.html#'+details.room);
    const tab=window.activeMeetingWorkspaceTab?.();
    const doc=tab?.matches('iframe.live-tab-body') ? tab.contentDocument : document;
    if(doc?.body?.dataset.route!=='Meetings' || doc.querySelector('.tab-search-page:not([hidden])')){
      (window.showTabRoute || navigate)('Meetings');
    }
    openNativeMeeting(target);
  });
}
function restoreMeetingExitNotice(){
  if(!reloadedMeeting)return;
  void meetingExit.afterReload(reloadedMeeting).then(reason=>{
    if(!meetingCallOpen())showWorkspaceMeetingExit(reloadedMeeting,reason);
  });
}
let pendingMeetingTabClose;
window.closeMeetingForTab=(tab,dismiss)=>{
  const stage=meetingCallStage();
  if(!stage || stage.hidden || window.meetingTabButton?.(meetingOwnerTab)!==tab)return false;
  if(!stage.hasAttribute('data-active')){
    closeNativeMeeting();
    return false;
  }
  if(!pendingMeetingTabClose){
    pendingMeetingTabClose=dismiss;
    const frame=stage.querySelector('iframe');
    frame.contentWindow.postMessage({type:'briq-close-meeting-tab'},new URL(frame.src).origin);
  }
  return true;
};
function closeNativeMeeting() {
  const stage = meetingCallStage();
  if (!stage) return;
  const frame = stage.querySelector('iframe');
  if(pendingMeetingTabClose)queueMicrotask(pendingMeetingTabClose);
  pendingMeetingTabClose=undefined;
  meetingOwnerTab = undefined;
  stage.messageInvitation=null;
  stage.directJoin=null;
  frame.src = 'about:blank';
  stage.hidden = true;
  window.cachedMeetingScoutContext=undefined;
  stage.querySelector('.meeting-call-bar').hidden=false;
  stage.classList.remove('meeting-call-compact');
  delete stage.dataset.active;
  delete stage.dataset.outsideTab;
  syncMeetingTabIndicator(stage);
  delete stage.dataset.room;
  delete stage.dataset.panel;
  delete stage.dataset.code;
  compactCallPosition=null;
  stopCompactCallDrag(stage);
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
  const back = button('',()=>stage.hasAttribute('data-active') ? minimizeMeetingCall(stage) : closeNativeMeeting());
  back.title='Back to meetings';
  back.setAttribute('aria-label',back.title);
  back.append(outlineIcon('back'));
  back.id = 'meeting-call-back';
  const title=element('input');
  title.id='meeting-call-title';
  title.placeholder='Untitled meeting';
  title.setAttribute('aria-label','Meeting name');
  title.maxLength=160;
  title.onkeydown=event=>{
    if(event.key==='Escape')title.value=title.defaultValue;
    if(['Enter','Escape'].includes(event.key))title.blur();
  };
  title.onblur=()=>{
    const record=workspaceRecords.find(item=>item.id===title.dataset.record);
    if(!record || title.readOnly || title.value===title.defaultValue)return;
    const name=title.value.trim() || title.placeholder;
    const saved=persistRecords(recordsKey,workspaceRecords,workspaceRecords.map(item=>item===record?{...item,title:name}:item));
    if(!saved){title.value=title.defaultValue;return;}
    workspaceRecords=saved;
    title.defaultValue=title.value=name===title.placeholder?'':name;
    postMeetingCallState(stage);
    document.querySelector('.call-hub')?.navigation?.updateFilters();
  };
  bar.append(back,title);
  const frame = element('iframe');
  frame.id = 'meeting-call-frame';
  function syncDisplay(){
    postMeetingCallState(stage);
  }
  let guestAdmission;
  frame.addEventListener('load',()=>{
    guestAdmission=undefined;
    delete stage.dataset.miniAspect;
    fitMeetingCallStage(stage);
    syncDisplay();
    if(stage.directJoin && !stage.hidden && new URL(frame.src).origin===location.origin){
      frame.contentWindow.postMessage({type:'briq-direct-join',room:stage.directJoin},location.origin);
      stage.directJoin=null;
    }
  });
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
  new MutationObserver(syncMeetingCallStage).observe($('settings-dialog'),{attributeFilter:['open']});
  addEventListener('resize',fit);
  addEventListener('message', event => {
    if (!['briq-meeting-close-canceled','briq-meeting-live','briq-meeting-admitted','briq-meeting-departed','briq-meeting-exit','briq-meeting-progress','briq-meeting-finished','briq-meeting-active','briq-meeting-title','briq-meeting-closed','briq-meeting-expand','briq-meeting-minimize','briq-meeting-panel','briq-meeting-mini-picture','briq-meeting-scout','briq-meeting-scout-context','briq-meeting-drag'].includes(event.data?.type)) return;
    const current = document.getElementById('meeting-call-frame');
    if (!current || event.source !== current.contentWindow) return;
    try { if (event.origin !== new URL(current.src).origin) return; } catch { return; }
    if(event.data.type==='briq-meeting-close-canceled'){
      pendingMeetingTabClose=undefined;
      return;
    }
    if(event.data.type==='briq-meeting-exit'){
      const {details,reason}=event.data;
      const target=nativeCallUrl(current.src);
      if(stage.hidden || !target || !details || target.hash.slice(1).split('~')[0]!==details.room ||
        !['left','ended','unavailable'].includes(reason))return;
      const closingTab=Boolean(pendingMeetingTabClose);
      closeNativeMeeting();
      if(!closingTab)showWorkspaceMeetingExit(details,reason,target.href);
      return;
    }
    if(event.data.type==='briq-meeting-live' || event.data.type==='briq-meeting-departed'){
      const {room,startedAt,occurrence,participants,meeting}=event.data;
      if(event.origin!==location.origin || new URL(current.src).hash.slice(1).split('~')[0]!==room)return;
      const callStart=occurrence ?? startedAt;
      const guestRecord=guestAdmission?.startedAt===callStart && guestAdmission.room===room ? guestAdmission.id : undefined;
      const record=workspaceRecords.find(r=>r.meetingStats?.pending && r.meetingStats.room===room &&
        (r.id===guestRecord || r.meetingStats.startedAt===callStart));
      if(!record)return;
      if(event.data.type==='briq-meeting-live'){
        if(Array.isArray(participants) && participants.length<=8 && participants.every(name=>typeof name==='string')){
          updateLiveMeeting(record,{startedAt:Math.min(startedAt,record.meetingStats.startedAt),participants,participantCount:participants.length});
        }
      }else if(participants===0){
        if(meeting)saveMeetingCompletion(record,meeting);
        else if(!record.meetingStats.attendanceToken && !record.meetingStats.archiveRun){
          saveMeetingCompletion(record,observedMeetingEnd(record));
        }else checkMeetingCompletion(record);
      }else if(Number.isSafeInteger(participants) && participants>0 && participants<=8){
        updateLiveMeeting(record,{startedAt:observedMeetingEnd(record).startedAt,participantCount:participants});
        checkMeetingCompletion(record);
      }
      return;
    }
    if(event.data.type==='briq-meeting-admitted'){
      if(event.origin===location.origin && new URL(current.src).hash==='#'+event.data.room){
        const {room,startedAt}=event.data;
        const id=rememberGuestMeeting(event.data);
        if(id)guestAdmission={id,room,startedAt};
      }
      return;
    }
    if(event.data.type==='briq-meeting-progress' || event.data.type==='briq-meeting-finished'){
      const {room,startedAt,endedAt,participantCount}=event.data;
      const record=workspaceRecords.find(item=>item.id===title.dataset.record);
      if(!record?.meetingArchiveAccess || meetingRoomId(record.url)!==room ||
        new URL(current.src).hash!=='#'+room+'~'+record.meetingArchiveAccess ||
        !Number.isSafeInteger(participantCount) || participantCount<1 ||
        !Number.isSafeInteger(startedAt) || !Number.isSafeInteger(endedAt) ||
        startedAt<=0 || startedAt>endedAt || endedAt>Date.now()+60000 ||
        (record.meetingStats?.sampledAt ?? record.meetingStats?.endedAt)>endedAt ||
        (record.meetingStats?.startedAt===startedAt && Number.isFinite(record.meetingStats?.endedAt)))return;
      const meetingStats={room,startedAt,sampledAt:endedAt,pending:true,participantCount,created:new Date(endedAt).toISOString()};
      if(typeof event.data.archiveRun==='string')meetingStats.archiveRun=event.data.archiveRun;
      const {participants}=event.data;
      if(Array.isArray(participants) && participants.length===participantCount && participants.every(name=>typeof name==='string')){
        meetingStats.participants=participants;
      }
      meetingStats.organizerId=(window.briqIdentity || window.betaAccount)?.id;
      const saved=persistAttendance({...record,meetingStats});
      if(!saved)return;
      workspaceRecords=saved;
      const navigation=document.querySelector('.call-hub')?.navigation;
      if(event.data.type==='briq-meeting-finished')checkMeetingCompletion(record);
      const previous=record.meetingStats;
      if(previous?.startedAt===startedAt && previous.participantCount===participantCount){
        navigation?.updateDuration(record,meetingStats);
      }else navigation?.updateFilters();
      return;
    }
    if(event.data.type==='briq-meeting-active'){
      // A previous iframe navigation can still have a queued state message.
      if(stage.hidden || !stage.dataset.room || event.data.room!==stage.dataset.room ||
        typeof event.data.active!=='boolean')return;
      if(event.data.active && stage.messageInvitation && event.origin===location.origin){
        const invitation=stage.messageInvitation;
        stage.messageInvitation=null;
        void sendMessageCall(invitation);
      }
      stage.toggleAttribute('data-active',event.data.active===true);
      syncMeetingTabIndicator(stage);
      bar.hidden=event.data.active===true;
      return;
    }
    if(event.data.type==='briq-meeting-title'){
      if(!title.readOnly && typeof event.data.title==='string'){
        title.value=event.data.title.slice(0,title.maxLength);
        title.onblur();
        syncDisplay();
      }
      return;
    }
    if(event.data.type==='briq-meeting-expand')return expandMeetingCall();
    if(event.data.type==='briq-meeting-minimize')return minimizeMeetingCall(stage,event.data.barOnly);
    if(event.data.type==='briq-meeting-mini-picture'){
      const {ratio}=event.data;
      if(!stage.hidden && Number.isFinite(ratio) && ratio>0)stage.dataset.miniAspect=String(ratio);
      else delete stage.dataset.miniAspect;
      return fitMeetingCallStage(stage);
    }
    if(event.data.type==='briq-meeting-panel'){
      if(!stage.classList.contains('meeting-call-compact'))return;
      stage.dataset.panel=event.data.open?'open':'closed';
      stage.dataset.panelHeight=String(Math.max(40,Math.min(480,Number(event.data.height)||480)));
      return fitMeetingCallStage(stage);
    }
    if(event.data.type==='briq-meeting-scout-context'){
      if(event.data.context && typeof event.data.context.text==='string')
        window.cachedMeetingScoutContext={label:String(event.data.context.label || 'Live meeting').slice(0,160),text:event.data.context.text.slice(-14000)};
      return;
    }
    if(event.data.type==='briq-meeting-scout')return;
    if(event.data.type==='briq-meeting-drag'){
      if(!['start','move','end'].includes(event.data.phase))return;
      return moveCompactCallStage(stage, event.data.phase, event.data.x, event.data.y);
    }
    closeNativeMeeting();
  });
  return stage;
}
function openNativeMeeting(href,owner=window.activeMeetingWorkspaceTab?.(),{messageCall,invitation,directJoin}={}) {
  const target = nativeCallUrl(href);
  if (!target) return false;
  // A workspace tab can close while the call is live. Keep the call's iframe in the parent.
  if(window.name==='briq-split-tab' && window.parent.openNativeMeeting)return window.parent.openNativeMeeting(target.href,window.frameElement,{messageCall,invitation,directJoin});
  const room=target.hash.slice(1).split('~')[0];
  const current=meetingCallStage();
  if(current?.hasAttribute('data-active')){
    if(current.dataset.room===room)expandMeetingCall();
    else workspaceAlert('Leave your current meeting before opening another.');
    return current.dataset.room===room;
  }
  meetingExit.clear();
  compactCallPosition=null;
  stopCompactCallDrag(meetingCallStage());
  const stage = ensureMeetingCallStage();
  const frame = stage.querySelector('iframe');
  stage.dataset.room=room;
  stage.messageInvitation=invitation;
  stage.directJoin=directJoin ? room : null;
  if(!workspaceRecords.some(item=>item.type==='meeting' && meetingRoomId(item.url)===room)){
    const stored=workspaceStorage.getItem(recordsKey);
    if(stored)workspaceRecords=JSON.parse(stored);
  }
  const record=workspaceRecords.find(item=>item.type==='meeting' && meetingRoomId(item.url)===room);
  const title=stage.querySelector('#meeting-call-title');
  title.dataset.record=record?.id || '';
  title.readOnly=!record;
  title.hidden=!record;
  title.defaultValue=title.value=record?.title && !['Instant meeting','Untitled meeting'].includes(record.title)?record.title:'';
  frame.dataset.meetingOrigin = target.origin;
  if(messageCall)target.searchParams.set('messageCall',messageCall);
  const framePath='/call.html'+target.search+target.hash;
  frame.src = meetingPageOrigin(target.origin) === target.origin
    ? target.href : new URL(framePath,location.origin).href;
  if(!window.briqMeetingOrigin)loadSynchronousMeetingOrigin().then(()=>{
    if(stage.hidden || stage.hasAttribute('data-active') || stage.dataset.room!==room || frame.dataset.meetingOrigin!==target.origin)return;
    const next=meetingPageOrigin(target.origin) === target.origin
      ? target.href : new URL(framePath, location.origin).href;
    if(frame.src!==next)frame.src=next;
  }).catch(()=>{});
  if(target.origin===location.origin || target.origin===window.briqMeetingOrigin){
    stage.dataset.code=meetingLinks.encode(target.hash.slice(1).split('~')[0]);
  }else delete stage.dataset.code;
  stage.removeAttribute('data-minimized');
  meetingOwnerTab = owner;
  stage.hidden = false;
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
      const record={id:crypto.randomUUID(),type:'meeting',title:'Untitled meeting',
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
  const previous = files.find(file => file.meetingId === record.id && !file.trash && file.type === 'Note' && !file.scoutArtifact && !file.meetingArchiveKey);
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

function localMeetingPeriods(now) {
  const upcoming=[],past=[];
  for(const record of localRecordsFor('Meetings')){
    if(record.meetingArchived || record.meetingDeleted)continue;
    const start=calendarDate(record.when);
    const occurred=start<=now || meetingRun(record);
    if(occurred)past.push(record);
    if(!record.series && !record.repeat){
      if(!occurred)upcoming.push(record);
      continue;
    }
    // Calendar includes overlapping slots. Skip them to find the next start.
    const horizon=new Date(now);
    horizon.setFullYear(horizon.getFullYear()+1);
    if(start>=horizon)horizon.setTime(start.getTime()+86400000);
    try{
      const next=calendarOccurrences(record,now,horizon)
        .filter(({item})=>calendarDate(item.when)>now && !meetingRun(item))
        .sort((a,b)=>calendarDate(a.item.when)-calendarDate(b.item.when))[0];
      if(next)upcoming.push({...next.item,scheduleOccurrence:next.key});
    }catch(error){console.warn('Unable to expand meeting',error.message);}
  }
  return {upcoming,past};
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
function meetingServiceFor(record){
  let host;
  try{host=new URL(record.url || record.location).hostname}catch{return null}
  return meetingServices.find(([, ,domains])=>domains.some(domain=>host===domain || host.endsWith('.'+domain)));
}
function meetingProviderIcon(record){
  const service=meetingServiceFor(record);
  const link=record.url || record.location;
  const native=link && nativeCallUrl(link);
  let name='Meeting', domain;
  if(service)[name,domain]=service;
  else if(native)name='Briq';
  else if(link && /^https?:\/\/(?:[\w-]+\.)*webex\.com(?:\/|$)/i.test(link)){
    name='Webex';
    domain='webex.com';
  }
  const icon=element('span','','meeting-provider-icon');
  icon.title=name;
  icon.setAttribute('role','img');
  icon.setAttribute('aria-label',name);
  if(domain){
    const image=element('img');
    image.alt='';
    image.src=workspaceAppIcons[domain];
    icon.append(image);
  }else if(native)icon.append(workspaceTabIcon('Meetings','video'));
  else icon.append(outlineIcon('video'));
  return icon;
}
function matchesMeetingServices(record){
  const service=meetingServiceFor(record);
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
  const period = value => invoke(current => {
    const shell=window.name==='briq-split-tab' ? window.parent : window;
    const stage=shell.meetingCallStage();
    if(stage?.matches('[data-active]:not([hidden]):not(.meeting-call-compact)')){
      shell.minimizeMeetingCall(stage);
    }
    current.period(value);
  });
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
  addSourceAction(periods,'Meetings');
  for(const [id,label,icon] of [
    ['all','Directory','directory'],
    ['live','Live','video'],
    ['pinned','Pinned','pin'],
    ['starred','Starred','star'],
    ['upcoming','Upcoming','calendar'],
    ['past','Past','recent'],
    ['archived','Archived','archive'],
    ['deleted','Deleted','trash'],
    ['tags','Tags','tag']
  ]){
    const row=ui.item(label,icon,()=>period(id),state?.period===id);
    if(id==='past')row.style.marginBottom='12px';
  }
}

function renderMeetings(host) {
  const sources = new Map();
  let requestNumber = 0;
  const status = element('div','','calendar-warning');status.setAttribute('role','status');
  let meetingAccounts=new Set();
  const accountsMenu=mailToolbarMenu('Accounts','video','start');
  const accountLabel=accountsMenu.trigger.querySelector('span');
  const accountsHeading=accountsMenu.panel.querySelector('.mail-menu-heading');
  accountsMenu.trigger.classList.add('meeting-action','meeting-accounts');
  const pickMeetingAccount=accountPicker(accountsMenu.panel,()=>meetingAccounts,selection=>{
    meetingAccounts=selection;
    accountLabel.textContent=selection.size ? 'Accounts ('+selection.size+')' : 'Accounts';
    selected=key='';
    draw();
  });
  function fillAccounts(connected={}){
    const options=[['all','All accounts'],['local',window.briqIdentity?.email || window.betaAccount?.email || 'Briq']];
    for(const [id,label] of Object.entries(calendarNames)){
      if(connected[id]?.connected)options.push([id,connected[id].email || label]);
    }
    accountsMenu.panel.replaceChildren(accountsHeading,...options.map(([id,label])=>{
      const option=pickMeetingAccount(element('button',label),id==='all'?[]:[id]);
      if(calendarNames[id])option.title=calendarNames[id];
      return option;
    }));
    addSourceAction(accountsMenu.panel,'Meetings');
  }
  fillAccounts();
  loadSynchronousMeetingOrigin().catch(()=>{});
  const search = element('input');
  search.type = 'search';search.placeholder = 'Search meetings';search.setAttribute('aria-label',search.placeholder);
  const saved=workspaceNavigation.restoringPosition?.meeting;
  let period = saved?.period || 'all', sort=saved?.sort || 0;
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
    ['Refresh meetings',()=>{attendanceBackup.restore();refresh();importFinishedMeetingArchives().catch(()=>{});}],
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
  const detailHeader=element('header','','meeting-reader-header');
  const back=button('',returnToDirectory);
  back.title='Back to meetings';
  back.setAttribute('aria-label',back.title);
  back.append(outlineIcon('back'));
  page.insertBefore(detailHeader,body);
  let directoryScroll=0;
  function scrollContainer(){
    for(let node=page.parentElement;node;node=node.parentElement){
      if(/auto|scroll/.test(getComputedStyle(node).overflowY))return node;
    }
    return document.scrollingElement;
  }
  function returnToDirectory(){
    if(document.fullscreenElement===page)document.exitFullscreen().catch(()=>{});
    const previous=key;
    selected=key='';
    draw();
    scrollContainer().scrollTop=directoryScroll;
    rows.get(previous)?.focus({preventScroll:true});
    workspaceNavigation.changed();
  }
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
  function meetingContext(record,run,scheduled){
    if(run?.live)return 'In progress';
    if(run?.recordings?.length)return 'Recording available';
    const count=run?.participantCount;
    if(count)return count===1?'Solo meeting':count+' people joined';
    if(record.guests?.length)return 'Invited '+record.guests.join(', ');
    if(scheduled)return 'Scheduled meeting';
    return run?'Archived session':'No summary available';
  }
  const tagColor=name=>workspaceStorage.getItem('briq.meeting.tagColor.'+name) || '#808080';
  function meetingChips(record,remove){
    const chips=element('span','','meeting-chips');
    for(const name of record.meetingTags || []){
      const chip=button('',()=>remove(name));
      const dot=element('span','','mail-tag-dot');
      dot.style.backgroundColor=tagColor(name);
      chip.append(dot,element('span',name));
      chip.title=name;
      chip.ariaLabel='Remove tag '+name;
      chip.append('×');
      chips.append(chip);
    }
    return chips;
  }
  let clockTimer;
  function tickClocks(){
    clockTimer=null;
    if(!page.isConnected)return;
    const clocks=page.querySelectorAll('.meeting-length[data-live-start]');
    for(const clock of clocks)clock.lastChild.nodeValue=liveClock(Number(clock.dataset.liveStart));
    if(clocks.length)clockTimer=setTimeout(tickClocks,1000-Date.now()%1000);
  }
  function durationLabel(record,run,scheduled,date){
    const duration=element('span','','meeting-length');
    if(run?.live){
      duration.dataset.liveStart=run.startedAt;
      duration.style.fontVariantNumeric='tabular-nums';
      duration.title='Elapsed meeting time';
      duration.append(outlineIcon('scheduledMail'),liveClock(run.startedAt));
      if(!clockTimer)clockTimer=setTimeout(tickClocks,1000-Date.now()%1000);
      return duration;
    }
    const through=run?.endedAt ?? run?.sampledAt;
    const elapsed=Number.isFinite(through) && Number.isFinite(run?.startedAt) ? through-run.startedAt : NaN;
    const planned=scheduled && record.end && Math.round((calendarDate(record.end)-date)/60000);
    const length=elapsed>=0 ? (elapsed<60000?'<1 min':Math.round(elapsed/60000)+' min')
      : scheduled && record.allDay?'All day':planned>0?planned+' min':'—';
    duration.append(outlineIcon('scheduledMail'),length);
    duration.title=elapsed>=0?Math.floor(elapsed/60000)+' min '+Math.floor(elapsed/1000%60)+' sec':scheduled?'Scheduled duration':'Call duration unavailable';
    return duration;
  }
  // Avoid rebuilding the list and closing menus or resetting playback on each tick.
  function updateDuration(record,stats){
    const id=keyOf(record);
    const row=rows.get(id);
    if(!row)return;
    const latest={...record,meetingStats:stats};
    const run=meetingRun(latest);
    if(run?.live){
      for(const target of key===id?[row,detailHeader]:[row]){
        const count=target.querySelector('.meeting-count');
        if(count){count.lastChild.nodeValue=String(run.participantCount);count.title='Currently in meeting';}
      }
      const snippet=row.querySelector('.meeting-snippet');
      if(snippet && !meetingSnippet(record,'')){
        snippet.textContent=snippet.title='In progress';
        const subtitle=key===id && detailHeader.querySelector('.meeting-reader-subtitle');
        if(subtitle)subtitle.textContent=subtitle.title=snippet.title;
      }
      const roster=key===id && detailHeader.querySelector('.meeting-roster');
      if(roster)renderMeetingParticipants(roster,latest);
    }
    const duration=durationLabel(record,run,false);
    row.querySelector('.meeting-length').replaceWith(duration);
    if(key===id){
      detailHeader.querySelector('.meeting-length')?.replaceWith(duration.cloneNode(true));
      const actions=inspector.querySelector('.meeting-detail-actions');
      if(actions && Boolean(actions.querySelector('.meeting-live-badge'))!==Boolean(run?.live)){
        setMeetingCallAction(latest,actions,Boolean(run?.live));
      }
    }
  }
  function meetingSummary(record,date,today,notes){
    const open=button('',()=>inspect(record,true),'meeting-entry-title');
    open.dataset.key=keyOf(record);
    const label=element('span','','meeting-name');
    const subject=element('span',record.title,'meeting-subject');
    if(record.provider)subject.append(element('small',calendarNames[record.provider]));
    subject.title=subject.textContent;
    label.append(subject);
    const run=meetingRun(record);
    const scheduled=!run && date>new Date();
    const snippet=run?.preview || meetingSnippet(record,notes) ||
        meetingContext(record,run,scheduled);
    const heading=element('span',snippet,'meeting-snippet');
    heading.title=snippet;
    label.append(heading);
    const people=element('span','','meeting-count');
    const count=run?.participantCount ?? (scheduled && record.guests?.length ? record.guests.length+(record.provider?0:1) : null);
    people.append(outlineIcon('people'),String(count || '—'));
    people.title=run?.live?'Currently in meeting':!count?'Attendance unavailable':scheduled?'Invited participants':'Participants who joined';
    const duration=durationLabel(record,run,scheduled,date);
    const start=run?.startedAt ? new Date(run.startedAt) : date;
    const time=element('time',!record.allDay && start.toDateString()===today ? agendaClock(start) : dateText.format(start));
    time.title=record.allDay ? start.toLocaleDateString() : start.toLocaleString();
    time.dateTime=run?.startedAt ? start.toISOString() : record.when;
    const description=element('span','','meeting-description');
    description.append(label,element('span','LIVE','meeting-live-badge'));
    if(record.meetingTags?.length){
      const dots=element('span','','meeting-tag-dots');
      dots.title=record.meetingTags.join(', ');
      dots.setAttribute('role','img');
      dots.ariaLabel='Tags: '+dots.title;
      for(const name of record.meetingTags.slice(0,3)){
        const dot=element('span','','mail-tag-dot');
        dot.style.backgroundColor=tagColor(name);
        dots.append(dot);
      }
      description.append(dots);
      time.prepend(dots.cloneNode(true));
    }
    open.append(meetingProviderIcon(record),description,people,duration,time);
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
    selected=key='';
    directoryScroll=0;
    workspaceNavigation.changed();
    search.value='';
    refresh();
  }
  function inspect(record, explicit=false){
    const id=keyOf(record), row=rows.get(id);
    if(!row)return;
    releasePreview?.();releasePreview=null;
    if(explicit)directoryScroll=scrollContainer().scrollTop;
    key=id;
    if(explicit){selected=key;workspaceNavigation.changed();}
    navigationChanged();
    page.classList.add('reading-meeting');
    const title=element('h2');
    if(record.provider){
      const event=button(record.title,()=>editCloudEvent(record.provider,record.remote));
      event.title=record.remote.editable?'Edit meeting':'View event';
      event.setAttribute('aria-label',event.title);
      title.append(event);
    }else{
      const input=element('input','','meeting-reader-title');
      input.setAttribute('aria-label','Meeting name');
      input.placeholder='Untitled meeting';
      input.maxLength=160;
      input.defaultValue=record.title===input.placeholder?'':record.title || '';
      input.onkeydown=event=>{
        if(event.isComposing)return;
        if(event.key==='Escape')input.value=input.defaultValue;
        if(event.key==='Enter' || event.key==='Escape'){
          event.preventDefault();
          event.stopPropagation();
          input.blur();
        }
      };
      input.onblur=()=>{
        if(input.value===input.defaultValue)return;
        const name=input.value.trim() || input.placeholder;
        const next=workspaceRecords.map(item=>item.id===record.id?{...item,title:name}:item);
        const saved=persistRecords(recordsKey,workspaceRecords,next);
        if(!saved){input.value=input.defaultValue;return;}
        workspaceRecords=saved;
        input.defaultValue=input.value=name===input.placeholder?'':name;
        // Keep the current player and any open sections mounted while renaming.
        record.title=name;
        navigationChanged();
      };
      title.append(input);
    }
    const subtitle=row.querySelector('.meeting-snippet').cloneNode(true);
    subtitle.className='meeting-reader-subtitle';
    detailHeader.replaceChildren(back,meetingProviderIcon(record),title,subtitle,
      ...[...row.querySelectorAll(':scope > .meeting-description ~ *')].map(node=>node.cloneNode(true)),...rowActions(record,true));
    body.append(inspector);
    if(explicit){
      scrollContainer().scrollTop=0;
      back.focus({preventScroll:true});
    }
    const count=detailHeader.querySelector('.meeting-count');
    const roster=element('div','','meeting-roster');
    roster.popover='auto';
    roster.setAttribute('aria-label','Participants');
    renderMeetingParticipants(roster,record);
    const toggle=button('',null,'meeting-roster-toggle');
    toggle.ariaLabel='Show participants';
    toggle.popoverTargetElement=roster;
    roster.addEventListener('beforetoggle',event=>{
      if(event.newState!=='open')return;
      const openRun=meetingRun(record);
      const stats=record.meetingStats;
      const room=meetingRoomId(record.url);
      const token=stats?.startedAt===openRun?.startedAt && stats?.attendanceToken;
      const read=record.meetingArchiveAccess && room ? meetingArchiveReader(record) : null;
      const loadRoster=async()=>{
        if(token && room){
          const response=await fetch('/api/meetings/'+room+'/attendance',{
            headers:{Authorization:'Bearer '+token},cache:'no-store',signal:AbortSignal.timeout(8000)
          });
          if(response.ok){
            const attendance=await response.json();
            if(attendance.participants?.length)return attendance;
          }
        }
        if(read && openRun?.live)return (await read()).live;
        if(read && openRun?.id)return read('/'+openRun.id+'/summary');
      };
      if(openRun)loadRoster().then(data=>{
        if(!roster.isConnected || !data?.participants?.length || data.startedAt!==openRun.startedAt)return;
        if(openRun.live && data.active===false)return;
        renderMeetingParticipants(roster,record,data.participants);
      }).catch(()=>{});
      const origin=toggle.closest('.meeting-row-menu') || !toggle.offsetWidth
        ? detailHeader.querySelector('.meeting-reader-more') : toggle;
      const rect=origin.getBoundingClientRect();
      roster.style.top=(rect.bottom+6)+'px';
      roster.style.right=Math.max(8,Math.min(innerWidth-rect.right,innerWidth-Math.min(360,innerWidth*0.85)-8))+'px';
    });
    toggle.append(count);
    const anchor=element('span','','meeting-roster-anchor');
    anchor.append(toggle);
    detailHeader.append(roster);
    detailHeader.insertBefore(anchor,detailHeader.querySelector('.meeting-length'));
    renderDetails(record,roster);
  }
  function renderDetails(record,roster){
    const run=meetingRun(record);
    inspector.hidden=false;
    inspector.replaceChildren();
    const metadata=element('dl','','schedule-detail');
    const field=(name,value)=>{if(value)metadata.append(element('dt',name),element('dd',value))};
    if(record.meetingTags?.length){
      detailHeader.querySelector('.meeting-roster-anchor').before(
        meetingChips(record,name=>saveTags(record,record.meetingTags.filter(tag=>tag!==name)))
      );
    }
    field('Location',record.location);

    field('Description',record.body || record.remote?.description);
    if(metadata.childElementCount)inspector.append(metadata);
    const slots=meetingSections(record);
    const review=element('div','','meeting-review-top');
    slots.reader=review;
    const player=element('div','','meeting-review-player');
    const buttons=element('div','','meeting-detail-actions');
    player.append(buttons);
    review.append(player,slots.review);
    inspector.prepend(review);
    slots.placeholder=emptyMeetingPlayer('No recording available',review);
    player.prepend(slots.placeholder);
    addMeetingActions(record,buttons,Boolean(run?.live));
    slots.participants=roster;
    const canReview=run && !run.live && !record.provider &&
      (record.meetingArchiveAccess || !record.meetingStats?.pending);
    const releaseArchive=canReview ? showAutomaticMeetingArchives(record,inspector,undefined,slots) : null;
    const viewport=scrollContainer();
    const tabs=slots.review.querySelector('.meeting-review-tabs');
    function updateReviewViewport(){
      const picture=player.querySelector('.meeting-player > :is(video,.meeting-video-empty)');
      if(!picture)return;
      const frame=picture.parentElement.getBoundingClientRect();
      const controls=picture.nextElementSibling.getBoundingClientRect();
      const pictureHeight=controls.top-frame.top;
      if(pictureHeight<=0)return;
      if(document.fullscreenElement===page){
        review.style.setProperty('--fullscreen-picture-height',pictureHeight+'px');
        return;
      }
      const top=review.getBoundingClientRect().top;
      review.style.setProperty('--meeting-picture-top',(frame.top-top)+'px');
      review.style.setProperty('--meeting-picture-height',pictureHeight+'px');
      review.style.setProperty('--meeting-picture-ratio',frame.width/pictureHeight);
      const bottom=viewport===document.scrollingElement ? innerHeight :
        Math.min(innerHeight,viewport.getBoundingClientRect().bottom);
      const padding=parseFloat(getComputedStyle(inspector).paddingBottom);
      review.style.setProperty('--meeting-review-available',Math.max(0,bottom-top-viewport.scrollTop-padding)+'px');
      review.style.setProperty('--meeting-review-fixed',(player.offsetHeight+tabs.offsetHeight)+'px');
    }
    const pictureObserver=new ResizeObserver(updateReviewViewport);
    pictureObserver.observe(player);
    pictureObserver.observe(detailHeader);
    pictureObserver.observe(tabs);
    pictureObserver.observe(viewport);
    window.addEventListener('resize',updateReviewViewport);
    document.addEventListener('fullscreenchange',updateReviewViewport);
    releasePreview=()=>{
      pictureObserver.disconnect();
      document.removeEventListener('fullscreenchange',updateReviewViewport);
      window.removeEventListener('resize',updateReviewViewport);
      releaseArchive?.();
    };
  }
  function saveTags(record,meetingTags){
    const next=workspaceRecords.map(item=>item.id===record.id?{...item,meetingTags}:item);
    const saved=persistRecords(recordsKey,workspaceRecords,next);
    if(!saved)return false;
    workspaceRecords=saved;
    draw();
    return true;
  }
  async function meetingInviteLink(record){
    if(!record.provider && !meetingRoomId(record.url))await ensureBriqMeetingLink(record);
    const room=meetingRoomId(record.url);
    const link=room?meetingLinks.invite(room):record.url;
    if(!safeMeetingUrl(link))throw Error('Meeting link unavailable.');
    return link;
  }
  async function copyMeetingLink(record){
    const link=await meetingInviteLink(record);
    try{
      await navigator.clipboard.writeText(link);
      return true;
    }catch{
      await workspacePrompt('Copy meeting link',link);
      return false;
    }
  }
  function setMeetingCallAction(record,buttons,live){
    buttons.querySelector('.join-meeting')?.remove();
    buttons.querySelector('.meeting-live-badge')?.remove();
    const label=live?'Join call':'Call again';
    let join;
    if(!record.provider && (nativeCallUrl(record.url) || record.meetingArchiveAccess)){
      join=meetingAnchor(label,organizerMeetingLink(record));
    }else if((live || record.provider) && safeMeetingUrl(record.url)){
      join=meetingAnchor(label,record.url);
    }else if(!record.provider && !live){
      join=button(label,async()=>{
        join.disabled=true;
        try{openNativeMeeting(await ensureBriqMeetingLink(record));}
        catch(error){workspaceAlert(error.message || 'Could not start the meeting.');}
        finally{join.disabled=false;}
      },'join-meeting');
    }
    if(join){
      join.prepend(outlineIcon('phone'));
      join.toggleAttribute('data-live',live);
      buttons.prepend(join);
    }
    if(live)buttons.prepend(element('span','LIVE','meeting-live-badge'));
    const fullscreen=buttons.parentElement?.querySelector('.meeting-player:has(.meeting-video-empty) .playback-fullscreen');
    if(fullscreen)fullscreen.disabled=!live && fullscreen.getAttribute('aria-pressed')!=='true';
  }
  function addMeetingActions(record,buttons,live=false){
    setMeetingCallAction(record,buttons,live);
    if(!record.provider || safeMeetingUrl(record.url)){
      const shareLabel=element('span','Share meeting');
      const share=button('',async()=>{
        try{
          if(await copyMeetingLink(record)){
            shareLabel.textContent='Link copied';
            setTimeout(()=>shareLabel.textContent='Share meeting',1800);
          }
        }catch(error){workspaceAlert(error.message);}
      });
      share.append(outlineIcon('link'),shareLabel);
      buttons.append(share);
    }
    if(!record.provider){
      const tags=button('Add tag',()=>openTagDialog({
        attach:true, colorFor:tagColor,
        tags:[...new Set(workspaceRecords.filter(item=>item.type==='meeting').flatMap(item=>item.meetingTags || []))],
        submit(name,color,existing){
          const current=workspaceRecords.find(item=>item.id===record.id)?.meetingTags || [];
          if(current.includes(name))return;
          if(!existing)workspaceStorage.setItem('briq.meeting.tagColor.'+name,color);
          return saveTags(record,[...current,name]);
        }
      }));
      tags.prepend(outlineIcon('tag'));
      buttons.append(tags);
    }
  }
  function rowActions(record,reader=false){
    const {trigger,panel}=libraryPopup(reader?'Meeting actions':'More actions for '+record.title,'more');
    if(reader)trigger.classList.add('meeting-reader-more');
    else trigger.className='meeting-disclosure';
    panel.classList.add('meeting-row-menu');
    panel.addEventListener('beforetoggle',event=>{
      // Move the live controls together so the clock and roster stay current.
      if(event.newState!=='open'){
        if(reader && panel.parentElement===detailHeader && panel.querySelector('.meeting-roster-anchor')){
          detailHeader.querySelector('time').before(panel.querySelector('.meeting-roster-anchor'),panel.querySelector('.meeting-length'));
        }
        return;
      }
      const action=(icon,label,handler)=>{
        const item=button(label,handler);
        item.prepend(typeof icon==='string'?outlineIcon(icon):icon);
        return item;
      };
      panel.replaceChildren();
      if(reader && getComputedStyle(detailHeader).display==='grid'){
        panel.append(detailHeader.querySelector('.meeting-roster-anchor'),detailHeader.querySelector('.meeting-length'));
      }
      if(record.meetingDeleted){
        panel.append(action('archive','Restore',()=>updateSavedMeeting(record,{meetingDeleted:false})));
        return;
      }
      if(reader){
        const title=detailHeader.querySelector('h2 input, h2 button');
        const rename=action('draft',record.provider?'Edit meeting':'Rename',()=>{
          if(record.provider)title?.click();
          else{title?.focus();title?.select();}
        });
        panel.append(rename);
        if(!record.provider || safeMeetingUrl(record.url)){
          panel.append(action('externalLink','Share meeting',async()=>{
            try{
              const url=await meetingInviteLink(record);
              if(typeof navigator.share==='function')await navigator.share({title:record.title,url});
              else await workspacePrompt('Share meeting',url);
            }catch(error){if(error.name!=='AbortError')workspaceAlert(error.message);}
          }),action('link','Copy link',async()=>{
            try{await copyMeetingLink(record);}
            catch(error){workspaceAlert(error.message);}
          }));
        }
      }else{
        addMeetingActions(record,panel);
        panel.prepend(action('externalLink','Open meeting',()=>inspect(record,true)));
      }
      if(!record.provider){
        if(!reader)panel.append(
          action('checkboxField','Create linked task',()=>sourceTaskDialog({kind:'record',id:record.id,name:record.title})),
          action('note','Create meeting notes',()=>openMeetingNote(record,record.title,record.body || '')));
        const current=workspaceRecords.find(item=>item.id===record.id) || record;
        panel.append(
          action('pin',current.meetingPinned?'Unpin':'Pin',()=>updateSavedMeeting(current,{meetingPinned:!current.meetingPinned},reader)),
          action('star',current.meetingStarred?'Unstar':'Star',()=>updateSavedMeeting(current,{meetingStarred:!current.meetingStarred},reader)));
      }
      if(reader){
        const mute=inspector.querySelector('.meeting-player button[aria-label="Mute"], .meeting-player button[aria-label="Unmute"]');
        const playbackIcon=mute?.querySelector('svg')?.cloneNode(true);
        playbackIcon?.classList.add('outline-icon');
        const playback=action(playbackIcon || 'video',
          mute?.getAttribute('aria-label')==='Unmute'?'Unmute recording':'Mute recording',()=>mute?.click());
        playback.disabled=!mute || mute.disabled;
        const run=meetingRun(record);
        const archiveId=!run?.live && (run?.id || run?.archiveRun);
        const download=action('export','Download meeting archive',async()=>{
          try{
            const blob=await meetingArchiveReader(record)('/'+archiveId,true);
            downloadFile(record.title+'.zip',blob.type,blob);
          }catch(error){workspaceAlert(error.message);}
        });
        download.disabled=!archiveId || !record.meetingArchiveAccess || !meetingRoomId(record.url);
        panel.append(playback);
        const recording=inspector.querySelector('.meeting-recording-preview');
        const downloads=recording?.recordingDownloads || [];
        downloads.forEach((save,index)=>{
          if(downloads.length>1)panel.append(action('video','Play recording '+(index+1),()=>recording.playButtons[index].click()));
          const name=downloads.length===1 ? 'Download recording' : 'Download recording '+(index+1);
          panel.append(action('export',name,save));
        });
        panel.append(download);
      }
      if(!record.provider){
        panel.append(
          action('archive',record.meetingArchived?'Unarchive':'Archive',()=>updateSavedMeeting(record,{meetingArchived:!record.meetingArchived})),
          action('trash','Delete',async()=>{
            if(await workspaceConfirm('Move this meeting to Deleted?','Delete')){
              updateSavedMeeting(record,{meetingDeleted:true});
            }
          }));
      }
    });
    panel.addEventListener('click',event=>{
      if(event.target.closest('button,a') && panel.matches(':popover-open'))panel.hidePopover();
    });
    return [trigger,panel];
  }
  function updateSavedMeeting(record,change,keepReader=false){
    const next=workspaceRecords.map(item=>item.id===record.id?{...item,...change}:item);
    const saved=persistRecords(recordsKey,workspaceRecords,next);
    if(!saved)return;
    workspaceRecords=saved;
    if(selected===keyOf(record) && (!keepReader || !visibleMeetings().some(item=>keyOf(item)===selected))){
      selected=key='';
      workspaceNavigation.changed();
    }
    draw();
  }
  async function refresh() {
    const generation = ++requestNumber;
    sources.clear();status.replaceChildren();draw();
    if (!workspaceHasServer || isMaterialView() || !['all','upcoming','past'].includes(period)) return;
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
  let startTimer;
  function visibleMeetings({discoverLive=false}={}) {
    if(isMaterialView())return [];
    const now=new Date();
    const periods=localMeetingPeriods(now);
    const remote=[...sources.values()].flat().filter(record=>{
      if(period==='upcoming')return calendarDate(record.when)>now;
      if(period==='past')return calendarDate(record.when)<=now;
      return true;
    });
    const records=periods[period] || (period==='all' ? [...periods.upcoming,...periods.past] :
      localRecordsFor('Meetings').filter(record=>{
        if(period==='deleted')return record.meetingDeleted;
        if(record.meetingDeleted)return false;
        if(period==='archived')return record.meetingArchived;
        if(record.meetingArchived)return false;
        if(period==='live')return discoverLive || meetingRun(record)?.live;
        if(period==='tags')return record.meetingTags?.length;
        if(period==='pinned')return record.meetingPinned;
        if(period==='starred')return record.meetingStarred;
        return false;
      }));
    const query = search.value.trim().toLowerCase();
    return [...records,...remote].filter(record=>!meetingAccounts.size || meetingAccounts.has(record.provider || 'local')).filter(matchesMeetingServices).sort((a,b) => sort===3 ? libraryCollator.compare(a.title,b.title) : (sort===1 || (!sort && period==='upcoming') ? 1 : -1) * (calendarDate(a.when) - calendarDate(b.when))).filter(record => [record.title,record.location,record.body,...(record.meetingTags || []),...(record.guests || [])].some(value => value?.toLowerCase().includes(query)));
  }
  function isMaterialView(){return ['recordings','transcripts','notes'].includes(period);}
  let releasePreview;
  function draw() {
    clearTimeout(startTimer);
    releasePreview?.();
    releasePreview=null;
    list.replaceChildren();
    navigationChanged();
    inspector.remove();
    page.classList.remove('reading-meeting');
    rows.clear();
    key='';
    body.classList.toggle('meeting-agenda',!isMaterialView());
    if(isMaterialView()){
      body.append(inspector);
      inspector.hidden=true;
      const query=search.value.trim().toLowerCase();
      if(period!=='recordings')list.append(element('h2',period==='notes'?'Notes':'Transcripts'));
      const entries=[];
      if(period==='notes')for(const file of files.filter(f=>f.meetingId && !f.trash && !f.scoutArtifact && f.type==='Note')){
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
    if(period==='upcoming' && found.length){
      const next=found.reduce((time,r)=>Math.min(time,calendarDate(r.when).getTime()),Infinity);
      startTimer=setTimeout(()=>{
        if(list.isConnected)draw();
      },Math.min(2147483647,Math.max(1,next-Date.now())));
    }
    const notes=new Map();
    for(const file of files){
      if(file.scoutArtifact || file.type!=='Note' || file.trash || !file.meetingId || !file.content)continue;
      if(!file.meetingArchiveKey || !notes.has(file.meetingId))notes.set(file.meetingId,file.content);
    }
    const today=new Date().toDateString();
    for(const record of found){
      const row=element('div','','meeting-entry');
      row.append(meetingSummary(record,calendarDate(record.when),today,notes.get(record.id)));
      row.append(...rowActions(record));
      list.append(row);
      if(selected===keyOf(record))inspect(record);
    }
    if (!found.length) {
      inspector.hidden=true;
      const empty = element('div','','meeting-empty');
      if(!query && period==='tags'){
        empty.append(outlineIcon('tag'),element('p','No tagged meetings yet. Open a meeting and choose Add tag.'));
      }else if(!query && ['live','pinned','starred','archived','deleted'].includes(period)){
        const icon={live:'video',pinned:'pin',starred:'star',archived:'archive',deleted:'trash'}[period];
        empty.append(outlineIcon(icon),element('p','No '+period+' meetings.'));
      }else if (!query && period === 'upcoming') {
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
    updateFilters:draw, updateDuration, period:showPeriod, start:()=>launch.click(), join:()=>join.click(), schedule:()=>schedule.click(),
    inspect(record,targetPeriod){
      search.value='';
      if(period!=='all' && period!==targetPeriod){period=targetPeriod;refresh();}
      else draw();
      selected=keyOf(record);
      inspect(record,true);

    }
  };
  async function refreshDirectoryPresence(){
    if(!page.isConnected)return;
    if(!document.hidden && !isMaterialView() && period!=='deleted'){
      const rooms=new Map();
      for(const record of visibleMeetings({discoverLive:true})){
        const room=directoryMeetingRoom(record);
        const row=rows.get(keyOf(record));
        if(!room || (!row && period!=='live'))continue;
        const {top,bottom}=row?.getBoundingClientRect() || {};
        if(!key && period!=='live' && (bottom<0 || top>innerHeight))continue;
        if(key && keyOf(record)!==key)continue;
        if(!rooms.has(room))rooms.set(room,[]);
        rooms.get(room).push(record);
      }
      const checkedAt=Date.now();
      let redraw=false;
      const changes=new Set();
      const queue=rooms.entries();
      async function checkRooms(){
        for(const [room,records] of queue){
          try{
            const response=await fetch('/api/meetings/'+room+'/role',{cache:'no-store',signal:AbortSignal.timeout(4000)});
            if(!response.ok || !page.isConnected)continue;
            const {participants,startedAt,completed}=await response.json();
            if(!Number.isSafeInteger(participants) || participants<0 || participants>8 ||
              (participants && (!Number.isSafeInteger(startedAt) || startedAt<=0 || startedAt>checkedAt+60000)))continue;
            const lastPresence=directoryPresence.get(room);
            if(lastPresence?.sampledAt>checkedAt)continue;
            const previous=records.map(record=>rows.get(keyOf(record))?.querySelector('.meeting-length[data-live-start]'));
            const counts=records.map(record=>rows.get(keyOf(record))?.querySelector('.meeting-count')?.textContent);
            const presence={sampledAt:checkedAt,live:participants>0,startedAt,participantCount:participants};
            if(participants)presence.created=new Date(startedAt).toISOString();
            directoryPresence.set(room,presence);
            for(const [index,entry] of records.entries()){
              const record=entry.provider ? entry : workspaceRecords.find(item=>item.id===entry.id) || entry;
              const stats=record.meetingStats;
              if(!participants && !record.provider && completed &&
                (stats?.pending && !stats.archiveRun && stats.startedAt===completed.startedAt ||
                  !stats?.pending && lastPresence?.live && lastPresence.startedAt===completed.startedAt &&
                  (stats?.startedAt ?? 0)<completed.startedAt)){
                if(saveMeetingCompletion(record,completed))continue;
              }
              const next=meetingRun(record);
              if(Boolean(previous[index])!==Boolean(next?.live))redraw=true;
              else if(next?.live && (Number(counts[index])!==next.participantCount ||
                Number(previous[index]?.dataset.liveStart)!==next.startedAt))changes.add(room);
            }
          }catch{/* Keep the last reading until another check can confirm the room state. */}
        }
      }
      await Promise.all(Array.from({length:Math.min(6,rooms.size)},checkRooms));
      if(page.isConnected){
        if(redraw)draw();
        else if(changes.size)for(const record of visibleMeetings()){
          if(changes.has(directoryMeetingRoom(record)))updateDuration(record,record.meetingStats);
        }
      }
    }
    if(page.isConnected)setTimeout(refreshDirectoryPresence,5000);
  }
  accountsMenu.trigger.addEventListener('scout-calendar-refresh',()=>refresh());
  search.oninput = draw;refresh();
  if(workspaceHasServer || window.briqNativeMeetings)setTimeout(refreshDirectoryPresence,0);
  importFinishedMeetingArchives().catch(()=>{});
}

// A virtual guest is never added to the calendar email list. The host can
// revise the selection in the lobby before the room starts.
function setupMeetingScoutInvite(guests,record){
  const roomKey=url=>'meeting.planned.'+meetingRoomId(url);
  let select;
  const sync=async(item,mode)=>{
    if(!item.meetingArchiveAccess||!meetingRoomId(item.url)||![location.origin,window.briqMeetingOrigin].includes(new URL(item.url).origin))return;
    const res=await fetch('/api/meetings/'+meetingRoomId(item.url)+'/participant-plan',{
      method:mode===undefined?'GET':'POST',cache:'no-store',signal:AbortSignal.timeout(4000),
      headers:{'Content-Type':'application/json','X-Meeting-Archive':item.meetingArchiveAccess},
      body:mode===undefined?undefined:JSON.stringify({mode})
    });
    if(!res.ok)throw Error();
    return (await res.json()).mode;
  };
  fetch('/api/meeting-settings',{cache:'no-store'}).then(async r=>{
    const config=await r.json();
    if(!config.participant||!guests.isConnected)return;
    const label=document.createElement('label');
    label.textContent='Scout';
    const menu=document.createElement('select');
    menu.setAttribute('aria-label','Scout');
    menu.add(new Option('Not invited',''));
    menu.add(new Option('Invite Scout','On demand'));
    menu.disabled=true;label.append(menu);guests.parentElement.after(label);
    try{menu.value=((await sync(record))??localStorage.getItem(roomKey(record.url)))?'On demand':'';}
    catch{menu.options[0].textContent='Invitation unavailable';return;}
    menu.disabled=false;select=menu;
  }).catch(()=>{});
  return async saved=>{
    if(!select||!meetingRoomId(saved.url)||![location.origin,window.briqMeetingOrigin].includes(new URL(saved.url).origin))return;
    try{await sync(saved,select.value);}
    catch{workspaceAlert('Meeting saved. Scout invitation could not sync. Reopen the meeting to retry.');return;}
    try{
      if(record.url&&saved.url!==record.url)localStorage.removeItem(roomKey(record.url));
      localStorage.setItem(roomKey(saved.url),select.value);
    }catch{}
  };
}

// Called from the meeting review dialog after the host chooses a destination.
// Called only after the requester approves access inside the same-origin meeting.
function scoutMeetingNavigation(options){
  return scoutLiveWorkflows.create(options);
}
function scoutMeetingViews(command,destinations){
  const text=command.replace(/^(?:take me to|go to|switch to) /i,'show ');
  const plan=destinations?{views:destinations}:scoutLiveViews.plan(text);
  const mail=/^(?:open|show|pull up|bring up)(?: me)? (?:my |the )?(?:mail|email|inbox)$/i.test(text);
  const views=mail?['Mail']:plan?.views;
  if(!views?.length||plan?.review){
    const named=/^(?:show|open|pull up|bring up)(?: me)? (?:my |the )?(.+?) dashboard$/i.exec(text);
    if(named){
      const matches=files.filter(f=>!f.trash&&['Chart','Sheet'].includes(f.type)&&
        [named[1],named[1]+' dashboard'].some(name=>f.name.toLowerCase()===name.toLowerCase()));
      if(matches.length===1)return [{name:matches[0].name,href:workspaceRoute.hrefFromParams({file:matches[0].id})}];
      throw Error('I couldn’t identify one dashboard. Open Charts or Sheets to choose it.');
    }
    throw Error(plan?.notice||'Name up to four views, such as Home, Calls, Meetings or Calendar.');
  }
  return views.map(name=>{
    const params=scoutLiveViews.params(name);
    if(!params)throw Error('Unknown workspace view.');
    if(name==='Mail')params.mailFolder='inbox';
    return {name,pane:true,href:workspaceRoute.hrefFromParams(params)};
  });
}
async function scoutMeetingLobby(name,signal){
  if(!name){
    const record={url:await createSynchronousRoom()};
    signal.throwIfAborted();
    await reserveScheduledRoom(record,signal);
    return organizerMeetingLink(record);
  }
  const matches=workspaceRecords.filter(r=>r.type==='meeting'&&!r.trash&&r.title?.trim().toLowerCase()===name.toLowerCase()
    &&meetingRoomId(r.url)&&safeMeetingUrl(r.url)&&new URL(r.url).origin===location.origin);
  if(matches.length!==1)throw Error('Choose a unique Briq meeting name or open Meetings.');
  return organizerMeetingLink(matches[0]);
}
async function openMeetingFollowUp(kind,title,body) {
  if(kind==='task'){
    sourceTaskDialog();
    const form=$('file-action-body');
    form.querySelector('[aria-label="Task"]').value=title;
    const description=form.querySelector('.task-compose-content [contenteditable]');
    if(description){
      description.textContent=body;
      description.dispatchEvent(new Event('input',{bubbles:true}));
    }
  }else if(kind==='doc'){
    const doc=create('Doc',title,body);
    if(!save([...files,doc]))throw Error('Could not save the document.');
    openWorkspaceFile(doc);
  }else if(kind==='event'||kind==='draft'){
    if(kind==='draft'&&!(await getMailAccounts()).some(a=>a.connected))
      throw Error('Connect a mailbox first. Your draft is still here.');
    await editRecord({type:kind,title,body});
  }else throw Error('Unknown destination.');
}

// Same-origin meeting preview. Use the workspace's normal merge and storage paths.
function meetingDraftFolders(){
  return files.filter(f=>f.type==='Folder'&&!f.trash).map(({id,name})=>({id,name}));
}
function commitMeetingDraft(kind,data,room,previous,sourceId){
  const {title,body}=data;
  if(!title.trim())throw Error('Enter a title.');
  if(kind==='event'){
    if(!data.date||!data.start||!data.end||data.end<=data.start)throw Error('Choose a date and a valid time range.');
    const event={type:'event',id:crypto.randomUUID(),title,body,when:data.date+'T'+data.start,end:data.date+'T'+data.end,
      allDay:false,location:data.location,guests:data.guests.split(',').map(s=>s.trim()).filter(Boolean),availability:'busy',
      reminder:data.reminder===''?null:Number(data.reminder),repeat:data.repeat};
    const next=persistRecords(recordsKey,workspaceRecords,[...workspaceRecords,event]);
    if(!next)throw Error('Could not save the event.');
    workspaceRecords=next;
    return event.id;
  }
  if(kind==='task'){
    const folder=data.folder?files.find(f=>f.id===data.folder&&f.type==='Folder'&&!f.trash):create('Folder',data.newFolder);
    if(!folder?.name?.trim())throw Error('Select or name a folder.');
    const record=room && workspaceRecords.find(r=>r.type==='meeting' && !r.trash && !r.provider && meetingRoomId(r.url)===room);
    const task={id:crypto.randomUUID(),title,description:body,assignee:data.assignee,due:data.due,
      priority:data.priority,status:'To do',workedAt:Date.now(),fileId:null,
      ...(record && {source:{kind:'record',id:record.id,name:record.title}})};
    const next={...folder,updated:Date.now(),tasks:[...(folder.tasks||[]),task]};
    if(!save(data.folder?files.map(f=>f.id===folder.id?next:f):[...files,next]))throw Error('Could not save the task.');
    return task.id;
  }
  return saveScoutArtifact(room,kind,data,'Created',previous,null,sourceId);
}

// Called only from the host's private picker. List metadata first and read
// the chosen file on demand. Embedded media and presenter notes stay private.
function meetingStageSources(mode){
  const types=mode==='document'?['Doc']:mode==='sheet'?['Sheet']:
    mode==='slides'||mode===true?['Slide','Doc','Sheet','Chart']:['Chart','Sheet'];
  return files.filter(f=>!f.trash&&!f.archived&&!f.officeBlob&&types.includes(f.type)).map(({id,type,name,scoutArtifact,updated})=>
    ({id,type,name,artifact:!!scoutArtifact,updated}));
}
function meetingDeckContent(stage){
  return stage.rows.map(([title,body],i)=>{
    const slide=stage.slides?.[i];
    return [title,body,slide?.layout||(i?'standard':'cover'),slide?.right||'',{...slide?.style}];
  });
}
function meetingStageData(id,tab){
  const f=files.find(f=>f.id===id&&!f.trash&&!f.officeBlob);
  if(f?.type==='Slide'&&Array.isArray(f.content)){
    const slides=f.content.map(([, ,layout='standard',right='',original={}])=>{
      const style={};
      for(const key of ['background','color','accent']){
        const value=slideColor(original?.[key]);
        if(value)style[key]=value;
      }
      for(const key of ['font','headingFont']){
        const font=original?.[key];
        if(typeof font==='string'&&/^[A-Za-z][A-Za-z0-9 -]{0,47}$/.test(font))style[key]=font;
      }
      if(['Left','Center','Right'].includes(original?.align))style.align=original.align;
      if(original?.bold===true)style.bold=true;
      return {layout,right:layout==='columns'?right:'',style};
    });
    return {rows:f.content.map(([t,b])=>[t,b]),slides,
      simplified:!!f.slideBrand?.logo||f.content.some(s=>s[4]?.composition||s[4]?.media)};
  }
  if(f?.type==='Doc'){
    if(typeof f.content==='string')return {text:f.content};
    const doc=documentContent(f);
    for(const el of doc.querySelectorAll('br'))el.replaceWith('\n');
    for(const el of doc.querySelectorAll('td,th'))el.append('  ');
    for(const el of doc.querySelectorAll('li'))el.prepend('• ');
    for(const el of doc.querySelectorAll('h1,h2,h3,h4,h5,h6'))el.prepend('# ');
    for(const el of doc.querySelectorAll('div,p,tr,li,h1,h2,h3,h4,h5,h6,blockquote'))el.append('\n');
    return {text:doc.textContent.trim()};
  }
  if(f?.type==='Chart'){
    const {columns,rows}=f.content;
    return {columns,rows};
  }
  if(f?.type==='Sheet'&&f.content){
    const sheets=workbookSheets(f.content);
    const visible=sheets.filter(s=>!s.hidden);
    const sheet=tab==null?visible[0]:visible.find(s=>s.name===tab);
    if(sheet?.rows?.length){
      const cells=evaluateSheet(sheet.rows,sheets,sheet.name);
      const [columns,...rows]=cells;
      return {columns,rows:rows.filter(r=>r.some(c=>String(c??'').trim())),cells,
        tabs:visible.map(s=>s.name),tab:sheet.name};
    }
  }
  throw Error('Choose an available native chart, sheet, document or slide deck.');
}

// Only files are materialized here. Saving a snapshot never calls a provider,
// posts to chat, creates a calendar entry or schedules a task.
function buildScoutArtifact(room,kind,data,state,old,targetId,sourceId,meetingId,archiveRun){
  const labels={drawing:'Drawing',email:'Email',message:'Message',task:'Task',event:'Event',doc:'Document',note:'Note',sheet:'Sheet',slide:'Presentation',chart:'Chart'};
  const label=labels[kind];
  if(!room||!Object.hasOwn(labels,kind))throw Error('Unknown meeting artifact.');
  const title=data.title?.trim()|| (kind==='message'?'Meeting message':'Untitled');
  const name=title;
  let file;
  if(['email','message','task','event'].includes(kind)){
    const folderName=data.folder?files.find(f=>f.id===data.folder)?.name:data.newFolder;
    const fields=kind==='email'?{From:data.from,To:data.to,Subject:data.title}:
      kind==='message'?{To:'Everyone in this meeting'}:
      kind==='task'?{Task:title,Folder:folderName,Assignee:data.assignee,Due:data.due,Priority:data.priority}:
      {Event:title,Date:data.date,Start:data.start,End:data.end,Location:data.location,Guests:data.guests,
        Repeat:data.repeat||'Never',Reminder:data.reminder===''?'Off':data.reminder==='0'?'At start':data.reminder+' min before'};
    const lines=Object.entries(fields).filter(([,value])=>value).map(([k,v])=>k+': '+v);
    file=create('Doc',name,[state+' · '+label,...lines,'',data.body].join('\n'));
  }else if(kind==='drawing'&&data.presentation?.drawing){
    file=create('Drawing',name,structuredClone(data.presentation.drawing));
  }else if(data.presentation?.kind==='sheet'&&kind==='sheet'){
    // Preserve blank rows and literal values without activating spreadsheet formulas.
    file=create('Sheet',name,data.presentation.rows.map(row=>row.map(cell=>/^\s*=/.test(cell)?"'"+cell:cell)));
  }else if(data.presentation&&kind==='slide'){
    file=create('Slide',name,meetingDeckContent(data.presentation));
  }else if(data.presentation&&kind==='chart'){
    const {metric,rows,style,columns}=data.presentation;
    const report=newChartReport();
    report.source.name=title;
    const visual=({line:'line',table:'table',pie:'solidPie',donut:'pie',heat:'heatmap',scatter:'scatter',candles:'candlestick'})[style]||'column';
    if(visual==='heatmap'){
      report.columns=['Row','Column','Value'];
      report.rows=rows.flatMap(([name,...values])=>values.map((n,i)=>[name,columns[i+1],String(n)]));
    }else{
      report.columns=columns||[metric==='Label'?'Category':'Label',metric];
      report.rows=rows.map(row=>row.map(String));
    }
    const [label,x,y]=report.columns;
    const bindings=['heatmap','scatter'].includes(visual)?{x,y,series:label}:
      visual==='candlestick'?{x:label,y:report.columns[4],ohlc:Object.fromEntries(['open','high','low','close'].map((key,i)=>[key,report.columns[i+1]]))}:
      {x:label,y:metric};
    report.pages[0].visuals.push({...newReportVisual(report,visual),title,...bindings,aggregate:'Sum'});
    if(!validChartReport(report))throw Error('Check the chart data.');
    file=create('Chart',name,report);
  }else if(state==='Draft'&&!data.body?.trim()){
    file=create('Doc',name,'Draft · '+label+'\n'+title);
  }else file=nativeMeetingFile(kind,title,data.body,name);
  file.parent=old?.parent??null;
  file.meetingId=meetingId||old?.meetingId;
  file.scoutArtifact={room,state,kind,label,targetId,sourceId:sourceId||old?.scoutArtifact.sourceId,
    archiveRun,savedAt:file.updated,...(data.sources?{sources:data.sources}:{})};
  return old?{...old,...file,id:old.id,starred:old.starred}:file;
}

function archivedScoutFile(record,session,{kind,data,state,sourceId},old){
  const room=meetingRoomId(record.url),meta=old?.scoutArtifact;
  try{
    return buildScoutArtifact(room,kind,data,state,old,meta?.targetId,sourceId,record.id,session.id);
  }catch{
    // An incomplete chart draft must not block the other files or chat.
    const body=data?.body||JSON.stringify(data?.presentation||data,null,2);
    if(!body)throw Error("Empty meeting artifact.");
    return buildScoutArtifact(room,'doc',{title:data?.title,body},state,old,null,sourceId,record.id,session.id);
  }
}

// A page of previews lives only while it is visible. Use the same native
// preview, download and editor as small meetings without filling localStorage.
function showScoutPages(record,slots,sessions,read,fallback,current,signal){
  const host=slots.archivePages,visible=new Set();
  const batches=fallback?[{...current,scoutPages:1,inline:fallback},...sessions]:sessions;
  // Use the existing card grid. Fetch the next group as it approaches the
  // viewport and release offscreen previews without changing scroll position.
  const observer=new IntersectionObserver(entries=>{
    for(const entry of entries)entry.target.inRange(entry.isIntersecting);
  },{root:host.closest('[role=tabpanel]'),rootMargin:'600px 0px'});
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  function append(batch,page){
    const session=batches[batch];
    if(!session||signal.aborted)return;
    const block=element('div','','meeting-scout-pages');
    block.style.minHeight='1px';
    host.append(block);
    let loading=false,loaded=false,advanced=false,near=false;
    block.inRange=value=>{
      near=value;
      if(near&&!loaded&&!loading)void load();
      if(!near&&loaded&&block.offsetHeight&&!block.contains(document.activeElement)){
        block.style.minHeight=block.offsetHeight+'px';
        block.replaceChildren();
        loaded=false;
      }
    };
    observer.observe(block);
    async function load(){
      loading=true;
      try{
        const items=session.inline||await (await read('/'+session.id+'/scout-'+page,signal)).json();
        if(signal.aborted||!host.contains(block))return;
        const existing=new Map(files.filter(f=>f.scoutArtifact?.room===meetingRoomId(record.url))
          .map(f=>[f.scoutArtifact.sourceId,f]));
        const cards=[];
        for(const item of items){
          const old=existing.get(item.sourceId),meta=old?.scoutArtifact;
          if(old?.trash)continue;
          visible.add(item.sourceId);
          const local=old&&(meta.archiveRun||old.updated!==meta.savedAt||['Created','Sent'].includes(meta.state));
          const file=local?old:archivedScoutFile(record,session,item,old);
          const label=file.name+' · '+file.scoutArtifact.state;
          const card=local?scoutAttachmentViews.fileCard({file},{label,open:()=>openWorkspaceFile(file)}):
            scoutAttachmentViews.snapshotCard(file,{label,openFile:()=>{
              const prior=files.find(f=>f.scoutArtifact?.sourceId===item.sourceId&&f.scoutArtifact.room===file.scoutArtifact.room);
              if(prior?.trash)return;
              if(!prior||prior===old&&prior.updated===meta.savedAt){
                if(!save(prior?files.map(f=>f===prior?file:f):[file,...files]))return;
                openWorkspaceFile(file);
              }else openWorkspaceFile(prior);
            }});
          card.querySelector('.scout-file-footer small')?.replaceWith(element('small',file.scoutArtifact.state+' · '+file.scoutArtifact.label));
          cards.push(card);
        }
        const grid=element('div','','attachment-group');
        grid.append(...cards);
        block.replaceChildren(grid);
        block.style.minHeight='1px';
        loaded=true;
        if(!advanced){
          advanced=true;
          slots.refreshArtifacts(visible);
          if(page+1<session.scoutPages)append(batch,page+1);
          else append(batch+1,0);
        }
      }catch{
        if(signal.aborted)return;
        block.replaceChildren(button('Retry artifacts',()=>{if(!loading)void load();}));
      }finally{
        loading=false;
        if(!near)block.inRange(false);
      }
    }
  }
  append(0,0);
}

// Recover even if the host closed the tab, lost their connection or never
// opened chat. Only the verified organizer's summary contains these outputs.
function needsScoutArtifacts(session){
  return !session.scoutPages&&session.scoutCount>0&&files.filter(f=>f.scoutArtifact?.archiveRun===session.id).length<session.scoutCount;
}
function importScoutArtifacts(record,session,saved){
  if(!record.meetingArchiveAccess||!session.id||!saved.scoutArtifacts?.length)return;
  const room=meetingRoomId(record.url);
  if(!room)return;
  const existing=new Map(files.filter(f=>f.scoutArtifact?.room===room).map(f=>[f.scoutArtifact.sourceId,f]));
  const changes=new Map();
  for(const {kind,data,state,sourceId} of saved.scoutArtifacts){
    if(!sourceId)continue;
    const old=existing.get(sourceId),meta=old?.scoutArtifact;
    // Never undo a deletion, replay a provider action or overwrite a later user edit.
    if(old&&(old.trash||meta.archiveRun||old.updated!==meta.savedAt))continue;
    // A confirmed local receipt may arrive after the room has already ended.
    // Preserve private fields (mailbox, folder) and links to the actual task/event.
    if(old&&(['Created','Sent'].includes(meta.state)||meta.state==='Unconfirmed'&&state==='Draft')){
      changes.set(old.id,{...old,meetingId:record.id,scoutArtifact:{...meta,archiveRun:session.id}});
      continue;
    }
    const file=archivedScoutFile(record,session,{kind,data,state,sourceId},old);
    changes.set(file.id,file);
  }
  if(!changes.size)return;
  const next=files.map(file=>{
    const replacement=changes.get(file.id);
    changes.delete(file.id);
    return replacement||file;
  });
  if(!save([...next,...changes.values()],{background:true}))throw Error('Could not save Scout files. Free up space and retry.');
}
function saveScoutArtifact(room,kind,data,state,previous,targetId,sourceId){
  const existing=sourceId&&files.find(f=>f.scoutArtifact?.room===room&&f.scoutArtifact.sourceId===sourceId);
  if(existing&&!previous)return {id:existing.id,updated:existing.updated};
  const old=previous&&files.find(f=>f.id===previous.id&&!f.trash);
  if(previous&&(!old||old.updated!==previous.updated||old.scoutArtifact?.room!==room||old.scoutArtifact.kind!==kind))
    throw Error('File changed outside the call. Save a new copy.');
  const record=workspaceRecords.find(r=>r.type==='meeting'&&!r.provider&&meetingRoomId(r.url)===room);
  const next=buildScoutArtifact(room,kind,data,state,old,targetId,sourceId,record?.id);
  if(!save(old?files.map(f=>f===old?next:f):[...files,next],{background:true}))throw Error('Could not save the artifact.');
  return {id:next.id,updated:next.updated};
}
function nativeMeetingFile(kind,title,body,name){
  const type={doc:'Doc',note:'Note',sheet:'Sheet',chart:'Chart',slide:'Slide'}[kind];
  if(!type||!body.trim())throw Error('Add content first.');
  const lines=body.split('\n').filter(s=>s.trim());
  let content=kind==='sheet'?lines.map(s=>s.split('\t').map(cell=>/^\s*=/.test(cell)?"'"+cell:cell)):
    kind==='slide'?[[title,'','cover'],...lines.map((line,i)=>['Point '+(i+1),line])]:body;
  if(kind==='chart'){
    content=newChartReport();
    content.columns=['Speaker','Count'];
    content.rows=lines.map(line=>line.split('\t'));
    if(content.rows.some(row=>row.length!==2||!row[0].trim()||!row[1].trim()||!Number.isFinite(Number(row[1]))||Number(row[1])<0))
      throw Error('Enter a speaker and a nonnegative number for each row.');
    content.source.name='Meeting decisions and actions';
    content.pages[0].visuals.push({...newReportVisual(content),title});
    if(!validChartReport(content))throw Error('Check the chart data.');
  }
  return create(type,name,content);
}

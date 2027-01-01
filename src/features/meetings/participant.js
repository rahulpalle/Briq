'use strict';
// Runs only for a message explicitly addressed to Scout in the meeting composer.
// The composer removes the mention chip, including in "invite @Scout to this call".
function meetingJoinIntent(input){
  const raw=input.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").trim();
  if(/["“”\x60]|\b(?:not|never|don't|dont|cannot|can't|cant|won't|wont|shouldn't|without|instead|unless|later|tomorrow|next week|next meeting|in \d+|at \d+|if|after|before|until|when|once|why|who|what time|how do|how can|how to|did|already joined|has joined)\b/.test(raw))return false;
  const text=raw.replace(/[^\p{L}\p{N}']+/gu,' ')
    .replace(/\b(?:please|pls|plz|kindly|just|right now|now|actually|quickly|go ahead and|for a moment|real quick|thanks|thank you|asap|hey|hi|hello|scout)\b/g,' ')
    .replace(/\bu\b/g,'you').replace(/\s+/g,' ').trim();
  const command=text.replace(/^(?:can you|could you|would you mind|would you|will you|can we get you to|can i get you to|mind|are you able to|is it possible for you to|i(?:'d| would)? (?:want|need|like) you to|we(?:'d| would)? (?:want|need|like) you to|let's|let us|can we|could we|can someone|could someone) /,'')
    .replace(/^(?:to |come and |come |go )(?=join\b)/,'')
    .replace(/ (?:with us|with me|here)$/,'')
    .replace(/^(?:join in on|join in with) /,'join ')
    .replace(/ and (?:listen|take notes|summari[sz]e|help|tell us|catch me up)\b.*$/,'');
  // Restrict the object to this conversation. "Join two files" is a workspace request.
  const target=/^(?:(?:us|me|everyone|the team)(?: (?:in|on|for|to))? ?)?(?:(?:the |our |this |my |current |the current |our current )?(?:meeting|call|video call|conference call|conversation|discussion|room|chat|meeting chat|session|group call|voice chat))?$/;
  const verb=command.match(/^(?:re ?join|join(?:ing)?|enter(?:ing)?|attend|connect|reconnect|participate|take part|be (?:a )?part|listen in|start listening|come (?:on|in|into|to|aboard|back)|(?:hop|jump|dial|drop|pop|call|log) (?:in|into|on|onto|back in|back on)|(?:invite|add|bring|let|get)(?: you| the assistant)?(?: in| on| back)?)(?: |$)/);
  if(!verb)return false;
  const rest=command.slice(verb[0].length).replace(/^(?:back )?(?:into|in|to|on|for|of|onto) /,'').replace(/^(?:in|here|back|back in|back on)$/,'');
  if(/^(?:invite|add|bring|let|get)\b/.test(command)&&/^(?:me|us|everyone|the team)\b/.test(rest))return false;
  if(/^(?:bring|get|let|take part|be part|be a part)$/.test(command))return false;
  return target.test(rest);
}
// Loaded by meeting hosts with participant support. All commands are scoped to one room.
window.roomScout=(()=>{
  const modes=['Notes only','On demand','Participate'];
  const host=()=>session&&roomInfo.host===session.id;
  let current,planned,version=0,playing=false,audio,utterance,activeUrl,latest;
  const node=(tag,cls,text)=>{
    const el=document.createElement(tag);
    el.className=cls;
    if(text)el.textContent=text;
    return el;
  };
  function button(text,click,cls=''){
    const b=node('button',cls,text);b.type='button';
    b.onclick=async e=>{
      b.disabled=true;
      try{await click(e);}catch(err){notify(err.message);}finally{b.disabled=false;}
    };
    return b;
  }
  const orb=()=>node('i','ms-orb');
  const dialog=node('dialog','ms-dialog');
  dialog.setAttribute('aria-labelledby','ms-title');
  const toast=node('div','ms-toast');
  toast.hidden=true;toast.setAttribute('role','status');
  document.body.append(dialog,toast);
  let hideNotice;
  function notify(text,action,arrival=false){
    toast.classList.toggle('ms-arrival',arrival);
    clearTimeout(hideNotice);
    toast.replaceChildren(node('span','',text));
    if(action)toast.append(action);
    toast.hidden=false;
    hideNotice=setTimeout(()=>toast.hidden=true,action?18000:4600);
  }
  const close=()=>dialog.close();
  function modal(title){
    const heading=node('h2','',title);heading.id='ms-title';
    const x=button('×',close,'ms-x');x.setAttribute('aria-label','Close');
    const bar=node('div','ms-bar');bar.append(orb(),heading,x);
    dialog.replaceChildren(bar);
    if(!dialog.open)dialog.showModal();
    dialog.scrollTop=0;
  }
  function contact(text,click){
    const b=button('',click,'ms-contact');
    b.append(orb(),node('strong','',text));
    return b;
  }
  const lobby=contact('Invite Scout',()=>invite(planned?null:'On demand'));
  lobby.id='ms-lobby';
  byId('join-submit').before(lobby);
  const plannedKey='meeting.invite.'+room;
  function updateLobby(){
    lobby.hidden=!organizer||!validRoom;
    lobby.lastChild.textContent=planned?'Remove Scout':'Invite Scout';
    lobby.title=planned?'Remove Scout from this meeting':'Scout transcribes unmuted speech and answers “Hey Scout”';
  }
  try{const saved=sessionStorage.getItem(plannedKey)??localStorage.getItem('meeting.planned.'+room);if(modes.includes(saved))planned=saved;}catch{}
  let changedPlan=false;
  const planReady=(async()=>{
    if(!validRoom||!hostKey||sessionStorage.getItem(plannedKey)!==null)return;
    try{
      const res=await fetch('/api/meetings/'+room+'/participant-plan',{headers:{'X-Meeting-Archive':hostKey},cache:'no-store',signal:AbortSignal.timeout(3200)});
      if(!res.ok)return;
      const {mode}=await res.json();
      if(!changedPlan&&mode!==null){planned=modes.includes(mode)?mode:null;updateLobby();}
    }catch{if(!changedPlan){planned=null;updateLobby();notify('Check your Scout invitation before joining.');}}
  })();
  updateLobby();
  new MutationObserver(updateLobby).observe(byId('meeting-access'),{attributes:true,attributeFilter:['hidden']});
  const share=byId('invite-team').onclick;
  function addParticipants(){
    modal('Add participants');
    const people=button('Share meeting link',e=>{close();return share(e);},'ms-contact');
    people.prepend(meetingIcon('invite'));
    const copy=button('Copy meeting link',async()=>{
      const url=meetingLinks.invite(room);
      try{
        await navigator.clipboard.writeText(url);
        close();notify('Meeting link copied.');
      }catch{
        const input=node('input','ms-find');
        input.readOnly=true;input.value=url;input.setAttribute('aria-label','Meeting link');
        copy.replaceWith(input);input.select();
      }
    },'ms-contact');
    copy.prepend(meetingIcon('link'));
    const scout=contact(current?'Scout is already here':host()?'Invite Scout':'Request Scout',()=>{
      close();
      if(!current&&session)return invite('On demand');
    });
    scout.disabled=!!current;
    const options=node('div','ms-invites');
    options.append(people,copy,scout);dialog.append(options);
  }
  byId('invite-team').onclick=e=>{
    if(session)return addParticipants();
    if(!organizer)return share(e);
    modal('Invite teammates');
    dialog.append(contact('Scout',()=>invite('On demand')),button('Share meeting link',()=>{close();return share(e);},'ms-wide'));
  };
  const cmd=(op,extra={})=>request('participant',{op,id:current?.id,...extra});
  function chatModel(){
    try{
      const selected=window.parent.document.getElementById('settings-model')?.value||localStorage.getItem('synchronous.assistantModel');
      // Only a configured shared model ID can be selected on invitation.
      return selected&&!selected.startsWith('personal:')?selected:undefined;
    }catch{return undefined;}
  }
  async function shareSearch(enable){
    if(!host())return notify('Only the host can change the meeting search model.');
    if(!enable){await cmd('search-model',{enabled:false});return notify('Personal meeting search is off.');}
    const response=await fetch('/api/assistant/meeting-web/'+room,{
      method:'POST',headers:{'Content-Type':'application/json','X-Participant':session.id,Authorization:'Bearer '+session.token},
      body:JSON.stringify({op:'search-model',id:current.id,enabled:true}),signal:AbortSignal.timeout(5000)
    });
    if(!response.ok)throw Error('Connect a personal model in Scout Chat settings on this local site first.');
    notify('Meeting web searches now use your Chat model.',button('Stop sharing',()=>shareSearch(false)));
  }
  let pendingInvite;
  function joinOnce(owner){
    if(pendingInvite?.owner===owner)return pendingInvite.promise;
    const attempt=async()=>{
      for(let n=0;n<3&&session===owner;n++){
        try{
          const result=await request('participant',{op:'invite',mode:'On demand',model:host()?chatModel():undefined},owner,{signal:AbortSignal.timeout(5000)});
          if(session!==owner)return;
          if(result.requested)notify('Scout is waiting for host approval.');
          else if(result.value&&!current)sync(result.value);
          return;
        }catch(error){
          if(session!==owner)return;
          if(error.status&&error.status<500&&error.status!==408)throw error;
          if(n===2){
            notify('Could not confirm Scout joined.',button('Retry',()=>session===owner&&invite('On demand')));
            return;
          }
          await new Promise(resolve=>setTimeout(resolve,350*(n+1)));
        }
      }
    };
    const promise=attempt().finally(()=>{if(pendingInvite?.promise===promise)pendingInvite=null;});
    pendingInvite={owner,promise};
    return promise;
  }
  async function invite(mode){
    if(!session){
      changedPlan=true;planned=mode;
      try{if(mode)sessionStorage.setItem(plannedKey,mode);else sessionStorage.setItem(plannedKey,'');}catch{}
      updateLobby();
    }else{
      await joinOnce(session);
      return;
    }
    close();
  }
  const sharing=()=>current?.sharing.includes(session?.id)?current.id:undefined;
  function toggleSpeech(){return cmd('consent',{enabled:!sharing()});}
  const tile=node('div','tile ms-tile');tile.id='ms-tile';
  const video=node('video','');video.hidden=true;video.muted=true;
  const glow=node('div','ms-glow'),bar=node('div','tile-status');
  const name=node('span','badge','Scout');
  const indicators=node('div','tile-indicators'),mute=node('span','');
  mute.dataset.indicator='audio';mute.title='Scout muted';mute.setAttribute('aria-label',mute.title);
  mute.append(meetingIcon('audio',true));indicators.append(mute);
  bar.append(name,indicators);tile.append(video,glow,bar);
  const stateLabel=()=>playing?'Speaking':current.thinking?'Thinking':current.muted?'Muted':
    current.listening?'Listening':'Ready';
  function paint(){
    if(!current)return;
    tile.dataset.state=stateLabel();
    tile.classList.toggle('speaking',playing);
    mute.hidden=playing&&!current.muted;
    name.title='Scout · '+stateLabel();
    const row=byId('people').querySelector('.ms-person');
    if(row&&row.dataset.state!==stateLabel())people();
  }
  function peopleRow(){
    if(!session)return;
    const list=byId('people');
    if(current){
      const li=node('li','ms-person');
      const b=contact('Scout',showRecap);
      li.append(b);list.append(li);
      byId('people-button').dataset.count=peers.size+2;
      li.dataset.state=stateLabel();b.append(node('small','',stateLabel()));
      li.append(button(sharing()?'Pause sharing':'Resume sharing',toggleSpeech));
      const pin=button('',()=>{
        tile.classList.toggle('pinned');
        updatePin();
        syncCompactPicture();
      });
      function updatePin(){
        const pinned=tile.classList.contains('pinned');
        pin.textContent=pinned?'Unpin':'Pin';
        pin.setAttribute('aria-label',pin.textContent+' Scout in your view');
        pin.setAttribute('aria-pressed',String(pinned));
      }
      updatePin();
      li.append(pin);
      if(playing||current.thinking)li.append(button('Stop',()=>cmd('stop')));
      if(host())li.append(button(current.muted?'Unmute':'Mute',()=>cmd('mute',{enabled:!current.muted})),button('Remove',()=>cmd('remove')));
    }
    const row=node('li','ms-add-row');
    const add=button('Add participants',addParticipants,'ms-add');
    add.prepend(meetingIcon('invite'));row.append(add);list.append(row);
    if(current&&host())row.append(button('Present with Scout',()=>stage.review(),'ms-add'));
    if(current)byId('people').append(node('li','ms-disclosure',sharing()?
      'Scout transcribes unmuted speech for the meeting recap. Say “Hey Scout, show Home” or type “@Scout privately” followed by a task. Click Scout for the recap.':
      'Your speech is paused for Scout. Meeting captions and recording are separate.'));
  }
  let captured,source;
  function stopAudio(){
    if(source){source.onended=null;source.stop();source.disconnect();source=null;}
    if(captured){captured.getTracks().forEach(track=>track.stop());captured=null;}
    version++;playing=false;
    if(audio){audio.pause();audio.removeAttribute('src');audio.load();audio=null;}
    if(activeUrl){URL.revokeObjectURL(activeUrl);activeUrl=null;}
    if(utterance){speechSynthesis.cancel();utterance=null;}
    paint();
  }
  async function play(event){
    stopAudio();
    const v=version;
    const done=()=>{if(v===version)stopAudio();};
    const retry=()=>{if(v===version)notify('Scout audio paused.',button('Play reply',()=>{toast.hidden=true;if(v===version){speakingContext?.resume().catch(()=>{});return play(event);}}));};
    if(event.wav){
      try{
        const response=await meetingResponse('participant/'+event.token,session);
        const blob=await response.blob();
        if(v!==version)return;
        const ctx=speakingContext;
        if(ctx?.state==='suspended')void ctx.resume().catch(()=>{});
        if(ctx?.state==='running'&&!byId('speakers').value){
          const decoded=await ctx.decodeAudioData(await blob.arrayBuffer());
          if(v!==version)return;
          source=ctx.createBufferSource();
          source.buffer=decoded;
          source.onended=done;
          source.connect(ctx.destination);
          source.start();playing=true;paint();
          return;
        }
        const a=audio=new Audio();
        a.src=activeUrl=URL.createObjectURL(blob);
        a.onplaying=()=>{if(version===v){playing=true;paint();}};
        a.onended=done;a.onerror=retry;
        await applySpeaker(a);
        if(version===v)await a.play();
        return;
      }catch(e){if(v!==version)return;if(e.name==='NotAllowedError')return retry();}
    }
    if(!window.speechSynthesis)return notify('Audio unavailable. Read Scout’s reply in chat.');
    utterance=new SpeechSynthesisUtterance(event.text);
    utterance.onstart=()=>{if(v===version){playing=true;paint();}};
    utterance.onend=done;utterance.onerror=retry;
    speechSynthesis.speak(utterance);
  }
  const stage=createScoutStage({node,button,notify,toast,host,workspace,cmd,current:()=>current,speaking:()=>playing});
  const syncVisual=createRoomVisual({tile,node,button,cmd,host,workspace,review:stage.review});
  const controls=meetingScoutControls({node,button,notify,host,workspace,addParticipants,stage,
    id:()=>current?.id??null,consent:sharing});
  let directWork;
  function updateActivity(){
    const lookup=current?.lookup;
    const v=current?.visual;
    const last=v?.lookup&&!v.automatic?{...v.lookup,sources:v.stale?[]:v.sources}:null;
    scoutTimeline.render(byId('room-scout-work'),current?.work || directWork || lookup || last);
  }
  function sync(next){
    const before=sharing();
    const joining=next&&current?.id!==next.id;
    if(!next||current?.id!==next.id){stopAudio();tile.classList.remove("pinned");tile.remove();close();toast.hidden=true;}
    if(current&&next&&current.id===next.id&&next.version!==current.version)stopAudio();
    current=next;
    updateActivity();
    stage.sync();
    syncVisual(current);
    controls.sync();
    if(current&&!tile.isConnected)byId('tiles').append(tile);
    if(joining){
      if(sharing())notify('Scout is here. Unmuted speech is transcribed for the recap.',button('Pause sharing',async()=>{
        await cmd('consent',{enabled:false});toast.hidden=true;
      }),true);
      else notify('Scout is here. Your speech sharing is paused.',null,true);
    }else if(!sharing()&&toast.classList.contains('ms-arrival'))toast.hidden=true;
    if(before!==sharing()){
      if(sharing()){
        if(!joining)captionPaused=false;
        maybeStartCaptions();
      }else if(!meetingNeedsSpeech())stopSharingCaptions();
      renderTranscriptControls();
    }
    paint();people();
  }
  function mention(text){
    text=text.replace(/^(?:hi|hey|hello)[, !]+/i,'').trim();
    // Treat a request to enter the room differently from a question about attendance.
    const request=text.replace(/^[,!: .-]+/,'').replace(/\b(?:please|kindly|just|now|actually|quickly|go ahead and|for a moment)\b[, ]*/gi,'').trim();
    if(current&&['localhost','127.0.0.1'].includes(location.hostname)&&
      /^(?:(?:use|share) my (?:personal |scout )?chat model for (?:meeting )?(?:web )?search(?:es)?|stop sharing my (?:chat )?model)[.!?]*$/i.test(request)){
      shareSearch(!/^stop/i.test(request)).catch(e=>notify(e.message));
      return true;
    }
    if(meetingJoinIntent(text)){
      if(current)notify('Scout is already here.');
      else invite('On demand').catch(e=>notify(e.message));
      return true;
    }
    if(current&&/^(?:leave|exit|leave the (?:call|meeting)|disconnect)[.!?]*$/i.test(request)){
      cmd('remove').catch(e=>notify(e.message));return true;
    }
    if(current&&/^(?:mute|unmute)(?: yourself)?[.!?]*$/i.test(request)){
      cmd('mute',{enabled:/^mute/i.test(request)}).catch(e=>notify(e.message));return true;
    }
    if(!current){
      if(!session?.scoutControls&&!/\b(?:e-?mail|mail|task|reminder|event|calendar|doc|document|sheet|spreadsheet|chart|graph|slides?|presentation|note|message|meeting|recap|summari[sz]e|discuss|decide|miss|agreed|next steps|action items)\b/i.test(text))return false;
      cmd('chat-only',{question:text}).catch(e=>notify(e.message));return true;
    }
    cmd('ask',{question:text}).catch(e=>notify(e.message));return true;
  }
  function format(r){
    return [['Discussion',r.highlights],['Decisions',r.decisions],['Action items',r.tasks]].map(([h,v])=>h+'\n'+(v.join('\n')||'None captured.')).join('\n\n');
  }
  function icon(b,label,path){
    b.title=label;b.setAttribute('aria-label',label);
    const svg=meetingIcon('audio');
    svg.firstChild.setAttribute('d',path);
    b.replaceChildren(svg);
    return b;
  }
  function renderDraft(entry,live){
    const d=entry.draft,kind=d.kind||draftKind(d.question);
    const shared={id:entry.messageId,d,live};
    if(d.email||kind==='email')emailCard(d.question,d.recap,shared);
    else if(kind)workspaceCard(kind,d.question,d.recap,shared);
    else handoff(d.question,d.recap,shared);
  }
  function updateDraft({messageId,draft}){
    const entry=meetingChatEntries.find(e=>e.messageId===messageId);
    if(!entry?.draft||entry.draft.revision>=draft.revision)return;
    entry.draft=draft;
    byId('messages').querySelector('[data-shared="'+messageId+'"]')?.applyDraft(draft);
  }
  // Sync public content only. Never transfer a sender, folder ID or account credentials.
  function bindDraft(shared,card,fields,status,submit,cancel,edit){
    if(!shared)return;
    const owner=session, initial=Object.fromEntries(Object.entries(fields).map(([k,el])=>[k,el.value]));
    let state, timer, pending={}, queue=Promise.resolve(), conflict=false;
    const controls=()=>card.querySelectorAll('input,textarea,select,.ms-footer button,.ms-grid button');
    card.dataset.shared=shared.id;
    const hint=node('div','ms-hint','Edits are visible to everyone in this meeting.');
    card.querySelector('.ms-header').after(hint);
    function apply(d){
      if(!card.isConnected||(state&&d.revision<=state.revision))return;
      if(state&&d.kind!==state.kind){
        state=d;
        renderDraft({messageId:shared.id,draft:d},false);
        card.replaceWith(byId('messages').lastElementChild);
        return;
      }
      state=d;
      for(const [key,el] of Object.entries(fields)){
        const next=d.fields[key]??initial[key];
        if(el.value===next||key in pending&&d.status==='Draft')continue;
        el.value=next;
        if(key==='body'){el.refreshGrid?.();el.oninput?.();}
      }
      if(d.status==='Draft'){
        if(card.dataset.locked){
          delete card.dataset.locked;
          controls().forEach(el=>el.disabled=el.dataset.wasDisabled==='true');
          edit.disabled=false;status.textContent='';
        }
        return;
      }
      clearTimeout(timer);pending={};
      if(d.status==='Working'&&d.actor===owner.id)return;
      card.dataset.locked=d.status;
      controls().forEach(el=>{
        if(d.status==='Working')el.dataset.wasDisabled=String(el.disabled);
        el.disabled=true;
      });
      edit.disabled=true;
      if(d.status==='Working'){status.textContent='In progress…';return;}
      hint.remove();
      const remote=d.actor!==owner.id;
      if(remote||d.status==='Cancelled')card.querySelector('.ms-footer')?.remove();
      else card.querySelector('.ms-save')?.removeAttribute('disabled');
      card.querySelector('.ms-grid button')?.remove();
      edit.remove();
      card.querySelector('.ms-header b').textContent=card.querySelector('.ms-header b').textContent.replace(/ draft$/,'');
      status.textContent=d.status;
      // The local account picker is never a receipt for another person's action.
      if(remote){
        card.querySelector('[aria-label="From"]')?.parentElement.remove();
        if(shared.live&&d.status!=='Cancelled')card.syncArtifact?.(d.status);
      }
      if(d.actor!==owner.id){
        card.querySelector('.ms-artifact')?.remove();
      }
    }
    card.applyDraft=apply;
    apply(shared.d);
    async function change(change,extra={}){
      if(session!==owner||!card.isConnected)throw Error('Meeting ended.');
      const reply=await request('participant',{op:'draft',messageId:shared.id,revision:state.revision,change,...extra},owner,{signal:AbortSignal.timeout(10000)});
      apply(reply.draft);
      if(reply.conflict)throw Error('Draft changed. Review it before continuing.');
    }
    function flush(){
      clearTimeout(timer);
      queue=queue.then(async()=>{
        if(!Object.keys(pending).length)return;
        const patch=pending;
        pending={};
        try{await change('edit',{fields:patch});}
        catch(e){conflict=true;status.textContent=e.message;}
      });
      return queue;
    }
    card.addEventListener('input',event=>{
      const target=event.target.closest('.ms-grid')?fields.body:event.target;
      const key=Object.keys(fields).find(k=>fields[k]===target);
      if(!key||state.status!=='Draft')return;
      pending[key]=target.value;
      clearTimeout(timer);timer=setTimeout(flush,160);
    });
    cancel.onclick=async()=>{
      try{await flush();await change('cancel');}catch(e){status.textContent=e.message;}
    };
    if(!submit)return async kind=>{
      await flush();
      await change('convert',{kind});
    };
    const run=submit.onclick;
    let busy=false;
    submit.onclick=async()=>{
      if(busy||submit.disabled||state.status!=='Draft')return;
      // Validate locally before taking the shared claim. A round trip for an
      // invalid recipient could overwrite the user's correction as they type.
      if(submit.validate&&!submit.validate())return;
      busy=true;
      const snapshot=()=>JSON.stringify(Object.values(fields).map(el=>el.value));
      const reviewed=snapshot();
      try{
        await flush();
        if(conflict||reviewed!==snapshot()){
          conflict=false;
          throw Error('Review the latest draft and try again.');
        }
        // Freeze the exact reviewed fields, including locally resolved dates.
        await change('claim',{fields:Object.fromEntries(Object.entries(fields).map(([k,el])=>[k,el.value]))});
        if(reviewed!==snapshot()||session!==owner||!card.isConnected){
          await change('finish',{result:'Draft'});return;
        }
        await run();
        const result=card.dataset.outcome||'Draft';
        await change('finish',{result});
      }catch(e){
        if(!card.dataset.locked)status.textContent=card.dataset.outcome?'Check the result before retrying.':e.message;
      }finally{busy=false;}
    };
  }
  function chatCard(label,shared){
    if(selectedPanel!=='chat'&&(!shared||shared.live&&shared.d.author===session.id))panel('chat');
    const list=byId('messages'),card=node('li','ms-card');
    const header=node('div','ms-header');
    header.append(node('b','',label));
    card.append(header);list.append(card);
    const reveal=()=>requestAnimationFrame(()=>{
      if(!card.isConnected||selectedPanel!=='chat')return;
      card.scrollIntoView({block:card.offsetHeight>list.clientHeight?'start':'nearest'});
    });
    reveal();
    return {card,header,reveal};
  }
  function followUp(r){
    const lines=[...new Set([...r.decisions,...r.tasks])].slice(-8);
    return lines.map(line=>{
      const split=line.indexOf(' · ');
      const name=line.slice(0,split);
      return line.slice(split+3).replace(/^I(?: will|['’]ll)\b/i,()=>name+' will');
    }).join('\n');
  }
  async function mailAccounts(){
    const res=await fetch('/api/accounts/status',{cache:'no-store',signal:AbortSignal.timeout(10000)});
    if(!res.ok)return [];
    const states=await res.json();
    return ['gmail','outlook'].flatMap(provider=>{
      const state=states[provider];
      if(!state?.connected)return [];
      return (state.mailboxes?.length?state.mailboxes:[state]).filter(box=>box.email&&
        (!box.connectionId||/^[\w-]{16,128}$/.test(box.connectionId))).map(box=>({...box,provider}));
    });
  }
  async function mailPost({provider,connectionId},action,data){
    const query=connectionId?'?connection='+encodeURIComponent(connectionId):'';
    const res=await fetch('/api/accounts/'+provider+'/'+action+query,{method:'POST',
      headers:{'Content-Type':'application/json','X-Workspace-Calendar':'1'},
      signal:AbortSignal.timeout(30000),body:JSON.stringify({...data,connectionId,returnMessageId:true})});
    if(!res.ok)throw Error('Mail request failed');
    return res.json();
  }
  function draftTools({card,header,reveal},body,status,text){
    const edit=icon(button('',()=>{body.focus();body.setSelectionRange(body.value.length,body.value.length);}),'Edit draft','M4 16 16 4l4 4L8 20H4zM14 6l4 4');
    const copy=icon(button('',async()=>{
      await navigator.clipboard.writeText(text());
      status.textContent='Copied';
    }),'Copy draft','M8 8h12v12H8zM4 15V4h11');
    const view=button('',()=>{
      const expanded=card.classList.toggle('ms-expanded');
      resize();reveal();setView(expanded);
    });
    const setView=expanded=>icon(view,expanded?'Collapse draft':'Expand draft',expanded?
      'M9 3v6H3m12 12v-6h6':'M3 9V3h6m12 12v6h-6M3 3l7 7m11 11-7-7');
    setView(false);header.append(edit,copy,view);
    function resize(){body.style.height='0px';body.style.height=body.scrollHeight+4+'px';}
    body.oninput=resize;requestAnimationFrame(()=>{resize();reveal();});
    return edit;
  }
  function artifactControl(card,footer,submit,kind,read,shared){
    const owner=session;
    let previous,state='Draft',target,finalData,timer,pending;
    let sourceId=shared?.id;
    const info=node('div','ms-feedback ms-artifact');
    info.setAttribute('role','status');footer.before(info);
    const save=button('Save',store,'ms-save');
    save.title='Save to Artifacts';save.setAttribute('aria-label',save.title);
    submit.before(save);save.hidden=true;
    function schedule(){
      if(card.dataset.locked)return;
      clearTimeout(timer);
      if(!finalData){info.textContent='Saving to Artifacts…';timer=setTimeout(store,350);}
    }
    card.syncArtifact=result=>{
      // Update a participant's existing copy only. The other person's account
      // and local file destination never belong in this workspace.
      if(!previous&&!timer&&!pending)return;
      state=result;
      const {from,folder,newFolder,...data}=read();
      finalData=data;
      void store();
    };
    card.addEventListener('input',schedule);
    if(!shared||shared.live&&(host()||shared.d.author===owner.id))schedule();
    else save.hidden=false;
    function saved(ref){
      previous=ref;card.dataset.artifact=ref.id;
      info.textContent='Saved to Artifacts';save.hidden=true;
      if(finalData)footer.remove();
    }
    function store(){
      clearTimeout(timer);
      if(pending)return pending;
      pending=write().finally(()=>pending=null);
      return pending;
    }
    async function write(){
      try{
        const w=await workspace();
        if(!card.isConnected||owner!==session)throw Error('Meeting ended.');
        if(card.dataset.locked&&!finalData)return;
        saved(w.saveScoutArtifact(room,kind,finalData||read(),state,previous,target,sourceId));
      }catch(e){
        info.textContent=e.message;save.hidden=false;
        if(e.message.includes('File changed')){previous=null;sourceId=null;save.textContent='Save copy';}
      }
    }
    return {
      get previous(){return previous;},
      schedule,
      async settle(){await store();},
      save,
      finish(result,data,id,ref){
        card.dataset.outcome=result;state=result;target=id;finalData=data;
        save.disabled=false;footer.replaceChildren(save);
        if(ref)saved(ref);
        else void store();
      }
    };
  }
  function emailCard(question,r,shared){
    const owner=session;
    const {card,header,reveal}=chatCard('Email draft',shared);
    const field=(label,tag,value)=>{
      const row=node('label','ms-field',label),input=node(tag,'');
      input.setAttribute('aria-label',label);
      if(value)input.value=value;
      row.append(input);card.append(row);
      return input;
    };
    const from=field('From','select');
    const explicit=question.match(/\b(?:saying|body:|that says)\s+(.+)$/i);
    const addressPart=question.split(/\b(?:saying|body:|that says|about|subject:)\s+/i)[0];
    const to=field('To','input',(addressPart.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/ig)||[]).join(', '));
    to.placeholder='Add recipient';
    const subject=field('Subject','input',question.match(/\bsubject:\s*(.+?)(?=\s+body:|$)/i)?.[1]||'Meeting next steps');
    const body=node('textarea','ms-body');
    body.setAttribute('aria-label','Email body');
    body.value=explicit?.[1]||['Hi team,',followUp(r)||'Thanks for meeting today. Please share any updates or next steps with the group.','Thanks!'].join('\n\n');
    card.append(body);
    const status=node('div','ms-feedback');status.setAttribute('role','status');
    const footer=node('div','ms-footer');
    const cancel=button('Cancel',()=>card.remove()),send=node('button','ms-send','Send');
    send.type='button';send.disabled=true;
    footer.append(cancel,send);card.append(status,footer);
    const edit=draftTools({card,header,reveal},body,status,()=>(to.value?'To: '+to.value+'\n':'')+'Subject: '+subject.value+'\n\n'+body.value);
    card.oninput=()=>{if(!send.disabled)status.textContent='';};
    const read=()=>({from:accounts[from.selectedIndex]?.email||'',to:to.value,title:subject.value,body:body.value});
    const archive=artifactControl(card,footer,send,'email',read,shared);
    const fields=[from,to,subject,body,edit,cancel,send,archive.save];
    let accounts=[];
    async function load(){
      from.replaceChildren(new Option('Connecting…'));
      accounts=await mailAccounts().catch(()=>[]);
      from.replaceChildren(...accounts.map(a=>new Option(a.email)));
      if(card.dataset.locked)return;
      if(!accounts.length){
        from.add(new Option('No mailbox'));
        status.replaceChildren('Connect Gmail or Outlook. ',button('Retry',load));
      }else{
        status.textContent='';send.disabled=false;if(!shared||shared.live&&(host()||shared.d.author===owner.id))archive.schedule();
      }
      reveal();
    }
    void load();
    send.validate=()=>{
      const recipients=to.value.split(/[,;]/).map(v=>v.trim()).filter(Boolean);
      if(!recipients.length||recipients.length>100||recipients.some(v=>!/^[^\s,;<>@]+@[^\s,;<>@]+\.[^\s,;<>@]+$/.test(v))){
        status.textContent='Enter a valid recipient.';to.focus();return;
      }
      if(!subject.value.trim()||subject.value.length>998||!body.value.trim()||body.value.length>12000){
        status.textContent='Check the subject and message length.';return;
      }
      return recipients;
    };
    send.onclick=async()=>{
      const account=accounts[from.selectedIndex];
      if(send.disabled||!account||session!==owner)return;
      const recipients=send.validate();
      if(!recipients)return;
      fields.forEach(el=>el.disabled=true);
      status.textContent='Saving draft…';
      let attempted=false;
      try{
        if(session!==owner||!card.isConnected)throw Error();
        const draft=await mailPost(account,'draft',{attachments:[],to:recipients,subject:subject.value.trim(),body:body.value,html:false});
        if(!draft.id||!card.isConnected||session!==owner)throw Error();
        attempted=true;status.textContent='Sending…';
        const receipt=await mailPost(account,'send',{id:draft.id});
        if(!receipt.ok)throw Error();
        status.textContent='Sent';header.firstChild.textContent='Email';edit.remove();archive.finish('Sent',read());
      }catch{
        if(attempted){
          status.textContent='Delivery unconfirmed. Check Sent and Drafts.';
          archive.finish('Unconfirmed',read());
        }else{
          fields.forEach(el=>el.disabled=false);
          status.textContent='Email was not sent. Check Drafts before retrying.';
        }
      }
    };
    bindDraft(shared,card,{to,title:subject,body},status,send,cancel,edit);
  }
  let readyWorkspace;
  function workspace(){
    if(window.parent!==window&&document.referrer&&new URL(document.referrer).origin===location.origin&&window.parent.commitMeetingDraft)return Promise.resolve(window.parent);
    if(!readyWorkspace){
      const frame=node('iframe','ms-workspace');
      frame.hidden=true;frame.src='/meetings';
      readyWorkspace=new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{
          readyWorkspace=null;frame.remove();reject(Error('Workspace unavailable. Try again.'));
        },30000);
        frame.onload=()=>{
          if(!frame.contentWindow?.commitMeetingDraft){
            clearTimeout(timer);readyWorkspace=null;frame.remove();
            reject(Error('Open this room from your signed-in Briq workspace.'));
            return;
          }
          clearTimeout(timer);resolve(frame.contentWindow);
        };
        document.body.append(frame);
      });
    }
    return readyWorkspace;
  }
  const kinds={task:'Task',event:'Event',doc:'Document',note:'Note',sheet:'Spreadsheet',chart:'Chart',slide:'Presentation',message:'Message'};
  function draftKind(q){
    const word=q.match(/\b(task|reminder|event|calendar|meeting|appointment|doc(?:ument)?|notes?|spreadsheet|sheet|chart|graph|slides?|deck|presentation|message)\b/i)?.[1].toLowerCase();
    if(/\bmeeting notes?\b/i.test(q)&&!/\b(?:schedule|book)\b/i.test(q))return 'note';
    if(/^(?:please )?(?:schedule|book)\b/i.test(q))return 'event';
    if(/^(?:please )?(?:assign|remind)\b/i.test(q))return 'task';
    return ({task:'task',reminder:'task',event:'event',calendar:'event',meeting:'event',appointment:'event',
      doc:'doc',document:'doc',notes:'note',note:'note',spreadsheet:'sheet',sheet:'sheet',chart:'chart',graph:'chart',
      slides:'slide',slide:'slide',presentation:'slide',deck:'slide',message:'message'})[word];
  }
  function draftDate(q){
    const iso=q.match(/\b\d{4}-\d\d-\d\d\b/);
    if(iso)return iso[0];
    const date=new Date();
    const day=q.match(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/i);
    if(day){
      const target='sun mon tue wed thu fri sat'.split(' ').indexOf(day[1].slice(0,3).toLowerCase());
      date.setDate(date.getDate()+((target-date.getDay()+7)%7||7));
    }else if(/\btomorrow\b/i.test(q))date.setDate(date.getDate()+1);
    else if(!/\btoday\b/i.test(q))return '';
    return new Date(date-date.getTimezoneOffset()*60000).toISOString().slice(0,10);
  }
  function workspaceCard(kind,q,r,shared){
    const owner=session, label=kinds[kind];
    const ctx=chatCard(label+' draft',shared),{card,header,reveal}=ctx;
    card.dataset.kind=kind;
    const inputs={},names={};
    function field(key,name,value='',type='text'){
      const row=node('label','ms-field',name);
      const el=node(Array.isArray(type)?'select':'input','');
      if(Array.isArray(type))for(const option of type)el.add(new Option(...option));
      else el.type=type;
      el.value=value;el.setAttribute('aria-label',name);
      inputs[key]=el;names[key]=name;row.append(el);card.append(row);
      return el;
    }
    const title=q.match(/["“]([^"”]+)["”]/)?.[1]||q.replace(/^(?:(?:please|could you|can you|would you|create|make|add|draft|write|generate|prepare|build|schedule|book|a|an|new|task|event|calendar|doc(?:ument)?|note|spreadsheet|sheet|slide[s]?|presentation|to|for|called|titled)\s+)+/i,'')
      .replace(/\s+(?:by|on|at|tomorrow|today|with|about)\b.*$/i,'').replace(/^./,v=>v.toUpperCase());
    if(kind!=='message')field('title','Title',title||'Meeting follow-up');
    else card.append(node('div','ms-hint','To everyone in this meeting'));
    let folder;
    if(kind==='task'){
      folder=field('folder','Folder','',[['New folder','']]);
      const name=field('newFolder','Name','Meeting tasks');
      folder.onchange=()=>{name.parentElement.hidden=!!folder.value;};
      field('assignee','Assignee',q.match(/\bassign(?:ed)? to ([\w.-]+)/i)?.[1]||'').placeholder='Unassigned';
      field('due','Due',draftDate(q),'date');
      field('priority','Priority','',[['None',''],['Low'],['Medium'],['High'],['Urgent']]);
    }
    if(kind==='event'){
      const times=[...q.matchAll(/\b(\d{1,2})(?::(\d\d))?\s*(am|pm)\b/gi)].map(([,hour,min,ampm])=>
        +hour>12||+hour<1?'':String(+hour%12+(/pm/i.test(ampm)?12:0)).padStart(2,'0')+':'+(min||'00'));
      field('date','Date',draftDate(q),'date');
      field('start','Start',times[0]||'','time');field('end','End',times[1]||'','time');
      const more=node('details','ms-details');more.ontoggle=reveal;more.append(node('summary','','Event options'));card.append(more);
      for(const el of [field('location','Location'),field('guests','Guests'),
        field('repeat','Repeat','',[['Never',''],['Daily','DAILY'],['Weekly','WEEKLY'],['Monthly','MONTHLY']]),
        field('reminder','Alert','',[['Off',''],['At start','0'],['10 min before','10'],['1 hour before','60']])])more.append(el.parentElement);
      card.append(node('div','ms-hint','Local calendar · No invitations sent'));
    }
    const body=node('textarea','ms-body');body.setAttribute('aria-label','Description');
    const summary=followUp(r)||r.highlights.map(v=>v.split(' · ').slice(1).join(' · ')).join('\n');
    body.value=q.match(/\b(?:saying|body:|that says)\s+(.+)$/i)?.[1]||summary;
    if(kind==='sheet'){
      const rows=[...r.decisions.map(v=>['Decision',v]),...r.tasks.map(v=>['Action',v])];
      if(!rows.length)rows.push(...r.highlights.map(v=>['Discussion',v]));
      body.value=['Type\tSpeaker\tDetails',...rows.map(([type,v])=>type+'\t'+v.replace(/[\t\n]/g,' ').replace(' · ','\t'))].join('\n');
      body.wrap='off';
    }
    if(kind==='chart'){
      const counts=new Map();
      for(const row of [...r.decisions,...r.tasks]){
        const name=row.split(' · ')[0];
        counts.set(name,(counts.get(name)||0)+1);
      }
      body.value=[...counts].map(([name,count])=>name+'\t'+count).join('\n');
    }
    if(kind==='message')body.maxLength=4000;
    card.append(body);
    const status=node('div','ms-feedback');status.setAttribute('role','status');
    const footer=node('div','ms-footer'),cancel=button('Cancel',()=>card.remove());
    const submit=node('button','ms-send',kind==='message'?'Send':'Create');submit.type='button';
    footer.append(cancel,submit);card.append(status,footer);
    if(host()&&['slide','chart'].includes(kind))footer.prepend(button('Present',()=>stage.review({
      title:inputs.title.value,deck:kind==='slide',body:body.value,metric:'Count'
    })));
    const edit=draftTools(ctx,body,status,()=>Object.entries(inputs).filter(([,el])=>!el.parentElement.hidden&&el.value)
      .map(([key,el])=>names[key]+': '+(el.selectedOptions?.[0]?.text||el.value)).concat('',body.value).join('\n').trim());
    if(kind==='sheet'||kind==='chart'){
      const grid=node('div','ms-grid');
      body.before(grid);body.hidden=true;
      const rows=body.value?body.value.split('\n').map(line=>line.split('\t')):[['','']];
      const refresh=()=>{
        body.value=rows.map(row=>row.join('\t')).join('\n');
        if(kind==='chart'){
          const max=Math.max(1,...rows.map(row=>Number(row[1])||0));
          grid.querySelectorAll('meter').forEach((bar,i)=>{bar.max=max;bar.value=Number(rows[i][1])||0;});
        }
      };
      function add(row,i){
        const line=node('div','ms-grid-row');
        if(kind==='chart')line.append(node('meter',''));
        row.forEach((cell,j)=>{
          const input=node('input','');input.value=cell;input.readOnly=true;
          input.setAttribute('aria-label','Row '+(i+1)+' column '+(j+1));
          input.oninput=()=>{row[j]=input.value;refresh();};
          line.append(input);
        });
        grid.append(line);
      }
      rows.forEach(add);refresh();
      body.refreshGrid=()=>{
        const more=grid.querySelector('button');
        const values=body.value.split('\n').map(line=>line.split('\t'));
        if(values.length>500||values.some(row=>row.length>12))return;
        rows.splice(0,rows.length,...values);
        grid.replaceChildren();rows.forEach(add);refresh();
        if(more){grid.append(more);grid.querySelectorAll('input').forEach(el=>el.readOnly=false);}
      };
      edit.onclick=()=>{
        grid.querySelectorAll('input').forEach(el=>el.readOnly=false);
        grid.querySelector('input').focus();
        if(!grid.querySelector('button'))grid.append(button('Add row',()=>{
          const row=kind==='chart'?['','0']:['','',''];rows.push(row);add(row,rows.length-1);refresh();body.dispatchEvent(new Event('input',{bubbles:true}));
          grid.append(grid.querySelector('button'));grid.lastElementChild.previousElementSibling.querySelector('input').focus();
        }));
      };
    }
    if(folder)workspace().then(w=>{
      for(const f of w.meetingDraftFolders()){
        folder.add(new Option(f.name,f.id));
        if(f.name==='Meeting tasks'&&!folder.value&&inputs.newFolder.value===f.name)folder.value=f.id;
      }
      folder.onchange();
    }).catch(e=>status.textContent=e.message);
    card.oninput=()=>status.textContent='';
    const read=()=>({body:body.value,...Object.fromEntries(Object.entries(inputs).map(([key,el])=>[key,el.value.trim()]))});
    const archive=artifactControl(card,footer,submit,kind,read,shared);
    submit.onclick=async()=>{
      if(submit.disabled||session!==owner)return;
      const data=read();
      if(kind==='message')data.body=data.body.trim();
      let ref;
      if(inputs.title&&!data.title){inputs.title.focus();status.textContent='Enter a title.';return;}
      if(kind==='message'&&(!data.body||data.body.length>4000)){status.textContent='Enter a message up to 4,000 characters.';return;}
      const controls=[...Object.values(inputs),body,cancel,submit,edit,archive.save,...card.querySelectorAll('.ms-grid input,.ms-grid button')];
      controls.forEach(el=>el.disabled=true);
      status.textContent=kind==='message'?'Sending…':'Saving…';
      try{
        if(kind!=='message')await archive.settle();
        if(session!==owner||!card.isConnected)throw Error('Meeting ended.');
        if(kind==='message')await publishMeetingScoutChat(data.body);
        else{
          const w=await workspace();
          if(!card.isConnected||owner!==session)throw Error('Meeting ended. Nothing saved.');
          const result=w.commitMeetingDraft(kind,data,room,archive.previous,shared?.id);
          if(typeof result==='object')ref=result;
          card.dataset.saved=ref?.id||result;
        }
        header.firstChild.textContent=label;edit.remove();card.querySelector('.ms-grid button')?.remove();
        status.textContent=kind==='message'?'Sent':'Created';
        archive.finish(status.textContent,data,card.dataset.saved,ref);
      }catch(e){
        status.textContent=e.message;controls.forEach(el=>el.disabled=false);
      }
      reveal();
    };
    const {folder:localFolder,newFolder,...publicInputs}=inputs;
    bindDraft(shared,card,{...publicInputs,body},status,submit,cancel,edit);
  }
  function handoff(question,r,shared){
    const inline=!!session;
    if(inline&&dialog.open&&dialog.querySelector(".ms-summary"))close();
    const target=inline?chatCard('Workspace draft',shared).card:dialog;
    const dismiss=()=>inline?target.remove():close();
    if(!inline)modal('Review in Scout');
    const draft=node('textarea','ms-draft');draft.setAttribute('aria-label','Workspace request');
    draft.value=question+'\n\n'+(followUp(r)||format(r)).slice(0,3000);
    const choice=node('select','ms-find');
    choice.setAttribute('aria-label','Destination');
    const labels={chat:'Open Scout draft',task:'Review task',event:'Review event',draft:'Review email',doc:'Create document'};
    for(const [id,label] of Object.entries({chat:'Scout',task:'Tasks',event:'Calendar',draft:'Mail',doc:'Docs'}))
      choice.add(new Option(label,id));
    if(inline){
      for(const [kind,name] of Object.entries(kinds))if(!labels[kind])choice.add(new Option(name,kind));
    }
    const title=node('input','ms-find');
    title.setAttribute('aria-label','Title');title.placeholder='Title';
    title.value=question.replace(/^(?:(?:please|could you|can you|create|make|draft|schedule|prepare|a|an|new|task|event|email|document|to|for)\s+)+/i,'').trim().slice(0,120)||'Meeting follow-up';
    const hint=node('p','ms-hint');
    const status=node('p','ms-hint');status.setAttribute('role','status');
    const launch=button(labels.chat,async()=>{
      const kind=choice.value;
      if(kind!=='chat'&&!title.value.trim()){title.focus();return;}
      const path=kind==='chat'?'/chat/new':'/meetings';
      const win=window.open(path,'_blank');
      if(!win)throw Error('Allow pop-ups to open your workspace.');
      status.textContent='Opening workspace…';
      choice.disabled=title.disabled=draft.disabled=true;
      const end=Date.now()+45000;
      try{
        let ready;
        while(!win.closed&&(inline||dialog.open)&&draft.isConnected&&Date.now()<end){
          await new Promise(resolve=>setTimeout(resolve,150));
          if((!inline&&!dialog.open)||!draft.isConnected||win.closed)return;
          if(win.location.origin!==location.origin||win.document.readyState!=='complete'||win.location.pathname!==path)continue;
          ready??=Date.now();
          if(Date.now()-ready<1000)continue;
          if(kind==='chat'){
            const input=win.document.getElementById('assistant-prompt');
            if(!input||input.value||!input.getClientRects().length)continue;
            input.focus();input.value=draft.value;
            input.dispatchEvent(new win.Event('input',{bubbles:true}));
          }else{
            if(!win.openMeetingFollowUp)continue;
            await win.openMeetingFollowUp(kind,title.value.trim(),draft.value);
          }
          if(!shared)dismiss();return;
        }
        status.textContent='Your draft is still here. Copy it or try again.';
      }catch(e){status.textContent=e.message||'Could not open the workspace.';}
      finally{choice.disabled=title.disabled=draft.disabled=false;}
    },'ms-primary');
    let convert;
    choice.onchange=async()=>{
      if(convert&&choice.value!=='chat'){
        try{await convert(choice.value==='draft'?'email':choice.value);}
        catch(e){status.textContent=e.message;choice.value='chat';}
        return;
      }
      if(inline&&choice.value!=='chat'){
        dismiss();
        if(choice.value==='draft')emailCard('',r);
        else workspaceCard(choice.value,'Meeting follow-up',r);
        return;
      }
      title.hidden=choice.value==='chat';
      launch.textContent=labels[choice.value];
      hint.textContent=choice.value==='doc'?'Create a local document with this title and text.':'Review and edit before continuing. Nothing is sent automatically.';
    };

    choice.onchange();
    target.append(choice,title,draft,hint,status,launch,button('Copy draft',()=>navigator.clipboard.writeText(draft.value),'ms-wide'));
    if(inline){
      const cancel=button('Cancel',dismiss);
      target.append(cancel);
      if(shared)convert=bindDraft(shared,target,{title,body:draft},status,null,cancel,choice);
    }
  }
  async function showRecap(){
    if(current)remember((await request('participant')).recap);
    if(!latest)return;
    modal('Meeting recap');
    const content=node('div','ms-summary');
    const find=node('input','ms-find');find.placeholder='Search recap';find.setAttribute('aria-label','Search recap');
    const render=()=>{
      content.replaceChildren();
      for(const [label,lines] of [['Decisions',latest.decisions],['Action items',latest.tasks],['Discussion',latest.highlights]]){
        const hits=lines.filter(line=>line.toLowerCase().includes(find.value.toLowerCase()));
        if(!hits.length&&find.value)continue;
        content.append(node('strong','',label));
        for(const line of hits.length?hits:['None captured.'])content.append(node('p','',line));
      }
      if(!content.children.length)content.textContent='No matches';
    };
    find.oninput=render;render();
    dialog.append(find,content,button('Continue in Scout',()=>handoff('Draft a follow-up with decisions, owners and next steps.',latest),'ms-primary'),
      button('Download recap',()=>{
        const a=node('a','');a.href=URL.createObjectURL(new Blob([format(latest)],{type:'text/plain'}));a.download='Meeting recap.txt';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
      },'ms-wide'));
  }
  const historyKey='meeting.scout.recap.'+room;
  function remember(value){
    if(!value)return;
    latest=value;
    recapButton.hidden=false;
    try{sessionStorage.setItem(historyKey,JSON.stringify(value));}catch{}
  }
  const recapButton=button('Meeting recap',showRecap,'ms-wide');recapButton.hidden=true;lobby.after(recapButton);
  try{if(organizer)remember(JSON.parse(sessionStorage.getItem(historyKey)));}catch{}
  function renderReport(line,{chart,rows,title,visualId},sourceId){
    const box=node('div','ms-report');
    if(chart){
      const tally=new Map();
      for(const [,value] of rows){
        const name=value.split(' · ')[0];
        tally.set(name,(tally.get(name)||0)+1);
      }
      for(const [name,count] of tally){
        const bar=node('div','ms-count'),meter=node('meter','');
        meter.max=Math.max(...tally.values());meter.value=count;
        meter.setAttribute('aria-label',name);
        bar.append(node('span','',name),meter,node('b','',String(count)));box.append(bar);
      }
    }else{
      const table=node('table','');
      for(const [i,cells] of [['Type','Shared by'],...rows].entries()){
        const tr=table.insertRow();
        for(const cell of cells)tr.append(node(i?'td':'th','',cell));
      }
      box.append(table);
    }
    box.append(button('Download CSV',()=>{
      const quote=value=>'"'+value.replace(/^(\s*[=+@-])/,"'$1").replaceAll('"','""')+'"';
      const csv=[['Type','Shared by','Discussion'],...rows.map(([type,value])=>{
        const [source,...text]=value.split(' · ');return [type,source,text.join(' · ')];
      })].map(row=>row.map(quote).join(',')).join('\r\n');
      const a=node('a','');a.href=URL.createObjectURL(new Blob([csv],{type:'text/csv'}));a.download='Meeting actions.csv';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
    }));
    line.append(box);
    const owner=session;
    if(sourceId&&rows.length){
      const data=chart?{title:title||'Decisions and actions by speaker',
        body:[...box.querySelectorAll('meter')].map(el=>el.getAttribute('aria-label')+'\t'+el.value).join('\n')}:
        {title:title||'Meeting decisions and actions',body:['Type\tSpeaker\tDiscussion',...rows.map(([type,value])=>
          type+'\t'+value.replace(/[\t\n]/g,' ').replace(' · ','\t'))].join('\n')};
      const store=async()=>{
        const w=await workspace();
        if(owner!==session)return;
        w.saveScoutArtifact(room,chart?'chart':'sheet',data,visualId?'Presented':'Created',null,null,visualId||sourceId);
        save.textContent='Saved to Artifacts';
      };
      const save=button('Save to Artifacts',store);
      if(chart&&host())box.append(button('Present',()=>stage.review({...data,metric:'Count'})));
      box.append(save);
      if(host())store().catch(()=>notify('Could not save the meeting report to Artifacts.'));
    }
  }
  return {people:peopleRow,sharing,mention,renderReport,renderDraft,updateDraft,isInvite:meetingJoinIntent,
    permissionsChanged:controls.sync,
    tracks(){
      if(playing&&source){
        if(!captured){
          const sink=source.context.createMediaStreamDestination();
          source.connect(sink);captured=sink.stream;
        }
        return captured.getAudioTracks();
      }
      if(!playing||!audio?.captureStream)return [];
      try{captured??=audio.captureStream();return captured.getAudioTracks();}catch{return [];}
    },
    async join(owner){
      latest=null;recapButton.hidden=true;
      sync(owner.participant);
      await planReady;
      if(session?.id!==owner.id)return;
      if(planned&&host()&&!current)invite(planned).catch(e=>notify(e.message));
      planned=null;try{sessionStorage.removeItem(plannedKey);}catch{}updateLobby();
    },
    async save(){
      if(!current)return;
      try{remember((await request('participant',undefined,session,{signal:AbortSignal.timeout(1500)})).recap);}catch{}
    },
    leave(){
      directWork=null;
      scoutTimeline.render(byId('room-scout-work'),null);
      controls.clear();
      if(current)sync(null);
      toast.hidden=true;close();recapButton.hidden=!latest;
    },
    event(e){
      if(e.type==='scout-control')return controls.propose(e);
      if(e.type==='scout-progress'){directWork=e.work;updateActivity();return;}
      if(e.type==='scout-state')sync(e.value);
      if(e.type==='scout-request'&&host()&&!current){
        notify(e.name+' requested Scout.',button('Invite Scout',()=>invite('On demand')));
      }
      if(e.type==='scout-recap')remember(e.recap);
      if(e.type==='scout-draft')updateDraft(e);
      if(!current||current.id!==e.id)return;

      if(e.type==='scout-stop'){if(e.clearReview)controls.dismiss();stopAudio();paint();}
      if(e.type==='scout-audio'&&e.version===current.version&&!current.muted)void play(e);
    }
  };
})();

// Each proposal belongs to one participant and one live Scout session. The
// server consumes its token before any account access or meeting operation.
function meetingScoutControls({node,button,notify,host,workspace,addParticipants,stage,id,consent}){
  let pending,panel,privateChat,navigation,previewTrack;
  const same=(a,b)=>a.trim().normalize('NFC').toLowerCase()===b.trim().normalize('NFC').toLowerCase();
  const trusted=e=>e.isTrusted&&!document.hidden;
  const active=p=>session===p.owner&&p.id===id()&&(!p.spoken||consent()===p.id&&state().audio)&&(!p.intent.host||host());
  const valid=p=>pending===p&&active(p)&&!p.signal.aborted&&Date.now()<p.expires;
  function check(p){
    if(!valid(p))throw Error('The meeting or permission changed. Ask again.');
  }
  function dismiss(){
    if(!pending)return;
    const p=pending;pending=null;
    clearTimeout(p.timer);
    p.controller.abort();
    p.dialog.close();p.dialog.remove();
  }
  function clear(){
    dismiss();closePanel();
  }
  function closePanel(){
    navigation?.abort();navigation=null;
    stopPreviewShare();
    panel?.remove();panel=null;privateChat=null;
  }
  function stopPreviewShare(){
    if(previewTrack&&sharing===previewTrack)void toggleScreen().catch(e=>notify(e.message));
    previewTrack=null;
  }
  function sync(){
    if(pending&&!active(pending))dismiss();
    if(panel&&!active(panel.permission))clear();
  }
  const privateKinds=['views','navigate','chat','vision','call','invite','newMeeting','join'];
  const targets=p=>{
    const {kind,name}=p.intent;
    if(!['mute','remove','muteAll','admit','decline'].includes(kind))return [];
    const list=['admit','decline'].includes(kind)?scoutWaitingGuests:[...peers.values()];
    const members=list.filter(m=>m.id!==p.owner.id&&(kind==='muteAll'||same(m.name,name)));
    if(!members.length||(kind!=='muteAll'&&members.length!==1))
      throw Error('Choose one matching participant in People. No one was changed.');
    return members.map(({id,name})=>({id,name}));
  };
  function unchanged(p){
    check(p);
    const {kind,enabled}=p.intent;
    if((kind==='present'||privateKinds.includes(kind))&&sharing)throw Error('Stop presenting before opening private content.');
    if(JSON.stringify(targets(p))!==JSON.stringify(p.targets))throw Error('Participants changed. Ask again.');
    const current={screen:!!sharing,mic:state().audio,camera:state().video,lock:!!roomInfo.locked,waiting:!!roomInfo.waitingRoom,
      transcribe:!!roomInfo.transcribing,record:!!roomInfo.recording};
    if(Object.hasOwn(current,kind)&&current[kind]===enabled)throw Error('That setting is already in effect.');
  }
  function describe(p){
    const {kind,name,enabled,command,share,camera,prompt,media}=p.intent;
    const members=p.targets.map(m=>m.name).join(', ');
    return ({
      present:['Prepare a shared presentation',command+'. Choose and review the data privately before presenting it to everyone.','Review content'],
      views:[share?'Preview before presenting':'Open a private view',command+'. Only you will see the preview. Presenting requires a separate screen selection.','Preview'],
      navigate:['Navigate in your private preview',command+'. Results stay in this preview.','Allow once'],
      mic:[enabled?'Unmute your microphone':'Mute your microphone','This changes your microphone for everyone in this meeting.'],
      camera:[enabled?'Turn your camera on':'Turn your camera off','This changes your video for everyone in this meeting.'],
      lock:[enabled?'Lock meeting':'Unlock meeting',enabled?'Block new participants.':'Allow new participants under the meeting’s admission settings.'],
      waiting:[enabled?'Enable waiting room':'Disable waiting room',enabled?'New guests will need host approval.':'Allow guests to join without host approval.'],
      screen:[enabled?'Present a screen':'Stop presenting',enabled?'Everyone in this meeting can see the surface you select.':'End your screen share.'],
      muteAll:['Mute other participants',members],mute:['Mute participant',members],remove:['Remove participant',members],
      admit:['Admit waiting guest',members],decline:['Decline waiting guest',members],
      record:[enabled?'Start recording':'Stop recording','Applies to this room and its shared archive.'],
      transcribe:[enabled?'Start transcription':'Stop transcription','Changes shared transcription for the whole room.'],
      end:['End meeting for everyone','The meeting will close for all participants.','Review ending'],
      chat:['Use private Scout',prompt||'Open your private chat. Review and send your request in Scout.','Open privately'],
      vision:p.intent.compare?[camera?'Compare two camera frames':'Compare two screen snapshots',
        'Capture two images about two seconds apart for private review. No audio. Nothing is sent until you submit the chat.','Capture two images']:[camera?'Use one camera frame':'Choose a screen or tab',
        'Preview one image in private Scout. Only include content you have permission to share. Nothing is sent until you submit the chat.','Choose image'],
      link:['Invite people','Open sharing options for this meeting.','Review options'],
      call:['Find '+name,'Look up this person in Briq Messages for a '+media+' call invitation to this meeting. Review before sending.','Find contact'],
      invite:['Find '+name,'Look up this person in Briq Messages. Review before inviting them to this meeting.','Find contact'],
      join:['Find meeting',name+'. You can open its lobby in another tab.','Find meeting'],
      newMeeting:['Create a meeting lobby','Reserve a new room. You stay here until you choose to leave.','Create lobby']
    })[kind];
  }
  function review(p,title,detail,label,run){
    const d=p.dialog,heading=node('h2','',title),bar=node('div','ms-bar');
    bar.append(node('i','ms-orb'),heading);
    const cancel=button('Cancel',dismiss,'ms-wide');
    const accept=button(label||'Allow once',async e=>{
      if(!trusted(e))return;
      try{
        unchanged(p);
        await run();
      }catch(error){
        if(pending===p){dismiss();notify(error.message);}
      }
    },'ms-primary');
    d.setAttribute('aria-label',title);
    d.replaceChildren(bar,node('p','ms-hint',detail));
    if(['chat','vision'].includes(p.intent.kind)){
      const row=node('label','ms-context');
      p.context=node('input','');p.context.type='checkbox';
      row.append(p.context,'Include shared notes, chat and captions in private Scout');
      d.append(row);
    }
    d.append(cancel,accept);
    if(!d.open)d.showModal();
    cancel.focus();
  }
  function propose(event){
    if(!session||event.actor!==session.id||event.id!==id())return;
    if(event.error){notify(event.error);return;}
    if(!event.intent||!event.token)return;
    const controller=new AbortController();
    const p={...event,owner:session,controller,signal:controller.signal,expires:Date.now()+60000};
    if(!active(p))return;
    dismiss();
    pending=p;
    p.dialog=node('dialog','ms-dialog ms-control');
    p.dialog.oncancel=e=>{e.preventDefault();dismiss();};
    document.body.append(p.dialog);
    p.timer=setTimeout(()=>{if(pending===p)dismiss();},60000);
    try{
      p.targets=targets(p);
      unchanged(p);
      const spec=describe(p);
      if(!spec)throw Error('Unknown meeting action.');
      review(p,spec[0],spec[1],spec[2],async()=>{
        const result=await request('participant',{op:'approve',id:p.id,token:p.token},p.owner,{signal:p.signal});
        unchanged(p);
        if(!result.approved)throw Error('Approval expired. Ask again.');
        await execute(p);
      });
    }catch(error){dismiss();notify(error.message);}
  }
  async function snapshot(p){
    const {camera,compare}=p.intent;
    let capture,video;
    const stop=()=>capture?.getTracks().forEach(t=>t.stop());
    p.signal.addEventListener('abort',stop,{once:true});
    try{
      if(!camera){
        if(!navigator.mediaDevices?.getDisplayMedia)throw Error('Screen selection is unavailable in this browser.');
        capture=await navigator.mediaDevices.getDisplayMedia({video:true,audio:false});
      }
      unchanged(p);
      const track=camera?localTrack('video'):capture.getVideoTracks()[0];
      function validate(){
        unchanged(p);
        if(track?.readyState!=='live'||!track.enabled||track.muted||
          camera&&(localTrack('video')!==track||!state().video))
          throw Error(camera?'Turn on your camera and keep it on during capture.':'The selected screen is no longer available.');
      }
      validate();
      video=node('video','');video.muted=true;video.playsInline=true;
      video.srcObject=new MediaStream([track]);
      await video.play();
      const frame=async()=>{
        validate();
        if(!video.videoWidth||!video.videoHeight)throw Error('No frame available.');
        const canvas=node('canvas','');
        const ratio=Math.min(1,1600/Math.max(video.videoWidth,video.videoHeight));
        canvas.width=video.videoWidth*ratio;canvas.height=video.videoHeight*ratio;
        canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);
        const blob=await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('No frame available.')),'image/jpeg',0.9));
        validate();
        return blob;
      };
      const first=await frame();
      if(!compare)return first;
      await new Promise(resolve=>setTimeout(resolve,2000));
      return [first,await frame()];
    }finally{
      p.signal.removeEventListener('abort',stop);
      if(video)video.srcObject=null;
      stop();
    }
  }
  function makePanel(p){
    if(!panel){
      panel=node('section','ms-preview');
      panel.setAttribute('aria-label','Meeting workspace');
      const bar=node('div','ms-preview-bar'),body=node('div','ms-preview-body');
      panel.append(bar,body);
      document.body.append(panel);
    }
    panel.permission=p;panel.classList.remove('ms-mini');
    return panel;
  }
  function showPanel(p,views,chat){
    navigation?.abort();
    const box=makePanel(p),[bar,body]=box.children;
    const label=node('strong','',chat?'Private Scout':views.map(v=>v.name).join(' · '));
    const fold=button('Minimize',e=>{
      if(!trusted(e))return;
      if(box.classList.contains('ms-mini')&&sharing)throw Error('Stop presenting before opening private content.');
      const hidden=box.classList.toggle('ms-mini');
      if(hidden)stopPreviewShare();
      fold.textContent=hidden?'Restore':'Minimize';
    });
    bar.replaceChildren(label);
    const frames=[];
    for(const view of views){
      const url=new URL(view.href,location.origin);
      if(url.origin!==location.origin)throw Error('Open this meeting in Briq to access the workspace.');
      let frame=chat?privateChat:view.pane&&[...body.children].find(f=>f.dataset.scoutView===view.name);
      if(!frame){
        frame=node('iframe','');frame.title=view.name+' in meeting';frame.referrerPolicy='no-referrer';
        if(view.pane)frame.dataset.scoutView=view.name;
        frame.src=url.href;body.append(frame);
        if(chat)privateChat=frame;
      }
      frame.style.order=String(frames.length);frames.push(frame);
    }
    for(const frame of [...body.children]){
      if(frame===privateChat)frame.hidden=!chat;
      else if(!frames.includes(frame))frame.remove();
    }
    body.dataset.count=String(frames.length);
    if(!chat){
      const present=button('Present…',async e=>{
        if(!trusted(e)||!active(p)||panel!==box||box.permission!==p)return;
        const stillAllowed=()=>panel===box&&box.permission===p&&active(p)&&!box.classList.contains('ms-mini');
        await toggleScreen('browser',stillAllowed,track=>{previewTrack=track;});
        present.textContent=sharing?'Stop presenting':'Present…';
      });
      present.classList.add('ms-present');
      present.title='Choose the tab, window or screen everyone in this meeting can see.';
      bar.append(present);
    }
    bar.append(fold,button('Close',closePanel));
    return frames[0];
  }
  function navigate(p,w){
    const controller=new AbortController(),{signal}=controller;
    const panes=()=>[...panel?.querySelectorAll('iframe[data-scout-view]')||[]].sort((a,b)=>a.style.order-b.style.order);
    const frame=name=>panes().find(f=>f.dataset.scoutView===name);
    const canRead=()=>!signal.aborted&&panel?.permission===p&&active(p)&&!sharing&&!panel.classList.contains('ms-mini');
    const visible=name=>canRead()&&!!frame(name);
    const views={get active(){return panes().map(f=>f.dataset.scoutView);},get displayed(){return this.active;},frame,visible,reveal:visible};
    const status=line=>{if(line&&canRead())notify(line);};
    const workflow=w.scoutMeetingNavigation({views,canRead,signal,status,point:async(el,validate)=>{
      validate();
      el.scrollIntoView({block:'nearest',inline:'nearest'});
      el.animate([{outline:'3px solid #6276ff'},{outline:'3px solid transparent'}],{duration:1400});
    }});
    const plan=workflow.plan(p.intent.command);
    if(!plan?.actions?.length||!plan.views.length||plan.views.length>4)
      throw Error('Name a view and a navigation step, or ask Scout privately for a workflow.');
    showPanel(p,w.scoutMeetingViews(p.intent.command,plan.views),false);
    navigation=controller;
    for(const f of panes()){
      const listen=()=>{
        for(const type of ['pointerdown','keydown','wheel'])
          f.contentDocument?.addEventListener(type,()=>controller.abort(),{capture:true,once:true,signal});
      };
      listen();f.addEventListener('load',listen,{once:true,signal});
    }
    dismiss();
    workflow.execute(plan,status);
  }
  async function openPrivateChat(p,image){
    const frame=showPanel(p,[{name:'Scout',href:'/chat/new'}],true);
    const until=Date.now()+20000;
    while(!frame.contentWindow?.prepareScoutMeetingTurn||frame.contentDocument?.readyState!=='complete'){
      if(Date.now()>until)throw Error('Open this meeting from your signed-in Briq workspace.');
      await new Promise(resolve=>setTimeout(resolve,100));unchanged(p);
    }
    const context=p.context.checked?meetingScoutContext()?.text:'';
    unchanged(p);
    const prompt=Array.isArray(image)?'Compare the first and second snapshots. Describe only visible changes. '+p.intent.prompt:p.intent.prompt;
    if(image||context||prompt)await frame.contentWindow.prepareScoutMeetingTurn({prompt,context,image});
    check(p);
    dismiss();
  }
  async function contact(p,w){
    const workspace=w.currentMessagesWorkspace(),media=p.intent.media||'video';
    const lookup=async()=>{
      const {rooms}=await w.collabRequest('inbox',{workspace},undefined,p.signal);
      unchanged(p);
      if(workspace!==w.currentMessagesWorkspace())throw Error('Workspace changed. Ask again.');
      const found=rooms.filter(r=>r.kind==='direct'&&same(r.name,p.intent.name));
      if(found.length!==1)throw Error('Choose a unique direct conversation in Messages. No invitation was sent.');
      return found[0];
    };
    const target=await lookup();
    review(p,'Invite '+target.name+'?', 'Send a '+media+' call invitation through Briq Messages to join this meeting.','Send invitation',async()=>{
      const current=await lookup();
      if(current.id!==target.id||JSON.stringify(current.members)!==JSON.stringify(target.members))
        throw Error('Recipient changed. Ask again.');
      await w.collabRequest('send',{workspace,room:target.id},{id:crypto.randomUUID(),call:{room,media}},p.signal);
      if(pending===p){dismiss();notify('Invitation sent to '+target.name+'.');}
    });
  }
  async function execute(p){
    const {kind,enabled,name}=p.intent;
    if(kind==='present'){
      dismiss();
      return stage.review({...p.intent,spoken:p.spoken});
    }
    if(kind==='chat'||kind==='vision'){
      const image=kind==='vision'?await snapshot(p):null;
      unchanged(p);return openPrivateChat(p,image);
    }
    if(privateKinds.includes(kind)){
      const w=await workspace();
      unchanged(p);
      if(kind==='navigate')return navigate(p,w);
      if(kind==='views'){
        showPanel(p,w.scoutMeetingViews(p.intent.command),false);
        dismiss();return;
      }
      if(kind==='call'||kind==='invite')return contact(p,w);
      const href=new URL(await w.scoutMeetingLobby(name,p.signal),location.origin);
      unchanged(p);
      if(href.origin!==location.origin||w.meetingRoomId(href.href.split('~')[0])===room)
        throw Error('Choose another Briq meeting.');
      return review(p,'Meeting lobby ready',name||'New meeting','Open lobby',()=>{
        const tab=window.open('about:blank','_blank');
        if(!tab)throw Error('Allow pop-ups to open the lobby.');
        tab.opener=null;tab.location.replace(href.href);dismiss();
      });
    }
    if(kind==='link'){dismiss();return addParticipants();}
    if(kind==='end'){dismiss();byId('end-meeting').click();return;}
    const allowed=()=>valid(p)&&!document.hidden;
    if(kind==='record'){
      if(byId('record').disabled||!!recording!==!!roomInfo.recording)throw Error('Use the recording control when available.');
      await toggleRecording(allowed);
    }else if(kind==='screen'){
      if(enabled&&panel&&!panel.classList.contains('ms-mini'))throw Error('Minimize private content or use Present in its preview.');
      await toggleScreen('browser',()=>valid(p));
    }else if(kind==='camera'||kind==='mic'){
      const device=kind==='camera'?'video':'audio';
      await toggleDevice(device,false,()=>allowed()&&!localTrack(device));
    }else if(p.targets.length){
      for(const target of p.targets){
        check(p);
        await request(kind==='muteAll'?'mute':kind,{id:target.id},p.owner);
      }
    }else if(['lock','waiting','transcribe'].includes(kind)){
      const action={lock:'lock',waiting:'waiting-room',transcribe:'transcribing'}[kind];
      const result=await request(action,{enabled},p.owner);
      if(session===p.owner&&result.room)roomControls(result.room);
    }
    if(pending===p)dismiss();
  }
  return {propose,sync,clear,dismiss};
}

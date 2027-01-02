if(document.documentElement.hasAttribute('data-scout-live'))window.scoutVoiceEnabled=true
window.installScoutVoice=function(launcher,showCallPage){
  const realtime=document.documentElement.hasAttribute('data-scout-live')
  launcher.id='scout-voice-launch'
  const icon=d=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>'
  const mic='M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v4 M9 22h6'
  const dialog=document.createElement('dialog')
  dialog.id='scout-voice'
  dialog.ariaLabel='Voice call with Scout'
  dialog.innerHTML=`<header><button class="voice-back" title="Back to workspace" aria-label="Back to workspace">${icon('M20 12H4m7-7-7 7 7 7')}</button><button class="voice-key" title="Type a message" aria-label="Type a message">${icon('M3 5h18v14H3z M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8')}</button>
    <button class="voice-restore" title="Restore window" aria-label="Restore Scout window">${icon(iconPaths.callScout)}</button><time>00:00</time></header>
    <div class="voice-stage"><div class="voice-glow"><i></i><i></i><i></i></div>
      <section class="voice-panel" hidden></section></div>
    <footer><div class="scout-worklog"></div><div class="voice-caption" aria-live="polite"></div><output></output>
    <div class="voice-queue" hidden></div>
    <form hidden><input placeholder="Talk to Scout…" aria-label="Message Scout" maxlength="64000" autocomplete="off"><button aria-label="Send">${icon('M12 20V4M5 11l7-7 7 7')}</button></form>
    <div class="voice-buttons"><button class="voice-mic"></button>
    <div class="voice-view">
      <button class="voice-full" title="Fullscreen" aria-label="Fullscreen"></button>
      <button class="voice-options" title="Fullscreen options" aria-label="Fullscreen options" aria-expanded="false" aria-controls="voice-views">${icon('M6 15l6-6 6 6')}</button>
      <div id="voice-views" hidden></div>
    </div>
    <button class="end-voice" aria-label="End call" title="End call">${icon(iconPaths.hangup)}</button></div></footer>`
  document.body.append(dialog)
  const el=s=>dialog.querySelector(s),form=el('form'),input=el('input'),mute=el('.voice-mic'),caption=el('.voice-caption')
  const layers=[...dialog.querySelectorAll('i')],reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const panel=el('.voice-panel'),queue=el('.voice-queue')
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>scoutMath.bindComposer(input),{once:true})
  else scoutMath.bindComposer(input)
  let active,preferTyping=false
  launcher.title='Call Scout · Shift-click to start muted with the keyboard'
  function setState(state,line){
    if(dialog.dataset.state!==state)dialog.dataset.state=state
    const hint=state==='Speaking'?(active.stream?'Speak to interrupt':'Tap to interrupt'):
      state==='Thinking' && active.stream?'Speak to steer':''
    const label=hint && !compactView()?state+' · '+hint:state
    if(el('output').textContent!==label)el('output').textContent=label
    if(line!==undefined){
      caption.replaceChildren(line ?? '')
      caption.classList.remove('scout-math-reply')
      caption.hidden=!line
      caption.scrollTop=0
    }
  }
  function keyboard(show){
    form.hidden=!show
    el('.voice-key').setAttribute('aria-expanded',String(show))
    if(show && dialog.open && dialog.dataset.view!=='Minimize')input.focus()
  }
  function animate(c){
    const samples=new Float32Array(512),start=performance.now()
    let power=0,glow=.1,seconds=-1
    function frame(now){
      if(c!==active)return
      const elapsed=(now-start)/1000
      if(Math.floor(elapsed)!==seconds){
        seconds=Math.floor(elapsed)
        el('time').textContent=[Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
      }
      const state=dialog.dataset.state
      const meter=state==='Speaking'?c.out:state==='Listening'?c.in:null
      let energy=0
      if(meter){
        meter.getFloatTimeDomainData(samples)
        for(const v of samples)energy+=v*v
      }
      const t=reduced.matches?0:elapsed
      power+=(Math.min(1,Math.sqrt(energy/samples.length)*7)-power)*.19
      const amp=reduced.matches?0:power
      const thinking=state==='Thinking',speaking=state==='Speaking'
      const base=({Connecting:.55,Listening:.87,Thinking:.77,Speaking:.85,Muted:.33,'Mic off':.42})[state]||.45
      glow+=(base-glow)*.09
      const pulse=Math.sin(t*(thinking?3:1.55))
      const size=.49+glow*.42+.04*pulse+amp*.24
      layers.forEach((layer,j)=>{
        const k=j-1
        layer.style.transform='scale('+(size*(1-.27*Math.abs(k)))+','+((size+amp*.1)*(1-.24*Math.abs(k)))+')'
        layer.style.opacity=(glow+amp*(speaking?.35:.23))*(k===0?.72:.31)
      })
      c.animation=requestAnimationFrame(frame)
    }
    c.animation=requestAnimationFrame(frame)
  }
  function listen(c,line,state=c.chat.status()){
    if(c!==active)return
    setState(c.recording?'Listening':c.pending?'Transcribing':c.player?'Speaking':
      c.speech?'Thinking':state.away?'Call paused':state.decision?'Review action':
      state.work?.pauseGate?'Paused':state.work?'Thinking':
      c.stream?'Listening':c.muted?'Muted':c.opening?'Connecting':'Mic off',line)
  }
  function release(c){
    c.micSession?.abort()
    for(const release of c.holds)release()
    c.holds.clear()
    c.recording=null
    c.pending=0
    c.inputs=Promise.resolve()
    c.capture?.port.postMessage(false)
    c.stream?.getTracks().forEach(track=>track.stop())
    c.source?.disconnect()
    c.stream=c.source=null
  }
  function updateMic(c){
    mute.title=mute.ariaLabel=c.stream||c.opening?'Mute':'Unmute'
    mute.setAttribute('aria-pressed',String(!(c.stream||c.opening)))
    mute.innerHTML=icon(mic+(c.stream||c.opening?'':' M3 3L21 21'))
  }
  async function connect(c){
    c.opening=true;c.muted=false
    const attempt=++c.attempt
    updateMic(c)
    listen(c)
    try{
      if(!c.capture){
        await c.module
        if(active!==c||attempt!==c.attempt)return
        c.capture=new AudioWorkletNode(c.ctx,'scout-capture')
        c.capture.connect(c.ctx.destination)
        c.capture.port.onmessage=({data})=>{
          if(c===active && c.stream)receive(c,data)
        }
      }
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
      if(active!==c||attempt!==c.attempt){stream.getTracks().forEach(t=>t.stop());return}
      c.stream=stream
      c.micSession=new AbortController()
      c.capture.port.postMessage(!c.outside)
      c.capture.port.postMessage({playback:!!c.player,earlyClip:true,live:realtime})
      stream.getAudioTracks()[0].onended=()=>{if(active===c&&c.stream===stream)micOff(c,'Microphone disconnected. Type or unmute to retry.')}
      c.source=c.ctx.createMediaStreamSource(stream)
      c.source.connect(c.in);c.source.connect(c.capture)
      c.opening=false
      listen(c)
    }catch{
      if(active===c&&attempt===c.attempt)micOff(c,'Microphone unavailable. Type below or unmute to retry.')
    }
  }
  function micOff(c,notice){
    c.attempt++;c.opening=false;c.muted=!notice;release(c);updateMic(c)
    listen(c,notice)
    if(notice)keyboard(true)
  }
  async function request(payload,signal){
    const url=window.synchronousStaticPreview?scoutEndpoint('voice'):'/api/scout-voice'
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
      signal:AbortSignal.any([signal,AbortSignal.timeout(35000)])})
    if(!response.ok)throw Error('Voice service unavailable')
    return response.json()
  }
  // Silence playback immediately on speech onset. Stopping the model, changing
  // its instructions and asking a new question are separate decisions.
  function interrupt(c){
    c.live?.stop()
    c.speech?.abort()
    c.speech=null
    c.playback=Promise.resolve()
    c.generation++
    if(c.player){
      c.player.stop()
      c.player=null
      c.capture?.port.postMessage({playback:false})
    }
  }
  function speak(c,text,answerText=false,lead,onStart){
    const generation=c.generation
    const current=()=>c===active && generation===c.generation
    c.playback=c.playback.then(async()=>{
      if(!current() || !text)return
      const controller=c.speech=new AbortController()
      let rest=text.trim()
      async function prepare(){
        if(!rest)return
        // Start with a short phrase and prepare the next clip during playback.
        const limit=rest===text?160:480
        const phrase=rest.slice(0,limit).match(/^(.{30,}?[.!?])\s/s)
        const space=rest.lastIndexOf(' ',limit)
        const cut=phrase && rest===text?phrase[1].length:rest.length<=limit?rest.length:space>limit/2?space:limit
        const remaining=rest
        const speak=rest.slice(0,cut)
        rest=rest.slice(cut).trimStart()
        // Keep only a few short clips in this call's memory. Repeating an
        // answer or resuming after an interruption can reuse decoded audio.
        const clips=c.spokenClips??=new Map()
        let buffer=answerText && clips.get(speak)
        if(!buffer){
          const {sound}=await request({speak},controller.signal)
          controller.signal.throwIfAborted()
          buffer=await c.ctx.decodeAudioData(Uint8Array.from(atob(sound),v=>v.charCodeAt(0)).buffer)
          controller.signal.throwIfAborted()
          if(buffer.duration<=16 && answerText){
            if(clips.size>=6)clips.delete(clips.keys().next().value)
            clips.set(speak,buffer)
          }
        }
        return {buffer,remaining}
      }
      try{
        listen(c)
        let audio=await prepare()
        while(current() && audio){
          const player=c.player=c.ctx.createBufferSource()
          if(answerText)c.unheard=audio.remaining
          player.buffer=audio.buffer
          player.connect(c.out)
          c.capture?.port.postMessage({playback:true})
          listen(c)
          const ended=new Promise(resolve=>{
            player.onended=()=>{player.disconnect();resolve()}
            const started=c.ctx.currentTime
            player.start()
            onStart?.(audio.buffer.duration,()=>c.ctx.currentTime-started)
            onStart=null
          })
          const remainder=rest
          // Handle rejection right away, but distinguish a failed prefetch
          // from the end of the answer. Keep the unplayed words for resume.
          const next=prepare().then(value=>({value}),error=>({error}))
          await ended
          if(!current())return
          c.player=null
          c.capture?.port.postMessage({playback:false})
          if(answerText)c.unheard=remainder
          const prepared=await next
          if(prepared.error)throw prepared.error
          audio=prepared.value
        }
      }catch{
        if(lead)lead.failed=true
        // Keep the response or approval visible if speech is unavailable.
        if(current()){
          if(answerText && c.unheard && c.stream)
            listen(c,'Playback paused. Say “keep reading” to resume.')
          else keyboard(true)
        }
      }finally{
        if(current()){
          c.speech=null
          listen(c)
        }
      }
    })
    return c.playback
  }
  function snapshot(c){
    const {work,decision,queue}=c.chat.status()
    // Never give an earlier utterance permission for an action which appeared
    // or changed while transcription was in flight.
    return {tabVersion:c.tabVersion,mail:c.live?.snapshot(),work,submission:work?.submission || work,queue:queue?.slice(),input:++c.input,
      decision:decision?.key===c.displayed?.key?c.displayed:null}
  }
  function submit(c,text,start){
    if(c!==active || c.outside || start.tabVersion!==c.tabVersion || !text)return
    if(start.decision && start.input!==c.input)return listen(c)
    if(!start.decision && !start.work && c.unheard &&
       /^(?:please )?(?:keep (?:talking|reading)|go on|resume (?:reading|speaking)|continue (?:reading|where you left off|from there))[.!]?$/i.test(text)){
      listen(c,c.last)
      speak(c,c.unheard,true)
      return
    }
    if(!start.decision && c.last && /^(?:repeat that|say (?:that|it) again|read (?:that|it) again)[.!]?$/i.test(text)){
      listen(c,c.last)
      speak(c,c.last,true)
      return
    }
    const afterSelection=valid=>{
      const current=()=>c===active && !c.outside && c.tabVersion===start.tabVersion && c.input===start.input && valid()
      if(current())submitToChat(c,text,start,current)
    }
    if(c.live?.route(text,start,afterSelection))return
    submitToChat(c,text,start)
  }
  function promptCaption(text){
    if(!text)return ''
    const caption=document.createElement('span')
    scoutMath.prompt(caption,text)
    return caption
  }
  function submitToChat(c,text,start,current){
    if(c.prepareChat){
      // Retain the original turn snapshot while the native tab starts.
      // A later approval must never be accepted by this earlier input.
      listen(c,promptCaption(text))
      c.prepareChat().then(ready=>{
        if(c!==active || c.outside || c.tabVersion!==start.tabVersion || (current && !current()))return
        if(!ready)return listen(c,'Couldn’t start that request. Please try again.')
        sendTurn(c,text,start)
      })
      return
    }
    sendTurn(c,text,start)
  }
  function sendTurn(c,text,start){
    const note=c.chat.send(text,start)
    if(!c.displayed && !note)hidePanel()
    listen(c,note==='Queued'?'':note || promptCaption(text))
    if(note && note!=='Queued' && !note.endsWith('…') && !c.recording && !c.pending){
      speak(c,note.startsWith('Say “approve')?'Please name the action on the card to confirm.':note)
    }
    refresh(c)
  }
  async function transcribe(data,signal){
    const bytes=new Uint8Array(data.audio.buffer)
    let raw=''
    for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
    const {text}=await request({audio:btoa(raw)},signal)
    return {text:text.trim(),overlap:data.overlap}
  }
  function combine(parts){
    const words=[]
    const clean=word=>word.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')
    for(const {text,overlap} of parts){
      const incoming=text.split(/\s+/)
      let skip=0
      if(overlap){
        for(let n=Math.min(6,incoming.length,words.length);n>0;n--){
          if(incoming.slice(0,n).every((word,i)=>clean(word) && clean(word)===clean(words.at(i-n)))){
            skip=n
            break
          }
        }
      }
      words.push(...incoming.slice(skip))
    }
    return words.join(' ')
  }
  function streamTurn(signal){
    const socket=new WebSocket(new URL('/api/scout-live',location.href).href.replace(/^http:/,'ws:'))
    const frames=[]
    let resolve,finished=false
    const result=new Promise(done=>{resolve=done})
    const abort=()=>finish()
    const timer=setTimeout(abort,135000)
    let finalTimer
    function finish(value){
      if(finished)return
      finished=true
      clearTimeout(timer)
      clearTimeout(finalTimer)
      signal.removeEventListener('abort',abort)
      frames.length=0
      socket.close()
      resolve(value)
    }
    function flush(){
      if(finished || socket.readyState!==WebSocket.OPEN)return
      while(frames.length)socket.send(frames.shift())
    }
    socket.onopen=flush
    socket.onmessage=event=>{
      try{
        const {text}=JSON.parse(event.data)
        finish(typeof text==='string' && text.trim()?{text}:null)
      }catch{finish()}
    }
    socket.onclose=socket.onerror=abort
    signal.addEventListener('abort',abort,{once:true})
    return {result,abort,write(value){
      if(finished)return
      // Bound queued audio in bytes so shorter frames retain the same
      // connection grace period. Never drop only part of an instruction.
      if(frames.reduce((n,x)=>n+(x.byteLength||0),0)+(value.byteLength||0)>320000 ||
         socket.bufferedAmount>640000)return abort()
      // Leave transport headroom beyond the server's 20s finalization
      // window. A lost socket must not hold every subsequent turn.
      if(value==='end'&&!finalTimer)finalTimer=setTimeout(abort,25000)
      frames.push(value)
      flush()
    }}
  }
  function receive(c,data){
    if(data.type==='start'){
      if(c.outside || c.chat.status().away)return
      interrupt(c)
      const start=snapshot(c)
      const unlock=c.chat.listen(start)
      if(unlock)c.holds.add(unlock)
      c.recording={start,parts:[],release(){
        if(unlock && c.holds.delete(unlock))unlock()
      }}
      if(realtime){
        try{c.recording.live=streamTurn(c.micSession.signal)}
        catch{c.recording.live={write(){},abort(){},result:Promise.resolve(null)}}
      }
      listen(c,'')
      return
    }
    const turn=c.recording
    if(!turn)return
    const {signal}=c.micSession
    if(turn.live){
      if(data.audio)turn.live.write(data.audio)
      if(data.type==='discard')turn.live.abort()
      if(data.type==='end'){
        turn.live.write('end')
        turn.parts.push(turn.live.result)
      }
    }else if(data.audio)turn.parts.push(transcribe(data,signal).catch(()=>null))
    if(data.type==='chunk')return
    c.recording=null
    if(data.type==='discard'){
      turn.release()
      return listen(c)
    }
    // Start uploads as clips arrive, but deliver complete utterances in order.
    c.pending++
    listen(c)
    c.inputs=c.inputs.then(async()=>{
      const parts=await Promise.all(turn.parts)
      if(signal.aborted || c!==active)return
      c.pending--
      // A non-speech marker is a missing segment, including when the
      // remaining segments alone would form an approval.
      if(!parts.length || parts.some(part=>!part?.text || /\[(?:blank[_ ]audio|silence|inaudible|no speech)\]/i.test(part.text))){
        listen(c,'I missed part of that. Could you repeat it?')
        return
      }
      const transcript=combine(parts)
      const clarification=scoutUtilities.voiceClarification(transcript)
      if(clarification)return listen(c,clarification)
      submit(c,transcript,{...turn.start,microphone:true})
    }).catch(()=>{
      if(!signal.aborted)listen(c,'I couldn’t process that. Please try again.')
    }).finally(turn.release)
  }
  let outputReady
  dialog.addEventListener('scout-output-shown',()=>outputReady?.())
  function hidePanel(){
    outputReady=null
    panel.hidden=true
    panel.classList.remove('voice-receipt')
    panel.replaceChildren()
  }
  function button(label,fn){
    const b=document.createElement('button')
    b.type='button'
    b.textContent=label
    b.onclick=fn
    return b
  }
  function showChat(c){
    setView('Minimize')
    dialog.setAttribute('data-call-chat','')
    c.chat.show()
    c.tab?.adopt()
  }
  function callCaption(text){
    // The voice caption is plain text, even when chat has a rich draft card.
    return text.replace(/^\s*\x60{3}draft\b[ \t]*\n?([\s\S]*?)(?:\x60{3}|(?![\s\S]))/gim,
      (_,body)=>body.replace(/^(?:to|cc|bcc|subject):[ \t]*$/gim,'').trim()).trim()
  }
  function answer(c,reply){
    if(c!==active)return
    const body=callCaption(reply.presentation?.speech || scoutInline.callText(reply))
    const {decision,parked,away}=c.chat.status()
    if(c.outside || c.recording || c.pending || (decision && !parked) || away){
      c.deferred.push(reply)
      return
    }
    // Restore the card quietly so its readout never interrupts the side answer.
    review(c,decision,true)
    const cited=scoutTimeline.sources([
      ...(Array.isArray(reply.worklog?.sources)?reply.worklog.sources:[]),
      ...(Array.isArray(reply.webCitations)?reply.webCitations:[])
    ])
    c.lastWorklog=cited.length?{...reply.worklog,sources:cited}:reply.worklog
    c.finishedWork=c.chat.status().work
    scoutTimeline.render(el('.scout-worklog'),decision?null:c.lastWorklog)
    const content=document.createElement('div')
    content.className='voice-content'
    if(!reply.presentation)c.chat.preview(content,reply,()=>setView('Miniplayer'),el('.scout-worklog'))
    const visual=!!content.childElementCount
    const rich=content.querySelector('.scout-rich-reply')
    let formattedCaption
    if(visual)panel.prepend(content)
    if(!decision && (visual || reply.deliveries?.length || reply.agentDelivery || reply.changes?.length || reply.webCitations?.length)){
      const actions=document.createElement('div')
      actions.className='voice-actions'
      actions.append(button('View in chat',()=>showChat(c)))
      panel.append(actions)
      // A result card must not cover the native screen it describes.
      if(c.live?.open){
        // Charts, linked files and receipts have their own controls. Keep
        // these usable, with a way back to the live screen in one click.
        const math=content.querySelector('.scout-math-reply')
        if(math || cited.length || content.querySelector('.attachment-group,.scout-file-card,.scout-data,.voice-sources')){
          const back=button('Back to screen',()=>{hidePanel();c.live.sync(c.chat.status())})
          actions.prepend(back)
          // A receipt can arrive before the saved file loads. Keep its
          // controls available unless the exact results are visible.
          if(!math && !reply.generatedMedia && !reply.deliveries?.length){
            outputReady=()=>{
              if(c!==active || !back.isConnected)return
              if(c.live.showing(reply)){
                outputReady=null
                back.remove()
                panel.classList.add('voice-receipt')
                c.live.sync(c.chat.status())
              }
            }
            outputReady()
          }
        }
        else {
          panel.classList.add('voice-receipt')
          // Receipts hide their body to leave the live panes usable. Move the
          // rendered answer into the caption unless a pane already shows it.
          if(rich && !c.live.showing(reply))formattedCaption=content
        }
      }
      panel.hidden=false
    }
    // The fallback text panel passes only its opening paragraph as speech.
    // Keep a result row available when the amount is only in the table.
    const table=reply.presentation?.panels?.every(p=>p.type==='text') &&
      /\|.+\r?\n\s*\|?\s*:?-+/.test(reply.text)
    const spoken=scoutMath.speech(table?scoutInline.callText(reply):body,{live:true}).replace(/(\x60{3}|~{3})[\s\S]*?\1/g,'')
      .replace(/^\s*\|.*\|\s*$/gm,'').replace(/!?\[([^\]]*)\]\([^)]+\)/g,'$1')
      .replace(/^\s*(?:#{1,6}|[-*+])\s+/gm,'').replace(/\s+/g,' ').trim() || 'Your result is ready.'
    let line=reply.webCitations?.length?spoken:scoutMath.answerText(body)
    if(!rich && !reply.webCitations?.length && /[*_\x60]|~~|\]\(https?:/.test(body) && !/^\s*(?:\x60{3}|~{3})draft\b/im.test(reply.text)){
      line=document.createElement('span')
      scoutMath.show(line,body)
    }
    listen(c,rich ? formattedCaption || '' : line)
    c.last=spoken
    if(!decision && c.live?.narrate?.(reply))return
    c.live?.rememberMail(spoken)
    if(reply.spokenLead?.text===spoken && !reply.spokenLead.failed)return
    c.unheard=spoken
    speak(c,spoken,true)
  }
  function review(c,d,quiet=false){
    c.displayed=d
    hidePanel()
    if(!d)return
    if(!quiet && dialog.dataset.view==='Miniplayer')setView('Window')
    c.unheard=''
    const title=document.createElement('strong'),detail=document.createElement('div')
    title.textContent=d.title || d.action
    detail.className='voice-detail'
    if(d.fields && d.ready){
      detail.classList.add('scout-review-with-draft','voice-content')
      const fields=d.fields.cloneNode(true)
      for(const control of fields.querySelectorAll('button'))control.disabled=true
      detail.append(fields)
    }else detail.textContent=d.detail
    const actions=document.createElement('div')
    actions.className='voice-actions'
    const decide=approve=>{
      c.input++
      interrupt(c)
      listen(c,c.chat.decide(d,approve))
      refresh(c)
    }
    const approve=button(d.action,()=>decide(true))
    approve.disabled=!d.ready || !!d.issue
    approve.className='voice-primary'
    actions.append(button('Cancel',()=>decide(false)),approve,button('View in chat',()=>showChat(c)))
    panel.append(title,detail,actions)
    panel.hidden=false
    if(quiet)return
    const confirm=/^Send (email|message)$/.test(d.action)?'Say “send it”, ask for a change, or say “cancel”.':'Say “approve this action” or “cancel”.'
    const hint=d.issue || (d.ready?confirm:'Waiting for the final version…')
    listen(c,hint)
    if(d.ready && !d.issue && !c.recording && !c.pending){
      interrupt(c)
      const readout=d.title==='Message draft'?d.detail.slice(d.detail.indexOf('\n')+1):d.detail
      speak(c,'Please review before I proceed. '+readout+'\n'+confirm)
    }
  }
  function refresh(c){
    if(c!==active || c.outside)return
    const state=c.chat.status()
    const {decision,queue:entries=[],work,away}=state
    if(c.deferred.length && !away && (!decision || state.parked) && !c.pending && !c.recording && !c.speech && !c.player){
      answer(c,c.deferred.shift())
    }
    const prev=c.displayed
    if(away && !c.away){
      interrupt(c)
      hidePanel()
      listen(c,'Return to the original chat to continue.')
    }
    c.away=away
    if(prev?.key!==decision?.key || prev?.version!==decision?.version || prev?.detail!==decision?.detail ||
      prev?.ready!==decision?.ready || prev?.issue!==decision?.issue || prev?.action!==decision?.action){
      if(prev)interrupt(c)
      review(c,decision,!!state.parked)
    }
    if(work && work!==c.finishedWork)c.lastWorklog=null
    const trace=work && work!==c.finishedWork ? (!work.run && work.timeline?.steps.length ? work.timeline : null) : c.lastWorklog
    scoutTimeline.render(el('.scout-worklog'),away||decision||c.recording||c.pending?null:trace)
    // Apply the new review visibility before an approved control is rechecked.
    c.live?.sync(state)
    const first=entries[0],steering=work?.directions?.has(first)
    const locked=!!(steering || work?.committing || work?.review || work?.run?.review || first?.upload || first?.inputError)
    if(c.queueWork!==work || c.first!==first || c.count!==entries.length || c.locked!==locked || c.steering!==steering){
      c.queueWork=work;c.first=first;c.count=entries.length;c.locked=locked;c.steering=steering
      queue.replaceChildren()
      queue.hidden=!first
      if(first){
        const prompt=document.createElement('span')
        prompt.textContent=(entries.length>1?entries.length+' queued':'Queued')+' · '+first.prompt
        const steer=button(steering?'Steering…':work?'Steer':'Run now',()=>c.chat.queueAction(first,true,work || null))
        steer.disabled=locked
        const remove=button('×',()=>c.chat.queueAction(first,false))
        remove.ariaLabel='Remove queued message'
        queue.append(prompt,steer,remove)
      }
    }
    listen(c,undefined,state)
  }
  const full=el('.voice-full'),options=el('.voice-options'),views=el('#voice-views')
  let ownsFullscreen=false
  const compactView=()=>dialog.dataset.view==='Miniplayer'||dialog.dataset.view==='Minimize'
  // Match Meetings: capture across iframe boundaries, paint one transform per
  // frame, then commit the drop once. Never resize or recreate the live panes.
  let drag,dragFrame=0,moved=false
  function paintDrag(){
    dragFrame=0
    dialog.style.transform='translate('+(drag.left-drag.box.left)+'px,'+(drag.top-drag.box.top)+'px)'
  }
  function moveDrag(e){
    if(!drag || drag.id!==e.pointerId)return
    const dx=e.clientX-drag.x,dy=e.clientY-drag.y
    if(!moved && Math.hypot(dx,dy)<4)return
    if(!moved){
      moved=true
      dialog.setAttribute('data-dragging','')
    }
    const {box,inset}=drag
    drag.left=Math.max(inset,Math.min(innerWidth-box.width-inset,box.left+dx))
    drag.top=Math.max(inset,Math.min(innerHeight-box.height-inset,box.top+dy))
    if(!dragFrame)dragFrame=requestAnimationFrame(paintDrag)
  }
  function stopDrag(e){
    if(!drag || (e && drag.id!==e.pointerId))return
    if(e?.type==='pointerup')moveDrag(e)
    if(moved){
      cancelAnimationFrame(dragFrame)
      dragFrame=0
      dialog.style.setProperty('--call-left',drag.left+'px')
      dialog.style.setProperty('--call-top',drag.top+'px')
      dialog.setAttribute('data-placed','')
      dialog.removeAttribute('data-dragging')
      dialog.style.transform=''
    }
    if(drag.handle.hasPointerCapture(drag.id))drag.handle.releasePointerCapture(drag.id)
    drag=null
  }
  dialog.addEventListener('pointerdown',e=>{
    if(e.button!==0 || !e.isPrimary || drag)return
    moved=false
    if(!compactView() || e.target.closest('button:not(.voice-restore),form,.voice-view,.scout-live,.voice-panel'))return
    const handle=e.target.closest('.voice-restore') || e.target
    drag={handle,id:e.pointerId,x:e.clientX,y:e.clientY,box:dialog.getBoundingClientRect(),
      inset:parseFloat(getComputedStyle(dialog).getPropertyValue('--inset'))}
    handle.setPointerCapture(e.pointerId)
  })
  dialog.addEventListener('pointermove',moveDrag)
  for(const event of ['pointerup','pointercancel','lostpointercapture'])dialog.addEventListener(event,stopDrag)
  dialog.addEventListener('click',e=>{
    // Dragging from the restore button or stage must not restore or interrupt the call.
    if(moved && e.detail){moved=false;e.preventDefault();e.stopPropagation()}
  },true)
  // A floating player can sit against any edge. Flip each menu below the
  // controls when necessary and keep it reachable in a short viewport.
  function fitMenu(){
    const menu=el('.voice-view :is(#voice-views,.live-picker):not([hidden])')
    if(!menu)return
    menu.style.translate=''
    if(!compactView())return
    const rect=menu.getBoundingClientRect(),anchor=options.getBoundingClientRect()
    const left=Math.max(8,Math.min(rect.left,innerWidth-rect.width-8))
    const top=rect.top>=8?rect.top:Math.max(8,Math.min(anchor.bottom+10,innerHeight-rect.height-8))
    menu.style.translate=(left-rect.left)+'px '+(top-rect.top)+'px'
  }
  el('.voice-view').addEventListener('focusin',fitMenu)
  window.addEventListener('resize',()=>{if(dialog.open && compactView()){stopDrag();fitMenu()}})
  function toggleViews(open){
    views.hidden=!open
    options.setAttribute('aria-expanded',String(open))
    if(open)views.querySelector('[aria-current=true]').focus()
  }
  function renderView(mode){
    stopDrag()
    dialog.dataset.view=mode
    const fullscreen=mode==='Fullscreen'
    // All call sizes use the same mounted workspace. The minimized bar
    // leaves the stage out of sight until the user restores the call.
    el('.voice-stage').inert=mode==='Minimize'
    active?.live?.resize()
    full.title=full.ariaLabel=fullscreen?'Exit fullscreen':'Fullscreen'
    full.innerHTML=icon(fullscreen?'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6':'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6')
    for(const item of views.children)item.setAttribute('aria-current',String(item.textContent===mode))
  }
  function exitFull(){
    if(ownsFullscreen && document.fullscreenElement)document.exitFullscreen().catch(()=>{})
    ownsFullscreen=false
  }
  function setView(mode,fileTransition=false){
    if(!fileTransition)active?.live?.exitFile?.()
    dialog.removeAttribute('data-call-chat')
    toggleViews(false)
    const modal=mode==='Fullscreen'
    if(mode!=='Fullscreen')exitFull()
    renderView(mode)
    if(dialog.open && dialog.matches(':modal')!==modal)dialog.close()
    if(!dialog.open){
      if(modal)dialog.showModal()
      else dialog.show()
    }
    if(mode==='Fullscreen' && !document.fullscreenElement && document.fullscreenEnabled){
      const call=active
      ownsFullscreen=true
      document.documentElement.requestFullscreen().catch(()=>{
        if(call===active && ownsFullscreen){ownsFullscreen=false;renderView('Window')}
      })
    }
    full.focus()
  }
  document.addEventListener('fullscreenchange',()=>{
    if(ownsFullscreen && !document.fullscreenElement){
      ownsFullscreen=false
      if(active){
        const origin=active.live?.exitFile?.()
        setView(origin==='Miniplayer'?origin:'Window',true)
      }
    }
  })
  for(const mode of ['Fullscreen','Window','Miniplayer','Minimize']){
    const item=document.createElement('button')
    item.textContent=mode
    item.onclick=()=>setView(mode)
    views.append(item)
  }
  full.onclick=()=>setView(dialog.dataset.view==='Fullscreen'?'Window':'Fullscreen')
  options.onclick=()=>toggleViews(views.hidden)
  el('.voice-restore').onclick=()=>setView('Window')
  el('.voice-back').onclick=()=>setView('Miniplayer')
  document.addEventListener('pointerdown',e=>{
    if(!views.hidden && !el('.voice-view').contains(e.target))toggleViews(false)
  },true)
  el('.voice-view').onfocusout=e=>{
    if(e.relatedTarget && !e.currentTarget.contains(e.relatedTarget))toggleViews(false)
  }
  function end(){
    const c=active
    if(!c)return
    stopDrag()
    preferTyping=c.muted && !form.hidden
    dialog.removeAttribute('data-placed')
    active=null;c.attempt++;cancelAnimationFrame(c.animation)
    clearInterval(c.refresh)
    scoutTimeline.render(el('.scout-worklog'),null)
    c.lifecycle.abort()
    interrupt(c);release(c);c.capture?.disconnect();c.ctx.close()
    hidePanel();queue.hidden=true;queue.replaceChildren()
    input.value='';caption.textContent=''
    toggleViews(false);exitFull();dialog.close()
    if(!c.outside)(launcher.hidden?launcher.parentElement.querySelector('[data-group="More"]'):launcher).focus()
  }
  launcher.onclick=event=>{
    if(active){
      active.tab?.restore()
      if(!active.outside)setView('Window')
      return
    }
    if(realtime && !window.confirm('Start a voice call? Detected speech goes to OpenAI for transcription and replies go to OpenAI for spoken playback. API charges may apply.'))return
    const ctx=new AudioContext({sampleRate:16000})
    const chatPane=scoutVisiblePanes().find(pane=>scoutIsChatPane(pane) && pane.scoutChatVisible?.())
    const lifecycle=new AbortController()
    const session=owner=>owner.createScoutVoiceSession(lifecycle.signal,reply=>answer(c,reply),(preview,live,prompt)=>{
      if(active===c && !c.outside && !c.pending && !c.recording && !c.displayed && !c.chat.status().away){
        preview=callCaption(preview)
        if(!preview || live?.guided)return
        if(live && !live.spokenLead && live.current() && !c.speech && !c.player &&
            !/https?:|[*#|_\\$]/.test(preview)){
          const text=scoutMath.speech(preview).replace(/\s+/g,' ').trim()
          const lead=live.spokenLead={text}
          c.unheard=text
          speak(c,text,true,lead)
        }
        listen(c,preview)
        scoutMath.show(caption,preview,undefined,{streaming:true,prompt})
      }
    })
    const c=active={ctx,chat:session(chatPane || window),lifecycle,attempt:0,in:ctx.createAnalyser(),out:ctx.createAnalyser(),
      holds:new Set(),deferred:[],pending:0,generation:0,input:0,inputs:Promise.resolve(),playback:Promise.resolve()}
    if(!chatPane && window.prepareScoutCallPane){
      let opening
      c.prepareChat=()=>opening ||= window.prepareScoutCallPane(lifecycle.signal).then(pane=>{
        if(!pane || c!==active)return false
        c.chat=session(pane)
        c.prepareChat=null
        return true
      }).catch(()=>false).finally(()=>{opening=null})
    }
    c.live=window.createScoutLiveMail?.({
      dialog,showReview:()=>setView('Window'),showFileMode:mode=>setView(mode,true),chat:{status:()=>c.chat.status(),mailAccess:()=>c.chat.mailAccess(),visualHistory:()=>c.chat.visualHistory()},signal:lifecycle.signal,reduced,hidePanel,
      stopSpeaking:()=>{interrupt(c);listen(c)},
      say:(line,onStart)=>{c.last=line;c.unheard='';listen(c,line);return speak(c,line,false,null,onStart)},
      status:line=>listen(c,line)
    })
    c.tabVersion=0
    c.tab=window.bindScoutCallTab?.(lifecycle.signal,visible=>{
      if(active!==c)return
      c.outside=!visible
      ++c.tabVersion
      if(c.stream)c.capture?.port.postMessage(visible)
      if(!visible){
        stopDrag()
        // Keep the session and its documents with the original tab. Never
        // route input or an in-flight transcript to the newly selected tab.
        interrupt(c)
        c.recording?.live?.abort()
        c.recording?.release()
        c.recording=null
        c.live?.suspend()
        toggleViews(false)
        exitFull()
        if(dialog.dataset.view==='Fullscreen')renderView('Window')
        dialog.close()
      }else{
        dialog.show()
        c.live?.resume()
        refresh(c)
      }
    },()=>{if(active===c)end()})
    scoutTimeline.render(el('.scout-worklog'),null)
    c.refresh=setInterval(()=>refresh(c),150)
    c.in.fftSize=c.out.fftSize=512
    c.out.connect(ctx.destination)
    ctx.resume()
    c.module=ctx.audioWorklet.addModule('/voice-capture.js')
    const typed=event.shiftKey || preferTyping
    setView('Window');keyboard(typed);animate(c)
    if(typed)micOff(c)
    else connect(c)
  }
  mute.onclick=()=>{
    if(active.stream||active.opening)micOff(active)
    else {preferTyping=false;connect(active)}
  }
  el('.voice-stage').onclick=e=>{
    if(active?.speech && !panel.contains(e.target) && !e.target.closest('.scout-live')){interrupt(active);listen(active)}
  }
  el('.voice-key').onclick=()=>keyboard(form.hidden)
  form.onsubmit=e=>{
    e.preventDefault()
    const text=input.value.trim()
    if(!text || !active)return
    input.value=''
    interrupt(active)
    submit(active,text,snapshot(active))
  }
  el('.end-voice').onclick=end
  // Native dialog cancellation (including Escape while leaving fullscreen)
  // must not hang up a call or discard a turn in flight.
  dialog.oncancel=e=>{
    e.preventDefault()
    if(!active || active.live?.restoreFile?.())return
    if(dialog.dataset.view==='Fullscreen')setView('Window')
    else if(!form.hidden)keyboard(false)
    else if(active.live?.guiding)interrupt(active)
  }
  dialog.addEventListener('close',()=>{
    if(active && !active.outside && !dialog.open && dialog.isConnected && !document.hidden)
      setView('Window')
  })
  dialog.addEventListener('keydown',e=>{
    e.stopPropagation()
    if(e.key==='Escape' && !views.hidden){
      e.preventDefault();toggleViews(false);options.focus()
    }
  })
  // Forward the actual activation (including keyboard modifiers) to the
  // existing call handler. Reopening a live call never starts a second one.
  const startCall=launcher.onclick
  launcher.onclick=event=>active ? startCall(event) : showCallPage(launcher,startCall)
  return {startCall,end}
}

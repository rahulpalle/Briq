window.installScoutVoice=function(logo){
  const launcher=document.createElement('button')
  launcher.id='scout-voice-launch'
  launcher.title=launcher.ariaLabel='Call Scout'
  logo.after(launcher)
  const icon=d=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+d+'"/></svg>'
  const mic='M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0z M5 10v1a7 7 0 0 0 14 0v-1 M12 18v4 M9 22h6'
  const dialog=document.createElement('dialog')
  dialog.id='scout-voice'
  dialog.ariaLabel='Voice call with Scout'
  dialog.innerHTML=`<header><button class="voice-back" title="Back to workspace" aria-label="Back to workspace">${icon('M20 12H4m7-7-7 7 7 7')}</button><button class="voice-key" title="Type a message" aria-label="Type a message">${icon('M3 5h18v14H3z M6 9h.1M10 9h.1M14 9h.1M18 9h.1M6 12h.1M10 12h.1M14 12h.1M18 12h.1M8 15h8')}</button>
    <button class="voice-chat" title="Show chat" aria-label="Show chat">${icon('M21 11a9 9 0 0 1-12 8.5L3 21l1.5-5.5A9 9 0 1 1 21 11Z')}</button>
    <button class="voice-restore" title="Restore window" aria-label="Restore Scout window"><span class="voice-orb" aria-hidden="true"></span></button><time>00:00</time></header>
    <div class="voice-stage"><div class="voice-glow"><i></i><i></i><i></i></div></div>
    <footer><div class="voice-caption" aria-live="polite"></div><output></output>
    <form hidden><input placeholder="Talk to Scout…" aria-label="Message Scout" maxlength="4000" autocomplete="off"><button aria-label="Send">${icon('M12 20V4M5 11l7-7 7 7')}</button></form>
    <div class="voice-buttons"><button class="voice-mic"></button>
    <div class="voice-view">
      <button class="voice-full" title="Fullscreen" aria-label="Fullscreen"></button>
      <button class="voice-options" title="Fullscreen options" aria-label="Fullscreen options" aria-expanded="false" aria-controls="voice-views">${icon('M6 15l6-6 6 6')}</button>
      <div id="voice-views" hidden></div>
    </div>
    <button class="end-voice" aria-label="End call" title="End call">${icon('M6 6l12 12M18 6L6 18')}</button></div></footer>`
  document.body.append(dialog)
  const el=s=>dialog.querySelector(s),form=el('form'),input=el('input'),mute=el('.voice-mic'),caption=el('.voice-caption')
  const layers=[...dialog.querySelectorAll('i')],reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let active
  function setState(state,line){
    dialog.dataset.state=state
    el('form button').disabled=state==='Thinking'||state==='Review in chat'
    el('output').textContent=state==='Speaking'?'Speaking · Tap to interrupt':state
    if(line!==undefined){caption.textContent=line;caption.hidden=!line;caption.scrollTop=0}
  }
  function keyboard(show){
    form.hidden=!show
    el('.voice-key').setAttribute('aria-expanded',String(show))
    if(show && dialog.matches(":modal"))input.focus()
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
  function listen(c,line){
    if(c!==active)return
    c.busy=false
    c.capture?.port.postMessage(!!c.stream)
    setState(c.stream?'Listening':c.muted?'Muted':c.opening?'Connecting':'Mic off',line)
  }
  function release(c){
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
    if(!c.busy)setState('Connecting','')
    try{
      if(!c.capture){
        await c.module
        if(active!==c||attempt!==c.attempt)return
        c.capture=new AudioWorkletNode(c.ctx,'scout-capture')
        c.capture.connect(c.ctx.destination)
        c.capture.port.onmessage=({data})=>{
          if(c!==active||c.busy||!c.stream)return
          const bytes=new Uint8Array(data.buffer)
          let raw=''
          for(let i=0;i<bytes.length;i+=8192)raw+=String.fromCharCode(...bytes.subarray(i,i+8192))
          turn(c,{audio:btoa(raw)})
        }
      }
      const stream=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true,noiseSuppression:true,autoGainControl:true}})
      if(active!==c||attempt!==c.attempt){stream.getTracks().forEach(t=>t.stop());return}
      c.stream=stream
      stream.getAudioTracks()[0].onended=()=>{if(active===c&&c.stream===stream)micOff(c,'Microphone disconnected. Type or unmute to retry.')}
      c.source=c.ctx.createMediaStreamSource(stream)
      c.source.connect(c.in);c.source.connect(c.capture)
      c.opening=false
      if(!c.busy)listen(c,'')
    }catch{
      if(active===c&&attempt===c.attempt)micOff(c,'Microphone unavailable. Type below or unmute to retry.')
    }
  }
  function micOff(c,notice){
    c.attempt++;c.opening=false;c.muted=!notice;release(c);updateMic(c)
    if(!c.busy)listen(c,notice||'')
    if(notice)keyboard(true)
  }
  async function request(payload,signal){
    const url=window.synchronousStaticPreview?scoutEndpoint('voice'):'/api/scout-voice'
    const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal})
    if(!response.ok)throw Error('Voice service unavailable')
    return response.json()
  }
  function interrupt(c){
    c.request?.abort();c.request=null
    if(c.player){c.player.stop();c.player=null}
  }
  async function turn(c,data){
    interrupt(c)
    c.busy=true
    c.capture?.port.postMessage(false)
    const controller=c.request=new AbortController(),signal=controller.signal
    const current=()=>active===c&&c.request===controller
    let answer=''
    setState('Thinking',data.text||'')
    try{
      const text=data.text||(await request(data,signal)).text
      if(!current())return
      if(!text)return listen(c,'')
      setState('Thinking',text)
      answer=await c.chat.send(text,signal,(thread,prompt)=>{
        if(!current())return
        setView('Minimize')
        setState('Review in chat','')
        window.showScoutReceipt(thread,prompt)
      })
      if(!current())return
      if(!answer)throw Error('Empty reply')
      answer=answer.replace(/\*\*([^*]+)\*\*/g,'$1')
      setState('Thinking',answer)
      // Keep structured results in the chat and split long speech at word boundaries.
      let rest=answer.replace(/```[\s\S]*?```/g,'See code in chat.').replace(/!?\[([^\]]*)\]\([^)]+\)/g,'$1').trim()
      while(rest && current()){
        const limit=window.synchronousStaticPreview?1200:700
        const space=rest.lastIndexOf(' ',limit)
        const cut=rest.length<=limit?rest.length:space>limit/2?space:limit
        const {sound}=await request({speak:rest.slice(0,cut)},signal)
        rest=rest.slice(cut).trimStart()
        if(!current())return
        const audio=await c.ctx.decodeAudioData(Uint8Array.from(atob(sound),v=>v.charCodeAt(0)).buffer)
        if(!current())return
        const player=c.player=c.ctx.createBufferSource()
        player.buffer=audio;player.connect(c.out)
        setState('Speaking')
        await new Promise(resolve=>{
          player.onended=()=>{player.disconnect();resolve()}
          player.start()
        })
        if(current())c.player=null
      }
      if(current())listen(c)
    }catch{
      if(current()){listen(c,answer||'I couldn’t answer. Please try again.');keyboard(true)}
    }
  }
  const full=el('.voice-full'),options=el('.voice-options'),views=el('#voice-views')
  let ownsFullscreen=false
  function toggleViews(open){
    views.hidden=!open
    options.setAttribute('aria-expanded',String(open))
    if(open)views.querySelector('[aria-current=true]').focus()
  }
  function renderView(mode){
    dialog.dataset.view=mode
    const fullscreen=mode==='Fullscreen'
    full.title=full.ariaLabel=fullscreen?'Exit fullscreen':'Fullscreen'
    full.innerHTML=icon(fullscreen?'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6':'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6')
    for(const item of views.children)item.setAttribute('aria-current',String(item.textContent===mode))
  }
  function exitFull(){
    if(ownsFullscreen && document.fullscreenElement)document.exitFullscreen().catch(()=>{})
    ownsFullscreen=false
  }
  function setView(mode){
    toggleViews(false)
    const compact=mode==='Miniplayer'||mode==='Minimize'
    if(mode!=='Fullscreen')exitFull()
    renderView(mode)
    if(dialog.open && dialog.matches(':modal')===compact)dialog.close()
    if(!dialog.open){
      if(compact)dialog.show()
      else dialog.showModal()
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
      if(active)renderView('Window')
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
    active=null;c.attempt++;cancelAnimationFrame(c.animation)
    interrupt(c);release(c);c.capture?.disconnect();c.ctx.close()
    input.value='';caption.textContent=''
    toggleViews(false);exitFull();dialog.close();launcher.focus()
  }
  launcher.onclick=()=>{
    if(active)return setView("Window")
    const ctx=new AudioContext({sampleRate:16000})
    const drawer=document.querySelector('#scout-chat-drawer:not([hidden])')
    const frame=document.querySelector('iframe.live-tab-body[data-nav-active]:not([hidden])')
    const pane=frame?.contentDocument?.defaultView
    const owner=drawer?.contentDocument?.defaultView || (pane?.isFullPageScout?.()?pane:window)
    const chat=owner.createScoutVoiceSession?.() || createScoutVoiceSession()
    const c=active={ctx,chat,attempt:0,in:ctx.createAnalyser(),out:ctx.createAnalyser()}
    c.in.fftSize=c.out.fftSize=512
    c.out.connect(ctx.destination)
    ctx.resume()
    c.module=ctx.audioWorklet.addModule('/voice-capture.js')
    keyboard(false);setView('Window');animate(c);connect(c)
  }
  mute.onclick=()=>{if(active.stream||active.opening)micOff(active);else connect(active)}
  el('.voice-stage').onclick=()=>{if(active?.player){interrupt(active);listen(active,'')}}
  el('.voice-chat').onclick=()=>{setView('Minimize');active.chat.show()}
  el('.voice-key').onclick=()=>keyboard(form.hidden)
  form.onsubmit=e=>{e.preventDefault();const text=input.value.trim();if(text&&active&&(!active.busy||active.player)){input.value='';turn(active,{text})}}
  el('.end-voice').onclick=end
  dialog.oncancel=e=>{e.preventDefault();end()}
  dialog.addEventListener('keydown',e=>{
    e.stopPropagation()
    if(e.key==='Escape' && !views.hidden){
      e.preventDefault();toggleViews(false);options.focus()
    }
  })
  window.addEventListener('pagehide',end)
}

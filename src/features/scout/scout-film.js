// Multi-scene export inside a call. Local clips never leave the browser.
// Narration is opt-in and uses the same voice endpoint as the call.
const scoutFilm=(()=>{
  function validate(raw,base){
    if(!Array.isArray(raw.scenes)||!raw.scenes.length||raw.scenes.length>12)return;
    const scenes=[];
    for(const {title,caption,seconds} of raw.scenes){
      if(typeof title!=='string'||!title.trim()||title.length>70||typeof caption!=='string'||caption.length>200||
         !Number.isInteger(seconds)||seconds<1||seconds>30)return;
      scenes.push({title,caption,seconds});
    }
    if(scenes.reduce((n,s)=>n+s.seconds,0)<=120)return {...base,scenes};
  }
  function render(root,p,host,state,{el,button,download,menu}){
    const scenes=state.scenes??=structuredClone(p.scenes);
    let active=state.active||0,preview,job,exportURL;
    const frame=el('canvas'),ctx=frame.getContext('2d'),player=el('video'),caption=el('textarea');
    frame.width=1280;frame.height=720;frame.ariaLabel='Scene preview';player.controls=true;player.playsInline=true;player.hidden=true;
    const head=el('input'),duration=el('input'),trim=el('input'),pick=el('input'),voice=el('input');
    head.ariaLabel='Scene heading';head.maxLength=70;caption.ariaLabel='Subtitle';caption.maxLength=200;
    duration.type=trim.type='number';duration.min=1;duration.max=30;duration.ariaLabel='Seconds';
    trim.min=0;trim.step=0.1;trim.ariaLabel='Clip start in seconds';
    pick.type='file';pick.hidden=true;pick.accept='video/mp4,video/webm';
    voice.type='checkbox';const consent=el('label','canvas-line');
    consent.append(voice,el('span','','Narrate · Send titles and subtitles to Scout voice on render'));
    const status=el('small'),tabs=el('div','canvas-line'),bar=el('div','canvas-line'),actions=el('div','canvas-line');
    const editor=el('fieldset'),url=()=>{if(exportURL)URL.revokeObjectURL(exportURL);exportURL=null;};
    function clear(){
      player.pause();player.removeAttribute('src');player.hidden=true;frame.hidden=false;
      url();save.disabled=true;
    }
    function release(media){
      if(!media)return;
      media.pause();URL.revokeObjectURL(media.src);media.removeAttribute('src');media.load();
    }
    function wrap(text,x,y,w,size,weight){
      ctx.fillStyle='#fff';ctx.font=weight+' '+size+'px sans-serif';
      let line='';
      for(const token of text.split(/(\s+)/)){
        if(ctx.measureText(line+token).width>w){ctx.fillText(line,x,y,w);line='';y+=size*1.2;}
        line+=token;
      }
      ctx.fillText(line,x,y,w);
    }
    function paint(s,i,t,media){
      ctx.fillStyle='#101413';ctx.fillRect(0,0,1280,720);
      if(media && media.readyState>=2){
        const scale=Math.min(1280/media.videoWidth,720/media.videoHeight);
        const w=media.videoWidth*scale,h=media.videoHeight*scale;
        ctx.drawImage(media,(1280-w)/2,(720-h)/2,w,h);
        ctx.fillStyle='#0009';ctx.fillRect(0,488,1280,232);
      }else{
        const gradient=ctx.createRadialGradient(1080-t*350,150,0,1080-t*350,150,680);
        gradient.addColorStop(0,['#36665e','#4d476b','#744431'][i%3]);gradient.addColorStop(1,'#101413');
        ctx.fillStyle=gradient;ctx.fillRect(0,0,1280,720);
        ctx.strokeStyle='#ffffff38';ctx.lineWidth=2;
        for(let j=0;j<9;j++){ctx.beginPath();ctx.ellipse(1010,240,130+j*36,105+j*19,t+j*.09,0,Math.PI*2);ctx.stroke();}
        wrap(s.title,72,243-16*t,1060,65,600);
      }
      wrap(s.caption,72,542,1136,34,400);
      ctx.fillStyle='#ffffffb0';ctx.fillRect(72,670,1136*(i+t)/scenes.length,4);
    }
    function decoded(m,event,signal){
      return new Promise((resolve,reject)=>{
        const finish=e=>{
          clearTimeout(timer);m.removeEventListener(event,finish);m.removeEventListener('error',finish);signal?.removeEventListener('abort',finish);
          if(e?.type===event)resolve();else reject(Error('The clip could not be decoded.'));
        };
        const timer=setTimeout(finish,8000);
        m.addEventListener(event,finish);m.addEventListener('error',finish);signal?.addEventListener('abort',finish);
      });
    }
    function load(s){
      const m=el('video');m.muted=true;m.playsInline=true;m.preload='auto';
      m.src=URL.createObjectURL(s.file);return m;
    }
    function show(i){
      state.active=active=i;
      release(preview);preview=null;clear();
      const s=scenes[i];
      tabs.replaceChildren(menu('Scene',scenes.map((v,n)=>(n+1)+' · '+v.title),i,show),
        button('Add scene',()=>{if(scenes.length<12){scenes.push({title:'New scene',caption:'',seconds:4});show(scenes.length-1);}}),
        button('Move earlier',()=>{if(i){scenes.splice(i,1);scenes.splice(i-1,0,s);show(i-1);}}),
        button('Remove',()=>{if(scenes.length>1){scenes.splice(i,1);show(Math.min(i,scenes.length-1));}}));
      tabs.children[1].disabled=scenes.length===12;
      tabs.children[2].disabled=i===0;
      tabs.children[3].disabled=scenes.length===1;
      trim.hidden=bar.children[4].hidden=bar.lastChild.hidden=!s.file;
      head.value=s.title;caption.value=s.caption;trim.value=s.start||0;duration.value=s.seconds;trim.disabled=!s.file;
      paint(s,i,0);
      if(s.file){
        const m=preview=load(s);
        m.onloadeddata=()=>{if(m===preview){m.currentTime=s.start||0;paint(s,i,0,m);}};
        m.onseeked=()=>{if(m===preview)paint(s,i,0,m);};
        m.onerror=()=>{if(m===preview)status.textContent='Choose a playable MP4 or WebM clip.';};
      }
      status.textContent=scenes.length+' scenes · '+scenes.reduce((n,v)=>n+v.seconds,0)+' seconds · '+(s.file?'Muted local clip':'Animated titles');
    }
    head.oninput=caption.oninput=()=>{
      const s=scenes[active];s.title=head.value;s.caption=caption.value;clear();paint(s,active,0,preview);
    };
    head.onchange=duration.onchange=trim.onchange=()=>{
      const s=scenes[active];
      if(duration.value&&duration.validity.valid)s.seconds=Number(duration.value);
      if(trim.value&&trim.validity.valid)s.start=Number(trim.value);
      show(active);
    };
    pick.onchange=()=>{const f=pick.files[0];if(f){scenes[active].file=f;scenes[active].start=0;show(active);pick.value='';}};
    const save=button('Download',()=>{const a=el('a');a.href=exportURL;a.download='Scout.'+state.ext;a.click();});
    const cancel=button('Cancel',()=>job?.abort());cancel.hidden=true;
    async function renderMovie(){
      if(job)return;
      const mime=['video/webm;codecs=vp8,opus','video/webm','video/mp4'].find(m=>window.MediaRecorder?.isTypeSupported(m));
      if(!mime||!frame.captureStream){status.textContent='Video export is unavailable in this browser.';return;}
      if(scenes.some(s=>!s.title.trim())||scenes.reduce((n,s)=>n+s.seconds,0)>120){
        status.textContent='Provide every title and keep the total at 120 seconds or less.';return;
      }
      const controller=job=new AbortController(),{signal}=controller;
      let stream,audio,recorder,raf;
      const clips=[],sounds=[],lengths=scenes.map(s=>s.seconds),chunks=[];
      clear();editor.disabled=true;cancel.hidden=false;render.disabled=true;
      const timer=setTimeout(()=>controller.abort(),300000);
      try{
        if(voice.checked){audio=new AudioContext();await audio.resume();}
        for(const [i,s] of scenes.entries()){
          signal.throwIfAborted();status.textContent='Preparing scene '+(i+1)+' of '+scenes.length;
          if(s.file){
            const m=clips[i]=load(s);
            await decoded(m,'loadeddata',signal);
            if(s.start){m.currentTime=s.start;await decoded(m,'seeked',signal);}
          }
          if(audio){
            const res=await fetch(window.synchronousStaticPreview?scoutEndpoint('voice'):'/api/scout-voice',{
              method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({speak:s.title+'. '+s.caption}),
              signal:AbortSignal.any([signal,AbortSignal.timeout(35000)])});
            if(!res.ok)throw Error('Narration is unavailable. Retry or render without narration.');
            const {sound}=await res.json();
            sounds[i]=await audio.decodeAudioData(Uint8Array.from(atob(sound),c=>c.charCodeAt(0)).buffer);
            lengths[i]=Math.max(s.seconds,sounds[i].duration+.2);
          }
          if(clips[i] && (s.start||0)+lengths[i]>clips[i].duration+.03)throw Error('Scene '+(i+1)+' exceeds the clip length. Reduce duration or adjust its start.');
        }
        if(lengths.reduce((a,b)=>a+b)>120)throw Error('Shorten narration to fit 120 seconds.');
        signal.throwIfAborted();
        stream=frame.captureStream(24);
        const dest=audio?.createMediaStreamDestination();
        if(dest)stream.addTrack(dest.stream.getAudioTracks()[0]);
        recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:3600000});
        recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
        recorder.onerror=()=>controller.abort();
        recorder.start();
        for(const [i,s] of scenes.entries()){
          signal.throwIfAborted();
          if(clips[i])await clips[i].play();
          if(audio){const src=audio.createBufferSource();src.buffer=sounds[i];src.connect(dest);src.start();}
          const start=performance.now();
          await new Promise((resolve,reject)=>{
            const abort=()=>reject(Error('Render stopped.'));
            signal.addEventListener('abort',abort,{once:true});
            const tick=()=>{
              if(signal.aborted)return abort();
              if(document.hidden||!root.isConnected||host.ownerDocument.defaultView?.frameElement?.hidden){
                reject(Error('Keep the video preview visible during export.'));return;
              }
              const t=Math.min(1,(performance.now()-start)/(lengths[i]*1000));
              paint(s,i,t,clips[i]);status.textContent='Rendering scene '+(i+1)+' · '+Math.round(t*100)+'%';
              if(t===1){signal.removeEventListener('abort',abort);resolve();}
              else raf=requestAnimationFrame(tick);
            };
            tick();
          });
          clips[i]?.pause();
        }
        await new Promise((resolve,reject)=>{
          recorder.onstop=resolve;signal.addEventListener('abort',()=>reject(Error('Cancelled')),{once:true});recorder.stop();
        });
        signal.throwIfAborted();
        const blob=new Blob(chunks,{type:recorder.mimeType});
        if(!blob.size)throw Error('Video export failed.');
        state.ext=mime.includes('mp4')?'mp4':'webm';
        player.src=exportURL=URL.createObjectURL(blob);player.hidden=false;frame.hidden=true;save.disabled=false;
        status.textContent='Ready · 720p · '+(audio?'Narrated':'Silent');
      }catch(e){status.textContent=signal.aborted?'Render cancelled.':e.message;}
      finally{
        clearTimeout(timer);cancelAnimationFrame(raf);
        if(recorder?.state==='recording')recorder.stop();
        for(const m of clips)release(m);
        stream?.getTracks().forEach(t=>t.stop());audio?.close();
        job=null;editor.disabled=false;cancel.hidden=true;render.disabled=false;
      }
    }
    const render=button('Render video',renderMovie,'canvas-cta');
    bar.append(el('span','','Seconds'),duration,button('Choose clip',()=>pick.click()),pick,el('span','','Start'),trim,
      button('Use titles',()=>{delete scenes[active].file;scenes[active].start=0;show(active);}));
    head.type='text';
    const field=(name,input)=>{
      const group=el('div','canvas-scene-field');group.append(el('small','',name),input);return group;
    };
    actions.append(render,save,cancel);
    editor.append(tabs,field('Scene heading',head),field('Subtitle',caption),bar,consent);
    const stage=el('div','canvas-film-stage'),controls=el('div','canvas-film-controls');
    stage.append(frame,player);
    controls.append(editor,actions,status);root.append(stage,controls);show(active);
    host.scoutContext=()=>({scene:active+1,scenes:scenes.length});
    host.scoutCommand=cmd=>{
      const n=Number(/^(?:show|preview|go to) scene (\d+)$/.exec(cmd)?.[1]);
      if(!job && scenes[n-1])return ()=>{show(n-1);return '';};
    };
    return ()=>{job?.abort();release(preview);clear();};
  }
  return {validate,render};
})();

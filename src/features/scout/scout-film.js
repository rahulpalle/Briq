// Multi-scene export inside a call. Local clips never leave the browser.
// Narration is opt-in and uses the same voice endpoint as the call.
const scoutFilm=(()=>{
  function validate(raw,base,validShape){
    if(!Array.isArray(raw.scenes)||!raw.scenes.length||raw.scenes.length>12)return;
    const scenes=[];
    for(const {title,caption,seconds,shapes,illustration} of raw.scenes){
      if(typeof title!=='string'||!title.trim()||title.length>70||typeof caption!=='string'||caption.length>200||
         !Number.isInteger(seconds)||seconds<1||seconds>30)return;
      const scene={title,caption,seconds};
      if(Array.isArray(shapes)&&shapes.length>0&&shapes.length<=40&&validShape&&shapes.every(validShape)){
        scene.shapes=shapes.map(s=>s.slice(0,s[0]==='text'||s[0]==='circle'?4:5));
      }else if(illustration==='light'||illustration==='shadow')scene.illustration=illustration;
      scenes.push(scene);
    }
    if(scenes.reduce((n,s)=>n+s.seconds,0)<=120)return {...base,scenes};
  }
  // The preview and the encoded movie use the same scene renderer.
  function drawLesson(c,t,shadow){
    c.save();
    const sweep=Math.sin(t*Math.PI/2),x=930,y=351,r=168;
    const hx=x-90+40*sweep,hy=y-91-14*sweep;
    const glow=c.createRadialGradient(808,243,10,876,348,500);
    glow.addColorStop(0,'#a27e51');glow.addColorStop(1,'#181817');
    c.fillStyle=glow;c.fillRect(0,0,1280,720);
    const floor=c.createLinearGradient(0,450,0,720);
    floor.addColorStop(0,'#b59a69');floor.addColorStop(1,'#413b30');
    c.fillStyle=floor;c.fillRect(0,450,1280,270);
    c.strokeStyle='#ffebc133';c.lineWidth=1.5;
    c.beginPath();
    for(let j=-12;j<10;j++){c.moveTo(930+j*53,450);c.lineTo(930+j*185,720);}
    for(const h of [468,495,536,605,714]){c.moveTo(0,h);c.lineTo(1280,h);}
    c.stroke();
    const fade=c.createLinearGradient(180,0,975,0);
    fade.addColorStop(0,'#181817');fade.addColorStop(.44,'#181817ed');fade.addColorStop(1,'#18181700');
    c.fillStyle=fade;c.fillRect(0,0,1280,720);
    const oval=(a,b,w,h,fill)=>{
      c.beginPath();c.ellipse(a,b,w,h,0,0,Math.PI*2);c.fillStyle=fill;c.fill();
    };
    const extent=191-sweep*34;
    c.shadowColor='#100d0be0';c.shadowBlur=19;
    oval(x+extent-45,517,extent,34,'#1e1c19ce');oval(x,519,102,16,'#0d0c0b');
    c.shadowBlur=0;
    const sphere=c.createRadialGradient(hx,hy,1,x-25,y-31,213);
    for(const [pos,color] of [[0,'#fffef6'],[.16,'#fff5d7'],[.52,'#d4b686'],[.76,'#6a5844'],[.89,'#392f26'],[1,'#6d5a43']])sphere.addColorStop(pos,color);
    oval(x,y,r,r,sphere);
    // Draw a visible connection between the light source, the highlight
    // on the sphere, and the shadow on the ground.
    c.lineWidth=2;c.strokeStyle='#fff1c68c';
    for(const shift of [-38,0,38]){
      const bx=hx-44+shift,by=hy-83-shift*.54;
      c.beginPath();c.moveTo(bx-84+40*sweep,by-142);c.lineTo(bx,by);
      c.lineTo(bx-12,by-7);c.moveTo(bx,by);c.lineTo(bx+1,by-14);c.stroke();
    }
    const a=shadow?x+extent+27:hx,b=shadow?515:hy;
    c.lineWidth=3;c.strokeStyle=shadow?'#fff1c6':'#6b512e';
    c.beginPath();c.arc(a,b,12,0,2*Math.PI);c.stroke();
    c.lineWidth=2;c.strokeStyle='#ffe6ac';
    c.beginPath();c.moveTo(a+10,b+(shadow?10:-10));c.lineTo(shadow?1160:1009,shadow?606:128);
    c.lineTo(shadow?1084:1090,shadow?606:128);c.stroke();
    c.font='500 25px Inter, sans-serif';c.fillStyle='#fff2d2';
    c.fillText(shadow?'Cast shadow':'Highlight',shadow?916:1102,shadow?614:136);
    c.restore();
  }
  function drawDiagram(c,shapes,t){
    c.save();c.translate(96,134);c.scale(1.7,1.7);
    c.strokeStyle='#8ad3c2';c.lineWidth=1.8;c.lineCap='round';c.lineJoin='round';
    c.font='500 16px Inter, sans-serif';c.textAlign='center';c.textBaseline='middle';
    shapes.forEach(([kind,x,y,a,b],i)=>{
      c.globalAlpha=Math.min(1,Math.max(0,(t*3-i/shapes.length)*2+.4));
      c.beginPath();
      if(kind==='text'){c.fillStyle='#f9fafb';c.fillText(a,x,y,Math.max(1,2*Math.min(x+48,688-x)));return;}
      if(kind==='circle'||kind==='box'){
        if(kind==='circle')c.arc(x,y,a,0,Math.PI*2);else c.roundRect(x,y,a,b,10);
        c.fillStyle='#203937';c.fill();
      }else{
        c.moveTo(x,y);c.lineTo(a,b);
        if(kind==='arrow'){
          const angle=Math.atan2(b-y,a-x);
          for(const d of [-.48,.48]){c.moveTo(a,b);c.lineTo(a-11*Math.cos(angle+d),b-11*Math.sin(angle+d));}
        }
      }
      c.stroke();
    });
    c.restore();
  }
  function render(root,p,host,state,{el,button,menu,tool}){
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
    const status=el('small'),tabs=el('div','canvas-line film-tabs'),bar=el('div','canvas-line film-timing'),actions=el('div','canvas-line film-actions');
    const timeline=el('nav','film-timeline'),scrub=el('input'),time=el('small'),transport=el('div','film-transport');
    timeline.ariaLabel='Scenes';status.role='status';
    const output=button('Watch export',()=>{player.hidden=false;frame.hidden=true;transport.hidden=true;
      player.play().catch(()=>{});syncTimeline();});
    output.hidden=true;
    scrub.type='range';scrub.min=0;scrub.max=1000;scrub.value=0;scrub.ariaLabel='Preview scene';
    transport.append(scrub,time);
    function seek(t){
      scrub.value=Math.round(t*1000);scrub.style.setProperty('--level',100*t+'%');
      const s=scenes[active];
      time.textContent=(t*s.seconds).toFixed(1)+' / '+s.seconds+' s';
      if(preview&&preview.readyState>=1)preview.currentTime=(s.start||0)+t*s.seconds;
      else paint(s,active,t);
    }
    scrub.oninput=()=>seek(scrub.valueAsNumber/1000);
    function syncTimeline(){
      timeline.replaceChildren();
      scenes.forEach((s,i)=>{
        const scene=button('',()=>show(i,true));
        scene.ariaPressed=player.hidden&&active===i;
        scene.append(el('small','',String(i+1).padStart(2,'0')),el('span','',s.title),el('small','',s.seconds+'s'));
        timeline.append(scene);
      });
      const selected=timeline.querySelector('[aria-pressed=true]');
      if(selected)timeline.scrollLeft=selected.offsetLeft-(timeline.clientWidth-selected.offsetWidth)/2;
    }
    const editor=el('fieldset'),url=()=>{if(exportURL)URL.revokeObjectURL(exportURL);exportURL=null;};
    function clear(){
      player.pause();player.removeAttribute('src');player.hidden=true;frame.hidden=false;
      url();save.disabled=true;output.hidden=true;transport.hidden=false;
      status.textContent=scenes.length+(scenes.length===1?' scene':' scenes')+' · '+scenes.reduce((n,v)=>n+v.seconds,0)+' s · '+
        (scenes[active].file?'Muted local clip':'720p');
    }
    function release(media){
      if(!media)return;
      media.pause();URL.revokeObjectURL(media.src);media.removeAttribute('src');media.load();
    }
    function wrap(text,x,y,w,size,weight,maxHeight){
      let lines;
      do{
        ctx.font=weight+' '+size+'px Inter, sans-serif';
        lines=[''];
        for(const token of text.split(/\s+/)){
          const last=lines.at(-1);
          if(last && ctx.measureText(last+' '+token).width>w)lines.push(token);
          else lines[lines.length-1]=last?last+' '+token:token;
        }
        if(lines.length*size*1.24<=maxHeight||size<=16)break;
        size-=2;
      }while(true);
      ctx.textBaseline='top';
      for(const line of lines){ctx.fillText(line,x,y,w);y+=size*1.24;}
      return y;
    }
    function paint(s,i,t,media){
      ctx.save();
      ctx.fillStyle='#101413';ctx.fillRect(0,0,1280,720);
      const ink='#faf9f5',muted='#dddcd6';
      const subject=s.title+' '+s.caption;
      const light=s.illustration||(/\b(?:cast shadow|lightest area|highlight in your sketch|shading a sphere|light and shadow)\b/i.test(subject+' '+p.title)?
        (/\bshadow\b/i.test(subject)?'shadow':'light'):null);
      if(media && media.readyState>=2){
        const scale=Math.min(1280/media.videoWidth,720/media.videoHeight);
        const w=media.videoWidth*scale,h=media.videoHeight*scale;
        ctx.drawImage(media,(1280-w)/2,(720-h)/2,w,h);
        if(s.caption.trim()){
          const shade=ctx.createLinearGradient(0,390,0,720);
          shade.addColorStop(0,'#0000');shade.addColorStop(1,'#000e');
          ctx.fillStyle=shade;ctx.fillRect(0,390,1280,330);
          ctx.fillStyle=ink;wrap(s.caption,70,510,1136,34,500,146);
        }
      }else if(s.shapes){
        drawDiagram(ctx,s.shapes,t);
        ctx.fillStyle=ink;wrap(s.title,72,30,1136,46,600,95);
        ctx.fillStyle=muted;wrap(s.caption,72,571,1136,30,400,116);
      }else{
        if(light)drawLesson(ctx,t,light==='shadow');
        else{
          const gradient=ctx.createLinearGradient(0,0,1260,620);
          gradient.addColorStop(0,'#121718');gradient.addColorStop(1,['#224740','#302c47','#563526'][i%3]);
          ctx.fillStyle=gradient;ctx.fillRect(0,0,1280,720);
          ctx.font='600 460px Inter, sans-serif';ctx.fillStyle='#ffffff11';
          ctx.textAlign='right';ctx.fillText(String(i+1).padStart(2,'0'),1260,613-24*t);ctx.textAlign='left';
        }
        ctx.fillStyle=light?'#ffdc96':'#ffffffb8';
        const w=light?596:954;
        wrap(String(i+1).padStart(2,'0')+'   /   '+String(scenes.length).padStart(2,'0')+
          (p.title&&p.title!==s.title?'      '+p.title:''),72,81,w,25,500,85);
        ctx.fillStyle=ink;
        const end=wrap(s.title,72,211-10*t,w,light?72:76,600,220);
        ctx.fillStyle=muted;wrap(s.caption,74,end+21,w,34,400,196);
      }
      ctx.restore();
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
    function show(i,keepExport=false){
      if(job)return;
      state.active=active=i;
      release(preview);preview=null;
      if(!keepExport||!exportURL)clear();
      else{player.pause();player.hidden=true;frame.hidden=false;transport.hidden=false;}
      const s=scenes[i];
      tabs.replaceChildren(menu('Scene',scenes.map((v,n)=>'Scene '+(n+1)+' of '+scenes.length+' · '+v.title),i,n=>show(n,true)),
        tool(button('',()=>{if(scenes.length<12){scenes.push({title:'New scene',caption:'',seconds:4});show(scenes.length-1);}}),'Add scene','M12 4v16M4 12h16'),
        tool(button('',()=>{if(i){scenes.splice(i,1);scenes.splice(i-1,0,s);show(i-1);}}),'Move earlier','M20 12H4m7-7-7 7 7 7'),
        tool(button('',()=>{if(scenes.length>1){scenes.splice(i,1);show(Math.min(i,scenes.length-1));}}),'Remove','M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7'));
      tabs.children[1].disabled=scenes.length===12;
      tabs.children[2].disabled=i===0;
      tabs.children[3].disabled=scenes.length===1;
      trim.hidden=bar.children[4].hidden=bar.lastChild.hidden=!s.file;
      head.value=s.title;caption.value=s.caption;trim.value=s.start||0;duration.value=s.seconds;trim.disabled=!s.file;
      syncTimeline();seek(s.shapes?1:0);
      if(s.file){
        const m=preview=load(s);
        m.onloadeddata=()=>{if(m===preview){m.currentTime=s.start||0;paint(s,i,0,m);}};
        m.onseeked=()=>{if(m===preview&&!job)paint(s,i,0,m);};
        m.onerror=()=>{if(m===preview)status.textContent='Choose a playable MP4 or WebM clip.';};
      }
    }
    head.oninput=caption.oninput=()=>{
      const s=scenes[active];s.title=head.value;s.caption=caption.value;clear();syncTimeline();paint(s,active,+scrub.value/1000,preview);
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
      clear();editor.disabled=true;cancel.hidden=false;render.disabled=true;timeline.inert=true;transport.hidden=true;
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
        player.src=exportURL=URL.createObjectURL(blob);player.hidden=false;frame.hidden=true;save.disabled=false;output.hidden=false;
        syncTimeline();
        status.textContent='Ready · 720p · '+(audio?'Narrated':'Silent');
      }catch(e){status.textContent=signal.aborted?'Render cancelled.':e.message;}
      finally{
        clearTimeout(timer);cancelAnimationFrame(raf);
        if(recorder?.state==='recording')recorder.stop();
        for(const m of clips)release(m);
        stream?.getTracks().forEach(t=>t.stop());audio?.close();
        job=null;editor.disabled=false;cancel.hidden=true;render.disabled=false;timeline.inert=false;
        if(player.hidden){transport.hidden=false;paint(scenes[active],active,+scrub.value/1000,preview);}
      }
    }
    const render=button('Render video',renderMovie,'canvas-cta');
    bar.append(el('span','','Seconds'),duration,button('Choose clip',()=>pick.click()),pick,el('span','','Start'),trim,
      button('Use titles',()=>{delete scenes[active].file;scenes[active].start=0;show(active);}));
    head.type='text';
    const field=(name,input)=>{
      const group=el('div','canvas-scene-field');group.append(el('small','',name),input);return group;
    };
    actions.append(render,save,cancel,output);
    editor.append(tabs,field('Scene heading',head),field('Subtitle',caption),bar,consent);
    const stage=el('div','canvas-film-stage'),controls=el('div','canvas-film-controls');
    stage.append(frame,player,transport,timeline);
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

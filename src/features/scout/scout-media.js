// Render original graphics locally. A connected model can describe more scenes
// using constrained coordinates and colors. Never run generated code or load URLs.
const scoutMedia=(()=>{
  const palettes={
    blue:['#091536','#245dde','#7fddff','#e7f9ff'],
    purple:['#190e36','#7443c4','#fa9bb7','#fff0c4'],
    green:['#072f30','#0b806e','#79dec0','#fbffc8'],
    orange:['#391538','#cf5261','#ffaf61','#fff1ac']
  };
  function intent(prompt){
    if(prompt.length>1500)return;
    const realistic=prompt.match(/^(?:(?:please|(?:can|could|would) you) )*(?:generate|create|make|draw|render|design)(?: me)? (?:an? )?(?:(\d+)[ -]?(?:seconds?|secs?|s) )?(?:photorealistic|photo-realistic|cinematic|realistic) (image|video|picture|photo|clip)\b(.+)$/i);
    if(realistic && !/\b(?:then|and (?:send|share|save|email|post|create|make|upload)|unless|if)\b/i.test(realistic[3]))
      return {prompt,provider:true,video:/video|clip/i.test(realistic[2]),seconds:Number(realistic[1] || 0)};
    const match=prompt.match(/^(?:(?:please|(?:can|could|would) you) )*(?:generate|create|make|draw|render|design)(?: me)? (?:an? )?(?:(\d+)[ -]?(?:seconds?|secs?|s) )?(?:(blue|green|purple|orange) )?(?:animated )?(image|illustration|picture|poster|video(?: intro)?|animation|title card|motion graphic|intro clip)\b(.*)$/i);
    if(!match)return;
    const [,length,color,kind,subject]=match;
    const video=/video|animation|motion|clip/i.test(kind);
    const suffix=subject.trim().replace(/[.!?]$/,'');
    if(/\b(?:then|and (?:send|share|save|email|post|create|make|upload)|instead|unless|if)\b/i.test(suffix))return;
    const title=suffix.match(/^(?:titled|called|saying|that says|with the text|reading)\s+["“]?([^"”\n]{1,80}?)["”]?$/i)?.[1];
    const landscape=/^(?:of |showing )?(?:an? )?(?:mountains?|mountain (?:range|landscape|sunrise)|sunrise over (?:the )?mountains)$/i.test(suffix);
    return {prompt,title,landscape,video,seconds:length?Number(length):4,palette:palettes[color?.toLowerCase()] || palettes.blue};
  }
  function drawLandscape(ctx,s,t){
    const [ink,deep,bright,light]=s.palette;
    const gradient=ctx.createLinearGradient(0,0,0,700);
    [ink,deep,bright].forEach((color,i)=>gradient.addColorStop(i/2,color));
    ctx.fillStyle=gradient;ctx.fillRect(0,0,1280,720);
    ctx.fillStyle=light;
    for(let i=1;i<=74;i++){
      ctx.globalAlpha=.45+.35*Math.cos(i+t*6);
      ctx.beginPath();ctx.arc(i*223%1280,(i*i*19)%360,1+i%3*.35,0,2*Math.PI);ctx.fill();
    }
    ctx.globalAlpha=1;
    const cy=420-170*t;
    ctx.save();
    ctx.shadowColor=bright;ctx.shadowBlur=65;
    ctx.beginPath();ctx.arc(982,cy,108,0,2*Math.PI);ctx.fill();ctx.restore();
    for(let i=0;i<3;i++){
      ctx.fillStyle=[deep,ink,ink][i];
      ctx.globalAlpha=[.75,.65,1][i];
      ctx.beginPath();ctx.moveTo(0,720);
      for(let j=-1;j<14;j++){
        const x=j*115-50*t*(i+1);
        const y=480+80*i+65*Math.sin(j*2+i*5)-30*Math.cos(j*3+i);
        ctx.lineTo(x,y);
      }
      ctx.lineTo(1280,720);ctx.closePath();ctx.fill();
    }
    ctx.globalAlpha=1;
    if(s.title){
      ctx.fillStyle='#fff';
      let size=94;
      do{ctx.font='bold '+size--+'px sans-serif';}while(size>16&&ctx.measureText(s.title).width>790);
      ctx.fillText(s.title,72,306+42*(1-t),790);
    }
  }

  async function scene(s,model,signal){
    if(s.title || s.landscape)return (ctx,t)=>drawLandscape(ctx,s,t);
    if(model==='local')throw Error('I can make a mountain landscape or a title graphic here. Try “Create a blue video intro titled Launch Day”. For other illustrations, choose a connected model.');
    const instruction='Design a distinctive, original flat vector illustration for the brief below. Return only JSON shaped like {"name":"Short title","background":"#ffffff","layers":[{"shape":"circle","color":"#001122","x":200,"y":100,"r":40,"dx":60,"dy":0}]}. Canvas 1280 by 720. Use 5–40 ordered layers of circle (x,y,r), rect (x,y,w,h), polygon (points array of [x,y] pairs), or text (x,y,size,text). Colors are six-digit hex. '+(s.video?'Animate using dx,dy pixel offsets over the clip.':'Use static layers.')+'\nBrief:\n';
    const response=await fetch(scoutEndpoint(),{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({model,sharedReply:true,suiteAgent:false,allowActions:false,allowRead:false,allowFileEdit:false,
        messages:[{role:'user',content:instruction+s.prompt}],context:'',connectedApps:[]}),
      signal:AbortSignal.any([signal,AbortSignal.timeout(60000)])});
    const result=await response.json();
    if(!response.ok)throw Error(result.error || 'Could not design this scene.');
    const invalid=()=>{throw Error('I couldn’t render that design. Try a simpler illustration or a titled intro.');};
    let data;
    try{data=JSON.parse(result.text.trim().replace(/^\x60{3}(?:json)?\s*/i,'').replace(/\s*\x60{3}$/,''));}catch{invalid();}
    const color=v=>typeof v==='string' && /^#[0-9a-f]{6}$/i.test(v);
    const number=n=>Number.isFinite(n)&&Math.abs(n)<=4000;
    if(!color(data?.background)||!Array.isArray(data.layers)||!data.layers.length||data.layers.length>64)invalid();
    let visible=false,moving=false;
    for(const layer of data.layers){
      if(!layer || !color(layer.color) || !number(layer.dx??0) || !number(layer.dy??0))invalid();
      if(layer.color.toLowerCase()!==data.background.toLowerCase())visible=true;
      if(layer.dx||layer.dy)moving=true;
      if(layer.shape==='polygon'){
        if(!Array.isArray(layer.points)||layer.points.length<3||layer.points.length>64||
          !layer.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(number)))invalid();
      }else{
        if(!number(layer.x)||!number(layer.y))invalid();
        if(layer.shape==='circle'){if(!number(layer.r)||layer.r<=0)invalid();}
        else if(layer.shape==='rect'){if(!number(layer.w)||!number(layer.h)||layer.w<=0||layer.h<=0)invalid();}
        else if(layer.shape==='text'){
          if(!number(layer.size)||layer.size<8||layer.size>240||typeof layer.text!=='string'||layer.text.length>100)invalid();
        }else invalid();
      }
    }
    if(!visible || (s.video&&!moving))invalid();
    if(typeof data.name==='string')s.title=data.name;
    return (ctx,t)=>{
      ctx.fillStyle=data.background;ctx.fillRect(0,0,1280,720);
      for(const l of data.layers){
        ctx.save();ctx.translate((l.dx||0)*t,(l.dy||0)*t);
        ctx.fillStyle=l.color;ctx.beginPath();
        if(l.shape==='rect')ctx.fillRect(l.x,l.y,l.w,l.h);
        if(l.shape==='circle'){ctx.arc(l.x,l.y,l.r,0,2*Math.PI);ctx.fill();}
        if(l.shape==='text'){ctx.font='bold '+l.size+'px sans-serif';ctx.fillText(l.text,l.x,l.y);}
        if(l.shape==='polygon'){for(const [x,y] of l.points)ctx.lineTo(x,y);ctx.closePath();ctx.fill();}
        ctx.restore();
      }
    };
  }

  async function record(canvas,paint,seconds,signal){
    const mime=window.MediaRecorder && ['video/webm;codecs=vp8','video/webm','video/mp4'].find(type=>MediaRecorder.isTypeSupported(type));
    if(!mime || !canvas.captureStream)throw Error('Video export is unavailable in this browser. Try a PNG instead.');
    paint(0);
    const stream=canvas.captureStream(24);
    let recorder,frame,watchdog;
    try{
      recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:3500000});
      const parts=[];
      await new Promise((resolve,reject)=>{
        recorder.ondataavailable=e=>{if(e.data.size)parts.push(e.data);};
        recorder.onstop=resolve;
        recorder.onerror=e=>reject(e.error || Error('Video export failed.'));
        const cancel=()=>reject(signal.reason);
        signal.addEventListener('abort',cancel,{once:true});
        recorder.addEventListener('stop',()=>signal.removeEventListener('abort',cancel),{once:true});
        watchdog=setTimeout(()=>reject(Error('Keep this tab visible while the video renders.')),seconds*1000+3500);
        paint(0);recorder.start();
        const start=performance.now();
        function next(){
          const t=Math.min(1,(performance.now()-start)/(seconds*1000));
          paint(t);
          if(t<1)frame=requestAnimationFrame(next);
          else recorder.stop();
        }
        frame=requestAnimationFrame(next);
      });
      signal.throwIfAborted();
      return new Blob(parts,{type:mime.split(';')[0]});
    }finally{
      clearTimeout(watchdog);cancelAnimationFrame(frame);
      if(recorder?.state==='recording')recorder.stop();
      for(const track of stream.getTracks())track.stop();
    }
  }
  async function renderProvider(s,request){
    const {signal}=request;
    const kind=s.video?'video':'image';
    if(s.video && s.seconds && (s.seconds<3 || s.seconds>15))throw Error('Choose a video length between 3 and 15 seconds.');
    const endpoint=scoutEndpoint('media');
    const availability=workspaceStaticPreview?scoutEndpoint('media-status'):endpoint;
    if(!workspaceHasProviderAPI || (workspaceStaticPreview && !request.submission?.voice?.live) || !await fetch(availability,{signal,cache:'no-store'})
        .then(r=>r.ok && r.json()).then(info=>info?.available===true))
      throw Error('Realistic media generation is unavailable here. I can make an illustration or an animated title card locally.');
    await scoutApprove(request,'Send this prompt to Google Gemini to generate a '+kind+'? Provider charges may apply.\n\n'+s.prompt,'Generate '+kind);
    setAssistantProgress(request,'Generating '+kind);
    const response=await fetch(endpoint,{signal,method:'POST',headers:{'Content-Type':'application/json','X-Scout-Media':'reviewed'},
      body:JSON.stringify({kind,prompt:s.prompt})});
    if(!response.ok)throw Error((await response.json()).error || 'The render failed.');
    const original=await response.blob();
    if(!original.size || !original.type.startsWith(kind+'/'))throw Error('The render was incomplete.');
    if(!s.video){
      const image=await createImageBitmap(original);
      image.close();
    }else{
      const video=document.createElement('video');
      video.preload='metadata';
      const url=URL.createObjectURL(original);
      try{
        await new Promise((resolve,reject)=>{
          const timer=setTimeout(()=>reject(Error('The video could not be verified.')),10000);
          video.onloadedmetadata=()=>{clearTimeout(timer);resolve();};
          video.onerror=()=>{clearTimeout(timer);reject(Error('The video could not be opened.'));};
          video.src=url;
        });
        if(!video.videoWidth || !Number.isFinite(video.duration) || video.duration<=0)throw Error('The video was incomplete.');
      }finally{URL.revokeObjectURL(url);}
    }
    signal.throwIfAborted();
    return {name:'Scout '+kind+'.'+original.type.split('/')[1],original};
  }
  async function generate(s,model,signal){
    signal.throwIfAborted();
    if(s.video && (s.seconds<1||s.seconds>15))throw Error('Choose a silent clip between 1 and 15 seconds.');
    const draw=await scene(s,model,signal);
    signal.throwIfAborted();
    const canvas=document.createElement('canvas');
    canvas.width=1280;canvas.height=720;
    const ctx=canvas.getContext('2d');
    const paint=t=>draw(ctx,t*t*(3-2*t));
    let original;
    if(s.video)original=await record(canvas,paint,s.seconds,signal);
    else{
      paint(1);
      original=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
    }
    signal.throwIfAborted();
    if(!original?.size)throw Error('The browser could not export the graphic.');
    const title=s.title?.replace(/[<>:"/\\|?*\x00-\x1f]/g,' ').trim().slice(0,80) || (s.landscape?'Mountain sunrise':'Illustration');
    return {name:title+'.'+original.type.split('/')[1],original};
  }
  return {intent,generate,renderProvider};
})();

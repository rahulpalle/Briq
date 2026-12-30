const assert=require('node:assert/strict');
const fs=require('node:fs');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
let calls=0;
const fixture={apiKey:'fixture',models:['fixture'],queryModel:async(_,opts)=>{
  const body=JSON.parse(opts.body);
  assert.ok(!body.tools?.length && body.input.length===1);
  calls++;
  const scene=body.input[0].content.includes('bad design')?{layers:[{shape:'script'}]}:{
    name:'Orbit',background:'#201258',layers:[
      {shape:'circle',x:330,y:250,r:90,color:'#eeee11',dx:400},
      {shape:'rect',x:0,y:600,w:1280,h:120,color:'#1d0056'},
      {shape:'polygon',points:[[0,540],[75,400],[145,540]],color:'#fff000'}
    ]};
  return Response.json({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(scene)}]}]});
}};
async function verify(p,voice,prompt,video,provider=false){
  // Delay the write until after a normal turn would have resolved. The
  // immediate reload below must still find the committed media bytes.
  if(video && provider)await p.evaluate(()=>{
    const remember=scoutAttachmentViews.remember;
    scoutAttachmentViews.remember=async(...args)=>{
      await new Promise(resolve=>setTimeout(resolve,250));
      return remember(...args);
    };
  });
  const reply=await turn(p,prompt,voice);
  assert.match(reply,video?/silent animation/:/illustration/);
  const id=await p.evaluate(()=>assistantThreadId);
  const card=p.locator('.scout-file-card').last();
  await card.waitFor();
  if(voice){
    const shown=await p.evaluate(()=>{
      const root=document.createElement('div'),controller=new AbortController();
      const session=createScoutVoiceSession(controller.signal,()=>{});
      session.preview(root,assistantConversation().content.at(-1),()=>{});
      controller.abort();
      return !!root.querySelector('.scout-file-card');
    });
    assert.ok(shown);
  }
  // Exercise persisted cache and the actual download control.
  await p.reload({waitUntil:'domcontentloaded'});
  await p.locator('#assistant-prompt').waitFor();
  await p.evaluate(id=>openAssistantThread(id),id);
  await card.waitFor();
  const [download]=await Promise.all([p.waitForEvent('download'),card.locator('.scout-file-download').click()]);
  const name=download.suggestedFilename();
  assert.match(name,video?/\.(webm|mp4)$/:/\.png$/);
  const buffer=fs.readFileSync(await download.path());
  const result=await p.evaluate(async({base64,video,mime})=>{
    const element=document.createElement(video?'video':'img');
    const ready=new Promise((resolve,reject)=>{
      element[video?'onloadeddata':'onload']=resolve;
      element.onerror=()=>reject(Error('Failed to decode '+mime));
      setTimeout(()=>reject(Error('Media timeout')),6000);
    });
    element.muted=true;
    element.src='data:'+mime+';base64,'+base64;
    await ready;
    const canvas=document.createElement('canvas');
    canvas.width=96;canvas.height=54;
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    const pixels=()=>{ctx.drawImage(element,0,0,96,54);return ctx.getImageData(0,0,96,54).data;};
    async function frame(at){
      await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>reject(Error('Playback stalled')),5000);
        function presented(_,info){
          if(info.mediaTime>=at){clearTimeout(timer);resolve();}
          else element.requestVideoFrameCallback(presented);
        }
        element.requestVideoFrameCallback(presented);
      });
    }
    if(video){await element.play();await frame(.15);}
    const first=pixels();
    if(video)await frame(1.1);
    const last=pixels();
    return {width:element.videoWidth||element.naturalWidth,height:element.videoHeight||element.naturalHeight,
      colors:new Set(new Uint32Array(first.buffer)).size,changed:last.filter((v,i)=>Math.abs(v-first[i])>18).length,
      time:element.currentTime};
  },{base64:buffer.toString('base64'),video,mime:(video?'video/':'image/')+name.split('.').at(-1)});
  console.log(name,JSON.stringify(result));
  assert.equal(result.width,1280);
  assert.equal(result.height,720);
  assert.ok(result.colors>8);
  if(video)assert.ok(result.time>.25 && result.changed>100);
  console.log(voice?'voice':'text',provider?'fixture':'built-in',name,buffer.length,'bytes',result.changed,'changed channels');
  if(!provider && process.env.SCOUT_SAMPLE_DIR)fs.writeFileSync(require('node:path').join(process.env.SCOUT_SAMPLE_DIR,name),buffer);
}
browserTest(async open=>{
  for(const voice of [false,true])await open(async p=>{
    p.setDefaultTimeout(11000);
    await verify(p,voice,'Create a purple poster titled “Night Shift”',false);
    await verify(p,voice,'Make a 2 second blue animated video intro titled Launch Day',true);
    await p.evaluate(()=>setWorkspacePreference('assistantModel','fixture'));
    await verify(p,voice,'Create an image of a planet',false,true);
    await p.evaluate(()=>setWorkspacePreference('assistantModel','fixture'));
    await verify(p,voice,'Create a 2 second animation of a planet',true,true);
    await p.evaluate(()=>setWorkspacePreference('assistantModel','fixture'));
    const invalid=await turn(p,'Create a video of a bad design',voice);
    assert.match(invalid,/couldn’t render/);
    assert.equal(await p.locator('.scout-file-card').count(),0);
    const cancelled=await p.evaluate(async()=>{
      const controller=new AbortController();
      const work=scoutMedia.generate(scoutMedia.intent('Create a video titled Test'),'local',controller.signal);
      setTimeout(()=>controller.abort(),100);
      try{await work;return false;}catch(e){return e.name==='AbortError';}
    });
    assert.ok(cancelled);
    console.log('invalid scene and cancellation passed');
  });
  assert.equal(calls,6);
},fixture).catch(e=>{console.error(e);process.exitCode=1;});

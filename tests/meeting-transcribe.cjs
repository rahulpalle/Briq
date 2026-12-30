const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {randomUUID}=require('node:crypto');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createMeetingService}=await import('../server/meetings/meeting-service.mjs');
  const {transcribeMeetingAudio}=await import('../server/meetings/meeting-transcribe.mjs');
  const calls=[];
  const handle=createMeetingService({
    apiKey:'fixture-key',
    transcribeFetch:async(url,options)=>{
      calls.push({url,options});
      assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');
      assert.equal(options.headers.Authorization,'Bearer fixture-key');
      assert.equal(options.body.get('model'),'gpt-transcribe');
      assert.deepEqual(options.body.getAll('languages[]'),['en']);
      assert.equal(options.body.has('language'),false);
      assert.equal(options.body.get('file').name,'speech.webm');
      return Response.json({text:'  Friday is confirmed.  '});
    }
  });
  const server=createServer((req,res)=>handle(req,res,req.url.split('?')[0]));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const room=randomUUID();
  const api=origin+'/api/meetings/'+room;
  try{
    const join=await fetch(api+'/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Host'})});
    assert.equal(join.status,201);
    const host=await join.json();
    const headers={Authorization:'Bearer '+host.token,'X-Participant':host.id,'Content-Type':'application/json'};
    assert.equal((await fetch(api+'/transcribe')).status,403);
    const available=await fetch(api+'/transcribe',{headers});
    assert.equal(available.status,200);
    assert.deepEqual(await available.json(),{available:true});
    const send=()=>fetch(api+'/transcribe',{method:'POST',headers,body:JSON.stringify({
      audio:Buffer.alloc(70000,1).toString('base64'),mime:'audio/webm',language:'en'
    })});
    await fetch(api+'/state',{method:'POST',headers,body:JSON.stringify({audio:true})});
    assert.equal((await send()).status,409);
    await fetch(api+'/transcribing',{method:'POST',headers,body:JSON.stringify({enabled:true})});
    await fetch(api+'/state',{method:'POST',headers,body:JSON.stringify({audio:false})});
    assert.equal((await send()).status,409);
    await fetch(api+'/state',{method:'POST',headers,body:JSON.stringify({audio:true})});
    const spoken=await send();
    assert.equal(spoken.status,200);
    assert.deepEqual(await spoken.json(),{text:'Friday is confirmed.'});
    assert.equal(calls.length,1);
    await assert.rejects(()=>transcribeMeetingAudio({apiKey:'',audio:'YQ==',mime:'audio/webm'}),/unavailable/);
    console.log('Meeting OpenAI transcription endpoint passed.');
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
}

async function capture(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'briq-speech-'));
  const clips=[];
  const server=createServer(createWorkspaceHandler({
    meetingOrigin:null,meetingNetworkConfig:{},meetingArchiveDirectory:dir,apiKey:'fixture-key',
    queryModel:async(url,{body})=>{
      assert.equal(url,'https://api.openai.com/v1/audio/transcriptions');
      clips.push(body.get('file').size);
      return Response.json({text:'Friday is confirmed.'});
    }
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const room=randomUUID(),secret=randomUUID();
  let browser;
  try{
    const reserve=await fetch(base+'/api/meetings/'+room+'/reserve',{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret})
    });
    assert.ok(reserve.ok);
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
    const page=await browser.newPage({permissions:['microphone']});
    page.setDefaultTimeout(10000);
    await page.goto(base+'/call.html#'+room+'~'+secret);
    assert.equal(await page.locator('#name').inputValue(),'Host');
    await page.click('#join-submit');
    await page.click('#transcript-button');
    await page.waitForFunction(()=>roomInfo.transcribing);
    assert.equal(clips.length,0);
    await page.click('#audio');
    await page.waitForFunction(()=>transcriptEntries.some(entry=>entry.name==='Host' && entry.text==='Friday is confirmed.'));
    await page.evaluate(()=>flushMeetingCaptions());
    await page.waitForFunction(()=>transcriptEntries.some(entry=>entry.type==='caption'));
    await page.click('#audio');
    await page.waitForFunction(()=>!recognition && !localTrack('audio'));
    assert.ok(clips.length && clips.every(size=>size>=64 && size<=1200000));
    console.log('Meeting microphone capture, caption delivery and mute passed.');
  }finally{
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await rm(dir,{recursive:true,force:true});
  }
}

main().then(capture).catch(error=>{console.error(error);process.exit(1);});

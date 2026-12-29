const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {spawn}=require('node:child_process');
const assert=require('node:assert/strict');
const {mkdtemp,rm,readFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {randomBytes}=require('node:crypto');

function waitForMeeting(child,log){
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(Error('Meeting server did not start. '+log.text)),5000);
    child.stdout.on('data',()=>{
      if(log.text.includes('Meeting service listening')){clearTimeout(timer);resolve();}
    });
    child.once('exit',code=>{clearTimeout(timer);reject(Error('Meeting server exited '+code+'. '+log.text));});
  });
}

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'meeting-recording-upload-'));
  const secret=randomBytes(24).toString('hex');
  const meetingPort=18000+Math.floor(Math.random()*1000);
  const meetingOrigin='http://127.0.0.1:'+meetingPort;
  const workspace=createServer();
  let meeting,browser;
  try{
    await new Promise((resolve,reject)=>workspace.once('error',reject).listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+workspace.address().port;
    const workspaceHandler=createWorkspaceHandler({
      meetingOrigin,meetingProxySecret:secret,meetingArchiveDirectory:join(dir,'workspace')
    });
    workspace.on('request',async(req,res)=>{
      if((req.url||'').split('?')[0]==='/call.html'){
        const html=await readFile(join(__dirname,'..','src/features/meetings/call.html'),'utf8');
        res.writeHead(200,{
          'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store',
          'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp',
          'Content-Security-Policy':"frame-ancestors 'self'",'Cross-Origin-Resource-Policy':'same-origin'
        });
        res.end(html.replace('<head>','<head><meta name="briq-meeting-origin" content="'+meetingOrigin+'">'));
        return;
      }
      return workspaceHandler(req,res);
    });
    const log={text:''};
    meeting=spawn(process.execPath,['meeting-server.mjs'],{
      cwd:join(__dirname,'..'),
      env:{
        ...process.env,
        SYNCHRONOUS_MEETING_ORIGIN:meetingOrigin,
        SYNCHRONOUS_MEETING_PORT:String(meetingPort),
        SYNCHRONOUS_MEETING_PROXY_SECRET:secret,
        SYNCHRONOUS_MEETING_ARCHIVE_DIR:join(dir,'meeting'),
        SYNCHRONOUS_WORKSPACE_ORIGIN:origin
      },
      stdio:['ignore','pipe','pipe']
    });
    meeting.stdout.on('data',chunk=>{log.text+=chunk;});
    meeting.stderr.on('data',chunk=>{log.text+=chunk;});
    await waitForMeeting(meeting,log);

    const room='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const recording='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
    const uploadPath='/api/meetings/'+room+'/recording-file/'+recording;
    const preflight=await fetch(meetingOrigin+uploadPath,{
      method:'OPTIONS',
      headers:{
        Origin:origin,
        'Access-Control-Request-Method':'POST',
        'Access-Control-Request-Headers':'authorization,content-type,content-range,x-participant,x-recording-picture'
      }
    });
    assert.equal(preflight.status,204);
    assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
    const foreign=await fetch(meetingOrigin+uploadPath,{
      method:'POST',
      headers:{Origin:'https://evil.example','Content-Type':'video/webm'},
      body:Buffer.alloc(16)
    });
    assert.equal(foreign.status,403);
    const allowed=await fetch(meetingOrigin+uploadPath,{
      method:'POST',
      headers:{Origin:origin,'Content-Type':'video/webm'},
      body:Buffer.alloc(5*1024*1024)
    });
    assert.equal(allowed.status,403);
    assert.equal(allowed.headers.get('access-control-allow-origin'),origin);
    assert.equal((await allowed.json()).error,'Only the host can save this recording.');

    browser=await chromium.launch({
      channel:'chrome',
      executablePath:process.env.CHROME_PATH || undefined,
      args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']
    });
    const context=await browser.newContext({viewport:{width:1360,height:840},permissions:['microphone','camera']});
    const host=await context.newPage();
    host.setDefaultTimeout(10000);
    host.on('pageerror',error=>console.error(error.message));
    await host.goto(origin+'/meetings');
    const tools=host.locator('.call-hub-actions');
    await tools.getByRole('button',{name:'New meeting options'}).click();
    await tools.getByRole('button',{name:'New meeting',exact:true}).click();
    const frame=host.frameLocator('#meeting-call-frame');
    await frame.getByText('Ready to start?').waitFor();
    await frame.locator('#name').waitFor({state:'hidden'});
    await frame.locator('#join-submit').click();
    await frame.locator('#lobby').waitFor({state:'hidden'});
    await frame.locator('#video').click();
    await frame.locator('#local-video.on').waitFor();
    await frame.locator('#audio').click();
    await frame.locator('#record').click();
    await frame.locator('#record-indicator').waitFor();
    await host.waitForTimeout(3400);
    const upload=host.waitForResponse(response=>response.url().startsWith(meetingOrigin) && response.url().includes('/recording-file/'),{timeout:15000});
    await frame.locator('#record').click();
    const saved=await upload;
    assert.equal(saved.ok(),true);
    assert.equal(await frame.locator('#status').innerText(),'Recording saved to the meeting.');
    console.log('PASS recording uploads go to the meeting host and save');
  } finally {
    if(browser)await Promise.race([browser.close(),new Promise(resolve=>setTimeout(resolve,3000))]);
    if(meeting)meeting.kill();
    workspace.close();
    await rm(dir,{recursive:true,force:true});
  }
  process.exit(0);
})().catch(error=>{
  console.error(error);
  process.exit(1);
});

const assert=require('node:assert/strict');
const {randomUUID,randomBytes}=require('node:crypto');
const {mkdtemp,rm}=require('node:fs/promises');
const {createServer}=require('node:http');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const deployedOrigin=process.env.BETA_TEST_MEETING_ORIGIN;
  let server,directory,browser,db,issueInvite;
  let origin=deployedOrigin;
  const requireRelay=process.env.BETA_TEST_REQUIRE_RELAY==='1';
  try{
    if(deployedOrigin){
      const url=new URL(deployedOrigin);
      assert.ok(url.protocol==='https:' && url.origin===deployedOrigin,'Pass the public HTTPS origin.');
      assert.ok(process.env.BETA_QA_EMAIL && process.env.BETA_QA_INVITE,'Provide a disposable organizer invite.');
    }else{
      const {createBetaHandler}=await import('../beta/server.mjs');
      ({issueInvite}=await import('../beta/database.mjs'));
      directory=await mkdtemp(join(tmpdir(),'hosted-meeting-'));
      let handler;
      server=createServer((req,res)=>handler(req,res));
      await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
      origin='http://127.0.0.1:'+server.address().port;
      ({handler,db}=createBetaHandler({directory,origin,editorOrigin:'http://localhost:9980',env:{
        SYNCHRONOUS_TURN_URLS:process.env.SYNCHRONOUS_TURN_URLS,
        SYNCHRONOUS_TURN_SECRET:process.env.SYNCHRONOUS_TURN_SECRET
      }}));
      if(requireRelay)assert.ok(process.env.SYNCHRONOUS_TURN_URLS,'Configure a TURN service for relay-only testing.');
    }
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined,args:[
      '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'
    ]});
    async function participant(){
      const context=await browser.newContext({baseURL:origin,permissions:['microphone','camera']});
      const page=await context.newPage();
      if(requireRelay)await context.addInitScript(()=>{
        window.RTCPeerConnection=class extends RTCPeerConnection {
          constructor(config){super({...config,iceTransportPolicy:'relay'});}
        };
      });
      return page;
    }
    let host=await participant();
    const guest=await participant();
    await guest.addInitScript(()=>{
      const play=HTMLMediaElement.prototype.play;
      let userEnabledPlayback=false;
      document.addEventListener('click',event=>{
        if(event.target.id==='enable-meeting-audio')userEnabledPlayback=true;
      },true);
      HTMLMediaElement.prototype.play=function(){
        if(!userEnabledPlayback && this.closest('#tiles .tile:not(#preview)'))
          return Promise.reject(new DOMException('Playback requires a user gesture.','NotAllowedError'));
        return play.call(this);
      };
    });
    const button=(page,name)=>page.getByRole('button',{name,exact:true});
    const email=deployedOrigin?process.env.BETA_QA_EMAIL:'host@example.test';
    const headers={Origin:origin};
    const login=await host.request.post('/beta/login',{headers,form:{
      email,password:randomBytes(24).toString('hex'),invite:deployedOrigin?process.env.BETA_QA_INVITE:issueInvite(db,email)
    }});
    assert.equal(login.status(),200);
    await host.goto('/#meetings');
    if(!deployedOrigin)await host.evaluate(()=>workspaceStorage.setItem('synchronous.displayName','Rahul Palle'));
    const toolbar=host.locator('.call-hub-actions');
    await toolbar.getByRole('button',{name:'Accounts',exact:true}).click();
    await toolbar.getByRole('button',{name:'All accounts'}).click();
    await toolbar.getByRole('button',{name:'New meeting options'}).click();
    await toolbar.getByRole('button',{name:'New meeting',exact:true}).click();
    let organizer=host.frameLocator('#meeting-call-frame');
    await organizer.getByRole('heading',{name:'Ready to start?',exact:true}).waitFor();
    const frame=host.locator('#meeting-call-frame');
    const assertChrome=async()=>{
      const bounds=await frame.boundingBox();
      const tabs=await button(host,'Open new tab').boundingBox();
      const sidebar=await button(host,'Collapse sidebar').boundingBox();
      assert(bounds.x>=sidebar.x+sidebar.width && bounds.y>=tabs.y+tabs.height);
    };
    await assertChrome();
    if(!deployedOrigin){
      await organizer.getByText('RP',{exact:true}).waitFor({timeout:4000});
      assert.equal(await organizer.locator('#name').inputValue(),'Rahul Palle');
      if(process.env.PROOF)for(const theme of ['light','dark']){
        await host.evaluate(t=>window.synchronousTheme.set(t),theme);
        await organizer.locator('html[data-theme="'+theme+'"]').waitFor();
        await host.screenshot({path:process.env.PROOF+'/profile-lobby-'+theme+'.png'});
      }
    }
    const legacyLink=await frame.evaluate(node=>{
      const url=new URL(node.src);
      url.hash=url.hash.split('~')[0];
      return url.href;
    });
    const room=new URL(legacyLink).hash.slice(1);
    const link=await host.evaluate(id=>meetingLinks.invite(id),room);
    assert.match(room,/^[a-f0-9-]{36}$/i,'The public meeting URL must omit the host key.');
    const api='/api/meetings/'+room;
    assert.equal((await guest.request.post(api+'/reserve',{headers,data:{secret:randomUUID()}})).status(),401);
    assert.equal((await guest.request.get('/beta/state')).status(),401);
    assert.equal((await guest.request.get(api+'/archive')).status(),401);
    await guest.goto(link);
    await guest.getByLabel('Your name').fill('Guest');
    await button(guest,'Join now').click();
    await guest.getByText('The host hasn’t started this meeting yet.',{exact:false}).waitFor();
    const hostCall=await (await frame.elementHandle()).contentFrame();
    const hostName=await hostCall.locator('#name').inputValue();
    assert.ok(hostName);
    await hostCall.getByRole('button',{name:'Start meeting',exact:true}).click();
    await hostCall.getByRole('button',{name:'Meeting chat',exact:true}).waitFor();
    assert.equal(new URL(await hostCall.evaluate(()=>location.href)).hash.slice(1),room,'The organizer can share the visible URL without the host key.');
    const checkAttendance=async count=>{
      await host.waitForFunction(count=>{
        const row=document.querySelector('.meeting-entry-title');
        return row?.querySelector('.meeting-count')?.textContent===String(count) &&
          /^\d\d:\d\d$/.test(row.querySelector('.meeting-length')?.textContent);
      },count,{timeout:5000});
    };
    await checkAttendance(1);
    await hostCall.locator('#fullscreen').click();
    await host.waitForFunction(()=>document.fullscreenElement?.id==='meeting-call-frame');
    await hostCall.locator('#fullscreen').click();
    await host.waitForFunction(()=>!document.fullscreenElement);
    await assertChrome();
    await button(guest,'Join now').click();
    await guest.getByText('Waiting for the host to admit you…').waitFor();
    await checkAttendance(1);
    await hostCall.click('#lobby-mode');
    await button(hostCall,'Admit Guest').click();
    await host.keyboard.press('Escape');
    await button(guest,'Meeting chat').waitFor();
    await checkAttendance(2);
    await hostCall.getByRole('button',{name:'Microphone',exact:true}).click();
    await hostCall.getByRole('button',{name:'Camera',exact:true}).click();
    await button(guest,'Microphone').click();
    await button(guest,'Camera').click();
    await button(guest,'Enable meeting audio').click();
    await button(guest,'Enable meeting audio').waitFor({state:'hidden'});
    for(const [index,page] of [hostCall,guest].entries()){
      await page.waitForFunction(async requireRelay=>{
        const tile=document.querySelector('#tiles .tile:not(#preview)'),video=tile?.querySelector('video');
        if(tile?.dataset.connection!=='connected' || !video?.videoWidth || video.paused ||
          !video.srcObject?.getAudioTracks().some(track=>track.readyState==='live' && !track.muted))return false;
        for(const {pc} of peers.values()){
          const stats=await pc.getStats();
          const audio=[...stats.values()].some(report=>report.type==='inbound-rtp' && report.kind==='audio' && report.packetsReceived>0);
          if(!audio)continue;
          if(!requireRelay)return true;
          const transport=[...stats.values()].find(report=>report.type==='transport' && report.selectedCandidatePairId);
          const pair=stats.get(transport?.selectedCandidatePairId);
          if(stats.get(pair?.localCandidateId)?.candidateType==='relay' && stats.get(pair?.remoteCandidateId)?.candidateType==='relay')return true;
        }
        return false;
      },requireRelay,{timeout:30000});
      console.log((index===0?'Signed-in host':'Signed-out guest')+' received audio and video'+(requireRelay?' through TURN.':'.'));
    }
    if(!deployedOrigin){
      const fingerprint=()=>[...peers.values()][0].pc.currentLocalDescription.sdp.match(/a=ice-ufrag:([^\r\n]+)/)[1];
      const before=await guest.evaluate(fingerprint);
      await guest.context().setOffline(true);
      await guest.waitForFunction(()=>!navigator.onLine);
      await guest.context().setOffline(false);
      await guest.waitForFunction(old=>{
        const pc=[...peers.values()][0].pc;
        return pc.signalingState==='stable' && pc.connectionState==='connected' && !pc.currentLocalDescription.sdp.includes('a=ice-ufrag:'+old+'\r\n');
      },before,{timeout:20000});
      for(const page of [hostCall,guest]){
        const received=async()=>{
          const stats=await [...peers.values()][0].pc.getStats(),records=[...stats.values()].filter(r=>r.type==='inbound-rtp');
          return Object.fromEntries(records.map(r=>[r.kind,r.packetsReceived]));
        };
        const before=await page.evaluate(received);
        await page.waitForFunction(async prev=>{
          const stats=await [...peers.values()][0].pc.getStats();
          return ['audio','video'].every(kind=>[...stats.values()].some(r=>r.type==='inbound-rtp' && r.kind===kind && r.packetsReceived>prev[kind]));
        },before,{timeout:15000});
      }
      console.log('PASS browser network reconnect renegotiated ICE and audio/video packets advanced in both directions');
    }
    assert.equal((await guest.request.get(api+'/archive')).status(),401);
    await hostCall.getByRole('button',{name:'Participants',exact:true}).click();
    await hostCall.getByRole('button',{name:'End meeting for everyone',exact:true}).click();
    await hostCall.getByRole('button',{name:'End meeting',exact:true}).click();
    await button(guest,'Join now').waitFor();
    if(!deployedOrigin){
      await host.waitForFunction(()=>workspaceRecords.some(r=>r.meetingStats?.endedAt),null,{timeout:8000});
      const stats=await host.evaluate(()=>workspaceRecords.find(r=>r.meetingStats).meetingStats);
      assert.equal(stats.participantCount,2);
      assert.deepEqual(stats.participants,[hostName,'Guest']);
      assert.ok(stats.endedAt>stats.startedAt && !stats.pending);
    }
    console.log('Both participants joined the same hosted invite link; guests cannot start or access archived meetings.');
    if(db){
      const stranger=await participant(),otherEmail='participant@example.test';
      const otherLogin=await stranger.request.post('/beta/login',{headers,form:{
        email:otherEmail,password:randomBytes(24).toString('hex'),invite:issueInvite(db,otherEmail)
      }});
      assert.equal(otherLogin.status(),200);
      assert.equal((await stranger.request.post(api+'/join',{headers,data:{name:'Someone else',start:true}})).status(),403);
    }
    const newHostTab=await host.context().newPage();
    await host.close();
    host=newHostTab;
    await host.goto(link);
    await host.getByText('Ready to start?',{exact:true}).waitFor();
    await button(host,'Start meeting').click();
    await button(host,'Meeting chat').waitFor();
    await button(guest,'Join now').click();
    await guest.getByText('Waiting for the host to admit you…').waitFor();
    assert.equal(await button(guest,'Meeting chat').isVisible(),false);
    await host.click('#lobby-mode');
    await button(host,'Admit Guest').click();
    await host.keyboard.press('Escape');
    await button(guest,'Meeting chat').waitFor();
    await button(guest,'Participants').click();
    const returningHost=await host.locator('#name').inputValue();
    await guest.getByText(returningHost+' · Host',{exact:true}).waitFor();
    await guest.getByText('Guest (you) · Participant',{exact:true}).waitFor();
    await button(host,'Leave meeting').click();
    await guest.getByText('Guest (you) · Host',{exact:true}).waitFor();
    assert.equal(await button(guest,'End meeting for everyone').isVisible(),true);
    const visitor=await participant();
    await visitor.goto(link);
    await visitor.getByText('Ready to join?',{exact:true}).waitFor();
    assert.equal(await visitor.getByText(/participants? in the call/).count(),0);
    if(process.env.PROOF)await visitor.screenshot({path:process.env.PROOF+'/meeting-count.png'});
    await host.goto(link);
    await host.getByText('Ready to start?',{exact:true}).waitFor();
    await button(host,'Start meeting').click();
    await guest.getByText(returningHost+' · Participant',{exact:true}).waitFor();
    assert.equal(await visitor.getByText(/participants? in the call/).count(),0);
    await visitor.getByLabel('Your name').fill('Visitor');
    await button(visitor,'Join now').click();
    await guest.click('#lobby-mode');
    await button(guest,'Admit Visitor').click();
    await guest.keyboard.press('Escape');
    await button(visitor,'Meeting chat').waitFor();
    await button(guest,'Participants').click();
    await guest.getByText('Visitor · Participant',{exact:true}).waitFor();
    if(process.env.PROOF)await guest.screenshot({path:process.env.PROOF+'/meeting-handoff.png'});
    await button(guest,'End meeting for everyone').click();
    await button(guest,'End meeting').click();
    await button(visitor,'Join now').waitFor();
    console.log('PASS host handoff, organizer rejoin, live lobby count and private admission');
  }finally{
    await browser?.close();
    if(server){
      server.closeAllConnections();
      await new Promise(resolve=>server.close(resolve));
    }
    db?.close();
    if(directory)await rm(directory,{recursive:true,force:true});
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});

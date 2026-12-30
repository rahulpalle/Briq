const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {mkdtemp, rm} = require('node:fs/promises');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {chromium} = require('playwright');

async function listen(handler) {
  const server = createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return server;
}

async function main() {
  const {createWorkspaceHandler} = await import('../server.mjs');
  const {createMeetingService} = await import('../server/meetings/meeting-service.mjs');
  const directory = await mkdtemp(join(tmpdir(), 'briq-attendee-archive-'));
  const service = createMeetingService({archiveDirectory:directory});
  const upstream = await listen((req,res) => service(req,res,req.url));
  const workspace = await listen(createWorkspaceHandler({
    meetingOrigin:'http://127.0.0.1:'+upstream.address().port,
    meetingProxySecret:randomUUID(),
    meetingNetworkConfig:{},
    meetingArchiveDirectory:directory
  }));
  const origin = 'http://127.0.0.1:'+workspace.address().port;
  const room = randomUUID(), secret = randomUUID(), recordingId = randomUUID();
  const request = (path,options) => fetch(origin+'/api/meetings/'+room+'/'+path,options);
  const organizerHeaders = {'x-meeting-archive':secret};
  const attendanceHeaders = token => ({authorization:'Bearer '+token});
  const peerHeaders = peer => ({'x-participant':peer.id,authorization:'Bearer '+peer.token});
  async function send(path,body,peer,status=200) {
    const response = await request(path,{
      method:'POST',headers:{origin,'content-type':'application/json',...(peer && peerHeaders(peer))},
      body:JSON.stringify(body)
    });
    const data = await response.json();
    assert.equal(response.status,status,JSON.stringify(data));
    return data;
  }

  let browser;
  try {
    await send('reserve',{secret});
    const host = await send('join',{name:'Host',hostKey:secret,start:true},null,201);
    const waiting = await send('join',{name:'Not admitted'},null,202);
    const ticket = await send('join',{name:'Attendee'},null,202);
    await send('admit',{id:ticket.id},host);
    const admit = await request('admission',{headers:peerHeaders(ticket)});
    assert.equal(admit.status,201);
    const guest = await admit.json();
    assert.ok(guest.attendanceToken);
    const started=await send('recording',{enabled:true},host);
    assert.equal(started.room.transcriptRequested,false);
    assert.equal(started.room.transcribing,false);
    await send('transcribing',{enabled:true},host);
    await send('state',{audio:true},guest);
    await send('caption',{text:'The attendee can review this transcript.'},guest);
    const utterance=randomUUID(),first='Keep these first words. Finish here.';
    await send('caption',{text:first,utterance,revision:1,final:false,
      timing:[[0,host.startedAt],[24,host.startedAt+1]]},guest);
    await send('caption',{text:'Finish here.',utterance,revision:2,correction:true},guest);
    const liveMaterials=await request('materials',{headers:peerHeaders(guest)});
    const restored=(await liveMaterials.json()).transcript[1];
    assert.equal(restored.text,first);
    assert.equal(restored.type,'caption');
    assert.equal(restored.timing.length,2);
    await send('notes',{text:'Organizer archive notes',revision:0},host);

    browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath:process.env.CHROME_PATH} : {});
    const page = await browser.newPage();
    const video = Buffer.from(await page.evaluate(async () => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const context = canvas.getContext('2d');
      const stream = canvas.captureStream(24);
      const recorder = new MediaRecorder(stream,{mimeType:'video/webm'});
      const chunks = [];
      const stopped = new Promise(resolve => recorder.onstop=resolve);
      recorder.ondataavailable = event => chunks.push(event.data);
      // Wait for encoded frames. Stopping after a fixed number of paints
      // sometimes yields only a 110-byte WebM header on a busy machine.
      recorder.start(150);
      const deadline=performance.now()+15000;
      for(let frame=0;frame<8||!chunks.some(chunk=>chunk.size>150);frame++){
        if(performance.now()>deadline)throw Error('No encoded test video frames');
        context.fillStyle = frame%2 ? '#2563eb' : '#93c5fd';
        context.fillRect(0,0,64,64);
        stream.getVideoTracks()[0].requestFrame?.();
        await new Promise(resolve => setTimeout(resolve,45));
      }
      recorder.stop();
      await stopped;
      stream.getTracks().forEach(track => track.stop());
      return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
    }));
    assert.ok(video.length>0);
    const upload = await request('recording-file/'+recordingId,{
      method:'POST',headers:{origin,'content-type':'video/webm','x-recording-picture':'125,875',...peerHeaders(host)},body:video
    });
    assert.equal(upload.status,201);
    const {recording} = await upload.json();
    await send('recording',{enabled:false},host);
    await send('recording',{enabled:true},host);
    await send('recording',{enabled:false},host);
    const largeRecording=Buffer.concat([video,Buffer.alloc(5*1024*1024,42)]);
    const largeRecordingId=randomUUID(), split=4*1024*1024;
    const uploadPart=(start,end)=>request('recording-file/'+largeRecordingId,{
      method:'POST',headers:{origin,'content-type':'video/webm',...peerHeaders(host),
        'content-range':'bytes '+start+'-'+(end-1)+'/'+largeRecording.length},
      body:largeRecording.subarray(start,end)
    });
    const firstPart=await uploadPart(0,split);
    assert.equal(firstPart.status,202);
    assert.equal((await firstPart.json()).nextOffset,split);
    const repeatedPart=await uploadPart(0,split);
    assert.equal(repeatedPart.status,200);
    assert.equal((await repeatedPart.json()).nextOffset,split);
    const lastPart=await uploadPart(split,largeRecording.length);
    assert.equal(lastPart.status,201);
    const {recording:largeClip}=await lastPart.json();
    await send('leave',{},guest);
    await send('end',{},host);

    const headers = attendanceHeaders(guest.attendanceToken);
    const listing = await request('archive',{headers});
    assert.equal(listing.status,200);
    const {sessions} = await listing.json();
    assert.deepEqual(sessions.map(session => session.id),[host.archiveRun]);
    const summary = await request('archive/'+host.archiveRun+'/summary',{headers});
    const saved = await summary.json();
    assert.equal(summary.status,200);
    assert.equal(saved.transcriptLines[0].text,'The attendee can review this transcript.');
    assert.equal(saved.transcriptLines[1].text,first);
    assert.equal(saved.notes,undefined);
    assert.equal(saved.participants,undefined);
    assert.equal(saved.recordings[0].file,recording.file);
    assert.deepEqual(saved.recordings[0].picture,{left:125,right:875});
    const clip = await request('archive/'+host.archiveRun+'/'+recording.file,{headers});
    assert.equal(clip.status,200);
    assert.deepEqual(Buffer.from(await clip.arrayBuffer()),video);
    const largeDownload=await request('archive/'+host.archiveRun+'/'+largeClip.file,{headers});
    assert.equal(largeDownload.status,200);
    assert.deepEqual(Buffer.from(await largeDownload.arrayBuffer()),largeRecording);
    for(const [path,credentials] of [
      ['archive',{}],['archive',peerHeaders(waiting)],
      ['archive',attendanceHeaders(randomUUID())],
      ['archive/'+host.archiveRun,headers],
      ['archive/'+host.archiveRun+'/materials.zip',headers],
      ['archive/scout/'+host.archiveRun,headers]
    ]){
      assert.equal((await request(path,{headers:credentials})).status,404,path);
    }

    const later = await send('join',{name:'Host',hostKey:secret,start:true},null,201);
    await send('end',{},later);
    assert.notEqual(later.archiveRun,host.archiveRun);
    assert.equal((await request('archive/'+later.archiveRun+'/summary',{headers})).status,404);
    const all = await request('archive',{headers:organizerHeaders});
    assert.equal((await all.json()).sessions.length,2);
    const ownerSummary = await request('archive/'+host.archiveRun+'/summary',{headers:organizerHeaders});
    assert.equal((await ownerSummary.json()).notes,'Organizer archive notes');

    await page.addInitScript(record=>{
      if(window!==top)return;
      window.synchronousStaticPreview = true;
      window.briqNativeMeetings = true;
      localStorage.setItem('synchronous.records',JSON.stringify([record]));
    },{
      type:'meeting',id:randomUUID(),title:'Guest archive',when:new Date(guest.startedAt).toISOString(),
      url:origin+'/call.html#'+room,
      meetingStats:{room,startedAt:guest.startedAt,endedAt:sessions[0].endedAt,participantCount:2,
        attendanceToken:guest.attendanceToken,created:sessions[0].created}
    });
    await page.goto(origin+'/meetings');
    await page.locator('.meeting-entry-title').filter({hasText:'Guest archive'}).click();
    await page.getByRole('tabpanel',{name:'Transcript'}).getByText('The attendee can review this transcript.',{exact:true}).waitFor();
    const player = page.locator('.meeting-player video');
    await player.waitFor();
    await page.waitForFunction(() => document.querySelector('.meeting-player video')?.videoWidth>0);
    assert.equal(await page.locator('.meeting-recording-preview .meeting-preview-actions').count(),0);
    await page.getByRole('button',{name:'Meeting actions',exact:true}).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button',{name:'Download recording 1',exact:true}).click();
    assert.match((await download).suggestedFilename(),/recording 1\.webm$/);
    console.log('Attendee playback and transcript passed. Waiting guests and other runs stayed private.');
  } finally {
    await browser?.close();
    for(const server of [workspace,upstream]){
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    }
    await rm(directory,{recursive:true,force:true});
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});

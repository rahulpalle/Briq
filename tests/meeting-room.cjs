const assert = require('node:assert/strict');
const {randomUUID} = require('node:crypto');
const {readFile,mkdtemp,rm} = require('node:fs/promises');
const {createServer} = require('node:http');
const {tmpdir} = require('node:os');
const {join:joinPath} = require('node:path');
const {chromium} = require('playwright');

async function main() {
  const {createWorkspaceHandler} = await import('../server.mjs');
  const directory=await mkdtemp(joinPath(tmpdir(),'synchronous-meeting-archives-'));
  const server = createServer(createWorkspaceHandler({apiKey:'',models:[],meetingOrigin:null,meetingArchiveDirectory:directory}));
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const room=randomUUID();
  const url = origin + '/call.html#' + room;
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined,args:[
      '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'
    ]});
    async function join(name, width=1100, address=url) {
      const page=await browser.newPage({viewport:{width,height:800},permissions:['microphone','camera']});
      page.setDefaultTimeout(6000);
      await page.addInitScript(()=>{
        window.MeetingCaptionEngine=window.SpeechRecognition=class {
          start(track){window.testSpeech=this;window.testSpeechTrack=track||null;}
          abort(){window.testSpeech=null;window.testSpeechTrack=null;}
          set onresult(handle){
            this.report=event=>{
              // Both fake microphones play the same tone. Model a local voice with each fixture.
              const meter=speakingMeters.get(session.id);
              if(meter)meter.independentVoiceAt=performance.now();
              handle(event);
            };
          }
          get onresult(){return this.report;}
        };
      });
      await page.goto(address);
      if(address.includes('~'))assert.equal(await page.getByLabel('Your name').isHidden(),true);
      else await page.getByLabel('Your name').fill(name);
      await button(page,address.includes('~')?'Start meeting':'Join now').click();
      if(!address.includes('~')){
        await host.click('#lobby-mode');
        await button(host,'Admit '+name).click();
        await host.keyboard.press('Escape');
      }
      await button(page,'Meeting chat').waitFor();
      return page;
    }
    const button=(page,name)=>page.getByRole('button',{name,exact:true});
    async function transcriptMenu(page){
      await button(page,'More options').click();
      await button(page,'Settings').click();
      await page.locator('#settings-transcript').click();
      return page.locator('#popup');
    }
    const api=origin+'/api/meetings/'+room;
    const post=(action,data)=>fetch(api+'/'+action,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
    assert.equal((await post('join',{name:'Guest'})).status,404,'An unknown invite must not start a separate room.');
    const workspace=await browser.newPage();
    await workspace.goto(origin);
    await workspace.getByRole('button',{name:'Meetings',exact:true}).click();
    const hub=workspace.frameLocator('iframe.live-tab-body:not([hidden])');
    await button(hub,'New meeting options').click();
    await hub.locator('.call-hub-actions .library-popup').getByRole('button',{name:'Schedule meeting',exact:true}).click();
    const schedule=hub.locator('#file-action-dialog');
    await schedule.getByLabel('Title',{exact:true}).fill('Archive pilot');
    await schedule.getByLabel('Start',{exact:true}).fill('2099-06-01T09:30');
    await schedule.getByLabel('Meeting URL',{exact:true}).fill(url);
    await schedule.getByRole('button',{name:'Save',exact:true}).click();
    await schedule.waitFor({state:'hidden'});
    await hub.locator('.meeting-entry-title').filter({hasText:'Archive pilot'}).click();
    const organizer=await hub.getByRole('link',{name:'Call again',exact:true}).getAttribute('href');
    assert.match(organizer,/~[a-f0-9-]{36}$/);
    assert.equal((await post('join',{name:'Guest'})).status,403,'Only the organizer can start a reserved room.');
    const host=await join('Host',1100,organizer);
    const hostTile=host.locator('#tiles #preview');
    await hostTile.getByRole('img',{name:'Microphone off'}).waitFor();
    await hostTile.getByRole('img',{name:'Camera off'}).waitFor();
    assert.equal(await hostTile.locator('.badge').textContent(),'Host (you)');
    await button(host,'More options').click();await button(host,'Assets').click();
    const pick=host.getByLabel('Meeting document',{exact:true});
    await pick.setInputFiles({name:'Totals.csv',mimeType:'text/csv',buffer:Buffer.from('City,Sales\nBoston,320')});
    await host.locator('#asset-draft .scout-worksheet').getByText('Boston').waitFor();
    await button(host,'Remove Totals.csv').click();
    assert.equal(await host.locator('#asset-draft .scout-file-card').count(),0);
    await pick.setInputFiles({
      name:'Agenda.txt',mimeType:'text/plain',buffer:Buffer.from('Review the launch plan.')
    });
    await host.locator('#asset-draft .scout-file-preview pre').waitFor();
    await button(host,'Upload document').click();
    await button(host,'Download Agenda.txt').waitFor();
    const assetId=await host.evaluate(()=>assets.keys().next().value);
    const privateUrl=url.replace('/call.html#','/api/meetings/')+'/assets/'+assetId;
    assert.equal((await host.request.get(privateUrl)).status(),403);
    await button(host,'Meeting chat').click();
    await host.locator('#messages .meeting-attachment .scout-file-open').click();
    await host.locator('.scout-file-viewer pre').waitFor();
    await host.keyboard.press('Escape');
    await host.locator('#message').focus();
    if(process.env.SCOUT_PROOF)await host.locator('#messages .meeting-attachment').screenshot({path:joinPath(process.env.SCOUT_PROOF,'meeting-chat.png')});
    await host.getByLabel('Message',{exact:true}).fill('Bring the figures.');
    await button(host,'Send').click();
    await host.getByText('Bring the figures.',{exact:true}).waitFor();

    const guest=await join('Guest',390);
    for(const participant of [host,guest]){
      await button(participant,'Microphone').click();
      await button(participant,'Camera').click();
    }
    for(const participant of [host,guest]){
      await participant.waitForFunction(async()=>{
        const video=document.querySelector('#tiles .tile:not(#preview) video');
        if(!video?.videoWidth || video.paused || !video.srcObject?.getAudioTracks().some(track=>track.readyState==='live' && !track.muted))return false;
        for(const {pc} of peers.values()){
          const stats=await pc.getStats();
          if([...stats.values()].some(report=>report.type==='inbound-rtp' && report.kind==='audio' && report.packetsReceived>0))return true;
        }
        return false;
      },null,{timeout:20000});
      console.log('Remote audio and video arrived in '+(participant===host?'the host':'the guest')+' browser.');
    }
    for(const participant of [host,guest]){
      await button(participant,'Microphone').click();
      await button(participant,'Camera').click();
    }
    await button(guest,'Participants').click();
    const pin=guest.getByRole('button',{name:/^Pin .* in your view$/});
    await pin.click();
    await guest.locator('#preview').waitFor({state:'hidden'});
    assert.ok(await host.locator('#preview').isVisible());
    await pin.click();
    await guest.locator('#preview').waitFor();
    await button(guest,'More options').click();await button(guest,'Assets').click();
    const pendingAsset=guest.waitForEvent('download');
    await button(guest,'Download Agenda.txt').click();
    const asset=await pendingAsset;
    assert.equal(asset.suggestedFilename(),'Agenda.txt');
    assert.equal(await readFile(await asset.path(),'utf8'),'Review the launch plan.');
    const remoteTile=guest.locator('#tiles .tile:not(#preview)');
    await button(host,'More options').click();await button(host,'Raise hand').click();
    await remoteTile.getByRole('img',{name:'Hand raised'}).waitFor();
    await button(host,'More options').click();await button(host,'Lower hand').click();
    await remoteTile.getByRole('img',{name:'Hand raised'}).waitFor({state:'hidden'});
    await button(guest,'Meeting chat').click();
    await guest.getByText('Bring the figures.',{exact:true}).waitFor();
    await button(host,'Close meeting sidebar').click();
    await guest.getByLabel('Message',{exact:true}).fill('Ready.');
    await button(guest,'Send').click();
    await host.locator('#chat-button[data-unread]').waitFor();
    await button(host,'Meeting chat').click();
    await host.getByText('Ready.',{exact:true}).waitFor();
    await guest.locator('#messages .meeting-attachment .scout-file-preview pre').waitFor();
    const chatAlignment=page=>page.locator('#messages li:not(.meeting-attachment)').evaluateAll(lines=>lines.map(line=>getComputedStyle(line).textAlign));
    assert.deepEqual(await chatAlignment(host),['right','left']);
    assert.deepEqual(await chatAlignment(guest),['left','right']);
    const firstChat=host.locator('#messages li:not(.meeting-attachment)').first();
    await firstChat.locator('button').hover();
    assert.equal(await firstChat.locator('time').isVisible(),true);
    await host.locator('#message').hover();
    assert.equal(await firstChat.locator('time').isVisible(),false);
    const breaks=await host.evaluate(()=>{
      const log=document.querySelector('#messages');
      const original=[...log.children];
      log.replaceChildren();
      try{
        const start=Date.now();
        return [0,299999,599999,900000].map(offset=>{
          appendMeetingEntry({type:'chat',id:'test',name:'Test',text:'Timing',at:start+offset});
          return getComputedStyle(log.lastElementChild,'::before').content!=='none';
        });
      }finally{log.replaceChildren(...original);}
    });
    assert.deepEqual(breaks,[true,false,true,true]);

    await button(host,'More options').click();await button(host,'Meeting notes').click();
    await button(guest,'More options').click();await button(guest,'Meeting notes').click();
    const notes=page=>page.getByLabel('Shared meeting notes');
    await notes(guest).fill('Guest draft');
    await notes(host).fill('Decision: ship Friday.');
    await button(host,'Save notes').click();
    await guest.getByText('View the latest saved notes',{exact:true}).waitFor();
    assert.equal(await notes(guest).inputValue(),'Guest draft');
    await guest.getByText('View the latest saved notes',{exact:true}).click();
    await button(guest,'Replace my draft with latest notes').click();
    assert.equal(await notes(guest).inputValue(),'Decision: ship Friday.');

    const guestOptions=await transcriptMenu(guest);
    assert.equal(await button(guest,'Enable transcription').count(),1);
    await button(guestOptions,'Transcript options').click();
    assert.equal(await host.locator('#captions').getAttribute('aria-pressed'),'false');
    assert.ok(await button(guest,'Share my captions').isDisabled());
    await button(host,'Microphone').click();
    await guest.locator('#captions').click();
    await host.waitForFunction(()=>window.testSpeech);
    await host.evaluate(()=>{
      const result=Object.assign([{transcript:'Host speaking to guest captions'}],{isFinal:false});
      window.testSpeech.onresult({resultIndex:0,results:[result]});
    });
    await guest.locator('#live-caption').filter({hasText:'Host Host speaking to guest captions'}).waitFor();
    assert.ok(await host.locator('#live-caption').isHidden());
    assert.ok(await guest.locator('#transcript-indicator').isHidden());
    await guest.locator('#captions').click();
    await host.waitForFunction(()=>window.testSpeech===null);
    await guest.locator('#close-panel').click();
    await guest.locator('#transcript-button').click();
    await host.waitForFunction(()=>window.testSpeech);
    assert.ok(await guest.locator('#side').isHidden());
    await guest.locator('#transcript-button-options').click();
    await button(guest,'Open transcript').click();
    await host.evaluate(()=>{
      const result=Object.assign([{transcript:'Host speaking to guest transcript'}],{isFinal:true});
      window.testSpeech.onresult({resultIndex:0,results:[result]});
    });
    const liveOnlyLine=guest.locator('#transcript-lines').getByText('Host speaking to guest transcript',{exact:true});
    await liveOnlyLine.waitFor();
    assert.ok(await guest.locator('#live-caption').isHidden());
    assert.equal(await guest.evaluate(()=>transcriptEntries.find(entry=>entry.text==='Host speaking to guest transcript')?.name),'Host');
    await host.evaluate(()=>{
      const result=Object.assign([{transcript:'Keep this speech without a final browser result'}],{isFinal:false});
      window.testSpeech.onresult({resultIndex:0,results:[result]});
    });
    const retainedDraft=guest.locator('#transcript-lines').getByText('Keep this speech without a final browser result',{exact:true});
    await retainedDraft.waitFor();
    await guest.locator('#transcript-button').click();
    await host.waitForFunction(()=>window.testSpeech===null);
    await guest.locator('#transcript-button').click();
    await host.waitForFunction(()=>window.testSpeech);
    await liveOnlyLine.waitFor();
    await retainedDraft.waitFor();
    await guest.locator('#transcript-button').click();
    await guest.locator('#close-panel').click();
    await button(host,'Microphone').click();
    await button(await transcriptMenu(host),'Enable transcription').click();
    await guest.getByText('Transcribing',{exact:true}).waitFor();
    await host.locator('#captions').click();
    await host.locator('#captions[aria-pressed=true]').waitFor();
    await button(guest,'Microphone').click();
    await guest.waitForFunction(()=>window.testSpeech);
    assert.equal(await guest.evaluate(()=>window.testSpeechTrack?.kind),'audio');
    assert.equal(await guest.evaluate(()=>window.testSpeechTrack?.readyState),'live');
    assert.equal(await guest.locator('#transcription-feedback').textContent(),'Listening for speech…');
    for(const page of [host,guest]){
      await page.locator('#transcript-button-options').click();
      await button(page,'Open transcript').click();
    }
    assert.equal(await host.locator('#transcript input,#transcript select').count(),0);
    await guest.evaluate(()=>{
      const interim=[{transcript:'Friday is'}];
      interim.isFinal=false;
      window.testSpeech.onresult({resultIndex:0,results:[interim]});
    });
    await guest.locator('#transcript-lines .transcript-interim').filter({hasText:'Friday is'}).waitFor();
    await guest.evaluate(()=>{
      const result=[{transcript:'Friday is confirmed.'}];
      result.isFinal=true;
      window.testSpeech.onresult({resultIndex:0,results:[result]});
    });
    await host.locator('#transcript-lines li:not(.transcript-interim)').filter({hasText:'confirmed.'}).waitFor();
    await host.locator('#live-caption').filter({hasText:'Guest Friday is confirmed.'}).waitFor();
    await guest.waitForFunction(()=>Date.now()-session.startedAt>3000);
    const stampRows=host.locator('#transcript-lines li').filter({hasText:/Open the|agenda and|review it/});
    await guest.evaluate(()=>{
      const serverNow=session.serverNow;
      const report=(text,elapsed,isFinal=false)=>{
        session.serverNow=session.startedAt+elapsed-Math.floor(performance.now()-session.joinedAt);
        const result=Object.assign([{transcript:text}],{isFinal});
        window.testSpeech.onresult({resultIndex:0,results:[result]});
      };
      report('Open the',100);
      report('Open the agenda and',1100);
      report('Open the agenda and review it.',2100,true);
      session.serverNow=serverNow;
    });
    await stampRows.last().waitFor();
    assert.deepEqual(await stampRows.locator('time.transcript-time').allTextContents(),['0:00','0:01','0:02']);
    assert.deepEqual(await stampRows.locator('button.transcript-line').allTextContents(),['Open the','agenda and','review it.']);
    assert.equal(await stampRows.locator('.transcript-speaker').count(),1);
    await guest.evaluate(()=>{
      const interim=[{transcript:'Ship the notes today.'}];
      interim.isFinal=false;
      window.testSpeech.onresult({resultIndex:0,results:[interim]});
      window.testSpeech.onspeechend();
    });
    await host.locator('#transcript-lines li:not(.transcript-interim)').filter({hasText:'Ship the notes today.'}).waitFor();
    await guest.evaluate(()=>{
      const phrase=(text,index,results)=>{
        window.testSpeech.onresult({resultIndex:index,results});
      };
      const chunk=text=>Object.assign([{transcript:text,confidence:0}],{isFinal:true});
      phrase('yo did',0,[chunk('yo did')]);
      phrase('yo did you',1,[chunk('yo did'),chunk('yo did you')]);
      phrase('yo did you get a file',2,[chunk('yo did'),chunk('yo did you'),chunk('yo did you get a file')]);
    });
    await host.locator('#transcript-lines li:not(.transcript-interim)').filter({hasText:'yo did you get a file'}).waitFor();
    assert.equal(await host.evaluate(()=>transcriptEntries.filter(entry=>entry.text.startsWith('yo did')).map(entry=>entry.text).join('|')),'yo did you get a file');
    assert.equal(await host.locator('#transcript-lines button.transcript-line').filter({hasText:/^yo did$/}).count(),0);
    await guest.evaluate(()=>{
      const chunk=text=>Object.assign([{transcript:text}],{isFinal:true});
      window.testSpeech.onresult({resultIndex:0,results:[chunk('Thanks')]});
      window.testSpeech.onresult({resultIndex:1,results:[chunk('Thanks'),chunk('Sounds good')]});
    });
    await host.locator('#transcript-lines').getByText('Sounds good',{exact:true}).waitFor();
    assert.equal(await host.evaluate(()=>transcriptEntries.filter(entry=>entry.text==='Thanks' || entry.text==='Sounds good').map(entry=>entry.text).join('|')),'Thanks|Sounds good');
    await guest.evaluate(()=>{
      const chunk=text=>Object.assign([{transcript:text}],{isFinal:true});
      window.testSpeech.onresult({resultIndex:0,results:[chunk('okay much better')]});
      window.testSpeech.onresult({resultIndex:1,results:[chunk('okay much better'),chunk('much better')]});
      window.testSpeech.onresult({resultIndex:2,results:[chunk('okay much better'),chunk('much better'),chunk('better')]});
    });
    await host.locator('#transcript-lines').getByText('okay much better',{exact:true}).waitFor();
    assert.equal(await host.evaluate(()=>transcriptEntries.filter(entry=>/better/.test(entry.text)).map(entry=>entry.text).join('|')),'okay much better');
    await guest.evaluate(()=>window.testSpeech.onend());
    await guest.waitForFunction(()=>window.testSpeechTrack?.kind==='audio');
    await button(host,'Microphone').click();
    await host.waitForFunction(()=>window.testSpeechTrack?.kind==='audio');
    await host.evaluate(()=>{
      const result=[{transcript:'you see whats happening'}];
      result.isFinal=true;
      window.testSpeech.onresult({resultIndex:0,results:[result]});
    });
    await guest.locator('#transcript-lines').getByText('you see whats happening',{exact:true}).waitFor();
    await guest.waitForTimeout(300);
    await guest.evaluate(()=>{
      const result=[{transcript:'you see whats happening'}];
      result.isFinal=true;
      window.testSpeech.onresult({resultIndex:0,results:[result]});
    });
    await guest.waitForTimeout(400);
    assert.equal(await host.evaluate(()=>transcriptEntries.filter(entry=>entry.text==='you see whats happening').map(entry=>entry.name).join('|')),'Host');
    await host.evaluate(()=>{
      const interim=[{transcript:'My name is Host'}];
      interim.isFinal=false;
      window.testSpeech.onresult({resultIndex:0,results:[interim]});
    });
    await host.locator('#transcript-lines .transcript-interim').filter({hasText:'My name is Host'}).waitFor();
    assert.equal(await host.locator('#caption-speaker').textContent(),'Host');
    assert.equal(await host.locator('#preview.speaking').evaluate(tile=>getComputedStyle(tile,'::after').borderTopStyle),'solid');
    const guestInterim=guest.waitForResponse(response=>response.url().endsWith('/caption') && response.ok());
    await guest.evaluate(()=>{
      const interim=[{transcript:'Guest is talking over'}];
      interim.isFinal=false;
      window.testSpeech.onresult({resultIndex:0,results:[interim]});
    });
    await guestInterim;
    await host.locator('#transcript-lines .transcript-interim').filter({hasText:'My name is Host'}).waitFor();
    await host.locator('#transcript-lines .transcript-interim').filter({hasText:'Guest is talking over'}).waitFor();
    await host.locator('#live-caption').filter({hasText:'Guest Guest is talking over'}).waitFor();
    await host.evaluate(()=>{
      const result=[{transcript:'My name is Host.'}];
      result.isFinal=true;
      window.testSpeech.onresult({resultIndex:0,results:[result]});
    });
    await guest.locator('#transcript-lines li').filter({hasText:'My name is Host.'}).waitFor();
    assert.match(await guest.locator('#transcript-lines li').filter({hasText:'My name is Host.'}).textContent(),/Host/);
    await host.locator('#live-caption').filter({hasText:'Guest Guest is talking over'}).waitFor();
    await host.locator('#captions').click();
    assert.equal(await host.locator('#captions').getAttribute('aria-pressed'),'false');
    assert.ok(await host.locator('#live-caption').isHidden());
    assert.ok(await host.locator('#transcript-lines').isVisible());
    await button(host,'Meeting chat').click();
    assert.ok(await host.locator('#chat').isVisible());
    assert.ok(await host.locator('#transcript').isHidden());
    await host.locator('#captions').click();
    await host.locator('#live-caption').waitFor();
    assert.ok(await host.locator('#chat').isVisible());
    await host.getByRole('tab',{name:'Transcript',exact:true}).click();
    assert.ok(await host.locator('#transcript-lines li:not(.transcript-interim)').filter({hasText:'Ship the notes today.'}).isVisible());
    await button(guest,'Microphone').click();
    await guest.waitForFunction(()=>window.testSpeech===null);
    await button(guest,'Microphone').click();
    await guest.waitForFunction(()=>window.testSpeech);
    await button(await transcriptMenu(host),'Stop transcription').click();
    await guest.waitForFunction(()=>!roomInfo.transcribing && window.testSpeech);
    await host.locator('#captions').click();
    await guest.waitForFunction(()=>window.testSpeech===null);

    await button(host,'More options').click();const archiveDownload=host.waitForEvent('download');
    await button(host,'Download meeting archive').click();
    const archiveBytes=await readFile(await (await archiveDownload).path());
    assert.equal(archiveBytes.subarray(0,2).toString(),'PK');
    await button(host,'Participants').click();
    await button(host,'End meeting for everyone').click();
    await button(host,'End meeting').click();
    await button(guest,'Join now').waitFor();
    const guestExit=guest.getByRole('region',{name:'Meeting exit'});
    await guestExit.getByText('This meeting has ended.',{exact:true}).waitFor();
    assert.equal(await guestExit.getByRole('button',{name:'Rejoin meeting'}).count(),0);
    await guestExit.getByRole('button',{name:'Dismiss meeting notice'}).click();
    for(const [label,content] of [['chat','Ready.'],['transcript','Friday is confirmed.'],['notes','Decision: ship Friday.']]){
      await button(guest,'Download '+label).waitFor();
      const pending=guest.waitForEvent('download',{timeout:15000});
      await button(guest,'Download '+label).click();
      assert.ok((await readFile(await (await pending).path(),'utf8')).includes(content));
    }
    await button(hub,'Back to meetings').click();
    await button(hub,'New meeting options').click();
    await button(hub.locator('.call-hub-actions'),'New meeting').click();
    const call=workspace.frameLocator('#meeting-call-frame');
    await call.getByRole('button',{name:'Start meeting',exact:true}).waitFor();
    await workspace.locator('#meeting-call-back').click();
    await workspace.locator('#meeting-call-stage').waitFor({state:'hidden'});
    // Archive import and per-call history live in the record editor, not the meeting reader.
    const editPilot=()=>hub.locator('body').evaluate(()=>editRecord(
      workspaceRecords.find(record=>record.type==='meeting' && record.title==='Archive pilot')
    ));
    await editPilot();
    const picker=workspace.waitForEvent('filechooser');
    await button(hub,'Import meeting archive').click();
    await (await picker).setFiles({name:'meeting.zip',mimeType:'application/zip',buffer:archiveBytes});
    await button(hub,'Download meeting archive').waitFor();
    const imported=await hub.getByLabel('Content',{exact:true}).inputValue();
    assert.match(imported,/Decision: ship Friday\./);
    assert.match(imported,/Friday is confirmed\./);
    const retained=await hub.locator('body').evaluate(async()=>{
      const note=files.find(item=>item.meetingArchiveKey);
      const stored=await readOfficeArchive(await readOfficeRevision(note.meetingArchiveKey));
      const {manifest}=await inspectArchive(await makeWorkspaceBackup());
      return {
        asset:await (await stored.read('assets/1-Agenda.txt',1000)).text(),
        transcript:await (await stored.read('transcript.txt',1000)).text(),
        backedUp:manifest.blobs.some(item=>item.key===note.meetingArchiveKey)
      };
    });
    assert.equal(retained.asset,'Review the launch plan.');
    assert.match(retained.transcript,/Friday is confirmed\./);
    assert.ok(retained.backedUp);
    const replacement=await join('New host',1100,organizer);
    assert.equal(replacement.url(),url);
    await button(replacement,'More options').click();await button(replacement,'Assets').click();
    assert.equal(await replacement.locator('#asset-list li').count(),0);
    await button(replacement,'Meeting chat').click();
    assert.equal(await replacement.locator('#messages li').count(),0);
    await button(replacement,'More options').click();await button(replacement,'Meeting notes').click();
    await replacement.getByLabel('Shared meeting notes').fill('Saved automatically.');
    await button(replacement,'More options').click();await button(replacement,'Assets').click();
    await replacement.getByLabel('Meeting document',{exact:true}).setInputFiles({
      name:'Followup.txt',mimeType:'text/plain',buffer:Buffer.from('One more item.')
    });
    await button(replacement,'Upload document').click();
    await button(replacement,'Download Followup.txt').waitFor();
    const minutes=await hub.locator('body').evaluate(async()=>{
      const doc=create('Doc','Minutes','Inline Word preview');
      return Array.from(new Uint8Array(await nativeExport.Doc[3](doc).arrayBuffer()));
    });
    await replacement.getByLabel('Meeting document',{exact:true}).setInputFiles({
      name:'Minutes.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:Buffer.from(minutes)
    });
    await button(replacement,'Upload document').click();
    await button(replacement,'Download Minutes.docx').waitFor();
    await replacement.locator('#close-panel').click();
    await button(replacement,'Microphone').click();
    await button(replacement,'Record meeting').click();
    await replacement.waitForFunction(()=>roomInfo.recording && recording?.state==='recording');
    assert.equal(await replacement.locator('#transcript-button').getAttribute('aria-pressed'),'false');
    assert.ok(await replacement.locator('#transcript-indicator').isHidden());
    assert.ok(await replacement.locator('#side').isHidden());
    await replacement.locator('#transcript-button').click();
    assert.ok(await replacement.locator('#side').isHidden());
    await replacement.locator('#transcript-button-options').click();
    await button(replacement,'Open transcript').click();
    await replacement.waitForFunction(()=>window.testSpeech);
    await replacement.evaluate(()=>{
      const result=[{transcript:'Saved transcript line.'}];result.isFinal=true;
      window.testSpeech.onresult({resultIndex:0,results:[result]});
    });
    await replacement.locator('#transcript-lines').getByText('Saved transcript line.').waitFor();
    await replacement.evaluate(()=>new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>reject(Error('Recorder produced no media frames')),5000);
      recording.addEventListener('dataavailable',()=>{clearTimeout(timer);resolve();},{once:true});
      recording.requestData();
    }));
    await button(replacement,'Participants').click();
    await button(replacement,'End meeting for everyone').click();
    await button(replacement,'End meeting').click();
    await replacement.getByText('This meeting has ended.',{exact:true}).waitFor({timeout:20000});
    assert.equal(await replacement.getByRole('button',{name:'Rejoin meeting'}).count(),0);
    await workspace.getByRole('navigation',{name:'Apps'}).getByRole('button',{name:'Meetings',exact:true}).click();
    await editPilot();
    await schedule.locator('.meeting-archives details summary').first().click();
    await hub.getByText('Saved automatically.',{exact:true}).waitFor();
    await hub.locator('.meeting-transcript-review').getByText(/Saved transcript line/).waitFor();
    await button(hub,'Followup.txt').click();
    await hub.locator('pre:not(.scout-file-preview pre)').filter({hasText:'One more item.'}).waitFor();
    await button(hub,'Play recording 1').click();
    const player=hub.locator('video[aria-label="Recording 1"]');
    await player.waitFor();
    await player.evaluate(async video=>{
      await video.play();
      if(!video.videoWidth)throw Error('The recording has no playable video.');
    });
    const recordingDownload=workspace.waitForEvent('download');
    await button(hub,'Download recording 1').click();
    assert.ok((await readFile(await (await recordingDownload).path())).length>0);
    await button(hub,'Minutes.docx').click();
    const preview=hub.locator('iframe[title="Minutes.docx preview"]');
    await preview.waitFor({timeout:90000});
    assert.equal(await preview.evaluate(async frame=>(await (await fetch(frame.src)).blob()).slice(0,5).text()),'%PDF-');
    await button(hub,'Followup.txt').click();
    await hub.locator('pre:not(.scout-file-preview pre)').filter({hasText:'One more item.'}).waitFor();
    assert.equal(await preview.count(),0);
    assert.equal(await player.count(),1);
    const archivePath=url.replace('/call.html#','/api/meetings/')+'/archive';
    assert.equal((await guest.request.get(archivePath)).status(),404);
    console.log('Meeting assets, tile indicators, chat, notes, captions, host ending and exports passed.');
  } finally {
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
}

main().catch(error=>{console.error(error);process.exitCode=1;});

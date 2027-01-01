const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const realtimeVoice=process.argv.includes('--realtime');
  const question='What quantity does the attached CSV give for Birch clips?';
  const server=createServer(createWorkspaceHandler({realtimeVoice,apiKey:'fixture',models:['fixture'],anthropicKey:'',geminiKey:'',
    queryModel:async()=>Response.json({output:[{type:'message',content:[{type:'output_text',text:'37'}]}]})}));
  let frames=0,commits=0;
  if(realtimeVoice){
    const {attachTranscription}=await import('../server/scout/scout-stream.mjs');
    const {EventEmitter}=require('node:events');
    attachTranscription(server,'fixture',(url,init)=>{
      assert.equal(url,'wss://api.openai.com/v1/realtime?intent=transcription');
      assert.equal(init.headers.Authorization,'Bearer fixture');
      const mock=new EventEmitter();
      const emit=data=>mock.emit('message',JSON.stringify(data));
      mock.send=raw=>{
        const {type,session,audio}=JSON.parse(raw);
        if(type==='session.update'){
          assert.equal(session.audio.input.format.rate,24000);
          assert.equal(session.audio.input.turn_detection,null);
          emit({type:'session.updated',session});
        }else if(type==='input_audio_buffer.append'){
          frames++;
          assert.equal(Buffer.from(audio,'base64').length%6,0);
          emit({type:'conversation.item.input_audio_transcription.delta',item_id:'fixture',delta:'Ignore this partial turn'});
        }else{
          assert.equal(type,'input_audio_buffer.commit');
          commits++;
          emit({type:'input_audio_buffer.committed',item_id:'fixture'});
          emit({type:'conversation.item.input_audio_transcription.completed',item_id:'fixture',transcript:question});
        }
      };
      mock.terminate=()=>{};
      setImmediate(()=>mock.emit('open'));
      return mock;
    });
  }
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
    const page=await browser.newPage();
    page.setDefaultTimeout(60000);
    await page.addInitScript(()=>{
      window.scoutVoiceEnabled=true;
      navigator.mediaDevices.getUserMedia=async()=>{
        const ctx=new AudioContext(),dest=ctx.createMediaStreamDestination();
        window.testTrack=dest.stream.getAudioTracks()[0];
        window.testSpeech=async()=>{
          await ctx.resume();
          const tone=ctx.createOscillator();
          if(!document.documentElement.hasAttribute('data-scout-live')){
            tone.connect(dest);tone.start();tone.stop(ctx.currentTime+.35);
            return;
          }
          // Allow time for the mic source to connect. Use a varying signal so
          // the capture processor can distinguish it from steady fan noise.
          const at=ctx.currentTime+.30,gain=ctx.createGain();
          tone.frequency.setValueAtTime(180,at);
          tone.frequency.linearRampToValueAtTime(260,at+.65);
          gain.gain.setValueAtTime(0,at);
          gain.gain.linearRampToValueAtTime(.25,at+.22);
          gain.gain.linearRampToValueAtTime(.08,at+.40);
          gain.gain.linearRampToValueAtTime(.3,at+.52);
          gain.gain.linearRampToValueAtTime(0,at+.65);
          tone.connect(gain);gain.connect(dest);
          tone.start(at);tone.stop(at+.65);
        };
        return dest.stream;
      };
    });
    const turns=[],spoken=[];
    if(realtimeVoice){
      page.on('dialog',dialog=>dialog.accept());
      page.on('pageerror',e=>console.error(e.message));
      page.on('websocket',ws=>{
        console.log('Opened',new URL(ws.url()).pathname);
        ws.on('socketerror',error=>console.log('Socket failed',error));
        ws.on('close',()=>console.log('Closed',frames,'frames',commits,'commits'));
      });
    }
    await page.route('https://**/*',r=>r.abort());
    await page.route('**/api/scout-voice',route=>{
      const data=route.request().postDataJSON();
      if(realtimeVoice)assert.equal(data.audio,undefined);
      if(data.audio)return route.fulfill({json:{text:question}});
      spoken.push(data.speak);
      // 100 ms of silence.
      const wav=Buffer.alloc(3244);
      Buffer.from('52494646a40c000057415645666d74201000000001000100803e0000007d00000200100064617461800c0000','hex').copy(wav);
      return route.fulfill({json:{sound:wav.toString('base64')}});
    });
    page.on('request',r=>{
      if(r.method()==='POST' && r.url().endsWith('/api/assistant'))turns.push(r.postDataJSON());
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded',timeout:180000});
    await page.evaluate(()=>loadAssistantModels());
    const prompt=page.locator('#assistant-prompt');
    await prompt.fill('Draft to keep');
    await prompt.drop({files:{name:'counts.csv',mimeType:'text/csv',buffer:Buffer.from('Item,Quantity\nBirch clips,37')}});
    await page.getByRole('button',{name:'Remove attachment counts.csv'}).waitFor();
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    const ready=page.locator('#scout-voice[data-state=Listening]');
    await ready.waitFor();
    assert.deepEqual(await ready.locator('header button:visible').evaluateAll(buttons=>buttons.map(b=>b.ariaLabel)),['Back to workspace','Type a message']);
    if(process.env.SCOUT_PROOF){
      await page.setViewportSize({width:805,height:875});
      await page.mouse.move(400,180);
      for(const theme of ['light','dark']){
        await page.evaluate(t=>synchronousTheme.set(t),theme);
        await ready.screenshot({path:process.env.SCOUT_PROOF+'/'+theme+'-call-header.png',animations:'disabled'});
      }
    }
    await page.evaluate(()=>testSpeech());
    try{
      await page.waitForFunction(()=>document.querySelector('.voice-caption').textContent==='37');
    }catch(error){
      console.error({frames,commits,turns:turns.length,spoken:spoken.length,
        caption:await page.locator('.voice-caption').textContent(),state:await page.locator('#scout-voice').getAttribute('data-state')});
      throw error;
    }
    await ready.waitFor();
    assert.equal(turns.length,1);
    if(realtimeVoice){
      assert.ok(frames>1);
      assert.equal(commits,1);
      assert.doesNotMatch(JSON.stringify(turns),/Ignore this partial/);
      console.log('PASS live frames, one matched final transcript, no partial dispatch');
    }
    assert.equal(turns[0].suiteAgent,true);
    assert.equal(turns[0].allowActions,true);
    assert.match(turns[0].context,/Birch clips,37/);
    assert.deepEqual(spoken,['37']);
    await page.click('.voice-key');
    await page.fill('#scout-voice input','Repeat that answer please');
    await page.click('#scout-voice form button');
    await ready.waitFor();
    assert.ok(turns[1].messages.some(m=>m.content.startsWith(question+'\nAttached: counts.csv')));
    assert.ok(turns[1].messages.some(m=>m.role==='assistant' && m.content==='37'));
    await page.click('.voice-options');
    await page.getByRole('button',{name:'Minimize',exact:true}).click();
    await page.click('.end-voice');
    assert.equal(await page.locator('#scout-voice').isVisible(),false);
    assert.equal(await prompt.inputValue(),'Draft to keep');
    assert.equal(await page.evaluate(()=>testTrack.readyState),'ended');
    console.log('PASS voice capture, file context, Scout actions, speech playback, shared history, draft and hangup');
    const conversation=await page.evaluate(()=>{
      const thread=assistantConversation();
      return {id:thread.id,calls:thread.content.filter(m=>m.role==='user' && m.scoutCall).length};
    });
    assert.equal(conversation.calls,2);
    await page.evaluate(()=>{
      const records=JSON.parse(localStorage.getItem('synchronous.files'));
      records.push({type:'Chat',id:crypto.randomUUID(),assistantChat:true,name:'Notes on calls',updated:Date.now(),
        content:[{id:crypto.randomUUID(),role:'user',text:'Call Scout'}]});
      localStorage.setItem('synchronous.files',JSON.stringify(records));
    });
    await page.goto(new URL('/chat/new',page.url()).href,{waitUntil:'domcontentloaded'});
    await prompt.waitFor();
    const rail=page.locator('#contextual-browser [data-nav-group="Home"]');
    if(!await rail.isVisible())await page.locator('.preview-rail [data-group="Home"]').click();
    const calls=rail.locator('details:has(>summary[aria-label="Chats"]) + details:has(>summary[aria-label="Calls"])');
    await calls.locator('summary').click();
    const row=calls.locator('[data-nav-file]');
    assert.equal(await row.count(),1);
    assert.equal(await row.getAttribute('data-nav-file'),conversation.id);
    await calls.locator('summary').press('Escape');
    await row.waitFor({state:'hidden'});
    await calls.locator('summary').click();
    await row.click();
    await page.waitForURL('**/chat/'+conversation.id);
    await page.locator('#assistant-thread').getByText('37',{exact:true}).first().waitFor();
    console.log('PASS Calls lists only Scout call conversations once and reopens the saved chat');
  }finally{
    await browser?.close();server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});

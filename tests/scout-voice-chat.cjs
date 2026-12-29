const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],anthropicKey:'',geminiKey:'',
    queryModel:async()=>Response.json({output:[{type:'message',content:[{type:'output_text',text:'37'}]}]})}));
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
        window.testSpeech=()=>{
          const tone=ctx.createOscillator();
          tone.connect(dest);tone.start();tone.stop(ctx.currentTime+.35);
        };
        return dest.stream;
      };
    });
    const turns=[],spoken=[];
    const question='What quantity does the attached CSV give for Birch clips?';
    await page.route('https://**/*',r=>r.abort());
    await page.route('**/api/scout-voice',route=>{
      const data=route.request().postDataJSON();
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
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded'});
    await page.evaluate(()=>loadAssistantModels());
    const prompt=page.locator('#assistant-prompt');
    await prompt.fill('Draft to keep');
    await prompt.drop({files:{name:'counts.csv',mimeType:'text/csv',buffer:Buffer.from('Item,Quantity\nBirch clips,37')}});
    await page.getByRole('button',{name:'Remove attachment counts.csv'}).waitFor();
    await page.click('#scout-voice-launch');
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
    await page.waitForFunction(()=>document.querySelector('.voice-caption').textContent==='37');
    await ready.waitFor();
    assert.equal(turns.length,1);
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
  }finally{
    await browser?.close();server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1});

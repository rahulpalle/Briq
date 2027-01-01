// Exercise the actual workspace, voice call and shared room with deterministic
// model and speech responses. No account, remote provider or hardware required.
const assert=require('node:assert/strict');
const {mkdtemp,rm,mkdir}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const road='Crew A can pave a road in 12 days, and Crew B can pave the same road in 18 days. Both crews start working together, but Crew A leaves after 4 days. How many additional days does Crew B need to finish the remaining work alone?';
const circle='A circle in the first quadrant is tangent to both the x-axis and the y-axis. It also passes through the point (9, 2). What are the two possible radii of the circle?';
const days='Crew B needs **8 additional days** to finish the road.\n\nIn 4 days, the crews pave \\(4/12+4/18=5/9\\) of the road. That leaves \\(4/9\\) for Crew B.\n\nDivide the work left by Crew B’s daily rate of \\(1/18\\) of the road.\n\\[\n\\frac{4}{9}\\div\\frac{1}{18}=8\\,\\text{days}\n\\]';
const radii='The two possible radii are **5 units** and **17 units**.\n\nThe center \\((r,r)\\) is one radius from each axis and from the point \\((9,2)\\).\n\\[\n(9-r)^2+(2-r)^2=r^2\n\\]\nExpand and complete the square to get \\((r-11)^2=36\\).\n\\[r=11\\pm\\sqrt{36}=11\\pm6\\]\nBoth radii are positive, so both circles fit.';
const proof=process.env.SCOUT_PROOF;
const shot=async (locator,name)=>{if(proof)await locator.screenshot({path:join(proof,name+'.png'),animations:'disabled'});};
async function themes(page,locator,name,count){
  await locator.locator('.scout-math svg').nth(count-1).waitFor({timeout:8000});
  const colors=[];
  for(const theme of ['light','dark']){
    await page.evaluate(t=>synchronousTheme.set(t),theme);
    await page.waitForTimeout(240);
    const results=await locator.evaluate(el=>{
      const math=[...el.querySelectorAll('.scout-math')];
      const widths=math.map(m=>{
        const svg=m.querySelector('svg');
        if(!svg)return 0;
        return svg.getBoundingClientRect().width/(parseFloat(svg.style.width)*parseFloat(getComputedStyle(svg).fontSize));
      });
      return {widths,color:getComputedStyle(math[0].querySelector('svg')).color,
        overflow:el.scrollWidth-el.clientWidth,
        missing:math.filter(m=>!m.querySelector('svg') || m.querySelector('svg').getBoundingClientRect().height<6).map(m=>m.outerHTML.slice(0,150)),
        labels:math.map(m=>m.ariaLabel),display:el.querySelectorAll('.scout-equation svg').length};
    });
    assert.deepEqual(results.missing,[]);
    assert.ok(results.widths.every(ratio=>ratio>.97 && ratio<1.03),name+' SVG sizing '+results.widths.join(', '));
    assert.ok(results.overflow<3,name+' overflows '+results.overflow);
    assert.ok(results.display>0);
    assert.doesNotMatch(results.labels.join(' '),/[\\^{}]/);
    colors.push(results.color);
    await shot(locator,name+'-'+theme);
  }
  assert.notEqual(...colors);
}
(async()=>{
  const {createLocalMeeting}=await import('../meeting-scout-local.mjs');
  const dir=await mkdtemp(join(tmpdir(),'scout-math-'));
  if(proof)await mkdir(proof,{recursive:true});
  const spoken=[],meetingVoice=[],errors=[];
  let response=days;
  const server=createLocalMeeting({apiKey:'fixture',models:['fixture'],
    queryModel:async()=>Response.json({output:[{type:'message',content:[{type:'output_text',text:response}]}]}),
    meetingNetworkConfig:{meetingParticipant:{voice:async text=>{meetingVoice.push(text);return null;}},askShared:async()=>radii},
    meetingArchiveDirectory:dir,collabDirectory:join(dir,'collab')});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      args:['--mute-audio','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
    async function page(){
      const p=await browser.newPage({viewport:{width:1260,height:1120},permissions:['microphone','camera']});
      p.setDefaultTimeout(30000);
      p.setDefaultNavigationTimeout(90000);
      p.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
      await p.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
      await p.addInitScript(()=>{
        window.scoutVoiceEnabled=true;
        window.SpeechRecognition=window.MeetingCaptionEngine=class{start(){this.onaudiostart?.();}abort(){}};
        window.narrations=[];
        window.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
        speechSynthesis.getVoices=()=>[{localService:true,lang:'en-US',voiceURI:'fixture'}];
        speechSynthesis.speak=u=>{narrations.push(u.text);u.onstart?.();u.onend?.();};
      });
      return p;
    }
    const p=await page();
    await p.addInitScript(()=>{
      // Chromium's fake microphone emits a tone that can interrupt playback.
      navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream;
    });
    await p.route('**/api/scout-voice',r=>{
      const data=r.request().postDataJSON();
      if(data.audio)return r.fulfill({json:{text:''}});
      spoken.push(data.speak);
      const wav=Buffer.alloc(3244);
      Buffer.from('52494646a40c000057415645666d74201000000001000100803e0000007d00000200100064617461800c0000','hex').copy(wav);
      return r.fulfill({json:{sound:wav.toString('base64')}});
    });
    await p.goto(origin+'/chat/new',{waitUntil:'domcontentloaded'});
    await p.evaluate(()=>loadAssistantModels());
    const field=p.locator('#assistant-prompt');
    const source='Incline \\(\\theta = 30^\\circ\\), \\(\\mu_k = 0.20\\).\nSpring \\(k = 500\\text{ N/m}\\). Use \\(g = 9.8\\text{ m/s}^2\\).';
    await field.fill('Given: ');
    await field.evaluate((field,text)=>{
      const clipboardData=new DataTransfer();
      clipboardData.setData('text/plain',text);
      field.dispatchEvent(new ClipboardEvent('paste',{clipboardData,bubbles:true,cancelable:true}));
    },source);
    assert.equal(await field.inputValue(),'Given: Incline θ = 30°, μₖ = 0.20.\nSpring k = 500 N/m. Use g = 9.8 m/s².');
    await field.evaluate(()=>document.execCommand('undo'));
    assert.equal(await field.inputValue(),'Given: ');
    await field.pressSequentially('x^2 and \\(\\theta = 30^\\circ\\)');
    assert.equal(await field.inputValue(),'Given: x² and θ = 30°');
    await field.pressSequentially(', x^1/2 and y^24');
    assert.equal(await field.inputValue(),'Given: x² and θ = 30°, √(x) and y²⁴');
    await field.pressSequentially(', 9.8 m/s^2 and x^2.5');
    assert.match(await field.inputValue(),/9\.8 m\/s² and x\^2\.5$/);
    if(proof)await field.screenshot({path:join(proof,'composer.png')});
    await field.fill('');
    console.log('PASS math typing, multiline paste and undo');
    const log=p.locator('#assistant-thread');
    for(const [question,answer] of [[road,days],[circle,radii]]){
      response=answer;
      const saved=await p.evaluate(async prompt=>{await sendAssistantMessage(prompt);return assistantConversation().content.at(-1).text;},question);
      assert.equal(saved,answer);
    }
    await themes(p,log,'chat',9);
    const last=log.locator('.assistant-assistant').last();
    assert.equal(await last.locator('p strong').count(),2);
    await last.hover();
    await last.getByRole('button',{name:'Answer only'}).click();
    assert.equal(await last.locator('.scout-equation:visible').count(),0);
    await last.hover();
    await last.getByRole('button',{name:'Show work'}).click();
    await last.hover();
    await last.getByRole('button',{name:'Read aloud'}).click();
    assert.match(await p.evaluate(()=>narrations.join(' ')),/squared/);
    await p.setViewportSize({width:375,height:812});
    await themes(p,log,'chat-mobile',9);
    const edges=await p.evaluate(async()=>{
      const sample=document.createElement('p');
      sample.style.width='220px';
      document.body.append(sample);
      appendScoutText(sample,'\x60x^2\x60 **\\(a_i*b_i\\)** [source](https://example.org/x^2) and $19.99\n\n\\[\\frac{1}{2}+3+4+5+6+7+8+9+10+11+12+13+14+15+16=136.5\\]\n\\(\\href{javascript:alert(1)}{bad}\\) \\(\\badcommand{<img src=x>}\\)');
      await MathJax.tex2svgPromise('x');
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const wide=sample.querySelector('.scout-wide');
      const result=[sample.querySelector('code').textContent,sample.querySelectorAll('a').length,
        !!sample.querySelector('strong .scout-math svg'),!!sample.querySelector('img,script,svg a'),
        sample.textContent.includes('$19.99'),!!wide && wide.scrollWidth>wide.clientWidth && sample.scrollWidth<=221];
      sample.remove();
      return result;
    });
    assert.deepEqual(edges,['x^2',1,true,false,true,true]);
    await p.setViewportSize({width:1260,height:960});
    console.log('PASS Chat, mobile, read aloud, work visibility and source preservation');
    response=days;
    await p.click('#scout-voice-launch');
    await p.click('#scout-call-start');
    await p.locator('#scout-voice[data-state=Listening]').waitFor();
    await p.click('.voice-key');
    await p.fill('#scout-voice input','Explain the remaining road work in detail');
    const explanation=p.waitForRequest(r=>r.url().endsWith('/api/scout-voice') && r.method()==='POST' && /divided by/.test(r.postDataJSON().speak));
    await p.click('#scout-voice form button');
    await themes(p,p.locator('#scout-voice .voice-panel'),'call',4);
    await p.locator('#scout-voice[data-state=Listening]').waitFor();
    await explanation;
    assert.match(spoken.join(' '),/4 over 9 divided by 1 over 18/);
    assert.doesNotMatch(spoken.join(' '),/[\\^{}*]/);
    await p.close();
    console.log('PASS Voice call visual result and speech request');
    const key=randomUUID(),secret=randomUUID();
    const result=await fetch(origin+'/api/meetings/'+key+'/reserve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({secret})});
    assert.equal(result.status,200);
    async function joinRoom(host){
      const r=await page();
      await r.goto(origin+'/call.html#'+key+(host?'~'+secret:''));
      await r.waitForFunction(()=>window.roomScout);
      if(host)await r.click('#access-public');else await r.fill('#name','Guest');
      await r.click('#join-submit');await r.locator('#stage').waitFor();await r.click('#chat-button');
      return r;
    }
    const host=await joinRoom(true),guest=await joinRoom(false);
    await host.fill('#message','@Scout join');await host.press('#message','Enter');
    await guest.locator('#ms-tile').waitFor();
    if(!await host.evaluate(()=>state().audio))await host.click('#audio');
    await host.waitForFunction(()=>state().audio && roomScout.sharing());
    await host.evaluate(()=>request('caption',{text:'Hey Scout, explain the two possible circle radii',participant:roomScout.sharing(),utterance:crypto.randomUUID(),revision:1}));
    for(const [r,role] of [[host,'host'],[guest,'guest']]){
      const item=r.locator('#messages .scout-math-reply').last();
      await themes(r,item,'meeting-'+role,5);
      assert.equal(await item.getAttribute('data-source'),radii);
      assert.match(await r.evaluate(()=>narrations.join(' ')),/square root of/);
    }
    assert.match(meetingVoice.join(' '),/squared/);
    assert.doesNotMatch(meetingVoice.join(' '),/[\\^{}*]/);
    await guest.evaluate(a=>showMeetingScoutReply(a),days);
    await themes(guest,guest.locator('#scout-reply-text'),'meeting-private',4);
    assert.deepEqual(errors,[]);
    console.log('PASS Host, guest, private reply, room audio and fallback speech');
  }catch(error){
    if(browser)for(const ctx of browser.contexts())for(const p of ctx.pages()){
      console.error(await p.evaluate(()=>[location.pathname,document.querySelectorAll('.scout-math svg').length,[...document.querySelectorAll('.scout-math:not(:has(svg))')].slice(-3).map(x=>x.outerHTML.slice(0,144)),document.querySelector('#messages')?.innerText.slice(-220),document.querySelector('.voice-caption')?.innerText]));
    }
    throw error;
  }finally{
    await browser?.close();server.close();
    await rm(dir,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});

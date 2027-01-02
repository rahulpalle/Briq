// Exercise the actual workspace, voice call and shared room with deterministic
// model and speech responses. No account, remote provider or hardware required.
const assert=require('node:assert/strict');
const {mkdtemp,rm,mkdir}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');
const compareQuestion='Compare monthly fees and storage. North costs $9 for 50 GB. West costs $15 for 100 GB.';
const comparison='North costs **$6 less per month**.\n\n| Option | Storage | Monthly cost |\n|-|-:|-:|\n| North | 50 GB | $9 |\n| West | 100 GB | $15 |';
async function checkComparison(reply){
  const cells=reply.locator('tbody td,[role=cell]');
  await cells.nth(5).waitFor({timeout:9500});
  assert.deepEqual(await cells.allTextContents(),['North','50 GB','$9','West','100 GB','$15']);
  assert.ok(await cells.nth(2).evaluate(el=>['end','right'].includes(getComputedStyle(el).textAlign)));
  assert.ok(await cells.nth(0).evaluate(el=>['start','left'].includes(getComputedStyle(el).textAlign)));
  assert.ok(await reply.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
}
const trainQuestion='A train covers 96 km in 2 hours. Its speed drops by 25%. How far will it go in the next 3 hours?';
const train='The train covers **108 km**.\n\n'+
  '**Initial speed**\n\\[96 \\div 2 = 48\\] km/h\n'+
  'Reduced speed: 48 × 0.75 = 36 km/h\n'+
  'Distance — 36 × 3 = 108 km';
async function checkTrain(reply){
  const rows=reply.locator('ul li, .scout-read-item');
  await rows.nth(2).locator('.scout-math svg').first().waitFor({timeout:9000});
  assert.equal(await rows.count(),3);
  assert.deepEqual(await rows.locator('strong').allTextContents(),['Initial speed','Reduced speed','Distance']);
  assert.equal(await rows.locator('.scout-equation').count(),0);
  assert.equal(await rows.locator('.scout-math').count(),3);
  assert.match(await reply.innerText(),/108 km/);
  assert.ok(await rows.evaluateAll(ns=>ns.every(n=>n.scrollWidth<=n.clientWidth+1)));
}
const road='Crew A can pave a road in 12 days, and Crew B can pave the same road in 18 days. Both crews start working together, but Crew A leaves after 4 days. How many additional days does Crew B need to finish the remaining work alone?';
const circle='A circle in the first quadrant is tangent to both the x-axis and the y-axis. It also passes through the point (9, 2). What are the two possible radii of the circle?';
const days='Crew B needs **8 additional days** to finish the road.\n\nIn 4 days, the crews pave \\(4/12+4/18=5/9\\) of the road. That leaves \\(4/9\\) for Crew B.\n\nDivide the work left by Crew B’s daily rate of \\(1/18\\) of the road.\n\\[\n\\frac{4}{9}\\div\\frac{1}{18}=8\\,\\text{days}\n\\]';
const radii='The two possible radii are **5 units** and **17 units**.\n\nThe center \\((r,r)\\) is one radius from each axis and from the point \\((9,2)\\).\n\\[\n(9-r)^2+(2-r)^2=r^2\n\\]\nExpand and complete the square to get \\((r-11)^2=36\\).\n\\[r=11\\pm\\sqrt{36}=11\\pm6\\]\nBoth radii are positive, so both circles fit.';
const valuation=String.raw`The implied enterprise value is **$188.90 million**.

1. Adjust beta. Remove the old leverage and apply the target ratio.
\[\beta_U=\frac{1.40}{1+(1-0.25)(0.50)}=1.0182,\qquad\beta_{L,\text{new}}=1.7818\]

2. **Calculate terminal value**
The new discount rate is \(9.8125\%\).
\[TV_3=\frac{13.7376(1.03)}{0.098125-0.03}=\$207.70\text{M}\].

3. Discount to today. Use year-end cash flows.
\[
EV=\frac{12.00}{1.098125}+\frac{12.96}{1.098125^2}
+ \frac{13.7376+207.7024}{1.098125^3}
=\$188.90\text{M}
\]`;
async function checkValuation(reply){
  await reply.locator('.scout-equation:has(svg)').nth(3).waitFor({timeout:10000});
  assert.deepEqual(await reply.locator('.scout-step-title').allTextContents(),
    ['Adjust beta','Calculate terminal value','Discount to today']);
  assert.deepEqual(await reply.locator('.scout-solution [role=listitem]').evaluateAll(items=>
    items.map(item=>item.querySelectorAll('.scout-equation').length)),[2,1,1]);
  assert.doesNotMatch(await reply.innerText(),/[\\{}^]/);
  assert.match(await reply.locator('.scout-equation').nth(2).textContent(),/207\.70 M\.$/);
  assert.match(await reply.locator('.scout-equation').last().getAttribute('aria-label'),/188\.90/);
  assert.ok(await reply.locator('.scout-equation').evaluateAll(equations=>equations.every(el=>
    el.scrollWidth<=el.clientWidth+1 && el.clientWidth>0 && [...el.querySelectorAll('svg')].every(svg=>svg.getBoundingClientRect().height>5))));
}
const longAnswer=[
  '## Results',
  Array.from({length:124},(_,i)=>'Trial '+(i+1)+' used \\(x_{'+(i+1)+'}='+i+'\\) as its starting value.').join(' '),
  ...Array.from({length:40},(_,i)=>[
    (i+1)+'. **Check trial '+(i+1)+'**',
    'The next value comes from the same rule.',
    '- Input for this step is **'+i+'**.',
    '\\[x_{'+(i+1)+'}+1='+ (i+1)+'\\]'
  ].join('\n'))
].join('\n\n');
async function checkLongAnswer(page,reply){
  await reply.locator('.scout-math:has(svg)').nth(163).waitFor({state:'attached',timeout:45000});
  assert.equal(await reply.locator('.scout-step-title').count(),40);
  assert.equal(await reply.locator('.scout-read-item').count(),40);
  assert.ok(await reply.locator('.scout-paragraph-break').count()>5);
  assert.doesNotMatch(await reply.innerText(),/\\[()[\]]|\*\*|##/);
  for(const theme of ['light','dark']){
    await page.evaluate(value=>synchronousTheme.set(value),theme);
    assert.ok(await reply.evaluate(el=>el.scrollWidth<=el.clientWidth+1 &&
      [...el.querySelectorAll('.scout-math')].every(m=>m.scrollWidth<=m.clientWidth+1)));
  }
}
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
    assert.ok(await locator.locator('.scout-equation').evaluateAll(rows=>rows.every(row=>
      getComputedStyle(row).textAlign==='start' && getComputedStyle(row).justifyContent!=='center')),
      name+' display math should align with the explanation');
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
    meetingNetworkConfig:{meetingParticipant:{voice:async text=>{meetingVoice.push(text);return null;}},
      askShared:async({question})=>question.includes('monthly fees')?comparison:question.includes('train covers')?train:question.includes('trials')?longAnswer:
        question.includes('plain text')?'**literal** x^2':radii},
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
      // The shell's flex layout otherwise shrinks the probe to the width
      // of the navigation rail, independent of its requested width.
      sample.style.cssText='position:fixed;width:220px';
      document.body.append(sample);
      appendScoutText(sample,'\x60x^2\x60 **\\(a_i*b_i\\)** [source](https://example.org/x^2) and $19.99\n\n\\[\\frac{1}{2}+3+4+5+6+7+8+9+10+11+12+13+14+15+16=136.5\\]\n\\(\\href{javascript:alert(1)}{bad}\\) \\(\\badcommand{<img src=x>}\\)');
      await MathJax.tex2svgPromise('x');
      await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
      const wide=sample.querySelector('.scout-equation.scout-wrap');
      const result=[sample.querySelector('code').textContent,sample.querySelectorAll('a').length,
        !!sample.querySelector('strong .scout-math svg'),!!sample.querySelector('img,script,svg a'),
        sample.textContent.includes('$19.99'),!!wide && wide.clientWidth===220 && wide.scrollWidth<=wide.clientWidth+1 &&
          wide.querySelector('svg').getBoundingClientRect().bottom<wide.querySelector('svg:last-child').getBoundingClientRect().top];
      sample.remove();
      return result;
    });
    assert.deepEqual(edges,['x^2',1,true,false,true,true]);
    response=train;
    assert.equal(await p.evaluate(async q=>{await sendAssistantMessage(q);return assistantConversation().content.at(-1).text;},trainQuestion),train);
    await checkTrain(last);
    response=comparison;
    assert.equal(await p.evaluate(async q=>{await sendAssistantMessage(q);return assistantConversation().content.at(-1).text;},compareQuestion),comparison);
    await checkComparison(last);
    response=valuation;
    assert.equal(await p.evaluate(async()=>{
      await sendAssistantMessage('Explain the acquisition valuation in steps.');
      return assistantConversation().content.at(-1).text;
    }),valuation);
    await checkValuation(last);
    await last.hover();
    await last.getByRole('button',{name:'Answer only'}).click();
    assert.equal(await last.locator('.scout-solution:visible').count(),0);
    await last.hover();
    await last.getByRole('button',{name:'Show work'}).click();
    await p.setViewportSize({width:1260,height:960});
    await checkValuation(last);
    console.log('PASS numbered calculations, mobile wrapping, currencies and work toggle');
    response=longAnswer;
    const original=await p.evaluate(async()=>{
      await sendAssistantMessage('Explain the trials one at a time, with the equations and input for each.');
      return assistantConversation().content.at(-1).text;
    });
    assert.equal(original,longAnswer);
    await p.setViewportSize({width:375,height:812});
    await checkLongAnswer(p,last);
    await p.setViewportSize({width:1260,height:960});
    console.log('PASS 40 steps, mixed headings and bullets, 164 rendered formulas and original message retention');
    console.log('PASS Chat, mobile, read aloud, work visibility and source preservation');

    response='\\(7^2 \\times 2{,}800\\) is **137,200**.\n\n\\(7^2\\) means “7 squared”: \\(7 \\times 7 = 49\\). Then \\(49 \\times 2{,}800 = 137{,}200\\).';
    await p.evaluate(()=>sendAssistantMessage('7² what is this time 2800noirno'));
    const show=last.getByRole('button',{name:'Show work'});
    await show.waitFor({timeout:5000});
    assert.equal(await last.locator('.scout-math:visible').count(),1);
    await show.click();
    assert.equal(await last.locator('.scout-math:visible').count(),4);
    await last.getByRole('button',{name:'Hide work'}).click();
    assert.equal(await last.locator('.scout-math:visible').count(),1);
    assert.equal(await p.evaluate(()=>assistantConversation().content.at(-1).text),response);
    await p.evaluate(()=>sendAssistantMessage('Explain the previous calculation step by step.'));
    assert.equal(await last.locator('.scout-math:visible').count(),4);
    console.log('PASS repeated arithmetic is expandable and explicit explanations stay open');

    // A math prompt, or even an ordinary prompt followed by a math answer,
    // used to change size after rendering. Include both alongside plain text.
    response='The review is on Friday.';
    await p.evaluate(()=>sendAssistantMessage('When is the review?'));
    response='## Next steps\\n- Check the graph.\\n- Share the result.';
    await p.evaluate(()=>sendAssistantMessage('What should I do with the graph of \\\\(p(x) = x^2\\\\)?'));
    await log.locator('.scout-user-bubble .scout-math svg').last().waitFor();
    const body=log.locator('.scout-user-bubble > p, .assistant-assistant > p, .assistant-assistant > .scout-rich-reply');
    for(const width of [375,1260]){
      await p.setViewportSize({width,height:960});
      for(const large of [false,true]){
        await p.evaluate(on=>document.documentElement.classList.toggle('large-chat',on),large);
        const sizes=await body.evaluateAll(nodes=>[...new Set(nodes.map(el=>getComputedStyle(el).fontSize))]);
        assert.deepEqual(sizes,[large?'18px':'13px']);
      }
      await p.evaluate(()=>document.documentElement.classList.remove('large-chat'));
    }
    console.log('PASS consistent chat text for plain, formatted and math messages');
    response=days;
    await p.click('#scout-voice-launch');
    await p.click('#scout-call-start');
    await p.locator('#scout-voice[data-state=Listening]').waitFor();
    await p.click('.voice-key');
    await p.fill('#scout-voice input','Explain the remaining road work in detail');
    const explanation=p.waitForRequest(r=>r.url().endsWith('/api/scout-voice') && r.method()==='POST' && /divided by/.test(r.postDataJSON().speak));
    // Do not mask a visual assertion with an unhandled rejection on teardown.
    explanation.catch(()=>{});
    await p.click('#scout-voice form button');
    await themes(p,p.locator('#scout-voice .voice-panel'),'call',4);
    await p.locator('#scout-voice[data-state=Listening]').waitFor();
    await explanation;
    assert.match(spoken.join(' '),/4 over 9 divided by 1 over 18/);
    assert.doesNotMatch(spoken.join(' '),/[\\^{}*]/);
    response=train;
    await p.fill('#scout-voice input',trainQuestion);
    await p.click('#scout-voice form button');
    await checkTrain(p.locator('#scout-voice .voice-panel'));
    await p.locator('#scout-voice[data-state=Listening]').waitFor();
    response=valuation;
    await p.fill('#scout-voice input','Explain the acquisition valuation in steps.');
    await p.click('#scout-voice form button');
    await checkValuation(p.locator('#scout-voice .voice-panel'));
    await p.locator('#scout-voice[data-state=Listening]').waitFor();
    response=longAnswer;
    await p.fill('#scout-voice input','Explain the trials one at a time with their equations and inputs.');
    await p.click('#scout-voice form button');
    await checkLongAnswer(p,p.locator('#scout-voice .voice-panel'));
    await p.locator('#scout-voice[data-state=Listening]').waitFor();
    response=comparison;
    await p.fill('#scout-voice input',compareQuestion);
    await p.click('#scout-voice form button');
    // An implicit comparison opens a live visual. Check what is actually
    // visible in the call, not the hidden receipt that links back to Chat.
    const view=p.frameLocator('#scout-voice iframe[data-scout-view]:visible');
    await checkComparison(view.locator('.scout-output-inline'));
    await p.locator('#scout-voice[data-state=Listening]').waitFor();
    assert.match(spoken.at(-1),/North costs \$6 less per month/);
    assert.doesNotMatch(spoken.at(-1),/[|*]/);
    assert.doesNotMatch(await p.locator('#scout-voice .voice-caption').innerText(),/[|*]/);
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
    await host.fill('#message','@Scout Explain the **trials** with the equations for each.');
    await host.press('#message','Enter');
    for(const r of [host,guest]){
      const whole=r.locator('#messages li[data-answer-id] > button[data-source]');
      await whole.waitFor();
      await checkLongAnswer(r,whole);
      assert.equal(await whole.getAttribute('data-source'),longAnswer);
      assert.equal(await whole.locator('strong:visible').count(),40);
    }
    assert.equal(await host.locator('#messages li.own-message button strong:visible').last().innerText(),'trials');
    await guest.evaluate(()=>{
      const text='**Keep this value**';
      appendMeetingEntry({type:'chat',id:'scout',name:'Scout',scout:true,text,at:Date.now()});
    });
    assert.equal(await guest.locator('#messages li.chat-continuation:last-child button strong:visible').innerText(),'Keep this value');
    await host.fill('#message','@Scout Output plain text. Show the literal example.');
    await host.press('#message','Enter');
    for(const r of [host,guest]){
      const literal=r.locator('#messages li.scout-reply > button[data-source]').filter({hasText:'**literal** x^2'});
      await literal.waitFor();
      assert.equal(await literal.locator('*').count(),0);
    }
    console.log('PASS long shared answer, own and consecutive bold text, and exact output for both participants');
    await host.fill('#message','@Scout '+trainQuestion);
    await host.press('#message','Enter');
    for(const r of [host,guest]){
      const reply=r.locator('#messages li.scout-reply > button[data-source]').filter({hasText:'The train covers'});
      await checkTrain(reply);
      assert.equal(await reply.getAttribute('data-source'),train);
    }
    console.log('PASS word problem calculations align in Chat, Voice and both meeting clients');
    await host.fill('#message','@Scout '+compareQuestion);
    await host.press('#message','Enter');
    for(const r of [host,guest]){
      const table=r.locator('#messages li.scout-reply > button[data-source]').filter({hasText:'North costs'});
      await checkComparison(table);
      assert.equal(await table.getAttribute('data-source'),comparison);
    }
    console.log('PASS shared comparison columns and amount alignment in Chat, Voice, host and guest');
    await guest.evaluate(a=>showMeetingScoutReply(a),days);
    await themes(guest,guest.locator('#scout-reply-text'),'meeting-private',4);
    await guest.evaluate(a=>showMeetingScoutReply(a),valuation);
    await checkValuation(guest.locator('#scout-reply-text'));
    await guest.evaluate(a=>showMeetingScoutReply(a),longAnswer);
    await checkLongAnswer(guest,guest.locator('#scout-reply-text'));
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

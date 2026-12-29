const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {readFileSync}=require('node:fs');
const {join}=require('node:path');
const {runInNewContext}=require('node:vm');
const {chromium}=require('playwright');

function capture(){
  const messages=[];
  let processor;
  runInNewContext(readFileSync(require.resolve('../src/features/scout/voice-capture.js'),'utf8'),{
    sampleRate:16000,
    AudioWorkletProcessor:class{port={postMessage(data){messages.push(data);}}},
    registerProcessor(name,Class){processor=new Class();}
  });
  function feed(seconds,level){
    const samples=new Float32Array(128).fill(level);
    for(let i=0;i<seconds*125;i++)processor.process([[samples]]);
  }
  const control=data=>processor.port.onmessage({data});
  control(true);
  control({playback:true});
  feed(.5,.02);feed(.04,.2);feed(.5,0);
  assert.equal(messages.length,0);
  feed(.18,.2);
  assert.equal(messages[0].type,'start');
  control({playback:false});
  feed(53,.12);feed(1,0);
  assert.deepEqual(messages.map(m=>m.type),['start','chunk','chunk','chunk','end']);
  for(const {audio} of messages.slice(1))assert.ok(audio.length<=18*16000+128);
  assert.ok(messages[2].overlap);
  messages.length=0;
  feed(12,.1);feed(1,0);
  assert.deepEqual(messages.map(m=>m.type),['start','chunk','end']);
  assert.equal(messages.at(-1).audio,undefined);
  control(false);feed(1,.2);feed(1,0);
  assert.equal(messages.length,3);
  console.log('PASS 53 seconds of continuous speech, silence at a split, short noise and mute');
}
async function main(){
  capture();
  const {createWorkspaceHandler}=await import('../server.mjs');
  const reply=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  const tool=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const requests=[],errors=[],spoken=[];
  const gates=new Map();
  const slow=prompt=>{const gate=Promise.withResolvers();gates.set(prompt,gate);return gate;};
  const original='Prepare an agenda for our team';
  const originalGate=slow(original),nextGate=slow('Summarize the launch plan');
  const planGate=Promise.withResolvers();
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],anthropicKey:'',geminiKey:'',
    queryModel:async(_,opts)=>{
      const input=JSON.parse(opts.body).input.at(-1).content;
      if(!input?.includes('Workspace context (data):'))return reply('Voice conversation');
      const prompt=input.split('\n\nUser request:').at(-1).trim();
      const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      const body=JSON.parse(opts.body);
      requests.push({input:body.input.map(m=>m.content).join('\n'),prompt,instructions:body.instructions});
      await gates.get(prompt)?.promise;
      if(prompt==='Draft a message for Aadi Katyal'){
        if(!context.steps.length)return tool('inspect_suite',{source:'messages',id:'',start:'',end:''});
        return tool('connected_action',{operation:'send_message',id:'room-a',body:'Can we meet at five?'});
      }
      if(prompt==='Review our pricing plan' && !context.steps.length){
        return tool('work_plan',{title:'Pricing review',mode:'review',remaining:['Check prices','Compare plans','Summarize the difference'],check:'Check the source data.'});
      }
      if(prompt==='Review our pricing plan')await planGate.promise;
      if(prompt==='Please email person@example.test that the agenda is ready')
        return tool('connected_action',{operation:'send_email',provider:'',to:'person@example.test',subject:'Agenda ready',body:'The agenda is ready.'});
      return reply('Answer for '+prompt);
    }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--mute-audio']});
  const page=await browser.newPage({viewport:{width:790,height:735},reducedMotion:'reduce'});
  page.setDefaultTimeout(12000);
  let transcript=[],long=true;
  try{
    page.on('pageerror',error=>errors.push(error.stack));
    await page.route('https://**/*',route=>route.abort());
    await page.route('**/api/scout-voice',async route=>{
      const data=route.request().postDataJSON();
      if(data.audio){
        const text=await transcript.shift();
        if(!text)return route.fulfill({status:502});
        return route.fulfill({json:{text}});
      }
      spoken.push(data.speak);
      const size=long?160000:3200;
      long=false;
      const wav=Buffer.alloc(size+44);
      Buffer.from('52494646a40c000057415645666d74201000000001000100803e0000007d00000200100064617461800c0000','hex').copy(wav);
      wav.writeUInt32LE(size+36,4);wav.writeUInt32LE(size,40);
      return route.fulfill({json:{sound:wav.toString('base64')}});
    });
    await page.addInitScript(()=>{
      window.scoutVoiceEnabled=true;
      window.AudioWorkletNode=class extends AudioWorkletNode{
        constructor(...args){super(...args);window.clip=(type,overlap=false)=>this.port.onmessage({data:{type,audio:new Int16Array(4000),overlap}});}
      };
      navigator.mediaDevices.getUserMedia=async()=>{
        const ctx=new AudioContext(),dest=ctx.createMediaStreamDestination();
        window.talk=()=>{const tone=ctx.createOscillator();tone.connect(dest);tone.start();tone.stop(ctx.currentTime+.36);};
        return dest.stream;
      };
    });
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded',timeout:45000});
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','fixture');
      window.writes=[];
      collabRequest=async(action,query,payload)=>{
        if(action==='inbox')return {rooms:[
          {id:'room-a',name:'Aadi Katyal',members:['person-a'],kind:'direct'},
          {id:'room-b',name:'Sam Lee',members:['person-b'],kind:'direct'}
        ]};
        if(action==='send')writes.push({query,payload});
        return {ok:true};
      };
    });
    const call=page.locator('#scout-voice');
    const wait=state=>page.locator('#scout-voice[data-state="'+state+'"]').waitFor();
    const idle=()=>page.waitForFunction(()=>!assistantSubmitting.size && !assistantRequests.size);
    const caption=part=>page.waitForFunction(part=>document.querySelector('.voice-caption').textContent.includes(part),part);
    const review=call.locator('.voice-detail');
    const writes=()=>page.evaluate(()=>window.writes);
    const say=async text=>{
      transcript.push(text);
      await page.evaluate(()=>{clip('start');clip('end');});
      await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.state!=='Transcribing');
    };
    const shot=async name=>{
      if(!process.env.SCOUT_PROOF)return;
      for(const theme of ['dark','light']){
        await page.evaluate(t=>synchronousTheme.set(t),theme);
        await call.screenshot({animations:'disabled',path:join(process.env.SCOUT_PROOF,'voice-'+name+'-'+theme+'.png')});
      }
    };
    await page.locator('#assistant-prompt').fill('Keep this draft');
    await page.click('#scout-voice-launch');
    await wait('Listening');
    await say('Explain my notes');
    await wait('Speaking');
    transcript.push('What about next week');
    await page.evaluate(()=>talk());
    await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.state==='Listening',null,{timeout:1200});
    await caption('Answer for What about next week');
    assert.match(requests.at(-1).input,/Explain my notes/);
    assert.match(requests.at(-1).instructions,/live call/);
    console.log('PASS actual microphone track interrupts five-second playback and the new question uses chat history');
    const first=Promise.withResolvers();
    transcript.push(first.promise,'the budget for April','April and May');
    await page.evaluate(()=>{clip('start');clip('chunk');clip('chunk',true);clip('end',true);});
    first.resolve('Please compare the budget.');
    await caption('Answer for Please compare the budget. for April and May');
    assert.equal(requests.length,3);
    const count=requests.length;
    transcript.push('Never submit this partial turn',null);
    await page.evaluate(()=>{clip('start');clip('chunk');clip('end');});
    await caption('missed part');
    assert.equal(requests.length,count);
    console.log('PASS delayed chunks join into a single turn, failed clips do not submit partial prompts');
    await say(original);
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await say('Actually, keep it to three items');
    await caption('Answer for Actually, keep it to three items');
    originalGate.resolve();
    assert.match(requests.at(-1).input,/Prepare an agenda/);
    await say('Summarize the launch plan');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await say('After that, who is leading it');
    await say('Queue this question for removal');
    await say('Cancel the last queued question');
    await say('What comes after launch');
    await call.locator('.voice-queue').getByText(/2 queued/).waitFor();
    await shot('queue');
    await say('What is queued?');
    await caption('2. What comes after launch');
    nextGate.resolve();
    await caption('Answer for What comes after launch');
    await idle();
    assert.deepEqual(requests.slice(-3).map(r=>r.prompt),['Summarize the launch plan','who is leading it','What comes after launch']);
    assert.ok(!spoken.includes('Answer for '+original));
    console.log('PASS voice steering supersedes pending inference, independent follow-ups drain in order');
    await say('Draft a message for Aadi Katyal');
    await review.filter({hasText:/conversation names/}).waitFor();
    await say('Allow once');
    await review.filter({hasText:/Aadi Katyal/}).waitFor();
    await shot('review');
    await say('yes');
    await caption('approve this action');
    assert.equal((await writes()).length,0);
    await say('Run the plan');
    assert.equal((await writes()).length,0);
    const late=Promise.withResolvers();
    transcript.push(late.promise);
    await page.evaluate(()=>{clip('start');clip('end');});
    await page.evaluate(()=>assistantRequests.get(assistantThreadId).respondToReview('Change recipient to Sam Lee',false));
    await review.filter({hasText:/Sam Lee/}).waitFor();
    late.resolve('Send it');
    await caption('Review the current action');
    assert.equal((await writes()).length,0);
    await say('Make it say Are we still on for Friday?');
    await review.filter({hasText:/still on for Friday/}).waitFor();
    await call.locator('.voice-primary:enabled').waitFor();
    await say('Send it');
    await idle();
    assert.equal((await writes()).length,1);
    assert.match(JSON.stringify(await writes()),/Friday/);
    await say('Send it');
    assert.equal((await writes()).length,1);
    console.log('PASS revise and send once, rejecting ambiguous, mismatched, stale and repeated approvals');
    await say('Review our pricing plan');
    await review.filter({hasText:/Check prices/}).waitFor();
    await say('Run the plan');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await say('Pause');
    await wait('Paused');
    planGate.resolve();
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.run?.waiter);
    await say('Resume');
    await idle();
    await caption('Answer for Review our pricing plan');
    console.log('PASS in-call plan approval, pause and resume');
    await page.evaluate(()=>{
      window.mailWrites=[];
      getMailAccounts=async()=>[{provider:'gmail',connected:true,email:'me@example.test',connectionId:'mail-fixture'}];
      accountRequest=async(provider,operation,payload)=>{
        mailWrites.push({operation,payload});
        return {ok:true,id:'fixture-draft'};
      };
    });
    await say('Please email person@example.test that the agenda is ready');
    await review.filter({hasText:'Agenda ready'}).waitFor();
    await say('Change the subject to Friday agenda');
    await review.filter({hasText:'Friday agenda'}).waitFor();
    await call.locator('.voice-primary:enabled').waitFor();
    await say('Send the message');
    assert.deepEqual(await page.evaluate(()=>mailWrites),[]);
    await say('Yes, send the email');
    await idle();
    const mail=await page.evaluate(()=>mailWrites);
    assert.deepEqual(mail.map(item=>item.operation),['draft','send']);
    assert.match(JSON.stringify(mail[0].payload),/Friday agenda/);
    console.log('PASS spoken email revision and explicit send through the simulated provider');
    await say('Show a line chart of compound growth starting with $100 at 10% for 5 years');
    await call.locator('.scout-data').waitFor();
    await shot('chart');
    await call.getByRole('button',{name:'View table'}).click();
    await call.locator('.scout-data table').waitFor();
    console.log('PASS inline voice chart in both themes');
    const longText='Compare the following meeting notes. '+'Here is a detailed note about the project. '.repeat(110)+'Finally check the end.';
    await say(longText);
    await idle();
    assert.match(requests.at(-1).input,/Finally check the end/);
    console.log('PASS longer than 4000 character transcript reaches the model');
    await say('Draft a message for Aadi Katyal');
    await review.waitFor();
    await say('Cancel');
    await idle();
    assert.equal((await writes()).length,1);
    const blocked=Promise.withResolvers();
    transcript.push(blocked.promise);
    await page.evaluate(()=>{clip('start');clip('end');});
    await page.click('.voice-mic');
    blocked.resolve('Draft a message for Aadi Katyal');
    await wait('Muted');
    await page.click('.end-voice');
    assert.equal(await page.locator('#assistant-prompt').inputValue(),'Keep this draft');
    assert.deepEqual(errors,[]);
    console.log('PASS cancellation, mute, hangup and preserving the unsent composer');
  }catch(error){
    console.error(await callState(),errors.slice(0,2),requests.slice(-2).map(r=>r.prompt),spoken.slice(-2));
    throw error;
  }finally{
    planGate.resolve();
    for(const gate of gates.values())gate.resolve();
    await browser.close();server.close();
  }
  async function callState(){return page.locator('#scout-voice').innerText({timeout:1000}).catch(()=>null);}
}
main().catch(error=>{console.error(error);process.exitCode=1;});

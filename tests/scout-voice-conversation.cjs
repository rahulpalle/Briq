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
  messages.length=0;
  control(true);control({earlyClip:true});
  feed(.4,.2);feed(.55,0);
  assert.deepEqual(messages.map(m=>m.type),['start','chunk']);
  feed(.5,0);
  assert.deepEqual(messages.map(m=>m.type),['start','chunk','end']);
  assert.equal(messages.at(-1).audio,undefined);
  messages.length=0;
  feed(.4,.2);feed(.6,0);feed(.25,.2);feed(1,0);
  assert.deepEqual(messages.map(m=>m.type),['start','chunk','end']);
  assert.ok(messages.at(-1).audio.length>=.25*16000);
  console.log('PASS short speech begins transcription during a pause and accepts a correction before submitting');
  console.log('PASS 53 seconds of continuous speech, silence at a split, short noise and mute');
}
async function main(){
  capture();
  const {createWorkspaceHandler}=await import('../server.mjs');
  const reply=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  const tool=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const requests=[],errors=[],spoken=[];
  const secondPart='The remaining timeline is ready for your team.';
  let dropSpeech=true;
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
      if(prompt==='Create a folder called Pending review if the customer confirms.'){
        if(!context.steps.length)return tool('run_workspace_actions',{actions:[{action:'create_folder',name:'Pending review',destination:''}],continueTask:false});
        assert.match(JSON.stringify(context.steps),/conditional_action/);
        return reply('Which customer should I check?');
      }
      if(prompt==='Check once for a reply on January 12, 2034 at noon'){
        if(!context.steps.length)return tool('create_agent',{name:'Follow-up check',task:'Check for the reply. Prepare a draft if missing.',repeat:'once',
          date:'2034-01-12',time:'12:00',access:[],background:false,quiet:false,event:'',filter:''});
        return reply('Scheduled a single check.');
      }
      if(prompt==='Monitor my tasks even when Briq is closed'){
        if(!context.steps.length)return tool('create_agent',{name:'Offline monitor',task:'Review each finished task.',repeat:'event',
          date:'',time:'',access:[],background:true,quiet:true,event:'task_done',filter:'Launch'});
        return reply('The background schedule is working.');
      }
      if(prompt==='Monitor completed tasks for me'){
        if(!context.steps.length)return tool('create_agent',{name:'Completion watch',task:'Review each finished task.',repeat:'event',
          date:'',time:'',access:[],background:false,quiet:true,event:'task_done',filter:'Launch'});
        return reply('Saved your monitor.');
      }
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
      if(prompt==='Explain the radius in simple terms')return reply('The radius is **6**.\n\nTake the positive root of \\(r^2=36\\).\n\\[r=\\sqrt{36}=6\\]');
      if(prompt==='Read the project timeline')return reply('Here is the first part of the project timeline. '+secondPart);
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
      if(data.speak===secondPart && dropSpeech){
        dropSpeech=false;
        return route.fulfill({status:502});
      }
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
        if(action==='send'){
          writes.push({query,payload});
          if(window.dropAck)throw new TypeError('Simulated lost acknowledgement');
        }
        if(action==='send-status'){
          if(query.requestId!==writes.at(-1)?.payload.id)throw Error('Wrong message');
          window.reconciled=(window.reconciled || 0)+1;
          return {ok:true,id:'sender-'+query.requestId};
        }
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
    await page.click('#scout-call-start');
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
    await say('What is seventeen times nineteen?');
    await caption('323');
    await say('Now double it.');
    await caption('646');
    assert.equal(requests.length,count);
    console.log('PASS connected Scout voice uses shared arithmetic and follow-up without a provider request');
    transcript.push('Never submit this partial turn',null);
    await page.evaluate(()=>{clip('start');clip('chunk');clip('end');});
    await caption('missed part');
    assert.equal(requests.length,count);
    console.log('PASS delayed chunks join into a single turn, failed clips do not submit partial prompts');
    await say('Read the project timeline');
    await caption('Playback paused');
    const beforeResume=requests.length;
    await say('Keep reading');
    await caption(secondPart);
    await wait('Listening');
    assert.deepEqual(spoken.slice(-2),[secondPart,secondPart]);
    assert.equal(requests.length,beforeResume);
    console.log('PASS failed speech resumes at the unheard sentence without resubmitting work');
    await say(original);
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await say('Actually, keep it to three items');
    await caption('Answer for Actually, keep it to three items');
    originalGate.resolve();
    assert.match(requests.at(-1).input,/Prepare an agenda/);
    const editGate=slow('Describe the launch');
    await say('Describe the launch');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await say('Shorter.');
    await caption('Answer for Shorter.');
    editGate.resolve();
    assert.match(requests.at(-1).input,/Describe the launch/);
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    await say('Summarize the launch plan');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    for(const fragment of ['The current video.','Background noise.','Un fragment.','Step','Something']){
      await say(fragment);
      await caption('not sure that was for me');
      assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    }
    await say('Start.');
    await caption('stop or start');
    await say('[BLANK_AUDIO]');
    await caption('missed part');
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    await say('Would you pause playback?');
    await caption('Would you pause playback?');
    await say('Stop the');
    await caption('What would you like to stop?');
    assert.ok(await page.evaluate(()=>!!assistantRequests.get(assistantThreadId)?.steer && !assistantQueues.size));
    console.log('PASS playback controls and a cut-off stop leave the pending answer running without a new turn');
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
    await say('Cancel the');
    await caption('What would you like to stop?');
    await review.filter({hasText:/Aadi Katyal/}).waitFor();
    assert.equal((await writes()).length,0);
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    console.log('PASS an incomplete cancellation leaves the same draft open for review');
    await say('yes');
    await caption('approve this action');
    assert.equal((await writes()).length,0);
    await say('Send it?');
    await caption('approve this action');
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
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
    await say('Who is this going to?');
    await caption('Sam Lee');
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    await say('Make it say Are we still on for Friday?');
    await review.filter({hasText:/still on for Friday/}).waitFor();
    await call.locator('.voice-primary:enabled').waitFor();
    await page.evaluate(()=>window.dropAck=true);
    await say('Send it');
    await idle();
    assert.equal(await page.evaluate(()=>window.reconciled),1);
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
    // The plan has already been approved. A late answer must stay paused
    // after the request finishes, then be delivered exactly once on resume.
    const planAnswer='Answer for Review our pricing plan';
    const finished=page.waitForEvent('requestfinished',request=>
      request.method()==='POST' && new URL(request.url()).pathname==='/api/assistant');
    planGate.resolve();
    const response=await (await finished).response();
    assert.ok(response?.ok() && (await response.text()).includes(planAnswer));
    await wait('Paused');
    assert.ok(!spoken.includes(planAnswer));
    assert.ok(!(await call.locator('.voice-caption').innerText()).includes(planAnswer));
    await say('Resume');
    await idle();
    await caption(planAnswer);
    await wait('Listening');
    assert.equal(spoken.filter(text=>text===planAnswer).length,1);
    assert.equal(requests.filter(r=>r.prompt==='Review our pricing plan').length,2);
    console.log('PASS in-call plan approval, pause and resume');
    await page.evaluate(()=>{
      window.mailWrites=[];
      getMailAccounts=async()=>[{provider:'gmail',connected:true,email:'me@example.test',connectionId:'mail-fixture'}];
      accountRequest=async(provider,operation,payload)=>{
        // The sidebar polls the unread count even while voice is awaiting
        // approval. Leave every draft, send and unexpected request observable.
        if(operation.startsWith('inbox-unread?') && payload===undefined)return {unread:0};
        mailWrites.push({operation,payload});
        if(window.loseMailAck && operation==='send')throw new TypeError('Lost acknowledgement');
        return {ok:true,id:'fixture-draft'};
      };
    });
    await say('Please email person@example.test that the agenda is ready');
    await review.filter({hasText:'Agenda ready'}).waitFor();
    await say('Change the subject to Friday agenda');
    await review.filter({hasText:'Friday agenda'}).waitFor();
    await call.locator('.voice-primary:enabled').waitFor();
    await say('Send that. No, wait.');
    await caption('wait for your confirmation');
    await say('Start');
    await caption('stop or start');
    await say('Yes, send it [BLANK_AUDIO]');
    await caption('missed part');
    assert.deepEqual(await page.evaluate(()=>[assistantQueues.size,assistantHeldReviews.size,mailWrites.length]),[0,0,0]);
    await say('Send the message');
    assert.deepEqual(await page.evaluate(()=>mailWrites),[]);
    await say('Send that to Missing Person instead.');
    await caption('Choose the recipient');
    assert.ok(await call.locator('.voice-primary').isDisabled());
    await say('Send it.');
    assert.deepEqual(await page.evaluate(()=>mailWrites),[]);
    await say('Change the recipient to person@example.test.');
    await call.locator('.voice-primary:enabled').waitFor();
    await say('After that, send it.');
    await caption('Confirm the action directly');
    await say('Did that send?');
    await caption('still waiting for your confirmation');
    await say('Can you send that?');
    await caption('approve this action');
    await say('What is the launch checklist?');
    await idle();
    await caption('Answer for What is the launch checklist?');
    await review.filter({hasText:'Friday agenda'}).waitFor();
    assert.deepEqual(await page.evaluate(()=>[assistantQueues.size,assistantHeldReviews.size,mailWrites.length]),[0,1,0]);
    await say('Yes, send that.');
    assert.equal(await page.evaluate(()=>assistantQueues.size),0,'A spoken confirmation cannot queue behind its own draft');
    await idle();
    const mail=await page.evaluate(()=>mailWrites);
    assert.deepEqual(mail.map(item=>item.operation),['draft','send']);
    assert.match(JSON.stringify(mail[0].payload),/Friday agenda/);
    await call.locator('.scout-delivery').filter({hasText:'Friday agenda'}).waitFor();
    await say('Did you send that?');
    await caption('Yes, I sent it to person@example.test');
    for(let i=0;i<9;i++)await say('Yes, send that.');
    assert.deepEqual(await page.evaluate(()=>[assistantQueues.size,assistantHeldReviews.size,mailWrites.length]),[0,0,2]);
    console.log('PASS spoken edit, status, side question, send once and nine repeated confirmations');
    await say('Please email person@example.test that the agenda is ready');
    await review.filter({hasText:'Agenda ready'}).waitFor();
    await say('After that, list my open tasks');
    await call.locator('.voice-queue').filter({hasText:'list my open tasks'}).waitFor();
    await say('What is the second checklist?');
    await idle();
    await caption('Answer for What is the second checklist?');
    assert.equal(requests.some(r=>r.prompt==='list my open tasks'),false);
    await say('Could you change the subject line to Updated details');
    await review.filter({hasText:'Updated details'}).waitFor();
    await call.locator('.voice-primary:enabled').waitFor();
    await say('Yes, send the email');
    await idle();
    assert.deepEqual(await page.evaluate(()=>mailWrites.map(m=>m.operation)),['draft','send','draft','send']);
    assert.equal(requests.filter(r=>r.prompt==='list my open tasks').length,1);
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    console.log('PASS a deliberately queued task waits for the confirmed send across a side question and another edit');
    await page.evaluate(()=>window.loseMailAck=true);
    await say('Please email person@example.test that the agenda is ready');
    await review.filter({hasText:'Agenda ready'}).waitFor();
    await say('Send it.');
    await idle();
    await say('Did that send?');
    await caption('no confirmed send');
    await say('Send that.');
    assert.deepEqual(await page.evaluate(()=>[mailWrites.length,assistantQueues.size]),[6,0]);
    await page.evaluate(()=>window.loseMailAck=false);
    console.log('PASS lost mail acknowledgement is never retried or reported as a successful send');
    await say('Show a line chart of compound growth starting with $100 at 10% for 5 years');
    // Once the live preview loads, the original card is intentionally hidden.
    // Exercise the actual frame instead of racing that handoff.
    const charts=call.locator('iframe[data-scout-view="Charts"]').contentFrame();
    const graph=charts.locator('.scout-output-inline .scout-data');
    await graph.locator('svg').first().waitFor();
    await shot('chart');
    // The chart iframe is scaled. Click its visible button in page coordinates
    // so the frame's unscaled toolbar doesn't confuse the locator hit test.
    const toggle=graph.getByRole('button',{name:'View table'});
    await toggle.waitFor();
    const bounds=await toggle.boundingBox();
    assert.ok(bounds && bounds.width>0 && bounds.height>0);
    await page.mouse.click(bounds.x+bounds.width/2,bounds.y+bounds.height/2);
    await graph.locator('table').waitFor();
    console.log('PASS live voice chart switches to its table');
    await say('Explain the radius in simple terms');
    await call.locator('.voice-panel .scout-equation svg').waitFor();
    await call.getByRole('button',{name:'Back to screen'}).click();
    await graph.locator('table').waitFor();
    console.log('PASS math stays visible above a live call pane and returns to the existing table');
    const longText='Compare the following meeting notes. '+'Here is a detailed note about the project. '.repeat(110)+'Finally check the end.';
    await say(longText);
    await idle();
    assert.match(requests.at(-1).input,/Finally check the end/);
    console.log('PASS longer than 4000 character transcript reaches the model');
    await say('Create a folder called Pending review if the customer confirms.');
    await idle();
    await caption('Which customer should I check?');
    assert.equal(await page.evaluate(()=>files.some(file=>file.name==='Pending review')),false);
    console.log('PASS an unverified conditional model write is rejected before creating a folder');
    await say('Remember my goal is to launch in May');
    await review.filter({hasText:'launch in May'}).waitFor();
    await say('Remember');
    await idle();
    await say('What are my goals?');
    await caption('launch in May');
    console.log('PASS voice goal requires approval and is available for a follow-up');
    await say('Check once for a reply on January 12, 2034 at noon');
    await review.filter({hasText:'2034-01-12'}).waitFor();
    await say('Create agent');
    await idle();
    await caption('Scheduled a single check.');
    await page.locator('#scout-voice .attachment-group').filter({hasText:'Follow-up check'}).waitFor();
    await say('Monitor completed tasks for me');
    await review.filter({hasText:'Launch'}).waitFor();
    await say('Create agent');
    await idle();
    await caption('Saved your monitor.');
    const saved=await page.evaluate(()=>assistantConversation().content.filter(m=>m.agentReceipt).map(m=>m.agentReceipt));
    assert.deepEqual(saved.map(x=>x.name),['Follow-up check','Completion watch']);
    console.log('PASS voice creates a reviewed one-time check and event monitor with distinct saved receipts');
    await page.evaluate(()=>{agentAutomation.sync=async()=>{throw Error('Connection unavailable')};});
    await say('Monitor my tasks even when Briq is closed');
    await review.filter({hasText:'Offline monitor'}).waitFor();
    await say('Create agent');
    await idle();
    await caption('couldn’t confirm the background schedule');
    assert.ok(!spoken.some(text=>text.includes('The background schedule is working.')));
    console.log('PASS a saved monitor with failed background registration never claims it is running');
    await say('Draft a message for Aadi Katyal');
    await review.waitFor();
    await say('Wait, don’t send that.');
    await idle();
    const analysisGate=slow('Assess the updated launch schedule');
    await say('Assess the updated launch schedule');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    const correction=Promise.withResolvers();
    transcript.push(correction.promise);
    await page.evaluate(()=>{clip('start');clip('end');});
    await page.waitForFunction(()=>assistantRequests.get(assistantThreadId)?.submission.listening?.size===1);
    analysisGate.resolve();
    await page.waitForTimeout(200);
    assert.ok(await page.evaluate(()=>!!assistantRequests.get(assistantThreadId)?.steer));
    correction.resolve('Could you stop for a second?');
    await idle();
    assert.ok(!spoken.includes('Answer for Assess the updated launch schedule'));
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    console.log('PASS pending inference waits for a delayed interruption and cannot race past Stop');
    const discardGate=slow('Describe the workshop agenda');
    await say('Describe the workshop agenda');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    const quoted='Explain the phrase “Discard this”';
    await say(quoted);
    await call.locator('.voice-queue').filter({hasText:quoted}).waitFor();
    await say('Discard this');
    await idle();
    discardGate.resolve();
    assert.deepEqual(await page.evaluate(()=>assistantQueues.get(assistantThreadId)?.map(e=>[e.prompt,!!e.paused])),[[quoted,true]]);
    assert.ok(!requests.some(r=>[quoted,'Discard this'].includes(r.prompt)));
    await say('Cancel the last queued question');
    await page.waitForFunction(()=>!assistantQueues.size);
    console.log('PASS a quoted cancellation stays queued during a call and a standalone cancellation pauses the queue');
    const repeatGate=slow('Describe a longer agenda');
    await say('Describe a longer agenda');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await say('Stop, stop!');
    await idle();
    repeatGate.resolve();
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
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
    const continueGate=slow('Research the quarterly targets');
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await wait('Listening');
    await say('Research the quarterly targets');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await say('Sent it.');
    await say('Did it send?');
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    await say('After that, summarize the changes');
    await call.locator('.voice-queue').filter({hasText:'summarize the changes'}).waitFor();
    await page.click('.end-voice');
    continueGate.resolve();
    await page.waitForFunction(()=>assistantConversation()?.content.at(-1)?.text==='Answer for summarize the changes');
    await idle();
    assert.deepEqual(requests.slice(-2).map(x=>x.prompt),['Research the quarterly targets','summarize the changes']);
    assert.ok(!spoken.some(text=>text.includes('Answer for Research the quarterly targets')));
    console.log('PASS hanging up ends audio while accepted work and a queued follow-up finish in chat');
    const prompt=page.locator('#assistant-prompt');
    const type=async text=>{await prompt.fill(text);await prompt.press('Enter');};
    const scopedGate=slow('Summarize the planning session');
    await type('Summarize the planning session');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await type('Abort the');
    await page.waitForFunction(()=>$('assistant-status').textContent.includes('What would you like to stop?'));
    assert.ok(await page.evaluate(()=>!!assistantRequests.get(assistantThreadId)?.steer && !assistantQueues.size));
    await type('Abort the current job.');
    await idle();
    scopedGate.resolve();
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    console.log('PASS Chat asks about a missing target and cancels only on the complete current job instruction');
    const typedGate=slow('Consider a different agenda');
    await type('Consider a different agenda');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await type('Scout, stop, stop!');
    await idle();
    typedGate.resolve();
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    await type('Review our pricing plan');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.run?.waiter);
    await type('Wait, wait!');
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    await type('Send that.');
    await type('Run the plan?');
    assert.ok(await page.evaluate(()=>assistantRequests.get(assistantThreadId)?.run?.review));
    await type('Run the plan.');
    await idle();
    assert.equal(await page.evaluate(()=>assistantQueues.size),0);
    console.log('PASS typed plan action rejects a send and a question, then runs without queuing the approval');
    const thread=await page.evaluate(()=>{
      // A previous version could persist repeated voice confirmations ahead of real work.
      for(let i=0;i<9;i++)queueScoutTurn('Yes, send that.');
      queueScoutTurn('Review last month’s totals');
      return assistantThreadId;
    });
    await page.reload({waitUntil:'domcontentloaded'});
    await page.evaluate(id=>openAssistantThread(id),thread);
    await page.locator('#assistant-queue').filter({hasText:'Review last month’s totals'}).waitFor();
    const state=await page.evaluate(()=>{
      const queue=assistantQueues.get(assistantThreadId),entry=queue[0];
      return {prompts:queue.map(row=>row.prompt),recovered:entry.recovered,auto:entry.autoApprove,voice:!!entry.voice};
    });
    assert.deepEqual(state,{prompts:['Review last month’s totals'],recovered:true,auto:false,voice:false});
    assert.ok(await page.evaluate(()=>scoutMemories().some(entry=>entry.kind==='goal' && entry.text.includes('launch in May'))));
    assert.equal(requests.some(x=>x.prompt==='Review last month’s totals'),false);
    assert.deepEqual(errors,[]);
    console.log('PASS queued text survives reload without replaying approvals or sending automatically');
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

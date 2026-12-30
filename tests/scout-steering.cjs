const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const rooms=[{id:'room-a',name:'Aadi Katyal',members:['person-a'],kind:'direct'},
    {id:'room-b',name:'Sam Lee',members:['person-b'],kind:'direct'}];
  const reply=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  const tool=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const calls=[],errors=[];
  const original='Prepare an agenda for the design review';
  const research='Look up the conference dates online';
  const searchStarted=Promise.withResolvers(),searchHold=Promise.withResolvers();
  const revisionHold=Promise.withResolvers(),queueHold=Promise.withResolvers(),backgroundHold=Promise.withResolvers();
  const lookup='Find my conversations with Aadi';
  const hold=Promise.withResolvers(),draftReady=Promise.withResolvers(),drawerHold=Promise.withResolvers();
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,options)=>{
    const data=JSON.parse(options.body);
    if(data.input===research){
      searchStarted.resolve();
      await searchHold.promise;
      return reply('Obsolete web answer');
    }
    const input=data.input.at(-1).content;
    const prompt=input.split('\n\nUser request:').at(-1).trim();
    const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
    calls.push({prompt,input,context});
    if(prompt==='What time is it in London when it’s 9 AM in New York on January 15?'){
      assert.equal(context.draft,undefined);
      return reply('It’s 2 PM in London on January 15. London is five hours ahead of New York that day.');
    }
    if(prompt===research)return tool('request_web_search',{query:research,continueTask:false});
    if(prompt===lookup && !context.steps.length)return tool('inspect_suite',{source:'messages',id:'',start:'',end:''});
    if(prompt==='Summarize the launch plan'){
      await queueHold.promise;
      return reply('The launch is scheduled for Friday. The team will review the final checklist on Thursday.');
    }
    if(prompt==='What should we check first?')return reply('Start with the sign-up flow and check that the welcome email arrives.');
    if(prompt==='Who owns the review?')return reply('The product team owns the final review.');
    if(prompt==='Stop before answering' || prompt==='Check the latest release notes'){
      const {signal}=options;
      signal.throwIfAborted();
      await new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
    }
    if(prompt==='Prepare a team summary')await drawerHold.promise;
    if(prompt==='Prepare a weekly recap')await backgroundHold.promise;
    if(prompt===original){
      await hold.promise;
      return reply('Obsolete response');
    }
    if(prompt==='Please email person@example.test that the agenda is ready'){
      return tool('connected_action',{operation:'send_email',provider:'',to:'person@example.test',
        subject:'Agenda ready',body:'The agenda is ready.'});
    }
    if(prompt==='Draft a message for Aadi Katyal'){
      await draftReady.promise;
      if(!context.steps.length)return tool('inspect_suite',{source:'messages',id:'',start:'',end:''});
      return tool('connected_action',{operation:'send_message',id:rooms[0].id,body:'Hey Aadi, does 5:00 PM work for you?'});
    }
    if(prompt.endsWith('Make it shorter'))await revisionHold.promise;
    if(prompt.endsWith('Make it more formal')){
      assert.equal(context.draft,'Hey Aadi, does 5:00 PM work for you?');
      assert.equal(data.tools?.length || 0,0);
      return reply('Hello Aadi, would 5:00 PM be convenient for you?');
    }
    return reply('Done with '+prompt);
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const page=await browser.newPage({viewport:{width:1240,height:880},deviceScaleFactor:1.5,reducedMotion:'reduce'});
  page.setDefaultTimeout(16000);
  page.on('pageerror',e=>errors.push(e.stack));
  await page.route('https://**/*',r=>r.abort());
  await page.addInitScript(()=>{
    if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
  });
  const shot=async (name,locator)=>{
    if(!process.env.SCOUT_PROOF)return;
    await page.mouse.move(0,0);
    for(const theme of ['dark','light']){
      await page.evaluate(value=>synchronousTheme.set(value),theme);
      const options={path:join(process.env.SCOUT_PROOF,name+'-'+theme+'.png'),animations:'disabled',caret:'hide'};
      if(name==='draft' || name==='independent'){
        const pane=await locator.boundingBox(),composer=await page.locator('.assistant-compose-area').boundingBox();
        await page.screenshot({...options,clip:{x:composer.x-12,y:pane.y-12,width:composer.width+24,height:composer.y+composer.height-pane.y+24}});
      }else await locator.screenshot(options);
    }
  };
  const checkInset=async queue=>{
    const {left,right,fits}=await queue.evaluate(el=>{
      const box=el.getBoundingClientRect(),form=document.getElementById('assistant-form').getBoundingClientRect();
      return {left:box.left-form.left,right:form.right-box.right,fits:el.scrollWidth<=el.clientWidth};
    });
    assert.ok(left>=8 && left<=13 && Math.abs(left-right)<1 && fits,'Queue is inset evenly inside the composer width');
  };
  try{
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded',timeout:45000});
    await page.evaluate(async rooms=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','fixture');
      workspaceStorage.setItem(scoutApprovalKey,'auto');
      window.writes=[];
      collabRequest=async(action,query,payload)=>{
        if(action==='inbox'){
          if(window.lookupGate){
            window.readCount++;
            await window.lookupGate.promise;
          }
          return {rooms};
        }
        if(action==='send'){
          writes.push({query,payload});
          await window.deliveryGate?.promise;
        }
        return {ok:true};
      };
    },rooms);
    const prompt=page.locator('#assistant-prompt');
    const send=async question=>{await prompt.fill(question);await prompt.press('Enter');};
    const queue=page.locator('#assistant-queue'),rows=queue.locator('.scout-queued');
    const review=page.locator('.scout-review');
    const writes=()=>page.evaluate(()=>window.writes);
    const idle=()=>page.waitForFunction(()=>!assistantSubmitting.size && !assistantRequests.size);
    await send(original);
    await page.waitForFunction(()=>assistantRequests.get(assistantThreadId)?.steer!==undefined);
    await send('Keep the agenda to three points');
    await page.locator('#assistant-file').setInputFiles({name:'agenda.txt',mimeType:'text/plain',buffer:Buffer.from('Budget and staffing')});
    await send('Then list the open decisions');
    await send('Discard this');
    await rows.last().getByRole('button',{name:'Queued message options'}).click();
    await page.getByRole('button',{name:'Move to front'}).click();
    await rows.first().getByText('Discard this').click();
    assert.equal(await prompt.inputValue(),'Discard this');
    await send('Discard this edit');
    await rows.last().getByRole('button',{name:'Remove queued message'}).click();
    assert.equal(await rows.count(),2);
    assert.equal(await prompt.inputValue(),'');
    await checkInset(queue);
    await shot('queue',page.locator('.assistant-compose-area'));
    const chat=await page.evaluate(()=>{const id=assistantThreadId;openAssistantThread(null);return id;});
    assert.ok(await queue.isHidden());
    await page.evaluate(id=>openAssistantThread(id),chat);
    assert.equal(await rows.count(),2);
    await prompt.fill('Still typing a separate draft');
    await rows.first().getByRole('button',{name:'Steer',exact:true}).click();
    await page.getByText('Done with Then list the open decisions',{exact:true}).waitFor();
    hold.resolve();
    await idle();
    assert.equal(await prompt.inputValue(),'Still typing a separate draft');
    assert.ok(await queue.isHidden());
    assert.deepEqual(calls.map(c=>c.prompt),[original,'Keep the agenda to three points','Then list the open decisions']);
    assert.ok(calls[1].input.includes(original));
    assert.match(calls[1].input,/Current task and prior directions/);
    assert.doesNotMatch(calls[2].input,/Current task and prior directions/);
    assert.deepEqual(calls[1].context.attachments,[]);
    assert.deepEqual(calls[2].context.attachments,[{name:'agenda.txt',text:'Budget and staffing'}]);
    assert.equal(await page.getByText('Obsolete response').count(),0);
    assert.equal(await page.locator('.assistant-user').count(),3);
    console.log('PASS steering supersedes only the inference, preserves context, queue order and unsent text');
    const steer=row=>row.getByRole('button',{name:'Steer',exact:true});
    await send(research);
    await page.waitForFunction(()=>assistantRequests.get(assistantThreadId)?.progress==='Searching the web');
    await Promise.race([searchStarted.promise,require('node:timers/promises').setTimeout(8000,null,{ref:false}).then(()=>assert.fail('Search did not start'))]);
    await send('List the speakers afterward');
    await send('Skip the search and use my notes');
    assert.ok(await steer(rows.last()).isEnabled());
    await steer(rows.last()).click();
    await page.getByText('Done with Skip the search and use my notes',{exact:true}).waitFor();
    searchHold.resolve();
    await idle();
    assert.deepEqual(calls.slice(-3).map(c=>c.prompt),[research,'Skip the search and use my notes','List the speakers afterward']);
    assert.ok(calls.at(-2).input.includes(research));
    assert.equal(await page.getByText('Obsolete web answer').count(),0);
    console.log('PASS steering interrupts a web search and applies the chosen row before ordinary follow-ups');
    await page.evaluate(()=>{window.lookupGate=Promise.withResolvers();window.readCount=0;});
    await send(lookup);
    await page.waitForFunction(()=>window.readCount===1);
    await send('Keep this in the queue');
    await send('Focus on this week');
    await page.locator('#assistant-file').setInputFiles({name:'topics.txt',mimeType:'text/plain',buffer:Buffer.from('Launch details')});
    await send('Use these topics too');
    await send('Remove this direction');
    await steer(rows.nth(1)).click();
    await steer(rows.nth(2)).click();
    await steer(rows.last()).click();
    await rows.last().getByRole('button',{name:'Remove queued message'}).click();
    assert.equal(await rows.getByText('Steering…',{exact:true}).count(),2);
    await prompt.fill('My unsent text');
    await page.evaluate(()=>window.lookupGate.resolve());
    await idle();
    assert.equal(await page.evaluate(()=>window.readCount),1);
    assert.deepEqual(calls.slice(-3).map(c=>c.prompt),[lookup,'Use these topics too','Keep this in the queue']);
    const steered=calls.at(-2);
    assert.ok(steered.input.includes(lookup) && steered.input.includes('Focus on this week'));
    assert.ok(!steered.input.includes('Remove this direction'));
    assert.match(steered.context.steps[0].result,/Aadi Katyal/);
    assert.deepEqual(steered.context.attachments,[{name:'topics.txt',text:'Launch details'}]);
    assert.equal(await prompt.inputValue(),'My unsent text');
    assert.deepEqual(await writes(),[]);
    console.log('PASS directions during a lookup retain the tool result, attachments, draft and remaining queue');
    await page.evaluate(()=>{
      window.modelGate=Promise.withResolvers();
      pendingAssistantModels=window.modelGate.promise.finally(()=>{pendingAssistantModels=undefined;});
    });
    const beforeSetup=calls.length;
    await send('Prepare a launch plan');
    await send('Start with the milestones');
    await steer(rows.first()).click();
    await page.evaluate(()=>window.modelGate.resolve());
    await idle();
    assert.deepEqual(calls.slice(beforeSetup).map(c=>c.prompt),['Start with the milestones']);
    assert.ok(calls.at(-1).input.includes('Prepare a launch plan'));
    console.log('PASS a direction during setup reaches the first model call in the same turn');
    await send('Draft a message for Aadi Katyal');
    await send('send it');
    await send('Change recipient to Sam Lee');
    await rows.getByText('Change recipient to Sam Lee').waitFor();
    assert.equal(await rows.count(),1);
    draftReady.resolve();
    await review.getByText('Aadi Katyal',{exact:true}).waitFor();
    assert.deepEqual(await writes(),[]);
    assert.equal(await rows.count(),1);
    console.log('PASS an early send command cannot queue or approve a later draft');
    const avatar=review.locator('.scout-recipient-avatar');
    assert.equal(await avatar.innerText(),'AK');
    await rows.getByRole('button',{name:'Steer',exact:true}).click();
    await review.getByText('Sam Lee',{exact:true}).waitFor();
    assert.equal(await avatar.innerText(),'SL');
    await send('Change recipient to Aadi Katyal');
    assert.equal(await avatar.innerText(),'AK');
    await review.getByRole('button',{name:'Edit',exact:true}).click();
    await review.getByLabel('To',{exact:true}).selectOption('room-b');
    assert.equal(await avatar.innerText(),'SL');
    await review.getByRole('button',{name:'Cancel edit'}).click();
    assert.equal(await avatar.innerText(),'AK');
    await send('Make it more formal');
    await review.getByText('Hello Aadi, would 5:00 PM be convenient for you?',{exact:true}).waitFor();
    assert.deepEqual(await writes(),[]);
    await prompt.fill('send it');
    await shot('draft',review);
    await page.evaluate(()=>{window.deliveryGate=Promise.withResolvers();});
    await prompt.press('Enter');
    await page.waitForFunction(()=>window.writes.length===1);
    await send('Yes, send that.');
    await send('Sent it.');
    await send('Did it send?');
    assert.equal(await rows.count(),0);
    await send('Follow up afterward');
    await send('Confirm the recipient');
    await send('Summarize the sent message');
    await steer(rows.last()).click();
    await steer(rows.nth(1)).click();
    await page.evaluate(()=>window.deliveryGate.resolve());
    await idle();
    assert.deepEqual(calls.slice(-3).map(c=>c.prompt),['Summarize the sent message','Confirm the recipient','Follow up afterward']);
    assert.equal((await writes()).length,1);
    assert.equal((await writes())[0].query.room,'room-a');
    assert.equal((await writes())[0].payload.message,'Hello Aadi, would 5:00 PM be convenient for you?');
    assert.ok(await review.isHidden());
    console.log('PASS directions during final delivery run in click order after a single confirmed send');
    await send('Draft a message for Aadi Katyal');
    await avatar.waitFor();
    await send('Cancel');
    await idle();
    assert.equal((await writes()).length,1);
    console.log('PASS recipient avatar, instruction-based revision, typed send and cancel with simulated delivery');
    await send('Draft a message for Aadi Katyal');
    await avatar.waitFor();
    await send('Make it shorter');
    await review.getByText('Revising message…').waitFor();
    const footer=review.locator('.scout-draft-pane .scout-review-actions');
    assert.ok(await footer.getByRole('button',{name:'Send message'}).isDisabled());
    await send('Send it');
    assert.equal(await prompt.inputValue(),'Send it');
    await prompt.fill('');
    await footer.getByRole('button',{name:'Cancel'}).click();
    revisionHold.resolve();
    await idle();
    assert.equal((await writes()).length,1);
    assert.equal(await review.count(),0);
    console.log('PASS a pending revision blocks sending but leaves the draft cancel button usable');
    await page.evaluate(()=>openAssistantThread(null));
    const askDraft=()=>send('Draft a message for Aadi Katyal');
    await askDraft();
    await avatar.waitFor();
    await review.getByRole('button',{name:'Edit',exact:true}).click();
    const edited='Hey Aadi, does 5 PM tomorrow work for you?';
    await review.getByLabel('Message',{exact:true}).fill(edited);
    await review.getByRole('button',{name:'Done',exact:true}).click();
    const question='What time is it in London when it’s 9 AM in New York on January 15?';
    await send(question);
    await idle();
    const answer=page.locator('#assistant-thread .assistant-assistant').last();
    assert.match(await answer.innerText(),/2 PM in London/);
    assert.equal(await rows.count(),0);
    assert.equal((await writes()).length,1);
    assert.ok(await review.getByText(edited,{exact:true}).isVisible());
    assert.ok(await review.evaluate(el=>el.nextElementSibling.classList.contains('assistant-user')));
    await shot('independent',review);
    const savedChat=await page.evaluate(()=>{const id=assistantThreadId;openAssistantThread(null);return id;});
    assert.equal(await review.count(),0);
    await page.evaluate(id=>openAssistantThread(id),savedChat);
    await review.getByText(edited,{exact:true}).waitFor();
    await review.getByRole('button',{name:'Send message',exact:true}).click();
    await idle();
    const replies=await page.evaluate(()=>assistantConversation().content);
    assert.equal(replies.length,4);
    assert.equal(replies[1].replyTo,replies[0].id);
    assert.match(replies[1].text,/I sent the message/);
    assert.equal(replies[2].text,question);
    assert.equal(replies[3].replyTo,replies[2].id);
    assert.equal((await writes()).length,2);
    assert.equal((await writes())[1].payload.message,edited);
    console.log('PASS a fresh prompt gets an independent answer and the original edited card can still send once');
    await askDraft();
    await avatar.waitFor();
    await page.locator('#assistant-file').setInputFiles({name:'details.txt',mimeType:'text/plain',buffer:Buffer.from('New details')});
    await prompt.fill('Summarize these details');
    await page.locator('#assistant-send').click();
    await idle();
    assert.deepEqual(calls.at(-1).context.attachments,[{name:'details.txt',text:'New details'}]);
    assert.ok(await avatar.isVisible());
    await review.getByRole('button',{name:'Cancel',exact:true}).click();
    await idle();
    assert.equal((await writes()).length,2);
    assert.equal(await review.count(),0);
    assert.match(await answer.innerText(),/Summarize these details/);
    console.log('PASS an attachment and the send arrow start a separate turn and the draft can still be cancelled');
    await page.evaluate(()=>{
      openAssistantThread(null);
      window.mailWrites=[];
      getMailAccounts=async()=>[{provider:'gmail',connected:true,email:'me@example.test',connectionId:'mail-fixture'}];
      accountRequest=async(provider,operation,payload)=>{
        mailWrites.push({operation,payload});
        return {ok:true,id:'fixture-draft'};
      };
    });
    await askDraft();
    await avatar.waitFor();
    await send('Please email person@example.test that the agenda is ready');
    const mail=review.filter({hasText:'Agenda ready'});
    const sendMail=mail.getByRole('button',{name:'Send email',exact:true});
    await sendMail.waitFor();
    assert.equal(await review.count(),2);
    await send('Yes, send that.');
    assert.match(await page.locator('#assistant-status').textContent(),/More than one action/);
    assert.equal(await review.count(),2);
    assert.equal(await rows.count(),0);
    assert.deepEqual(await page.evaluate(()=>mailWrites),[]);
    await review.first().getByRole('button',{name:'Cancel',exact:true}).click();
    await idle();
    assert.equal(await review.count(),1);
    assert.ok(await sendMail.isEnabled());
    await send('Stop before answering');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    assert.ok(await sendMail.isDisabled());
    await page.locator('#assistant-stop').click();
    await idle();
    assert.ok(await sendMail.isEnabled());
    await send(question);
    await idle();
    assert.match(await answer.innerText(),/2 PM in London/);
    assert.deepEqual(await page.evaluate(()=>mailWrites),[]);
    await sendMail.click();
    await idle();
    assert.deepEqual(await page.evaluate(()=>mailWrites.map(item=>item.operation)),['draft','send']);
    assert.equal((await writes()).length,2);
    assert.equal(await page.evaluate(()=>assistantHeldReviews.size),0);
    console.log('PASS overlapping message and email approvals stay separate and Stop only interrupts the new turn');
    await send('Please email person@example.test that the agenda is ready');
    await sendMail.waitFor();
    await send('Send the message.');
    await send('Send that?');
    await send('Sent.');
    assert.equal(await rows.count(),0);
    assert.equal(await page.evaluate(()=>mailWrites.length),2);
    await send('Send this to Missing Person.');
    await review.getByText(/Choose the recipient from Edit/).waitFor();
    await send('Send it.');
    assert.equal(await page.evaluate(()=>mailWrites.length),2);
    assert.equal(await rows.count(),0);
    await send('Change the recipient to person@example.test.');
    await page.waitForFunction(()=>!document.querySelector('.scout-review .scout-draft-error').textContent);
    await send('Change the subject to New agenda');
    await review.getByText('New agenda',{exact:true}).waitFor();
    await send(question);
    await idle();
    assert.equal(await page.evaluate(()=>assistantHeldReviews.size),1);
    await send('Yes, send that.');
    await idle();
    assert.equal(await review.count(),0);
    await send('Send it.');
    assert.equal(await rows.count(),0);
    assert.equal(await page.evaluate(()=>assistantHeldReviews.size),0);
    assert.deepEqual(await page.evaluate(()=>mailWrites.map(item=>item.operation)),['draft','send','draft','send']);
    assert.match(await page.evaluate(()=>JSON.stringify(mailWrites[2].payload)),/New agenda/);
    await send('Did you send that?');
    await idle();
    assert.match(await answer.innerText(),/Yes, I sent it to person@example.test/);
    console.log('PASS typed email edit, side question, single live approval and receipt-backed status');
    await page.evaluate(()=>{
      writeAssistantMessage(assistantConversation(),'assistant','A team update is ready.',{
        scoutJob:'job-fixture',proposal:{send:[{kind:'message',room:'Aadi Katyal',body:'Team update'}]}
      });
      syncAssistantConversation();
    });
    const proposal=page.locator('#assistant-thread [data-scout-review]');
    await proposal.click();
    await review.getByText('Team update',{exact:true}).waitFor();
    await review.getByRole('button',{name:'Edit',exact:true}).click();
    await review.getByLabel('Message',{exact:true}).fill('Updated team note');
    await send('Give me a short summary');
    await idle();
    assert.match(await answer.innerText(),/Give me a short summary/);
    assert.equal(await review.getByLabel('Message',{exact:true}).inputValue(),'Updated team note');
    assert.ok(await proposal.isDisabled());
    assert.equal((await writes()).length,2);
    await review.getByRole('button',{name:'Send message',exact:true}).click();
    await proposal.waitFor({state:'detached'});
    assert.equal((await writes()).length,3);
    assert.equal((await writes())[2].payload.message,'Updated team note');
    console.log('PASS a background delivery card keeps its in-progress edit while a separate prompt is answered');
    await page.evaluate(()=>{openAssistantThread(null);setWorkspacePreference('assistantContext','off');refreshAssistantContext();});
    await send('Stop before answering');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await send('Only answer if I resume');
    await rows.waitFor();
    await shot('follow-up',page.locator('.assistant-compose-area'));
    await page.locator('#assistant-stop').click();
    await idle();
    assert.ok(await rows.getByRole('button',{name:'Send',exact:true}).isVisible());
    await page.evaluate(()=>{const id=assistantThreadId;openAssistantThread(null);openAssistantThread(id);});
    await idle();
    assert.ok(!calls.some(c=>c.prompt==='Only answer if I resume'));
    await rows.getByRole('button',{name:'Remove queued message'}).click();
    console.log('PASS Stop prevents the next follow-up from running and leaves it available');
    await page.evaluate(()=>openAssistantThread(null));
    const batch=['Summarize the launch plan','What should we check first?','Who owns the review?'];
    const start=calls.length;
    await send(batch[0]);
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await send(batch[1]);
    await send(batch[2]);
    assert.equal(await rows.count(),2);
    await shot('queued',page.locator('.assistant-compose-area'));
    assert.deepEqual(calls.slice(start).map(c=>c.prompt),batch.slice(0,1));
    queueHold.resolve();
    await idle();
    assert.deepEqual(calls.slice(start).map(c=>c.prompt),batch);
    assert.ok(await queue.isHidden());
    await page.getByText('The product team owns the final review.',{exact:true}).waitFor();
    await shot('sent',page.locator('#assistant-panel'));
    console.log('PASS two queued prompts auto-send in order exactly once without steering');
    await page.evaluate(()=>openAssistantThread(null));
    const backgroundStart=calls.length;
    await send('Prepare a weekly recap');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await send(batch[2]);
    await prompt.fill('Keep this unsent');
    const owner=await page.evaluate(()=>{const id=assistantThreadId;openAssistantThread(null);return id;});
    await prompt.fill('Draft in a different chat');
    backgroundHold.resolve();
    await idle();
    assert.equal(await prompt.inputValue(),'Draft in a different chat');
    assert.deepEqual(calls.slice(backgroundStart).map(c=>c.prompt),['Prepare a weekly recap']);
    await page.evaluate(id=>openAssistantThread(id),owner);
    await idle();
    assert.deepEqual(calls.slice(backgroundStart).map(c=>c.prompt),['Prepare a weekly recap',batch[2]]);
    assert.equal(await prompt.inputValue(),'Keep this unsent');
    assert.ok(await queue.isHidden());
    console.log('PASS successful background completion resumes on return and preserves both drafts');
    for(const switchChat of [false,true]){
      await page.evaluate(()=>openAssistantThread(null));
      await send('Check the latest release notes');
      await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
      await send(batch[1]);
      await rows.waitFor();
      const count=calls.length;
      const thread=await page.evaluate(switchChat=>{
        const id=assistantThreadId;
        if(switchChat)openAssistantThread(null);
        assistantRequests.get(id).abort(new DOMException('The model request timed out.','TimeoutError'));
        return id;
      },switchChat);
      await idle();
      if(switchChat){
        assert.equal(calls.length,count);
        assert.ok(await queue.isHidden());
        await page.evaluate(id=>openAssistantThread(id),thread);
        await idle();
      }
      assert.deepEqual(calls.slice(count).map(c=>c.prompt),[batch[1]]);
      assert.ok(await queue.isHidden());
      assert.equal(await prompt.inputValue(),'');
      assert.match(await page.locator('#assistant-thread').innerText(),/Scout timed out before replying[\s\S]*Start with the sign-up flow/);
    }
    console.log('PASS timeouts advance the queue only in the originating chat, without resending the failed prompt');
    await page.setViewportSize({width:824,height:880});
    await page.locator('.global-tab-bar #assistant').click();
    const drawer=page.frameLocator('.live-tab-body[data-side=right]:visible');
    const field=drawer.locator('#assistant-prompt');
    await field.waitFor();
    await field.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantModel','fixture');
      setWorkspacePreference('assistantContext','page');
    });
    await field.fill('Prepare a team summary');
    await field.press('Enter');
    await field.fill('Keep the summary under fifty words and include next steps.');
    await field.press('Enter');
    const drawerRow=drawer.locator('.scout-queued');
    await drawerRow.waitFor();
    await checkInset(drawer.locator('#assistant-queue'));
    assert.ok(await drawerRow.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await shot('drawer',drawer.locator('.assistant-compose-area'));
    await drawerRow.getByRole('button',{name:'Steer',exact:true}).click();
    await drawer.locator('#assistant-thread').getByText('Done with Keep the summary under fifty words and include next steps.',{exact:true}).waitFor();
    assert.ok(await drawerRow.isHidden());
    await field.evaluate((_,rooms)=>{
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantActions','true');
      workspaceStorage.setItem(scoutApprovalKey,'auto');
      collabRequest=async action=>{
        if(action!=='inbox')throw Error('Unexpected write');
        return {rooms};
      };
    },rooms);
    await field.fill('Draft a message for Aadi Katyal');
    await field.press('Enter');
    const drawerReview=drawer.locator('.scout-review');
    await drawerReview.getByText('Aadi Katyal',{exact:true}).waitFor();
    assert.ok(await drawerReview.evaluate(el=>el.scrollWidth<=el.clientWidth));
    await field.fill(question);
    await field.press('Enter');
    await drawer.locator('.assistant-assistant').getByText(/2 PM in London/).waitFor();
    assert.ok(await drawerRow.isHidden());
    await drawerReview.getByRole('button',{name:'Cancel',exact:true}).click();
    await drawerReview.waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
    console.log('PASS split pane steering, queue layout and an independent prompt during approval');
  }catch(error){
    const drawer=page.frameLocator('.live-tab-body[data-side=right]:visible').locator('#assistant-panel');
    const panel=await drawer.isVisible()?drawer:page.locator('#assistant-panel');
    console.log(errors,await panel.innerText().then(text=>text.slice(-730)),calls.map(c=>c.prompt));
    throw error;
  }finally{
    hold.resolve();draftReady.resolve();drawerHold.resolve();searchHold.resolve();revisionHold.resolve();queueHold.resolve();backgroundHold.resolve();
    await browser.close();
    server.closeAllConnections();server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');

async function test(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const modelInputs=[];
  const handler=createWorkspaceHandler({apiKey:'fixture',models:['fixture'],anthropicKey:'',geminiKey:'',
    queryModel:async(_,opts)=>{
      const input=JSON.parse(opts.body).input.at(-1).content;
      modelInputs.push(input);
      if(input.endsWith('Which email mentions the partner kickoff?')){
        if(!input.includes('Mailbox page'))return Response.json({output:[{type:'function_call',name:'search_connected_app',
          arguments:JSON.stringify({app:'gmail',query:'kickoff'})}]});
        return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Lena sent the kickoff email.'}]}]});
      }
      const text=input.endsWith('Which email has my application tracker?')?'Michael Yan sent the application tracker.':
        input.endsWith('Make it shorter')?'Friday release.':input.endsWith('Draft an email about the release')?
        'To: untrusted@example.test\nSubject: Release update\n\nOur release is scheduled for Friday.':
        input.endsWith('Summarize this email')?'The review is ready.':'Ordinary voice reply.';
      return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
    }});
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const errors=[],writes=[],spoken=[],transcripts=[];
  const base='http://127.0.0.1:'+server.address().port;
  let browser,page;
  try{
    browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
    page=await browser.newPage({viewport:{width:1440,height:900},colorScheme:'dark'});
    page.setDefaultTimeout(15000);
    page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message)});
    const {connectionId,data,status}=require('./scout-live-mail-fixture.cjs')();
    const searches=[],reads=[];
    let limitLookups=false;
    await page.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==base)return route.abort();
      if(url.pathname.startsWith('/api/accounts/')){
        const action=url.pathname.split('/').pop();
        if(req.method()==='POST'){
          const body=req.postDataJSON();
          writes.push({action,body});
          if(action==='archive')return route.fulfill({status:503,json:{error:'Provider offline'}});
          if(action==='star')data.find(m=>m.id===body.id).starred=body.starred;
        }
        const q=(url.searchParams.get('q')||'').toLowerCase();
        if(limitLookups){
          if(action==='list' && q){
            searches.push(q);
            return route.fulfill({status:429,json:{error:'Lookup limited'}});
          }
          if(action==='message'){
            const id=url.searchParams.get('id');
            reads.push([id,url.searchParams.get('connection')]);
            if(id==='limited')return route.fulfill({status:429,json:{error:'Body limited'}});
          }
        }
        const items=data.filter(m=>(m.from+' '+m.subject).toLowerCase().includes(q));
        const message=data.find(m=>m.id===url.searchParams.get('id'));
        return route.fulfill({json:({status,list:{items},message,draft:{id:'draft1'},send:{ok:true}})[action]||{}});
      }
      if(url.pathname==='/api/scout-voice'){
        const payload=req.postDataJSON();
        if(payload.audio)return route.fulfill({json:{text:transcripts.shift()}});
        spoken.push(payload.speak);
        const wav=Buffer.alloc(9644);
        Buffer.from('52494646a40c000057415645666d74201000000001000100803e0000007d00000200100064617461800c0000','hex').copy(wav);
        wav.writeUInt32LE(wav.length-8,4);wav.writeUInt32LE(wav.length-44,40);
        return route.fulfill({json:{sound:wav.toString('base64')}});
      }
      return route.continue();
    });
    await page.addInitScript(()=>{
      window.scoutVoiceEnabled=true;
      window.AudioWorkletNode=class extends AudioWorkletNode{
        constructor(...args){super(...args);window.clip=type=>this.port.onmessage({data:{type,audio:new Int16Array(4000)}});}
      };
      navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream;
    });
    await page.goto(base+'/chat/new',{waitUntil:'domcontentloaded',timeout:45000});
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','fixture');
    });
    const call=page.locator('#scout-voice');
    const live=call.locator('iframe[data-scout-mail]');
    const mail=live.contentFrame();
    const frameBox=()=>live.evaluate(frame=>[frame.offsetLeft,frame.offsetTop,frame.offsetWidth,frame.offsetHeight,
      frame.parentElement.offsetLeft,frame.parentElement.offsetTop]);
    async function checkFooter(size){
      const result=await call.evaluate(dialog=>{
        const footer=dialog.querySelector('footer'),caption=footer.querySelector('.voice-caption');
        const keyboard=footer.querySelector('form'),frame=dialog.querySelector('iframe[data-scout-mail]');
        const before=[caption.hidden,caption.textContent,keyboard.hidden];
        const sizes=new Set(),errors=[];
        for(const text of ['', 'Brief.', 'This is a very long email. '.repeat(120)]){
          for(const typed of [false,true]){
            caption.textContent=text;
            caption.hidden=!text;
            keyboard.hidden=!typed;
            const r=frame.getBoundingClientRect();
            sizes.add([r.x,r.y,r.width,r.height].join(','));
            for(const el of footer.children){
              const b=el.getBoundingClientRect();
              if(!b.width)continue;
              if(b.top<r.bottom || b.bottom>innerHeight || b.left<0 || b.right>innerWidth)
                errors.push(el.className+' outside footer');
            }
            if(text && caption.clientHeight+1<parseFloat(getComputedStyle(caption).lineHeight))errors.push('clipped caption');
            if(text.length>1000 && caption.scrollHeight<=caption.clientHeight)errors.push('caption cannot scroll');
            if(typed){
              const k=keyboard.getBoundingClientRect(),controls=footer.querySelector('.voice-buttons').getBoundingClientRect();
              if(k.bottom>controls.top && k.right>controls.left)errors.push('keyboard overlaps controls');
            }
          }
        }
        [caption.hidden,caption.textContent,keyboard.hidden]=before;
        return {sizes:[...sizes],errors};
      });
      assert.deepEqual(result.errors,[],size);
      assert.equal(result.sizes.length,1,size);
      console.log('PASS stable Mail frame',size,result.sizes[0]);
    }
    const say=async text=>{
      transcripts.push(text);
      await page.evaluate(()=>{clip('start');clip('end');});
      await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.state!=='Transcribing');
    };
    // Let Mail's own 30-second load timeout surface before failing on the caption.
    const caption=part=>page.waitForFunction(part=>document.querySelector('.voice-caption').textContent.includes(part),part,{timeout:35000});
    const shot=async name=>{
      if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,name+'.png')});
    };
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    await say('Open my inbox');
    await caption('Here’s your inbox.');
    await live.waitFor();
    await call.locator('.voice-full').click();
    await page.locator('#scout-voice[data-view=Fullscreen]').waitFor();
    assert.equal(page.url(),base+'/call');
    const chatRoute=()=>page.evaluate(()=>workspaceRoute.hrefFromParams(workspaceNavigation.currentParams()));
    assert.equal(await chatRoute(),base+'/chat/new','Direct Mail navigation should not create a chat turn');
    // The frame capture can take longer than the short fixture audio.
    const secondRead=page.waitForRequest(req=>req.url()===base+'/api/scout-voice' && req.postDataJSON()?.speak?.includes('Noah Park'),{timeout:45000});
    await say('Hey Scout, go over my recent emails.');
    await caption('Avery Brooks');
    const desktop=await frameBox();
    await shot('mail-dark');
    await secondRead;
    await say('Stop reading');
    await page.evaluate(()=>synchronousTheme.set('light'));
    await mail.locator('html[data-theme=light]').waitFor();
    await say('Show me my inbox');
    await caption('Here’s your inbox');
    assert.deepEqual(await frameBox(),desktop);
    await checkFooter('desktop');
    await shot('mail-light');
    await say('Which email mentions the partner kickoff?');
    await caption('Lena sent the kickoff email.');
    const url=page.url();
    assert.equal(url,base+'/call');
    const conversationUrl=base+'/chat/'+await page.evaluate(()=>assistantConversation().id);
    assert.equal(await chatRoute(),conversationUrl);
    await mail.locator('.mailbox-row.scout-pointed[data-id=mail6]').waitFor();
    assert.equal(await mail.locator('.mailbox-row').count(),1);
    const afterLookup=modelInputs.length;
    await say('Can you please open that up for me?');
    await mail.locator('.mail-detail').filter({hasText:'before Thursday'}).waitFor();
    assert.equal(modelInputs.length,afterLookup);
    await say('Open Mail');
    await caption('Here’s your inbox');
    console.log('PASS agent-initiated lookup follows verified provider results');
    // Follow a selection into chat exactly once, without carrying a stale
    // row or other inbox messages into the model request.
    const beforeMulti=modelInputs.length;
    await say('Open the email from example.test and summarize it');
    await caption('several matching emails');
    assert.equal(modelInputs.length,beforeMulti);
    await say('Open the first email and summarize it');
    await mail.locator('.mailbox-row.scout-pointed[data-id=mail0]').waitFor();
    await mail.locator('.mailbox-row[data-id=mail1]').dispatchEvent('pointerdown');
    await page.waitForTimeout(800);
    assert.equal(modelInputs.length,beforeMulti,'Manual input must cancel the pending summary');
    const panes=()=>call.locator('iframe[data-scout-view]:visible').evaluateAll(ns=>ns.sort((a,b)=>a.style.order-b.style.order).map(n=>n.dataset.scoutView));
    const active=async (p)=>{assert.deepEqual(await panes(),p);};
    const reply=async q=>{
      const before=modelInputs.length;
      await say(q);
      for(let i=0;i<100 && modelInputs.length===before;i++)await page.waitForTimeout(60);
      await caption('Ordinary voice reply.');
      await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.state==='Listening');
      assert.equal(modelInputs.length,before+1,q);
      assert.ok(modelInputs.at(-1).endsWith(q));
    };
    await say('Show Mail and Calendar, then open the second result in Mail');
    await caption('Noah Park');
    await active(['Mail','Calendar']);
    assert.equal(modelInputs.length,beforeMulti);
    await reply('Open the first email and summarize it');
    assert.match(modelInputs.at(-1),/review the last three items/);
    assert.doesNotMatch(modelInputs.at(-1),/headcount assumptions/);
    await active(['Mail','Calendar']);
    await reply('Find the email from Noah and look up his details in CRM');
    await active(['Mail','CRM']);
    assert.match(modelInputs.at(-1),/revised mobile screens/);
    assert.doesNotMatch(modelInputs.at(-1),/headcount assumptions/);
    await say('Show Mail, Calendar and Bots then search Bots for research and open the first result');
    await page.waitForFunction(()=>document.querySelector('iframe[data-scout-view=Bots]')?.contentDocument.URL.endsWith('/general-research'));
    await active(['Mail','Calendar','Bots']);
    await reply('What does that one do?');
    assert.match(modelInputs.at(-1),/selectedItem.*Research analyst/);
    await reply('Check my unread emails and see when I am free tomorrow');
    await active(['Mail','Calendar']);
    const dateInCalendar=()=>call.locator('iframe[data-scout-view=Calendar]').evaluate(frame=>frame.contentDocument.URL);
    const dateOffset=days=>page.evaluate(n=>{const d=new Date();d.setDate(d.getDate()+n);return localDayKey(d);},days);
    const tomorrow=await dateOffset(1),nextWeek=await dateOffset(7);
    const expectDay=async day=>{
      await page.waitForFunction(day=>document.querySelector('iframe[data-scout-view=Calendar]')?.contentDocument.URL.includes(day),day,{timeout:5000});
      assert.ok((await dateInCalendar()).includes(day));
    };
    await expectDay(tomorrow);
    await reply('What about next week?');
    await expectDay(nextWeek);
    await reply('What about tomorrow?');
    await expectDay(tomorrow);
    await active(['Mail','Calendar']);
    await reply('Any deadlines coming up?');
    await active(['Tasks']);
    const taskTotals=()=>JSON.parse(modelInputs.at(-1).split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]).taskTotals;
    assert.equal(taskTotals(),undefined);
    await reply('Any scheduling conflicts next week or overdue tasks? Give me just a count for each.');
    const totals=taskTotals();
    assert.equal(totals.asOf,await dateOffset(0));
    assert.ok(Number.isSafeInteger(totals.overdue));
    await active(['Calendar','Tasks']);
    await expectDay(nextWeek);
    await reply('What about next week?');
    await expectDay(nextWeek);
    assert.deepEqual(taskTotals(),totals,'Calendar navigation must not change the overdue cutoff');
    await reply('How many of my tasks are past due?');
    assert.deepEqual(taskTotals(),totals);
    await reply('Schedule a meeting tomorrow and create a follow-up task');
    assert.equal(taskTotals(),undefined);
    await active(['Calendar','Tasks']);
    await say('And my inbox?');
    await caption('Showing Calendar, Tasks, and Mail');
    await active(['Calendar','Tasks','Mail']);
    await say('Close all views');
    await reply('Summarize my inbox without opening it');
    await active([]);
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    console.log('PASS multi-step native + model routing, no external changes');
    await say('Open my inbox');
    await caption('Here’s your inbox');
    await say('Read the second email');
    await caption('revised mobile');
    assert.equal(writes.length,0);
    await shot('mail-reader');
    await say('Summarize this email');
    await caption('The review is ready');
    assert.ok(modelInputs.some(s=>s.endsWith('Summarize this email') && s.includes('revised mobile screens') && !s.includes('the headcount assumptions')));
    console.log('PASS selected message context, no unrelated inbox rows');
    await say('Reply to the second one and tell them I’m available Friday');
    await caption('Here’s the draft');
    await shot('mail-reply');
    assert.equal(await mail.locator('.compose-editor:visible').innerText(),'I’m available Friday');
    await say('Send it');
    await call.locator('.live-confirm').waitFor();
    assert.deepEqual(await frameBox(),desktop);
    await checkFooter('desktop approval');
    await shot('mail-approval');
    await mail.locator('.compose-editor:visible').fill('Friday after 3');
    await call.locator('.live-confirm').waitFor({state:'hidden'});
    assert.equal(writes.length,0);
    await say('Send it');
    await call.locator('.live-confirm').waitFor();
    await say('Confirm send');
    await caption('Message sent');
    await mail.locator('.pane-location span').filter({hasText:'Sent'}).waitFor();
    assert.deepEqual(writes.map(w=>w.action),['draft','send']);
    assert.equal(writes[0].body.replyTo,'mail1');
    assert.equal(writes[0].body.connectionId,connectionId);
    assert.equal(writes[0].body.body,'Friday after 3');
    assert.deepEqual(writes[0].body.to,['noah@example.test']);
    await say('Search my inbox for Priya');
    await caption('Results for Priya');
    assert.equal(await mail.locator('.mailbox-row').count(),1);
    await say('Sort by subject');
    await caption('Sorted by subject');
    assert.equal(await mail.locator('.mailbox-row').count(),1);
    assert.equal(await mail.locator('.mailbox-row').getAttribute('data-id'),'mail2');
    await say('Sort by newest');
    await caption('Newest first');
    assert.equal(await mail.locator('.mailbox-row').count(),1);
    console.log('PASS sorting preserves search and restores newest first');
    await say('Star the first email');
    await call.locator('.live-confirm').waitFor();
    await say('Confirm star');
    await caption('Updated “Quarterly planning”');
    assert.equal(writes.at(-1).body.id,'mail2');
    await say('Show my sent emails');
    await caption('Showing sent');
    await say('Compose a new email');
    await caption('What would you like to write');
    await say('Set the recipient to ava@example.test.');
    await caption('Updated the draft');
    await say('Change the subject to New dates');
    await caption('Updated the draft');
    await say('Write Let’s meet next Tuesday');
    await caption('Updated the draft');
    await shot('mail-compose');
    await say('Save draft');
    await call.locator('.live-confirm').waitFor();
    await say('Confirm save draft');
    await caption('Draft saved.');
    assert.equal(writes.at(-1).body.subject,'New dates');
    assert.deepEqual(writes.at(-1).body.to,['ava@example.test']);
    assert.equal(writes.at(-1).body.body,'Let’s meet next Tuesday');
    await mail.locator('#file-action-dialog[open]').waitFor({state:'hidden'});
    await mail.locator('.pane-location span').filter({hasText:'Drafts'}).waitFor();
    await say('Draft an email about the release');
    await mail.locator('.compose-editor:visible').filter({hasText:'Our release is scheduled'}).waitFor();
    assert.equal(await mail.locator('input[aria-label=To]:visible').inputValue(),'');
    assert.equal(await mail.locator('input[aria-label=Subject]:visible').inputValue(),'Release update');
    assert.equal(writes.length,4);
    await shot('mail-generated');
    await say('Make it shorter');
    await caption('Revised the draft.');
    assert.equal(await mail.locator('.compose-editor:visible').innerText(),'Friday release.');
    assert.equal(await mail.locator('input[aria-label=Subject]:visible').inputValue(),'Release update');
    await call.locator('.voice-full').click();
    await live.waitFor();
    await call.locator('.voice-full').click();
    await say('Open mail');
    await mail.locator('.compose-editor:visible').filter({hasText:'Friday release.'}).waitFor();
    await mail.locator('#file-action-dialog[open]').evaluate(el=>el.close());
    console.log('PASS generated draft, ignored model recipient, restored on fullscreen return');
    await page.setViewportSize({width:390,height:844});
    await page.emulateMedia({reducedMotion:'reduce'});
    await say('Open my inbox');
    await caption('Here’s your inbox');
    const phone=await frameBox();
    await checkFooter('phone');
    await shot('mail-mobile');
    await say('Open the first email');
    await caption('Launch checklist');
    await shot('mail-mobile-reader');
    await say('Delete this email');
    await call.locator('.live-confirm').waitFor();
    assert.deepEqual(await frameBox(),phone);
    await checkFooter('phone approval');
    await shot('mail-mobile-approval');
    await page.setViewportSize({width:844,height:390});
    await checkFooter('landscape approval');
    await page.setViewportSize({width:390,height:844});
    await say('Cancel');
    await caption('Cancelled.');
    await say('Close mail');
    await live.waitFor({state:'detached'});
    await say('Open the email from Priya');
    await caption('Quarterly planning');
    await say('Go back');
    await say('Show unread emails');
    await caption('Here are your unread emails');
    await say('Sort by subject descending');
    await caption('Sorted by subject Z');
    assert.equal(await mail.locator('.mailbox-row').count(),7);
    assert.equal(await mail.locator('.mailbox-row').first().getAttribute('data-id'),'mail5');
    await say('Close Mail');
    await live.waitFor({state:'detached'});
    await page.setViewportSize({width:1280,height:800});
    status.gmail.connected=false;
    await say('Open my inbox');
    await caption('Connect or select an inbox');
    assert.equal(await mail.locator('.mailbox-row').count(),0);
    await say('Close Mail');
    await live.waitFor({state:'detached'});
    status.gmail.connected=true;
    status.outlook={configured:true,connected:true,email:'work@example.test',connectionId:'scout_work_fixture_456'};
    await say('Compose an email to ava@example.test titled Launch saying See you on Friday.');
    await caption('Choose a sending account');
    await mail.getByRole('button',{name:'work@example.test',exact:true}).click();
    await mail.locator('.compose-editor:visible').waitFor();
    assert.equal(await mail.locator('input[aria-label=To]:visible').inputValue(),'ava@example.test');
    assert.equal(await mail.locator('input[aria-label=Subject]:visible').inputValue(),'Launch');
    assert.equal(await mail.locator('.compose-editor:visible').innerText(),'See you on Friday.');
    await say('Send it');
    await call.locator('.live-confirm').filter({hasText:'work@example.test'}).waitFor();
    await call.locator('.live-confirm button').filter({hasText:'Cancel'}).click();
    await caption('Cancelled.');
    await say('Confirm send');
    await caption('Ask for the action again');
    assert.equal(writes.length,4);
    await mail.locator('#file-action-dialog[open]').evaluate(el=>el.close());
    console.log('PASS multi-account draft retained, explicit sender and stale confirmation blocked');
    await say('Open Gmail');
    await caption('Here’s your inbox');
    await say('Archive the second email');
    await call.locator('.live-confirm').filter({hasText:'Noah Park'}).waitFor();
    await mail.locator('.mailbox-row[data-id=mail2]').click();
    await call.locator('.live-confirm').waitFor({state:'hidden'});
    await say('Confirm archive');
    await caption('Ask for the action again');
    assert.equal(writes.length,4);
    await mail.locator('.comm-reader-actions h1').filter({hasText:'Quarterly planning'}).waitFor();
    await say('Archive this email');
    await call.locator('.live-confirm').filter({hasText:'Priya Shah'}).waitFor();
    await say('Confirm archive');
    await caption('Mail did not confirm the change');
    await say('Confirm archive');
    await caption('Ask for the action again');
    assert.equal(writes.length,5);
    assert.equal(writes.at(-1).action,'archive');
    assert.equal(writes.at(-1).body.id,'mail2');
    assert.equal(writes.at(-1).body.connectionId,connectionId);
    console.log('PASS disconnected inbox, manual selection invalidates approval, provider error without a retry');
    await page.evaluate(()=>setWorkspacePreference('assistantActions','false'));
    await say('Star the first email');
    await caption('Enable workspace actions');
    await page.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    await live.waitFor({state:'detached'});
    assert.equal(writes.length,5);
    console.log('PASS small viewport, reduced motion, cancel and permission revocation');
    assert.equal(page.url(),url);
    await call.locator('.voice-full').click();
    await live.waitFor({state:'hidden'});
    assert.equal(await call.getAttribute('data-live-mail'),null);
    // A loaded row can still open when the provider refuses every new search.
    const modelCount=modelInputs.length;
    const example=(id,from,subject,offset)=>({id,from,subject,unread:true,body:'Full text for '+id,preview:'Preview of '+id,
      to:'maya@example.test',date:new Date(Date.now()-offset*60000).toISOString()});
    data.splice(0,data.length,example('receipt','Apple <sales@apple.test>','Your receipt from Apple',0),
      example('security','Apple <sales@apple.test>','Account notice',1),
      example('limited','Example <billing@example.test>','Payment update',2));
    status.outlook.connected=false;
    limitLookups=true;
    await page.evaluate(()=>setWorkspacePreference('assistantContext','workspace'));
    await say('Can you open my receipt from Apple?');
    const body=mail.locator('.mail-detail');
    await body.filter({hasText:'Full text for receipt'}).waitFor();
    await caption('Your receipt from Apple');
    await shot('mail-open-receipt');
    const goBack=async()=>{
      await mail.getByRole('button',{name:'Back to messages'}).click();
      await mail.locator('.mailbox-row').first().waitFor();
    };
    for(const text of ['Open “Your receipt from Apple”','Open the Apple receipt','Click on the first email',
      'Click the top email for me','Open that first email on the screen above',
      'Open the email titled Your receipt from Apple','Open the latest email from Apple']){
      await goBack();
      await say(text);
      await body.filter({hasText:'Full text for receipt'}).waitFor();
    }
    await goBack();
    await say('Open the Apple email');
    await caption('several matching emails');
    assert.equal(await body.count(),0);
    await say('Open number two');
    await body.filter({hasText:'Full text for security'}).waitFor();
    await goBack();
    await say('Sort by subject');
    await caption('Sorted by subject A');
    await say('Open the latest email from Apple');
    await body.filter({hasText:'Full text for receipt'}).waitFor();
    await goBack();
    await mail.locator('.mailbox-row[data-id=receipt]').click();
    await body.filter({hasText:'Full text for receipt'}).waitFor();
    await say('Read this email');
    await caption('Full text for receipt');
    assert.deepEqual(reads,[['receipt',connectionId],['security',connectionId]]);
    assert.deepEqual(searches,[]);
    await goBack();
    await say('Open the email from Example');
    await caption('Only the saved preview');
    await body.filter({hasText:'Preview of limited'}).waitFor();
    assert.equal(modelInputs.length,modelCount);
    assert.deepEqual(searches,[]);
    assert.equal(writes.length,5);
    console.log('PASS sender, quoted title, manual selection, ambiguity, cached body and limited provider preview');
    await call.locator('.live-close').click();
    data.unshift(example('tracker','Michael Yan <michael@example.test>','Where do all your applications stand right now?',-1));
    await say('Show my inbox');
    await mail.locator('.mailbox-row[data-id=tracker]').waitFor();
    await say('Which email has my application tracker?');
    await caption('Michael Yan sent the application tracker');
    const afterAnswer=modelInputs.length;
    for(const command of ['Could you just open it for me?','Open Michael Yan’s email','Click the email from Michael Yan on the screen above']){
      await say(command);
      await body.filter({hasText:'Full text for tracker'}).waitFor();
      await goBack();
    }
    await say('Click on it');
    await caption('Which email?');
    assert.deepEqual(searches,[]);
    assert.equal(modelInputs.length,afterAnswer);
    assert.equal(writes.length,5);
    console.log('PASS spoken references and visible sender use the native reader without an external search');
    await call.locator('.end-voice').click();
    await page.waitForURL(conversationUrl);
    assert.equal(await live.count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS fullscreen native Mail, microphone turns, both themes, interruptions, read-only preview, reply, approval invalidation, confirmed send, search, star, folders, compose, save and cleanup');
  }catch(error){
    console.log('Last voice lines',spoken.slice(-4),await page?.locator('#scout-voice').innerText({timeout:900}).catch(()=>''),page?.frames().map(f=>f.url()));
    if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,'failure.png')});
    throw error;
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
test().catch(e=>{console.error(e);process.exitCode=1;});

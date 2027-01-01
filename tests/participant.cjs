const {chromium}=require('playwright');
const {randomUUID}=require('node:crypto');
const {mkdtemp,rm}=require('node:fs/promises');
const assert=require('node:assert/strict');
(async()=>{
 const {createLocalMeeting,synthesize}=await import('../meeting-scout-local.mjs');
 const dir=await mkdtemp('/private/tmp/room-scout-test-');
 let release;
 const hold=new Promise(resolve=>{release=resolve;});
 const server=createLocalMeeting({voice:async(...args)=>{await hold;const t=Date.now();const bytes=await synthesize(...args);console.log("synthesis",t,Date.now()-t,bytes?.length);return bytes},meetingArchiveDirectory:dir,collabDirectory:dir+'/collab'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
 const errors=[];
 try{
 const key=randomUUID(),secret=randomUUID(), url=base+'/call.html#'+key;
 const result=await fetch(base+'/api/meetings/'+key+'/reserve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({secret})});
 assert.equal(result.status,200);
 const photo=async(p,name)=>{
   console.log(name);
   if(process.env.ARTIFACTS_ONLY&&name!=='01-artifacts')return;
   if(!process.env.SHOTS||Number(name.slice(0,2))<Number(process.env.FIRST_SHOT||0))return;
   for(const mode of ['light','dark']){
     await p.evaluate(mode=>document.documentElement.dataset.theme=mode,mode);
     await p.waitForTimeout(175);
     if(Number(name.slice(0,2))>=37)await p.locator('.ms-card').last().evaluate(el=>el.scrollIntoView({block:'end'}));
     await p.screenshot({path:process.env.SHOTS+'/'+name+'-'+mode+'.png'});
   }
 };
 async function open(host){
   const p=await browser.newPage({viewport:{width:1152,height:740},permissions:['microphone','camera']});
   p.setDefaultTimeout(20000);
   p.on('response',r=>{if(r.url().includes('participant/'))console.log('audio',r.status(),Date.now())});
   p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,120))});
   p.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
   await p.route('**/*',r=>(r.request().url().startsWith(base)||r.request().url().startsWith("blob:"))?r.continue():r.abort());
   await p.addInitScript(()=>{window.SpeechRecognition=window.MeetingCaptionEngine=class{start(){window.asr=this}abort(){window.asr=null}}});
   await p.goto(url+(host?'~'+secret:''));
   await p.waitForFunction(()=>window.roomScout);
   return p;
 }
 const h=await open(true);
 const click=(p,text)=>p.getByRole('button',{name:text,exact:true}).first().click();
 const chat=async(p,text)=>{
   if(!await p.locator('#message').isVisible())await p.click('#chat-button');
   await p.fill('#message',text);await p.press('#message','Enter');
 };
 const state=(p,val)=>p.locator('#ms-tile[data-state="'+val+'"]').waitFor();
 const caption=async(p,text)=>p.evaluate(text=>request('caption',{text,participant:roomScout.sharing(),utterance:crypto.randomUUID(),revision:1}),text);
 const watch=async p=>p.evaluate(()=>{
   const el=document.querySelector('#ms-tile');
   window.timings={};
   new MutationObserver(()=>{window.timings[el.dataset.state]=Date.now()}).observe(el,{attributes:true,attributeFilter:['data-state']});
 });
 await h.click('#access-public');
 if(process.env.SHARED_CHAT){
   const deliveries=[];
   async function mailbox(p,user){
     await p.route('**/api/accounts/**',route=>{
       const path=new URL(route.request().url()).pathname;
       if(path.endsWith('/status'))return route.fulfill({json:{gmail:{connected:true,email:user+'@example.test'}}});
       deliveries.push([user,path,route.request().postDataJSON()]);
       return route.fulfill({json:path.endsWith('/draft')?{id:'test-draft'}:{ok:true}});
     });
     await p.setViewportSize({width:1152,height:950});
   }
   async function join(p,user){
     await mailbox(p,user);
     if(p!==h)await p.fill('#name',user);
     await p.click('#join-submit');await p.locator('#stage').waitFor();
     await p.click('#chat-button');
   }
   await join(h,'Host');
   const g=await open(false);await join(g,'Maya');
   await chat(h,'We decided to launch Thursday.');
   await chat(g,'@Scout draft an email about the launch');
   for(const p of [h,g])await p.locator('.ms-send:enabled').waitFor();
   await h.getByLabel('To',{exact:true}).fill('team@example.test');
   await g.waitForFunction(()=>document.querySelector('[aria-label="To"]').value==='team@example.test');
   await g.locator('.ms-body').fill('Team, our launch is confirmed for Thursday.');
   await h.waitForFunction(()=>document.querySelector('.ms-body').value.startsWith('Team,'));
   const late=await open(false);await join(late,'Alex');
   await late.locator('.ms-send:enabled').waitFor();
   for(const [i,p] of [h,g,late].entries()){
     assert.equal(await p.locator('.ms-body').inputValue(),'Team, our launch is confirmed for Thursday.');
     assert.equal(await p.locator('.ms-field select').inputValue(),['Host','Maya','Alex'][i]+'@example.test');
     await photo(p,['01-host','02-guest','03-late'][i]);
   }
   await g.locator('.ms-send').click();
   for(const p of [h,g,late])await p.locator('.ms-card').getByText('Sent',{exact:true}).waitFor({timeout:45000}).catch(async e=>{console.log(await p.locator('.ms-card').innerText(),deliveries.length);throw e});
   assert.deepEqual(deliveries.map(d=>d[0]),['Maya','Maya']);
   assert.equal(await h.locator('.ms-card [aria-label="From"]').count(),0);
   await photo(h,'04-sent');
   await chat(h,'@Scout draft a message saying See you Thursday!');
   const msg=p=>p.locator('[data-kind=message]');
   // Capture both buttons before either click can finish and remove its peer.
   const sends=await Promise.all([g,h].map(p=>msg(p).locator('.ms-send').elementHandle()));
   await Promise.all(sends.map(handle=>handle.evaluate(b=>b.click())));
   for(const p of [h,g,late]){
     await msg(p).getByText('Sent',{exact:true}).waitFor();
     assert.equal(await p.evaluate(()=>meetingChatEntries.filter(e=>e.text==='See you Thursday!').length),1);
   }
   await chat(g,'@Scout create a task to review the brief');
   await late.locator('[data-kind=task]').getByText('Cancel',{exact:true}).click();
   for(const p of [h,g,late])await p.locator('[data-kind=task]').getByText('Cancelled',{exact:true}).waitFor();
   assert.deepEqual(errors,[]);
   console.log('PASS shared chat, guest send, concurrent submit, late join, cancellation and account separation');
   return;
 }
 if(process.env.ADD_PEOPLE){
   await h.click('#join-submit');await h.locator('#stage').waitFor();
   const g=await open(false);
   await g.fill('#name','Maya');await g.click('#join-submit');await g.locator('#stage').waitFor();
   await h.click('#people-button');
   await h.locator('#people').getByText('Maya · Participant').waitFor();
   await h.mouse.move(0,0);await photo(h,'01-panel');
   await click(h,'Add participants');await photo(h,'02-invite');
   await h.context().grantPermissions(['clipboard-write','clipboard-read']);
   await click(h,'Copy meeting link');
   await h.getByText('Meeting link copied.').waitFor();
   const link=await h.evaluate(()=>navigator.clipboard.readText());
   assert.ok(link&&!link.includes(secret)&&link===await h.evaluate(()=>meetingLinks.invite(room)));
   await h.evaluate(()=>Object.defineProperty(navigator,'share',{value:async data=>{window.shared=data.url}}));
   await click(h,'Add participants');await click(h,'Share meeting link');
   assert.equal(await h.evaluate(()=>window.shared),link);
   await g.click('#people-button');await click(g,'Add participants');await photo(g,'03-guest');
   await click(g,'Request Scout');await h.locator('.ms-toast button').waitFor();
   assert.equal(await h.locator('#ms-tile').count(),0);
   await click(h,'Add participants');await h.locator('.ms-invites .ms-contact').last().click();
   await state(h,'Ready');await state(g,'Ready');
   await h.waitForFunction(()=>document.querySelector('.ms-toast').hidden);
   await h.mouse.move(0,0);await photo(h,'04-joined');
   await click(h,'Add participants');
   assert.ok(await h.getByText('Scout is already here').isDisabled());
   await photo(h,'05-already');
   assert.deepEqual(errors,[]);
   console.log('PASS panel, guest link, share, approval, Scout and duplicate prevention');
   return;
 }
 if(process.env.INVITE_ONLY){
   await h.click('#join-submit');await h.locator('#stage').waitFor();
   const absent=()=>h.locator('#ms-tile').waitFor({state:'detached'});
   const present=async()=>{await state(h,'Ready');assert.equal(await h.locator('#ms-tile').count(),1);};
   const leave=async()=>{await chat(h,'@Scout leave');await absent();};
   let attempts=0;
   await h.route('**/participant',route=>{
     if(route.request().method()==='POST'&&route.request().postDataJSON().op==='invite'&&++attempts===1)return route.abort();
     return route.continue();
   });
   await h.evaluate(()=>{meetingScoutBusy=true;});
   await chat(h,'@SCOUT, could you hop on this call?');
   await present();assert.equal(attempts,2);
   await h.evaluate(()=>{meetingScoutBusy=false;});
   await chat(h,'@Scout join');await present();assert.equal(attempts,2);
   await leave();
   for(const message of ['Please invite @Scout to the meeting','@Scout. Rejoin us!','Hey @scout can you join in on our call?']){
     await chat(h,message);await present();await leave();
   }
   await h.click('#people-button');await click(h,'Add participants');await click(h,'Invite Scout');await present();await leave();
   const g=await open(false);
   await g.fill('#name','Maya');await g.click('#join-submit');await g.locator('#stage').waitFor();
   await chat(g,'@Scout jump into the meeting');
   await h.locator('.ms-toast button').waitFor();await absent();
   await h.locator('.ms-toast button').click();await present();await state(g,'Ready');
   await leave();
   await chat(g,'@Scout join');await h.locator('.ms-toast button').waitFor();await absent();
   await h.locator('.ms-toast button').click();await present();
   assert.deepEqual(errors,[]);
   console.log('PASS retry, busy chat, duplicate invite, mention placement, rejoin, Participants and guest approval');
   return;
 }
 if(process.env.JOIN_ONLY){
   await h.click('#join-submit');await h.locator('#stage').waitFor();
   await h.click('#audio');
   await chat(h,'@Scout join');
   await state(h,'Listening');await h.waitForFunction(()=>roomScout.sharing()&&window.asr);
   assert.equal(await h.locator('dialog[open]').count(),0);
   await photo(h,'01-auto');
   const g=await open(false);
   await g.fill('#name','Maya');await g.click('#join-submit');await g.locator('#stage').waitFor();
   await g.click('#audio');await g.waitForFunction(()=>roomScout.sharing()&&window.asr);
   await g.click('#people-button');await photo(g,'02-late');
   await g.locator('.ms-person').getByText('Pause sharing').click();
   await g.waitForFunction(()=>!roomScout.sharing());
   await chat(h,'@Scout leave');await g.locator('#ms-tile').waitFor({state:'detached'});
   await chat(h,'@Scout join');await state(g,'Listening');
   assert.ok(!await g.evaluate(()=>roomScout.sharing()));
   await g.locator('.ms-person').getByText('Resume sharing').click();
   await g.waitForFunction(()=>roomScout.sharing()&&window.asr);
   await g.click('#audio');await g.waitForFunction(()=>!window.asr);
   assert.equal(await g.evaluate(()=>request('caption',{participant:roomScout.sharing(),text:'Hey Scout, what happened?'}).catch(e=>e.status)),409);
   await g.click('#audio');await g.waitForFunction(()=>roomScout.sharing()&&window.asr);
   await h.click('#people-button');await photo(h,'03-people');
   assert.deepEqual(errors,[]);
   console.log('PASS existing speaker, late arrival, pause through rejoin, mute cutoff and automatic resume');
   return;
 }
 let g,started;
 if(process.env.ARTIFACTS_ONLY){
   await h.click('#join-submit');await h.locator('#stage').waitFor();
   await chat(h,'@Scout join');await state(h,'Ready');
   g=await open(false);
   await g.fill('#name','Maya');await g.click('#join-submit');await g.locator('#stage').waitFor();
   await chat(g,'We agreed to launch on Thursday.');
   await chat(g,'I will send the revised brief by Tuesday.');
   started=Date.now();
 }else{
 await photo(h,'01-lobby');
 await h.click('#invite-team');await photo(h,'02-contact');await h.click('.ms-dialog .ms-contact');
 await photo(h,'04-planned');
 await h.click('#join-submit');await state(h,'Ready');
 await h.click('#people-button');await photo(h,'05-participants');
 await h.locator('.ms-person').getByText('Remove',{exact:true}).click();
 await h.locator('#ms-tile').waitFor({state:'detached'});
 await photo(h,'07-add-mid-call');
 g=await open(false);
 await g.fill('#name','Maya');await g.click('#join-submit');await g.locator('#stage').waitFor();
 await chat(g,'Our launch is planned for Thursday.');
 await chat(g,'@SCOUT what was the meeting about?');
 await g.locator('#messages .scout-reply').waitFor();
 assert.equal(await g.locator('#ms-tile').count(),0);
 await photo(g,'22-chat-only');
 await chat(g,'@Scout What is 18% of 2400?');
 await g.locator('#messages .scout-reply').filter({hasText:'432'}).last().waitFor();
 assert.equal(await g.locator('#ms-tile').count(),0);
 await chat(g,'@SCOUT could you hop on this call?');
 await h.locator('.ms-toast button').waitFor();await photo(h,'08-guest-request');
 await h.click('.ms-toast button');await photo(h,'09-approval');
 await state(g,'Ready');
 assert.equal(await g.evaluate(()=>request('participant',{op:'remove'}).catch(e=>e.status)),403);
 await chat(h,'We agreed to launch on Thursday.');
 await chat(g,'I will send the revised brief by Tuesday.');
 await g.click('#audio');await g.waitForFunction(()=>window.asr&&roomScout.sharing());
 await photo(g,'10-notice');
 await state(h,'Listening');await photo(h,'11-listening');
 const speak=async text=>g.evaluate(text=>{
   const meter=speakingMeters.get(session.id);
   if(meter)meter.independentVoiceAt=performance.now();
   window.asr.onresult({results:[Object.assign([{transcript:text}],{isFinal:true})],resultIndex:0});
 },text);
 await speak('The team approved the new onboarding design.');
 await g.waitForFunction(async()=> (await request('participant')).recap.decisions.some(t=>t.includes('onboarding')));
 await Promise.all([watch(h),watch(g)]);
 started=Date.now();console.log('start',started);
 const captureThinking=process.env.SHOTS&&Number(process.env.FIRST_SHOT||0)<=30;
 if(!captureThinking)release();
 await speak('Hey Scout, what are the action items?');
 if(captureThinking){await state(h,'Thinking');await photo(h,'30-thinking');release();}
 await state(h,'Speaking');await state(g,'Speaking');await photo(g,'23-wake');
 const measure=async(field,t)=>Promise.all([h,g].map(async p=>(await p.evaluate(key=>window.timings[key],field))-t));
 if(!captureThinking)console.log('From ASR result to playback ms',await measure('Speaking',started));
 const stopAt=Date.now();
 await speak('Hey Scout stop');await Promise.all([state(h,'Listening'),state(g,'Listening')]);
 console.log('From stop transcript to quiet ms',await measure('Listening',stopAt));
 await chat(g,'@Scout What is 37 times 14?');
 await g.locator('#messages .scout-reply').filter({hasText:'518'}).last().waitFor();
 await speak('Hey Scout, double that.');
 await g.locator('#messages .scout-reply').filter({hasText:'1036'}).last().waitFor();
 await state(g,'Speaking');
 await speak('Hey Scout stop');await Promise.all([state(h,'Listening'),state(g,'Listening')]);
 console.log('PASS typed question and spoken follow-up in a meeting');
 const second=Date.now();await chat(h,'@Scout what was this meeting about?');
 await h.locator('#messages .scout-reply').filter({hasText:'onboarding'}).last().waitFor();
 await photo(h,'12-chat');
 await state(h,'Listening');
 const muted=p=>p.locator('#ms-tile [data-indicator=audio]').isVisible();
 assert.ok(await muted(h));
 const before=await h.locator('#messages .scout-reply').count();
 await caption(g,'What are our next steps?');await h.waitForTimeout(1100);
 assert.equal(await h.locator('#messages .scout-reply').count(),before);
 await caption(g,'Hey Scout, what did we decide?');
 await state(h,'Speaking');await state(g,'Speaking');
 assert.ok(!await muted(h));await photo(h,'13-speaking');
 await caption(g,'Wait, I need to clarify something.');
 await state(h,'Listening');assert.ok(await muted(h));await photo(h,'14-idle');
 await chat(h,'@Scout mute');await state(g,'Muted');await photo(h,'16-muted');
 await chat(h,'@Scout show meeting decisions and actions in a table');
 await h.locator('.ms-report table').waitFor();
 await photo(h,'28-table');
 const csv=h.waitForEvent('download');
 await h.locator('.ms-report button').first().click();
 assert.equal((await csv).suggestedFilename(),'Meeting actions.csv');
 await chat(h,'@Scout chart the action items from the meeting');
 await h.locator('.ms-report meter').first().waitFor();
 await photo(h,'29-chart');
 }
 const calls=[];
 await h.route('**/api/accounts/**',async route=>{
   const req=route.request(),path=new URL(req.url()).pathname;
   if(path.endsWith('/status'))return route.fulfill({json:{gmail:{connected:true,email:'host@example.test'}}});
   calls.push([path,req.postDataJSON()]);
   await route.fulfill({json:path.endsWith('/draft')?{id:'draft123'}:{ok:true}});
 });
 await h.setViewportSize({width:1152,height:990});
 await chat(g,'@Scout draft an email with our next steps');
 if(!await h.locator('#message').isVisible())await h.click('#chat-button');
 await h.locator('.ms-send:enabled').waitFor();
 await g.locator('.ms-card').first().waitFor();
 assert.equal(await h.locator('dialog[open]').count(),0);
 const content=await h.locator('.ms-body').inputValue();
 assert.match(content,/Thursday/);assert.doesNotMatch(content,/Meeting context|draft an email/i);
 const beforeInvalid=await h.evaluate(()=>meetingChatEntries.find(e=>e.draft?.email).draft.revision);
 await click(h,'Send');assert.equal(calls.length,0);
 await h.getByText('Enter a valid recipient.',{exact:true}).waitFor();
 assert.equal(await h.evaluate(()=>meetingChatEntries.find(e=>e.draft?.email).draft.revision),beforeInvalid);
 await h.locator('.ms-field input').first().fill('team@example.test');
 await h.locator('.ms-card[data-artifact]').waitFor({timeout:45000}).catch(async e=>{console.log(await h.locator('.ms-card').innerText());throw e});
 const draftId=await h.locator('.ms-card').getAttribute('data-artifact');
 assert.equal(calls.length,0);
 await photo(h,'33-draft');
 await click(h,'Edit draft');await h.locator('.ms-body').fill(content+'\nAlex');
 await click(h,'Expand draft');await photo(h,'35-expanded');
 await h.context().grantPermissions(['clipboard-read','clipboard-write']);
 await click(h,'Copy draft');
 await h.getByText('Copied',{exact:true}).waitFor();
 assert.match(await h.evaluate(()=>navigator.clipboard.readText()),/Alex/);
 await click(h,'Collapse draft');
 await h.locator('.ms-send').evaluate(b=>{b.click();b.click()});
 await h.getByText('Sent',{exact:true}).waitFor({timeout:45000}).catch(async e=>{console.log(await h.locator('.ms-card').innerText(),calls.length);throw e});
 assert.deepEqual(calls.map(c=>c[0]),['/api/accounts/gmail/draft','/api/accounts/gmail/send']);
 assert.equal(calls[0][1].body,content+'\nAlex');assert.equal(calls[1][1].id,'draft123');
 await g.locator('.ms-card').first().getByText('Sent',{exact:true}).waitFor();
 await photo(h,'36-sent');
 const workspaceFrame=h.frames().find(f=>f.url()===base+'/meetings');
 await workspaceFrame.waitForFunction(id=>files.some(f=>f.id===id&&f.scoutArtifact.state==='Sent'&&f.content.includes('Alex')),draftId);
 assert.equal(await h.locator('#ms-tile [data-indicator=audio]').isVisible(),true);
 for(const [kind,prompt,name] of [
   ['task','create a task to send the launch brief','37-task'],
   ['event','schedule an event "Launch review" tomorrow at 3 PM to 4 PM','38-event'],
   ['doc','create a document "Launch brief"','39-document'],
   ['note','create a note "Launch notes"','40-note'],
   ['sheet','create a spreadsheet "Launch tracker"','41-sheet'],
   ['slide','create a presentation "Launch plan"','42-slide'],
   ['chart','create a chart "Decisions and actions"','45-chart'],
   ['message','draft a message saying Thanks everyone! Please share the revised brief by Tuesday.','43-message']
 ]){
   // Continue past twelve room turns without waiting for a quota reset.
   await chat(g,'@Scout '+prompt);
   const card=h.locator('.ms-card[data-kind='+kind+']');
   await card.waitFor();
   await g.locator('.ms-card[data-kind='+kind+']').waitFor();
   if(kind==='task'){
     await card.getByLabel('Assignee').fill('Maya');
     await card.getByLabel('Due').fill('2099-06-01');
     await card.getByLabel('Priority').selectOption('High');
   }
   if(kind==='event'){
     await card.locator('summary').click();await card.getByLabel('Location').fill('Conference room');
     await photo(h,'44-options');await card.locator('summary').click();
   }
   await card.getByLabel('Edit draft').click();await h.mouse.move(0,0);
   await h.evaluate(()=>document.activeElement.blur());
   await card.locator('.ms-artifact').filter({hasText:'Saved to Artifacts'}).waitFor().catch(async e=>{console.log(await card.innerText());throw e});
   await photo(h,name);
   await card.getByLabel('Expand draft').click();await photo(h,name+'-expanded');
   await card.getByLabel('Collapse draft').click();
   await card.getByLabel('Copy draft').click();await card.getByText('Copied',{exact:true}).waitFor();
   await card.locator('.ms-send').evaluate(b=>{b.click();b.click()});
   await card.locator('.ms-feedback').filter({hasText:/^(Created|Sent)$/}).waitFor({timeout:45000}).catch(async e=>{console.log(await card.innerText());throw e});
   await photo(h,name+'-done');
   if(kind==='message')await g.getByText('Thanks everyone! Please share the revised brief by Tuesday.',{exact:true}).waitFor();
   else{
     const id=await card.getAttribute('data-saved');
     const w=h.frames().find(f=>f.url()===base+'/meetings');
     assert.ok(await w.evaluate(({kind,id})=>kind==='event'?workspaceRecords.some(r=>r.id===id&&r.location==='Conference room'):
       kind==='task'?files.some(f=>f.tasks?.some(t=>t.id===id&&t.priority==='High'&&t.assignee==='Maya')):files.some(f=>f.id===id&&(kind==='chart'?validChartReport(f.content):f.content.length)),{kind,id}));
   }
 }
 const check=h.frames().find(f=>f.url()===base+'/meetings');
 await check.goto(base+'/meetings');
 await check.waitForFunction(()=>files.some(f=>f.tasks?.some(t=>t.title==='Send the launch brief'&&t.priority==='High'))&&workspaceRecords.some(r=>r.title==='Launch review')&&['Doc','Note','Sheet','Slide','Chart'].every(type=>files.some(f=>f.type===type)));
 console.log('PASS persisted across workspace reload');
 if(process.env.ARTIFACTS_ONLY){
   const rows=await check.evaluate(()=>files.filter(f=>f.scoutArtifact).map(f=>[f.scoutArtifact.kind,f.scoutArtifact.state]));
   console.log(rows);assert.equal(rows.length,9);
   assert.ok(rows.every(([k,v])=>v===(['message','email'].includes(k)?'Sent':'Created')));
   await chat(h,'@Scout draft an email subject: Launch follow-up body: Please confirm the release date.');
   await h.locator('.ms-card[data-artifact]').nth(9).waitFor();
   await chat(h,'@Scout show meeting decisions and actions in a table');
   await chat(h,'@Scout chart the action items from the meeting');
   await check.waitForFunction(()=>files.filter(f=>f.scoutArtifact?.sourceId).length===12);
   assert.equal(await check.evaluate(()=>new Set(files.map(f=>f.scoutArtifact?.sourceId).filter(Boolean)).size),12);
   const page=h;
   await page.addInitScript(record=>{
     if(window!==window.top)return;
     localStorage.setItem('synchronous.records',JSON.stringify([record]));
     window.synchronousStaticPreview=true;window.briqNativeMeetings=true;
   },{id:randomUUID(),type:'meeting',url,title:'Launch review meeting',when:new Date(Date.now()-7200000).toISOString(),end:new Date(Date.now()-3600000).toISOString()});
   await page.setViewportSize({width:1100,height:1360});
   page.on('response',r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname)});
   await page.goto(base+'/meetings');
   await page.waitForFunction(()=>files.filter(f=>f.scoutArtifact).length===12);
   await page.locator('.meeting-entry-title').filter({hasText:'Launch review meeting'}).click();
   await page.getByRole('tab',{name:'Artifacts'}).click();
   const panel=page.locator('[data-material=artifacts]');
   assert.equal(await panel.locator('.scout-file-card').count(),12);
   for(const theme of ['light','dark']){
     await page.evaluate(t=>window.synchronousTheme.set(t),theme);
     await panel.evaluate(el=>{el.scrollTop=0;el.scrollIntoView({block:'end'});});
     await page.waitForTimeout(650);
     if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/01-artifacts-'+theme+'.png'});
     await panel.evaluate(el=>el.scrollTop=el.scrollHeight);
     await page.waitForTimeout(650);
     if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/02-reports-'+theme+'.png'});
     assert.equal(await panel.locator('.scout-file-unavailable').count(),0);
     const labels=await panel.locator('.scout-file-footer small').allTextContents();
     assert.ok(['Draft · Email','Sent · Email','Sent · Message','Created · Task','Created · Event','Created · Chart'].every(label=>labels.includes(label)));
   }
   assert.deepEqual(errors,[]);console.log('PASS artifacts');return;
 }
 await h.click('#people-button');await h.click('.ms-person .ms-contact');await photo(h,'18-recap');
 assert.match(await h.locator('.ms-summary').innerText(),/Thursday/);
 await click(h,'Continue in Scout');await photo(h,'19-follow-up');
 const pending=h.waitForEvent('popup');
 await click(h,'Open Scout draft');
 const draft=await pending;
 await draft.waitForFunction(()=>document.querySelector('#assistant-prompt')?.value.includes('Thursday'),null,{timeout:50000});
 await draft.waitForTimeout(700);
 await photo(draft,'24-draft');
 await draft.close();
 const restored=g.waitForResponse(r=>r.url().endsWith('/materials')&&r.ok(),{timeout:30000});
 await g.route('**/events',route=>route.abort(),{times:1});
 await chat(h,'Checking the updated launch date');
 await restored;
 await chat(h,'Checking the follow-up list');
 await g.locator('#messages').getByText('Checking the follow-up list',{exact:true}).waitFor();
 assert.equal(await g.locator('#messages').getByText('Checking the updated launch date',{exact:true}).count(),1);
 await state(g,'Muted');
 console.log('PASS short polling disconnect and chat recovery');
 await h.setViewportSize({width:390,height:820});await h.click('#people-button');await photo(h,'20-mobile');await h.locator('.ms-person').getByText('Remove',{exact:true}).click();
 await g.locator('#ms-tile').waitFor({state:'detached'});
 await h.setViewportSize({width:1152,height:740});
 await chat(h,'@Scout please join this meeting');await photo(h,'21-chat-invite');
 await state(h,'Listening');
 await chat(h,'We decided to review the launch on Friday.');
 await h.evaluate(()=>leaveMeeting());
 await click(h,'Meeting recap');
 await photo(h,'25-after');
 assert.match(await h.locator('.ms-summary').innerText(),/Friday/);
 await g.locator('#ms-tile').waitFor({state:'detached'});
 assert.deepEqual(errors,[]);console.log('PASS');
 }finally{await browser.close();server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});

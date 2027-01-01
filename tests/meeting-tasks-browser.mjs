import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdtemp,rm,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {createWorkspaceHandler} from '../server.mjs';
import {createMeetingArchive,rememberScoutArtifact} from '../server/meetings/meeting-archive.mjs';


const directory=await mkdtemp(join(tmpdir(),'briq-meeting-tasks-'));
const server=createServer(createWorkspaceHandler({meetingArchiveDirectory:directory,meetingOrigin:null,
  apiKey:'',models:[],anthropicKey:'',geminiKey:'',meetingNetworkConfig:{},collabDirectory:directory+'/collab'}));
let browser;
try{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const key=randomUUID(),secret=randomUUID();
  const api=origin+'/api/meetings/'+key+'/';
  const send=async(action,data,peer)=>{
    const reply=await fetch(api+action,{method:'POST',headers:{origin,'content-type':'application/json',
      ...(peer?{'x-participant':peer.id,authorization:'Bearer '+peer.token}:{})},body:JSON.stringify(data)});
    const result=await reply.json();
    assert.ok(reply.ok,action+': '+JSON.stringify(result));
    return result;
  };
  await send('reserve',{secret});
  const host=await send('join',{name:'Alex',hostKey:secret,start:true,access:'public'});
  const guest=await send('join',{name:'Maya'});
  const sam=await send('join',{name:'Sam'});
  await send('transcribing',{enabled:true},host);
  for(const peer of [host,guest])await send('state',{audio:true},peer);
  const say=(peer,text)=>send('caption',{text,utterance:randomUUID(),final:true,revision:1},peer);
  const transcript=[
    'Should we ship on Wednesday?',
    'The budget has not been approved.',
    'We agreed to launch on Thursday.',
    'I’ll send the revised brief by Tuesday.',
    'Who will cover support on launch day?'
  ];
  for(const [i,line] of transcript.entries())await say(i%2?guest:host,line);
  const message='I will update the release checklist today.';
  await send('chat',{text:message},host);
  await send('chat',{text:'I’ll share the mobile test results on Wednesday, January 6, 2027.'},sam);
  await send('end',{},host);
  const headers={'x-meeting-archive':secret};
  const saved=await (await fetch(api+'archive/'+host.archiveRun+'/summary',{headers})).json();
  assert.deepEqual(saved.transcriptLines.map(x=>x.text),transcript);
  assert.ok(saved.chat.includes(message));
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const errors=[];
  async function review(id,access,title,start,withTasks){
    const page=await browser.newPage({viewport:{width:1456,height:815},deviceScaleFactor:2});
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.route('**/*',route=>route.request().url().startsWith(origin)||route.request().url().startsWith('blob:')?route.continue():route.abort());
    const record={id:randomUUID(),type:'meeting',url:origin+'/call.html#'+id,title,meetingArchiveAccess:access,
      when:new Date(start).toISOString(),end:new Date().toISOString()};
    await page.addInitScript(({record,withTasks})=>{
      if(window!==window.top)return;
      if(localStorage.getItem('synchronous.records'))return;
      localStorage.setItem('synchronous.records',JSON.stringify([record]));
      window.synchronousStaticPreview=true;window.briqNativeMeetings=true;
      const source={kind:'record',id:record.id,name:record.title};
      const tasks=withTasks==='review'?[{
        id:crypto.randomUUID(),title:'Budget for finance',assignee:'Maya',due:'2027-01-05',priority:'High',
        status:'To do',description:'Keep my changes',workedAt:Date.now(),fileId:null,
        source:{...source,suggestion:'maya|send the budget',suggestedDue:'2027-01-05'}
      }]:withTasks?[
        {id:crypto.randomUUID(),title:'Update the release checklist',description:'Add mobile sign-in testing to the release checklist.',assignee:'Alex',due:'2027-01-05',priority:'Medium',status:'To do',source,fileId:null,workedAt:Date.now()},
        {id:crypto.randomUUID(),title:'Send the revised brief',description:'Send the revised launch brief to the team.',assignee:'Maya',due:'2027-01-05',priority:'Medium',status:'To do',source,fileId:null,workedAt:Date.now()},
        {id:crypto.randomUUID(),title:'Finalize the launch deck',description:'Review slides for Thursday’s rollout.',assignee:'Maya',due:'2027-01-04',priority:'Medium',status:'Done',source,fileId:null,workedAt:Date.now()}
      ]:[];
      localStorage.setItem('synchronous.files',JSON.stringify([{id:crypto.randomUUID(),type:'Folder',name:'Launch',updated:Date.now(),tasks}]));
    },{record,withTasks});
    await page.goto(origin+'/meetings');
    await page.locator('.meeting-entry-title').filter({hasText:title}).first().click();
    return page;
  }
  const out=process.env.SHOTS;
  if(out)await mkdir(out,{recursive:true});
  const page=await review(key,secret,'Launch review meeting',saved.startedAt,true);
  const list=page.locator('[data-material=tasks]');
  const panel=page.locator('.meeting-review-materials');
  const editor=page.locator('#file-action-dialog[open]');
  const byName=(name,root=list)=>root.getByRole('button',{name,exact:true});
  const tab=name=>page.getByRole('tab',{name,exact:true}).click();
  const allTasks=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('synchronous.files')).flatMap(f=>f.tasks||[]));
  const first='Update the release checklist',suggested='Share the mobile test results';
  const summary=page.locator('[data-material=summary]');
  await tab('Summary');
  await summary.getByText('Overview',{exact:true}).waitFor();
  assert.deepEqual(await summary.locator('h3').allTextContents(),['Overview','Insights','Tasks','Follow-ups']);
  assert.equal(await summary.locator('.recap-section p').innerText(),transcript[2]);
  assert.equal(await summary.locator('.recap-task').count(),2);
  assert.ok((await summary.innerText()).includes(transcript[1]));
  assert.ok(!(await summary.innerText()).includes(transcript[0]));
  assert.ok((await summary.innerText()).includes(transcript[4]));
  await summary.getByText('Review 1 Scout suggestion').click();
  await byName('Create '+suggested).waitFor();
  await tab('Notes');
  const notes=page.locator('[data-material=notes]');
  await notes.getByText('Maya: '+transcript[3],{exact:true}).waitFor();
  await notes.locator('.recap-fact button').first().click();
  assert.deepEqual(await page.locator('[data-material=transcript] .transcript-line').allTextContents(),transcript);
  assert.ok(await page.locator('[data-material=transcript]').isVisible());
  await tab('Chat');
  assert.equal(await page.locator('[data-material=chat] details').count(),0);
  await page.getByRole('button',{name:'Ask Scout',exact:true}).click();
  await page.evaluate(()=>{
    window.answerScoutInline=async (question,{page})=>{
      if(!page.text.includes('The budget has not been approved.') || !page.text.includes('mobile test results'))throw Error('Missing discussion');
      return page.label+' · '+question;
    };
  });
  await page.getByLabel('Ask about this meeting',{exact:true}).fill('What was decided?');
  await page.getByLabel('Ask about this meeting',{exact:true}).press('Enter');
  await page.getByText('Launch review meeting · What was decided?',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Ask Scout',exact:true}).click();
  await tab('Tasks');
  await byName('Create '+suggested).waitFor();
  assert.equal(await list.locator('.meeting-task-suggestion').count(),1);
  assert.equal(await list.getByRole('checkbox').count(),2);
  assert.equal(await list.locator('summary').innerText(),'Completed (1)');
  assert.equal((await allTasks()).length,3);
  for(const mode of ['light','dark']){
    await page.evaluate(mode=>window.synchronousTheme.set(mode),mode);
    await page.mouse.move(5,20);
    await page.waitForTimeout(350);
    if(out){
      await panel.screenshot({path:join(out,'tasks-'+mode+'.png'),animations:'disabled'});
      await page.screenshot({path:join(out,'meeting-'+mode+'.png'),scale:'css',animations:'disabled'});
      for(const title of ['Summary','Notes','Chat']){
        await tab(title);
        await page.mouse.move(5,20);
        await panel.screenshot({path:join(out,title.toLowerCase()+'-'+mode+'.png'),animations:'disabled'});
      }
      await tab('Tasks');
    }
    await list.locator('summary').click();
    await byName('Finalize the launch deck').waitFor();
    if(out)await panel.screenshot({path:join(out,'completed-'+mode+'.png'),animations:'disabled'});
    await list.locator('summary').click();
    await page.setViewportSize({width:1456,height:1330});
    await byName(first).click();
    await editor.getByText('Edit task',{exact:true}).waitFor();
    assert.equal(await editor.getByLabel('Assignee',{exact:true}).inputValue(),'Alex');
    assert.equal(await editor.getByLabel('Due date',{exact:true}).inputValue(),'2027-01-05');
    await page.mouse.move(5,20);
    if(out)await editor.screenshot({path:join(out,'edit-'+mode+'.png'),scale:'css',animations:'disabled'});
    await byName('Cancel',editor).click();
    await page.setViewportSize({width:1456,height:815});
  }
  for(const width of [990,768,390]){
    await page.setViewportSize({width,height:820});
    assert.ok(await list.evaluate(p=>p.clientWidth>0 && p.scrollWidth<=p.clientWidth+1),'Task list width at '+width);
  }
  await page.setViewportSize({width:1456,height:815});
  await list.getByRole('checkbox',{name:'Complete '+first}).click();
  assert.equal((await allTasks()).find(t=>t.title===first).status,'Done');
  assert.equal(await list.locator('summary').innerText(),'Completed (2)');
  assert.equal(await summary.locator('.recap-task').count(),1);
  await list.locator('summary').click();
  await list.getByRole('checkbox',{name:'Reopen '+first}).click();
  assert.equal((await allTasks()).find(t=>t.title===first).status,'To do');
  await byName('Create '+suggested).click();
  const created=(await allTasks()).filter(t=>t.title===suggested);
  assert.equal(created.length,1);
  assert.equal(created[0].assignee,'Sam');
  assert.equal(created[0].due,'2027-01-06');
  assert.equal(created[0].source.kind,'record');
  assert.equal(created[0].source.id,(await allTasks())[0].source.id);
  assert.equal(await list.locator('.meeting-task-suggestion').count(),0);
  assert.equal(await summary.locator('.recap-task').count(),3);
  await byName(suggested).click();
  await editor.getByLabel('Task name',{exact:true}).fill('Publish test results');
  await editor.getByLabel('Assignee',{exact:true}).fill('Maya');
  await editor.getByLabel('Status',{exact:true}).selectOption('In progress');
  await byName('Save task',editor).click();
  await byName('Publish test results').waitFor();
  await page.reload();
  await page.locator('.meeting-entry-title').filter({hasText:'Launch review meeting'}).first().click();
  await tab('Chat');
  await page.locator('[data-material=chat]').getByText(/mobile test results/).waitFor();
  await tab('Tasks');
  await byName('Publish test results').waitFor();
  assert.equal(await list.locator('.meeting-task-suggestion').count(),0);
  assert.equal((await allTasks()).length,4);
  assert.equal((await allTasks()).find(t=>t.id===created[0].id).status,'In progress');
  const inCall=await page.evaluate(room=>{
    const folder=JSON.parse(localStorage.getItem('synchronous.files'))[0].id;
    return commitMeetingDraft('task',{folder,title:'Check launch metrics',assignee:'Maya',body:'Check errors',priority:'High',due:''},room);
  },key);
  const live=(await allTasks()).find(t=>t.id===inCall);
  assert.equal(live.source.id,created[0].source.id);
  const recaps=await page.evaluate(async()=>{
    // Use a separate room without a ZIP backup or a recorded transcript.
    const record={id:crypto.randomUUID(),type:'meeting',title:'Chat only'};
    for(const title of ['First topic','Second topic','Second topic']){
      await saveMeetingRecapNote(record,{chat:'[2026-12-04T10:30:00Z] Jo: '+title},'2026-12-04T10:30:00Z');
    }
    return files.filter(file=>file.type==='Note' && file.meetingId===record.id).map(file=>file.content);
  });
  assert.equal(recaps.length,1,JSON.stringify(recaps));
  assert.equal(recaps[0].split('First topic').length,2);
  assert.equal(recaps[0].split('Second topic').length,2);
  const fresh=await review(key,secret,'Unlinked meeting',saved.startedAt,false);
  await fresh.getByRole('tab',{name:'Tasks',exact:true}).click();
  await fresh.getByRole('button',{name:'Create '+suggested,exact:true}).waitFor();
  assert.equal(await fresh.locator('.meeting-task-suggestion').count(),3);
  assert.equal(await fresh.locator('.meeting-task-check').count(),0);
  await fresh.getByRole('tab',{name:'Chat',exact:true}).click();
  await fresh.getByRole('button',{name:'Ask Scout',exact:true}).click();
  const prompt=fresh.getByLabel('Ask about this meeting',{exact:true});
  await prompt.fill('What is 135 + 19?');
  await prompt.press('Enter');
  await fresh.locator('.recap-form [role=status]').filter({hasText:'154'}).waitFor();
  await fresh.getByRole('tab',{name:'Notes',exact:true}).click();
  await fresh.locator('[data-material=notes]').getByRole('button',{name:'Edit',exact:true}).click();
  await fresh.waitForFunction(()=>JSON.parse(localStorage.getItem('synchronous.files')).some(f=>
    f.type==='Note' && f.meetingId && f.content.includes('agreed to launch') && f.content.includes('mobile test results')));
  await fresh.close();
  // Reopen a transcript-only meeting with a correction made after Create.
  const archive=createMeetingArchive(directory),roomKey=randomUUID(),access=randomUUID();
  const start=new Date(2027,0,4,9).getTime();
  const room={archiveRun:randomUUID(),startedAt:start,endedAt:start+90000,chat:[],
    transcript:['We agreed to launch on Thursday.','I will send the budget Tuesday.',
      'Actually, I’ll send the budget Friday instead.'].map((text,i)=>({
        id:'maya',name:'Maya',text,at:start+i*15000,scoutSession:'shared'
      }))};
  await archive.reserve(roomKey,access);
  archive.begin(roomKey,room);
  for(let i=1;i<=33;i++)rememberScoutArtifact(room,{sourceId:randomUUID(),kind:'doc',state:'Presented',
    data:{title:'Review '+i,body:'Chapter '+i+' of the shared launch review.'}});
  await archive.finalize(roomKey,room);
  const privatePage=origin+'/api/meetings/'+roomKey+'/archive/'+room.archiveRun+'/scout-1';
  assert.equal((await fetch(privatePage)).ok,false);
  const reader=await review(roomKey,access,'Budget review',start,'review');
  await reader.setViewportSize({width:1456,height:1240});
  const open=name=>reader.getByRole('tab',{name,exact:true}).click();
  const click=name=>reader.getByRole('button',{name,exact:true}).click();
  const stored=()=>reader.evaluate(()=>files.flatMap(f=>f.tasks||[]));
  async function capture(name,selector='.meeting-review-materials'){
    if(!out)return;
    for(const mode of ['light','dark']){
      await reader.evaluate(mode=>window.synchronousTheme.set(mode),mode);
      await reader.mouse.move(1,5);
      await reader.waitForTimeout(300);
      await reader.locator(selector).screenshot({path:join(out,name+'-'+mode+'.png'),animations:'disabled'});
    }
  }
  await open('Summary');
  await reader.getByText('We agreed to launch on Thursday.',{exact:true}).first().waitFor();
  await open('Chat');
  await click('Ask Scout');
  await reader.getByLabel('Ask about this meeting').waitFor();
  await open('Tasks');
  await capture('review');
  await click('Review Send the budget');
  const native=reader.locator('#file-action-dialog[open]');
  assert.equal(await native.getByLabel('Task name',{exact:true}).inputValue(),'Budget for finance');
  assert.equal(await native.getByLabel('Due date',{exact:true}).inputValue(),'2027-01-08');
  await capture('review-editor','#file-action-dialog[open]');
  await byName('Cancel',native).click();
  assert.equal((await stored())[0].due,'2027-01-05');
  await click('Review Send the budget');
  await byName('Save task',native).click();
  await native.waitFor({state:'hidden'});
  const updated=await stored();
  assert.equal(updated.length,1);
  assert.equal(updated[0].due,'2027-01-08');
  assert.equal(updated[0].description,'Keep my changes');
  assert.equal(await reader.locator('.meeting-task-suggestion').count(),0);
  await open('Artifacts');
  const panelArchive=reader.locator('[data-material=artifacts]');
  await panelArchive.getByText('Review 32',{exact:true}).waitFor();
  const cardWidth=el=>el.closest('.attachment-group').firstElementChild.getBoundingClientRect().width;
  const firstWidth=await panelArchive.getByText('Review 1',{exact:true}).evaluate(cardWidth);
  assert.ok(firstWidth>0);
  await panelArchive.evaluate(el=>el.scrollTop=el.scrollHeight);
  const finalCard=panelArchive.getByText('Review 33',{exact:true});
  await finalCard.waitFor();
  await finalCard.scrollIntoViewIfNeeded();
  assert.equal(await finalCard.evaluate(cardWidth),firstWidth);
  await capture('archive-page');
  assert.equal(await finalCard.count(),1);
  await panelArchive.evaluate(el=>el.scrollTop=0);
  await panelArchive.getByText('Review 1',{exact:true}).waitFor();
  assert.equal(await reader.evaluate(()=>files.filter(f=>f.scoutArtifact).length),0);
  await reader.close();
  console.log('Passed consented speech, transcript-only Ask, date review, cancellation, single-task update and paged artifacts.');
  assert.deepEqual(errors,[]);
  console.log('Passed meeting tasks, native editor, responsive layout, suggestions, persistence and live task links.');
} finally {
  if(browser)await browser.close();
  server.closeAllConnections?.();server.close();
  await rm(directory,{recursive:true,force:true});
}

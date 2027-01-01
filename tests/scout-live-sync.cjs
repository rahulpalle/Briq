// Exercise the call and native provider adapters against loopback fixtures only.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {chromium}=require('playwright');

async function test(){
  const preview=spawn(process.execPath,['tests/scout-live-mail-preview.mjs'],{
    env:{...process.env,PREVIEW_PORT:0},stdio:['ignore','pipe','inherit']
  });
  const errors=[],writes=[],events=[],items=[];
  const room={id:'studio',name:'Studio',kind:'channel',members:['maya','sam'],last:'Welcome',updated:Date.now()};
  let browser,page;
  try{
    const url=await new Promise((resolve,reject)=>{
      preview.stdout.once('data',d=>resolve(String(d).trim()));
      preview.once('exit',()=>reject(Error('Fixture stopped')));
    });
    browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
    page=await browser.newPage({viewport:{width:1440,height:910},reducedMotion:'reduce'});
    page.setDefaultTimeout(25000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url()),path=u.pathname;
      if(u.origin!==new URL(url).origin)return route.abort();
      const respond=json=>route.fulfill({json});
      if(path==='/api/calendars/status')return respond({google:{connected:true,email:'maya@example.test'}});
      if(path==='/api/calendars/google/events'){
        if(req.method()==='GET')return respond({events});
        const data=req.postDataJSON();
        if(data.id==='bad')return route.fulfill({status:503,json:{error:'Offline'}});
        writes.push(req.method());
        events.splice(0,events.length);
        if(req.method()!=='DELETE')events.push(data);
        return respond({ok:true});
      }
      if(path==='/api/collab'){
        const action=u.searchParams.get('action');
        if(action==='send'){
          const data=req.postDataJSON();
          if(data.message==='Fail')return route.fulfill({status:400,json:{error:'Rejected'}});
          writes.push(action);
          room.last=data.message;room.updated=Date.now();
          items.push({...data,author:'maya',sent:room.updated});
          return respond({ok:true,id:data.id});
        }
        if(action==='history')return respond({room,items});
        if(['inbox','bootstrap','session'].includes(action))
          return respond({workspace:'default',user:'maya',rooms:[room],name:'Maya'});
        return respond({members:[],channels:[],items:[],ok:true});
      }
      if(path.startsWith('/api/accounts/') && req.method()==='POST')writes.push(path.split('/').pop());
      return route.continue();
    });
    await page.addInitScript(()=>{
      navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream;
    });
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:60000});
    await page.getByText('Preview fullscreen Mail').waitFor();
    await page.evaluate(()=>{
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      document.querySelector('#scout-voice header button[style]')?.remove();
    });
    const call=page.locator('#scout-voice');
    const type=text=>call.evaluate((el,text)=>{
      const form=el.querySelector('footer form');
      form.querySelector('input').value=text;form.requestSubmit();
    },text);
    const pane=name=>call.locator('iframe[data-scout-view="'+name+'"]').contentFrame();
    const approve=async(command,confirmation)=>{
      await type(command);
      await call.locator('.live-confirm').waitFor();
      await type(confirmation);
      await call.locator('.live-confirm').waitFor({state:'hidden'});
    };
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    await call.locator('.voice-full').click();
    const home=pane('Home'),cal=pane('Calendar'),tasks=pane('Tasks'),mail=pane('Mail'),messages=pane('Messages');
    const card=id=>home.locator('.hub-content[data-card="'+id+'"]');
    const event=name=>cal.locator('.fc-list-event').filter({hasText:name});
    const sendCalendar=(method,title,id='one')=>page.evaluate(async({method,title,id})=>{
      const tomorrow=new Date();tomorrow.setDate(tomorrow.getDate()+1);
      const date=localDayKey(tomorrow);
      await cloudCalendarRequest('google/events',method,{id,title,start:date+'T11:00',end:date+'T11:30'});
    },{method,title,id});
    await type('Show Home, Calendar, Tasks and Mail');
    await event('Product sync').waitFor();
    await card('Mail').filter({hasText:'Avery'}).waitFor();
    await tasks.locator('.preview-task-row').first().waitFor();
    await mail.locator('.mailbox-row[data-id=mail0]').click();
    await mail.locator('.comm-reader-actions h1').filter({hasText:'Launch checklist'}).waitFor();
    assert.deepEqual(writes,[]);
    await page.evaluate(()=>{
      workspaceRecords=persistRecords(recordsKey,workspaceRecords,[]);
      const p=files.find(f=>f.id==='project');
      const task={...p.tasks[0],id:'added',title:'Check new project',due:'2026-01-01'};
      save(files.map(f=>f===p?{...p,tasks:[task,...p.tasks],updated:Date.now()}:f),{background:true});
    });
    await event('Product sync').waitFor({state:'detached'});
    await tasks.locator('.preview-task-row').filter({hasText:'Check new project'}).waitFor();
    await card('Tasks').filter({hasText:'Check new project'}).waitFor();
    await page.evaluate(()=>{
      const day=localDayKey(new Date());
      workspaceRecords=persistRecords(recordsKey,workspaceRecords,[{type:'event',id:'local',title:'Local update',when:day+'T09:30',end:day+'T10:00'}]);
    });
    await event('Local update').waitFor();
    await sendCalendar('POST','Workshop');
    await event('Workshop').waitFor();
    await card('Calendar').filter({hasText:'Workshop'}).waitFor();
    await type('Show only Mail');
    await call.locator('iframe[data-scout-view=Calendar]').waitFor({state:'hidden'});
    await sendCalendar('PATCH','Rescheduled');
    await type('Show Home, Calendar, Tasks and Mail');
    await card('Calendar').filter({hasText:'Rescheduled'}).waitFor();
    await event('Rescheduled').waitFor();
    assert.equal(await event('Workshop').count(),0);
    await assert.rejects(sendCalendar('POST','Rejected','bad'),/Offline/);
    await sendCalendar('DELETE','Rescheduled');
    await event('Rescheduled').waitFor({state:'detached'});
    await card('Calendar').filter({hasText:'Rescheduled'}).waitFor({state:'detached'});
    assert.equal(await event('Rejected').count(),0);
    assert.equal(await mail.locator('.comm-reader-actions h1').innerText(),'Launch checklist');
    console.log('PASS native task and local event, connected event create/edit/delete and failed write, Home and open reader');
    await approve('Mark this email as read','Confirm mark read');
    await mail.locator('.mailbox-row.read-message[data-id=mail0]').waitFor();
    await approve('Mark the first email as unread','Confirm mark unread');
    await mail.locator('.mailbox-row.unread-message[data-id=mail0]').waitFor();
    await page.evaluate(()=>accountRequest('gmail','mark',{connectionId:'scout_mail_fixture_123',id:'mail0',unread:false}));
    await mail.locator('.mailbox-row.read-message[data-id=mail0]').waitFor();
    console.log('PASS explicit read and unread changes, parent mailbox update, read-only preview');
    await type('Show Mail, Messages, Calendar and Home');
    await messages.locator('[data-conversation-id=studio]').first().click();
    await messages.locator('[data-room=studio]').first().waitFor();
    const sendMessage=message=>page.evaluate(message=>collabRequest('send',{room:'studio'},{message,id:crypto.randomUUID()}),message);
    await sendMessage('Confirmed update');
    await messages.locator('.slack-message').filter({hasText:'Confirmed update'}).waitFor({timeout:2000});
    await card('Messages').filter({hasText:'Confirmed update'}).waitFor();
    await assert.rejects(sendMessage('Fail'),/Rejected/);
    assert.equal(await messages.locator('.slack-message').count(),1);
    console.log('PASS confirmed message in thread and Home, failed send not displayed');
    await page.evaluate(()=>synchronousTheme.set('light'));
    await type('Compose a new email');
    const editor=mail.locator('.compose-editor:visible');
    await editor.fill('Keep this text');
    await mail.locator('input[aria-label=Subject]:visible').fill('Call follow-up');
    await mail.locator('input[aria-label=To]:visible').fill('demo@example.test');
    await sendCalendar('POST','New appointment');
    await event('New appointment').waitFor();
    assert.equal(await editor.innerText(),'Keep this text');
    await approve('Save draft','Confirm save draft');
    await mail.locator('.mailbox-row').filter({hasText:'Call follow-up'}).waitFor();
    await card('Drafts').filter({hasText:'Call follow-up'}).waitFor();
    await type('Compose a new email');
    await editor.fill('Send this text');
    await mail.locator('input[aria-label=Subject]:visible').fill('Confirmed email');
    await mail.locator('input[aria-label=To]:visible').fill('demo@example.test');
    await approve('Send it','Confirm send');
    await mail.locator('.pane-location span').filter({hasText:'Sent'}).waitFor();
    await mail.locator('.mailbox-row').filter({hasText:'Confirmed email'}).waitFor();
    await card('Drafts').filter({hasText:'Call follow-up'}).waitFor();
    assert.equal(await card('Drafts').filter({hasText:'Confirmed email'}).count(),0);
    if(process.env.SCOUT_PROOF)await page.screenshot({path:process.env.SCOUT_PROOF+'/synced-call.png'});
    await type('Search my inbox for Priya');
    await mail.locator('.mailbox-row[data-id=mail2]').waitFor();
    assert.equal(await mail.locator('.mailbox-row').count(),1);
    assert.deepEqual(writes,['POST','PATCH','DELETE','mark','mark','mark','send','POST','draft','draft','send']);
    assert.deepEqual(errors,[]);
    console.log('PASS unsent composition preserved, provider-backed Drafts and Sent, no duplicate writes');
  }catch(e){
    console.error(errors,await page?.locator('#scout-voice').innerText({timeout:1000}).catch(()=>null));
    console.error(await page?.locator('iframe[data-scout-view]').evaluateAll(fs=>fs.map(f=>[f.dataset.scoutView,
      f.contentDocument?.querySelector('main')?.innerText.slice(0,220)])).catch(()=>null));
    throw e;
  }finally{await browser?.close();preview.kill();}
}
test().catch(e=>{console.error(e);process.exitCode=1;});

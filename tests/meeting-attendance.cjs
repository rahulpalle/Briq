const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'meeting-attendance-'));
  const handle=createWorkspaceHandler({meetingArchiveDirectory:dir,meetingOrigin:null});
  const accounts={
    host:{id:randomUUID(),email:'host@example.test'},
    visitor:{id:randomUUID(),email:'visitor@example.test'}
  };
  const server=createServer((req,res)=>{
    const account=accounts[req.headers['x-test-account']];
    if(account && req.url.endsWith('/join')){
      req.workspaceAccount=account.id;
      req.workspaceEmail=account.email;
    }
    return handle(req,res);
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const room=randomUUID(),secret=randomUUID(),attendanceId=randomUUID();
  async function api(action,body,peer,account){
    const headers={'content-type':'application/json',origin};
    if(account)headers['x-test-account']=account;
    if(peer)Object.assign(headers,{'x-participant':peer.id,authorization:'Bearer '+peer.token});
    if(action.startsWith('archive'))headers['x-meeting-archive']=secret;
    const response=await fetch(origin+'/api/meetings/'+room+'/'+action,{
      method:body?'POST':'GET',headers,body:JSON.stringify(body)
    });
    const data=await response.json();
    assert(response.ok,action+' '+data.error);
    return data;
  }
  let browser;
  const now=Date.now;
  try{
    await api('reserve',{secret});
    Date.now=()=>now()-12*60000;
    const host=await api('join',{name:'Host',hostKey:secret,start:true});
    Date.now=now;
    await api('join',{name:'Waiting'});
    for(let i=0;i<2;i++){
      const ticket=await api('join',{name:'Guest',attendanceId});
      await api('admit',{id:ticket.id},host);
      const guest=await api('admission',undefined,ticket);
      await api('leave',{},guest);
    }
    await api('transcribing',{enabled:true},host);
    await api('state',{audio:true},host);
    await api('caption',{text:'We reviewed the checkout design and agreed to simplify the payment form.'},host);
    await api('end',{},host);
    const {sessions:[run]}=await api('archive');
    assert.equal(run.participantCount,2);
    assert.equal(Math.round((run.endedAt-run.startedAt)/60000),12);
    assert.equal(run.hasDiscussion,true);
    browser=await chromium.launch({channel:'chrome'});
    const page=await browser.newPage();
    page.setDefaultTimeout(7000);
    page.on('pageerror',e=>console.error(e.message));
    await page.addInitScript(record=>{
      if(window!==window.top)return;
      localStorage.setItem('synchronous.records',JSON.stringify([record]));
      window.synchronousStaticPreview=true;
      window.briqNativeMeetings=true;
    },{type:'meeting',id:randomUUID(),title:'Instant meeting',url:origin+'/call.html#'+room,
      meetingArchiveAccess:secret,when:new Date(run.startedAt).toISOString(),end:new Date(run.startedAt+3600000).toISOString()});
    await page.route('**/archive',route=>route.fulfill({json:{sessions:[run,{...run,id:randomUUID()}]}}));
    await page.goto(origin+'/meetings');
    const period=()=>page.locator('.call-hub').evaluate(hub=>hub.navigation.state().period);
    assert.equal(await period(),'all');
    assert.deepEqual((await page.getByRole('navigation',{name:'Meetings navigation'}).locator('button').allTextContents()).slice(-9),
      ['Directory','Live','Pinned','Starred','Upcoming','Past','Archived','Deleted','Tags']);
    await page.getByRole('button',{name:'Upcoming',exact:true}).click();
    assert.equal(await period(),'upcoming');
    // A short call without an archive must leave Upcoming before its reserved slot ends.
    await page.evaluate(()=>{
      const now=Date.now();
      for(const minutes of [-23,-18,30]){
        const start=now+minutes*60000;
        workspaceRecords.push({type:'meeting',id:crypto.randomUUID(),title:'Slot '+minutes,
          when:new Date(start).toISOString(),end:new Date(start+3600000).toISOString()});
      }
      document.querySelector('.call-hub').navigation.updateFilters();
    });
    const slots=page.locator('.meeting-entry-title .meeting-subject').filter({hasText:'Slot '});
    assert.deepEqual(await slots.allTextContents(),['Slot 30']);
    await page.evaluate(()=>{
      workspaceRecords.find(r=>r.title==='Slot 30').when=new Date(Date.now()+500).toISOString();
      document.querySelector('.call-hub').navigation.updateFilters();
    });
    await slots.waitFor({state:'detached'});
    await page.getByText('No upcoming meetings',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Past',exact:true}).click();
    assert.deepEqual(await slots.allTextContents(),['Slot 30','Slot -18','Slot -23']);
    await page.evaluate(()=>{workspaceRecords=workspaceRecords.filter(r=>!r.title.startsWith('Slot '));});
    await page.getByRole('button',{name:'Upcoming',exact:true}).click();
    await page.locator('.preview-rail [data-group="Meetings"]').click();
    assert.equal(await period(),'all');
    await page.getByRole('button',{name:'Past',exact:true}).click();
    const row=page.locator('.meeting-entry-title').filter({hasText:'Instant meeting'});
    await row.waitFor();
    assert.equal(await row.locator('.meeting-length').innerText(),'12 min');
    assert.equal(await row.locator('.meeting-count').innerText(),'2');
    await row.locator('.meeting-snippet').filter({hasText:/checkout|payment/i}).waitFor();
    for(const theme of ['light','dark']){
      await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
      await page.mouse.move(0,0);
      assert.equal(await page.locator('.meeting-disclosure').evaluate(el=>getComputedStyle(el).opacity),'1');
      if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/heading-'+theme+'.png',animations:'disabled'});
      await row.hover();
      const box=selector=>page.locator(selector).first().boundingBox();
      const menu=await box('[aria-label="More meeting actions"]'),arrow=await box('.meeting-disclosure');
      assert(Math.abs(menu.x+menu.width/2-arrow.x-arrow.width/2)<=1,JSON.stringify({menu,arrow}));
      await page.locator('.meeting-disclosure').click();
      await page.locator('.meeting-row-menu:popover-open').waitFor();
      assert.equal(await page.locator('.meeting-entry .meeting-sections').count(),0);
      await page.mouse.move(0,0);
      if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/quick-'+theme+'.png'});
      await page.getByRole('button',{name:'Add tag',exact:true}).click();
      const input=page.locator('.mail-tag-line input');
      await input.fill('Planning');
      await page.locator('.compose-color-grid button').nth(57).click();
      if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/tag-'+theme+'.png'});
      await input.press('Enter');
      await row.locator('.meeting-description .meeting-tag-dots[title="Planning"] .mail-tag-dot').waitFor();
      await row.hover();
      const chip=await box('.meeting-entry-title .meeting-tag-dots'), people=await box('.meeting-entry-title .meeting-count');
      assert(chip.x+chip.width<=people.x && Math.abs(chip.y+chip.height/2-people.y-people.height/2)<2);
      if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/inline-'+theme+'.png'});
      for(const width of [480,390,344]){
        await page.setViewportSize({width,height:720});
        await page.mouse.move(0,0);
        const stats=['.meeting-entry-title .meeting-count','.meeting-entry-title .meeting-length'];
        await page.waitForFunction(()=>!document.getAnimations().some(a=>a.playState==='running' && a.effect.getTiming().iterations!==Infinity));
        const listWidth=await row.evaluate(button=>{
          const list=button.closest('.meeting-list'),style=getComputedStyle(list);
          return list.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
        });
        const compact=listWidth<=340;
        if(width===344)assert(compact);
        for(const selector of stats)assert.equal(await page.locator(selector).first().isVisible(),!compact,JSON.stringify({selector,width,listWidth}));
        for(const line of [['.meeting-subject','.meeting-entry-title time'],['.meeting-snippet',...(compact?[]:stats),'.meeting-disclosure']]){
          const bounds=await Promise.all(line.map(box));
          if(line[0]==='.meeting-subject')assert.equal(await row.locator('time').evaluate(el=>getComputedStyle(el).gap),'8px');
          const centers=bounds.map(b=>b.y+b.height/2);
          assert(Math.max(...centers)-Math.min(...centers)<2,JSON.stringify({width,line,bounds}));
          assert(bounds.every((b,i)=>!i || b.x>=bounds[i-1].x+bounds[i-1].width));
        }
        if(process.env.PROOF)await page.locator('.meeting-entry').first().screenshot({path:process.env.PROOF+'/compact-'+theme+'-'+width+'.png'});
      }
      await page.setViewportSize({width:1280,height:720});
      await row.click();
      await page.locator('.meeting-roster').getByText('Guest',{exact:true}).waitFor({state:'attached'});
      await page.setViewportSize({width:1280,height:1120});
      await page.locator('.meeting-roster-toggle').click();
      await page.locator('.meeting-roster').getByText('Host',{exact:true}).waitFor();
      if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/reader-'+theme+'.png',animations:'disabled'});
      await page.keyboard.press('Escape');
      await page.setViewportSize({width:1280,height:720});
      await page.getByRole('button',{name:'Remove tag Planning'}).click();
      await page.getByRole('button',{name:'Back to meetings',exact:true}).click();
      await page.locator('.meeting-disclosure').click();
      await page.getByRole('button',{name:'Open meeting',exact:true}).click();
      const materials=page.locator('.meeting-review-materials');
      const tabs=materials.getByRole('tablist',{name:'Meeting materials'});
      await tabs.waitFor();
      assert.deepEqual(await tabs.getByRole('tab').allTextContents(),['Summary','Transcript','Chat','Tasks','Notes','Artifacts']);
      const transcript=materials.getByRole('tabpanel',{name:'Transcript'});
      await transcript.getByText(/simplify the payment form/).first().waitFor();
      assert.equal(await materials.getByRole('tabpanel').count(),1);
      assert.equal(await materials.locator('[role=tabpanel][hidden]').count(),5);
      await page.getByRole('button',{name:'Back to meetings',exact:true}).click();
      await row.click();
      const header=page.locator('.meeting-reader-header');
      await header.locator('.meeting-roster-toggle').waitFor();
      await tabs.waitFor();
      await page.locator('.meeting-detail-actions').waitFor();
      assert.equal(await page.locator('.meeting-player video').count(),0);
      await page.locator('.meeting-video-empty').getByText('No recording available').waitFor();
      assert.equal(await header.locator('.meeting-count').innerText(),'2');
      assert.equal(await header.locator('.meeting-length').innerText(),'12 min');
      const title=page.locator('.meeting-reader-title');
      await title.fill('Discard this');
      await title.press('Escape');
      assert.equal(await title.inputValue(),'Instant meeting');
      await title.fill('Checkout review');
      await title.press('Enter');
      assert.equal(await page.evaluate(()=>workspaceRecords.find(r=>r.type==='meeting').title),'Checkout review');
      assert.equal(await page.locator('.meeting-archives details').count(),0);
      await page.mouse.move(0,0);
      if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/empty-'+theme+'.png',animations:'disabled',fullPage:true});
      await title.fill('Instant meeting');
      await title.blur();
      assert.equal(await page.evaluate(()=>workspaceRecords.find(r=>r.type==='meeting').title),'Instant meeting');
      assert(await materials.evaluate(section=>{
        let parent=section.parentElement;
        while(parent && !(parent.scrollHeight>parent.clientHeight && /auto|scroll/.test(getComputedStyle(parent).overflowY)))parent=parent.parentElement;
        const scroller=parent || document.scrollingElement;
        const overflow=scroller.scrollHeight>scroller.clientHeight;
        if(!overflow)return getComputedStyle(scroller).scrollbarWidth==='none';
        scroller.scrollTop=60;
        const ok=scroller.scrollTop>0 && getComputedStyle(scroller).scrollbarWidth==='none';
        scroller.scrollTop=0;
        return ok;
      }));
      for(const [width,height] of [[1280,720],[860,630],[480,620]]){
        await page.setViewportSize({width,height});
        const aligned=await page.locator('.call-inspector').evaluate(inspector=>{
          const first=inspector.querySelector('.meeting-player').getBoundingClientRect();
          const header=document.querySelector('.meeting-reader-header').getBoundingClientRect();
          const actions=inspector.querySelector('.meeting-detail-actions').getBoundingClientRect();
          return {topGap:first.top-header.bottom,actionsFollow:actions.top>=first.bottom-1};
        });
        assert(aligned.topGap>=0 && aligned.topGap<=32 && aligned.actionsFollow,JSON.stringify({width,height,...aligned}));
        if(process.env.PROOF && width===860)await page.screenshot({path:process.env.PROOF+'/bottom-'+theme+'.png'});
      }
      await page.setViewportSize({width:1280,height:720});
      await page.getByRole('button',{name:'Back to meetings',exact:true}).click();
    }
    // A silent call may only expose attendance in its summary.
    await page.route('**/archive',route=>route.fulfill({json:{sessions:[{id:run.id,created:run.created,hasDiscussion:false}]}}));
    await page.route('**/summary',route=>route.fulfill({json:{participantCount:2,startedAt:run.startedAt,endedAt:run.endedAt}}));
    await page.reload();
    await row.locator('.meeting-count').filter({hasText:'2'}).waitFor();
    assert.equal(await row.locator('.meeting-length').innerText(),'12 min');
    // A second visit with a legacy archive must not invent facts from the schedule.
    await page.route('**/archive',route=>route.fulfill({json:{sessions:[{id:run.id,created:run.created}]}}));
    await page.route('**/summary',route=>route.fulfill({json:{notes:'',transcript:'',chat:''}}));
    await page.reload();
    await page.getByRole('button',{name:'Past',exact:true}).click();
    await row.waitFor();
    assert.equal(await row.locator('.meeting-length').innerText(),'—');
    assert.equal(await row.locator('.meeting-count').innerText(),'—');
    await row.locator('.meeting-snippet').filter({hasText:/^Archived session$/}).waitFor();
    await page.route('**/archive',route=>route.fulfill({json:{sessions:[{...run,participantCount:1,hasDiscussion:false}]}}));
    await page.reload();
    await row.locator('.meeting-snippet').filter({hasText:/^Solo meeting$/}).waitFor();
    if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/solo.png'});
    await page.evaluate(({room,startedAt,endedAt})=>{
      window.briqIdentity={id:'host',name:'Taylor',email:'taylor@example.com'};
      workspaceRecords.find(item=>item.type==='meeting').meetingStats={room,startedAt,endedAt,participantCount:1,created:new Date(endedAt).toISOString()};
    },{room,startedAt:run.startedAt,endedAt:run.endedAt});
    await row.evaluate(el=>el.click());
    const sections=page.locator('.meeting-review-materials');
    await sections.waitFor();
    assert.equal(await page.locator('.meeting-reader-header .meeting-count').innerText(),'1');
    await page.locator('.meeting-detail-actions').waitFor();
    await page.locator('.meeting-roster-toggle').click();
    await page.locator('.meeting-roster').getByText('Taylor (taylor@example.com)',{exact:true}).waitFor();
    assert.equal(await sections.locator('.meeting-section-body:visible').count(),0);
    await sections.getByRole('tabpanel',{name:'Transcript'}).getByText('No transcript available').waitFor();
    assert.equal(await sections.getByText(/Download notes|1 joined/).count(),0);
    for(const theme of ['light','dark']){
      await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
      if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/participants-'+theme+'.png',animations:'disabled'});
    }
    // A new session in the same room must stay open after the organizer leaves.
    await page.unroute('**/archive');
    await page.unroute('**/summary');
    const owner=await api('join',{name:'Host',hostKey:secret,start:true,access:'public'});
    const remaining=await api('join',{name:'Guest',attendanceId});
    assert.ok(owner.archiveRun && owner.archiveRun!==run.id);
    assert.equal(remaining.archiveRun,undefined);
    await api('leave',{},owner);
    const active=await api('archive');
    assert.equal(active.activeRun,owner.archiveRun);
    assert.equal(active.sessions.length,1);
    assert.deepEqual(active.live.participants,['Guest']);
    assert.equal(active.live.participantCount,1);
    await page.evaluate(({room,archiveRun})=>{
      const record=workspaceRecords.find(r=>r.type==='meeting');
      const startedAt=Date.now();
      record.meetingStats={room,archiveRun,startedAt,sampledAt:startedAt,created:new Date().toISOString(),pending:true,participantCount:2};
      workspaceStorage.setItem(recordsKey,JSON.stringify(workspaceRecords));
      checkMeetingCompletion(record);
    },{room,archiveRun:owner.archiveRun});
    await page.waitForResponse(r=>r.url().endsWith('/archive'));
    assert.ok(await page.evaluate(()=>workspaceRecords.find(r=>r.type==='meeting').meetingStats.pending));
    const late=await api('join',{name:'Late guest',attendanceId:randomUUID()});
    await api('leave',{},remaining);
    assert.equal((await api('archive')).sessions.length,1);
    Date.now=()=>now()+7*60000;
    await api('leave',{},late);
    Date.now=now;
    const finished=await api('archive');
    assert.equal(finished.sessions.length,2);
    assert.equal(finished.activeRun,null);
    assert.equal(finished.sessions[0].id,owner.archiveRun);
    await page.waitForFunction(()=>workspaceRecords.some(r=>r.meetingStats?.participantCount===3),null,{timeout:10000});
    const final=await page.evaluate(()=>JSON.parse(workspaceStorage.getItem(recordsKey)).find(r=>r.type==='meeting').meetingStats);
    assert.deepEqual(final.participants,['Host','Guest','Late guest']);
    assert.equal(final.endedAt,finished.sessions[0].endedAt);
    assert.equal(final.startedAt,finished.sessions[0].startedAt);
    assert.equal(await row.locator('.meeting-length').innerText(),'7 min');
    assert.equal(await row.locator('.meeting-count').innerText(),'3');
    console.log('PASS last departure finalizes the room and refreshes persisted attendance');
    // Join five minutes late, leave early, and reopen Meetings after the last departure.
    Date.now=()=>now()-5*60000;
    const nextHost=await api('join',{name:'Host',hostKey:secret,start:true,access:'public'},undefined,'host');
    Date.now=now;
    const visitor=await browser.newPage();
    visitor.setDefaultTimeout(8000);
    await visitor.route('**/api/meetings/**/join',route=>route.continue({headers:{...route.request().headers(),'x-test-account':'visitor'}}));
    await visitor.addInitScript(()=>{window.synchronousStaticPreview=true;window.briqNativeMeetings=true;});
    await visitor.goto(origin+'/meetings');
    await visitor.evaluate(room=>openNativeMeeting('/call.html#'+room),room);
    const frame=visitor.frameLocator('#meeting-call-frame');
    await frame.getByLabel('Your name').fill('Early guest');
    await frame.locator('#join-submit').click();
    await visitor.waitForFunction(()=>workspaceRecords.some(r=>r.meetingStats?.attendanceToken));
    await frame.getByRole('button',{name:'Leave meeting',exact:true}).click();
    await visitor.getByText('You have left this meeting',{exact:true}).waitFor();
    const receipt=await visitor.evaluate(()=>workspaceRecords.find(r=>r.meetingStats).meetingStats.attendanceToken);
    const timing=token=>fetch(origin+'/api/meetings/'+room+'/attendance',{headers:{authorization:'Bearer '+token}});
    assert.deepEqual(await (await timing(receipt)).json(),{active:true,startedAt:nextHost.startedAt,participantCount:1,participants:[{name:'Host',email:accounts.host.email}]});
    const liveRow=visitor.locator('.meeting-entry-title').first();
    await liveRow.locator('.meeting-count').filter({hasText:'1'}).waitFor();
    const badge=liveRow.locator('.meeting-live-badge');
    await badge.waitFor();
    const firstTick=await liveRow.locator('.meeting-length').innerText();
    assert.match(firstTick,/^05:[0-9]{2}$/);
    await visitor.waitForFunction(previous=>document.querySelector('.meeting-entry-title .meeting-length').textContent!==previous,firstTick,{timeout:3000});
    await liveRow.click();
    await visitor.locator('.meeting-roster-toggle').click();
    await visitor.locator('.meeting-roster').getByText('Host ('+accounts.host.email+')',{exact:true}).waitFor();
    await visitor.reload();
    await visitor.getByRole('button',{name:'Live',exact:true}).click();
    await liveRow.locator('.meeting-length').filter({hasText:/^05:/}).waitFor();
    await visitor.getByRole('button',{name:'Directory',exact:true}).click();
    console.log('PASS live clock ticks from room start and count drops when guest leaves');
    assert.equal((await timing(randomUUID())).status,404);
    for(const tagged of [false,true]){
      if(tagged)await visitor.evaluate(()=>{
        workspaceRecords.find(r=>r.meetingStats?.attendanceToken).meetingTags=['Planning'];
        document.querySelector('.call-hub').navigation.updateFilters();
      });
      for(const theme of ['dark','light']){
        await visitor.evaluate(t=>window.synchronousTheme.set(t),theme);
        for(const width of [1280,390]){
          await visitor.setViewportSize({width,height:720});
          await badge.waitFor();
          const count=liveRow.locator('.meeting-count');
          const next=tagged ? liveRow.locator('.meeting-tag-dots:visible') :
            await count.isVisible() ? count : visitor.locator('.meeting-entry').first().locator('.meeting-disclosure');
          const [a,b]=await Promise.all([badge.boundingBox(),next.boundingBox()]);
          assert(a.x+a.width<=b.x && Math.abs(a.y+a.height/2-b.y-b.height/2)<2,JSON.stringify({width,theme,tagged,a,b}));
          const [color,background]=theme==='light' ? ['rgb(0, 0, 0)','rgb(230, 230, 232)'] :
            ['rgb(255, 255, 255)','rgb(32, 32, 34)'];
          assert.deepEqual(await badge.evaluate(el=>{
            const style=getComputedStyle(el);
            return [style.color,style.backgroundColor,style.borderWidth,getComputedStyle(el,'::before').backgroundColor];
          }),[color,background,'0px','rgb(255, 65, 65)']);
          if(process.env.PROOF)await liveRow.screenshot({path:process.env.PROOF+'/live-'+theme+'-'+width+'-'+tagged+'.png',animations:'disabled'});
        }
      }
    }
    await visitor.setViewportSize({width:1280,height:800});
    await visitor.goto('about:blank');
    Date.now=()=>now()+7*60000;
    await api('end',{},nextHost);
    Date.now=now;
    const result=await (await timing(receipt)).json();
    assert.deepEqual(Object.keys(result).sort(),['endedAt','participantCount','participants','startedAt']);
    assert.deepEqual(result.participants,[{name:'Host',email:accounts.host.email},{name:'Early guest',email:accounts.visitor.email}]);
    assert.equal((await api('role')).completed.participants,undefined);
    assert.equal(result.startedAt,nextHost.startedAt);
    assert.equal(result.participantCount,2);
    await visitor.goto(origin+'/meetings');
    await visitor.locator('.meeting-entry-title .meeting-length').filter({hasText:'12 min'}).waitFor();
    await visitor.reload();
    await visitor.locator('.meeting-entry-title .meeting-length').filter({hasText:'12 min'}).waitFor();
    assert.equal(await visitor.locator('.meeting-live-badge:visible').count(),0);
    console.log('PASS early guest sees all 12 minutes after reopening Meetings');
    await visitor.setViewportSize({width:1280,height:800});
    await liveRow.click();
    await visitor.locator('.meeting-roster-toggle').click();
    await visitor.locator('.meeting-roster').getByText('Early guest ('+accounts.visitor.email+')',{exact:true}).waitFor();
    await visitor.getByRole('button',{name:'Back to meetings',exact:true}).click();
    const rowMenu=visitor.getByRole('button',{name:'More actions for Untitled meeting',exact:true});
    for(const [action,view] of [['Pin','Pinned'],['Star','Starred']]){
      await rowMenu.click();
      await visitor.getByRole('button',{name:action,exact:true}).click();
      await visitor.getByRole('button',{name:view,exact:true}).click();
      await liveRow.waitFor();
    }
    await rowMenu.click();
    await visitor.getByRole('button',{name:'Archive',exact:true}).click();
    await liveRow.waitFor({state:'detached'});
    await visitor.getByRole('button',{name:'Archived',exact:true}).click();
    await liveRow.waitFor();
    await rowMenu.click();
    await visitor.getByRole('button',{name:'Unarchive',exact:true}).click();
    await liveRow.waitFor({state:'detached'});
    await visitor.getByRole('button',{name:'Directory',exact:true}).click();
    await rowMenu.click();
    await visitor.getByRole('button',{name:'Delete',exact:true}).click();
    await visitor.getByRole('dialog').getByRole('button',{name:'Delete',exact:true}).click();
    await liveRow.waitFor({state:'detached'});
    await visitor.getByRole('button',{name:'Deleted',exact:true}).click();
    await liveRow.waitFor();
    await rowMenu.click();
    await visitor.getByRole('button',{name:'Restore',exact:true}).click();
    await liveRow.waitFor({state:'detached'});
    await visitor.getByRole('button',{name:'Directory',exact:true}).click();
    await liveRow.waitFor();
    console.log('PASS signed-in roster, pin, star, archive, delete, and restore');
    for(const legacy of [false,true]){
      const lastGuest=await browser.newPage();
      lastGuest.setDefaultTimeout(10000);
      const previousRecord={type:'meeting',id:randomUUID(),title:'Existing meeting',url:origin+'/call.html#'+room,
        meetingArchiveAccess:secret,when:new Date(run.startedAt).toISOString()};
      await lastGuest.addInitScript(record=>{
        if(window!==top)return;
        window.synchronousStaticPreview=true;
        window.briqNativeMeetings=true;
        localStorage.setItem('synchronous.records',JSON.stringify([record]));
      },previousRecord);
      // A legacy archive entry exists, with no saved time or participant totals.
      await lastGuest.route('**/archive',route=>route.fulfill({json:{sessions:[{id:run.id,created:run.created,hasDiscussion:false}]}}));
      await lastGuest.route('**/archive/*/summary',route=>route.fulfill({json:{}}));
      if(legacy)await lastGuest.route('**/api/meetings/**/join',async route=>{
        const response=await route.fetch();
        const result=await response.json();
        delete result.attendanceToken;
        delete result.startedAt;
        await route.fulfill({response,json:result});
      });
      if(legacy)await lastGuest.route('**/api/meetings/**/role',async route=>{
        const result=await (await route.fetch()).json();
        await route.fulfill({json:{host:result.host}});
      });
      if(legacy)await lastGuest.route('**/api/meetings/**/leave',async route=>{
        const response=await route.fetch();
        await route.fulfill({response,json:{ok:response.ok()}});
      });
      await lastGuest.goto(origin+'/meetings');
      await lastGuest.getByText('Archived session',{exact:true}).waitFor();
      const host=await api('join',{name:'Host',hostKey:secret,start:true,access:'public'});
      await lastGuest.evaluate(room=>openNativeMeeting('/call.html#'+room),room);
      const guestCall=lastGuest.frameLocator('#meeting-call-frame');
      await guestCall.getByText('Ready to join?',{exact:true}).waitFor();
      await guestCall.getByLabel('Your name').fill('Last guest');
      const connected=lastGuest.waitForRequest(request=>request.url().endsWith('/events'));
      await guestCall.locator('#join-submit').click();
      await connected;
      await lastGuest.waitForFunction(()=>document.querySelector('.meeting-count')?.textContent==='2' &&
        document.querySelector('.meeting-length[data-live-start]'));
      assert.equal(await lastGuest.locator('.meeting-entry-title').count(),1);
      assert.equal(await lastGuest.locator('.meeting-entry-title').getAttribute('data-key'),previousRecord.id);
      const elapsed=await lastGuest.locator('.meeting-length').textContent();
      await lastGuest.waitForFunction(before=>document.querySelector('.meeting-length').textContent!==before,elapsed);

      await api('leave',{},host);
      await guestCall.locator('#tiles .tile:not(#preview)').waitFor({state:'detached'});
      await lastGuest.locator('.meeting-count').filter({hasText:/^1$/}).waitFor({state:'attached'});
      await guestCall.getByRole('button',{name:'Leave meeting',exact:true}).click();
      await lastGuest.getByText('This meeting has ended.',{exact:true}).waitFor();
      await lastGuest.waitForFunction(()=>workspaceRecords.some(r=>r.meetingStats?.endedAt && !r.meetingStats.pending));
      await lastGuest.locator('.meeting-entry-title .meeting-length').filter({hasText:'<1 min'}).waitFor();
      assert.equal(await lastGuest.locator('.meeting-live-badge:visible').count(),0);
      assert.equal(await lastGuest.locator('.meeting-entry-title .meeting-count').innerText(),'2');
      await lastGuest.close();
      console.log('PASS guest is tracked and leaving last clears LIVE',legacy?'legacy server responses':'current server');
    }
    const solo=await browser.newPage();
    solo.setDefaultTimeout(10000);
    await solo.goto(origin+'/meetings');
    const meetingTools=solo.locator('.call-hub-actions');
    await meetingTools.getByRole('button',{name:'New meeting options'}).click();
    await meetingTools.getByRole('button',{name:'New meeting',exact:true}).click();
    const soloCall=solo.frameLocator('#meeting-call-frame');
    await soloCall.getByText('Ready to start?',{exact:true}).waitFor();
    assert.equal(await soloCall.getByLabel('Your name').isHidden(),true);
    await soloCall.getByRole('button',{name:'Start meeting',exact:true}).click();
    await solo.waitForFunction(()=>document.querySelector('.meeting-count')?.textContent==='1' &&
      document.querySelector('.meeting-length[data-live-start]'));
    await solo.reload();
    const soloExit=solo.getByRole('region',{name:'Meeting exit'});
    await soloExit.getByText('This meeting has ended.',{exact:true}).waitFor();
    assert.equal(await soloExit.getByRole('button',{name:'Rejoin meeting'}).count(),0);
    await solo.waitForFunction(()=>workspaceRecords.some(r=>r.meetingStats?.endedAt && !r.meetingStats.pending));
    await solo.locator('.meeting-length').filter({hasText:'<1 min'}).waitFor();
    assert.equal(await solo.locator('.meeting-live-badge:visible').count(),0);
    console.log('PASS reloading a solo room shows the ended notice and finalizes the row');
    console.log('PASS actual time, admissions, guest reconnect, waiting room exclusion, recap and Past list');
  }finally{
    Date.now=now;
    await browser?.close();
    server.closeAllConnections();server.close();
    await rm(dir,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

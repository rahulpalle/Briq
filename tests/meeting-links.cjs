const {chromium}=require('playwright');
const {createServer}=require('node:http');
const assert=require('node:assert/strict');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'meeting-links-'));
  const workspaceHandler=createWorkspaceHandler({meetingArchiveDirectory:dir,meetingOrigin:null});
  const auth=require('../deploy/auth-server.cjs');
  auth.user=async()=>({id:'invite-guest'});
  const workspaceEntry=require('../deploy/workspace-entry.cjs');
  const server=createServer((req,res)=>{
    const invite=req.url.match(/^\/join\/([\w-]{22})$/);
    if(invite && req.headers.cookie?.split('; ').includes('test-workspace-session=1')){
      req.url='/api/workspace-entry?page=call.html&meeting='+invite[1];
      return workspaceEntry(req,res);
    }
    return workspaceHandler(req,res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const now=Date.now;
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
    async function client(){
      const context=await browser.newContext({viewport:{width:1450,height:820}});
      const page=await context.newPage();
      page.setDefaultTimeout(8000);
      page.on('pageerror',e=>console.error(e.message));
      await page.addInitScript(()=>Object.defineProperty(navigator.clipboard,'writeText',{value:async value=>window.copied=value}));
      return page;
    }
    const host=await client();
    await host.addInitScript(()=>{if(window===top)localStorage.setItem('synchronous.displayName','Rahul Palle')});
    await host.goto(origin+'/meetings');
    const tools=host.locator('.call-hub-actions');
    await tools.getByRole('button',{name:'New meeting options'}).click();
    await tools.getByRole('button',{name:'New meeting',exact:true}).click();
    const frame=host.frameLocator('#meeting-call-frame');
    await frame.getByText('Ready to start?').waitFor();
    const meetingName=host.getByRole('textbox',{name:'Meeting name'});
    await meetingName.fill('Invite verification');
    await meetingName.press('Enter');
    assert.equal(await frame.getByText(/participants? in the call/).count(),0);
    assert(await frame.locator('#name').isHidden());
    assert.equal(await frame.locator('#name').inputValue(),'Rahul Palle');
    await frame.getByRole('button',{name:'Copy link',exact:true}).click();
    const link=await frame.locator('body').evaluate(()=>window.copied);
    assert.match(link,/\/join\/[\w-]{22}$/);
    const code=link.split('/').pop();
    const path=origin+'/meetings/'+code;
    assert.equal(host.url(),path);
    // Reproduce the hosted call.html metadata and the legacy standalone URL.
    const direct=origin+'/call.html#'+await host.evaluate(url=>meetingLinks.fromPath(new URL(url)),link);
    async function openDirect(page){
      await page.route('**/call.html',async route=>{
        const response=await route.fetch();
        const body=(await response.text()).replace('<head>','<head><meta name="briq-meeting-origin" content="'+origin+'">');
        await route.fulfill({response,body});
      },{times:1});
      await page.goto(direct);
    }
    const observer=await client();
    await observer.addInitScript(({link,origin})=>{
      if(window!==top || location.origin!==origin || localStorage.getItem('synchronous.records'))return;
      localStorage.setItem('synchronous.records',JSON.stringify([
        {id:crypto.randomUUID(),type:'meeting',title:'Saved invite',url:link,when:new Date().toISOString()},
        {id:crypto.randomUUID(),type:'meeting',title:'Another room',url:origin+'/call.html#'+crypto.randomUUID(),when:new Date().toISOString()}
      ]));
    },{link,origin});
    await observer.goto(origin+'/meetings');
    observer.setDefaultTimeout(14000);
    const observed=observer.locator('.meeting-entry-title').filter({hasText:'Saved invite'});
    const other=observer.locator('.meeting-entry-title').filter({hasText:'Another room'});
    const observedClock=observed.locator('.meeting-length[data-live-start]');
    const observedCount=observed.locator('.meeting-count');
    await observed.waitFor();
    assert.equal(await observedClock.count(),0);
    await frame.locator('#join-submit').click();
    await frame.locator('#stage').waitFor();
    const guest=await client();
    await guest.addInitScript(()=>{
      window.SpeechRecognition=class {
        start(){window.testSpeech=this;}
        abort(){window.testSpeech=null;}
      };
    });
    await openDirect(guest);
    await guest.waitForURL(link);
    await guest.locator('#name').waitFor();
    await guest.getByText('Ready to join?',{exact:true}).waitFor();
    assert.equal(await guest.getByText(/participants? in the call/).count(),0);
    assert.equal(await guest.getAttribute('#name','placeholder'),'Enter name');
    assert.equal(await guest.locator('#preview .initial').isVisible(),false);
    await guest.click('#join-submit');
    await guest.getByText('Enter your name to join.').waitFor();
    await guest.fill('#name','Alex Morgan');
    assert.equal(await guest.locator('#preview .initial').textContent(),'AM');
    await guest.click('#join-submit');
    await guest.locator('#waiting-screen').waitFor();
    assert.equal(await guest.locator('#join').isVisible(),false);
    assert.equal(await guest.locator('#stage').isVisible(),false);
    for(const id of ['audio','video','picture','waiting-settings','cancel-wait']){
      assert(await guest.locator('#waiting-controls #'+id).isVisible());
    }
    await guest.locator('#cancel-wait').click();
    await guest.locator('#join-submit').waitFor();
    assert.equal(await guest.inputValue('#name'),'Alex Morgan');
    await guest.click('#join-submit');
    await guest.locator('#waiting-screen').waitFor();
    await frame.locator('#lobby-mode').click();
    await frame.getByRole('button',{name:'Admit Alex Morgan'}).click();
    await host.keyboard.press('Escape');
    for(const client of [frame,guest])await client.locator('#people-button[data-count="2"]').waitFor();
    await frame.locator('#chat-button').click();
    await guest.locator('#chat-button').click();
    const composer=frame.locator('#message');
    await composer.fill('Can you see the updated agenda?');
    await composer.press('Enter');
    await guest.getByText('Can you see the updated agenda?').waitFor();
    await guest.locator('#chat-mic').click();
    await guest.locator('#message').evaluate(()=>{
      window.testSpeech.onresult({results:[[{transcript:'Yes, I have it open.'}]]});
      window.testSpeech.onend();
    });
    assert.equal(await guest.inputValue('#message'),'Yes, I have it open.');

    await guest.click('#chat-send');
    await frame.getByText('Yes, I have it open.').waitFor();
    await composer.focus();
    assert.equal(await composer.evaluate(e=>getComputedStyle(e).outlineStyle),'none');
    assert.equal(await frame.locator('#side').evaluate(e=>getComputedStyle(e).backgroundColor),'rgba(0, 0, 0, 0)');
    await observed.locator('.meeting-live-badge').waitFor();
    await observedCount.filter({hasText:/^2$/}).waitFor();
    assert.equal(await other.locator('.meeting-length[data-live-start]').count(),0);
    const observerElapsed=await observedClock.innerText();
    await observer.waitForFunction(before=>document.querySelector('.meeting-length[data-live-start]').textContent!==before,observerElapsed);
    const workspace=await client();
    await workspace.context().addCookies([{name:'test-workspace-session',value:'1',url:origin}]);
    await workspace.addInitScript(()=>{if(window===top)window.briqIdentity={id:'invite-guest',name:'Taylor Chen'}});
    await openDirect(workspace);
    await workspace.waitForURL(path);
    const lobby=workspace.frameLocator('#meeting-call-frame');
    await lobby.getByText('Ready to join?').waitFor();
    assert.equal(await lobby.getByText(/participants? in the call/).count(),0);
    const room=await lobby.locator('body').evaluate(()=>location.hash.slice(1));
    const {startedAt}=await (await fetch(origin+'/api/meetings/'+room+'/role')).json();
    assert.ok(Number.isSafeInteger(startedAt));
    assert.equal(workspace.url(),path);
    await workspace.locator(".sidebar").waitFor();
    await workspace.locator(".global-tab-bar").waitFor();
    await lobby.locator('#name').filter({visible:false}).waitFor({state:'attached'});
    assert.equal(await lobby.locator('#name').inputValue(),'Taylor Chen');

    if(process.env.PROOF)for(const theme of ['light','dark']){
      for(const [role,page] of [['host',host],['guest',guest],['workspace',workspace]]){
        await page.evaluate(t=>window.synchronousTheme.set(t),theme);
        const target=role==='guest'?page:page.frameLocator('#meeting-call-frame');
        await target.locator('html[data-theme="'+theme+'"]').waitFor();
        await page.mouse.move(0,0);
        await page.waitForTimeout(400);
        await page.screenshot({path:process.env.PROOF+'/'+role+'-'+theme+'.png'});
      }
    }
    const picker=host.waitForEvent('filechooser');
    await frame.locator('#chat-add').click();
    assert.equal(await (await picker).element().getAttribute('id'),'asset-file');
    await guest.getByRole('button',{name:'Leave meeting',exact:true}).click();
    await observedCount.filter({hasText:/^1$/}).waitFor();
    const rejoined=await guest.context().newPage();
    rejoined.setDefaultTimeout(8000);
    await rejoined.goto(link);
    let noteStateRequest,releaseState;
    const stateRequested=new Promise(resolve=>{noteStateRequest=resolve;});
    const stateMayFinish=new Promise(resolve=>{releaseState=resolve;});
    await rejoined.route('**/api/meetings/*/state',async route=>{
      const response=await route.fetch();
      noteStateRequest();
      await stateMayFinish;
      await route.fulfill({response});
    },{times:1});
    await rejoined.locator('#name').fill('Alex Morgan');
    await rejoined.locator('#join-submit').click();
    await frame.locator('#lobby-mode').click();
    await frame.getByRole('button',{name:'Admit Alex Morgan'}).click();
    await host.keyboard.press('Escape');
    await stateRequested;
    await rejoined.getByRole('button',{name:'Leave meeting',exact:true}).click();
    await rejoined.getByRole('region',{name:'Meeting exit'}).getByText('You have left this meeting',{exact:true}).waitFor();
    releaseState();
    await rejoined.waitForFunction(()=>!document.getElementById('join-submit').disabled);
    assert.equal(await rejoined.getByText(/Cannot read properties of null/).count(),0);
    await rejoined.getByRole('button',{name:'Dismiss meeting notice'}).click();
    assert.equal(await rejoined.locator('.meeting-exit-notice').count(),0);
    const liveTab=workspace.locator('.global-tab-bar [data-live-meeting-tab]');
    assert.equal(await liveTab.count(),0);
    await lobby.locator('#join-submit').click();
    await lobby.locator('#waiting-screen').waitFor();
    assert.equal(await liveTab.count(),0);
    await frame.locator('#lobby-mode').click();
    await frame.getByRole('button',{name:'Admit Taylor Chen'}).click();
    await host.keyboard.press('Escape');
    await liveTab.waitFor();
    assert.equal(await liveTab.count(),1);
    assert.match(await liveTab.locator('.workspace-tab-icon').evaluate(icon=>getComputedStyle(icon).clipPath),/^circle/);
    const row=workspace.locator('.meeting-entry-title');
    const workspaceExit=workspace.getByRole('region',{name:'Meeting exit'});
    const hostExit=host.getByRole('region',{name:'Meeting exit'});
    const count=row.locator('.meeting-count');
    const duration=row.locator('.meeting-length');
    const ticking=row.locator('.meeting-length[data-live-start]');
    await ticking.waitFor({state:'attached'});
    await count.filter({hasText:/^2$/}).waitFor({state:'attached'});
    await observedCount.filter({hasText:/^2$/}).waitFor();
    const elapsed=await duration.textContent();
    assert.match(elapsed,/^\d\d:\d\d$/);
    await workspace.waitForFunction(before=>document.querySelector('.meeting-length').textContent!==before,elapsed);

    await workspace.reload();
    await workspaceExit.getByText('You have left this meeting',{exact:true}).waitFor();
    assert.equal(await workspace.locator('#meeting-call-frame:visible').count(),0);
    await workspaceExit.getByRole('button',{name:'Rejoin meeting',exact:true}).click();
    await lobby.getByText('Ready to join?',{exact:true}).waitFor();
    await lobby.locator('#name').filter({visible:false}).waitFor({state:'attached'});
    assert.equal(await lobby.locator('#name').inputValue(),'Taylor Chen');
    await lobby.locator('#join-submit').click();
    if(!await frame.locator('#waiting-menu').evaluate(el=>el.matches(':popover-open')))await frame.locator('#lobby-mode').click();
    await frame.getByRole('button',{name:'Admit Taylor Chen'}).click();
    await host.keyboard.press('Escape');
    await lobby.locator('#people-button[data-count="2"]').waitFor();

    await frame.getByRole('button',{name:'Leave meeting',exact:true}).click();
    await hostExit.getByText('You have left this meeting',{exact:true}).waitFor();
    assert.equal(await host.locator('[data-live-meeting-tab]').count(),0);
    await hostExit.getByText('Invite verification',{exact:true}).waitFor();
    assert(await hostExit.getByRole('button',{name:'Rejoin meeting',exact:true}).isVisible());
    assert(await hostExit.evaluate(el=>{
      const bounds=el.getBoundingClientRect();
      return innerWidth-bounds.right===16 && innerHeight-bounds.bottom===16 &&
        !el.closest('iframe,.meeting-call-stage');
    }));
    await count.filter({hasText:/^1$/}).waitFor({state:'attached'});
    await observedCount.filter({hasText:/^1$/}).waitFor();
    assert.equal(await workspaceExit.count(),0);
    const endedAt=startedAt+12*60000;
    Date.now=()=>endedAt;
    await lobby.locator('#fullscreen-options').click();
    await lobby.locator('#popup').getByText('Close',{exact:true}).click();
    await workspaceExit.getByText('This meeting has ended.',{exact:true}).waitFor();
    assert.equal(await workspaceExit.getByRole('button',{name:'Rejoin meeting'}).count(),0);
    await workspaceExit.getByRole('button',{name:'Dismiss meeting notice'}).waitFor();
    await workspace.waitForURL(origin+'/meetings');
    await ticking.waitFor({state:'detached'});
    await row.locator('.meeting-live-badge').waitFor({state:'hidden'});
    await observedClock.waitFor({state:'detached'});
    await observedCount.filter({hasText:/^3$/}).waitFor();
    assert.equal(await observed.locator('.meeting-length').innerText(),'12 min');
    assert.equal(await observer.locator('#meeting-call-frame').count(),0);
    await observer.reload();
    await observedCount.filter({hasText:/^3$/}).waitFor();
    assert.equal(await observed.locator('.meeting-length').innerText(),'12 min');
    console.log('PASS a saved invite persists the exact completed result without the viewer joining');
    await count.filter({hasText:/^3$/}).waitFor();
    assert.equal(await duration.innerText(),'12 min');
    await workspace.reload();
    await count.filter({hasText:/^3$/}).waitFor();
    assert.equal(await duration.innerText(),'12 min');
    assert.equal(await ticking.count(),0);
    const stats=await workspace.evaluate(()=>workspaceRecords.find(r=>r.meetingStats).meetingStats);
    assert.equal(stats.startedAt,startedAt);
    assert.equal(stats.endedAt,endedAt);
    const {participants,completed}=await (await fetch(origin+'/api/meetings/'+room+'/role')).json();
    assert.equal(participants,0);
    assert.deepEqual(completed,{startedAt,endedAt,participantCount:3});
    console.log('PASS live count 2 → 1 → 2 → 1, final total 3 and duration 12 minutes after reload');
    Date.now=now;
    await hostExit.getByRole('button',{name:'Dismiss meeting notice'}).click();
    await tools.getByRole('button',{name:'New meeting options'}).click();
    await tools.getByRole('button',{name:'New meeting',exact:true}).click();
    await frame.getByText('Ready to start?').waitFor();
    assert(await frame.locator('#name').isHidden());
    assert.equal(await frame.locator('#name').inputValue(),'Rahul Palle');
    await frame.getByRole('button',{name:'Copy link',exact:true}).click();
    const finalInvite=await frame.locator('body').evaluate(()=>window.copied);
    await frame.getByRole('button',{name:'Start meeting',exact:true}).click();
    await rejoined.goto(finalInvite);
    await rejoined.locator('#name').fill('Alex Morgan');
    await rejoined.locator('#join-submit').click();
    await frame.locator('#lobby-mode').click();
    await frame.getByRole('button',{name:'Admit Alex Morgan'}).click();
    await host.keyboard.press('Escape');
    await rejoined.locator('#people-button[data-count="2"]').waitFor();
    await frame.getByRole('button',{name:'Participants',exact:true}).click();
    await frame.getByRole('button',{name:'End meeting for everyone',exact:true}).click();
    await frame.getByRole('button',{name:'End meeting',exact:true}).click();
    for(const page of [host,rejoined]){
      const exit=page.getByRole('region',{name:'Meeting exit'});
      await exit.getByText('This meeting has ended.',{exact:true}).waitFor();
      assert.equal(await exit.getByRole('button',{name:'Rejoin meeting'}).count(),0);
    }
    console.log('PASS End meeting for everyone shows the ended notice for both the host and the guest');
  }finally{Date.now=now;await browser?.close();server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});

const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {randomUUID}=require('node:crypto');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const directory=await mkdtemp(join(tmpdir(),'briq-receipts-'));
  const server=createServer(createWorkspaceHandler({apiKey:'',models:[],collabDirectory:directory}));
  const proof=process.env.UI_PROOF,errors=[];
  let browser;
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const accounts=async(handle,name)=>{
      const page=await browser.newPage({viewport:{width:1360,height:830},locale:'en-US'});
      page.setDefaultTimeout(12000);
      page.on('pageerror',error=>errors.push(error.message));
      await page.addInitScript(({handle,name})=>{
        if(window!==top || location.protocol!=='http:')return;
        localStorage.setItem('synchronous.displayName',name);
        localStorage.setItem('briq.preferences.local',JSON.stringify({handle}));
      },{handle,name});
      await page.route(/^https?:/,route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
      await inbox(page);
      return page;
    };
    async function inbox(page){
      await page.goto(origin+'/messages',{waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'Accounts',exact:true}).waitFor();
    }
    async function capture(page,state){
      if(!proof)return;
      await page.mouse.move(0,0);
      for(const theme of ['light','dark']){
        await page.evaluate(theme=>synchronousTheme.set(theme),theme);
        await page.evaluate(()=>document.fonts.ready.then(()=>true));
        await page.screenshot({path:join(proof,state+'-'+theme+'.png'),animations:'disabled',caret:'hide'});
      }
    }
    const api=(page,action,query={},data)=>page.evaluate(([a,q,d])=>collabRequest(a,q,d),[action,query,data]);
    const open=async(page,id)=>{
      const room=(await api(page,'inbox')).rooms.find(r=>r.id===id);
      await page.bringToFront();
      await page.evaluate(room=>openMessageSearchResult({id:room.id,room}),room);
      await page.locator('.slack-history .slack-message').first().waitFor();
    };
    const refresh=page=>page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
    const history=async(page,id)=>(await api(page,'history',{room:id})).items;
    const send=(page,id,message)=>api(page,'send',{room:id},{id:randomUUID(),message});
    const receipt=page=>page.locator('.slack-history .message-receipt');
    const check=async(page,re)=>{
      await refresh(page);
      await receipt(page).filter({hasText:re}).waitFor();
      assert.equal(await receipt(page).count(),1);
    };
    async function settings(page){
      await page.locator('#sidebar-profile').click();
      await page.getByRole('button',{name:'Settings',exact:true}).first().click();
      await page.locator('#settings-tab-messages').click();
      await page.locator('#settings-messages input[aria-label="Send read receipts"]:enabled').waitFor();
      return page.getByLabel('Send read receipts',{exact:true});
    }
    const closeSettings=async page=>{
      await page.evaluate(()=>window.hideSettingsPage?.() || document.getElementById('settings-dialog')?.close());
      await page.locator('#settings-dialog').waitFor({state:'hidden'});
    };
    const setSharing=async(page,enabled)=>{
      const toggle=await settings(page);
      assert.equal(await toggle.isChecked(),!enabled);
      const saved=page.waitForResponse(r=>r.url().includes('action=read-receipts') && r.request().method()==='POST');
      await toggle.setChecked(enabled);
      assert.ok((await saved).ok());
      assert.equal((await api(page,'read-receipts')).enabled,enabled);
      await closeSettings(page);
    };
    const a=await accounts('rahul','Rahul Palle'),b=await accounts('aadi','Aadi Katyal');
    const {id}=await api(a,'create',{}, {id:randomUUID(),kind:'direct',members:['aadi']});
    for(const [from,text] of [
      [b,'Are we still on for the launch review tomorrow?'],
      [a,'Yes, at ten. I booked the small conference room.'],
      [b,'Great. I added the agenda to the shared folder.'],
      [a,'Thanks! I’ll bring the updated deck.'],
      [b,'Could you include the new growth chart?'],
      [a,'It’s right after the overview.'],
      [b,'Perfect. Can you add the full table to the appendix too?']
    ])await send(from,id,text);
    await b.goto('about:blank');
    const sent=await send(a,id,'I’ll add it before we meet.');
    await open(a,id);
    await check(a,/^Sent$/);
    await assert.rejects(api(a,'message-ack',{room:id},{messageId:sent.id,seen:true}),/Only recipients/);
    // Receipt-only updates must survive an unrelated inbox outage. The first
    // recipient confirmation is lost. Neither browser manually refreshes.
    const inboxRoute='**/api/collab?action=inbox&*';
    let dropped=0,acks=0;
    await a.route(inboxRoute,r=>{dropped++;return r.abort();});
    await b.route('**/api/collab?action=message-ack&*',r=>{
      if(r.request().postDataJSON().messageId===sent.id && ++acks===1)return r.abort();
      return r.continue();
    });
    const start=Date.now();
    await inbox(b);
    await receipt(a).filter({hasText:/^Delivered$/}).waitFor({timeout:15000});
    assert.ok(acks>=2 && dropped>0,{acks,dropped});
    console.log('PASS automatic Sent → Delivered after lost ack and inbox failure in',Date.now()-start,'ms');
    await a.unroute(inboxRoute);
    await a.locator('.pref-toast').waitFor({state:'hidden'});
    await capture(a,'delivered');
    assert.equal((await api(b,'read-receipts')).enabled,false);
    const privateView=b.waitForResponse(r=>r.url().includes('action=message-ack') &&
      r.request().postDataJSON().messageId===sent.id && r.request().postDataJSON().seen);
    await open(b,id);
    assert.ok((await privateView).ok());
    await b.waitForFunction(async id=>!(await collabRequest('inbox')).rooms.find(r=>r.id===id).unread,id);
    assert.equal((await history(a,id)).at(-1).receipt.readAt,undefined);
    await setSharing(b,true);
    await b.reload();
    await b.locator('#sidebar-profile').waitFor();
    assert.ok(await (await settings(b)).isChecked());
    await capture(b,'settings');
    await closeSettings(b);
    await open(b,id);
    await b.waitForTimeout(450);
    assert.equal((await history(a,id)).at(-1).receipt.readAt,undefined);
    console.log('PASS actual delivery, private reads, opt-in, reload and no retroactive sharing');
    await settings(b);
    const next=await send(a,id,'The table’s in the appendix now.');
    await refresh(b);
    await a.waitForFunction(async id=>(await collabRequest('history',{room:id})).items.at(-1).receipt?.deliveredAt,id);
    await b.waitForTimeout(450);
    assert.equal((await history(a,id)).at(-1).receipt.readAt,undefined);
    await closeSettings(b);
    await b.bringToFront();
    await refresh(b);
    await check(a,/^Read · /);
    const result=(await history(a,id)).at(-1);
    assert.equal(result.id,next.id);
    assert.ok(result.receipt.readAt>=result.receipt.deliveredAt && result.receipt.deliveredAt>=result.sent);
    assert.equal((await history(b,id)).at(-1).receipt,undefined);
    await capture(a,'read');
    await setSharing(b,false);
    await check(a,/^Delivered$/);
    await setSharing(b,true);
    await check(a,/^Delivered$/);
    assert.equal((await history(a,id)).at(-1).receipt.readAt,undefined);
    await send(b,id,'Thanks!');
    await refresh(a);
    await receipt(a).waitFor({state:'hidden'});
    console.log('PASS occlusion, read time, privacy revocation and reply');
    const input=a.locator('.slack-main>.slack-composer textarea');
    const route='**/api/collab?action=send&*';
    let requestId;
    // Under load a 450 ms window between the pending label and a failed
    // request can expire between Playwright polls. Hold the broken connection
    // until we observe the actual indicator, then exercise the retry.
    let disconnect;
    const held=new Promise(resolve=>{disconnect=resolve;});
    await a.route(route,async route=>{
      requestId=route.request().postDataJSON().id;
      await held;
      await route.abort();
    },{times:1});
    await input.fill('See you tomorrow.');
    await input.press('Enter');
    try{await receipt(a).filter({hasText:'Sending…'}).waitFor();}
    finally{disconnect();}
    await a.getByRole('button',{name:'Retry',exact:true}).click();
    await a.locator('.slack-message').filter({hasText:'See you tomorrow.'}).waitFor();
    const retry=(await history(a,id)).filter(m=>m.message==='See you tomorrow.');
    assert.equal(retry.length,1);
    assert.ok(retry[0].id.endsWith(requestId));
    assert.deepEqual(errors,[]);
    console.log('PASS delayed pending status and idempotent retry');
    // An unread message below the viewport must stay delivered until revealed.
    await b.setViewportSize({width:390,height:600});
    await b.bringToFront();
    const pane=b.locator('.slack-history');
    await pane.evaluate(el=>{el.scrollTop=0;});
    assert.ok(await pane.evaluate(el=>el.scrollHeight>el.clientHeight+80));
    const file=await api(a,'send',{room:id},{id:randomUUID(),message:'',
      file:{name:'Launch checklist.txt',base64:Buffer.from('Review the deck').toString('base64')}});
    await refresh(b);
    await b.locator('.slack-history .scout-file-card').waitFor();
    await check(a,/^Delivered$/);
    await b.waitForTimeout(500);
    const latest=(await history(a,id)).at(-1);
    assert.equal(latest.id,file.id);
    assert.equal(latest.receipt.readAt,undefined);
    await pane.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    await check(a,/^Read · /);
    assert.ok(await a.locator('.slack-message:has(.scout-file-card) .message-receipt').isVisible());
    console.log('PASS offscreen messages and file receipts at phone width');
    const c=await accounts('sam','Sam Lee');
    await b.setViewportSize({width:1360,height:830});
    const group=await api(a,'create',{}, {id:randomUUID(),kind:'dm',members:['aadi','sam']});
    const earlier=await send(a,group.id,'I just added the table.');
    const note=await send(a,group.id,'The deck is ready.');
    const params={room:group.id,messageId:note.id};
    await open(b,group.id);
    await refresh(c);
    await a.waitForFunction(async params=>{
      const {recipients}=await collabRequest('message-receipts',params);
      return recipients.find(r=>r.id==='aadi')?.readAt && recipients.find(r=>r.id==='sam')?.deliveredAt;
    },params);
    const {recipients}=await api(a,'message-receipts',params);
    assert.equal(recipients.length,2);
    assert.equal(recipients.find(r=>r.id==='sam').readAt,undefined);
    await a.waitForFunction(async params=>(await collabRequest('message-receipts',params)).recipients
      .some(r=>r.id==='aadi' && r.readAt),{room:group.id,messageId:earlier.id});
    await assert.rejects(api(c,'message-receipts',params),/message you sent/);
    await assert.rejects(api(c,'message-ack',{room:id},{messageId:file.id,seen:true}),/Conversation unavailable/);
    await open(a,group.id);
    const sentNote=a.locator('.slack-history .slack-message').filter({hasText:'The deck is ready.'});
    await sentNote.hover();
    await sentNote.getByRole('button',{name:'Message info',exact:true}).click();
    const info=a.locator('dialog.workspace-dialog[open]');
    await info.waitFor();
    assert.match(await info.innerText(),/Read · /);
    assert.match(await info.innerText(),/Delivered/);
    await capture(a,'group-info');
    await info.getByRole('button',{name:'Close'}).click();
    await info.waitFor({state:'detached'});
    assert.deepEqual(errors,[]);
    console.log('PASS recipient-specific group status and membership checks');
  }finally{
    await browser?.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
})().catch(e=>{console.error(e);process.exitCode=1;});

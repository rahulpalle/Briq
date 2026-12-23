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
  const server=createServer(createWorkspaceHandler({meetingArchiveDirectory:dir,meetingOrigin:null}));
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const room=randomUUID(),secret=randomUUID(),attendanceId=randomUUID();
  async function api(action,body,peer){
    const headers={'content-type':'application/json',origin};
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
    await page.goto(origin+'/meetings');
    await page.getByRole('button',{name:'Past',exact:true}).click();
    const row=page.locator('.meeting-entry-title').filter({hasText:'Instant meeting'});
    await row.waitFor();
    assert.equal(await row.locator('.meeting-length').innerText(),'12 min');
    assert.equal(await row.locator('.meeting-count').innerText(),'2');
    assert.match(await row.locator('.meeting-snippet').innerText(),/checkout|payment/i);
    for(const theme of ['light','dark']){
      await page.evaluate(t=>document.documentElement.dataset.theme=t,theme);
      for(const label of ['Tasks','Artifacts','Chat','Recording','Transcript','Notes']){
        await page.locator('.meeting-disclosure').click();
        await page.locator('.meeting-shortcut').filter({hasText:label}).click();
        await page.locator('.meeting-reader-header').waitFor();
        await page.locator('.meeting-video-empty').waitFor();
        await page.locator('.meeting-sections details[open] summary').filter({hasText:label}).waitFor();
        if(label==='Tasks')await page.getByRole('button',{name:'Create linked task'}).waitFor();
        await page.locator('.meeting-reader-header > button').click();
      }
      await row.click();
      await page.locator('.meeting-video-empty').waitFor();
      await page.locator('.playback-bar').waitFor();
      assert(await page.locator('.playback-bar button').first().isDisabled());
      await page.mouse.move(0,0);
      if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/empty-'+theme+'.png',animations:'disabled',fullPage:true});
      await page.locator('.meeting-reader-header > button').click();
    }
    // A second visit with a legacy archive must not invent facts from the schedule.
    await page.route('**/archive',route=>route.fulfill({json:{sessions:[{id:run.id,created:run.created}]}}));
    await page.route('**/summary',route=>route.fulfill({json:{notes:'',transcript:'',chat:''}}));
    await page.reload();
    await page.getByRole('button',{name:'Past',exact:true}).click();
    await row.waitFor();
    assert.equal(await row.locator('.meeting-length').innerText(),'—');
    assert.equal(await row.locator('.meeting-count').innerText(),'—');
    assert.equal(await row.locator('.meeting-snippet').count(),0);
    console.log('PASS actual time, admissions, guest reconnect, waiting room exclusion, recap and Past list');
  }finally{
    Date.now=now;
    await browser?.close();
    server.closeAllConnections();server.close();
    await rm(dir,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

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
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
    async function client(){
      const page=await browser.newPage({viewport:{width:1450,height:820}});
      page.setDefaultTimeout(8000);
      page.on('pageerror',e=>console.error(e.message));
      await page.addInitScript(()=>Object.defineProperty(navigator.clipboard,'writeText',{value:async value=>window.copied=value}));
      return page;
    }
    const host=await client();
    await host.goto(origin+'/meetings');
    const tools=host.locator('.call-hub-actions');
    await tools.getByRole('button',{name:'New meeting options'}).click();
    await tools.getByRole('button',{name:'New meeting',exact:true}).click();
    const frame=host.frameLocator('#meeting-call-frame');
    await frame.getByText('Ready to start?').waitFor();
    await frame.locator('#name').fill('Rahul Palle');
    await frame.locator('#join-submit').click();
    await frame.locator('#stage').waitFor();
    await frame.locator('#invite').click();
    await frame.locator('#copy-link').click();
    const link=await frame.locator('body').evaluate(()=>window.copied);
    assert.match(link,/\/join\/[\w-]{22}$/);
    const code=link.split('/').pop();
    const path=origin+'/meetings/'+code;
    assert.equal(host.url(),path);
    const guest=await client();
    await guest.addInitScript(()=>{
      window.SpeechRecognition=class {
        start(){window.testSpeech=this;}
        abort(){window.testSpeech=null;}
      };
    });
    await guest.goto(link);
    await guest.getByText('1 participant in the call').waitFor();
    assert.equal(await guest.getAttribute('#name','placeholder'),'Enter name');
    assert.equal(await guest.locator('#preview .initial').isVisible(),false);
    await guest.fill('#name','Alex Morgan');
    assert.equal(await guest.locator('#preview .initial').textContent(),'AM');
    await guest.click('#join-submit');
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
    const workspace=await client();
    await workspace.context().addCookies([{name:'test-workspace-session',value:'1',url:origin}]);
    await workspace.goto(link);
    const lobby=workspace.frameLocator('#meeting-call-frame');
    await lobby.getByText('Ready to join?').waitFor();
    await lobby.getByText('2 participants in the call').waitFor();
    assert.equal(workspace.url(),path);
    await workspace.locator(".sidebar").waitFor();
    await workspace.locator(".global-tab-bar").waitFor();
    await lobby.locator('#name').fill('Taylor Chen');
    await lobby.locator('#name').blur();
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
    await lobby.locator('#join-submit').click();
    await frame.locator('#lobby-mode').click();
    await frame.getByRole('button',{name:'Admit Taylor Chen'}).click();
    const row=workspace.locator('.meeting-entry-title');
    const count=row.locator('.meeting-count');
    const duration=row.locator('.meeting-length');
    const ticking=row.locator('.meeting-length[data-live-start]');
    await ticking.waitFor({state:'attached'});
    await count.filter({hasText:/^3$/}).waitFor({state:'attached'});
    const elapsed=await duration.textContent();
    assert.match(elapsed,/^\d\d:\d\d$/);
    await workspace.waitForFunction(before=>document.querySelector('.meeting-length').textContent!==before,elapsed);

    await guest.getByRole('button',{name:'Leave meeting',exact:true}).click();
    await count.filter({hasText:/^2$/}).waitFor({state:'attached'});
    await frame.getByRole('button',{name:'Leave meeting',exact:true}).click();
    await count.filter({hasText:/^1$/}).waitFor({state:'attached'});
    await lobby.getByRole('button',{name:'Leave meeting',exact:true}).click();
    await lobby.getByText('You left the meeting.',{exact:true}).waitFor();
    await workspace.locator('#meeting-call-back').click();
    await workspace.waitForURL(origin+'/meetings');
    await ticking.waitFor({state:'detached'});
    await row.locator('.meeting-live-badge').waitFor({state:'hidden'});
    await count.filter({hasText:/^3$/}).waitFor();
    assert.match(await duration.innerText(),/min$/);
    await workspace.reload();
    await count.filter({hasText:/^3$/}).waitFor();
    assert.equal(await ticking.count(),0);
    console.log('PASS copied invite opens the signed-in workspace, counts 3 → 2 → 1 live, and saves the duration after the last guest leaves');
  }finally{await browser?.close();server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});

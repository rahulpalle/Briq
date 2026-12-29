const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'meeting-calls-'));
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',meetingOrigin:null,meetingNetworkConfig:{},
    meetingArchiveDirectory:join(dir,'meetings'),collabDirectory:join(dir,'collab')}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  const errors=[];
  try{
    browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
    for(const theme of ['dark','light']){
      const shot=async (target,label,options={})=>{
        if(process.env.PROOF)await target.screenshot({path:join(process.env.PROOF,label+'-'+theme+'.png'),animations:'disabled',...options});
      };
      async function open(name){
        const page=await browser.newPage({viewport:{width:1320,height:820}});
        page.setDefaultTimeout(16000);
        page.on('pageerror',e=>{errors.push(e.stack || e.message);console.error(name,e.stack || e.message);});
        await page.addInitScript(({name,theme})=>{
          if(window!==top)return;
          localStorage.setItem('synchronous.theme',theme);
          localStorage.setItem('synchronous.displayName',name.startsWith('alex')?'Alex Rivera':'Sam Lee');
          localStorage.setItem('briq.preferences.local',JSON.stringify({handle:name}));
        },{name,theme});
        await page.route(/^https?:/,r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
        await page.goto(origin+'/messages',{waitUntil:'domcontentloaded',timeout:45000});
        await page.locator('.messages-new').waitFor();
        return page;
      }
      const sender=await open('alex'+theme),receiver=await open('sam'+theme);
      const host=sender.frameLocator('#meeting-call-frame');
      const guest=receiver.frameLocator('#meeting-call-frame');
      try{
        const embedded=theme==='light';
        if(embedded)await sender.evaluate(()=>openSavedWorkspacePage({params:'view=Messages'}));
        const messages=embedded ? sender.frameLocator('iframe.live-tab-body[data-nav-active]') : sender;
        await messages.locator('.messages-new').click();
        await messages.locator('.library-popup:visible').getByText('Messages',{exact:true}).click();
        const dialog=messages.locator('#file-action-dialog');
        await dialog.getByLabel('Recipient',{exact:true}).fill('sam'+theme);
        await dialog.getByLabel('Message',{exact:true}).fill('Ready for a quick call?');
        await dialog.getByRole('button',{name:'Send',exact:true}).click();
        await messages.getByRole('log').getByText('Ready for a quick call?').waitFor();
        await receiver.locator('.preview-context').getByText('Texts',{exact:true}).click();
        await receiver.locator('.message-section-row').filter({hasText:'Ready for a quick call?'}).click();
        if(embedded){
          await messages.locator('.slack-header button[aria-label="Conversation options"]').click();
          await messages.locator('.slack-header').getByRole('button',{name:'Video call',exact:true}).click();
        }else await messages.locator('.slack-header [aria-label="Call"]').click();
        await sender.locator('#meeting-call-stage[data-active]').waitFor();
        const prompt=receiver.locator('.incoming-call');
        await prompt.waitFor();
        const card=receiver.locator('.message-call-card');
        await card.waitFor();
        assert.match(await prompt.innerText(),/alex/i);
        assert.match(await card.innerText(),embedded?/Video call/:/Audio call/);
        await receiver.mouse.move(1,1);
        const tabs=await receiver.locator('.global-tab-bar').boundingBox();
        const tools=await receiver.locator('.slack-main .message-conversation-shortcuts').boundingBox();
        const popup=await prompt.boundingBox();
        assert.ok(popup.y>=tabs.y+tabs.height,'Incoming call must clear the tab bar');
        assert.ok(popup.y>=tools.y+tools.height,'Incoming call must clear conversation controls');
        const account=await receiver.locator('.preview-account').boundingBox();
        assert.ok(popup.x>=account.x+account.width && popup.x<account.x+account.width+12);
        const sidebar=await receiver.locator('body>.sidebar').boundingBox();
        assert.ok(popup.x+popup.width<=sidebar.x+sidebar.width-4);
        assert.ok(popup.y>receiver.viewportSize().height/2);
        if(process.env.PROOF)await receiver.locator('.pref-toast').waitFor({state:'hidden'});
        await shot(receiver,'ring');
        if(process.env.PROOF){
          const message=await card.boundingBox();
          await shot(receiver,'navigation',{clip:{x:tabs.x,y:0,width:receiver.viewportSize().width-tabs.x,
            height:Math.max(popup.y+popup.height,message.y+message.height)+24}});
        }
        await shot(prompt,'incoming');
        await shot(card,'card');
        await receiver.evaluate(()=>{
          const original=Storage.prototype.setItem;
          window.full=true;
          window.failures=0;
          Storage.prototype.setItem=function(key,value){
            if(window.full && key.endsWith('synchronous.records')){
              window.failures++;
              throw new DOMException('Test full','QuotaExceededError');
            }
            return original.call(this,key,value);
          };
        });
        if(theme==='dark'){
          await prompt.getByText('Decline').click();
          await prompt.waitFor({state:'hidden'});
          await card.getByText('Join').click();
        }else await prompt.getByText('Join').click();
        const guestDot=receiver.locator('[data-live-meeting-tab]');
        const waiting=guest.locator('#waiting-screen:not([hidden])');
        await waiting.waitFor({state:'attached'});
        // A stale message from a different room cannot mark a waiting tab live.
        await waiting.evaluate(()=>window.parent.postMessage({type:'briq-meeting-active',room:'previous-room',active:true},location.origin));
        assert.equal(await guestDot.count(),0);
        await host.locator('#compact-title').click();
        await host.locator('#lobby-mode').click();
        const admit=host.getByRole('button',{name:/Admit sam/i});
        await admit.waitFor();
        assert.equal(await guestDot.count(),0);
        await admit.click();
        await guest.locator('#stage').waitFor();
        await guestDot.waitFor();
        assert.equal(await guestDot.count(),1);
        assert.equal(await guestDot.getAttribute('data-workspace-selected'),'');
        await receiver.waitForFunction(()=>window.failures>0);
        await receiver.waitForFunction(()=>new Promise(resolve=>{
          const db=indexedDB.open('briq.meeting-history.local');
          db.onsuccess=()=>{
            if(!db.result.objectStoreNames.contains('updates'))return resolve(false);
            const count=db.result.transaction('updates').objectStore('updates').count();
            count.onsuccess=()=>resolve(count.result===1);
          };
        }));
        assert.equal(await receiver.locator('dialog:modal').count(),0);
        await receiver.evaluate(()=>{window.full=false;dispatchEvent(new Event('focus'));});
        await receiver.waitForFunction(()=>workspaceRecords.some(r=>r.meetingStats?.attendanceToken));
        console.log(theme,'ring, join, quota recovery passed');
        const back=host.locator('#leave-workspace');
        await back.hover();
        assert.equal(await back.evaluate(el=>getComputedStyle(el).borderRadius),'50%');
        await shot(sender,'meeting',{clip:{x:259,y:50,width:331,height:115}});
        const participant=await back.evaluate(()=>session.id);
        // Joining on another device must not reclaim a live host session.
        const duplicate=await back.evaluate(async()=>fetch('/api/meetings/'+room+'/join',{
          method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({hostKey,start:true,name:'Another session'})
        }).then(res=>res.status));
        assert.equal(duplicate,409);
        const rail=sender.locator('.preview-rail');
        const mini=sender.locator('#meeting-call-stage.meeting-call-compact');
        const owner=sender.locator('[data-live-meeting-tab]');
        const count=await sender.locator('.global-tab-bar .workspace-tab-icon:visible').count();
        for(const [group,title] of [['Browse','Home'],['Space','Space'],['Calendar','Calendar'],['Home','Chat'],['Mail',/^(Mail|All inboxes)$/],['Messages','Messages']]){
          await rail.locator('[data-group="'+group+'"]').click();
          await sender.mouse.move(640,400);
          await mini.waitFor();
          await owner.filter({hasText:title}).waitFor();
          assert.equal(await owner.count(),1);
          assert.equal(await sender.locator('.global-tab-bar .workspace-tab-icon:visible').count(),group==='Browse'?count:count+1);
          assert.equal(await host.locator('#compact-title').evaluate(()=>session.id),participant);
          if(group==='Browse'){
            await shot(sender,'home');
            await sender.evaluate(()=>openSavedWorkspacePage({params:'view=Meetings'}));
            await mini.waitFor({state:'hidden'});
            assert.equal(await owner.count(),1);
            assert.equal(await owner.getAttribute('data-workspace-selected'),null);
            await sender.locator('[data-workspace-selected]').filter({hasText:'Meetings'}).waitFor();
            assert.equal(await owner.innerText(),'Home');
            await owner.click();
            await mini.waitFor();
            await owner.filter({hasText:'Home'}).waitFor();
          }
        }
        await sender.evaluate(()=>openSavedWorkspacePage({params:'view=Calendar'}));
        await mini.waitFor({state:'hidden'});
        assert.equal(await owner.count(),1);
        await owner.click();
        await mini.waitFor();
        await host.locator('#compact-title').click();
        await back.waitFor();
        assert.equal(await back.evaluate(()=>session.id),participant);
        console.log(theme,'same tab and other tab passed');
        // Simulate the browser losing its final keepalive request.
        await sender.route('**/api/meetings/*/leave',r=>r.abort(),{times:1});
        await host.locator('#leave').click();
        await sender.locator('.meeting-exit-rejoin').waitFor();
        assert.equal(await owner.count(),0);
        await sender.locator('.meeting-exit-rejoin').click();
        const rejoin=host.getByRole('button',{name:'Start meeting',exact:true});
        await rejoin.waitFor();
        assert.equal(await owner.count(),0);
        await rejoin.click();
        await host.locator('#stage').waitFor();
        assert.notEqual(await back.evaluate(()=>session.id),participant);
        await guest.locator('#tiles .tile:not(#preview)').waitFor();
        await owner.waitFor();
        assert.equal(await owner.count(),1);
        console.log(theme,'rejoined after interrupted leave');
        assert.deepEqual(errors,[]);
      }catch(error){
        console.log(errors);
        for(const [name,page] of [['sender',sender],['receiver',receiver]]){
          console.log(name,await page.evaluate(()=>document.body.innerText.slice(-420)),await page.locator('#meeting-call-frame').evaluateAll(a=>a[0]?.contentDocument?.body.innerText.slice(0,530)));
          await shot(page,'error-'+name);
        }
        throw error;
      }
      await receiver.close();
      await sender.close();
    }
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await rm(dir,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

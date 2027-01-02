const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const table='| Team | Status |\n| --- | --- |\n| Design | Ready |';
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],anthropicKey:'',geminiKey:'',
    queryModel:async()=>Response.json({output:[{type:'message',content:[{type:'output_text',text:table}]}]})}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
    for(const start of ['mail','app','chat','split']){
      const context=await browser.newContext({viewport:{width:1512,height:982}});
      const page=await context.newPage();
      page.setDefaultTimeout(60000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(()=>{
        window.scoutVoiceEnabled=true;
        navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream;
      });
      if(start==='mail')await page.addInitScript(()=>{
        window.AudioWorkletNode=class extends AudioWorkletNode{
          constructor(...args){
            super(...args);
            window.speakTestTurn=()=>{
              for(const type of ['start','end'])this.port.onmessage({data:{type,audio:new Int16Array(4000)}});
            };
          }
        };
      });
      // Production may restore an account's file manifest after the frame load event.
      if(start==='app')await page.route('**/account-storage.js',async route=>{
        const response=await route.fetch();
        const delay=`
          if(window.name==='briq-split-tab'){
            workspaceStorage.filesReady=Promise.all([workspaceStorage.filesReady,
              new Promise(resolve=>window.addEventListener('load',()=>setTimeout(resolve,150),{once:true}))]);
          }
        `;
        await route.fulfill({response,body:await response.text()+delay});
      });
      const turns=[];
      page.on('request',r=>{
        if(r.method()==='POST' && r.url().endsWith('/api/assistant'))turns.push(r.postDataJSON());
      });
      await page.route('https://**/*',r=>r.abort());
      await page.route('**/api/scout-voice',r=>{
        if(r.request().postDataJSON().audio)return r.fulfill({json:{text:'Display a table of the team status for Design.'}});
        const wav=Buffer.alloc(3244);
        Buffer.from('52494646a40c000057415645666d74201000000001000100803e0000007d00000200100064617461800c0000','hex').copy(wav);
        return r.fulfill({json:{sound:wav.toString('base64')}});
      });
      await page.goto('http://127.0.0.1:'+server.address().port+(start==='chat'?'/chat/new':start==='mail'?'/mail':'/tasks'),{waitUntil:'domcontentloaded',timeout:45000});
      if(start==='split')await page.evaluate(()=>synchronousTheme.set('light'));
      const right='iframe.live-tab-body[data-side=right]:not([hidden])';
      if(start==='split')await page.locator('#assistant').click();
      const owner=start==='split'?page.frameLocator(right):page;
      if(start==='chat' || start==='split'){
        const prompt=owner.locator('#assistant-prompt');
        await prompt.evaluate(node=>node.ownerDocument.defaultView.workspaceShellReady);
        await prompt.fill('Unsent chat text');
      }
      const launch=page.locator('#scout-voice-launch'),call=page.locator('#scout-voice');
      const layout=()=>page.evaluate(()=>({
        split:document.body.classList.contains('tab-body-split'),
        tabs:document.querySelectorAll('.launcher-tabs>.closable-tab').length,
        drawer:!!document.querySelector('#scout-chat-drawer:not([hidden]),.assistant-open:not(.preview-scout) #assistant-panel:not([inert])')
      }));
      const before=await layout();
      await launch.click();
      await page.click('#scout-call-start');
      assert.deepEqual(await layout(),before,'Starting a call changed the chat layout');
      const dot=page.locator('[data-live-scout-tab]');
      assert.equal(await dot.count(),1);
      await call.locator('.voice-key').click();
      const ask=async (prompt,reveal=true)=>{
        const initial=await layout();
        await call.locator('form input').fill(prompt);
        await call.locator('form input').press('Enter');
        const open=call.getByText('View in chat',{exact:true});
        try{await open.waitFor();}
        catch(error){console.error(start,errors,turns.length,await call.innerText(),page.frames().map(f=>f.url()));throw error;}
        assert.deepEqual(await layout(),initial,'A call request changed the layout before View in chat');
        if(reveal)await open.click();
      };
      if(start==='mail'){
        await page.locator('#scout-voice[data-state=Listening]').waitFor();
        await page.evaluate(()=>window.speakTestTurn());
        await call.getByText('View in chat',{exact:true}).waitFor();
        assert.deepEqual(await layout(),before,'Spoken input opened a chat');
        await ask('Display the team status table again.',false);
        assert.equal(turns.length,2);
        assert.ok(turns[1].messages.some(m=>m.content.includes('Design')));
        assert.equal(new URL(page.url()).pathname,'/call');
        await call.locator('.voice-back').click();
        await page.waitForURL('**/mail');
        assert.deepEqual(await layout(),before);
        assert.equal(await dot.count(),1);
        await call.locator('.end-voice').click();
        await page.locator('iframe.live-tab-body').waitFor({state:'detached'});
        assert.equal(await dot.count(),0);
        assert.deepEqual(await layout(),before);
        await page.reload({waitUntil:'domcontentloaded'});
        await launch.waitFor();
        await page.evaluate(()=>window.workspaceShellReady);
        assert.equal(new URL(page.url()).pathname,'/mail');
        assert.deepEqual(await layout(),before);
        assert.ok(await page.evaluate(()=>files.some(f=>f.assistantChat &&
          f.content.filter(m=>m.role==='user' && m.scoutCall).length===2 &&
          f.content.filter(m=>m.role==='assistant' && m.text.includes('Design')).length===2)));
        assert.deepEqual(errors,[]);
        console.log('PASS Mail, follow-up, miniplayer, hangup and reload without opening Chat');
        await context.close();
        continue;
      }
      await ask('Display a table of the team status for Design.');
      await page.locator('body.tab-body-split').waitFor();
      const chat=start==='chat'?page:page.frameLocator(right);
      const history=chat.locator('#assistant-thread');
      await history.getByText('Design',{exact:true}).first().waitFor();
      assert.equal(await page.locator('#scout-chat-drawer:visible,.assistant-open:not(.preview-scout) #assistant-panel:visible').count(),0);
      assert.equal(await page.locator('body.native-body-right').count(),start==='chat'?1:0);
      assert.equal(await page.locator('iframe.live-tab-body').count(),1);
      if(start!=='app')assert.equal(await chat.locator('#assistant-prompt').inputValue(),'Unsent chat text');
      else assert.equal(await page.evaluate(()=>view),'Tasks');
      const threadId=()=>history.evaluate(el=>el.ownerDocument.defaultView.assistantConversation()?.id);
      const first=await threadId();
      assert.ok(first);
      assert.ok(await history.evaluate(el=>el.ownerDocument.defaultView.scoutChatVisible()));
      const rightTab=page.locator('#right-pane-tabs');
      assert.ok(await rightTab.isVisible());
      assert.equal(await dot.count(),1);
      assert.ok(await dot.locator('.workspace-tab-icon').isVisible());
      const bar=await call.boundingBox();
      assert.ok(bar.x+bar.width<=(await rightTab.boundingBox()).x,'The call should leave the chat unobstructed');
      if(process.env.SCOUT_PROOF)await page.screenshot({path:process.env.SCOUT_PROOF+'/split-'+start+'.png'});
      await chat.locator('#assistant-prompt').fill('What is the status in that table?');
      await chat.locator('#assistant-prompt').press('Enter');
      await history.getByText('Design',{exact:true}).nth(1).waitFor();
      await call.locator('.voice-restore').click();
      if(!await call.locator('form input').isVisible())await call.locator('.voice-key').click();
      await ask('Show that table again with the team.');
      await history.getByText('Design',{exact:true}).nth(2).waitFor();
      assert.equal(await page.locator('iframe.live-tab-body').count(),1);
      assert.equal(turns.length,3);
      assert.ok(turns[2].messages.some(m=>m.content.includes('What is the status in that table?')));
      await call.locator('.end-voice').click();
      assert.equal(await dot.count(),0);
      await history.getByText('Design',{exact:true}).nth(2).waitFor();
      assert.equal(await threadId(),first);
      if(start!=='chat'){
        await page.reload({waitUntil:'domcontentloaded'});
        await page.locator('#right-pane-tabs').waitFor();
        await history.getByText('Design',{exact:true}).nth(2).waitFor();
        assert.equal(await threadId(),first);
        const left=page.locator('#left-pane-tabs [aria-pressed=true]');
        assert.equal(await left.getAttribute('aria-label'),'Tasks','Reload should retain the app beside Chat');
      }
      // Reopen by saved chat ID, outside the call's browsing context.
      const reopened=await context.newPage();
      await reopened.route('https://**/*',r=>r.abort());
      await reopened.goto(new URL('/chat/'+first,page.url()).href,{waitUntil:'domcontentloaded'});
      await reopened.locator('#assistant-thread').getByText('Design',{exact:true}).nth(2).waitFor({timeout:12000});
      assert.equal(await reopened.evaluate(()=>assistantConversation().id),first);
      await reopened.close();
      assert.deepEqual(errors,[]);
      console.log('PASS',start,'native right chat, same thread on repeat, draft and history after hangup');
      await context.close();
    }
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

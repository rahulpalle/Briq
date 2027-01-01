const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const directory=await mkdtemp(join(tmpdir(),'scout-inline-chat-'));
  const server=createServer(createWorkspaceHandler({apiKey:'',models:[],collabDirectory:directory,meetingArchiveDirectory:directory}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({
    executablePath:process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']
  });
  try{
    async function enter(name){
      const page=await browser.newPage();
      page.setDefaultTimeout(20000);
      await page.addInitScript(value=>{
        localStorage.setItem('synchronous.displayName',value);
        localStorage.setItem('briq.preferences.local',JSON.stringify({handle:value}));
      },name);
      await page.goto(origin+'/messages',{waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'Accounts',exact:true}).waitFor();
      await page.locator('.preview-context').getByRole('button',{name:'Channels',exact:true}).click();
      await page.locator('.message-section').getByRole('button',{name:/^general/}).first().click();
      return page;
    }
    async function delayScout(page){
      await page.evaluate(()=>{
        const original=window.answerScoutInline;
        window.answerScoutInline=async (question,audience)=>{
          await new Promise(resolve=>setTimeout(resolve,700));
          return original(question,audience);
        };
      });
    }
    const alex=await enter('alex');
    const sam=await enter('sam');
    await delayScout(alex);
    const composer=alex.locator('.slack-main .slack-composer').getByLabel('Message',{exact:true});
    await composer.fill('@scout hi');
    await composer.press('Enter');
    const thinking=alex.locator('.slack-main .slack-log > .scout-thinking');
    await thinking.waitFor();
    assert.equal(await thinking.evaluate(node=>node.textContent.trim()),'Thinking');
    assert.equal(await thinking.evaluate(node=>!!node.closest('.slack-message,.slack-message-content')),false);
    await alex.locator('.slack-main .slack-log').getByText('Hi! How can I help you today?').waitFor();
    await sam.locator('.slack-main .slack-log').getByText('hi',{exact:true}).waitFor();
    await sam.locator('.slack-main .slack-log').getByText('Hi! How can I help you today?').waitFor();
    assert.equal(await alex.locator('#assistant').getAttribute('aria-expanded'),'false');
    assert.equal(await alex.locator('#assistant-panel').evaluate(node=>node.inert || node.hidden),true);
    assert.equal(await alex.locator('.slack-main .slack-log').getByText('Only you').count(),0);
    assert.equal(await sam.locator('.slack-main .slack-log').getByText('Only you').count(),0);
    assert.equal(await alex.locator('.slack-main .slack-log .scout-thinking').count(),0);
    await alex.locator('.slack-main .slack-composer').getByLabel('Message',{exact:true}).fill('Hello from Alex');
    await alex.locator('.slack-main .slack-composer').getByRole('button',{name:'Send',exact:true}).click();
    await alex.getByRole('log').getByText('Hello from Alex').waitFor();
    const order=await alex.locator('.slack-main .slack-log').evaluate(log=>[...log.children].map(node=>node.innerText.replace(/\s+/g,' ').trim()));
    const scoutAt=order.findIndex(text=>text.includes('Hi! How can I help you today?'));
    const helloAt=order.findIndex(text=>text.includes('Hello from Alex'));
    assert.ok(scoutAt>=0 && helloAt>scoutAt, JSON.stringify(order));

    // Hold an answer while switching rooms, then inspect the next scoped context.
    await alex.getByRole('button',{name:'Back to conversations',exact:true}).click();
    await alex.locator('.messages-new').click();
    await alex.locator('.library-popup:visible').getByText('Channel',{exact:true}).click();
    await alex.getByLabel('Channel name',{exact:true}).fill('design');
    await alex.getByLabel('People',{exact:true}).fill('sam');
    await alex.getByRole('button',{name:'Create',exact:true}).click();
    await alex.getByRole('heading',{name:'# design'}).waitFor();
    const reached=Promise.withResolvers(),release=Promise.withResolvers();
    await alex.evaluate(()=>{
      const original=window.answerScoutInline;
      window.answerScoutInline=async(q,audience)=>{
        window.lastScoutPage=audience.page;
        if(q==='Design only'){
          await fetch('/pause-design');
          return 'Design answer';
        }
        return original(q,audience);
      };
    });
    await alex.route('**/pause-design',async route=>{
      reached.resolve();await release.promise;await route.fulfill({json:{}});
    });
    const openRoom=async name=>{
      await alex.locator('.preview-context').getByRole('button',{name:'Channels',exact:true}).click();
      await alex.locator('.message-section').getByRole('button',{name}).first().click();
    };
    await composer.fill('@scout Design only');
    await composer.press('Enter');
    await Promise.race([reached.promise,alex.waitForTimeout(6000).then(()=>{throw Error("Missing Design request");})]);
    await openRoom(/^general/);
    release.resolve();
    await sam.locator('.preview-context').getByRole('button',{name:'Channels',exact:true}).click();
    await sam.locator('.message-section').getByRole('button',{name:/^design/}).first().click();
    await sam.locator('.slack-log').getByText('Design answer',{exact:true}).waitFor();
    assert.equal(await alex.locator('.slack-log').getByText('Design answer',{exact:true}).count(),0);
    await composer.fill('@scout check my inbox');
    await composer.press('Enter');
    await alex.locator('.slack-log').getByText(/private Scout chat/).waitFor();
    assert.doesNotMatch(await alex.evaluate(()=>JSON.stringify(window.lastScoutPage)),/Design only|Design answer/);
    console.log('PASS delayed @Scout reply stays in Design, private inbox stays out of General');

    const host=await browser.newPage({viewport:{width:1280,height:820},permissions:['microphone','camera']});
    host.setDefaultTimeout(20000);
    await host.addInitScript(()=>{if(window===top)localStorage.setItem('synchronous.displayName','Aadi')});
    await host.goto(origin+'/',{waitUntil:'domcontentloaded'});
    await host.getByRole('button',{name:'Meetings',exact:true}).click();
    const hub=host.frameLocator('iframe.live-tab-body:not([hidden])');
    await hub.getByRole('button',{name:'New meeting options'}).click();
    await hub.getByRole('button',{name:'New meeting',exact:true}).click();
    const call=host.frameLocator('#meeting-call-frame');
    await call.getByRole('button',{name:'Start meeting',exact:true}).waitFor();
    await call.locator('#name').waitFor({state:'hidden'});
    await call.getByRole('button',{name:'Start meeting',exact:true}).click();
    await call.locator('#stage').waitFor({state:'visible'}).catch(async error=>{
      console.error(await call.locator('#join-status').textContent(), await call.locator('#status').textContent(), await call.locator('#name').inputValue());
      throw error;
    });
    const room=await host.locator('#meeting-call-frame').evaluate(frame=>frame.contentWindow.location.hash.slice(1).split('~')[0]);
    const guest=await browser.newPage({viewport:{width:1100,height:800},permissions:['microphone','camera']});
    guest.setDefaultTimeout(20000);
    await guest.goto(origin+'/call.html#'+room);
    await guest.getByRole('button',{name:'Join now',exact:true}).waitFor();
    await guest.getByLabel('Your name').fill('Rahul');
    await guest.getByRole('button',{name:'Join now',exact:true}).click();
    await guest.locator('#stage:visible, #waiting-screen:visible').first().waitFor();
    if(await guest.locator('#waiting-screen').isVisible()){
      await call.locator('#lobby-mode').click();
      await call.getByRole('button',{name:'Admit Rahul',exact:true}).click();
      await host.keyboard.press('Escape');
    }
    await guest.locator('#stage').waitFor({state:'visible'});
    await call.getByRole('button',{name:'Meeting chat'}).click();
    await guest.getByRole('button',{name:'Meeting chat'}).click();
    await delayScout(host);
    await call.getByLabel('Message',{exact:true}).fill('@scout hi');
    await call.getByLabel('Message',{exact:true}).press('Enter');
    const meetingThinking=call.locator('#messages > .scout-thinking');
    await meetingThinking.waitFor();
    // The shared timeline also contains a hidden expanded-state heading
    // and an elapsed timer. Verify exactly what the collapsed user sees.
    assert.deepEqual(await meetingThinking.locator('[role=status]:visible').allInnerTexts(),['Thinking']);
    assert.equal(await meetingThinking.locator('.st-working:visible').count(),0);
    assert.equal(await call.locator('#messages .scout-reply button',{hasText:'Thinking'}).count(),0);
    await call.locator('#messages').getByText('Hi! How can I help you today?').waitFor();
    await guest.locator('#messages').getByText('hi',{exact:true}).waitFor();
    await guest.locator('#messages').getByText('Hi! How can I help you today?').waitFor();
    assert.equal(await call.locator('#messages').getByText('Only you').count(),0);
    assert.equal(await guest.locator('#messages').getByText('Only you').count(),0);
    assert.equal(await host.locator('#assistant').getAttribute('aria-expanded'),'false');
    console.log('PASS @scout asks and replies are shared in Messages and meetings without opening the Scout panel');
  }finally{
    await browser.close();
    server.closeAllConnections?.();
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{
  console.error(error);
  process.exit(1);
});

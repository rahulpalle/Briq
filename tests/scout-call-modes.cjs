const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const {join}=require('node:path');
async function test(){
  const preview=spawn(process.execPath,['tests/scout-live-mail-preview.mjs'],{
    stdio:['ignore','pipe','inherit'],env:{...process.env,PREVIEW_PORT:0}
  });
  const errors=[],writes=[],speech=[];
  let browser,page,utterance;
  const shot=async name=>{
    if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,'views-'+name+'.png')});
  };
  try{
    const url=await new Promise((ok,fail)=>{
      preview.stdout.once('data',d=>ok(String(d).trim()));
      preview.once('exit',()=>fail(Error('Preview stopped')));
    });
    browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
    page=await browser.newPage({viewport:{width:1440,height:900},colorScheme:'dark',reducedMotion:'reduce'});
    page.setDefaultTimeout(15000);
    page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message);});
    await page.route('**/*',route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==new URL(url).origin)return route.abort();
      if(u.pathname==='/api/scout-voice'){
        const payload=req.postDataJSON();
        if(payload.speak)speech.push(payload.speak);
        if(payload.audio)return route.fulfill({json:{text:utterance}});
      }
      if(u.pathname.startsWith('/api/accounts/')&&req.method()==='POST')writes.push(u.pathname);
      return route.continue();
    });
    await page.addInitScript(()=>{
      if(self!==top)return;
      window.AudioWorkletNode=class extends AudioWorkletNode{
        constructor(...args){super(...args);window.clip=type=>this.port.onmessage({data:{type,audio:new Int16Array(4000)}});}
      };
      navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream;
    });
    await page.goto(url,{waitUntil:'domcontentloaded',timeout:90000});
    await page.getByText('Preview fullscreen Mail').waitFor();
    await page.evaluate(()=>{
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      synchronousTheme.set('dark');
      document.querySelector('#scout-voice header button[style]')?.remove();
    });
    const call=page.locator('#scout-voice');
    const pane=name=>call.locator('iframe[data-scout-view="'+name+'"]').contentFrame();
    await page.click('#scout-voice-launch');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    const parent=page.url();
    const type=text=>call.evaluate((d,value)=>{
      const form=d.querySelector('footer form');form.querySelector('input').value=value;form.requestSubmit();
    },text);
    const voice=async text=>{
      utterance=text;
      await page.evaluate(()=>{clip('start');clip('end');});
      await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.state!=='Transcribing');
    };
    const frame=name=>call.locator('iframe[data-scout-view="'+name+'"]');
    const marker=page.locator('[data-live-scout-tab]');
    const choose=async mode=>{
      await call.locator('.voice-options').click();
      await call.locator('#voice-views').getByRole('button',{name:mode,exact:true}).click();
      await page.locator('#scout-voice[open][data-view="'+mode+'"]').waitFor();
    };
    const caption=text=>page.waitForFunction(text=>document.querySelector('.voice-caption').textContent.includes(text),text);
    const green=async()=>{
      assert.equal(await marker.count(),1);
      const style=await marker.locator('.workspace-tab-icon').evaluate(n=>{
        const css=getComputedStyle(n);
        return [css.backgroundColor,css.clipPath,n.clientWidth];
      });
      assert.deepEqual(style.slice(0,2),['rgb(34, 197, 94)','circle(4px at 50% 50%)']);
      assert.ok(style[2]>0);
    };
    const leaveAndReturn=async action=>{
      const owner=await marker.elementHandle();
      await action();
      await call.waitFor({state:'hidden'});
      await green();
      assert.ok(await owner.evaluate(tab=>tab.hasAttribute('data-live-scout-tab')));
      await shot('other-tab');
      await owner.click();
      await call.waitFor();
      assert.notEqual(await call.getAttribute('data-state'),'Call paused');
      await green();
    };
    await green();
    assert.equal(await call.getAttribute('data-view'),'Window');
    await voice('Hey, can you show me my emails?');
    await pane('Mail').locator('.mailbox-row').first().waitFor();
    await caption('Here’s your inbox.');
    await shot('window');
    assert.ok(speech.length);
    const inbox=await frame('Mail').elementHandle();
    await type('Show me the screen for my emails.');
    await caption('Here’s your inbox.');
    await type('Now add the calendar to this screen.');
    await pane('Calendar').locator('.calendar-controls').waitFor();
    await choose('Fullscreen');
    await type('Add Tasks and Bots in split screen');
    for(const name of ['Mail','Calendar','Tasks','Bots'])await frame(name).waitFor();
    await shot('full');
    await choose('Miniplayer');
    await frame('Mail').waitFor();
    assert.ok((await frame('Mail').boundingBox()).height>120);
    assert.equal(await call.locator('iframe[data-scout-view]:visible').count(),1);
    await shot('mini');
    await leaveAndReturn(()=>page.locator('#assistant-new').click({modifiers:['Shift']}));
    await frame('Mail').waitFor();
    assert.ok(await inbox.evaluate(node=>node.isConnected));
    await call.locator('.voice-key').click();
    await call.locator('form input').fill('Show only Calendar');
    await call.locator('form input').press('Enter');
    await frame('Calendar').waitFor();
    await choose('Minimize');
    assert.equal((await call.boundingBox()).height,40);
    await frame('Calendar').waitFor({state:'hidden'});
    await voice('Show only Bots');
    await caption('Showing Bots.');
    await shot('minimized');
    await leaveAndReturn(()=>page.evaluate(()=>{openSavedWorkspacePage({params:'view=Tasks'});}));
    await call.locator('.voice-restore').click();
    await pane('Bots').locator('.agents-open').first().waitFor();
    await type('Search my inbox for Priya and check my calendar');
    await caption('Results for Priya.');
    await pane('Calendar').locator('.calendar-controls').waitFor();
    assert.equal(await pane('Mail').locator('.mailbox-row').count(),1);
    assert.equal(page.url(),parent);
    const icon=await marker.locator('.workspace-tab-icon').elementHandle();
    await call.locator('.end-voice').click();
    await call.waitFor({state:'hidden'});
    assert.equal(await marker.count(),0);
    assert.notEqual(await icon.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(34, 197, 94)');
    // Start on the newly created, empty chat tab too. No file or app is open.
    await page.locator('#assistant-new').click({modifiers:['Shift']});
    await page.locator('iframe.live-tab-body:visible').first().waitFor();
    await page.evaluate(()=>synchronousTheme.set('light'));
    await page.setViewportSize({width:820,height:690});
    await page.click('#scout-voice-launch');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    await green();
    await type('Show me the screen for my emails.');
    await pane('Mail').locator('.mailbox-row').first().waitFor();
    await caption('Here’s your inbox.');
    await shot('light-window');
    await choose('Miniplayer');
    await frame('Mail').waitFor();
    await shot('light-mini');
    await voice('Add Calendar in split screen');
    await frame('Calendar').waitFor();
    await choose('Minimize');
    await page.setViewportSize({width:1440,height:900});
    await marker.hover();
    await marker.locator('..').locator('.tab-dismiss').click();
    await call.waitFor({state:'hidden'});
    await marker.waitFor({state:'detached'});
    await page.click('#scout-voice-launch');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    assert.equal(await call.locator('iframe[data-scout-view]').count(),0);
    await green();
    await call.locator('.end-voice').click();
    assert.equal(await marker.count(),0);
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS spoken and typed first-turn Mail, all four modes, tab isolation, restoration, green dot, compound search and hangup');
  }catch(error){
    if(page){
      console.error(await page.evaluate(()=>[document.querySelector('.voice-caption')?.textContent,...[...document.querySelectorAll('.scout-live iframe')].map(f=>[f.dataset.scoutView,f.hidden,f.contentDocument?.body?.innerText.slice(0,72)])]).catch(()=>null));
      await shot('failure').catch(()=>{});
    }
    throw error;
  }finally{await browser?.close();preview.kill();}
}
test().catch(error=>{console.error(error);process.exitCode=1;});

const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const {join}=require('node:path');

async function checkCallHistory({page,call,green,marker,choose,shot,type,pane}){
  await page.goto(new URL('/chat/new',page.url()).href,{waitUntil:'domcontentloaded'});
  await page.getByText('Preview fullscreen Mail').evaluate(b=>b.remove());
  await page.evaluate(()=>{
    document.querySelector('#scout-voice header button[style]')?.remove();
    setWorkspacePreference('assistantContext','workspace');
    setWorkspacePreference('assistantActions','true');
  });
  const arrows=page.locator('.global-tab-bar .home-tab-navigation');
  const back=arrows.locator('[aria-label=Back]');
  const forward=arrows.locator('[aria-label=Forward]');
  const start=async()=>{
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[open][data-view=Window][data-state=Listening]').waitFor();
    await green();
  };
  const stop=async()=>{
    await call.locator('.end-voice').click();
    await call.waitFor({state:'hidden'});
    await marker.waitFor({state:'detached'});
  };
  await start();
  assert.ok(await back.isDisabled());
  const box=await back.boundingBox();
  await page.mouse.click(box.x+box.width/2,box.y+box.height/2);
  assert.equal(await call.getAttribute('data-view'),'Window');
  await green();
  await shot('history-empty');
  await stop();

  const urls={Chat:page.url()};
  for(const name of ['Calendar','Mail','Meetings']){
    await page.locator('.preview-rail [data-group="'+name+'"]').click();
    await page.waitForURL(u=>u.pathname.split('/')[1]===name.toLowerCase());
    urls[name]=page.url();
  }
  await start();
  await type('Show Mail, Calendar, Bots and Tasks in four screens');
  const apps=['Mail','Calendar','Bots','Tasks'];
  await Promise.all(apps.map(name=>pane(name).locator('body.scout-pane main').waitFor()));
  await pane('Mail').locator('.mailbox-row').first().waitFor();
  // Keep references to the actual documents so a reload can't pass as a retained pane.
  const documents=await call.evaluateHandle(d=>[...d.querySelectorAll('iframe[data-scout-view]:not([hidden])')].map(f=>f.contentDocument));
  await shot('history-before');
  const step=async(button,name,mode)=>{
    await button.click();
    await page.waitForURL(urls[name]);
    await page.locator('#scout-voice[open][data-view="'+mode+'"]').waitFor();
    await marker.getByText(name==='Mail'?/^(Mail|All inboxes)$/:name,{exact:true}).waitFor();
    assert.equal(await marker.getAttribute('data-calls-page'),null);
    assert.notEqual(await marker.getAttribute('aria-label'),'Calls');
    await green();
    assert.equal(await documents.evaluate(docs=>docs.length===4 && docs.every(d=>d.defaultView?.frameElement?.contentDocument===d)),true);
    assert.notEqual(await call.getAttribute('data-state'),'Call paused');
    await page.mouse.move(800,24);
    if(button===back)await shot('history-'+name+'-'+mode);
  };
  await step(back,'Mail','Miniplayer');
  const mini=await call.boundingBox();
  await step(back,'Calendar','Miniplayer');
  assert.deepEqual(await call.boundingBox(),mini);
  await step(forward,'Mail','Miniplayer');
  await choose('Minimize');
  const bar=await call.boundingBox();
  await step(back,'Calendar','Minimize');
  assert.deepEqual(await call.boundingBox(),bar);
  await call.locator('.voice-restore').click();
  await page.locator('#scout-voice[open][data-view=Window]').waitFor();
  await step(back,'Chat','Miniplayer');
  assert.ok(await back.isDisabled());
  await stop();
  await shot('history-ended');
  console.log('PASS Back disabled with no history, one page per step, live tab titles, four retained panes, compact modes and hangup');
}

async function compactPlayer({page,call,choose,type,shot,pane}){
  await page.goto(new URL('/home',page.url()).href,{waitUntil:'domcontentloaded'});
  await page.getByText('Preview fullscreen Mail').waitFor();
  await page.evaluate(()=>{
    document.querySelector('#scout-voice header button[style]')?.remove();
    setWorkspacePreference('assistantContext','workspace');
    setWorkspacePreference('assistantActions','true');
  });
  await page.getByText('Preview fullscreen Mail').evaluate(b=>b.remove());
  await page.click('#scout-voice-launch');
  await page.click('#scout-call-start');
  await page.locator('#scout-voice[data-state=Listening]').waitFor();
  await choose('Miniplayer');
  const bounds=()=>call.boundingBox();
  const initial=await bounds();
  assert.deepEqual(initial,{x:1064,y:656,width:360,height:228});
  const waveform=await page.evaluate(()=>outlineIcon('callScout').querySelector('path').getAttribute('d'));
  const restore=call.getByRole('button',{name:'Restore Scout window'});
  assert.equal(await restore.locator('svg path').getAttribute('d'),waveform);
  assert.ok(await call.locator('.voice-glow').isVisible());
  const drag=async(x,y,handle=130)=>{
    const box=await bounds();
    await page.mouse.move(box.x+handle,box.y+18);
    await page.mouse.down();
    await page.mouse.move(x+handle,y+18,{steps:9});
    await page.waitForFunction(()=>document.querySelector('#scout-voice').style.transform);
    const moving=await bounds();
    await page.mouse.up();
    const dropped=await bounds();
    assert.deepEqual(dropped,moving,'no jump on release');
    assert.equal(await call.evaluate(d=>d.style.transform),'');
    assert.equal(dropped.x,x);
    assert.equal(dropped.y,y);
  };
  const capture=async(name)=>{
    await page.mouse.move(6,6);
    await shot(name);
    if(process.env.SCOUT_PROOF)await call.screenshot({path:join(process.env.SCOUT_PROOF,name+'-detail.png')});
  };
  const menu=async()=>{
    const visible=async selector=>{
      const b=await call.locator(selector).boundingBox(),v=page.viewportSize();
      assert.ok(b.x>=0 && b.y>=0 && b.x+b.width<=v.width && b.y+b.height<=v.height,selector+' within screen '+JSON.stringify(b));
    };
    await call.locator('.voice-options').click();
    await visible('#voice-views');
    await call.getByRole('button',{name:'Manage views',exact:true}).click();
    await visible('.live-picker');
    await call.getByRole('button',{name:'Close Manage views'}).click();
  };
  await drag(90,84);
  await menu();
  const apps=['Mail','Calendar','Tasks','Bots'];
  const selectors=['.mailbox-row','.calendar-controls','.preview-task-row','.agents-open'];
  for(let i=0;i<apps.length;i++){
    await type(i?'Add '+apps[i]+' in split screen':'Show my inbox');
    await pane(apps[i]).locator(selectors[i]).first().waitFor();
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await page.waitForFunction(({theme,count})=>{
        const panes=[...document.querySelectorAll('.scout-live iframe:not([hidden])')];
        return panes.length===count && panes.every(f=>f.contentDocument?.documentElement.dataset.theme===theme);
      },{theme,count:i+1});
      await page.waitForTimeout(350);
      assert.deepEqual(await bounds(),{...initial,x:90,y:84});
      await capture(theme+'-mini-'+(i+1));
    }
  }
  await drag(952,542);
  await capture('light-moved');
  await call.locator('.voice-key').click();
  await call.locator('form input').fill('Show only Calendar');
  assert.deepEqual(await bounds(),{...initial,x:952,y:542});
  await call.locator('.voice-key').click();
  await choose('Minimize');
  assert.deepEqual(await bounds(),{x:952,y:542,width:360,height:40});
  assert.equal(await restore.locator('svg path').getAttribute('d'),waveform);
  assert.ok(await call.locator('.voice-glow').isHidden());
  await drag(36,30);
  await menu();
  await capture('light-minimized');
  await page.evaluate(()=>synchronousTheme.set('dark'));
  await drag(760,140,20);
  await capture('dark-minimized');
  await choose('Miniplayer');
  assert.deepEqual(await bounds(),{...initial,x:760,y:140});
  await capture('dark-moved');
  await page.setViewportSize({width:390,height:640});
  assert.deepEqual(await bounds(),{x:100,y:140,width:280,height:188});
  await drag(10,10);
  await menu();
  await capture('phone');
  const touch=await page.context().newCDPSession(page);
  const send=(type,...touchPoints)=>touch.send('Input.dispatchTouchEvent',{type,touchPoints});
  await send('touchStart',{x:140,y:28});
  await send('touchMove',{x:180,y:318});
  await send('touchEnd');
  await page.waitForFunction(()=>document.querySelector('#scout-voice').getBoundingClientRect().y===300);
  assert.deepEqual(await bounds(),{x:50,y:300,width:280,height:188});
  await touch.detach();
  await drag(10,10);
  await call.locator('.voice-restore').click();
  // Restore to the same Window bounds as Meetings, leaving the rail and tabs usable.
  assert.equal(await call.getAttribute('data-view'),'Window');
  assert.deepEqual(await bounds(),{x:48,y:60,width:342,height:580});
  await choose('Miniplayer');
  assert.deepEqual(await bounds(),{x:10,y:10,width:280,height:188});
  await call.locator('.end-voice').click();
  await call.waitFor({state:'hidden'});
  console.log('PASS fixed footprint, 1–4 live panes, both themes, drag/drop in both modes, menus, resize and restore');
}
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
    page.setDefaultTimeout(60000);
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
    const parent=page.url();
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    assert.equal(page.url(),new URL('/call',url).href);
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
      // The tab strip can rebuild between resolving a locator and measuring it.
      const style=await page.evaluate(()=>{
        const n=document.querySelector('[data-live-scout-tab] .workspace-tab-icon');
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
    await call.locator('.voice-back').click();
    await page.waitForFunction(()=>!document.fullscreenElement && document.querySelector('#scout-voice[open]')?.dataset.view==='Miniplayer');
    await green();
    await frame('Mail').waitFor();
    assert.equal((await call.boundingBox()).width,360);
    assert.equal((await call.boundingBox()).height,228);
    assert.equal(await call.locator('iframe[data-scout-view]:visible').count(),4);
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
    const originalUrl=page.url();
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    await green();
    await type('Show me the screen for my emails.');
    await pane('Mail').locator('.mailbox-row').first().waitFor();
    await caption('Here’s your inbox.');
    await shot('light-window');
    assert.equal(page.url(),new URL('/call',url).href);
    await call.locator('.voice-back').click();
    await page.locator('#scout-voice[open][data-view=Miniplayer]').waitFor();
    assert.equal(page.url(),originalUrl);
    await green();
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
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    assert.equal(await call.locator('iframe[data-scout-view]').count(),0);
    await green();
    await call.locator('.end-voice').click();
    assert.equal(await marker.count(),0);
    await compactPlayer({page,call,choose,type,shot,pane});
    await page.setViewportSize({width:1440,height:900});
    await checkCallHistory({page,call,green,marker,choose,shot,type,pane});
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

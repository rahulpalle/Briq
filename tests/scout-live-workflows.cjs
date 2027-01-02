const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {spawn}=require('node:child_process');
const {join}=require('node:path');
async function test(exercise){
  const preview=spawn(process.execPath,['tests/scout-live-mail-preview.mjs'],{
    stdio:['ignore','pipe','inherit'],env:{...process.env,PREVIEW_PORT:0}
  });
  const errors=[],writes=[];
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
      if(u.pathname==='/api/collab' && u.searchParams.get('action')==='inbox' && req.method()==='GET'){
        return route.fulfill({json:{rooms:[{id:'launch',name:'Launch team',last:'Review is ready',updated:Date.now()}]}});
      }
      if(u.pathname==='/api/scout-voice'){
        const payload=req.postDataJSON();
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
    const workspace=page.url();
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    await call.locator('.voice-full').click();
    await page.locator('#scout-voice[data-view=Fullscreen]').waitFor();
    const parent=page.url();
    assert.equal(parent,new URL('/call',workspace).href);
    const type=text=>call.evaluate((d,value)=>{
      const form=d.querySelector('footer form');form.querySelector('input').value=value;form.requestSubmit();
    },text);
    const voice=async text=>{
      utterance=text;
      await page.evaluate(()=>{clip('start');clip('end');});
      await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.state!=='Transcribing');
    };
    const frame=name=>call.locator('iframe[data-scout-view="'+name+'"]');
    const once=async(text,expected,byVoice=false)=>{
      await (byVoice?voice:type)(text);
      await call.locator('.voice-caption').filter({hasText:expected}).waitFor();
    };
    const shown=()=>call.locator('iframe[data-scout-view]:visible').evaluateAll(nodes=>
      nodes.sort((a,b)=>a.style.order-b.style.order).map(n=>n.dataset.scoutView));
    const show=async(names)=>{
      await type('Show '+names.join(' and '));
      await Promise.all(names.map(name=>pane(name).locator('body.scout-pane main').waitFor()));
      assert.deepEqual(await shown(),names);
    };
    async function verifyHeaders(theme,names){
      await page.evaluate(t=>synchronousTheme.set(t),theme);
      await Promise.all(names.map(name=>pane(name).locator('html[data-theme='+theme+'] main :is(.pane-head,.pane-strip):visible').first().waitFor()));
      const headers=await call.locator('iframe:visible').evaluateAll(frames=>frames.map(f=>{
        const bar=[...f.contentDocument.querySelectorAll('main .pane-head,main .pane-strip')].find(el=>el.offsetHeight);
        const r=bar.getBoundingClientRect(),style=getComputedStyle(bar);
        const buttons=[...bar.querySelectorAll('button')].filter(n=>n.offsetHeight && !n.closest('[popover]') && n.checkVisibility());
        const pills=[...bar.querySelectorAll('.pane-location,.calendar-controls,.messages-new,.crm-create,.mail-toolbar-menu-trigger')]
          .filter(n=>n.offsetHeight && n.checkVisibility()).map(n=>getComputedStyle(n).backgroundColor);
        return {name:f.dataset.scoutView,pills,fill:style.backgroundColor,border:style.borderBottomWidth,height:r.height,
          flush:Math.abs(r.x)<1 && r.top===0 && Math.abs(r.width-f.clientWidth)<1 && bar.scrollWidth<=f.clientWidth+1,
          fit:buttons.every(n=>{const b=n.getBoundingClientRect();return b.x>=-1 && b.right<=f.clientWidth+1 && b.y>=-1 && b.bottom<=r.bottom+1;})};
      }));
      assert.equal(headers.length,names.length);
      for(const head of headers){
        assert.equal(head.fill,theme==='light'?'rgb(237, 237, 239)':'rgb(23, 23, 23)',head.name);
        if(theme==='light')for(const fill of head.pills)assert.equal(fill,'rgb(226, 226, 229)',head.name);
        assert.equal(head.border,'1px',head.name);
        assert.equal(head.height,headers[0].height,head.name);
        assert.ok(head.flush && head.fit,JSON.stringify(head));
      }
    }
    if(exercise){
      await exercise({page,call,type,voice,pane,shot,show,shown,verifyHeaders});
      assert.equal(page.url(),await page.locator('.scout-call-page').count()?parent:workspace);
      assert.deepEqual(errors,[]);
      assert.deepEqual(writes,[]);
      return;
    }
    const grid=['Mail','Calendar','Bots','Tasks'];
    await page.setViewportSize({width:1280,height:720});
    await voice('Show four views.');
    await Promise.all(grid.map(name=>pane(name).locator('.pane-head').waitFor()));
    assert.deepEqual(await shown(),grid);
    await page.setViewportSize({width:1050,height:820});
    await type('Show only Calendar');
    assert.deepEqual(await shown(),['Calendar']);
    await voice('Show Mail, Calendar, Bots, and Tasks together.');
    await pane('Mail').locator('.mailbox-row').first().waitFor();
    await pane('Tasks').locator('.preview-task-row').first().waitFor();
    await pane('Calendar').locator('.fc-list-event').first().waitFor();
    await pane('Bots').locator('.agents-open').first().waitFor();
    const agenda=pane('Calendar');
    const weekStrip=agenda.getByRole('group',{name:'Agenda dates'});
    await weekStrip.waitFor();
    assert.equal(await weekStrip.getByRole('button').count(),7);
    const today=weekStrip.locator('[aria-current=date]');
    const date=await today.getAttribute('data-date');
    assert.equal(await today.getAttribute('aria-pressed'),'true');
    const other=weekStrip.locator('button[aria-pressed=false]').first();
    const target=await other.getAttribute('data-date');
    await other.click();
    await weekStrip.locator('[data-date="'+target+'"][aria-pressed=true]').waitFor();
    assert.equal(await frame('Calendar').evaluate(f=>f.contentDocument.querySelector('.calendar-period time').dateTime),target);
    await today.click();
    await agenda.locator('.fc-list-day.scout-focus-day[data-date="'+date+'"]').waitFor({state:'attached'});
    const times=agenda.locator('.fc-list-event:not([data-scout-date]) .fc-list-event-time');
    assert.equal(await times.count(),4);
    assert.ok(await times.evaluateAll(nodes=>nodes.every(el=>{
      const r=el.getBoundingClientRect();
      return r.width>30 && r.right<=el.ownerDocument.documentElement.clientWidth && el.scrollWidth<=el.clientWidth+1;
    })), 'Agenda times must fit inside the card');
    console.log('PASS week selection, returning to today and full event time labels');
    await once('Search bots for research','Search applied in Bots');
    assert.deepEqual(await shown(),grid);
    await once('Highlight the first one in the bottom right','Check revised mobile screens');
    await voice('Open the second one in the top left');
    await pane('Mail').locator('.comm-reader-actions h1').filter({hasText:'Design review'}).waitFor();
    await type('Open the first event on my calendar');
    const event=pane('Calendar').locator('dialog[open]');
    await event.filter({hasText:'Product sync'}).waitFor();
    await event.evaluate(d=>d.close());
    await voice('Open the task called Prepare weekly update');
    await pane('Tasks').locator('.task-detail-heading-title').filter({hasText:'Prepare weekly update'}).waitFor();
    await type('Open the Research analyst bot');
    await page.waitForFunction(()=>document.querySelector('iframe[data-scout-view=Bots]').contentDocument.URL.endsWith('/general-research'));
    assert.deepEqual(await shown(),grid);
    await type('Close all views');
    assert.deepEqual(await shown(),[]);
    console.log('PASS voice grid, positional commands, native Mail, Calendar, Tasks and bot detail');
    await show(['Mail','Calendar']);
    await voice('Add Bots alongside them.');
    await pane('Bots').locator('.agents-page').waitFor();
    assert.deepEqual(await shown(),['Mail','Calendar','Bots']);
    await type('Add Tasks next to both of them');
    assert.deepEqual(await shown(),grid);
    await once('Add CRM beside the existing panes','Up to four views');
    assert.deepEqual(await shown(),grid);
    // Give the native Chats page real records to distinguish it from a
    // blank new conversation, including after it changes position.
    await page.evaluate(()=>{
      const key='synchronous.files',seed=JSON.parse(localStorage.getItem(key));
      for(const [name,text] of [['Weekly planning','Summarize the project timeline.'],['Design review','Review the new screens.']]){
        seed.push({type:'Chat',id:crypto.randomUUID(),name,assistantChat:true,updated:Date.now(),parent:null,
          content:[{role:'user',text,id:crypto.randomUUID()}]});
      }
      localStorage.setItem(key,JSON.stringify(seed));
    });
    await type('Show the Home hub and Chats');
    const hub=pane('Home'),chats=pane('Chats');
    await hub.locator('.workspace-hub .hub-grid .hub-title').first().waitFor();
    await chats.locator('main #file-section').waitFor();
    assert.deepEqual(await shown(),['Home','Chats']);
    const checkHub=async()=>{
      await hub.locator('.hub-head.pane-head').waitFor();
      await chats.locator('#file-section .space-file-name').filter({hasText:'Weekly planning'}).first().waitFor();
      assert.ok(await chats.locator('#file-section .space-file-name').filter({hasText:'Design review'}).count());
      assert.ok(await hub.locator('.hub-card .hub-title:visible').count()>1);
      assert.equal(await hub.locator('.scout-home-title:visible,#file-section:visible').count(),0);
      assert.equal(await chats.locator('.workspace-hub:visible,.scout-home-title:visible').count(),0);
      assert.equal(await frame('Chats').evaluate(f=>f.contentWindow.location.pathname),'/chats');
      assert.equal(await frame('Home').evaluate(f=>f.contentWindow.location.pathname),'/home');
      assert.equal(page.url(),parent);
    };
    await checkHub();
    await verifyHeaders('dark',['Home','Chats']);
    await shot('home-chats-dark');
    await type('Show only Chats');
    assert.deepEqual(await shown(),['Chats']);
    await type('Add Home beside it');
    await hub.locator('.hub-grid .hub-title').first().waitFor();
    assert.deepEqual(await shown(),['Chats','Home']);
    await page.setViewportSize({width:880,height:780});
    await verifyHeaders('light',['Chats','Home']);
    await checkHub();
    await shot('home-chats-light');
    await type('Show only Home');
    assert.deepEqual(await shown(),['Home']);
    await page.setViewportSize({width:1350,height:920});
    await verifyHeaders('dark',['Home']);
    await shot('home-hub-dark');
    await type('Close all views');
    assert.deepEqual(await shown(),[]);
    console.log('PASS additive plural requests, native Home widgets and independent chat list in both themes');
    const names=await page.evaluate(()=>scoutLiveViews.names);
    assert.equal(names.length,33);
    assert.ok(names.includes('Calls'));
    assert.deepEqual(await page.evaluate(()=>scoutLiveViews.params('Calls')),{view:'CRM',crmKind:'call'});
    for(let i=0;i<names.length;i+=4){
      await show(names.slice(i,i+4));
      await page.waitForFunction(()=>[...document.querySelectorAll('.scout-live iframe:not([hidden])')].every(f=>
        f.contentDocument?.readyState==='complete' && f.contentWindow.tabNavigationController && f.contentDocument.body.innerText.trim()));
      assert.equal(page.url(),parent);
      await page.setViewportSize({width:880,height:780});
      await verifyHeaders('light',names.slice(i,i+4));
      await page.setViewportSize({width:1440,height:900});
      await verifyHeaders('dark',names.slice(i,i+4));
    }
    console.log("PASS 33 native destinations with full-width toolbars in both themes");
    await show(['Mail','CRM','Calendar','Tasks']);
    await pane('CRM').locator('.crm-entry').first().waitFor();
    await once('Search CRM for Noah','Search applied in CRM',true);
    await pane('CRM').locator('.scout-pointed.crm-entry').filter({hasText:'Noah Park'}).waitFor();
    await call.locator('.scout-pointer:visible').waitFor();
    await shot('workflow-four');
    await type('Scroll Mail to the bottom');
    await page.waitForFunction(()=>{
      const doc=document.querySelector('iframe[data-scout-view=Mail]').contentDocument;
      const area=doc.querySelector('.scout-pointed');
      return area && area.scrollTop>0 && Math.abs(area.scrollHeight-area.scrollTop-area.clientHeight)<2;
    });
    await type('Scroll Mail to the top');
    await page.waitForFunction(()=>document.querySelector('iframe[data-scout-view=Mail]').contentDocument.querySelector('.scout-pointed')?.scrollTop===0);
    await once('Read the visible results in CRM','Noah Park');
    await type('Open that one');
    await pane('CRM').locator('.crm-detail').filter({hasText:'Noah Park'}).waitFor();
    await once('Show deals in CRM','CRM · Deals');
    await once('Show people in CRM','CRM · People');
    await once('Show next week in calendar','Calendar · 20');
    const week=await frame('Calendar').evaluate(f=>f.contentDocument.URL);
    await once('Show previous week in calendar','Calendar · 20');
    assert.notEqual(await frame('Calendar').evaluate(f=>f.contentDocument.URL),week);
    await once('Show calendar month view','Calendar · Month');
    await weekStrip.waitFor({state:'hidden'});
    await once('Show calendar agenda view','Calendar · Agenda');
    await weekStrip.waitFor();
    await once('Go to 2027-02-30 in Calendar','couldn’t verify that date');
    await once('Go to today in calendar','Calendar · 20');
    await once('Search calendar for Product','Search applied in Calendar');
    await type('Open first event');
    const popup=pane('Calendar').locator('dialog[open]');
    await popup.waitFor();
    await once('Show next week in Calendar','Finish the open dialog');
    assert.equal(await popup.count(),1);
    await popup.evaluate(d=>d.close());
    await once('Try again','Calendar · 20');
    assert.equal(await frame('Calendar').evaluate(f=>f.contentDocument.URL),week);
    console.log('PASS CRM selection, Calendar dates, blocked navigation and safe retry');
    await once('Show active tasks','Tasks · Active');
    await once('Show all tasks','Tasks · All');
    await once('Highlight the second task','Review the launch checklist');
    await once('Select the next one','Share notes with Noah');
    await once('Select the previous one','Review the launch checklist');
    await once('Highlight the ninth task','can’t find that result');
    await once('Search tasks for weekly','Search applied in Tasks');
    await type('Move this to the left');
    assert.deepEqual(await shown(),['Tasks','Mail','CRM','Calendar']);
    await call.locator('.voice-back').click();
    await call.locator('.voice-restore').waitFor();
    assert.equal(await call.getAttribute('data-view'),'Miniplayer');
    assert.deepEqual(await shown(),['Tasks','Mail','CRM','Calendar']);
    await call.locator('.voice-restore').click();
    await call.locator('.voice-full').click();
    await frame('Tasks').waitFor();
    assert.equal(await pane('Tasks').locator('[placeholder="Search tasks"]').inputValue(),'weekly');
    await type('Open that one');
    await pane('Tasks').locator('.task-detail-heading-title').filter({hasText:'Prepare weekly update'}).waitFor();
    console.log('PASS relative navigation, visible filters, pane ordering and resume');
    await show(['Bots','Skills']);
    await once('Search bots for research','Search applied in Bots');
    await type('Open that one');
    await page.waitForFunction(()=>document.querySelector('iframe[data-scout-view=Bots]').contentDocument.URL.endsWith('/general-research'));
    await once('Search skills for meeting','Search applied in Skills');
    await once('Select the first skill','Meeting notes');
    await show(['Files','Docs']);
    await once('Search files for product','Found Product launch');
    await type('Open first folder');
    await page.waitForFunction(()=>document.querySelector('iframe[data-scout-view=Files]').contentDocument.URL.endsWith('/project'));
    await show(['Plugins','Tasks']);
    await once('Search plugins for Gmail','Search applied in Plugins');
    await once('Open Tasks then search for weekly then highlight the first result','Prepare weekly update');
    await type('Open CRM then search for Noah then open the first result');
    await pane('CRM').locator('.crm-detail').filter({hasText:'Noah Park'}).waitFor();
    await page.evaluate(()=>synchronousTheme.set('light'));
    await show(['CRM','Tasks','Bots','Calendar']);
    await pane('Tasks').locator('html[data-theme=light]').waitFor();
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>document.querySelectorAll('.scout-live iframe:not([hidden])').length<3);
    await once('Show calendar month view','Calendar · Month');
    assert.ok((await shown()).includes('Calendar'));
    await once('Search bots for research','Search applied in Bots');
    assert.ok((await shown()).includes('Bots'));
    await shot('workflow-small');
    console.log('PASS native Bots, Skills, Files, Plugins, chained operations, mobile promotion');
    await page.setViewportSize({width:1440,height:900});
    await show(['Tasks','Calendar']);
    await once('Clear search in Tasks','Cleared search in Tasks');
    await page.emulateMedia({reducedMotion:'no-preference'});
    await type('Search tasks for never-type-this');
    await pane('Tasks').locator('input.scout-pointed').waitFor();
    const bounds=await frame('Tasks').boundingBox();
    await page.mouse.move(bounds.x+70,bounds.y+150);
    await page.mouse.wheel(0,30);
    await call.locator('.scout-pointer').waitFor({state:'hidden'});
    await page.waitForTimeout(750);
    assert.equal(await pane('Tasks').locator('[placeholder="Search tasks"]').inputValue(),'');
    await type('Search tasks for launch');
    await pane('Tasks').locator('input.scout-pointed').waitFor();
    await type('Stop moving');
    await page.waitForTimeout(750);
    assert.equal(await pane('Tasks').locator('[placeholder="Search tasks"]').inputValue(),'');
    await page.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    await frame('Tasks').waitFor({state:'detached'});
    await once('Open calendar','Entire workspace and current page');
    assert.deepEqual(await shown(),[]);
    await call.locator('.end-voice').click();
    assert.equal(page.url(),workspace);
    assert.deepEqual(errors,[]);
    assert.deepEqual(writes,[]);
    console.log('PASS user takeover, stop, revoked access, no account writes or page errors');
  }catch(error){
    if(page){
      console.error(await page.evaluate(()=>[document.querySelector('.voice-caption')?.textContent,...[...document.querySelectorAll('.scout-live iframe')].map(f=>[f.dataset.scoutView,f.hidden,f.contentDocument?.body?.innerText.slice(0,72)])]).catch(()=>null));
      await shot('failure').catch(()=>{});
    }
    throw error;
  }finally{await browser?.close();preview.kill();}
}
module.exports=test;
if(require.main===module)test().catch(error=>{console.error(error);process.exitCode=1;});

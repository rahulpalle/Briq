const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',timeout:120000,args:['--mute-audio']});
    const page=await browser.newPage({viewport:{width:1280,height:800}});
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});
    await page.route('https://**/*',r=>r.abort());
    await page.addInitScript(()=>{
      window.scoutVoiceEnabled=true;
      window.micRequests=0;
      Object.defineProperty(navigator,'share',{value:async data=>{window.shared=data}});
      Object.defineProperty(navigator,'clipboard',{value:{writeText:async value=>{window.copied=value}}});
      navigator.mediaDevices.getUserMedia=async()=>{
        window.micRequests++;
        return new AudioContext().createMediaStreamDestination().stream;
      };
    });
    page.setDefaultTimeout(90000);
    const url='http://127.0.0.1:'+server.address().port;
    await page.goto(url+'/meetings',{waitUntil:'domcontentloaded'});
    const shortcut=page.locator('#scout-voice-launch'),start=page.locator('#scout-call-start');
    const original=page.url();
    const idleHome=async()=>{
      await start.waitFor();
      assert.equal(page.url(),url+'/call');
      assert.equal(await page.locator('.scout-call-page [aria-label^="Back"]').count(),0);
      assert.equal(await page.locator('.global-tab-bar .home-tab-navigation [aria-label="Back"]').count(),1);
    };
    const sidebar=page.locator('.preview-context');
    const item=name=>sidebar.locator('[aria-label="'+name+'"]').first();
    const call=page.locator('#scout-voice');
    const shot=async name=>{
      if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+name+'.png',animations:'disabled'});
    };
    const layout=async(width,height,mode)=>{
      await page.setViewportSize({width,height});
      await page.evaluate(t=>synchronousTheme.set(t),mode);
      await page.waitForTimeout(350);
    };
    await shortcut.waitFor();
    const waveform=await page.evaluate(()=>outlineIcon('callScout').querySelector('path').getAttribute('d'));
    const icon=control=>control.locator('svg path').first().getAttribute('d');
    assert.equal(await icon(shortcut),waveform);
    assert.notEqual(await icon(page.locator('.preview-rail [data-group="Meetings"]')),waveform);
    assert.equal(await shortcut.getAttribute('aria-label'),'Call');
    for(const [width,height,theme] of [[1280,800,'light'],[1280,800,'dark'],[390,844,'dark']]){
      await layout(width,height,theme);
      await shortcut.click();await start.waitFor();
      assert.equal(await icon(shortcut),waveform);
      const heading=page.getByRole('heading',{name:'Calls',level:1,exact:true});
      assert.equal(await heading.innerText(),'');
      assert.equal(await icon(heading),waveform);
      assert.equal(await heading.locator('svg').evaluate(el=>el.getBoundingClientRect().width),64);
      assert.equal(await start.innerText(),'Call Scout');
      assert.equal(await page.locator('.calls-tab-wave path').first().getAttribute('d'),waveform);
      assert.equal(await page.locator('#scout-voice[open]').count(),0);
      assert.equal(await page.evaluate(()=>window.micRequests),0);
      assert.equal(await shortcut.getAttribute('aria-current'),'page');
      const suffix=(width<760?'mobile-':'')+theme;
      await page.mouse.move(720,220);
      await page.waitForTimeout(350);
      await shot('Calls-'+suffix);
      if(width<760)await page.locator('.global-tab-bar>.preview-sections').click();
      await sidebar.getByRole('heading',{name:'Calls',exact:true}).waitFor();
      await item('Pinned').waitFor();
      await idleHome();
      assert.equal(await item('Brief').getAttribute('aria-current'),'page');
      assert.equal(await icon(item('Brief')),waveform);
      const labels=await sidebar.locator('.context-item-label:visible').allTextContents();
      assert.deepEqual(labels.slice(0,2),['Brief','Pinned']);
      if(width>=760 && process.env.SHOTS){
        const box=await sidebar.boundingBox();
        await page.screenshot({path:process.env.SHOTS+'/Calls-sidebar-'+theme+'.png',
          clip:{x:0,y:0,width:Math.ceil(box.x+box.width),height:height},animations:'disabled'});
      }
      await item('New').click();await item('Call').waitFor();
      await shot('New-'+suffix);
      await item('New').click();
      await item('Recents').click();
      await page.getByText('No recent calls',{exact:true}).waitFor();
      await page.locator('.scout-call-page [aria-label="Back to Calls"]').click();
      await idleHome();
      if(width<760)await page.locator('.global-tab-bar>.preview-sections').click();
      await item('Pinned').click();
      await page.getByText('No pinned calls',{exact:true}).waitFor();
      if(width<760)await page.locator('.global-tab-bar>.preview-sections').click();
      await item('Brief').click();
      await idleHome();
      assert.equal(await page.evaluate(()=>window.micRequests),0);
      await page.keyboard.press('Escape');
      assert.equal(page.url(),original);
      assert.equal(await start.count(),0);
      console.log('PASS',theme,'Brief, detail navigation and idle home without microphone');
    }
    await layout(1280,800,'dark');
    // Give each top tab a different Calls section. Switching tabs must neither
    // reveal its underlying app nor reset the other tab to Brief.
    const bar=page.locator('.global-tab-bar');
    const first=bar.locator('[data-workspace-selected]:visible').first();
    const originalTab=await first.elementHandle();
    await page.evaluate(()=>{openSavedWorkspacePage({params:'view=Tasks'});});
    const second=bar.locator('.launcher-tab[title="Tasks"]');
    await second.waitFor();
    await shortcut.click();
    await item('Recents').click();
    await originalTab.click();
    assert.equal(await second.getAttribute('aria-label'),'Calls');
    assert.equal(await page.locator('.scout-call-page').count(),0);
    assert.equal(page.url(),original);
    await shortcut.click();
    await item('Pinned').click();
    for(const [tab,section] of [[second,'Recents'],[second,'Recents'],[originalTab,'Pinned']]){
      await tab.click();
      await page.locator('.scout-call-page').getByRole('heading',{name:section,exact:true}).waitFor();
      assert.equal(await page.title(),'Calls — Briq');
      assert.equal(page.url(),url+'/call');
      assert.equal(await first.getAttribute('aria-label'),'Calls');
      assert.equal(await item(section).getAttribute('aria-current'),'page');
      assert.equal(await bar.locator('[data-calls-page]').count(),2);
    }
    await second.locator('..').locator('.tab-dismiss').click();
    assert.equal(await bar.locator('[data-calls-page]').count(),1);
    assert.equal(await item('Pinned').getAttribute('aria-current'),'page');
    await page.keyboard.press('Escape');
    assert.equal(await bar.locator('[data-calls-page]').count(),0);
    assert.equal(await page.evaluate(()=>window.micRequests),0);
    console.log('PASS Calls section, heading and tab label survive top-tab switches and background close');
    const more=page.locator('.preview-rail [data-group="More"]');
    const flyout=page.locator('#rail-flyout');
    const setShortcut=async enabled=>{
      await more.click();
      await flyout.getByRole('button',{name:'Customize sidebar',exact:true}).click();
      const dialog=page.locator('dialog.sidebar-customizer');
      assert.equal(await icon(dialog.locator('[data-app="ScoutCall"] label')),waveform);
      if(!enabled)await shot('Customize-Calls');
      await dialog.getByRole('checkbox',{name:'Calls',exact:true}).setChecked(enabled);
      await dialog.getByRole('button',{name:'Close sidebar customizer'}).click();
    };
    await setShortcut(false);
    assert(!await shortcut.isVisible());
    await more.click();
    const moreCalls=flyout.getByRole('button',{name:'Calls',exact:true});
    assert.equal(await icon(moreCalls),waveform);
    await shot('More-Calls');
    await moreCalls.click();
    await start.waitFor();
    assert.equal(await more.getAttribute('aria-current'),'page');
    assert.equal(await page.evaluate(()=>window.micRequests),0);
    await idleHome();
    await page.keyboard.press('Escape');
    await setShortcut(true);
    await shortcut.waitFor();
    console.log('PASS Calls via More when hidden, and restore');

    await page.evaluate(()=>{
      const chat={...create('Chat','Launch review'),assistantChat:true,starred:true,tabPinned:true,tags:['Planning'],content:[
        {role:'user',id:'prompt',text:'Summarize the launch',scoutCall:true},
        {role:'assistant',id:'reply',replyTo:'prompt',text:'Launch is on Monday.',links:[{id:'document'}]},
        {role:'user',id:'other',text:'Private text chat'}
      ]};
      save([...files,chat,{...create('Doc','Launch brief'),id:'document'},
        {...create('Folder','Archive'),archiveFolder:true,id:'archive'},
        {...chat,id:'old',name:'Older call',parent:'archive'},
        {...chat,id:'trash',name:'Removed call',trash:{root:'trash',at:Date.now()}},
        {...chat,id:'unrelated',name:'Ordinary chat',content:[{role:'user',text:'Call Scout'}]}]);
    });
    await shortcut.click();
    const list=page.locator('.calls-content');
    for(const [section,title] of Object.entries({
      Pinned:'Launch review',Starred:'Launch review',Recents:'Launch review',Archived:'Older call',
      Deleted:'Removed call',Artifacts:'Launch brief',Tags:'Planning',Transcripts:'Launch review'
    })){
      await item(section).click();
      await list.getByText(title,{exact:true}).waitFor();
      assert.equal(await list.locator('.calls-row').count(),1,section);
    }
    await list.getByText('Launch review',{exact:true}).click();
    await list.getByText('Launch is on Monday.',{exact:true}).waitFor();
    assert(!await list.innerText().then(t=>t.includes('Private text chat')));
    await item('New').click();
    await item('Schedule').click();
    const form=page.locator('#file-action-dialog[open] form.calendar-event-form');
    await form.locator('button.primary').click();
    await list.getByText('Call Scout',{exact:true}).waitFor();
    assert.equal(await page.evaluate(()=>window.micRequests),0);
    await shot('Scheduled');
    await page.locator('.scout-call-page [aria-label="Back to Calls"]').click();
    await idleHome();
    await page.keyboard.press('Escape');
    console.log('PASS saved calls, transcripts, artifacts, filters and local calendar schedule');
    await shortcut.click();
    await item('New').click();
    await item('Call').click();
    await page.locator('#scout-voice[open]').waitFor();
    await page.waitForFunction(()=>window.micRequests===1);
    const owner=bar.locator('[data-live-scout-tab][data-calls-page]');
    await page.locator('#assistant-new').click({modifiers:['Shift']});
    await call.waitFor({state:'hidden'});
    assert.equal(await owner.getAttribute('aria-label'),'Calls');
    await owner.click();
    await call.waitFor();
    assert.equal(await call.getAttribute('data-view'),'Window');
    assert.ok(await call.locator('.voice-glow').isVisible());
    assert.equal(await page.evaluate(()=>window.micRequests),1);
    assert.equal(await item('Brief').count(),1);
    await bar.locator('.launcher-tab').locator('..').locator('.tab-dismiss').click();
    console.log('PASS live Calls tab retains its Window and microphone session');
    for(const [width,height,theme] of [[1280,800,'dark'],[1280,800,'light'],[390,844,'light'],[320,640,'dark'],[844,390,'dark']]){
      await layout(width,height,theme);
      const size=await call.evaluate(d=>{
        const stage=document.createElement('div');
        stage.className='meeting-call-stage';
        document.body.append(stage);
        fitMeetingCallStage(stage);
        const bounds=e=>{const {x,y,width,height}=e.getBoundingClientRect();return [x,y,width,height]};
        const actual=bounds(d),meeting=bounds(stage);
        stage.remove();
        return {actual,meeting,mode:d.dataset.view,overflow:d.scrollWidth-d.clientWidth};
      });
      console.log('window',width,theme,size);
      await shot('Window-'+width+'-'+theme);
      assert.equal(size.mode,'Window');
      assert.deepEqual(size.actual,size.meeting);
      assert.equal(size.overflow,0);
    }
    await layout(390,844,'dark');
    const bounds=await call.boundingBox();
    await page.locator('.global-tab-bar>.preview-sections').click();
    await item('Pinned').waitFor();
    await page.waitForTimeout(350);
    assert.deepEqual(await call.boundingBox(),bounds);
    await shot('Window-sidebar');
    await item('Collapse sidebar').click();
    await call.locator('.voice-key').click();
    await call.locator('form input').fill('Draft question');
    await call.locator('.voice-options').click();
    await call.locator('#voice-views').getByText('Miniplayer',{exact:true}).click();
    await call.locator('.voice-restore').click();
    assert.equal(await call.locator('form input').inputValue(),'Draft question');
    await call.locator('.end-voice').click();
    assert.equal(page.url(),original);
    assert.deepEqual(errors,[]);
    console.log('PASS explicit call and hangup');

    await layout(1280,800,'light');
    await page.goto(url+'/chat/new',{waitUntil:'domcontentloaded'});
    const step=name=>bar.locator('.home-tab-navigation [aria-label="'+name+'"]').click();
    const app=async group=>{
      const button=page.locator('.preview-rail [data-group="'+group+'"]');
      if(await button.isVisible())await button.click();
      else {
        await more.click();
        await flyout.getByRole('button',{name:group==='Agents'?'Bots':group,exact:true}).click();
      }
      await page.locator('.scout-call-page').waitFor({state:'detached'});
    };
    const expectCalls=async section=>{
      if(section==='Brief')await idleHome();
      else await page.locator('.scout-call-page').getByRole('heading',{name:section,exact:true}).waitFor();
      assert.equal(page.url(),url+'/call');
      assert.equal(await page.title(),'Calls — Briq');
      assert.equal(await item(section).getAttribute('aria-current'),'page');
      assert.equal(await first.getAttribute('aria-label'),'Calls');
      assert.equal(await page.evaluate(()=>window.micRequests),0);
    };
    await shortcut.click();
    await expectCalls('Brief');
    for(const group of ['Agents','Calendar','Tasks','Mail','Messages','Meetings','Space','Browse','Home']){
      await app(group);
      assert.notEqual(new URL(page.url()).pathname,'/call');
      await step('Back');
      await expectCalls('Brief');
      console.log('PASS Calls →',group,'→ Back');
    }
    await item('Recents').click();
    await app('Agents');
    await page.goBack();
    await expectCalls('Recents');
    await page.goForward();
    assert.equal(await page.title(),'Bots — Briq');
    await step('Back');
    await expectCalls('Recents');
    await item('Pinned').click();
    await step('Forward');
    await step('Back');
    await expectCalls('Pinned');
    console.log('PASS browser and workspace history preserve the selected Calls section');

    await item('Brief').click();
    await start.click({modifiers:['Shift']});
    await page.locator('#scout-voice[open][data-view="Window"]').waitFor();
    await app('Agents');
    await page.waitForURL(url+'/agents');
    assert.equal(await call.getAttribute('data-view'),'Miniplayer');
    assert.equal(await bar.locator('[data-live-scout-tab]:not([data-calls-page])').count(),1);
    await step('Back');
    await expectCalls('Brief');
    assert.equal(await call.getAttribute('data-view'),'Miniplayer');
    assert.equal(await owner.count(),1);
    await start.click();
    await page.locator('#scout-voice[open][data-view="Window"]').waitFor();
    await call.locator('.end-voice').click();
    assert.equal(await page.evaluate(()=>window.micRequests),0);
    console.log('PASS returning to Calls keeps the live player and restores the same session');

    await page.locator('#new').click();
    await page.locator('.creation-categories').getByRole('button',{name:'Call',exact:true}).click();
    await page.locator('.creation-primary').click();
    await page.locator('#creation-options').getByRole('button',{name:'Call',exact:true}).click();
    await idleHome();
    await item('Recents').click();
    await app('Agents');
    await page.waitForURL('**/agents');
    await page.goBack();
    await expectCalls('Recents');
    await page.goForward();
    assert.equal(await page.title(),'Bots — Briq');
    await step('Back');
    await expectCalls('Recents');
    console.log('PASS New → Call → Recents → Bots → Back');

    const reloadCalls=async section=>{
      await page.reload({waitUntil:'domcontentloaded'});
      await expectCalls(section);
      assert.equal(await page.locator('#scout-voice[open]').count(),0);
      assert.equal(await bar.locator('[data-live-scout-tab]').count(),0);
    };
    await reloadCalls('Recents');
    await step('Forward');
    await page.waitForURL('**/agents');
    await page.reload({waitUntil:'domcontentloaded'});
    await sidebar.getByRole('heading',{name:'Bots',exact:true}).waitFor();
    assert.equal(await bar.locator('[data-calls-page]').count(),0);
    await step('Back');
    await expectCalls('Recents');
    await item('Brief').click();
    await reloadCalls('Brief');
    console.log('PASS reloading a new Calls tab keeps Brief, Recents and history without reopening the mic');

    // Reload with two Calls tabs. Each must keep its own section, including
    // when both tabs share /chat/new and the selected one has a voice session.
    const other=bar.locator('[data-workspace-selected]:not([data-calls-page])');
    await bar.locator('[role=tab]:not([data-calls-page])').click();
    await other.waitFor();
    await shortcut.click();
    await item('Pinned').click();
    await reloadCalls('Pinned');
    assert.equal(await bar.locator('[data-calls-page]').count(),2);
    await bar.locator('[data-calls-page]:not([data-workspace-selected])').click();
    await expectCalls('Brief');
    await start.click({modifiers:['Shift']});
    await page.locator('#scout-voice[open][data-view="Window"]').waitFor();
    await reloadCalls('Brief');
    assert.equal(await bar.locator('[data-calls-page]').count(),2);
    await bar.locator('[data-calls-page]:not([data-workspace-selected])').click();
    await expectCalls('Pinned');
    await page.keyboard.press('Escape');
    await page.reload({waitUntil:'domcontentloaded'});
    await sidebar.getByRole('heading',{name:'Chat',exact:true}).waitFor();
    assert.equal(await bar.locator('[data-calls-page]').count(),1);
    assert.equal(await page.locator('.scout-call-page').count(),0);
    console.log('PASS reload keeps independent Calls tabs and respects dismissal and hangup');
    await page.goto(url+'/call',{waitUntil:'domcontentloaded'});
    await expectCalls('Brief');
    assert.equal(await call.isVisible(),false);
    await app('Mail');
    await page.waitForURL(url+'/mail');
    await shortcut.click();
    await item('Scheduled').click();
    await expectCalls('Scheduled');
    await reloadCalls('Scheduled');
    await page.keyboard.press('Escape');
    await page.waitForURL(url+'/mail');
    console.log('PASS direct /call and Calls over Mail keep a clean URL and restore the underlying page');
    for(const path of ['/mail','/chat/new']){
      await page.goto(url+path,{waitUntil:'domcontentloaded'});
      await shortcut.click();
      await expectCalls('Brief');
      const current=bar.locator('[data-calls-page]:visible').first();
      const menu=page.locator('.workspace-tab-context:popover-open');
      const action=name=>menu.getByRole('menuitem',{name,exact:true});
      await current.click({button:'right'});
      await action('Copy').click();
      await action('Copy link').click();
      assert.equal(await page.evaluate(()=>window.copied),url+'/call');
      await current.click({button:'right'});
      await action('Share').click();
      assert.deepEqual(await page.evaluate(()=>window.shared),{title:'Calls',url:url+'/call'});
      await page.evaluate(()=>{window.shared=null});
      await bar.getByRole('button',{name:'Selected tab actions',exact:true}).click();
      await page.locator('.library-popup:popover-open').getByText('Share',{exact:true}).click();
      assert.deepEqual(await page.evaluate(()=>window.shared),{title:'Calls',url:url+'/call'});
      await page.keyboard.press('Escape');
      assert.equal(page.url(),url+path);
    }
    console.log('PASS both Calls menus share only /call without saving an empty chat');
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

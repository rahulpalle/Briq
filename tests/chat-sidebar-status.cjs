const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  let gate=Promise.withResolvers();
  const server=createServer(createWorkspaceHandler({
    models:['claude-sonnet-5-5'],anthropicKey:'fixture',apiKey:'',geminiKey:'',
    queryModel:async()=>{
      await gate.promise;
      return Response.json({content:[{type:'text',text:'The report is ready.'}]});
    }
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:832},deviceScaleFactor:2});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(12000);
    await page.route('https://**/*',r=>r.abort());
    await page.goto(base+'/chat/new',{waitUntil:'domcontentloaded',timeout:40000});
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantModel','claude-sonnet-5-5');
      const samples=[['brief','Morning brief email for the leadership team'],['nvda','Nvidia overview and earnings forecast'],
        ['notes','Team sync notes'],['budget','QuarterlyReview2027FinancialsAndOperationsPlanning']];
      save([...files,...samples.map(([id,name],i)=>({...create('Chat',name,[]),id,assistantChat:true,
        updated:Date.now()-60000*(i+1),content:[{role:'user',id:id+'-question',text:'Review my notes',at:Date.now()-120000}]}))]);
    });
    const recent=page.locator('.preview-context [data-nav-group=Home] .history-disclosure').filter({
      has:page.locator('summary[aria-label=Recents]')});
    const show=async()=>{
      if(!await recent.evaluate(s=>s.open))await recent.locator('summary').click();
      await page.mouse.move(600,400);
    };
    const row=id=>recent.locator('[data-scout-thread='+id+']');
    const status=async(id,value)=>{
      await show();
      await row(id).waitFor();
      assert.equal(await row(id).getAttribute('data-chat-status'),value,id);
    };
    const start=async id=>{
      await page.evaluate(id=>{
        openScoutHome(id);
        window.turn=sendAssistantMessage('Suggest three angles for a short report about small businesses.');
      },id);
      await recent.locator('[data-scout-thread='+id+'][data-chat-status=working]').waitFor({state:'attached'});
    };
    const finish=async()=>{
      gate.resolve();
      await page.evaluate(()=>window.turn);
      gate=Promise.withResolvers();
    };
    await start('nvda');
    await page.evaluate(()=>openScoutHome(null));
    await finish();
    await status('nvda','unread');
    await start('brief');
    await page.evaluate(()=>openScoutHome(null));
    await status('brief','working');
    await status('nvda','unread');
    const checkLayout=async()=>{
      for(const id of ['brief','nvda','budget']){
        const result=await row(id).evaluate(el=>{
          const text=el.querySelector('.context-item-label'),menu=el.querySelector('.file-actions');
          const style=getComputedStyle(text);
          return [text.scrollWidth>text.clientWidth,style.textOverflow,style.whiteSpace,
            menu.getBoundingClientRect().left-text.getBoundingClientRect().right>=4];
        });
        assert.deepEqual(result,[true,'ellipsis','nowrap',true]);
      }
    };
    for(const theme of ['dark','light']){
      await page.evaluate(t=>synchronousTheme.set(t),theme);
      await page.evaluate(()=>document.fonts.ready);
      await page.mouse.move(600,400);
      await checkLayout();
      assert.equal(await row('nvda').evaluate(el=>getComputedStyle(el,'::after').backgroundColor),
        theme==='dark'?'rgb(255, 255, 255)':'rgb(0, 0, 0)');
      assert.equal(await row('brief').evaluate(el=>getComputedStyle(el,'::after').width),'11px');
      for(const id of ['brief','nvda']){
        const button=row(id).locator('.file-actions'),title=row(id).locator('.context-item-label');
        const before=await title.boundingBox();
        await title.hover();
        assert.equal(await row(id).evaluate(el=>getComputedStyle(el,'::after').visibility),'hidden');
        assert.deepEqual(await title.boundingBox(),before);
        await button.click();
        await page.locator('#file-menu:popover-open').waitFor();
        await page.mouse.move(600,400);
        assert.equal(await row(id).evaluate(el=>getComputedStyle(el,'::after').visibility),'hidden');
        await page.keyboard.press('Escape');
        await row(id).locator('.file-actions[aria-expanded=false]').waitFor({state:'attached'});
        await page.evaluate(()=>document.activeElement.blur());
        assert.equal(await row(id).evaluate(el=>getComputedStyle(el,'::after').visibility),'visible');
      }
    }
    await page.evaluate(()=>document.body.style.setProperty('--context-track','183px'));
    await checkLayout();
    await page.evaluate(()=>document.body.style.removeProperty('--context-track'));
    await finish();
    await status('brief','unread');
    await row('brief').locator('[data-nav-file]').click();
    await status('brief',null);
    await status('nvda','unread');
    await start('brief');
    await finish();
    await status('brief',null);
    await page.reload({waitUntil:'domcontentloaded'});
    await status('nvda','unread');
    await row('nvda').locator('[data-nav-file]').click();
    await status('nvda',null);
    await page.route('**/api/assistant/job?*',route=>route.fulfill({json:{state:'done',text:'Summary ready.'}}));
    await page.evaluate(()=>scoutPendingChange('job',{id:'job',thread:'notes',at:Date.now(),origin:'text',promptId:'notes-question'}));
    await status('notes','working');
    await page.evaluate(()=>scoutPollWork());
    await status('notes','unread');
    await start('budget');
    await page.evaluate(()=>{openScoutHome(null);assistantRequests.get('budget').abort();});
    await finish();
    await status('budget',null);
    // The original tab stays mounted while a second Chat tab is in front.
    await start('nvda');
    await page.locator('#assistant-new').click({modifiers:['Shift']});
    await page.frameLocator('iframe.live-tab-body[data-nav-active]').locator('#assistant-prompt').waitFor();
    await status('nvda','working');
    await finish();
    await status('nvda','unread');
    await page.locator('#assistant-tab-nvda').click();
    await status('nvda',null);
    assert.deepEqual(errors,[]);
    console.log('Chat status, hover, truncation, read state, reload, background completion and cancellation passed.');
  }finally{
    gate.resolve();
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

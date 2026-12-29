const toggleNotifications=require('./notification-menu.cjs');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const calls=[],errors=[];
  const workspace=createWorkspaceHandler({
    models:['claude-sonnet-5-5'],anthropicKey:'fixture',apiKey:'',geminiKey:'',
    queryModel:async(url,init)=>{
      const body=JSON.parse(init.body);
      const prompt=body.messages.at(-1).content[0].text.split('User request:\n').at(-1);
      calls.push({model:body.model,prompt});
      return Response.json({content:[{type:'text',text:'Answer to '+prompt}]});
    }
  });
  // Hold requests on the server so closing the drawer can't release them.
  const gates=new Map();
  const holdNext=path=>{
    const start=Promise.withResolvers(),release=Promise.withResolvers();
    gates.set(path,{start,release});
    return {started:start.promise,finish:release.resolve};
  };
  const server=createServer(async(req,res)=>{
    const gate=gates.get(req.url);
    if(gate){
      gates.delete(req.url);
      gate.start.resolve();
      const error=await gate.release.promise;
      if(error){res.writeHead(error,{'Content-Type':'text/html'});return res.end('Bad gateway');}
    }
    return workspace(req,res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const timeout=setTimeout(()=>{console.error('Drawer test timed out');process.exitCode=1;browser.close()},100000);
  try{
    const page=await browser.newPage({viewport:{width:865,height:820}});
    page.setDefaultTimeout(5500);
    page.setDefaultNavigationTimeout(30000);
    page.on('pageerror',err=>errors.push(err.message));
    await page.route('https://**/*',route=>route.abort());
    const trigger=page.locator('.global-tab-bar #assistant');
    const left=page.locator('#contextual-browser');
    const panel=page.locator('.assistant-slot #assistant-panel');
    const bell=page.locator('#notifications-toggle');
    const shot=async name=>{
      if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,name+'.png'),animations:'disabled'});
    };
    const quiet=async()=>{
      assert.equal(await bell.locator('.scout-count').isVisible(),false);
      await toggleNotifications(page);
      assert.equal(await page.locator('#workspace-notifications .scout-notice').count(),0);
      await toggleNotifications(page);
    };
    const ask=async(frame,text)=>{
      const prompt=frame.locator('#assistant-prompt');
      await prompt.fill(text);
      await prompt.press('Enter');
    };
    const answer=(frame,text)=>frame.locator('.assistant-assistant').filter({hasText:'Answer to '+text}).waitFor();
    const settle=()=>page.evaluate(()=>Promise.all(document.body.getAnimations().map(a=>a.finished.catch(()=>{}))));
    for(const width of [865,761,720,540,390,1220]){
      console.log('Testing sidebar at '+width+'px');
      await page.setViewportSize({width,height:820});
      await page.goto(base+'/mail');
      const open=page.locator('.global-tab-bar .preview-sections');
      if(width<=760)await open.click();
      await left.waitFor();
      await settle();
      const initial=await left.boundingBox();
      await trigger.click();await panel.waitFor();await settle();
      assert.deepEqual(await left.boundingBox(),initial,'opened at '+width);
      for(const el of ['#assistant-send','.scout-dock-controls button:last-child']){
        const rect=await panel.locator(el).boundingBox();
        assert.ok(rect && rect.x>=0 && rect.x+rect.width<=width && rect.y+rect.height<=820,el+' at '+width+' '+JSON.stringify(rect));
      }
      if(width===865){
        const tab=page.locator('.home-chat-controls [data-workspace-selected]:visible').first();
        const title=await tab.innerText();
        await ask(page,'What is a calendar?');
        await answer(page,'What is a calendar?');
        assert.equal(await tab.innerText(),title);
        await quiet();
      }
      await panel.getByRole('button',{name:'Close Scout drawer'}).click();await settle();
      assert.deepEqual(await left.boundingBox(),initial,'closed at '+width);
      await left.locator('[title="Collapse sidebar"]').click();await settle();
      await trigger.click();await panel.waitFor();await settle();
      assert.equal(await left.isVisible(),false);
      await trigger.click();await settle();
      assert.equal(await left.isVisible(),false);
    }
    console.log('PASS open and collapsed left navigation stayed put at six widths, with usable Send and Close controls.');
    await page.goto(base+'/settings');
    await page.locator('#settings-tab-appearance').click();
    await trigger.click();
    const drawer=page.frameLocator('#scout-chat-drawer');
    await drawer.locator('#assistant-prompt').waitFor({timeout:30000});
    await ask(drawer,'Give me a short example');
    await answer(drawer,'Give me a short example');
    await trigger.click();
    assert.equal(page.url(),base+'/settings');
    assert.ok(await page.locator('#settings-appearance').isVisible());
    await quiet();
    console.log('PASS Scout over Settings keeps the route, selected section and conversation.');
    await page.goto(base+'/chat/new');
    await page.locator('#assistant-prompt').fill('Unsent Home draft');
    await trigger.click();
    await drawer.locator('#assistant-prompt').waitFor({timeout:30000});
    await ask(drawer,'Explain a spreadsheet');
    await answer(drawer,'Explain a spreadsheet');
    assert.equal(await page.locator('#assistant-prompt').inputValue(),'Unsent Home draft');
    await quiet();
    await trigger.click();
    await ask(page,'Home question');
    await answer(page,'Home question');
    await quiet();
    console.log('PASS Home and the embedded drawer deliver replies independently.');
    // Force a failed initial model lookup, then hold rediscovery across a drawer close.
    holdNext('/api/assistant/models').finish(503);
    await page.goto(base+'/calendar');
    await trigger.click();
    await page.waitForFunction(()=>!pendingAssistantModels && resolvedAssistantModel()==='local');
    const pending=holdNext('/api/assistant/models');
    await ask(page,'Still there?');
    await pending.started;
    await trigger.click();
    pending.finish();
    await page.waitForFunction(()=>assistantConversation()?.content.at(-1)?.role==='assistant');
    await trigger.click();await answer(page,'Still there?');
    assert.deepEqual(calls.filter(c=>c.prompt==='Still there?'),[{model:'claude-sonnet-5-5',prompt:'Still there?'}]);
    await quiet();
    console.log('PASS closing during model discovery preserves the turn, retries discovery and sends the prompt exactly once.');
    const held=holdNext('/api/assistant');
    await ask(page,'Delayed reply');
    await held.started;
    await trigger.click();
    held.finish();
    await page.waitForFunction(()=>assistantConversation()?.content.at(-1)?.text==='Answer to Delayed reply');
    await quiet();await trigger.click();await answer(page,'Delayed reply');
    const unavailable=holdNext('/api/assistant');
    await ask(page,'Recover my question');
    await unavailable.started;
    await trigger.click();
    unavailable.finish(502);
    await page.waitForFunction(()=>assistantConversation()?.content.at(-1)?.text==='Answer to Recover my question');
    await quiet();await trigger.click();
    await answer(page,'Recover my question');
    assert.equal(await page.locator('.assistant-user').filter({hasText:'Recover my question'}).count(),1);
    assert.equal(await page.locator('#assistant-prompt').inputValue(),'');
    await quiet();
    console.log('PASS a temporary model failure recovered with one submission and no task alert.');
    await page.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    await page.goto(base+'/calendar');
    await trigger.click();
    await ask(page,'Hi');
    await page.locator('.assistant-assistant').filter({hasText:'How can I help'}).waitFor();
    await ask(page,'Create a note named Meeting prep');
    await page.locator('#assistant-thread').getByRole('button',{name:'Open Meeting prep'}).waitFor();
    await quiet();
    for(const mode of ['light','dark']){
      await page.evaluate(m=>synchronousTheme.set(m),mode);
      await page.mouse.move(1,1);await shot('drawer-'+mode);
      await toggleNotifications(page);await shot('quiet-'+mode);await toggleNotifications(page);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS delayed replies stay in chat, built-in replies and note creation work without a provider, and the bell stays empty.');
  }finally{clearTimeout(timeout);await browser.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});

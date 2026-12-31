const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const requests=[],errors=[];
  const handler=createWorkspaceHandler({models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',
    queryModel:async(url,options)=>{
      const body=JSON.parse(options.body),input=body.input.at(-1).content;
      const prompt=input.split('User request:\n').at(-1);
      const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      requests.push({prompt,context,tools:body.tools.map(t=>t.name)});
      if(prompt==='Explain these metrics' && !context.steps.length){
        const note=context.files.find(file=>file.name==='Project reference');
        assert.ok(note);
        return Response.json({output:[{type:'function_call',name:'read_workspace_passage',
          arguments:JSON.stringify({fileId:note.id,offset:0})}]});
      }
      if(prompt.startsWith('Model scenario') && !context.steps.length){
        return Response.json({output:[{type:'function_call',name:'workspace_app',
          arguments:JSON.stringify({operation:'scenario',name:prompt,notes:'',inputs:[50,10,5,0,4]})}]});
      }
      if(prompt.startsWith('Model scenario') && context.steps.length===1){
        return Response.json({output:[{type:'function_call',name:'workspace_app',
          arguments:JSON.stringify({operation:'run',name:prompt,notes:'',inputs:[]})}]});
      }
      return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Received '+prompt}]}]});
    }});
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const page=await browser.newPage({viewport:{width:1420,height:824},reducedMotion:'reduce'});
  page.setDefaultTimeout(10000);
  page.setDefaultNavigationTimeout(30000);
  page.on('pageerror',e=>{console.error(e.message);errors.push(e.message)});
  await page.route('https://**/*',route=>route.abort());
  const byName=(owner,name)=>owner.getByRole('button',{name,exact:true});
  const ask=async(owner,text,expected,review=false)=>{
    const input=owner.locator('#assistant-prompt');
    const count=await owner.locator('.assistant-assistant').count();
    await input.fill(text);
    await input.press('Enter');
    if(review)await byName(owner.locator('#assistant-thread .scout-review'),'Approve').click();
    const answer=owner.locator('.assistant-assistant').nth(count);
    await answer.waitFor();
    assert.match(await answer.innerText(),expected);
    assert.equal(await input.inputValue(),'');
  };
  const shot=async name=>{
    if(process.env.SCOUT_PROOF)await page.screenshot({path:process.env.SCOUT_PROOF+'/'+name+'.png',animations:'disabled'});
  };
  try{
    await page.goto(base+'/chat/new');
    await page.evaluate(()=>{
      save([...files,create('Note','Project reference','Compare with the original target of 62'),
        {...create('Note','Discarded reference','Excluded'),trash:true},
        {...create('Chat','Other conversation'),assistantChat:true}]);
    });
    for(const mode of ['Chat','Drawer']){
      const drawer=mode==='Drawer';
      // The toolbar opens a split tab. Exercise a restored drawer with its own conversation.
      if(drawer){
        await page.evaluate(()=>window.addEventListener('pagehide',()=>{
          const key=workspaceNavigation.layoutKey();
          const layout=JSON.parse(sessionStorage.getItem(key));
          sessionStorage.setItem(key,JSON.stringify({...layout,scoutDrawer:{}}));
        },{once:true}));
        await page.reload();
      }
      const owner=drawer?page.frameLocator('#scout-chat-drawer'):page;
      await owner.locator('#assistant-prompt').waitFor({timeout:30000});
      assert.equal(await owner.locator('#assistant-attachments').isHidden(),true);
      assert.equal(await owner.locator('#settings-context').inputValue(),'workspace');
      await ask(owner,'Create organization "Studio '+mode+'"',/Created company/);
      await ask(owner,'Log call "Check-in '+mode+'"',/Created call/);
      await ask(owner,'Create issue "Check layout '+mode+'"',/Created issue/);
      await ask(owner,'Create scenario "Baseline '+mode+'"',/Created scenario/);
      await ask(owner,'Run scenario "Baseline '+mode+'"',/Final value 100/);
      await ask(owner,'Model scenario '+mode,/Received Model scenario/);
      const request=requests.at(-1);
      assert.ok(request.tools.includes('workspace_app'));
      assert.ok(request.tools.includes('search_workspace'));
      assert.ok(request.context.files.some(file=>file.name==='Project reference'));
      assert.ok(!request.context.files.some(file=>['Discarded reference','Other conversation'].includes(file.name)));
      assert.equal(await owner.locator('#assistant-form,#assistant-thread').getByText('Entire workspace',{exact:true}).count(),0);
      assert.match(request.context.steps.at(-2).result,/Created scenario/);
      assert.match(request.context.steps.at(-1).result,/Final value 70/);
      await ask(owner,'Run scenario "Model scenario '+mode+'"',/Final value 70/);
      const result=await owner.locator('#assistant-prompt').evaluate(()=>({
        issues:codeTools.store.read().length,calls:crmRead().filter(row=>row.kind==='call').length,
        runs:simulations.store.read().filter(row=>row.kind==='run').length,chat:assistantConversation().content.map(m=>m.role)
      }));
      assert.equal(result.issues,drawer?2:1);
      assert.equal(result.calls,drawer?2:1);
      assert.equal(result.runs,drawer?6:3);
      assert.deepEqual(result.chat,Array(7).fill(['user','assistant']).flat());
    }
    assert.deepEqual(requests[0].tools,requests[3].tools);
    await shot('scout-apps');
    const drawer=page.frameLocator('#scout-chat-drawer');
    const openRun=byName(drawer,'Open in Simulations').last();
    assert.equal(await openRun.textContent(),'');
    assert.equal(await openRun.getAttribute('title'),'Open in Simulations');
    await openRun.click();
    await page.waitForURL(base+'/simulations/runs/*');
    const result=page.frameLocator('iframe.live-tab-body[data-nav-active]');
    await result.locator('.tool-results').filter({hasText:'70'}).waitFor();
    await ask(drawer,'Explain these metrics',/Received Explain/);
    assert.match(requests.at(-1).context.page.text,/Model scenario Drawer/);
    assert.equal(requests.at(-1).context.page.name,'Simulations');
    assert.match(requests.at(-1).context.steps.at(-1).result,/original target of 62/);
    await shot('scout-page-and-workspace');
    console.log('PASS mirrored chat and drawer replies, app actions, provider tools, exact result links and current page context');
    await page.evaluate(()=>setWorkspacePreference('assistantActions','false'));
    await ask(drawer,'Create issue "Blocked"',/Enable workspace actions/);
    assert.equal(await page.evaluate(()=>codeTools.store.read().length),2);
    await page.evaluate(()=>setWorkspacePreference('assistantActions','true'));
    await page.close();
    const split=await browser.newPage({viewport:{width:1480,height:824},colorScheme:'dark'});
    split.on('pageerror',e=>errors.push(e.message));
    split.setDefaultTimeout(12000);
    split.setDefaultNavigationTimeout(30000);
    await split.route('https://**/*',route=>route.abort());
    await split.goto(base+'/code');
    await split.evaluate(()=>{
      setWorkspacePreference('assistantModel','local');
      localStorage.setItem(crmStorageKey(),JSON.stringify([{id:'demo-deal',kind:'deal',name:'Website redesign',stage:'Proposal',currency:'USD',amount:'12000'}]));
      localStorage.setItem(crmStorageKey()+'.layout','list');
      save([...files,create('Snippet','intro.js','const intro = "Hello"')]);
    });
    await byName(split.locator('#local-workspace'),'intro.js').click();
    await split.locator('#assistant-new').click({modifiers:['Shift']});
    await split.waitForURL(base+'/chat/new');
    await split.locator('.preview-rail [data-group="More"]').click();
    await byName(split.locator('#rail-flyout'),'CRM').click();
    await split.waitForURL(base+'/crm');
    await byName(split,'Selected tab actions').click();
    await byName(split.locator(':popover-open'),'Split').click();
    await byName(split.locator(':popover-open'),'Code').click();
    await split.locator('body.tab-body-split').waitFor();
    await split.evaluate(()=>toggleAssistant(true));
    await split.locator('.assistant-slot #assistant-prompt').waitFor();
    await split.locator('#local-workspace .tool-code').click();
    await ask(split,'Can you replace "Hello" with "Welcome" in this snippet?',/updated/i,true);
    assert.match(await split.locator('#local-workspace .tool-code').innerText(),/Welcome/);
    const crm=split.frameLocator('iframe.live-tab-body:not([hidden])');
    await crm.locator('.crm-toolbar').click();
    await ask(split,'What is on my screen?',/CRM[\s\S]+Website redesign/);
    assert.ok(await split.locator('body.tab-body-split').count());
    if(process.env.SCOUT_PROOF)await split.screenshot({path:process.env.SCOUT_PROOF+'/scout-split.png'});
    assert.deepEqual(errors,[]);
    console.log('PASS permissions enforced, split-pane Scout updated the selected Code snippet and followed the switch to CRM.');
  }catch(error){
    if(!page.isClosed())await shot('scout-apps-error');
    console.error(requests.map(r=>r.prompt));
    throw error;
  }finally{await browser.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});

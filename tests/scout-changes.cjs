const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const notes=[
    ['Launch brief','The release is scheduled for Friday.'],
    ['Release checklist','Complete final checks on Thursday.'],
    ['Team update','Share the announcement on Friday morning.'],
    ['Support schedule','Staff the help desk on Friday.']
  ];
  const long=Array.from({length:180},(_,i)=>'Milestone '+(i+1)+'. Check the launch plan.').join('\n');
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(_,init)=>{
    const input=JSON.parse(init.body).input.at(-1).content;
    const prompt=input.split('User request:\n').at(-1);
    const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
    const batch=actions=>Response.json({output:[{type:'function_call',name:'run_workspace_actions',
      arguments:JSON.stringify({actions,continueTask:true})}]});
    if(prompt.startsWith('Move the launch') && !context.steps.length)
      return batch(notes.map(([file,text])=>({action:'append_note',file,text})));
    if(prompt.startsWith('Add two milestones') && context.steps.length<2)
      return batch([{action:'append_note',file:notes[0][0],text:'Step '+(context.steps.length+1)}]);
    const text=prompt.startsWith('Add two milestones')?long:'I updated all four launch notes for Friday.';
    return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  }}));
  let browser;
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const base='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({viewport:{width:1080,height:815},deviceScaleFactor:process.env.SCOUT_PROOF?2:1,reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
    page.setDefaultTimeout(15000);
    page.setDefaultNavigationTimeout(30000);
    await page.route('https://**/*',route=>route.abort());
    await page.goto(base+'/chat/new');
    await page.evaluate(async notes=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantContext','workspace');
      save([...files,...notes.map(([name])=>create('Note',name,'Launch plan'))]);
    },notes);
    const snapshot=()=>page.evaluate(notes=>notes.map(([name])=>files.find(f=>f.name===name)?.content),notes);
    const original=await snapshot();
    const send=async(owner,prompt)=>{
      const input=owner.locator('#assistant-prompt');
      await input.fill(prompt);
      await input.press('Enter');
    };
    const capture=async(locator,name)=>{
      const box=await locator.boundingBox();
      assert.ok(box && box.x>=0 && box.x+box.width<=page.viewportSize().width);
      assert.ok(await locator.evaluate(node=>node.scrollWidth<=node.clientWidth));
      if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,name+'.png'),animations:'disabled',
        clip:{x:box.x-7,y:box.y-7,width:box.width+14,height:box.height+14}});
    };
    const review=page.locator('#assistant-thread .scout-review');
    const last=page.locator('.assistant-assistant').last();
    const card=last.locator('.scout-changes');
    const action=(owner,name)=>owner.getByRole('button',{name,exact:true});
    await send(page,'Move the launch to Friday and update the four launch notes.');
    await review.getByText('Awaiting approval').waitFor();
    assert.deepEqual(await snapshot(),original);
    await review.locator('summary').waitFor();
    assert.equal(await review.locator('.scout-review-blurb').innerText(),'Launch brief + 3 more');
    assert.ok(!await review.locator('.scout-review-detail').isVisible());
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await capture(review,'approval-'+theme);
    }
    await review.locator('summary').click();
    for(const [name,text] of notes)assert.ok((await review.locator('.scout-review-detail').innerText()).includes(text));
    await review.locator('summary').click();
    await action(review,'Approve').click();
    await page.locator('#assistant-send').waitFor();
    assert.deepEqual(await snapshot(),notes.map(([,text])=>'Launch plan\n'+text));
    assert.equal(await page.locator('.assistant-assistant').count(),1);
    assert.equal(await page.evaluate(()=>assistantConversation().content.length),2);
    assert.equal(await last.locator('p').count(),1);
    assert.match(await last.innerText(),/all four launch notes/);
    await card.getByText('Edited 4 files').waitFor();
    const view=action(card,'View changes');
    assert.equal(await view.getAttribute('aria-expanded'),'false');
    assert.equal(await card.locator('.scout-change-row:visible').count(),0);
    const elapsed=await page.evaluate(()=>{const [ask,reply]=assistantConversation().content;return reply.at-ask.at;});
    assert.equal(await last.locator(':scope > strong').count(),elapsed>=3000?1:0);
    assert.equal(await page.evaluate(()=>scoutWorkLabel(1000,156000)),'Worked for 2m 35s');
    assert.equal(await page.evaluate(()=>scoutReplyBody({
      text:'Created sheet “Chart data”.\n\nCreated Overview (with charts).',
      changes:['Chart data','Overview (with charts)'].map(name=>({name,action:'Created'}))
    })),'Created “Chart data” and “Overview (with charts)”.');
    const results=last.locator('[data-scout-file]:visible');
    assert.deepEqual(await results.evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label') || n.innerText)),notes.map(([name])=>'Open '+name));
    await capture(last,'collapsed-dark');
    await view.click();
    assert.equal(await card.locator('.scout-change-row:visible').count(),3);
    assert.ok(await card.locator('.scout-change-row').evaluateAll(rows=>
      rows.every(row=>getComputedStyle(row).borderTopWidth==='0px' && getComputedStyle(row).borderBottomWidth==='0px')));
    assert.equal(await card.locator('.scout-delta').first().innerText(),'+4');
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await capture(last,'changes-'+theme);
    }
    assert.equal(await results.count(),4);
    await action(card,'Show 1 more file').click();
    assert.equal(await card.locator('.scout-change-row:visible').count(),4);
    for(const [name,text] of notes){
      assert.ok(await action(card,'Open '+name).isVisible());
      assert.ok(await card.getByText('+ '+text,{exact:true}).isVisible());
    }
    await view.click();
    await action(card,'Undo').click();
    await card.getByText('Undone').waitFor();
    assert.deepEqual(await snapshot(),original);
    console.log('PASS inline approval, one response, four actual note edits, dropdown, individual changes, show more and undo');
    await require('./delegate-scout.cjs')(page);
    await page.evaluate(()=>{
      window.replyPreviews=new Set();
      window.watchReplies=new MutationObserver(()=>{
        const replies=document.querySelectorAll('#assistant-thread .assistant-assistant');
        if(replies.length>1)window.replyPreviews.add(replies[1].querySelector('p')?.innerText);
      });
      window.watchReplies.observe(document.querySelector('#assistant-thread'),{childList:true,subtree:true});
    });
    await send(page,'Add two milestones to the brief and write out the whole plan.');
    await page.locator('#assistant-send').waitFor();
    assert.equal(await page.locator('.assistant-assistant').count(),2);
    assert.deepEqual(await page.evaluate(()=>{
      window.watchReplies.disconnect();
      return [...window.replyPreviews];
    }),[long]);
    assert.ok((await last.locator('p').innerText()).endsWith(long));
    assert.equal((await snapshot())[0],'Launch plan\nStep 1\nStep 2');
    await card.getByText('Edited 1 file').waitFor();
    await action(card,'Undo').click();
    await card.getByText('Undone').waitFor();
    assert.deepEqual(await snapshot(),original);
    console.log('PASS two writes to the same note, 180-line final response, one saved reply and one undo');
    await page.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    await send(page,'Create note "Test draft": "Friday" then append "Ready" to note "Launch brief"');
    await page.locator('#assistant-send').waitFor();
    const draft=()=>page.evaluate(()=>files.find(f=>!f.trash && f.name==='Test draft')?.content);
    assert.equal(await draft(),'Friday');
    await action(card,'Undo').click();
    await card.getByText('Undone').waitFor();
    assert.equal(await draft(),undefined);
    assert.deepEqual(await snapshot(),original);
    await send(page,'Create issue "Check the launch"');
    await page.locator('#assistant-send').waitFor();
    const issues=()=>page.evaluate(()=>codeTools.store.read().filter(r=>r.name==='Check the launch').length);
    assert.equal(await issues(),1);
    await action(card,'Undo').click();
    await card.getByText('Undone').waitFor();
    assert.equal(await issues(),0);
    console.log('PASS mixed creation and update, recoverable Trash, app issue undo');
    await page.evaluate(()=>{
      const file=files.find(f=>f.name==='Launch brief');
      addAssistantAttachment(file.name,assistantFileText(file),{file});
    });
    await send(page,'Replace "Launch plan" with "Launch on Friday" in this note');
    await page.locator('#assistant-send').waitFor();
    assert.equal((await snapshot())[0],'Launch on Friday');
    await view.click();
    assert.equal(await card.locator('.scout-change-line.scout-removed').innerText(),'− Launch plan');
    assert.equal(await card.locator('.scout-change-line.scout-added').innerText(),'+ Launch on Friday');
    await capture(card,'replacement-light');
    await action(card,'Undo').click();
    await card.getByText('Undone').waitFor();
    assert.deepEqual(await snapshot(),original);
    console.log('PASS replacement preview shows the text removed and added');
    await page.evaluate(()=>setWorkspacePreference('assistantModel',':auto'));
    await send(page,'Move the launch to Friday again.');
    await page.locator('#assistant-send').waitFor();
    await page.evaluate(()=>save(files.map(f=>f.name==='Team update'?{...f,content:'Later edit',updated:Date.now()}:f)));
    const changed=await snapshot();
    await action(card,'Undo').click();
    await card.getByText(/overwrite newer work/).waitFor();
    assert.deepEqual(await snapshot(),changed);
    await page.reload();
    await last.locator('.scout-changes').waitFor();
    await view.click();
    assert.equal(await card.locator('.scout-change-row:visible').count(),3);
    assert.equal(await action(card,'Undo').count(),0);
    console.log('PASS all-or-nothing stale undo and change history after refresh');
    await page.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    await page.locator('.global-tab-bar #assistant').click();
    const frame=page.frameLocator('.live-tab-body[data-side=right]:visible');
    await send(frame,'Append "Approved" to note "Launch brief"');
    const side=frame.locator('.scout-changes').last();
    await side.waitFor();
    await action(side,'View changes').click();
    await capture(side,'drawer-changes');
    await action(side,'Undo').click();
    await side.getByText('Undone').waitFor();
    assert.deepEqual(await snapshot(),changed);
    await send(frame,'Create note "Launch data": "Draft" then create note "Launch charts": "Charts"');
    await side.getByText('Created 2 files').waitFor();
    const response=frame.locator('.assistant-assistant').last();
    assert.equal(await response.locator('p').innerText(),'I saved “Launch data” and “Launch charts”.');
    assert.deepEqual(await response.locator('[data-scout-file]:visible').evaluateAll(nodes=>nodes.map(n=>n.getAttribute('aria-label') || n.innerText)),['Open Launch data','Open Launch charts']);
    assert.ok(await side.evaluate(card=>{
      const undo=card.querySelector('.scout-undo'), view=card.querySelector('.scout-view-changes');
      return undo.offsetTop===view.offsetTop && getComputedStyle(view).borderWidth==='0px' && getComputedStyle(card).borderWidth==='0px';
    }));
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await frame.locator('body').evaluate((node,theme)=>node.ownerDocument.defaultView.synchronousTheme.set(theme),theme);
      await capture(response,'created-'+theme);
    }
    await action(side,'Undo').click();
    await side.getByText('Undone').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS narrow sidebar preview and undo');
  }finally{
    await browser?.close();
    server.closeAllConnections();server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});

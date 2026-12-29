const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const handler=createWorkspaceHandler({models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',
    queryModel:async(url,options)=>{
      const input=JSON.parse(options.body).input.at(-1).content;
      const prompt=input.split('User request:\n').at(-1);
      const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      const batch=(actions,continueTask=false)=>Response.json({output:[{type:'function_call',name:'run_workspace_actions',
        arguments:JSON.stringify({actions,continueTask})}]});
      if(prompt==='Start the QA report'){
        if(!context.steps.length)return batch([{action:'create_note',name:'QA report',text:'First'}],true);
        return batch([{action:'append_note',file:'QA report',text:'Second'}]);
      }
      if(prompt.startsWith('Update report '))return batch([{action:'append_note',file:'QA report',text:prompt.slice(14)}]);
      if(prompt==='Create a folder and add a deadline to the report')return batch([{action:'create_folder',name:'Temporary QA folder'},{action:'append_note',file:'QA report',text:'Send the draft by Thursday.'}]);
      if(prompt.startsWith('Propose') && !context.steps.length)
        return Response.json({output:[{type:'function_call',name:'workspace_app',
          arguments:JSON.stringify({operation:'issue',name:prompt,notes:'',inputs:[]})}]});
      const text=prompt.startsWith('Propose')?'Finished '+prompt:'Here is the checklist.\n'+
        Array.from({length:55},(_,i)=>(i+1)+'. Review the next milestone.').join('\n');
      return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
    }});
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const context=await browser.newContext({viewport:{width:1220,height:815},deviceScaleFactor:process.env.SCOUT_PROOF?2:1,reducedMotion:'reduce'});
    // Keep the repeated drawer reloads independent of background Office downloads.
    await context.addInitScript(()=>{
      if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
    });
    const page=await context.newPage();
    page.setDefaultTimeout(30000);
    page.setDefaultNavigationTimeout(30000);
    const errors=[];
    page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
    await page.route('https://**/*',r=>r.abort());
    const trigger=page.locator('.global-tab-bar #assistant');
    const frame=page.frameLocator('#scout-chat-drawer');
    const send=async(owner,prompt)=>{
      const field=owner.locator('#assistant-prompt');
      await field.fill(prompt);
      await field.press('Enter');
    };
    const choose=async(owner,mode)=>{
      await owner.locator('#assistant-approval').click();
      await owner.locator('#assistant-approval-menu label').filter({hasText:mode}).click();
      assert.equal(await owner.locator('#assistant-approval-menu[open]').count(),0);
      assert.equal(await owner.locator('#assistant-approval-mode').textContent(),mode);
    };
    const shot=async(name)=>{
      if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,name+'.png'),animations:'disabled'});
    };
    const ask='Ask for approval',auto='Approve for me';
    const issues=()=>page.evaluate(()=>codeTools.store.read().map(row=>row.name));
    await page.goto(base+'/chat/new');
    await page.evaluate(()=>synchronousTheme.set('light'));
    await page.locator('#assistant-approval').click();
    assert.deepEqual(await page.locator('#assistant-approval-menu label').allTextContents(),[ask,auto]);
    assert.ok(await page.locator('#assistant-approval-menu input[value=ask]').isChecked());
    await shot('shield-light');
    await page.keyboard.press('Escape');
    await page.evaluate(()=>setWorkspacePreference('assistantContext','workspace'));
    const report=()=>page.evaluate(()=>JSON.parse(workspaceStorage.getItem('synchronous.files')).find(f=>f.name==='QA report')?.content);
    const review=owner=>owner.locator('#assistant-thread .scout-review');
    const reviewShot=async(owner,theme)=>{
      const card=review(owner);
      const box=await card.boundingBox();
      const {width,height}=page.viewportSize();
      assert.ok(box.x>=0 && box.x+box.width<=width && box.y>=0 && box.y+box.height<=height);
      assert.equal(await card.evaluate(el=>el.scrollWidth>el.clientWidth),false);
      assert.ok(await card.evaluate(el=>{
        const heading=el.querySelector('strong'),blurb=el.querySelector('.scout-review-blurb');
        const [cancel,approve]=el.querySelectorAll('.scout-review-actions button');
        const box=node=>node.getBoundingClientRect();
        return heading.querySelector('svg') && heading.textContent==='Awaiting approval' &&
          cancel.textContent==='Cancel' && approve.textContent==='Approve' &&
          !/\bAppend\b/i.test(el.innerText) &&
          blurb.clientHeight<=Math.ceil(parseFloat(getComputedStyle(blurb).lineHeight)) &&
          box(heading).bottom<=box(blurb).top && box(blurb).bottom<=box(cancel).top &&
          box(heading).left===box(blurb).left && box(blurb).left===box(cancel).left &&
          box(cancel).right<box(approve).left && box(cancel).top===box(approve).top &&
          [el,cancel,approve].every(node=>getComputedStyle(node).borderLeftWidth==='0px');
      }));
      if(process.env.SCOUT_PROOF){
        await page.screenshot({path:join(process.env.SCOUT_PROOF,'inline-'+theme+'.png'),animations:'disabled',
          clip:{x:box.x-8,y:box.y-8,width:box.width+16,height:box.height+16}});
      }
    };
    const decide=async(owner,name)=>{
      assert.equal(await owner.locator('.workspace-dialog[open]').count(),0);
      await review(owner).getByRole('button',{name,exact:true}).click();
      await owner.locator('#assistant-send').waitFor();
    };
    await send(page,'Propose an issue');
    await page.getByText('Finished Propose an issue',{exact:true}).waitFor();
    assert.deepEqual(await issues(),['Propose an issue']);
    await send(page,'Create a blank sheet named "QA new"');
    await page.getByText('Created sheet “QA new”.',{exact:true}).waitFor();
    await send(page,'Start the QA report');
    await page.locator('#assistant-send').waitFor();
    assert.equal(await report(),'First\nSecond');
    await send(page,'Update report Launch moved to Friday.');
    await review(page).locator('summary').waitFor();
    assert.equal(await report(),'First\nSecond');
    assert.equal(await review(page).locator('.scout-review-message').innerText(),'QA report');
    await shot('edit-light');
    await reviewShot(page,'topic-light');
    await page.evaluate(()=>synchronousTheme.set('dark'));
    await reviewShot(page,'topic-dark');
    await page.evaluate(()=>synchronousTheme.set('light'));
    await review(page).locator('summary').click();
    assert.ok((await review(page).innerText()).includes('Launch moved to Friday.'));
    await review(page).locator('summary').click();
    await decide(page,'Approve');
    assert.equal(await report(),'First\nSecond\nLaunch moved to Friday.');
    console.log('PASS new issue, sheet and multi-step note skip review, later edit waits for inline approval');
    await trigger.click();
    await frame.locator('#assistant-prompt').waitFor();
    await send(frame,'Create issue "Review sidebar"');
    await frame.locator('#assistant-thread').getByText(/Created issue/).waitFor();
    assert.equal((await issues()).length,2);
    await page.evaluate(()=>synchronousTheme.set('dark'));
    await send(frame,'Create a folder and add a deadline to the report');
    await review(frame).filter({hasText:'Temporary QA folder'}).waitFor();
    await review(frame).locator('summary').waitFor();
    await shot('edit-dark');
    await reviewShot(frame,'topics-sidebar-dark');
    await trigger.click();
    await trigger.click();
    await decide(frame,'Cancel');
    assert.match(await frame.locator('.assistant-assistant').last().innerText(),/Cancelled/);
    assert.equal(await frame.locator('#assistant-prompt').inputValue(),'');
    assert.equal(await report(),'First\nSecond\nLaunch moved to Friday.');
    assert.equal(await page.evaluate(()=>JSON.parse(workspaceStorage.getItem('synchronous.files')).some(f=>f.name==='Temporary QA folder')),false);
    await choose(frame,auto);
    await page.locator('#assistant-approval-menu input[value=auto]:checked').waitFor({state:'attached'});
    const peer=await page.context().newPage();
    await peer.route('https://**/*',r=>r.abort());
    await peer.goto(base+'/chat/new');
    assert.equal(await peer.locator('#assistant-approval-mode').textContent(),auto);
    await send(peer,'Update report Fourth');
    await peer.locator('#assistant-send').waitFor();
    assert.equal(await report(),'First\nSecond\nLaunch moved to Friday.\nFourth');
    await send(frame,'Remember that my preferred reply format is a checklist');
    await decide(frame,'Cancel');
    assert.deepEqual(await page.evaluate(()=>scoutMemories()),[]);
    await choose(peer,ask);
    await frame.locator('#assistant-approval-menu input[value=ask]:checked').waitFor({state:'attached'});
    await peer.reload();
    assert.equal(await peer.locator('#assistant-approval-mode').textContent(),ask);
    await peer.close();
    const longText='Review every launch milestone and schedule the final release meeting for next Wednesday.';
    await send(frame,'Update report '+longText);
    await review(frame).locator('summary').waitFor();
    assert.equal(await review(frame).locator('.scout-review-message').innerText(),'QA report');
    await reviewShot(frame,'topic-sidebar-dark');
    await review(frame).locator('summary').press('Enter');
    await review(frame).locator('.scout-review-detail').waitFor();
    assert.ok((await review(frame).innerText()).includes(longText));
    await decide(frame,'Cancel');
    await send(frame,'Update report Fifth');
    await review(frame).filter({hasText:'QA report'}).waitFor();
    await frame.locator('#assistant-stop').click();
    await frame.locator('#assistant-send').waitFor();
    assert.equal(await review(frame).count(),0);
    assert.equal(await report(),'First\nSecond\nLaunch moved to Friday.\nFourth');
    console.log('PASS mixed batch cancellation, auto and ask across tabs, sensitive access and stopping a pending review');
    await frame.locator('#assistant-add-icon').click();
    assert.equal(await frame.locator('#assistant-add').getByText('Reading scope').count(),0);
    await frame.locator('#assistant-add-icon').click();
    await frame.locator('#assistant-prompt').evaluate(()=>setWorkspacePreference('assistantContext','off'));
    assert.equal(await frame.locator('#assistant-prompt').evaluate(()=>assistantReadingMode()),'off');
    await choose(frame,auto);
    console.log('PASS shield, manual approval, delegated action, revocation, protected access and reading scope');

    for(const path of ['/chat/new','/browser','/mail','/settings']){
      await page.goto(base+path);
      await page.evaluate(()=>synchronousTheme.set('dark'));
      if(path==='/settings')await page.locator('#settings-tab-appearance').click();
      await trigger.click();
      const owner=path==='/mail'?page:frame;
      const input=owner.locator('#assistant-prompt');
      await input.waitFor();
      await send(owner,'Write a detailed checklist for this project');
      await owner.locator('.assistant-assistant ol li:nth-child(55)').filter({hasText:'Review the next milestone.'}).last().waitFor();
      await input.fill('Unsent follow-up');
      const scroll=await input.evaluate(el=>{
        el.setSelectionRange(3,7);
        const thread=document.getElementById('assistant-thread');
        thread.scrollTop=160;
        return thread.scrollTop;
      });
      assert.equal(scroll,160);
      const url=page.url();
      const panel=owner.locator('#assistant-panel');
      const bounds=await panel.boundingBox();
      const id=await input.evaluate(()=>assistantThreadId);
      await page.reload();
      await input.waitFor();
      await owner.locator('.assistant-assistant ol li:nth-child(55)').filter({hasText:'Review the next milestone.'}).last().waitFor();
      assert.equal(await trigger.getAttribute('aria-expanded'),'true');
      assert.equal(page.url(),url);
      assert.equal(await input.evaluate(()=>assistantThreadId),id);
      assert.equal(await input.inputValue(),'Unsent follow-up');
      assert.deepEqual(await input.evaluate(el=>[el.selectionStart,el.selectionEnd]),[3,7]);
      assert.equal(await owner.locator('#assistant-thread').evaluate(el=>el.scrollTop),scroll);
      assert.deepEqual(await panel.boundingBox(),bounds);
      assert.equal(await owner.locator('#assistant-approval-mode').textContent(),auto);
      if(path==='/settings')assert.ok(await page.locator('#settings-appearance').isVisible());
      if(path==='/browser'){
        await owner.locator('#assistant-approval').click();
        await shot('shield-dark');
        await page.keyboard.press('Escape');
      }
      await trigger.click();
      await page.reload();
      await page.locator('#assistant[aria-expanded=false]').waitFor();
      assert.equal(await page.locator('#scout-chat-drawer:visible,.assistant-slot #assistant-panel:visible').count(),0);
      console.log('PASS open and closed reload, conversation, scroll, selection and position',path);
    }
    await page.setViewportSize({width:540,height:815});
    await page.goto(base+'/browser');
    await page.locator('.global-tab-bar .preview-sections').click();
    const left=page.locator('#contextual-browser');
    await left.waitFor();
    await trigger.click();
    const input=frame.locator('#assistant-prompt');
    await frame.locator('body.embedded-scout-drawer.assistant-open').waitFor();
    await input.fill('Narrow layout draft');
    await frame.locator('#assistant-history-toggle').click();
    await frame.locator('#assistant-library summary').filter({hasText:'Chats'}).click();
    assert.equal(await input.inputValue(),'Narrow layout draft');
    const panel=page.locator('#scout-chat-drawer');
    const before=await panel.boundingBox();
    await page.reload();
    await left.waitFor();
    await frame.locator('#assistant-library').waitFor();
    assert.deepEqual(await panel.boundingBox(),before);
    assert.equal(await frame.locator('#assistant-library details[open]>summary').filter({hasText:'Chats'}).count(),1);
    assert.equal(await input.inputValue(),'Narrow layout draft');
    await frame.locator('#assistant-history-toggle').click();
    await input.waitFor();
    assert.equal(await input.inputValue(),'Narrow layout draft');
    console.log('PASS narrow drawer position, open navigation, expanded chat history and draft');
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});

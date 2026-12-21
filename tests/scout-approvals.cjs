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
    const page=await browser.newPage({viewport:{width:1220,height:815},reducedMotion:'reduce'});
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
    await send(page,'Propose an issue');
    const dialog=page.locator('.workspace-dialog[open]');
    await dialog.waitFor();
    assert.deepEqual(await issues(),[]);
    await dialog.getByText('Apply',{exact:true}).click();
    await page.getByText('Finished Propose an issue',{exact:true}).waitFor();
    assert.deepEqual(await issues(),['Propose an issue']);
    await choose(page,auto);
    await trigger.click();
    await frame.locator('#assistant-prompt').waitFor();
    assert.equal(await frame.locator('#assistant-approval-mode').textContent(),auto);
    await send(frame,'Propose another issue');
    await frame.getByText('Finished Propose another issue',{exact:true}).waitFor();
    assert.deepEqual(await issues(),['Propose an issue','Propose another issue']);
    await send(frame,'Remember that my preferred reply format is a checklist');
    await frame.locator('.workspace-dialog[open]').getByText('Cancel',{exact:true}).click();
    await frame.locator('#assistant-send').waitFor();
    assert.deepEqual(await page.evaluate(()=>scoutMemories()),[]);
    await choose(frame,ask);
    await page.locator('#assistant-approval-menu input[value=ask]:checked').waitFor({state:'attached'});
    const review=frame.locator('.workspace-dialog[open]');
    const direct='Create issue "Review sidebar"';
    await send(frame,direct);
    await review.filter({hasText:'Review sidebar'}).waitFor();
    assert.equal((await issues()).length,2);
    await review.getByText('Cancel',{exact:true}).click();
    await frame.locator('#assistant-send').waitFor();
    assert.match(await frame.locator('.assistant-assistant').last().innerText(),/Cancelled/);
    assert.equal(await frame.locator('#assistant-prompt').inputValue(),'');
    assert.equal((await issues()).length,2);
    const create=name=>'Create a blank sheet named "'+name+'"';
    const sheets=()=>page.evaluate(()=>JSON.parse(workspaceStorage.getItem('synchronous.files')).filter(f=>f.type==='Sheet' && f.name.startsWith('QA ')).map(f=>f.name));
    await send(frame,create('QA manual'));
    await review.filter({hasText:'QA manual'}).waitFor();
    assert.deepEqual(await sheets(),[]);
    await review.getByText('Apply',{exact:true}).click();
    await frame.getByText('Created sheet “QA manual”.',{exact:true}).waitFor();
    assert.deepEqual(await sheets(),['QA manual']);
    await choose(frame,auto);
    await send(frame,create('QA automatic'));
    await frame.getByText('Created sheet “QA automatic”.',{exact:true}).waitFor();
    assert.deepEqual((await sheets()).sort(),['QA automatic','QA manual']);
    await choose(frame,ask);
    await send(frame,create('QA canceled'));
    await review.filter({hasText:'QA canceled'}).waitFor();
    await review.getByText('Cancel',{exact:true}).click();
    await frame.locator('#assistant-send').waitFor();
    assert.deepEqual((await sheets()).sort(),['QA automatic','QA manual']);
    console.log('PASS direct app and file commands respect Ask, Apply, delegation and cancellation');
    await send(frame,'Propose one more issue');
    await frame.locator('.workspace-dialog[open]').getByText('Cancel',{exact:true}).click();
    await frame.locator('#assistant-send').waitFor();
    assert.deepEqual(await issues(),['Propose an issue','Propose another issue']);
    await frame.locator('#assistant-add-icon').click();
    await frame.locator('#assistant-document-context').click();
    await frame.locator('#assistant-context-menu label').filter({hasText:'No workspace'}).click();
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
      await owner.locator('.assistant-assistant').filter({hasText:'55. Review'}).waitFor();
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
      await owner.locator('.assistant-assistant').filter({hasText:'55. Review'}).waitFor();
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
    await input.fill('Narrow layout draft');
    await frame.locator('#assistant-history-toggle').click();
    await frame.locator('#assistant-library summary').filter({hasText:'Chats'}).click();
    const panel=page.locator('#scout-chat-drawer');
    const before=await panel.boundingBox();
    await page.reload();
    await left.waitFor();
    await frame.locator('#assistant-library').waitFor();
    assert.deepEqual(await panel.boundingBox(),before);
    assert.equal(await frame.locator('#assistant-library details[open]>summary').filter({hasText:'Chats'}).count(),1);
    await frame.locator('#assistant-history-toggle').click();
    assert.equal(await input.inputValue(),'Narrow layout draft');
    console.log('PASS narrow drawer position, open navigation, expanded chat history and draft');
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});

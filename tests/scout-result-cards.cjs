const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdir}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  let actions;
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async()=>
    Response.json({output:[{type:'function_call',name:'run_workspace_actions',arguments:JSON.stringify({actions,continueTask:false})}]})
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const page=await browser.newPage({viewport:{width:1320,height:1050},deviceScaleFactor:1.5,reducedMotion:'reduce',locale:'en-US'});
    const errors=[];
    page.setDefaultTimeout(8000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',route=>route.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded'});
    await require('./delegate-scout.cjs')(page);
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','fixture');
    });
    const reply=page.locator('#assistant-thread .assistant-assistant').last();
    const cards=reply.locator('.scout-file-card');
    const dialog=page.locator('#file-action-dialog');
    const send=async(prompt,batch)=>{
      actions=batch;
      await page.evaluate(prompt=>sendAssistantMessage(prompt),prompt);
      assert.deepEqual(errors,[]);
      assert.equal(await reply.locator(':scope > .assistant-file-link').count(),0);
      assert.ok(await cards.count(),await page.locator('#assistant-status').textContent());
    };
    const shot=async name=>{
      if(!proof)return;
      await page.mouse.move(0,0);
      for(const theme of ['light','dark']){
        await page.evaluate(t=>synchronousTheme.set(t),theme);
        await reply.screenshot({path:join(proof,name+'-'+theme+'.png'),animations:'disabled'});
      }
    };
    const event={action:'schedule_event',title:'Quarterly review',start:'2027-01-08T10:00',end:'2027-01-08T10:30'};
    const meeting={...event,action:'schedule_meeting',title:'Launch planning',start:'2027-01-12T14:00',end:'2027-01-12T14:45'};
    await send('Schedule the quarterly review on my workspace calendar',[event]);
    assert.equal(await cards.locator('.scout-schedule-selected span:last-child').innerText(),'8');
    assert.match(await cards.innerText(),/10:00.*10:30/);
    assert.equal(await cards.locator('.scout-file-download').count(),0);
    await shot('calendar');
    await cards.locator('.scout-file-open').click();
    await dialog.locator('.schedule-detail').waitFor();
    assert.match(await dialog.innerText(),/Quarterly review/);
    await dialog.getByRole('button',{name:'Done'}).click();
    await cards.getByRole('button',{name:'Open Quarterly review'}).click();
    await dialog.locator('input').first().waitFor();
    await page.keyboard.press('Escape');
    await send('Schedule a video meeting for launch planning',[meeting]);
    await shot('meeting');
    await cards.locator('.scout-file-open').click();
    await dialog.getByText('Join meeting',{exact:true}).waitFor();
    await dialog.getByRole('button',{name:'Done'}).click();
    await reply.getByRole('button',{name:'Undo',exact:true}).click();
    await reply.getByText('Undone',{exact:true}).waitFor();
    assert.equal(await cards.count(),0);
    console.log('PASS event and meeting previews, separate edit action, meeting details and undo');

    await send('Prepare a project and a task for Aadi',[
      {action:'create_folder',name:'Launch'},
      {action:'add_task',folder:'Launch',title:'Review the growth chart',assignee:'Aadi Katyal',due:'2027-01-08'}
    ]);
    assert.match(await cards.innerText(),/Review the growth chart/);
    assert.match(await reply.innerText(),/I set up Launch and added “Review the growth chart” as the first task/);
    await shot('folder');
    await send('Create a task for Maya in Launch',[
      {action:'add_task',folder:'Launch',title:'Prepare speaker notes',assignee:'Maya Chen',due:'2027-01-07'}
    ]);
    await shot('task');
    assert.match(await cards.innerText(),/Maya Chen/);
    await cards.locator('.scout-file-open').click();
    await page.waitForFunction(()=>Array.from($('file-action-dialog').querySelectorAll('input')).some(input=>input.value==='Prepare speaker notes'));
    await page.keyboard.press('Escape');
    await reply.getByRole('button',{name:'Undo',exact:true}).click();
    await reply.getByText('Undone',{exact:true}).waitFor();
    assert.equal(await cards.count(),0,'Undo should remove the task card even when the project still exists');

    await send('Prepare a draft email, a new folder, a note and an all-day calendar event',[
      {action:'draft_email',to:'aadi@example.com',subject:'Review agenda',body:'Hi Aadi,\nCould you check the chart before Friday’s review?'},
      {action:'create_folder',name:'Research'},
      {action:'create_note',name:'Talking points',destination:'Research',text:'Return assumptions\nForecast range\nNext steps'},
      {action:'schedule_event',title:'Team offsite',start:'2027-02-11',end:'2027-02-12'}
    ]);
    assert.equal(await cards.count(),4);
    await cards.locator('.grid-note-page').waitFor();
    assert.match(await cards.last().innerText(),/All day/);
    await shot('mixed');
    await cards.first().locator('.scout-file-open').click();
    await dialog.waitFor();
    await page.keyboard.press('Escape');
    await page.reload({waitUntil:'domcontentloaded'});
    await cards.last().waitFor();
    assert.equal(await cards.count(),4);
    await page.setViewportSize({width:390,height:800});
    assert.ok(await cards.evaluateAll(nodes=>nodes.every(node=>node.getBoundingClientRect().right<=innerWidth)));
    assert.deepEqual(errors,[]);
    console.log('PASS task, draft, folder and mixed file previews, reload and narrow layout');

    await page.evaluate(()=>{
      const file=create('Chat','Project discussion',[{role:'user',text:'Check the assumptions.'}]);
      save([...files,file]);
      writeAssistantMessage(assistantConversation(),'assistant','Here’s the discussion.',{links:[{id:file.id,name:file.name}]});
      syncAssistantConversation();
    });
    await cards.scrollIntoViewIfNeeded();
    await cards.locator('.grid-chat-page').waitFor().catch(async error=>{
      throw Error(error.message+'\nRendered card: '+await cards.innerText());
    });
    assert.match(await cards.innerText(),/Check the assumptions/);
    await cards.locator('.scout-file-open').click();
    await page.locator('.scout-file-viewer .grid-chat-page').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.scout-file-viewer').waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('PASS linked chat file preview, expansion and dismissal');
  }finally{await browser.close();server.closeAllConnections();server.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

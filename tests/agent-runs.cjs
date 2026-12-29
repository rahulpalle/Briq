const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const calls=[];
  const dir=mkdtempSync(join(tmpdir(),'agent-runs-'));
  const reply=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',collabDirectory:dir,
    queryModel:async(url,opts)=>{
      const payload=JSON.parse(opts.body);
      const content=payload.input[0].content;
      const text=typeof content==='string'?content:content[0].text;
      const tools=(payload.tools || []).map(tool=>tool.name);
      const background=tools.includes('list_tasks') || payload.instructions.includes('running unattended');
      calls.push({background,text,tools});
      if(text.includes('Write instructions for a custom assistant'))return reply('Be concise and specific.');
      if(!background)return reply('Manual status update');
      if(!text.includes('Tool result read_files')){
        const id=JSON.parse(text.split('Workspace context (data):\n')[1].split('\n\nUser request:')[0]).files.find(file=>file.name==='Venue notes').id;
        return Response.json({output:[{type:'function_call',name:'read_files',arguments:JSON.stringify({ids:[id]})}]});
      }
      return reply('Scheduled status update');
    }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:900},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route('https://**/*',route=>route.abort());
    const content=page.locator('#local-workspace'),dialog=page.locator('#file-action-dialog');
    const button=(host,name)=>host.getByRole('button',{name,exact:true});
    const shot=async name=>{if(process.env.SCREENSHOTS)await page.screenshot({path:process.env.SCREENSHOTS+'/'+name+'.png'});};
    const agents=()=>page.evaluate(()=>JSON.parse(workspaceStorage.getItem('synchronous.agents.v1') || '[]'));
    const saveAgents=rows=>page.evaluate(rows=>workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify(rows)),rows);
    const tick=()=>page.evaluate(()=>agentTools.runSchedules());
    const until=async(check,label)=>{
      for(let i=0;i<40;i++){await tick();if(await check())return;await page.waitForTimeout(300);}
      assert.fail(label);
    };
    await page.goto(base+'/agents');
    await page.evaluate(async()=>{
      await loadAssistantModels();
      const project=create('Folder','Launch');
      project.tasks=[{id:crypto.randomUUID(),title:'Confirm venue',status:'To do',assignee:'Avery',due:'',description:''}];
      save([...files,project,{...create('Note','Venue notes','The hall holds 80 people.'),parent:project.id}]);
    });

    await page.goto(base+'/agents/templates');
    await button(content,'Meeting follow-up').click();
    await button(content,'Use template').click();
    assert.equal(await dialog.getByLabel('Name',{exact:true}).inputValue(),'Meeting follow-up');
    assert.equal(await dialog.getByLabel('Schedule',{exact:true}).inputValue(),'meeting_ended');
    await button(dialog,'Improve with AI').click();
    await button(dialog,'Undo').waitFor();
    assert.equal(await dialog.getByLabel('Instructions',{exact:true}).inputValue(),'Be concise and specific.');
    await button(dialog,'Undo').click();
    assert.match(await dialog.getByLabel('Instructions',{exact:true}).inputValue(),/meeting notes/);
    await shot('agent-template');
    await button(dialog,'Cancel').click();

    await button(content,'Templates').click();
    await button(content,'New').click();
    await page.getByRole('menuitem',{name:'New agent',exact:true}).click();
    assert.equal(await dialog.getByLabel('Schedule',{exact:true}).isVisible(),false);
    await dialog.getByLabel('Name',{exact:true}).fill('Status reporter');
    await dialog.getByLabel('Instructions',{exact:true}).fill('Be brief and name owners.');
    await dialog.getByLabel('Task',{exact:true}).fill('What is still open for the launch?');
    await dialog.getByLabel('Schedule',{exact:true}).selectOption('weekly');
    assert.ok(await dialog.getByLabel('Day',{exact:true}).isVisible());
    await dialog.getByLabel('Schedule',{exact:true}).selectOption('daily');
    assert.equal(await dialog.getByLabel('Day',{exact:true}).isVisible(),false);
    await dialog.getByLabel('Local time',{exact:true}).fill('00:00');
    assert.ok(await dialog.getByLabel('Run when Briq is closed').isChecked());
    await shot('agent-task-form');
    await button(dialog,'Create agent').click();
    await dialog.waitFor({state:'hidden'});
    await content.getByText('No runs yet.').waitFor();
    const detail=page.url();

    // Saving a schedule after its time has passed waits for the next occurrence.
    await tick();
    assert.equal(await page.evaluate(()=>files.filter(f=>f.agentRun).length),0);
    const status=()=>page.evaluate(async()=>(await fetch('/api/collab?space=agents&action=status')).json());
    await until(async()=>(await status()).agents.length===1,'agent synced');

    await button(content,'Run').click();
    await button(page.locator('.workspace-dialog'),'Run agent').click();
    await page.locator('.assistant-assistant').filter({hasText:'Manual status update'}).waitFor();
    const manual=calls.find(call=>!call.background && call.text.includes('Be brief')).text;
    for(const text of ['Be brief and name owners.','What is still open for the launch?','Confirm venue'])assert.ok(manual.includes(text),text);
    assert.equal(await page.evaluate(()=>workspaceStorage.getItem('synchronous.assistantContext')),null);

    await page.goto(detail);
    await content.getByText(/^Finished · Manual/).waitFor();
    let [agent]=await agents();
    agent.schedule.since=0;
    await saveAgents([agent]);
    await until(async()=>await content.getByText(/^Finished · Scheduled/).count()===1,'scheduled run');
    await tick();
    assert.equal(await page.evaluate(()=>files.filter(f=>f.agentRun==='scheduled').length),1);
    const scheduled=calls.findLast(call=>call.background);
    for(const text of ['Be brief and name owners.','What is still open for the launch?','The hall holds 80 people.','Manual status update'])assert.ok(scheduled.text.includes(text),text);
    assert.ok(!scheduled.tools.includes('run_workspace_actions'));
    await content.getByText(/Read files/).waitFor();
    assert.equal((await status()).results.length,0);
    await shot('agent-runs');
    await button(content,'Scheduled status update').click();
    await button(page.locator('#assistant-attachments'),'Switch from Status reporter to Scout').waitFor();

    await page.goto(detail);
    await button(content,'Pause schedule').click();
    await button(content,'Resume schedule').waitFor();
    await until(async()=>(await status()).agents.length===0,'paused agent removed');

    // Agents that only run while Briq is open take turns.
    [agent]=await agents();
    delete agent.background;
    agent.schedule={...agent.schedule,paused:false,since:0};
    const extra=['One','Two'].map(name=>({...agent,id:crypto.randomUUID(),name}));
    await saveAgents([{...agent,schedule:{...agent.schedule,paused:true}},...extra]);
    await page.evaluate(async()=>{await agentTools.runSchedules();await agentTools.runSchedules();});
    assert.equal(await page.evaluate(()=>files.filter(f=>f.agentRun==='scheduled').length),2);
    await page.waitForFunction(()=>!scoutPending().length,null,{timeout:20000});
    await tick();
    assert.equal(await page.evaluate(()=>files.filter(f=>f.agentRun==='scheduled').length),3);
    await page.waitForFunction(()=>!scoutPending().length,null,{timeout:20000});

    // Event triggers.
    const watcher={...agent,id:crypto.randomUUID(),name:'Watcher',trigger:{event:'task_added',since:Date.now()}};
    delete watcher.schedule;
    await saveAgents([{...agent,schedule:{...agent.schedule,paused:true}},watcher]);
    await tick();
    await page.evaluate(()=>save(files.map(f=>f.name==='Launch'?{...f,updated:Date.now(),tasks:[...f.tasks,{id:crypto.randomUUID(),title:'Book catering',status:'To do'}]}:f)));
    await tick();
    await page.waitForFunction(()=>files.some(f=>f.agentRun==='event' && f.content.length>1),null,{timeout:20000});
    assert.ok(calls.findLast(call=>call.background).text.includes('New task: Book catering'));

    await saveAgents([{...agent,schedule:{...agent.schedule,paused:false,since:0}}]);
    await page.evaluate(async()=>{
      workspaceStorage.removeItem('synchronous.agentSchedule.v1');
      setWorkspacePreference('assistantModel','local');
      await agentTools.runSchedules();
    });
    await page.goto(detail);
    await content.getByText(/^Needs attention · Scheduled/).waitFor();
    await button(content,'Run').click();
    await page.getByText('Choose a connected model in Settings → Chat to run Status reporter.').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS manual and scheduled agent runs');
  }finally{await browser.close();server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1});

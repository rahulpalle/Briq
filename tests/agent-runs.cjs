const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const calls=[];
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',
    queryModel:async(url,opts)=>{
      const payload=JSON.parse(opts.body);
      const content=payload.input[0].content;
      calls.push({background:!payload.tools,text:typeof content==='string'?content:content[0].text});
      const text=payload.tools?'Manual status update':'Scheduled status update';
      return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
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
    await page.goto(base+'/agents/agents');
    await page.evaluate(async()=>{
      await loadAssistantModels();
      const project=create('Folder','Launch');
      project.tasks=[{id:crypto.randomUUID(),title:'Confirm venue',status:'To do',assignee:'Avery',due:'',description:''}];
      save([...files,project,{...create('Note','Venue notes','The hall holds 80 people.'),parent:project.id}]);
    });
    await button(content,'New agent').click();
    assert.equal(await dialog.getByLabel('Schedule',{exact:true}).isVisible(),false);
    await dialog.getByLabel('Name',{exact:true}).fill('Status reporter');
    await dialog.getByLabel('Instructions',{exact:true}).fill('Be brief and name owners.');
    await dialog.getByLabel('Task',{exact:true}).fill('What is still open for the launch?');
    await dialog.getByLabel('Schedule',{exact:true}).selectOption('weekly');
    assert.ok(await dialog.getByLabel('Day',{exact:true}).isVisible());
    await dialog.getByLabel('Schedule',{exact:true}).selectOption('daily');
    assert.equal(await dialog.getByLabel('Day',{exact:true}).isVisible(),false);
    await dialog.getByLabel('Local time',{exact:true}).fill('00:00');
    await shot('agent-task-form');
    await button(dialog,'Create agent').click();
    await dialog.waitFor({state:'hidden'});
    await content.getByText('No runs yet.').waitFor();
    const detail=page.url();

    // Saving a schedule after its time has passed waits for the next occurrence.
    await page.evaluate(()=>agentTools.runSchedules());
    assert.equal(await page.evaluate(()=>files.filter(f=>f.agentRun).length),0);

    await button(content,'Run').click();
    await button(page.locator('.workspace-dialog'),'Run agent').click();
    await page.locator('.assistant-assistant').filter({hasText:'Manual status update'}).waitFor();
    const manual=calls.find(call=>!call.background).text;
    for(const text of ['Be brief and name owners.','What is still open for the launch?','Confirm venue'])assert.ok(manual.includes(text),text);
    assert.equal(await page.evaluate(()=>workspaceStorage.getItem('synchronous.assistantContext')),null);

    await page.goto(detail);
    await content.getByText(/^Finished · Manual/).waitFor();
    await page.evaluate(async()=>{
      const [agent]=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'));
      agent.schedule.since=0;
      workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify([agent]));
      await Promise.all([agentTools.runSchedules(),agentTools.runSchedules()]);
      await agentTools.runSchedules();
    });
    await content.getByText(/^Finished · Scheduled/).waitFor({timeout:20000});
    assert.equal(await page.evaluate(()=>files.filter(f=>f.agentRun==='scheduled').length),1);
    const scheduled=calls.find(call=>call.background).text;
    for(const text of ['Be brief and name owners.','What is still open for the launch?','Confirm venue','The hall holds 80 people.'])assert.ok(scheduled.includes(text),text);
    await shot('agent-runs');
    await button(content,'Scheduled status update').click();
    await button(page.locator('#assistant-attachments'),'Switch from Status reporter to Scout').waitFor();

    // Agents due together run one after another.
    await page.evaluate(async()=>{
      const [agent]=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'));
      const extra=['One','Two'].map(name=>({...agent,id:crypto.randomUUID(),name}));
      workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify([agent,...extra]));
      await agentTools.runSchedules();
      await agentTools.runSchedules();
    });
    assert.equal(await page.evaluate(()=>files.filter(f=>f.agentRun==='scheduled').length),2);
    await page.waitForFunction(()=>!scoutPending().length,null,{timeout:20000});
    await page.evaluate(()=>agentTools.runSchedules());
    assert.equal(await page.evaluate(()=>files.filter(f=>f.agentRun==='scheduled').length),3);
    await page.waitForFunction(()=>!scoutPending().length,null,{timeout:20000});
    await page.evaluate(()=>{
      const [agent]=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'));
      workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify([agent]));
      save(files.filter(f=>!/^(One|Two) · /.test(f.name)));
    });

    await page.goto(detail);
    await button(content,'Pause schedule').click();
    await button(content,'Resume schedule').waitFor();
    await page.evaluate(async()=>{
      workspaceStorage.removeItem('synchronous.agentSchedule.v1');
      await agentTools.runSchedules();
    });
    assert.equal(await page.evaluate(()=>files.filter(f=>f.agentRun==='scheduled').length),1);

    await page.evaluate(async()=>{
      const [agent]=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'));
      agent.schedule.paused=false;
      workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify([agent]));
      setWorkspacePreference('assistantModel','local');
      await agentTools.runSchedules();
    });
    await page.goto(detail);
    await content.getByText(/^Needs attention · Scheduled/).waitFor();
    await button(content,'Run').click();
    await page.getByText('Choose a connected model in Settings → Chat to run Status reporter.').waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS manual and scheduled agent runs');
  }finally{await browser.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});

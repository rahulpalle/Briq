const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const calls=[];
  const dir=mkdtempSync(join(tmpdir(),'automations-'));
  const reply=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',collabDirectory:dir,
    queryModel:async(url,opts)=>{
      const payload=JSON.parse(opts.body);
      const content=payload.input[0].content;
      const text=typeof content==='string'?content:content[0].text;
      const background=payload.instructions.includes('running unattended');
      calls.push({background,text});
      if(!background)return reply('Manual automation result');
      if(text.includes('Log or update CRM records')){
        if(!text.includes('Tool result read_crm'))return Response.json({output:[{type:'function_call',name:'read_crm',arguments:'{"query":""}'}]});
        return reply(JSON.stringify({text:'One new lead and a deal update.',crm:[
          {kind:'person',name:'Lee Park',email:'lee@acme.test',company:'Acme',notes:'Asked for pricing.'},
          {kind:'deal',name:'Acme renewal',stage:'Won',notes:'Signed the order form.'}]}));
      }
      return reply(payload.instructions.includes('NOTHING_TO_REPORT')?'NOTHING_TO_REPORT':'Follow up with Sam.');
    }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try{
    const page=await browser.newPage({viewport:{width:1280,height:860},colorScheme:'dark',reducedMotion:'reduce'});
    await page.addInitScript(()=>{if(self===top && !localStorage.getItem('synchronous.theme'))localStorage.setItem('synchronous.theme','dark');});
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    page.setDefaultTimeout(10000);
    await page.route('https://**/*',route=>route.abort());
    const content=page.locator('#local-workspace'),dialog=page.locator('#file-action-dialog');
    const button=(host,name)=>host.getByRole('button',{name,exact:true});
    const choose=async(name,root=page)=>{
      await button(root.locator('.agents-bar'),name==='New automation'?'New':'Agent list options').click();
      await root.getByRole('menuitem',{name,exact:true}).click();
    };
    const toggle=(name,checked)=>content.getByRole('switch',{name,exact:true,...(checked===undefined?{}:{checked})});
    const shot=async name=>{if(process.env.SCREENSHOTS)await page.screenshot({path:process.env.SCREENSHOTS+'/'+name+'.png'});};
    const agents=()=>page.evaluate(()=>JSON.parse(workspaceStorage.getItem('synchronous.agents.v1') || '[]'));
    const connectMail=()=>page.evaluate(()=>{
      getMailAccounts=async()=>[{provider:'gmail',connected:true,configured:true,email:'me@example.com'}];
      const date=new Date().toISOString();
      accountRequest=async(provider,action)=>({items:action.includes('folder=sent')?
        [{id:'s1',threadId:'t1',from:'me@example.com',to:'sam@example.com',subject:'Budget question',date,preview:'Any update?'}]:
        [{id:'m1',threadId:'t2',from:'Lee Park <lee@acme.test>',subject:'Pricing for Acme',date,unread:true,preview:'Can you send pricing?'}]});
    });
    const turnOn=async name=>{
      await toggle(name,false).click();
      await button(dialog,'Turn on').click();
      await dialog.waitFor({state:'hidden'});
      await toggle(name,true).waitFor();
    };

    await page.goto(base+'/agents/automations');
    await toggle('Daily admin check',false).waitFor();
    assert.equal((await agents()).length,0);
    const rows=content.locator('.automation-row');
    const checkRows=async compact=>{
      assert.ok(await rows.count());
      assert.ok(await rows.evaluateAll((entries,small)=>entries.every(entry=>{
        const rect=selector=>entry.querySelector(selector).getBoundingClientRect();
        const face=rect('.agents-face'),name=rect('strong'),task=rect('small'),time=rect('.automation-timing');
        const toggle=rect('[role=switch]'),more=rect('.automation-icon');
        return face.right<=name.left && name.right<=time.left && toggle.right<=more.left &&
          (small?task.top>=name.bottom && toggle.top>=time.bottom:
            name.right<=task.left && task.right<=time.left && time.right<=toggle.left);
      }),compact));
    };
    await checkRows(false);
    assert.equal(await content.locator('.automation-tabs,.automation-bar,.tool-header').count(),0);
    assert.equal(await content.getByText(/Turn on an automation to start/).count(),0);
    await shot('automations-start');
    await button(content,'Preview Daily admin check').click();
    await button(content,'Set up').click();
    await dialog.getByText(/No mailbox is connected/).waitFor();
    await button(dialog,'Cancel').click();
    await button(content,'Automations').click();
    assert.equal((await agents()).length,0);

    await page.evaluate(async()=>{
      await loadAssistantModels();
      await crmCommit([],[{id:'c1',kind:'company',name:'Acme'},{id:'d1',kind:'deal',name:'Acme renewal',stage:'Proposal',companyId:'c1',notes:''}]);
    });
    await connectMail();
    await turnOn('Follow-up digest');
    await toggle('VIP contact alerts').click();
    await dialog.getByLabel('VIP contacts').fill('lee@acme.test');
    await shot('automations-setup');
    await button(dialog,'Turn on').click();
    await toggle('VIP contact alerts',true).waitFor();
    const vip=(await agents())[1];
    assert.equal(vip.trigger.match,'lee@acme.test');
    assert.equal(vip.quiet,true);
    assert.match(vip.task,/lee@acme.test/);

    await toggle('Follow-up digest').click();
    await toggle('Follow-up digest',false).waitFor();
    assert.equal((await agents())[0].schedule.paused,true);
    await page.keyboard.press('Enter');
    await toggle('Follow-up digest',true).waitFor();
    await shot('automations-mine');

    await choose('Library');
    await page.waitForURL(base+'/agents/automations/library');
    await button(content,'Open Follow-up digest').waitFor();
    await shot('automations-library');
    const search=content.getByLabel('Search automations');
    await search.fill('zzzz');
    await content.getByText('No matching automations').waitFor();
    await search.fill('crm auto');
    assert.equal(await content.locator('.automation-card').count(),1);
    await button(content,'Add CRM auto-log').click();
    await dialog.getByLabel('Run when Briq is closed').uncheck();
    await button(dialog,'Customize').click();
    assert.equal(await dialog.getByLabel('Run when Briq is closed').isChecked(),false);
    assert.ok(await dialog.getByLabel('CRM records').isChecked());
    await shot('automations-editor');
    await button(dialog,'Create automation').click();
    await page.waitForURL(base+'/agents/automations');
    await toggle('CRM auto-log',true).waitFor();

    await choose('New automation');
    await dialog.getByLabel('Name',{exact:true}).fill('Quiet check');
    await dialog.getByLabel('Task',{exact:true}).fill('Tell me if anything broke.');
    await dialog.getByLabel('Stay quiet when there is nothing to report').check();
    await dialog.getByLabel('Run when Briq is closed').uncheck();
    await button(dialog,'Create automation').click();
    await toggle('Quiet check',true).waitFor();

    // Run the two local automations now.
    await page.evaluate(()=>{
      const rows=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'));
      for(const row of rows)if(row.template==='crm-log' || row.name==='Quiet check')row.schedule={repeat:'daily',time:'00:00',day:1,since:0};
      workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify(rows));
    });
    for(let i=0;i<60;i++){
      await page.evaluate(()=>agentTools.runSchedules());
      const state=await page.evaluate(()=>({done:Object.keys(JSON.parse(workspaceStorage.getItem('synchronous.agentSchedule.v1') || '{}')).length,pending:scoutPending().length}));
      if(state.done===2 && !state.pending)break;
      await page.waitForTimeout(300);
    }
    assert.ok(calls.some(call=>call.background && call.text.includes('Tell me if anything broke.')));
    assert.ok(calls.some(call=>call.background && call.text.includes('Acme renewal')));
    assert.deepEqual(await page.evaluate(()=>files.filter(f=>f.agentRun).map(f=>f.name.split(' · ')[0])),['CRM auto-log']);
    assert.equal(await page.evaluate(()=>crmRead().length),2);
    await content.getByText('Ready for review').waitFor();
    await button(content,'View CRM auto-log').click();
    await button(content,'Automations').click();
    await page.waitForURL(base+'/agents/automations');
    await button(content,'View CRM auto-log').click();
    await button(content,'One new lead and a deal update.').click();
    await button(page,'Review CRM changes').click();
    await button(page,'Save to CRM').click();
    await page.getByText('Saved 2 changes to CRM.').waitFor();
    const records=await page.evaluate(()=>crmRead());
    assert.equal(records.find(r=>r.kind==='person').companyId,'c1');
    assert.equal(records.find(r=>r.id==='d1').stage,'Won');

    // A manual run of an email-only automation includes email.
    await page.goto(base+'/agents/automations');
    await connectMail();
    await button(content,'View Follow-up digest').click();
    await button(content,'Run now').click();
    await button(page.locator('.workspace-dialog'),'Run agent').click();
    await page.locator('.assistant-assistant').filter({hasText:'Manual automation result'}).waitFor();
    const manual=calls.findLast(call=>!call.background).text;
    for(const text of ['Pricing for Acme','Budget question'])assert.ok(manual.includes(text),text);

    await page.goto(base+'/agents/automations');
    await button(content,'Options for Quiet check').click();
    await page.getByRole('menuitem',{name:'Delete',exact:true}).click();
    await button(page.locator('.workspace-dialog'),'Delete').click();
    await toggle('Quiet check').waitFor({state:'detached'});
    await page.waitForURL(base+'/agents/automations');
    await page.evaluate(()=>localStorage.setItem('synchronous.theme','light'));
    await page.reload();
    await toggle('CRM auto-log',true).waitFor();
    await shot('automations-light');
    await page.setViewportSize({width:390,height:800});
    await page.waitForTimeout(300);
    await checkRows(true);
    await shot('automations-mobile');
    assert.ok(await content.locator('.tool-page').evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    await choose('Hide suggestions');
    await toggle('Daily admin check').waitFor({state:'detached'});
    await choose('Show suggestions');
    await toggle('Daily admin check').waitFor();
    await page.setViewportSize({width:1280,height:860});
    await button(page.locator('#contextual-browser'),'Agents').click();
    await page.waitForURL(base+'/agents');
    await page.waitForTimeout(500);
    await button(page.locator('#contextual-browser'),'Automations').click();
    await page.waitForURL(base+'/agents/automations');
    const frame=await button(content,'Agent list options').isVisible()?page:page.frameLocator('iframe.live-tab-body[data-nav-active]');
    await choose('Library',frame);
    await page.waitForURL(base+'/agents/automations/library');
    await button(frame,'Add Industry news brief').click();
    await frame.locator('#file-action-dialog').getByLabel('Topic to follow').fill('commercial solar');
    await button(frame.locator('#file-action-dialog'),'Turn on').click();
    await frame.getByRole('switch',{name:'Industry news brief',checked:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log('PASS automations page, library, suggestions, quiet runs and CRM review');
  }finally{await browser.close();server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1});

const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=mkdtempSync(join(tmpdir(),'agent-connect-'));
  const reply=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text:typeof text==='string'?text:JSON.stringify({files:[],tasks:[],...text})}]}]});
  const use=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const posts=[],sent=[],archived=[],threads=[];
  const upstream=async(target,opts)=>{
    const url=new URL(String(target)),path=url.pathname;
    if(url.hostname==='oauth2.googleapis.com')return Response.json({access_token:'tok',expires_in:3600});
    if(path.endsWith('/profile'))return Response.json({emailAddress:'me@example.com'});
    if(url.hostname==='www.googleapis.com')return Response.json({id:'me@example.com',items:[{id:'ev1',summary:'Board sync',
      start:{dateTime:new Date(Date.now()+3600000).toISOString()},end:{dateTime:new Date(Date.now()+7200000).toISOString()}}]});
    if(path.endsWith('/drafts/send')){sent.push(JSON.parse(opts.body));return Response.json({id:'s1'});}
    if(path.endsWith('/drafts')){threads.push(JSON.parse(opts.body).message.threadId);return Response.json({id:'d1'});}
    if(path.endsWith('/modify')){archived.push(path.split('/').at(-2));return Response.json({});}
    if(path.endsWith('/messages'))return Response.json({messages:url.searchParams.get('labelIds')==='INBOX'?[{id:'promo1'}]:[]});
    if(path.endsWith('/messages/promo1'))return Response.json({id:'promo1',threadId:'t1',labelIds:['INBOX'],internalDate:String(Date.now()-3600000),snippet:'Sale',
      payload:{mimeType:'text/plain',headers:[{name:'Subject',value:'Weekend sale'},{name:'From',value:'Shop <shop@store.com>'}]}});
    return Response.json({messagesUnread:0});
  };
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',collabDirectory:dir,
    calendarOptions:{env:{SYNCHRONOUS_GOOGLE_CLIENT_ID:'c',SYNCHRONOUS_GOOGLE_CLIENT_SECRET:'s'},upstream},
    agentFetch:async(url,opts)=>{
      url=new URL(url);
      if(url.hostname==='api.stripe.com')return Response.json({data:[{paid:true,status:'succeeded',currency:'usd',amount:420000,created:Math.floor(Date.now()/1000)-120}],has_more:false});
      if(url.hostname==='hooks.slack.com'){posts.push(JSON.parse(opts.body).text);return new Response('ok');}
      return new Response('nope',{status:404});
    },
    queryModel:async(url,opts)=>{
      const payload=JSON.parse(opts.body),content=payload.input[0].content,text=typeof content==='string'?content:content[0].text;
      const background=payload.instructions.includes('running unattended');
      if(text.includes('from Stripe')){
        if(!text.includes('Tool result read_app'))return use('read_app',{app:'app1',topic:'revenue',period:'last_7_days',find:''});
        const body='Revenue is $'+JSON.parse(text.split('Tool result read_app')[1].split('\n')[1]).current.net.USD+'.';
        return reply(background?{text:body,deliver:{subject:'Revenue',body}}:'Manual: '+body);
      }
      if(text.includes('Archive the clear'))return text.includes('Tool result read_mail')?reply({text:'One promo to clear.',archive:[{ref:'e1',reason:'Promotion'}]}):use('read_mail',{query:'',page:1});
      if(text.includes('Log or update CRM'))return reply({text:'Logged a lead.',crm:[{kind:'person',name:'Lee Park',email:'lee@acme.test',notes:'Asked for pricing.'}]});
      if(text.includes('Prepare email replies'))return payload.input.some(row=>row.type==='function_call_output')?
        reply({text:'One reply is ready.',send:[{kind:'email',to:'shop@store.com',subject:'Re: Weekend sale',body:'Thanks, is Friday included?',replyTo:'e1'}]}):
        Response.json({output:[{type:'function_call',call_id:'native1',name:'read_mail',arguments:'{"query":"","page":1}'}]});
      if(text.includes('room update'))return reply({text:'Room update ready',deliver:{subject:'',body:'Hello from the automation'}});
      return reply({text:'Morning brief for today.',deliver:{subject:'Brief',body:'Morning brief for today.'}});
    }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try{
    const context=await browser.newContext({viewport:{width:1280,height:900},colorScheme:'dark',reducedMotion:'reduce'});
    for(const path of ['/api/accounts/gmail','/api/calendars/google']){
      const start=await context.request.get(base+path+'/connect',{maxRedirects:0});
      const state=new URL(start.headers().location).searchParams.get('state');
      assert.equal((await context.request.get(base+path+'/callback?code=c&state='+state,{maxRedirects:0})).status(),302);
    }
    const page=await context.newPage();
    await page.addInitScript(()=>{if(self===top && !localStorage.getItem('synchronous.theme'))localStorage.setItem('synchronous.theme','dark');});
    const errors=[];
    page.on('pageerror',e=>{errors.push(e.message);console.error(e.message);});
    page.setDefaultTimeout(10000);
    await page.route('https://**/*',route=>route.abort());
    const content=page.locator('#local-workspace'),dialog=page.locator('#file-action-dialog'),ask=page.locator('.workspace-dialog');
    const button=(host,name)=>host.getByRole('button',{name,exact:true});
    const choose=async(name,root=page)=>{
      await button(root.locator('.agents-bar'),name==='New automation'?'New':'Agent list options').click();
      await root.getByRole('menuitem',{name,exact:true}).click();
    };
    const label=name=>dialog.getByLabel(name,{exact:true});
    const shot=async name=>{if(process.env.SCREENSHOTS)await page.screenshot({path:process.env.SCREENSHOTS+'/'+name+'.png'});};
    const agents=()=>page.evaluate(()=>JSON.parse(workspaceStorage.getItem('synchronous.agents.v1') || '[]'));
    const connections=()=>page.evaluate(()=>agentAutomation.request('connections'));
    const until=async(check,what)=>{
      for(let i=0;i<50;i++){await page.evaluate(()=>agentTools.runSchedules());if(await check())return;await page.waitForTimeout(300);}
      assert.fail(what);
    };
    const makeDue=names=>page.evaluate(names=>{
      const rows=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'));
      for(const row of rows)if(names.includes(row.name)){
        const at=new Date(Date.now()-120000);
        row.schedule={repeat:'daily',time:[at.getHours(),at.getMinutes()].map(n=>String(n).padStart(2,'0')).join(':'),day:1,since:Date.now()-300000};
      }
      workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify(rows));
    },names);
    const result=name=>page.evaluate(name=>files.find(f=>f.agentRun==='scheduled' && f.name.startsWith(name))?.content[1],name);
    const openRun=name=>page.evaluate(name=>openScoutHome(files.find(f=>f.agentRun && f.name.startsWith(name)).id),name);

    await page.goto(base+'/agents/automations');
    await choose('Apps');
    await page.waitForURL(base+'/agents/automations/apps');
    await button(content,'Connect Stripe').waitFor();
    await shot('apps-empty');
    await button(content,'Connect Stripe').click();
    await label('Restricted API key').fill('sk_live_abcdefghijklmnop');
    await button(dialog,'Connect').click();
    await dialog.getByText(/Use a restricted key/).waitFor();
    await label('Restricted API key').fill('rk_live_abcdefghijklmnop');
    await shot('apps-connect');
    await button(dialog,'Connect').click();
    await button(content,'Check Stripe').click();
    await page.getByText('Stripe is working.').waitFor();
    await ask.getByRole('button').last().click();

    // Set up a revenue report and connect Slack from inside its form.
    await choose('Library');
    await button(content,'Add Daily revenue report').click();
    await dialog.getByRole('checkbox',{name:'Stripe',checked:true}).waitFor();
    await button(dialog,'Connect Slack, texts, or another app').click();
    await label('Webhook address').fill('https://hooks.slack.com/services/T1/B2/xyz');
    await label('Name for this connection (optional)').fill('#revenue');
    await label('Webhook address').press('Enter');
    await label('Before sending').waitFor();
    assert.match(await label('Send the result to').locator(':checked').textContent(),/#revenue \(Slack\)/);
    await label('Before sending').selectOption('auto');
    await dialog.getByText(/goes straight to #revenue/).waitFor();
    await shot('setup-delivery');
    await button(dialog,'Turn on').click();
    await dialog.waitFor({state:'hidden'});
    let [revenue]=await agents();
    assert.equal(revenue.apps[0].name,'Stripe');
    assert.equal(revenue.linked,true);
    assert.ok(!JSON.stringify(revenue).includes('abcdefghijklmnop'));
    assert.equal((await connections()).grants[0].delivery.mode,'auto');
    await content.locator('.automation-timing[title*="Sends to #revenue (Slack)"]').waitFor();
    await shot('mine-delivery');

    await button(content,'View Daily revenue report').click();
    await content.getByText('Sends each result to #revenue (Slack) automatically.').waitFor();
    // Editing the task in the same form carries the approval forward.
    await button(content,'Edit').click();
    await label('Before sending').waitFor();
    assert.equal(await label('Before sending').inputValue(),'auto');
    await label('Task').fill((await label('Task').inputValue())+' Keep it short.');
    await button(dialog,'Save changes').click();
    await dialog.waitFor({state:'hidden'});
    assert.equal((await connections()).grants[0].stale,false);

    await button(content,'Run now').click();
    await ask.getByText(/Only automatic runs send/).waitFor();
    await button(ask,'Run agent').click();
    await page.locator('.assistant-assistant').filter({hasText:'Manual: Revenue is $4200.'}).waitFor();
    assert.equal(posts.length,0);

    // Review-mode email, cleanup, automatic CRM and a Briq conversation.
    await page.goto(base+'/agents/automations/library');
    await button(content,'Add Morning brief email').waitFor();
    await page.evaluate(async()=>{await loadAssistantModels();await getCalendarAccounts();});
    await button(content,'Add Morning brief email').click();
    await label('Recipients').waitFor();
    assert.equal(await label('Recipients').inputValue(),'me@example.com');
    await button(dialog,'Turn on').click();
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual((await agents())[1].access,['calendar']);

    await page.goto(base+'/agents/automations/library');
    await button(content,'Add Weekly inbox cleanup').click();
    await dialog.getByLabel('Archive suggested emails automatically').waitFor();
    await button(dialog,'Turn on').click();
    await dialog.waitFor({state:'hidden'});
    await page.goto(base+'/agents/automations/library');
    await button(content,'Add CRM auto-log').click();
    await dialog.getByLabel('Save suggested CRM changes automatically').check();
    await button(dialog,'Turn on').click();
    await dialog.waitFor({state:'hidden'});

    await page.evaluate(async()=>{
      await collabRequest('enter',{}, {user:'owneruser',name:'Owner'});
      await collabRequest('create',{}, {id:crypto.randomUUID(),kind:'channel',visibility:'private',name:'teamroom',members:[]});
    });
    await choose('New automation');
    await label('Name').fill('Room poster');
    await label('Task').fill('Write a room update.');
    await label('Send the result to').selectOption({label:'teamroom'});
    await label('Before sending').selectOption('auto');
    await label('Reads from').selectOption('');
    await button(dialog,'Create automation').click();
    await dialog.waitFor({state:'hidden'});

    const names=['Daily revenue report','Morning brief email','Weekly inbox cleanup','CRM auto-log','Room poster'];
    await makeDue(names);
    await until(async()=>(await Promise.all(names.map(result))).every(Boolean),'scheduled results');
    assert.deepEqual(posts,['Revenue is $4200.']);
    assert.ok(await page.evaluate(async()=>{
      const {rooms}=await collabRequest('inbox');
      return JSON.stringify(await collabRequest('history',{room:rooms.find(r=>r.name==='teamroom').id})).includes('Hello from the automation');
    }));
    assert.equal(await page.evaluate(()=>crmRead()[0]?.name),'Lee Park');
    await content.locator('.automation-timing[title$=" · Sent"]').first().waitFor();

    await openRun('Morning brief email');
    await button(page,'Review and send').click();
    await shot('review-delivery');
    await button(page,'Send email').click();
    await page.getByText('Sent to me@example.com.').waitFor();
    assert.equal(sent.length,1);
    await openRun('Weekly inbox cleanup');
    await button(page,'Review emails to archive').click();
    await button(page,'Archive').click();
    await page.getByText('Archived 1 email.').waitFor();
    assert.deepEqual(archived,['promo1']);

    // A change made elsewhere puts automatic sending on hold.
    [revenue]=await agents();
    await page.evaluate(()=>{const rows=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'));rows[0].task+=' Also add refunds.';workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify(rows));});
    await page.goto(base+'/agents/automations');
    await until(async()=>await content.getByText('Approve again').count()===1,'stale approval');
    await button(content,'View Daily revenue report').click();
    await button(content,'Edit').click();
    await dialog.getByLabel('Approve automatic actions again').check();
    await shot('approve-again');
    await button(dialog,'Save changes').click();
    await dialog.waitFor({state:'hidden'});
    assert.equal((await connections()).grants.find(g=>g.id===revenue.id).stale,false);

    // Pausing keeps the settings.
    await content.getByRole('switch',{name:'Daily revenue report'}).click();
    await until(async()=>!(await page.evaluate(()=>agentAutomation.request('status'))).agents.some(a=>a.id===revenue.id),'paused');
    await button(content,'Edit').click();
    await label('Before sending').selectOption('review');
    await button(dialog,'Save changes').click();
    await dialog.waitFor({state:'hidden'});
    assert.equal((await connections()).grants.find(g=>g.id===revenue.id).delivery.mode,'review');

    await page.evaluate(()=>localStorage.setItem('synchronous.theme','light'));
    await page.goto(base+'/agents/automations/apps');
    await content.getByText('Used by Daily revenue report').first().waitFor();
    await shot('apps-light');
    await page.setViewportSize({width:390,height:800});
    await page.waitForTimeout(300);
    await shot('apps-mobile');
    assert.ok(await content.locator('.tool-page').evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    await page.setViewportSize({width:1280,height:900});
    await button(content,'Disconnect #revenue').click();
    await button(ask,'Disconnect').click();
    await button(content,'Disconnect #revenue').waitFor({state:'detached'});
    await button(content,'Disconnect Stripe').click();
    await button(ask,'Disconnect').click();
    await button(content,'Disconnect Stripe').waitFor({state:'detached'});
    assert.equal((await agents())[0].apps,undefined);

    await page.goto(base+'/agents/automations');
    await button(content,'Options for Room poster').click();
    await page.getByRole('menuitem',{name:'Remove automation',exact:true}).click();
    await button(ask,'Remove automation').click();
    await until(async()=>(await connections()).grants.length===1,'grant removed');
    const retained=(await agents()).find(item=>item.name==='Room poster');
    assert.ok(retained && retained.task && !retained.schedule && !retained.trigger && !retained.linked);

    // Draft replies are visible before review and go out in the original thread.
    await choose('Library');
    await button(content,'Add Reply drafts').click();
    await button(dialog,'Turn on').click();
    await dialog.waitFor({state:'hidden'});
    await makeDue(['Reply drafts']);
    await until(()=>result('Reply drafts'),'reply drafts');
    const replier=(await agents()).find(row=>row.name==='Reply drafts');
    await until(()=>page.evaluate(id=>agentTools.lastDay(id),replier.id),'server run day recorded');
    // A rate-limited sync keeps the agent on the server.
    await page.route('**/*action=sync*',route=>route.fulfill({status:429,json:{error:'Hourly limit reached. Try again later.'}}));
    await page.evaluate(id=>{const rows=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'));rows.find(row=>row.id===id).description='Edited';
      workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify(rows));},replier.id);
    await until(()=>page.evaluate(id=>agentAutomation.status(id).error,replier.id),'sync error');
    assert.ok((await page.evaluate(()=>agentAutomation.request('status'))).agents.some(a=>a.id===replier.id));
    await page.unroute('**/*action=sync*');
    await button(content,'View Reply drafts').click();
    await content.getByText(/haven’t reached Briq’s server yet/).waitFor();
    await shot('sync-delayed');
    await openRun('Reply drafts');
    await page.getByText('Thanks, is Friday included?').first().waitFor();
    await shot('reply-drafts');
    await button(page,'Review and send').click();
    await button(page,'Send email').click();
    await page.getByText('Sent “Re: Weekend sale”.').waitFor();
    assert.equal(threads.at(-1),'t1');

    // Editing an agent whose folder is gone cannot silently widen its access.
    await page.evaluate(id=>{const rows=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'));rows.find(row=>row.id===id).source='missing-folder';
      workspaceStorage.setItem('synchronous.agents.v1',JSON.stringify(rows));},replier.id);
    await page.goto(base+'/agents/automations');
    await button(content,'View Reply drafts').click();
    await button(content,'Edit').click();
    assert.equal(await label('Reads from').inputValue(),'missing-folder');
    await button(dialog,'Save changes').click();
    await page.getByText(/Choose another under/).waitFor();
    await label('Reads from').selectOption('');
    await button(dialog,'Save changes').click();
    await dialog.waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('PASS connected apps, automatic and reviewed delivery, archiving and approvals');
  }finally{await browser.close();server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1});

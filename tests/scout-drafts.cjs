const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const call=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const rooms=[
    {id:'fixture-direct-id',name:'Aadi Katyal',members:['fixture-member-id'],kind:'direct'},
    {id:'fixture-channel-id',name:'general',members:[],kind:'channel'}
  ];
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,options)=>{
    const input=JSON.parse(options.body).input.at(-1).content;
    if(input.endsWith('Say hi to Aadi Katyal')){
      const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      return context.steps.length
        ? call('connected_action',{operation:'send_message',id:rooms[0].id,body:'Hi Aadi!'})
        : call('inspect_suite',{source:'messages',id:'',start:'',end:''});
    }
    throw Error('Unexpected model prompt');
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({viewport:{width:1200,height:800},deviceScaleFactor:2});
    page.setDefaultTimeout(12000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://**/*',route=>route.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded',timeout:45000});
    await page.evaluate(async rooms=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','fixture');
      synchronousTheme.set('dark');
      window.testWrites=[];
      collabRequest=async(operation,query,payload)=>{
        if(operation==='inbox')return {rooms};
        if(operation==='send')window.testWrites.push({operation,query,payload});
        return {ok:true};
      };
      accountRequest=async(provider,operation,payload)=>{
        window.testWrites.push({provider,operation,payload});
        return {ok:true,id:'fixture-draft'};
      };
    },rooms);
    const card=page.locator('#assistant-thread .scout-review');
    const click=name=>card.getByRole('button',{name,exact:true}).click();
    const begin=prompt=>page.evaluate(prompt=>{window.testRun=sendAssistantMessage(prompt);},prompt);
    const writes=()=>page.evaluate(()=>window.testWrites);
    const shot=async name=>{
      if(process.env.SCOUT_PROOF)await card.screenshot({path:join(process.env.SCOUT_PROOF,name+'.png'),animations:'disabled'});
    };
    await begin('Say hi to Aadi Katyal');
    await card.getByRole('button',{name:'Allow once',exact:true}).waitFor();
    assert.equal(await card.locator('.scout-draft-pane').count(),0);
    await click('Allow once');
    await card.getByText('Send to Aadi Katyal',{exact:true}).waitFor();
    assert.doesNotMatch(await card.innerText(),/fixture-(direct|member)-id/);
    assert.ok(await card.locator('.scout-draft-pane').evaluate(pane=>pane.nextElementSibling.textContent==='Awaiting approval'));
    assert.deepEqual(await writes(),[]);
    await shot('scout-message-preview');
    await click('Edit');
    assert.equal(await card.getByRole('textbox',{name:'Message'}).evaluate(node=>node===document.activeElement),true);
    await shot('scout-message-edit');
    await card.getByLabel('To',{exact:true}).selectOption(rooms[1].id);
    await card.getByLabel('Message',{exact:true}).fill('Hi everyone!');
    await card.getByText('Send to general',{exact:true}).waitFor();
    await click('Cancel edit');
    await card.getByText('Send to Aadi Katyal',{exact:true}).waitFor();
    await click('Edit');
    await card.getByLabel('To',{exact:true}).selectOption(rooms[1].id);
    await card.getByLabel('Message',{exact:true}).fill('Hi everyone!');
    await click('Send message');
    await page.evaluate(()=>window.testRun);
    const [message]=await writes();
    assert.equal(message.query.room,rooms[1].id);
    assert.equal(message.payload.message,'Hi everyone!');

    await page.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    await begin('Draft an email to first@example.test about Team sync: Please review.');
    await click('Edit');
    await card.getByLabel('Subject',{exact:true}).fill('Updated team sync');
    await card.getByLabel('Message',{exact:true}).fill('Please review the revised agenda.');
    await click('Done');
    await card.getByText('Updated team sync',{exact:true}).waitFor();
    await click('Save draft');
    await page.evaluate(()=>window.testRun);
    assert.ok(await page.evaluate(()=>workspaceRecords.some(record=>record.type==='draft' &&
      record.title==='Updated team sync' && record.body==='Please review the revised agenda.')));
    assert.equal((await writes()).length,1);

    const connectedDraft=(provider,operation)=>page.evaluate(({provider,operation})=>{
      pluginAccounts[provider]={connected:true,email:'sender@example.test',connectionId:'fixture-mailbox'};
      const thread=assistantConversation();
      const request=Object.assign(new AbortController(),{thread,mailProviders:new Set([provider])});
      assistantRequests.set(thread.id,request);
      window.testRun=scoutExternal({provider,operation,to:'first@example.test',subject:'Team sync',body:'Please review.'},request)
        .catch(error=>error.message).finally(()=>assistantRequests.delete(thread.id));
    },{provider,operation});
    await connectedDraft('outlook','draft_email');
    await click('Edit');
    await card.getByLabel('To',{exact:true}).fill('second@example.test');
    await card.getByLabel('Subject',{exact:true}).fill('Follow-up');
    await card.getByLabel('Message',{exact:true}).fill('Please review the new agenda.');
    await shot('scout-email-edit');
    await click('Done');
    await card.getByText('sender@example.test',{exact:true}).waitFor();
    await click('Save draft');
    await page.evaluate(()=>window.testRun);
    let actions=await writes();
    assert.equal(actions.length,2);
    assert.deepEqual(actions[1],{provider:'outlook',operation:'draft',payload:{
      connectionId:'fixture-mailbox',attachments:[],to:['second@example.test'],subject:'Follow-up',body:'Please review the new agenda.',html:false
    }});

    await connectedDraft('gmail','send_email');
    await click('Cancel');
    assert.match(await page.evaluate(()=>window.testRun),/Cancelled/);
    assert.equal((await writes()).length,2);
    await connectedDraft('gmail','send_email');
    await click('Edit');
    await card.getByLabel('To',{exact:true}).fill('invalid@address');
    await click('Send email');
    await card.getByRole('alert').getByText('Check the recipient addresses.').waitFor();
    assert.equal((await writes()).length,2);
    await card.getByLabel('To',{exact:true}).fill('new@example.test');
    await click('Send email');
    await page.evaluate(()=>window.testRun);
    actions=await writes();
    assert.deepEqual(actions.slice(2).map(write=>write.operation),['draft','send']);
    assert.deepEqual(actions[2].payload.to,['new@example.test']);
    assert.equal(actions[3].payload.id,'fixture-draft');
    await page.evaluate(()=>{
      calendarAccountsCache=null;
      cloudCalendarRequest=async(path,method,payload)=>{
        if(path==='status')return {google:{connected:true,email:'organizer@example.test'}};
        window.testWrites.push({path,method,payload});
        return {ok:true};
      };
      const thread=assistantConversation();
      const request=Object.assign(new AbortController(),{thread,cloudEvents:new Map()});
      assistantRequests.set(thread.id,request);
      window.testRun=scoutExternal({provider:'google',operation:'create_event',subject:'Team sync',
        to:'first@example.test',body:'Please review.',start:'2030-01-02T09:00',end:'2030-01-02T10:00',video:true},request)
        .finally(()=>assistantRequests.delete(thread.id));
    });
    await click('Edit');
    await card.getByLabel('Title',{exact:true}).fill('Revised sync');
    await card.getByLabel('Guests',{exact:true}).fill('new@example.test');
    await card.getByLabel('Description',{exact:true}).fill('New agenda.');
    await click('Create event');
    await page.evaluate(()=>window.testRun);
    const event=(await writes()).at(-1);
    assert.equal(event.method,'POST');
    assert.equal(event.payload.video,true);
    assert.equal(event.payload.title,'Revised sync');
    assert.equal(event.payload.description,'New agenda.');
    assert.deepEqual(event.payload.guests,['new@example.test']);
    assert.deepEqual(errors,[]);
    console.log('PASS Scout message authorization and edits, Briq and Outlook draft saves, Gmail validation and send, and an edited Google Calendar invitation');
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});

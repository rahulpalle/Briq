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
    const shot=async (name,target=card)=>{
      if(process.env.SCOUT_PROOF)await target.screenshot({path:join(process.env.SCOUT_PROOF,name+'.png'),animations:'disabled'});
    };
    const composeDialog=page.locator('#file-action-dialog');
    await page.evaluate(async()=>{
      const original=getMailAccounts;
      getMailAccounts=async()=>[{provider:'gmail',connected:true,email:'sender@example.test'}];
      try{
        await composeCloudMail('gmail',{to:'first@example.test',subject:'Team sync',body:'Please review.'},()=>{});
      }finally{getMailAccounts=original;}
    });
    const mailPalette={};
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      mailPalette[theme]=await composeDialog.evaluate(dialog=>[
        getComputedStyle(dialog).backgroundColor,
        getComputedStyle(dialog.querySelector('.dialog-top')).backgroundColor
      ]);
      await shot('new-mail-'+theme,composeDialog);
    }
    await composeDialog.getByRole('button',{name:'Close',exact:true}).click();
    await page.evaluate(()=>synchronousTheme.set('dark'));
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
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      assert.ok(await card.getByLabel('Message',{exact:true}).evaluate(node=>
        getComputedStyle(node).backgroundColor==='rgba(0, 0, 0, 0)' &&
        getComputedStyle(node).borderBottomWidth==='0px' &&
        getComputedStyle(node).boxShadow!=='none'));
      await shot('scout-message-edit-'+theme);
    }
    await page.evaluate(()=>synchronousTheme.set('dark'));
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
    const userMessage=page.locator('#assistant-thread .assistant-user').last();
    const scoutReply=page.locator('#assistant-thread .assistant-assistant').last();
    const userActions=userMessage.getByRole('group',{name:'Your message actions'});
    const replyActions=scoutReply.getByRole('group',{name:'Scout response actions'});
    const actionsInOrder=actions=>actions.locator(':scope > :not([hidden])').evaluateAll(nodes=>
      nodes.map(node=>node.getAttribute('aria-label') || node.tagName));
    const composer=page.locator('#assistant-prompt');
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await composer.hover();
      assert.equal(await replyActions.evaluate(node=>getComputedStyle(node).opacity),'0');
      await scoutReply.hover();
      assert.equal(await replyActions.evaluate(node=>getComputedStyle(node).opacity),'1');
      assert.deepEqual(await actionsInOrder(replyActions),['Copy','Thumbs up','Thumbs down','Read aloud','TIME','More message actions']);
      assert.equal(await replyActions.evaluate(node=>getComputedStyle(node).backgroundColor),'rgba(0, 0, 0, 0)');
      await shot('scout-reply-actions-'+theme,scoutReply);
      await userMessage.hover();
      assert.equal(await userActions.evaluate(node=>getComputedStyle(node).opacity),'1');
      assert.deepEqual(await actionsInOrder(userActions),['Copy','Edit message','TIME','More message actions']);
      assert.ok(await userMessage.evaluate(node=>{
        const bubble=node.querySelector('.scout-user-bubble');
        const footer=node.querySelector('footer');
        return getComputedStyle(bubble).backgroundColor===getComputedStyle(document.documentElement).getPropertyValue('--chrome-selected') &&
          getComputedStyle(node).backgroundColor==='rgba(0, 0, 0, 0)' &&
          footer.getBoundingClientRect().top>=bubble.getBoundingClientRect().bottom;
      }));
      await shot('scout-user-actions-'+theme,userMessage);
    }
    await page.context().grantPermissions(['clipboard-read','clipboard-write']);
    await userActions.getByRole('button',{name:'Copy',exact:true}).click();
    assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'Say hi to Aadi Katyal');
    await userActions.getByRole('button',{name:'More message actions'}).click();
    await page.getByRole('menuitem',{name:'Copy with timestamp'}).click();
    assert.match(await page.evaluate(()=>navigator.clipboard.readText()),/\d[^\n]*\nSay hi to Aadi Katyal$/);
    await userActions.getByRole('button',{name:'Edit message'}).focus();
    await page.keyboard.press('Enter');
    assert.equal(await composer.inputValue(),'Say hi to Aadi Katyal');
    assert.equal(await userMessage.count(),1);
    await composer.fill('');
    await scoutReply.hover();
    const up=replyActions.getByRole('button',{name:'Thumbs up'});
    const down=replyActions.getByRole('button',{name:'Thumbs down'});
    await up.click();
    assert.equal(await up.getAttribute('aria-pressed'),'true');
    await down.click();
    assert.equal(await up.getAttribute('aria-pressed'),'false');
    assert.equal(await down.getAttribute('aria-pressed'),'true');
    await page.evaluate(()=>{
      $('assistant-thread')._signature='';
      syncAssistantConversation();
      briqPreferences.speak=text=>{window.testRead=text;};
    });
    assert.equal(await down.getAttribute('aria-pressed'),'true');
    await down.click();
    assert.equal(await down.getAttribute('aria-pressed'),'false');
    await replyActions.getByRole('button',{name:'Read aloud'}).click();
    assert.match(await page.evaluate(()=>window.testRead),/Sent the message/);
    await page.evaluate(()=>synchronousTheme.set('dark'));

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
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      const pane=card.locator('.scout-draft-pane');
      assert.deepEqual(await pane.evaluate(node=>[
        getComputedStyle(node).backgroundColor,
        getComputedStyle(node.querySelector('header')).backgroundColor
      ]),mailPalette[theme]);
      const fields=await pane.locator('input,textarea').evaluateAll(nodes=>nodes.map(node=>[
        getComputedStyle(node).backgroundColor,getComputedStyle(node).borderBottomWidth
      ]));
      assert.deepEqual(fields,Array.from({length:3},()=>['rgba(0, 0, 0, 0)','0px']));
      await shot('scout-email-edit-'+theme);
    }
    await page.evaluate(()=>synchronousTheme.set('dark'));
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
    console.log('PASS New Mail and Scout draft surfaces match in both themes, hover actions, and message authorization and edits, Briq and Outlook draft saves, Gmail validation and send, and an edited Google Calendar invitation');
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});

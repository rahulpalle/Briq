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
    const request=JSON.parse(options.body);
    const input=request.input.at(-1).content;
    if(input.endsWith('Say hi to Aadi Katyal')){
      const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      return context.steps.length
        ? call('connected_action',{operation:'send_message',id:rooms[0].id,body:'Hi Aadi!'})
        : call('inspect_suite',{source:'messages',id:'',start:'',end:''});
    }
    if(input.endsWith('Please email person@example.test that the agenda is ready')){
      assert.match(request.instructions,/Never substitute saving a draft for sending/);
      return call('connected_action',{operation:'send_email',provider:'',to:'person@example.test',
        subject:'Agenda ready',body:'The agenda is ready.'});
    }
    throw Error('Unexpected model prompt');
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({viewport:{width:1200,height:800},deviceScaleFactor:2,reducedMotion:"reduce"});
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
        return {ok:true,id:'fixture-draft',messageId:operation==='send'?'sent-42':'draft-message'};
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
    async function checkDraftPreview(){
      const chip=composeDialog.getByRole('button',{name:'Preview Regional sales.csv'});
      const preview=composeDialog.locator('.scout-file-peek');
      const editor=composeDialog.locator('.compose-editor');
      await editor.fill('Review the regional figures before Friday.');
      await composeDialog.getByLabel('Attachment files').setInputFiles({
        name:'Regional sales.csv',mimeType:'text/csv',buffer:Buffer.from('Region,Units\nEast,32')
      });
      for(const expanded of [false,true]){
        await chip.click();
        await preview.locator('.scout-worksheet').getByText('East',{exact:true}).waitFor();
        if(expanded){
          await preview.getByRole('button',{name:'Expand preview'}).click();
          await page.locator('.scout-file-viewer .scout-worksheet').waitFor();
        }
        await page.keyboard.press('Escape');
        await page.locator('.scout-file-peek,.scout-file-viewer').waitFor({state:'detached'});
        assert.ok(await composeDialog.isVisible(),'Escape should leave the draft open');
        assert.equal(await editor.innerText(),'Review the regional figures before Friday.');
        assert.equal(await chip.getAttribute('aria-expanded'),'false');
        if(!expanded)assert.ok(await chip.evaluate(el=>el===document.activeElement));
      }
    }
    await checkDraftPreview();
    await composeDialog.getByRole('button',{name:'Close',exact:true}).click();
    await page.evaluate(()=>sourceTaskDialog());
    const taskName=composeDialog.getByPlaceholder('Task name',{exact:true});
    await taskName.fill('Regional sales');
    await checkDraftPreview();
    assert.equal(await taskName.inputValue(),'Regional sales');
    await page.keyboard.press('Escape');
    await composeDialog.waitFor({state:'hidden'});
    console.log('PASS Escape dismisses the attachment preview and preserves Mail and Task drafts');
    await page.evaluate(()=>synchronousTheme.set('dark'));
    await begin('Say hi to Aadi Katyal');
    await card.getByRole('button',{name:'Allow once',exact:true}).waitFor();
    assert.equal(await card.locator('.scout-draft-pane').count(),0);
    await click('Cancel');
    await page.evaluate(()=>window.testRun);
    await page.locator('#assistant-approval').click();
    await page.locator('#assistant-approval-menu label').filter({hasText:'Approve for me'}).click();
    await begin('Say hi to Aadi Katyal');
    await card.getByText('Aadi Katyal',{exact:true}).waitFor();
    assert.doesNotMatch(await card.innerText(),/fixture-(direct|member)-id/);
    const checkActions=async action=>{
      assert.doesNotMatch(await card.innerText(),/Awaiting approval|Send to /);
      const pane=card.locator('.scout-draft-pane');
      assert.deepEqual(await pane.locator('.scout-draft-header-actions button:visible').evaluateAll(
        buttons=>buttons.map(button=>button.getAttribute('aria-label'))),['Copy draft','Edit']);
      assert.deepEqual((await pane.locator('.scout-draft-field-label').allTextContents()).slice(0,2),['To','From']);
      assert.deepEqual(await pane.locator('.scout-review-actions button').allTextContents(),['Cancel',action==='Save draft'?'Save draft':'Send']);
      assert.ok(await pane.getByRole('button',{name:action,exact:true}).isVisible());
      assert.ok(await pane.getByRole('button',{name:'Cancel',exact:true}).isVisible());
      assert.equal(await card.locator(':scope > .scout-review-actions').count(),0);
    };
    const checkCopy=async expected=>{
      await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
        configurable:true,value:{writeText:async text=>window.copiedDraft=text}
      }));
      await click('Copy draft');
      assert.equal(await page.evaluate(()=>{
        delete navigator.clipboard;
        const text=window.copiedDraft;
        delete window.copiedDraft;
        return text;
      }),expected);
    };
    await checkActions('Send message');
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
    assert.equal(await card.getByLabel('To',{exact:true}).locator('option:checked').innerText(),'general');
    await checkCopy('Hi everyone!');
    await click('Cancel edit');
    await card.getByText('Aadi Katyal',{exact:true}).waitFor();
    await checkCopy('Hi Aadi!');
    assert.deepEqual(await writes(),[]);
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
    const delivery=scoutReply.locator('.scout-delivery');
    const expanded=page.locator('.scout-delivery-viewer');
    assert.equal(await delivery.count(),1);
    assert.match(await delivery.innerText(),/Hi everyone!/);
    await delivery.locator('.scout-file-open').click();
    assert.match(await expanded.innerText(),/Hi everyone!/);
    assert.ok(await expanded.getByText(rooms[1].name,{exact:true}).isVisible());
    const checkOpenIcon=async label=>{
      const open=expanded.getByRole('button',{name:label,exact:true});
      assert.ok(await open.locator('svg.outline-icon').isVisible());
      assert.equal(await open.textContent(),'');
      assert.equal(await open.getAttribute('title'),label);
      assert.equal(await open.locator('svg path').getAttribute('d'),await page.evaluate(()=>iconPaths.externalLink));
      return open;
    };
    await checkOpenIcon('Open in Messages');
    await shot('open-message',expanded);
    await page.keyboard.press('Escape');
    await expanded.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>assistantConversation().content.at(-1).deliveries[0].target.messageId),message.payload.id);
    await page.locator('#assistant-prompt').focus();
    await page.mouse.move(0,0);
    await shot('sent-message',scoutReply);
    const userActions=userMessage.getByRole('group',{name:'Your message actions'});
    const replyActions=scoutReply.getByRole('group',{name:'Scout response actions'});
    const actionsInOrder=actions=>actions.locator(':scope > :not([hidden])').evaluateAll(nodes=>
      nodes.map(node=>node.getAttribute('aria-label') || node.tagName));
    const composer=page.locator('#assistant-prompt');
    // Closing the preview restores focus to its button inside the reply.
    await composer.focus();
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
    assert.match(await page.evaluate(()=>window.testRead),/I sent the message/);
    await page.evaluate(()=>synchronousTheme.set('dark'));

    await page.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    await begin('Draft an email to first@example.test about Internal draft: Please review.');
    await page.evaluate(()=>window.testRun);
    assert.ok(await page.evaluate(()=>workspaceRecords.some(record=>record.type==='draft' && record.title==='Internal draft')));
    await page.locator('#assistant-approval').click();
    await page.locator('#assistant-approval-menu label').filter({hasText:'Ask for approval'}).click();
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

    const connectedDraft=(provider,operation,ids=[])=>page.evaluate(({provider,operation,ids})=>{
      pluginAccounts[provider]={connected:true,email:'sender@example.test',connectionId:'fixture-mailbox'};
      const thread=assistantConversation();
      const request=Object.assign(new AbortController(),{thread,mailProviders:new Set([provider])});
      assistantRequests.set(thread.id,request);
      window.testRun=scoutExternal({provider,operation,to:'first@example.test',subject:'Team sync',body:ids.length?'':'Please review.',
        attachment:ids.join(',')},request,new Set(ids))
        .catch(error=>error.message).finally(()=>assistantRequests.delete(thread.id));
    },{provider,operation,ids});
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
    await checkActions('Save draft');
    await shot('scout-email-save');
    await click('Save draft');
    await page.evaluate(()=>window.testRun);
    let actions=await writes();
    assert.equal(actions.length,2);
    assert.deepEqual(actions[1],{provider:'outlook',operation:'draft',payload:{
      connectionId:'fixture-mailbox',attachments:[],to:['second@example.test'],subject:'Follow-up',body:'Please review the new agenda.',html:false,returnMessageId:true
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
    const priorWrites=(await writes()).length;
    const priorDrafts=await page.evaluate(()=>workspaceRecords.filter(record=>record.type==='draft').length);
    const explicitSend='Send an email to first@example.test with subject Team sync: Please review.';
    const sender={provider:'gmail',connected:true,email:'qa@gmail.test',connectionId:'fixture-gmail-connection'};
    await page.evaluate(()=>{
      setWorkspacePreference('assistantModel','local');
      getMailAccounts=async()=>[];
    });
    await begin(explicitSend);
    await page.evaluate(()=>window.testRun);
    await page.locator('#assistant-thread').getByText('Connect a Gmail or Outlook account in Mail to send this email.',{exact:true}).waitFor();
    assert.equal((await writes()).length,priorWrites);
    assert.equal(await card.count(),0);
    assert.equal(await page.evaluate(()=>workspaceRecords.filter(record=>record.type==='draft').length),priorDrafts);
    await page.evaluate(sender=>{getMailAccounts=async()=>[sender];},sender);
    await begin(explicitSend);
    const sendButton=card.getByRole('button',{name:'Send email',exact:true});
    await sendButton.waitFor();
    await checkActions('Send email');
    assert.equal(await card.getByRole('button',{name:'Save draft',exact:true}).count(),0);
    assert.equal((await writes()).length,priorWrites);
    await shot('scout-email-send-preview');
    await click('Edit');
    await card.getByLabel('To',{exact:true}).fill('updated@example.test');
    await card.getByLabel('Message',{exact:true}).fill('Please review the updated agenda.');
    await click('Done');
    await checkCopy('Subject: Team sync\n\nPlease review the updated agenda.');
    assert.equal((await writes()).length,priorWrites);
    await click('Send email');
    await page.evaluate(()=>window.testRun);
    const sent=(await writes()).slice(priorWrites);
    assert.deepEqual(sent.map(write=>write.operation),['draft','send']);
    assert.deepEqual(sent[0].payload.to,['updated@example.test']);
    assert.equal(sent[0].payload.body,'Please review the updated agenda.');
    assert.equal(sent[1].payload.connectionId,sender.connectionId);
    assert.equal(await delivery.count(),1);
    assert.doesNotMatch(await scoutReply.innerText(),/Review email|Nothing sent|View receipt|Undo/);
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await page.mouse.move(0,0);
      await shot('sent-email-'+theme,scoutReply);
      await delivery.locator('.scout-file-open').click();
      assert.match(await expanded.innerText(),/updated@example\.test/);
      assert.match(await expanded.innerText(),/Please review the updated agenda/);
      await shot('open-email-'+theme,expanded);
      await page.evaluate(()=>{window.oldOpen=window.showNotificationTarget;window.showNotificationTarget=target=>(window.linked=target,true);});
      const openMail=await checkOpenIcon('Open in Mail');
      await openMail.click();
      await expanded.waitFor({state:'detached'});
      const link=await page.evaluate(()=>{window.showNotificationTarget=window.oldOpen;return window.linked;});
      assert.deepEqual(link,{type:'Email',provider:sender.provider,connectionId:sender.connectionId,folder:'sent',messageId:'sent-42'});
    }

    await page.evaluate(sender=>{
      setWorkspacePreference('assistantModel','fixture');
      getMailAccounts=async()=>[sender,{provider:'outlook',connected:true,email:'qa@outlook.test',connectionId:'fixture-outlook-connection'}];
    },sender);
    await begin('Please email person@example.test that the agenda is ready');
    await sendButton.waitFor();
    await click('Send email');
    await card.getByRole('alert').getByText('Choose a sender mailbox.').waitFor();
    assert.equal((await writes()).length,priorWrites+2);
    await card.getByLabel('From',{exact:true}).selectOption({label:'qa@outlook.test · Outlook'});
    await click('Send email');
    await page.evaluate(()=>window.testRun);
    const outlookSend=(await writes()).slice(priorWrites+2);
    assert.deepEqual(outlookSend.map(write=>write.operation),['draft','send']);
    assert.equal(outlookSend[1].provider,'outlook');
    assert.equal(outlookSend[1].payload.connectionId,'fixture-outlook-connection');
    assert.equal(await page.evaluate(()=>workspaceRecords.filter(record=>record.type==='draft').length),priorDrafts);
    const ids=await page.evaluate(()=>{
      const list=[create('Note','Milestones','Pilot in June'),create('Doc','Next steps','Release in July')];
      save([...files,...list]);
      return list.map(f=>f.id);
    });
    const beforeFiles=(await writes()).length;
    await connectedDraft('gmail','send_email',ids);
    await card.getByText('Milestones.txt',{exact:true}).waitFor();
    await card.getByText('Next steps.docx',{exact:true}).waitFor();
    assert.equal((await writes()).length,beforeFiles);
    await click('Send email');
    assert.match(await page.evaluate(()=>window.testRun),/I sent/);
    const sentFiles=(await writes()).slice(beforeFiles);
    assert.deepEqual(sentFiles.map(w=>w.operation),['draft','send']);
    const attached=sentFiles[0].payload.attachments;
    assert.deepEqual(attached.map(f=>f.name),['Milestones.txt','Next steps.docx']);
    assert.match(Buffer.from(attached[0].base64,'base64').toString(),/Pilot in June/);
    assert.ok(attached[1].base64.startsWith('UEs'));
    await connectedDraft('outlook','send_email',ids);
    await card.getByText('Next steps.docx',{exact:true}).waitFor();
    await page.evaluate(id=>save(files.map(f=>f.id===id?{...f,updated:f.updated+1}:f)),ids[1]);
    await click('Send email');
    assert.match(await page.evaluate(()=>window.testRun),/review the latest version/);
    assert.equal((await writes()).length,beforeFiles+2);
    console.log('PASS file-only email, reviewed multiple attachments and no provider write for a stale file');
    // Exercise the real tab router as well as the modal's destination payload.
    const savedEmail=page.locator('#assistant-thread .scout-delivery').filter({hasText:'updated@example.test'}).first();
    await savedEmail.locator('.scout-file-footer').click();
    await page.waitForFunction(()=>Array.from(window.frames).some(frame=>{
      try{return frame.location.pathname==='/mail/sent/gmail/sent-42';}catch{return false;}
    }));
    console.log('PASS sent preview opens the specific message in the Sent mailbox');
    assert.deepEqual(errors,[]);
    console.log('PASS New Mail and Scout draft surfaces match in both themes, hover actions, and message authorization and edits, Briq and Outlook draft saves, Gmail and Outlook sending with explicit approval, and an edited Google Calendar invitation');
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});

const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium,webkit}=require('playwright');

async function run(){
  const {createBetaHandler}=await import('../beta/server.mjs');
  const {issueInvite}=await import('../beta/database.mjs');
  const dir=await mkdtemp(join(tmpdir(),'workspace-agent-'));
  let handler,sourceId,lookups=0,sawPrivate=false,delay=false;
  const waiting=Promise.withResolvers(),interrupted=Promise.withResolvers();
  const server=createServer((req,res)=>handler(req,res));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin='http://127.0.0.1:'+server.address().port;
  const fakeKey='test-account-key-abcdef',model='fixture-model';
  const call=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const beta=createBetaHandler({directory:dir,origin,editorOrigin:'http://localhost:9980',
    env:{SYNCHRONOUS_PROVIDER_KEY:'12'.repeat(32),SYNCHRONOUS_GOOGLE_CLIENT_ID:'fixture',SYNCHRONOUS_GOOGLE_CLIENT_SECRET:'fixture'},
    fetcher:async(url,options)=>{
      assert.equal(url,'https://api.openai.com/v1/responses');const body=JSON.parse(options.body);assert.equal(body.model,model);
      if(body.tool_choice?.name==='check_connection')return options.headers.Authorization==='Bearer '+fakeKey?call('check_connection',{}):Response.json({},{status:403});
      assert.equal(options.headers.Authorization,'Bearer '+fakeKey);const message=body.input.at(-1).content;
      if(delay)return new Promise((_,reject)=>{waiting.resolve();options.signal.addEventListener('abort',()=>{interrupted.resolve();reject(Error('Stopped'));},{once:true});});
      if(message.includes('report findings')) return Response.json({output:[{content:[{type:'output_text',text:'Read only.'}]}]});
      if(body.tools.some(t=>t.name==='read_workspace_files') && !message.includes('milestone evidence')){
        lookups++;return call('read_workspace_files',{ids:[sourceId]});
      }
      assert.match(message,/milestone evidence/);sawPrivate=message.includes('private outside scope');
      return call('run_workspace_actions',{actions:[{action:'add_task',folder:'Launch',title:'Verify milestone',due:'',assignee:'Sam'}]});
    }});
  handler=beta.handler;
  const browser=process.env.WORKSPACE_BROWSER==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const errors=[];
  async function login(email){
    const p=await browser.newPage({viewport:{width:1100,height:800}});p.setDefaultTimeout(6000);p.on('pageerror',e=>errors.push(e.message));
    await p.goto(origin+'/beta/login#invite='+issueInvite(beta.db,email));await p.getByLabel('Email',{exact:true}).fill(email);
    await p.getByLabel('Password',{exact:true}).fill('fixture-account-password');await p.getByRole('button',{name:'Create beta account'}).click();await p.locator('.preview-rail').waitFor();return p;
  }
  try{
    const page=await login('agent@example.test'),settings=page.locator('#settings-dialog');
    const b=(name,root=page)=>root.getByRole('button',{name,exact:true});
    const openSettings=async (target=page)=>{
      await target.locator('#sidebar-profile').click();
      await target.getByRole('button',{name:'Settings',exact:true}).first().click();
    };
    const section=id=>page.locator('#settings-tab-'+id).click();
    const closeSettings=async()=>{
      await page.goBack();
      await settings.waitFor({state:'hidden'});
    };
    const send=async text=>{
      // Opening a project or Home takes the full-page chat out of view.
      if(!await page.locator('#assistant-prompt').isVisible()){
        await page.evaluate(()=>betaFlush());
        await page.goto(origin+'/chat/new');
      }
      await page.locator('#assistant-prompt').fill(text);
      await page.locator('#assistant-prompt').press('Enter');
    };
    const answer=async text=>{
      try{await page.locator('#assistant-thread .assistant-assistant').filter({hasText:text}).last().waitFor();}
      catch(error){throw Error(text+' — '+await page.locator('#assistant-status').innerText()+' — '+await page.locator('#assistant-thread article').last().innerText(),{cause:error});}
    };
    const foreign=await page.request.get(origin+'/recent',{headers:{'sec-fetch-dest':'iframe','sec-fetch-site':'cross-site'}});
    assert.equal(foreign.headers()['x-frame-options'],'DENY');
    assert.match(foreign.headers()['content-security-policy'],/frame-ancestors 'none'/);
    await page.goto(origin+'/chat/new');
    await require('./delegate-scout.cjs')(page);
    await page.evaluate(()=>setWorkspacePreference('assistantContext','workspace'));
    await send('hi');
    await answer('How can I help you today?');
    await send('Explain how ocean currents work');
    await answer('needs a connected model');
    assert.ok(await page.locator('#assistant-thread .assistant-user').filter({hasText:'Explain how ocean currents work'}).isVisible());
    await send('Create project "Launch", then add task "Review budget" to "Launch" assigned to "Mina" due 2026-12-15, then mark "Review budget" done in "Launch"');
    await answer('Marked “Review budget” Done in Launch.');
    await send('Open project Launch');
    await page.locator('.project-navigation [data-mode="Tasks"]').click();
    await page.locator('.project-lane').filter({hasText:'Done'}).getByRole('button',{name:'Review budget'}).click();
    assert.equal(await page.getByLabel('Assignee',{exact:true}).inputValue(),'Mina');
    assert.equal(await page.getByLabel('Due date',{exact:true}).inputValue(),'2026-12-15');
    await b('Close',page.locator('#file-action-dialog')).click();
    await send('Assign "Review budget" to "Taylor" in "Launch", then set due date for "Review budget" to 2026-12-17 in "Launch"');await answer('Updated “Review budget” in Launch.');
    assert.deepEqual(await page.evaluate(()=>{const task=files.find(f=>f.name==='Launch').tasks[0];return [task.assignee,task.due,task.status];}),['Taylor','2026-12-17','Done']);
    await send('Create note "Source": "milestone evidence", then schedule "Review" tomorrow at 9:00 to 10:00, then draft an email to sam@example.com about "Review plan": "Review the draft."');
    await answer('I saved 1 workspace item, 1 email draft');
    await b('View changes',page.locator('#assistant-thread')).last().click();
    await b('Open Review plan',page.locator('#assistant-thread .attachment-group')).click();
    assert.equal(await page.getByLabel('To',{exact:true}).inputValue(),'sam@example.com');
    assert.equal(await page.locator('#file-action-dialog').getByRole('textbox',{name:'Message',exact:true}).innerText(),'Review the draft.');
    await b('Close',page.locator('#file-action-dialog')).click();
    await b('Open Review',page.locator('#assistant-thread .attachment-group')).click();
    assert.match(await page.getByLabel('Start',{exact:true}).inputValue(),/T09:00$/);await b('Close',page.locator('#file-action-dialog')).click();
    await send('Create folder "Never committed", then move "missing" to "Never committed"');
    await answer('Could not find');
    assert.equal(await page.evaluate(()=>files.some(f=>f.name==='Never committed')),false);
    await page.locator('.preview-rail [data-group="Home"]').click();
    await send('Create a project named Beta with tasks Contacts, Invitations and Review, then schedule a meeting "Beta review" tomorrow at 1 pm to 2 pm');
    await answer('Scheduled “Beta review”');
    assert.deepEqual(await page.evaluate(()=>files.find(f=>f.name==='Beta').tasks.map(t=>t.title)),['Contacts','Invitations','Review']);
    assert.match(await page.evaluate(()=>workspaceRecords.find(r=>r.type==='meeting' && r.title==='Beta review').when),/T13:00$/);
    assert.match(await page.evaluate(()=>workspaceRecords.find(r=>r.type==='meeting' && r.title==='Beta review').url),/\/join\/[A-Za-z0-9_-]{22}$/);
    await send('Create folder "Archive", then create note "Checklist", then move "Checklist" into the folder "Archive"');await answer('Moved “Checklist”');
    assert.equal(await page.evaluate(()=>files.find(f=>f.name==='Checklist').parent===files.find(f=>f.name==='Archive').id),true);
    await send('Create a drawing named "Flow", then move "Flow" into "Archive"');await answer('I saved Flow in Archive');
    assert.equal(await page.evaluate(()=>files.find(f=>f.name==='Flow').type),'Drawing');
    await send('Move "Source" into "Launch"');await answer('I moved “Source”');
    await send('Rename "Source" to "Launch notes", then star "Launch notes"');await answer('Starred “Launch notes”');
    await b('Open Launch notes',page.locator('#assistant-thread')).last().click();
    const note=page.frameLocator('iframe.live-tab-body:visible:not([data-side=right])').locator('.note-writing-area');
    await note.waitFor();
    await page.locator('#assistant').click();
    const drawer=page.frameLocator('.live-tab-body[data-side=right]:visible');
    await drawer.locator('#assistant-prompt').fill('Append "Ready for review" to this note');
    await drawer.locator('#assistant-prompt').press('Enter');
    try{await drawer.locator('.assistant-assistant').filter({hasText:'I updated “Launch notes”'}).waitFor();}
    catch(error){throw Error('Note edit failed: '+await drawer.locator('#assistant-status').innerText()+' '+(await drawer.locator('#assistant-thread').innerText()).slice(-240)+' '+errors.join(' '),{cause:error});}
    assert.match(await note.inputValue(),/Ready for review/);
    await page.evaluate(()=>betaFlush());await page.goto(origin+'/recent');
    assert.match(await page.evaluate(()=>files.find(f=>f.name==='Launch notes').content),/Ready for review/);
    await openSettings();await section('preferences');await settings.getByLabel('Compact file rows').check();
    await page.locator('#settings-view').selectOption('grid');await page.locator('#settings-sidebar').selectOption('true');
    await page.evaluate(()=>setWorkspacePreference('sidebarMotion','off'));
    await section('assistant');await page.locator('#settings-context').selectOption('off');
    await page.locator('#settings-actions').uncheck();await closeSettings();
    assert.equal(await page.locator('#settings-context').inputValue(),'off');
    await page.evaluate(()=>betaFlush());
    await send('Create project "Denied"');await answer('Enable workspace actions');
    await openSettings();await section('connections');
    await b('Connect Google Drive',settings).waitFor();assert.match(await page.locator('#settings-providers').innerText(),/Server setup required/);
    await b('Refresh',settings).click();await b('Connect Gmail',settings).waitFor();
    await section('assistant');await page.locator('#settings-actions').check();await page.locator('#settings-context').selectOption('page');
    await page.locator('#settings-personal-model summary').click();await page.getByLabel('Model ID',{exact:true}).fill(model);
    await page.getByLabel('API key',{exact:true}).fill('wrong-password');await b('Connect model').click();await page.locator('#settings-connection-status').filter({hasText:'could not verify'}).waitFor();
    await page.getByLabel('API key',{exact:true}).fill(fakeKey);await b('Connect model').click();await b('Disconnect model').waitFor();
    assert.equal(await page.evaluate(()=>resolvedAssistantModel()),'personal:'+model);
    await closeSettings();
    const info=await page.evaluate(async()=>{await betaFlush();const p=files.find(f=>f.name==='Launch'),note=files.find(f=>f.name==='Launch notes');save([...files,create('Note','Top secret','private outside scope')]);await betaFlush();return {id:note.id,project:p.id,inside:note.parent===p.id};});
    sourceId=info.id;assert.equal(info.inside,true);
    await page.locator('#assistant-projects').click();await b('Launch',page.locator('#assistant-workspace')).click();
    await page.evaluate(()=>setWorkspacePreference('assistantContext','folder'));
    await send('Create tasks from the notes in this project');await answer('I added “Verify milestone” to Launch.');
    assert.equal(lookups,1);assert.equal(sawPrivate,false);
    const keyLeak=await page.evaluate(async key=>JSON.stringify(await(await betaRequest('/beta/state')).json()).includes(key),fakeKey);assert.equal(keyLeak,false);
    await page.evaluate(()=>betaFlush());await page.reload();await openSettings();await section('preferences');
    assert.equal(await settings.getByLabel('Compact file rows').isChecked(),true);
    assert.equal(await page.locator('#settings-motion').inputValue(),'off');assert.equal(await page.locator('#settings-view').inputValue(),'grid');
    await section('usage');
    await settings.getByText('Daily activity',{exact:true}).click();
    const dailyUsage=settings.getByRole('table',{name:'Daily AI usage'});
    assert.ok(Number(await dailyUsage.locator('tbody td').nth(1).innerText())>=2);
    await section('account');
    await page.locator('#pref-editor summary').click();
    await settings.getByRole('textbox',{name:'Display name'}).fill('Sam Reviewer');
    await b('Save profile',settings).click();
    await settings.getByText('Profile saved.',{exact:true}).waitFor();
    assert.equal(await page.locator('#settings-account').textContent(),'Sam Reviewer');
    await b('Storage and backups',settings).click();
    await b('Refresh storage',settings).click();
    await page.locator('#settings-storage-meter').waitFor();
    const stored=await page.evaluate(async()=>(await betaRequest('/beta/storage')).json());
    const meter=settings.getByRole('progressbar',{name:'Workspace storage used'});
    assert.equal(Number(await meter.getAttribute('max')),10_000_000_000);
    assert.equal(Number(await meter.getAttribute('value')),stored.used);
    assert.match(await meter.getAttribute('aria-valuetext'),/of 10 GB used/);
    await section('assistant');await page.waitForFunction(()=>document.querySelector('#settings-model').value.startsWith('personal:'));
    await closeSettings();
    delay=true;await send('Tell me about the current workspace');await b('Pause response').waitFor();await waiting.promise;await send('Stop');await page.locator('#assistant-status').filter({hasText:'Stopped.'}).waitFor();
    await Promise.race([interrupted.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('Provider request continued after Stop')),5000).unref())]);
    const other=await login('another@example.test');
    assert.equal(await other.evaluate(async()=>(await(await fetch('/api/assistant/models')).json()).personalModel),null);
    assert.equal(await other.evaluate(()=>files.some(f=>f.name==='Launch')),false);
    await openSettings();await section('assistant');await page.locator('#settings-personal-model summary').click();
    await b('Disconnect model').click();await page.locator('#settings-connection-status').filter({hasText:'Disconnected.'}).waitFor();
    assert.equal(await page.evaluate(()=>resolvedAssistantModel()),'local');
    const signedIn=async pass=>{
      const peer=await browser.newPage();
      await peer.goto(origin+'/beta/login');await peer.getByLabel('Email',{exact:true}).fill('agent@example.test');
      await peer.getByLabel('Password',{exact:true}).fill(pass);await b('Sign in',peer).click();await peer.locator('.preview-rail').waitFor();return peer;
    };
    const peer=await signedIn('fixture-account-password');
    await section('security');
    await b('Refresh sessions',settings).click();
    await settings.getByText('1 other active session.',{exact:true}).waitFor();
    await page.locator('#settings-password summary').click();
    await settings.getByLabel('Current password').fill('wrong-previous');await settings.getByLabel('New password').fill('updated-fixture-password');await b('Update password').click();
    await settings.getByText('Your current password is incorrect.').waitFor();
    await settings.getByLabel('Current password').fill('fixture-account-password');await b('Update password').click();
    await settings.getByText('Password updated. Other sessions have been signed out.').waitFor();
    await peer.reload();await b('Sign in',peer).waitFor();await peer.close();
    const fresh=await signedIn('updated-fixture-password');await openSettings(fresh);
    await fresh.locator('#settings-profile').getByRole('button',{name:'Edit profile',exact:true}).click();
    assert.equal(await fresh.getByRole('textbox',{name:'Display name'}).inputValue(),'Sam Reviewer');
    await fresh.locator('#settings-tab-preferences').click();
    assert.equal(await fresh.getByLabel('Compact file rows').isChecked(),true);await fresh.close();assert.deepEqual(errors,[]);
    console.log('Passed project tasks, file organization, notes, calendar and draft receipts, rollback, Settings persistence, model lookup and actions, cancellation, disconnection, password rotation and account isolation.');
  }finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));beta.db.close();await rm(dir,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});

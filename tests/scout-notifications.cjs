const toggleNotifications=require('./notification-menu.cjs');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {join}=require('node:path');
const {tmpdir}=require('node:os');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'scout-alerts-'));
  const handler=createWorkspaceHandler({models:[],apiKey:'',anthropicKey:'',geminiKey:'',meetingOrigin:null,meetingArchiveDirectory:dir});
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const context=await browser.newContext({viewport:{width:1140,height:800}});
  const page=await context.newPage();
  const errors=[];
  context.on('weberror',event=>errors.push(event.error().stack || String(event.error())));
  page.setDefaultTimeout(8500);
  const bell=page.locator('#notifications-toggle'),menu=page.locator('#workspace-notifications');
  const prompt=page.locator('#assistant-prompt');
  const items=menu.locator('.scout-notice');
  const dialog=page.locator('#file-action-dialog');
  const checkDialog=async (kind,title)=>{
    await dialog.waitFor({state:'visible'});
    assert.equal(await dialog.locator('#file-action-title').innerText(),kind);
    assert.equal(await dialog.locator('input').first().inputValue(),title);
    await shot('open-'+kind.toLowerCase().replaceAll(' ','-'));
    await dialog.getByRole('button',{name:/^(Cancel|Close draft)$/}).click();
  };
  const shot=async name=>{
    if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,name+'.png')});
  };
  const send=async text=>{
    await prompt.fill(text);
    await prompt.press('Enter');
  };
  const wait=async()=>page.waitForFunction(()=>!pendingAssistantModels && !assistantSubmitting.size && !assistantRequests.size && !!assistantConversation());
  // For instantaneous local operations, simulate a hidden document at delivery.
  // The held meeting below also exercises a real tab switch while work is running.
  const away=async action=>{
    await page.evaluate(()=>Object.defineProperty(document,'hidden',{value:true,configurable:true}));
    try{await action();}finally{await page.evaluate(()=>delete document.hidden);}
  };
  const sendAway=text=>away(async()=>{await send(text);await wait()});
  try{
    await page.goto(base+'/chat/new');
    await require('./delegate-scout.cjs')(page);
    await prompt.waitFor({state:'visible'});
    await page.evaluate(()=>setWorkspacePreference('assistantContext','workspace'));
    await send('Hi');
    await page.locator('.assistant-assistant').filter({hasText:'How can I help'}).waitFor();
    await send('Create note "Visible result": "Keep this in the chat"');
    await page.getByRole('button',{name:'Open Visible result'}).waitFor();
    await sendAway('What can you do?');
    await sendAway('Explain how ocean currents work');
    await page.locator('.assistant-assistant').last().filter({hasText:/connected model/}).waitFor({state:'visible'});
    await page.evaluate(()=>briqPreferences.notify('calendar','Event saved.','In app'));
    assert.equal(await bell.locator('.scout-count').isVisible(),false);
    await toggleNotifications(page);
    assert.equal(await items.count(),0);
    assert.ok(await menu.getByText('No notifications yet',{exact:true}).isVisible());
    await toggleNotifications(page);
    console.log('PASS no foreground confirmations or ordinary replies, including replies delivered while away.');
    await sendAway('Create project "Product launch" with tasks Review budget, Prepare slides and Confirm venue');
    assert.equal(await page.evaluate(()=>files.find(f=>f.name==='Product launch')?.tasks.length),3);
    await sendAway('Create note "Meeting brief": "Review the launch plan."');
    assert.equal(await page.evaluate(()=>files.find(f=>f.name==='Meeting brief')?.content),'Review the launch plan.');
    assert.equal(await bell.locator('.scout-count').isVisible(),false);
    console.log('PASS routine project and note updates stay in chat while away.');
    const soon=await page.evaluate(()=>calendarTime(new Date(Date.now()+10*60000),false).replace('T',' at '));
    // Hold the local request while navigating to another Briq tab. The real server reserves the meeting.
    const resume=Promise.withResolvers();
    await page.route('**/reserve',async r=>{await resume.promise;await r.continue();},{times:1});
    await Promise.all([
      page.waitForRequest('**/reserve'),
      send('Schedule meeting "Launch review" '+soon)
    ]);
    const original=await page.evaluate(()=>assistantThreadId);
    // Deliver the result while the new tab is still initializing its app state.
    const appScript=Promise.withResolvers();
    await page.route('**/app.js',route=>{appScript.resolve(route)});
    await page.locator('#assistant-new').click({modifiers:['Shift']});
    await page.locator('iframe.live-tab-body[data-nav-active]').waitFor();
    await page.waitForFunction(()=>!!document.querySelector('iframe.live-tab-body[data-nav-active]').contentWindow.scoutChatVisible);
    await toggleNotifications(page);
    assert.equal(await items.count(),0);
    assert.equal(await bell.locator('.scout-count').isVisible(),false);
    await shot('working');
    resume.resolve();
    await menu.locator('[data-state=upcoming]').filter({hasText:'Launch review'}).waitFor({timeout:15000});
    const script=await appScript.promise;
    await script.continue();
    await page.unroute('**/app.js');
    assert.equal(await bell.locator('.scout-count').innerText(),'1');
    const event=await page.evaluate(()=>workspaceRecords.find(r=>r.title==='Launch review'));
    assert.ok(event.meetingArchiveAccess && event.type==='meeting');
    await page.mouse.move(470,420);
    await shot('finished-dark');
    await page.evaluate(()=>synchronousTheme.set('light'));
    await shot('finished-light');
    const other=await context.newPage();
    await other.goto(base+'/recent');
    const synced=other.locator('#notifications-toggle .scout-count');
    await other.locator('#sidebar-profile').click();
    await synced.waitFor({state:'visible',timeout:5000});
    assert.equal(await synced.innerText(),'1');
    assert.equal(await other.locator('#sidebar-profile[data-activity-indicator]').count(),1);
    await page.bringToFront();
    if(!await menu.isVisible())await toggleNotifications(page);
    await menu.getByRole('button',{name:'Read all',exact:true}).click();
    assert.equal(await bell.locator('.scout-count').isVisible(),false);
    assert.equal(await items.count(),1);
    await synced.waitFor({state:'hidden',timeout:5000});
    assert.equal(await other.locator('#sidebar-profile[data-activity-indicator]').count(),0);
    await other.close();
    console.log('PASS unread badge survived a fresh page load, and Read all synced across browser tabs.');
    assert.deepEqual(await items.locator('svg').evaluateAll(icons=>icons.map(i=>i.dataset.type)),['Meetings']);
    await menu.locator('[data-state=upcoming]').first().click();
    await checkDialog('Meeting','Launch review');
    await page.evaluate(id=>window.showScoutReceipt(id,assistantConversation(id).content.at(-1).id),original);
    await page.waitForFunction(id=>!document.querySelector('iframe.live-tab-body[data-nav-active]') && assistantThreadId===id,original);
    assert.equal(await bell.locator('.scout-count').isVisible(),false);
    assert.equal(await page.locator('#assistant-thread .assistant-assistant').last().isVisible(),true);
    console.log('PASS local room reservation, in-progress state, unread result while on a different tab, and click to open exact meeting.');
    await sendAway('Take meeting notes for "Launch review": "Avery will confirm the venue."');
    assert.ok(await page.evaluate(id=>files.some(f=>f.meetingId===id && f.content.includes('Avery')),event.id));
    await sendAway('Draft an email to team@example.test about "Launch follow-up": "Please review the plan."');
    assert.ok(await page.evaluate(()=>workspaceRecords.some(r=>r.type==='draft' && r.title==='Launch follow-up')));
    console.log('PASS saved linked meeting notes and a local email draft without sending.');
    await sendAway('Open "Missing launch notes"');
    await sendAway('Schedule event "Later" 2035-02-26 at 10 am');
    await sendAway('Create a spreadsheet named "Forecast"');
    await away(()=>page.evaluate(()=>{
      briqPreferences.notify('mail','Message sent.','In app',{type:'Email'});
      briqPreferences.notify('messages','New message','In app',{type:'Messages'});
      briqPreferences.notify('calendar','Event saved.','In app',{type:'Calendar',recordId:workspaceRecords.find(r=>r.title==='Later').id});
    }));
    await toggleNotifications(page);
    const incoming=items.filter({hasText:'New message'});
    assert.equal(await items.count(),2);
    assert.equal(await items.filter({hasText:'Launch review'}).count(),1);
    assert.equal(await incoming.count(),1);
    await page.evaluate(()=>{
      const now=Date.now();
      Date.now=()=>now+16*60000;
      window.scoutInbox.refresh();
    });
    assert.equal(await items.count(),1);
    assert.equal(await incoming.count(),1);
    await page.reload();
    await toggleNotifications(page);
    await menu.getByRole('button',{name:'Clear all',exact:true}).click();
    await toggleNotifications(page);
    await page.goto(base+'/chat/new');
    await page.evaluate(()=>window.showSettingsPage({section:'notifications'}));
    await page.locator('#settings-notifications select[aria-label="Upcoming events from Scout"]').selectOption('Off');
    await page.evaluate(()=>window.hideSettingsPage());
    await sendAway('Schedule event "Coming up" '+soon);
    assert.ok(await page.evaluate(()=>workspaceRecords.some(r=>r.title==='Coming up')));
    await toggleNotifications(page);
    assert.equal(await items.count(),0);
    assert.equal(await bell.locator('.scout-count').isVisible(),false);
    await away(()=>page.evaluate(()=>briqPreferences.notify('reminders','Review is due now','In app')));
    await items.filter({hasText:'Review is due now'}).waitFor();
    assert.equal(await items.count(),1);
    assert.deepEqual(errors,[]);
    console.log('PASS the meeting alert expires independently of Messages, Scout opt-out and reminders work.');
  }catch(error){
    console.error(errors,await page.evaluate(()=>({
      status:$('assistant-status')?.textContent,menu:$('workspace-notifications')?.innerText,href:location.href,
      pending:assistantRequests.size,meeting:workspaceRecords.some(r=>r.title==='Launch review'),
      visible:scoutChatVisible(assistantThreadId),latest:assistantConversation()?.content.at(-1)?.text
    })));
    await shot('failure');
    throw error;
  }finally{
    await browser.close();server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});

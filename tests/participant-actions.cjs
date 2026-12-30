const {chromium}=require('playwright');
const {mkdtemp,rm}=require('node:fs/promises');
const assert=require('node:assert/strict');
(async()=>{
 const {createLocalMeeting}=await import('../meeting-scout-local.mjs');
 const dir=await mkdtemp('/private/tmp/scout-actions-');
 const server=createLocalMeeting({meetingArchiveDirectory:dir,collabDirectory:dir+'/collab'});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({channel:'chrome'});
 try{
   const page=await browser.newPage();
   await page.goto(base+'/meetings');
   await page.waitForFunction(()=>typeof openMeetingFollowUp==='function');
   const open=kind=>page.evaluate(k=>openMeetingFollowUp(k,'Launch review','Discuss the Thursday launch.'),kind);
   await open('task');
   const dialog=page.locator('#file-action-dialog');
   assert.equal(await dialog.locator('[aria-label="Task"]').inputValue(),'Launch review');
   assert.match(await dialog.innerText(),/Thursday/);
   await dialog.locator('[aria-label="New folder name"]:visible').count().then(async n=>{if(n)await dialog.locator('[aria-label="New folder name"]').fill('Review')});
   await dialog.getByRole('button',{name:'Create',exact:true}).click();
   await page.waitForFunction(()=>files.some(f=>f.tasks?.some(t=>t.title==='Launch review'&&t.description.includes('Thursday'))));
   console.log('PASS task created');
   await open('event');
   assert.equal(await dialog.locator('[aria-label="Title"]').inputValue(),'Launch review');
   await dialog.getByLabel("Date",{exact:true}).fill("2099-06-01");await dialog.getByLabel("Start",{exact:true}).fill("09:30");await dialog.getByLabel("End",{exact:true}).fill("10:00");
   await dialog.locator('[type=submit],button.primary').last().click();
   await page.waitForFunction(()=>workspaceRecords.some(r=>r.title==='Launch review'&&r.type==='event'));
   console.log('PASS event created');
   await assert.rejects(open('draft'),/Connect a mailbox/);
   console.log('PASS missing mailbox keeps draft');
   await open('doc');
   assert.ok(await page.evaluate(()=>files.some(f=>f.name==='Launch review'&&f.type==='Doc'&&f.content.includes('Thursday'))));
   console.log('PASS document created');
 }finally{await browser.close();server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});

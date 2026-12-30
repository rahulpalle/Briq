const {chromium}=require('playwright');
const {mkdtemp,rm}=require('node:fs/promises');
const assert=require('node:assert/strict');
(async()=>{
 const {createLocalMeeting}=await import('../meeting-scout-local.mjs');
 const dir=await mkdtemp('/private/tmp/room-scout-planned-');
 const server=createLocalMeeting({meetingArchiveDirectory:dir,collabDirectory:dir+'/collab'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 try{
   const page=await browser.newPage({viewport:{width:1280,height:880}});
   const btn=(root,name)=>root.getByRole('button',{name,exact:true});
   const photo=async(name)=>{
     if(!process.env.SHOTS)return;
     for(const mode of ['light','dark']){
       for(const frame of page.frames())await frame.evaluate(t=>document.documentElement.dataset.theme=t,mode);
       await page.waitForTimeout(250);
       await page.screenshot({path:process.env.SHOTS+'/'+name+'-'+mode+'.png'});
     }
   };
   page.on('pageerror',e=>console.log(e.message));
   await page.goto(origin);
   await btn(page,'Meetings').click();
   const hub=page.frameLocator('iframe.live-tab-body:not([hidden])');
   await btn(hub,'New meeting options').click();
   await btn(hub.locator('.call-hub-actions .library-popup'),'Schedule meeting').click();
   const schedule=hub.locator('#file-action-dialog');
   await schedule.getByLabel('Title',{exact:true}).fill('Design review');
   await schedule.getByLabel('Start',{exact:true}).fill('2099-06-01T09:30');
   await page.waitForTimeout(1000);
   await schedule.getByLabel('Scout',{exact:true}).selectOption('On demand');
   await photo('26-schedule');
   await btn(schedule,'Save').click();
   await schedule.waitFor({state:'hidden'});
   await hub.locator('.meeting-entry-title').filter({hasText:'Design review'}).click();
   const address=await hub.getByRole('link',{name:'Call again',exact:true}).getAttribute('href');
   await page.evaluate(()=>{localStorage.clear();sessionStorage.clear()});
   await page.goto(address);
   await page.getByText('Remove Scout',{exact:true}).waitFor();
   await photo('27-scheduled-lobby');
   await page.click('#join-submit');
   await page.locator('#ms-tile .badge').filter({hasText:'Scout'}).waitFor();
   assert.equal(await page.locator('#ms-tile').count(),1);
   console.log('PASS scheduled contact, lobby, join');
 } finally {await browser.close();server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exit(1)});

const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const assert=require('node:assert/strict');
(async()=>{
 const {createWorkspaceHandler}=await import('../server.mjs');
 const dir=await mkdtemp('/private/tmp/briq-room-');
 const server=createServer(createWorkspaceHandler({meetingArchiveDirectory:dir}));
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 let browser;
 try{
 browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
 const errors=[];

 const page=await browser.newPage({viewport:{width:1440,height:850},permissions:['clipboard-read','clipboard-write']});
 page.setDefaultTimeout(3500);
 page.on('pageerror',e=>{console.error(e);errors.push(e)});
 const room=crypto.randomUUID(),secret=crypto.randomUUID();
 const reserve=await page.request.post(origin+'/api/meetings/'+room+'/reserve',{data:{secret}});
 assert(reserve.ok(),await reserve.text());
 const url=origin+'/call.html#'+room;
 await page.addInitScript(url=>{
   localStorage.setItem('synchronous.displayName','Rahul Palle');
   localStorage.setItem('synchronous.records',JSON.stringify([{type:'meeting',title:'Weekly sync',url}]));
   Object.defineProperty(navigator,'share',{value:async data=>{window.shared=data;}});
 },url);
 // Simulate the separate meeting service configured in the hosted workspace.
 await page.route('**/call.html',async route=>{
   const response=await route.fetch();
   await route.fulfill({response,body:(await response.text()).replace('<head>','<head><meta name="briq-meeting-origin" content="https://meet.example.test">')});
 });
 await page.goto(url+'~'+secret);
 const code=Buffer.from(room.replaceAll('-',''),'hex').toString('base64url');
 const invite=origin+'/join/'+code;
 const click=id=>page.locator('#'+id).click();
 const shot=async view=>{
 for(const theme of ['light','dark']){
 await page.evaluate(t=>window.synchronousTheme.set(t),theme);
 await page.evaluate(()=>document.fonts.ready);
 await page.waitForFunction(t=>document.documentElement.dataset.theme===t,theme);
 assert.equal(await page.locator('.call-brand,#avatar,#options').count(),0);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/'+view+'-'+theme+'.png'});
 }};
 // Hosted lobbies ignore standalone display names. Enter the host name explicitly.
 assert.equal(await page.inputValue('#name'),'');
 await page.fill('#name','Rahul Palle');
 assert.equal(await page.textContent('#preview .initial'),'RP');
 assert(await page.isVisible('#meeting-access-help'));
 const mirrored=()=>page.locator('#local-video').evaluate(v=>new DOMMatrix(getComputedStyle(v).transform==='none'?undefined:getComputedStyle(v).transform).a===-1);
 assert(await mirrored());
 await shot('lobby');
 for(const width of [1152,810,390]){
   await page.setViewportSize({width,height:800});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'lobby overflow '+width);
 }
 await page.setViewportSize({width:1440,height:850});
 await click('invite-team');
 assert.equal(await page.evaluate(()=>window.shared.url),invite);
 await click('invite');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),invite);

 await click('picture');await page.locator('#popup').getByText('Forest',{exact:true}).click();
 await page.selectOption('#background','');
 for(const id of ['audio','video']){
 await click(id);await page.waitForSelector('#'+id+'[aria-pressed=true]');
 await click(id);await page.waitForSelector('#'+id+'[aria-pressed=false]');
 }
 for(const id of ['mics','cameras','speakers']){
   const list=page.locator('#'+id);
   if(await list.locator('option').count()>1){
      await list.selectOption({index:1});assert(await list.inputValue());
      await list.selectOption({index:0});
   }
 }
 await click('join-submit');await page.waitForSelector('#stage');
 assert.equal(await page.textContent('#preview .initial'),'RP');
 await page.waitForFunction(()=>document.querySelector('#duration').textContent>='00:02');
 assert.equal(await page.innerText('#invite'),'');
 await click('invite');
 assert.equal(await page.textContent('#invite-url'),invite);
 await click('copy-link');
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),invite);
 for(const id of ['people-button','chat-button']){
   const bg=()=>page.locator('#'+id).evaluate(el=>getComputedStyle(el).backgroundColor);
   assert.equal(await bg(),'rgba(0, 0, 0, 0)');
   await click(id);await page.mouse.move(0,0);assert.notEqual(await bg(),'rgba(0, 0, 0, 0)');
   await click(id);await page.mouse.move(0,0);assert.equal(await bg(),'rgba(0, 0, 0, 0)');
 }
 await click('video');
 await page.waitForFunction(()=>document.querySelector('#local-video').videoWidth>0);
 assert(await mirrored());
 for(const expected of [false,true]){
   await click('video-options');
   await page.locator('#popup').getByText('Mirror my camera').click();
   assert.equal(await mirrored(),expected);
 }
 assert(await page.evaluate(()=>document.querySelector('#people-button path').getAttribute('d')===iconPaths.people));
 for(const width of [666,680,801,810,1250]){
   await page.setViewportSize({width,height:750});
   assert(await page.evaluate(()=>{
     const v=document.querySelector('#local-video'),t=document.querySelector('#toolbar');
     return getComputedStyle(v).objectFit==='cover' && getComputedStyle(v).padding==='0px' &&
       t.clientWidth-t.firstElementChild.offsetWidth-t.lastElementChild.offsetWidth<30 && document.documentElement.scrollWidth<=innerWidth;
   }));
   if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/camera-'+width+'.png'});
 }
 await click('video');await page.setViewportSize({width:1440,height:850});
 const guest=await browser.newPage();
 guest.setDefaultTimeout(6000);
 await page.bringToFront();
 await click('invite');await click('copy-link');
 const copied=await page.evaluate(()=>navigator.clipboard.readText());
 assert.equal(copied,invite);
 await guest.goto(copied);
 await guest.getByText('Ready to join?',{exact:true}).waitFor();
 await guest.fill('#name','Alex Morgan');
 assert.equal(await guest.getByText(/participants? in the call/).count(),0);
 for(const theme of ['dark','light']){
   await guest.evaluate(t=>window.synchronousTheme.set(t),theme);
   await guest.mouse.move(0,0);
   await guest.locator('#name').blur();
   if(process.env.PROOF)await guest.screenshot({path:process.env.PROOF+'/guest-'+theme+'.png'});
 }
 await guest.click('#join-submit');
 await guest.getByText('Waiting for the host to admit you…').waitFor();
 assert(!await guest.isVisible('#stage'));
 await click('lobby-mode');
 await page.getByRole('button',{name:'Admit Alex Morgan'}).click();
 await page.getByText('No one is waiting').waitFor();
 await page.keyboard.press('Escape');
 await guest.waitForSelector('#stage');
 await page.waitForSelector('#call-info #people-button[data-count="2"]');
 if(process.env.PROOF){
   for(const theme of ['dark','light']){
     for(const [role,client] of [['host',page],['guest',guest]]){
       await client.evaluate(t=>window.synchronousTheme.set(t),theme);
       await client.waitForSelector('#people-button[data-count="2"]');
       await client.screenshot({path:process.env.PROOF+'/'+role+'-live-'+theme+'.png'});
     }
   }
 }
 if(await page.isVisible('#side'))await click('close-panel');
 await guest.waitForFunction(()=>document.querySelector('#duration').textContent>='00:02');
 assert((await guest.textContent('#duration'))>='00:02','Guest should see elapsed room time');
 assert.equal(await page.locator('#clock svg').count(),1);
 assert.equal(await page.textContent('#status'),'');
 const elapsed=await page.textContent('#duration');
 assert.match(elapsed,/^\d{2}:\d{2}$/);
 await page.waitForFunction(prev=>document.querySelector('#duration').textContent!==prev,elapsed);
 await page.waitForSelector('#room-controls #transcript-button + #leave');
 assert.equal(await page.locator('footer #hand').count(),0);
 assert.deepEqual(await page.locator('#media-controls .pair button:first-child').evaluateAll(list=>list.map(b=>b.id)),['record','audio','video','screen','fullscreen','smile']);
 await page.waitForSelector('#call-info #people-button + #clock + #lobby-mode + #invite + #chat-button + #more');
 assert(await page.isVisible('#lobby-mode'));
 assert(!await guest.isVisible('#lobby-mode'));
 assert(!await page.isVisible('.call-brand'));
 assert.equal(await page.locator('#tiles .tile-pin').count(),0);
 assert.equal((await page.locator('#meeting-code').boundingBox()).x,(await page.locator('header').boundingBox()).x);
 await shot('room');
 await click('smile');await page.locator('#popup button').first().click();
 await guest.waitForSelector('#tiles .tile:not(#preview) .reaction');
 await click('video-options');await page.locator('#popup').getByText('Backgrounds').click();
 await page.locator('#popup').getByText('Forest').click();
 await guest.waitForSelector('#tiles .tile:not(#preview)[data-background=forest]');
 await click('video');
 // The synthetic camera is green. Check the actual decoded remote frame, not the tile style.
 const pixelMatches=style=>{
   const video=document.querySelector('#tiles .tile:not(#preview) video');
   if(!video?.videoWidth)return false;
   const ctx=document.createElement('canvas').getContext('2d');
   ctx.drawImage(video,0,0,1,1);
   const [r,g,b]=ctx.getImageData(0,0,1,1).data;
   return style==='forest'?r>30 && g>r && b>r && g<150:r>b && b>g && g>30;
 };
 await guest.waitForFunction(pixelMatches,'forest',{timeout:15000});
 await click('video-options');await page.locator('#popup').getByText('Backgrounds').click();
 await page.locator('#popup').getByText('Dusk').click();
 await guest.waitForFunction(pixelMatches,'dusk',{timeout:10000});
 if(process.env.PROOF)await guest.screenshot({path:process.env.PROOF+'/remote-dusk.png'});
 await click('video');
 for(const width of [390,680,1200]){
   await page.setViewportSize({width,height:800});
   for(const id of ['chat','people']){
     await click(id+'-button');
     const side=await page.locator('#side').boundingBox(),tiles=await page.locator('#tiles').boundingBox();
     assert(tiles.width>120 && tiles.x+tiles.width<=side.x && side.x+side.width<=width);
     if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/'+id+width+'.png'});
     if(id==='people')await page.keyboard.press('Escape');else await click('close-panel');
     assert(!await page.isVisible('#side'));
   }
 }
 await guest.click('#leave');await guest.close();
 await page.waitForSelector('#people-button[data-count="1"]');
 for(const width of [1280,1152,1024,760,390]){
   await page.setViewportSize({width,height:800});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'overflow '+width);
 }
 await page.setViewportSize({width:1440,height:850});
 for(const id of ['audio-options','video-options','screen-options','record-options']){
 await click(id);await page.waitForSelector('#popup button');await page.keyboard.press('Escape');
 }
 await click('video-options');await page.locator('#popup').getByText('Backgrounds').click();
 await page.locator('#popup').getByText('Dusk').click();
 assert.equal(await page.getAttribute('#preview','data-background'),'dusk');
 await click('fullscreen');await page.waitForFunction(()=>document.fullscreenElement!==null);await click('fullscreen');
 await click('smile');await page.locator('#popup button').first().click();await page.waitForSelector('.reaction');
 for(const id of ['people-button','chat-button','transcript-button','notes-button','assets-button']){
 if(['notes-button','assets-button'].includes(id))await click('more');
 await click(id);await page.waitForSelector('#side');await click('close-panel');
 }
 for(const [button,target] of [['settings-button','settings #mics'],['open-transcript','transcript']]){
   await click('more');await click(button);
   await page.waitForSelector('#'+target);
   await click('close-panel');
 }
 {
   const id='lock';
   const prior=await page.getAttribute('#'+id,'aria-pressed');
   for(const value of [String(prior!=='true'),prior]){
     await click('more');
     await click(id);
     await page.waitForSelector('#'+id+'[aria-pressed='+value+']',{state:'attached'});
   }
 }
 await click('more');await click('hand');await page.waitForSelector('[data-indicator=hand]');
 await click('leave');await page.waitForSelector('#setup #audio');
 assert.deepEqual(errors,[]);console.log('meeting UI passed');
 }finally{await browser?.close();server.close();await rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});

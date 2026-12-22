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
   localStorage.setItem('synchronous.records',JSON.stringify([{type:'meeting',title:'Weekly sync',url}]));
   Object.defineProperty(navigator,'share',{value:async data=>{window.shared=data;}});
 },url);
 await page.goto(url+'~'+secret);
 const click=id=>page.locator('#'+id).click();
 const shot=async view=>{
 for(const theme of ['light','dark']){
 await page.evaluate(t=>window.synchronousTheme.set(t),theme);
 await page.evaluate(()=>document.fonts.ready);
 assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
 assert(await page.locator('.call-brand img').evaluate(e=>e.naturalWidth>0));
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/'+view+'-'+theme+'.png'});
 }};
 await page.fill('#name','Rahul Palle');
 await click('public');await click('private');
 await shot('lobby');
 for(const width of [1152,810,390]){
   await page.setViewportSize({width,height:800});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'lobby overflow '+width);
 }
 await page.setViewportSize({width:1440,height:850});
 await click('invite-team');
 assert.equal(await page.evaluate(()=>window.shared.url),url);
 await click('invite');assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),url);
 await page.click('#options summary');await click('test-sound');await click('mirror');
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
 const guest=await browser.newPage();
 guest.setDefaultTimeout(6000);
 await guest.goto(url);
 await guest.fill('#name','Alex Morgan');
 await guest.click('#join-submit');
 await page.getByRole('button',{name:'Admit Alex Morgan'}).click();
 await guest.waitForSelector('#stage');
 await page.waitForSelector('#call-info #people-button[data-count="2"]');
 if(await page.isVisible('#side'))await click('close-panel');
 await guest.waitForFunction(()=>document.querySelector('#duration').textContent>='00:02');
 assert((await guest.textContent('#duration'))>='00:02','Guest should see elapsed room time');
 assert.equal(await page.locator('#clock svg').count(),1);
 assert.equal(await page.textContent('#status'),'');
 const elapsed=await page.textContent('#duration');
 assert.match(elapsed,/^\d{2}:\d{2}$/);
 await page.waitForFunction(prev=>document.querySelector('#duration').textContent!==prev,elapsed);
 await page.waitForSelector('#room-controls #hand + #fullscreen + #more');
 assert(!await page.isVisible('.call-brand'));
 assert.equal(await page.locator('#tiles .tile-pin').count(),0);
 assert.equal((await page.locator('#meeting-code').boundingBox()).x,(await page.locator('header').boundingBox()).x);
 await shot('room');
 await click('smile');await page.locator('#popup button').first().click();
 await guest.waitForSelector('#tiles .tile:not(#preview) .reaction');
 await click('video-options');await page.locator('#popup').getByText('Backgrounds').click();
 await page.locator('#popup').getByText('Forest').click();
 await guest.waitForSelector('#tiles .tile:not(#preview)[data-background=forest]');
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
 for(const id of ['lock','lobby-mode']){
   const prior=await page.getAttribute('#'+id,'aria-pressed');
   for(const value of [String(prior!=='true'),prior]){
     await click('more');await click(id);
     await page.waitForSelector('#'+id+'[aria-pressed='+value+']',{state:'attached'});
   }
 }
 await click('hand');await page.waitForSelector('[data-indicator=hand]');
 await click('leave');await page.waitForSelector('#setup #audio');
 assert.deepEqual(errors,[]);console.log('meeting UI passed');
 }finally{await browser?.close();server.close();await rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});

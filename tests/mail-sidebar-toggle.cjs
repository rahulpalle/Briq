const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const page=await browser.newPage({viewport:{width:1180,height:800},reducedMotion:'reduce'});
    await page.route('https://**/*',r=>r.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded'});
    const click=selector=>page.locator(selector).click({timeout:6000});
    const open='.global-tab-bar>.preview-sections',close='.context-head [aria-label="Collapse sidebar"]';
    const mail='.preview-rail [data-group="Mail"]';
    await click(mail);
    await page.locator('.context-head h2').filter({hasText:'Mail'}).waitFor();
    for(const split of [false,true]){
      if(split){
        await click('.global-tab-bar #assistant');
        await page.frameLocator('.live-tab-body[data-side=right]:visible').locator('#assistant-prompt').waitFor();
        await click('#left-pane-tabs .pane-tab-group>button:first-child');
      }
      for(const theme of ['dark','light']){
        await page.evaluate(t=>synchronousTheme.set(t),theme);
        const shot=async state=>{
          await page.mouse.move(330,360);
          if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/'+theme+'-'+(split?'split':'single')+'-'+state+'.png',clip:{x:0,y:0,width:1180,height:195},animations:'disabled'});
        };
        await click(close);
        await page.locator(open).waitFor({timeout:5000});
        await shot('closed');
        const icon=await page.locator(open).boundingBox();
        const back=await page.locator(split?'#left-pane-tabs .pane-step:first-child':'.home-tab-navigation button:first-child').boundingBox();
        console.log(theme,split,icon,back);
        assert.ok(icon.x+icon.width<=back.x && back.x-icon.x-icon.width<=10);
        await click(open);
        await page.locator(close).waitFor({timeout:5000});
        await shot('open');
        assert.equal(await page.locator('.context-head h2').innerText(),'Mail');
        assert.equal(await page.locator(open).isVisible(),false);
      }
      if(split)await click('#right-pane-tabs .pane-tab-group>button:first-child');
      const strips=page.locator('.workspace-tab-viewport:visible');
      await strips.evaluateAll(nodes=>nodes.forEach(strip=>{
        const tab=strip.querySelector('.pane-tab-group,.assistant-tab:not([hidden])');
        for(let i=0;i<32;i++){
          const copy=tab.cloneNode(true);
          copy.dataset.copy='';
          copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
          tab.after(copy);
        }
        strip.scrollLeft=strip.scrollWidth;
      }));
      await click(close);
      await page.locator(open).waitFor();
      const icon=await page.locator(open).boundingBox();
      const back=await page.locator(split?'#left-pane-tabs .pane-step:first-child':'.home-tab-navigation button:first-child').boundingBox();
      assert.ok(icon.x+icon.width<=back.x && back.x-icon.x-icon.width<=10);
      await click(open);
      await page.locator(close).waitFor();
      assert.equal(await page.locator('.context-head h2').innerText(),split?'Chat':'Mail');
      await page.evaluate(()=>document.querySelectorAll('.workspace-tab-viewport [data-copy]').forEach(el=>el.remove()));
      console.log('Crowded sidebar passed',split);
    }
  }finally{await browser.close();server.closeAllConnections();server.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

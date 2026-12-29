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
    const toggle=page.locator('.global-tab-bar #assistant');
    await toggle.waitFor();
    for(const split of [false,true]){
      if(split){
        await toggle.click();
        await page.locator('.split-pane-nav .pane-tab-group').first().waitFor();
      }
      const strips=page.locator('.workspace-tab-viewport:visible');
      assert.equal(await strips.count(),split?2:1);
      // Stress layout without loading dozens of background workspaces.
      await strips.evaluateAll(nodes=>nodes.forEach(strip=>{
        const tab=strip.querySelector('.pane-tab-group,.assistant-tab:not([hidden])');
        for(let i=0;i<32;i++){
          const copy=tab.cloneNode(true);
          copy.dataset.copy='';
          copy.querySelectorAll('[id]').forEach(el=>el.removeAttribute('id'));
          copy.querySelectorAll('button').forEach(b=>{b.removeAttribute('data-workspace-selected');b.setAttribute('aria-pressed','false');b.removeAttribute('aria-selected')});
          tab.after(copy);
        }
      }));
      for(const width of [1180,840,720,390]){
        await page.setViewportSize({width,height:800});
        await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
        for(const end of [true,false]){
          const results=await strips.evaluateAll((nodes,end)=>nodes.map(strip=>{
            strip.scrollLeft=end?strip.scrollWidth:0;
            const nav=strip.parentElement;
            const buttons=[...nav.querySelectorAll(':scope > button,.home-tab-navigation button'),document.querySelector(nav.dataset.side==='left'?'.left-pane-actions':'[aria-label="Selected tab actions"]')];
            return {overflow:strip.scrollWidth>strip.clientWidth,count:buttons.length,missed:buttons.filter(b=>{
              const box=b.getBoundingClientRect();
              return !box.width || box.left<0 || box.right>innerWidth || !b.contains(document.elementFromPoint(box.x+box.width/2,box.y+box.height/2));
            }).map(b=>[b.ariaLabel||b.title,b.getBoundingClientRect().x,document.elementFromPoint(b.getBoundingClientRect().x+10,30)?.outerHTML.slice(0,100)])};
          }),end);
          console.log({split,width,end},JSON.stringify(results));
          for(const r of results)assert.deepEqual(r,{overflow:true,count:4,missed:[]});
        }
        if(process.env.PROOF && width===1180)for(const theme of ['dark','light']){
          await page.evaluate(t=>synchronousTheme.set(t),theme);
          await page.mouse.move(300,220);
          await page.screenshot({path:process.env.PROOF+'/'+theme+'-'+(split?'double':'single')+'.png',clip:{x:0,y:0,width,height:95},animations:'disabled'});
        }
      }
      await page.evaluate(()=>document.querySelectorAll('.workspace-tab-viewport [data-copy]').forEach(el=>el.remove()));
      await page.setViewportSize({width:1180,height:800});
    }
  }finally{await browser.close();server.closeAllConnections();server.close()}
})().catch(err=>{console.error(err);process.exitCode=1});

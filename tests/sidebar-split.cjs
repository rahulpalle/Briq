const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const {mkdir}=require('node:fs/promises');
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const proof=process.env.PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    for(const theme of ['dark','light']){
      const page=await browser.newPage({viewport:{width:1440,height:850},reducedMotion:'reduce'});
      page.setDefaultTimeout(20000);
      const errors=[];
      page.on('pageerror',e=>{errors.push(e.message);console.log(e.stack)});
      await page.route('https://**/*',r=>r.abort());
      const shot=async name=>{if(proof)await page.screenshot({path:proof+'/'+theme+'-'+name+'.png',animations:'disabled'})};
      try{
        await page.goto(origin+'/chat/new');
        const input=page.locator('#assistant-prompt'),toggle=page.locator('.global-tab-bar #assistant');
        await input.fill('Keep this draft on the left');
        await page.evaluate(t=>{synchronousTheme.set(t);openSavedWorkspacePage({params:'view=Messages'})},theme);
        await page.locator('.global-tab-bar .launcher-tab').filter({hasText:'Messages'}).waitFor();
        await page.locator('#assistant-tabs [role=tab]').first().click();
        await toggle.click();
        const side=name=>page.locator('.split-pane-nav[data-side='+name+']');
        const left=side('left'),right=side('right'),tabs=nav=>nav.locator('.pane-tab-group');
        const frame=page.frameLocator('.live-tab-body[data-side=right]:visible');
        await frame.locator('body.embedded-split-tab').waitFor();
        await frame.locator('#assistant-prompt').click();
        await frame.locator('#assistant-prompt').fill('Keep this draft on the right');
        assert.equal(await input.inputValue(),'Keep this draft on the left');
        assert.equal(await tabs(left).count(),2);
        assert.equal(await tabs(right).count(),1);
        assert.equal(await frame.locator('#assistant-prompt').inputValue(),'Keep this draft on the right');
        const checkRow=async()=>{
          const geometry=await page.evaluate(()=>{
            const navs=[...document.querySelectorAll('.split-pane-nav')];
            return {
              tops:navs.map(nav=>nav.getBoundingClientRect().top),
              height:navs[0].offsetHeight,
              content:document.querySelector('.live-tab-body[data-side=right]:not([hidden])').getBoundingClientRect().top,
              divider:getComputedStyle(document.querySelector('.workspace-splitter'),'::after').borderLeft,
              rail:getComputedStyle(document.querySelector('.preview-rail')).borderRight
            };
          });
          assert.deepEqual(geometry.tops,[0,0]);
          assert.equal(geometry.content,geometry.height);
          assert.equal(geometry.divider,geometry.rail);
        };
        await checkRow();
        await shot('split');
        const line=page.locator('.workspace-splitter');
        const box=await line.boundingBox();
        await page.mouse.move(box.x+5,360);
        await page.mouse.down();
        await page.mouse.move(box.x-165,360,{steps:12});
        await page.mouse.up();
        assert.ok((await right.boundingBox()).width>(await left.boundingBox()).width+250);
        await checkRow();
        await shot('resized');
        const tab=(nav,title)=>nav.locator('.pane-tab-group>button:first-child').filter({hasText:title});
        await tab(left,'Messages').dragTo(right);
        assert.equal(await tabs(right).count(),2);
        await tab(right,'Messages').dragTo(left);
        assert.equal(await tabs(left).count(),2);
        const messages=page.frameLocator('.live-tab-body[data-side=left]:visible').locator('.messages-new');
        await messages.waitFor();
        const checkFocus=async(nav,label)=>{
          await page.locator('.context-head h2').filter({hasText:label}).first().waitFor();
          assert.equal(await page.locator('.split-pane-nav[data-focused]').count(),1);
          assert.ok(await nav.evaluate(el=>el.hasAttribute('data-focused')));
          const selected=page.locator('.pane-tab-group:has([aria-pressed=true])');
          const colors=await selected.evaluateAll(groups=>groups.map(g=>getComputedStyle(g).backgroundColor));
          assert.equal(colors.length,2);
          assert.notEqual(colors[0],colors[1]);
          assert.ok(!colors.includes('rgba(0, 0, 0, 0)'));
        };
        await checkFocus(left,'Messages');
        await frame.locator('#assistant-prompt').click();
        await checkFocus(right,'Chat');
        await tab(left,'Messages').click();
        await checkFocus(left,'Messages');
        await page.mouse.move(1,1);
        await shot('moved');
        await line.dblclick();
        assert.equal(await line.getAttribute('aria-valuenow'),'50');
        const first=await tabs(left).first().innerText();
        await tabs(left).first().locator('button:first-child').dragTo(left.getByRole('button',{name:'New tab in left pane'}));
        assert.equal(await tabs(left).last().innerText(),first);
        await tab(left,'Chat').click();
        assert.equal(await frame.locator('#assistant-prompt').inputValue(),'Keep this draft on the right');
        await right.getByRole('button',{name:'New tab in right pane'}).click();
        await page.locator('#creation-picker').waitFor();
        await page.locator('#creation-picker .creation-primary').click();
        await page.locator('#creation-picker .creation-options button').first().click();
        await page.locator('#creation-picker').waitFor({state:'hidden'});
        assert.equal(await tabs(right).count(),2);
        await frame.locator('body.embedded-split-tab').waitFor();
        if(theme==='dark'){
          await frame.locator('#assistant-prompt').click();
          await page.getByRole('button',{name:'Selected tab actions'}).click();
          await page.getByText('Close tab',{exact:true}).filter({visible:true}).click();
        }else await right.locator('.pane-tab-group:has([aria-pressed=true]) .pane-dismiss').click();
        assert.equal(await tabs(right).count(),1);
        await toggle.click();
        await line.waitFor({state:'hidden'});
        assert.equal(await page.locator('.global-tab-bar .closable-tab:visible,.global-tab-bar .assistant-tab:visible').count(),3);
        await page.locator('.global-tab-bar .launcher-tab').filter({hasText:'Messages'}).click();
        await toggle.click();
        await messages.waitFor();
        assert.equal(await tabs(left).count(),3);
        await frame.locator('body.embedded-split-tab').waitFor();
        await tab(right,'Chat').dragTo(left);
        await line.waitFor({state:'hidden'});
        // The Space accounts header must never intercept clicks on the split strip.
        await page.setViewportSize({width:960,height:820});
        await page.goto(origin+'/space/shared',{waitUntil:'domcontentloaded',timeout:60000});
        await page.locator('.space-accounts-path').waitFor({state:'attached'});
        await toggle.click();
        await frame.locator('#assistant-prompt').waitFor();
        await tabs(left).first().locator('button:first-child').click();
        await page.locator('.preview-rail [data-group="Browse"]').click();
        await tab(left,'Home').click();
        await shot('home');
        assert.deepEqual(errors,[]);
        console.log(theme,'passed');
      }catch(e){await shot('failure');throw e}
      await page.close();
    }
  }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

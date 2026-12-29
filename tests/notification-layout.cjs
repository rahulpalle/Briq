const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const toggleNotifications=require('./notification-menu.cjs');
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    for(const theme of ['dark','light']){
      const page=await browser.newPage({viewport:{width:1050,height:740},reducedMotion:'reduce'});
      page.setDefaultTimeout(4500);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(theme=>{if(top===window){
        localStorage.setItem('synchronous.theme',theme);
        localStorage.setItem('synchronous.displayName','Rahul Palle');
      }},theme);
      await page.route('https://**/*',r=>r.abort());
      await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new');
      const shot=async name=>{
        await page.mouse.move(0,0);
        if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/'+name+'-'+theme+'.png',animations:'disabled'});
      };
      const profile=page.locator('#sidebar-profile'),panel=page.locator('#workspace-notifications');
      await page.locator('#assistant-prompt').waitFor();
      const dotVisible=()=>profile.evaluate(el=>{
        const style=getComputedStyle(el,'::before');
        return style.content!=='none' && style.display!=='none' && style.width==='6px' && style.height==='6px';
      });
      assert.equal(await dotVisible(),false);
      const check=async locator=>{
        const box=await locator.boundingBox(),rail=await page.locator('.preview-account').boundingBox();
        assert.ok(box.x>=rail.x+rail.width && box.x<=rail.x+rail.width+10,JSON.stringify([box,rail]));
        const sidebar=await page.locator('body>.sidebar').boundingBox();
        const track=await page.evaluate(()=>parseFloat(getComputedStyle(document.body).getPropertyValue('--context-track')));
        const edge=sidebar.width>rail.width?sidebar.x+sidebar.width:rail.x+rail.width+track;
        assert.ok(box.x+box.width<=Math.min(edge-4,page.viewportSize().width),JSON.stringify({box,edge}));
        assert.ok(await locator.evaluate(el=>el.scrollWidth<=el.clientWidth));
        assert.ok(box.y+box.height>=page.viewportSize().height-20);
      };
      assert.equal(await page.locator('.global-tab-bar #notifications-toggle').count(),0);
      assert.ok(await page.locator('#assistant').evaluate(el=>el.previousElementSibling.ariaLabel==='Selected tab actions' && el.firstChild.isEqualNode(outlineIcon('sidebar'))));
      await profile.click();
      await page.locator('#rail-detail #notifications-toggle').waitFor();
      await shot('account');
      await page.locator('#notifications-toggle').click();
      await panel.waitFor();
      await check(panel);
      await shot('inbox');
      await toggleNotifications(page);
      await page.evaluate(()=>briqPreferences.notify('messages','You have a new direct message.','In app'));
      await check(page.locator('.pref-toast'));
      await shot('message');
      await page.locator('.pref-toast-close').click();
      await page.evaluate(()=>briqPreferences.notify('responses','Your report is ready.','In app',()=>{}));
      await check(page.locator('.pref-toast'));
      await shot('complete');
      await page.locator('.pref-toast-close').click();
      await page.evaluate(()=>briqPreferences.notify('test','Your weekly report is ready to review.','In app'));
      await page.locator('.pref-toast-close').click();
      assert.equal(await dotVisible(),true);
      assert.equal(await profile.getAttribute('aria-description'),'1 unread notification');
      await shot('profile-unread');
      const badge=page.locator('#settings-notifications input[aria-label="Notification badge"]');
      await badge.evaluate(el=>el.click());
      assert.equal(await dotVisible(),false);
      await badge.evaluate(el=>el.click());
      assert.equal(await dotVisible(),true);
      await toggleNotifications(page);
      await panel.locator('.scout-notice').first().waitFor();
      await check(panel);
      await shot('history');
      await toggleNotifications(page);
      assert.equal(await dotVisible(),false);
      assert.equal(await profile.getAttribute('aria-description'),null);
      await page.locator('#assistant').click();
      await page.frameLocator('.live-tab-body[data-side=right]:visible').locator('#assistant-prompt').waitFor();
      await shot('drawer');
      await page.locator('#assistant').click();
      await page.setViewportSize({width:390,height:780});
      await toggleNotifications(page);
      await check(panel);
      await toggleNotifications(page);
      await page.evaluate(()=>briqPreferences.notify('messages','Message: '+'A'.repeat(110),'In app'));
      await check(page.locator('.pref-toast'));
      assert.deepEqual(errors,[]);
      console.log(theme,'layout passed');
      await page.close();
    }
  }finally{await browser?.close();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createServer}=require('node:http');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({channel:'chrome'});
  const errors=[];
  try{
    const paths=['/file/sample-6','/browser?submitted=1&q=weekly','/calendar','/chat/new','/home','/browser','/'];
    for(const start of paths){
      if(process.argv.length>2 && !process.argv.slice(2).includes(start))continue;
      const page=await browser.newPage({viewport:{width:1320,height:820}});
      page.setDefaultTimeout(20000);
      page.on('pageerror',e=>errors.push(e.stack));
      await page.route('https://**/*',r=>r.abort());
      const go=async group=>{
        await page.locator('.preview-rail [data-group="'+group+'"]').click();
        await page.mouse.move(700,400);
      };
      const selected=page.locator('.global-tab-bar [data-workspace-selected]:visible');
      const count=()=>page.locator('.global-tab-bar .workspace-tab-icon:visible').count();
      async function home(tabs,original){
        await page.waitForURL(origin+'/home');
        await selected.filter({hasText:/^Home$/}).waitFor();
        await page.waitForFunction(()=>{
          const frame=document.querySelector('iframe.live-tab-body[data-nav-active]:not([hidden])');
          const doc=frame?frame.contentDocument:document;
          return !!doc?.querySelector('.workspace-hub .hub-customize')?.getClientRects().length && !doc.querySelector('#search-box[open]');
        });
        await page.waitForFunction(()=>document.title==='Home — Briq');
        const closeLabel=await selected.evaluate(tab=>tab.parentElement.querySelector('.assistant-tab-close')?.getAttribute('aria-label'));
        if(closeLabel!==undefined)assert.equal(closeLabel,'Close tab: Home');
        assert.equal(await count(),tabs);
        if(original){
          // Closing the editor rebuilds the file strip with the same file slot.
          if(original.file)assert.equal(await selected.evaluate(el=>el.parentElement.dataset.fileTab),original.file);
          else assert.ok(await original.button.evaluate(el=>el.isConnected && el.hasAttribute('data-workspace-selected')));
        }
        assert.equal(page.context().pages().length,1);
      }
      try{
        await page.goto(origin+start,{waitUntil:'domcontentloaded',timeout:45000});
        await selected.waitFor();
        if(['/','/browser','/home'].includes(start))await home(1);
        if(start.startsWith('/browser?')){
          await page.waitForURL(origin+'/home?submitted=1&q=weekly');
          const search=page.frameLocator('iframe.live-tab-body[data-nav-active]').locator('#search');
          assert.equal(await search.inputValue(),'weekly');
        }
        if(start==='/file/sample-6')await page.locator('#editor .note-writing-area').waitFor();
        const before=page.url();
        const tabs=await count();
        const original={button:await selected.elementHandle(),file:await selected.evaluate(el=>el.parentElement.dataset.fileTab)};
        await go('Browse');
        await home(tabs,original);
        await go('Browse');
        await home(tabs,original);
        if(start==='/chat/new'){
          await page.goBack();
          await page.waitForURL(before);
          await selected.filter({hasText:'Chat'}).waitFor();
          await page.goForward();
          await home(tabs,original);
        }
        if(start==='/calendar'){
          await page.locator('.home-tab-navigation button:first-child').click();
          await page.waitForURL('**/calendar**');
          await page.locator('.home-tab-navigation button:last-child').click();
          await home(tabs,original);
        }
        if(['/calendar','/chat/new','/home','/file/sample-6'].includes(start)){
          await page.reload({waitUntil:'domcontentloaded',timeout:45000});
          await home(tabs);
        }
        if(start==='/calendar'){
          await go('Calendar');
          await page.waitForURL('**/calendar**');
          await page.evaluate(()=>openSavedWorkspacePage({params:'view=Messages'}));
          await selected.filter({hasText:'Messages'}).waitFor();
          await page.locator('.global-tab-bar button:visible').filter({hasText:/^Calendar$/}).first().click();
          await page.getByRole('button',{name:'Selected tab actions'}).click();
          const menu=page.locator(':popover-open');
          await menu.getByRole('button',{name:'Split',exact:true}).click();
          await menu.getByRole('button',{name:'Messages',exact:true}).click();
          const pane=side=>page.locator('.split-pane-nav[data-side="'+side+'"] .pane-tab-group [aria-pressed=true]');
          await pane('left').filter({hasText:'Calendar'}).waitFor();
          const topTabs=await count();
          await go('Browse');
          await page.waitForURL(origin+'/home');
          await pane('left').filter({hasText:'Home'}).waitFor();
          await pane('right').filter({hasText:'Messages'}).waitFor();
          await page.locator('.workspace-hub .hub-customize').waitFor();
          assert.equal(await count(),topTabs);
          assert.equal(await page.locator('.pane-tab-group').count(),2);
        }
        if(start==='/home'){
          await page.evaluate(()=>openSavedWorkspacePage({params:'view=Messages'}));
          await page.waitForURL('**/messages**');
          await selected.filter({hasText:'Messages'}).waitFor();
          const second={button:await selected.elementHandle()};
          await go('Browse');
          await home(2,second);
          await go('Mail');
          await page.waitForURL('**/mail**');
          await go('Browse');
          await home(2,second);
          await go('Calendar');
          await page.waitForURL('**/calendar**');
          await page.evaluate(()=>openSavedWorkspacePage({id:'saved-home',params:'splitSearch=',title:'Home',originalTitle:'Home'}));
          await home(2,second);
          assert.equal(await selected.getAttribute('data-saved-page-id'),'saved-home');
          assert.equal(await page.evaluate(()=>{
            const url=new URL('/home/folder-1',location.href);
            return workspaceRoute.pathFromParams(workspaceRoute.paramsFromLocation(url));
          }),'/home/folder-1');
        }
        console.log('Passed',start);
      }catch(error){
        console.error(start,page.url(),await count(),await selected.allTextContents(),errors);
        throw error;
      }finally{await page.close()}
    }
    assert.deepEqual(errors,[]);
  }finally{
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});

const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {join}=require('node:path');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({channel:'chrome'});
  try{
    for(const theme of ['dark','light']){
      const page=await browser.newPage({colorScheme:theme,viewport:{width:1280,height:880},deviceScaleFactor:2});
      page.setDefaultTimeout(15000);
      await page.route('https://**/*',r=>r.abort());
      await page.addInitScript(theme=>localStorage.setItem('synchronous.theme',theme),theme);
      await page.goto('http://127.0.0.1:'+server.address().port+'/recent',{waitUntil:'domcontentloaded',timeout:45000});
      // Tasks is opt-in on a fresh sidebar.
      await page.locator('.preview-rail [data-group=More]').click();
      await page.getByRole('button',{name:'Customize sidebar'}).click();
      await page.locator('.sidebar-customizer').getByRole('checkbox',{name:'Tasks',exact:true}).check();
      await page.getByRole('button',{name:'Close sidebar customizer'}).click();
      await page.mouse.move(760,400);
      const fill=el=>el.evaluate(e=>getComputedStyle(e).backgroundColor);
      for(const group of ['Space','Mail','Messages','Calendar','Meetings','Tasks','Home']){
        const rail=page.locator('.preview-rail [data-group="'+group+'"]');
        await rail.hover();
        const menu=page.locator('#rail-flyout:popover-open[data-section="'+group+'"]');
        await menu.waitFor();
        const bg=await fill(menu);
        const pills=menu.locator(':is(button.sidebar-create-action,summary):visible').filter({hasText:/^(New|All .+)$/});
        const count=await pills.count();
        assert.equal(count,group==='Home'?1:2,group);
        if(group==='Space' && process.env.PROOF){
          await page.screenshot({path:join(process.env.PROOF,'sidebar-'+theme+'.png'),clip:{x:0,y:0,width:268,height:622}});
        }
        for(let i=0;i<count;i++){
          const pill=pills.nth(i);
          const rest=await fill(pill);
          await pill.hover();
          const hover=await fill(pill);
          console.log(theme,group,await pill.innerText(),bg,rest,hover);
          assert.notEqual(bg,rest);
          assert.notEqual(rest,'rgba(0, 0, 0, 0)');
          assert.notEqual(hover,rest);
          assert(await pill.evaluate(e=>parseFloat(getComputedStyle(e).borderRadius)>=e.offsetHeight/2));
          if(await pill.evaluate(e=>e.matches('summary'))){
            await pill.click();
            assert.notEqual(await fill(pill),bg);
            await pill.click();
          }
        }
        await page.keyboard.press('Escape');
        await page.mouse.move(760,400);
        await menu.waitFor({state:'hidden'});
      }
      await page.close();
    }
  }finally{await browser.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const context=await browser.newContext({viewport:{width:1440,height:920}});
    const page=await context.newPage();
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await context.route('https://**/*',r=>r.abort());
    const base='http://127.0.0.1:'+server.address().port;
    for(const mode of ['dark','light']){
      await page.goto(base+'/browser');
      await page.evaluate(mode=>window.synchronousTheme.set(mode),mode);
      const frame=page.frameLocator('iframe.live-tab-body[data-nav-active]');
      await frame.locator('.hub-customize').press('Control+k');
      for(const view of ['browser','workspace']){
        if(view==='workspace')await page.locator('#search-toggle').click();
        const root=view==='workspace'?page:frame;
        const input=root.locator('#search');
        const find=async q=>{
          await input.fill(q);
          if(view==='browser')await input.press('Enter');
          await root.locator('.search-categories').getByText('Plugins',{exact:true}).click();
        };
        await find('-zzzzzzzz');
        const list=root.locator('#search-results');
        const total=await page.evaluate(()=>pluginApps.length);
        const count=await list.locator('img[data-app-logo]').count();
        assert.equal(count,total);
        const failed=await list.evaluate(async el=>{
          const icons=[...el.querySelectorAll('img[data-app-logo]')];
          const failures=[];
          await Promise.all(icons.map(async img=>{
            img.loading='eager';
            const name=img.dataset.appLogo;
            try{
              await img.decode();
              const app=pluginApps.find(a=>a.name===name);
              if(img.getAttribute('src')!==(searchLogoOverrides[name]||pluginLogo(app))||!img.naturalWidth||!img.offsetWidth||getComputedStyle(img).visibility!=='visible')failures.push(name);
            }catch{failures.push(name)}
          }));
          {
            const c=document.createElement('canvas');c.width=c.height=32;
            const ctx=c.getContext('2d',{willReadFrequently:true});
            const mode=document.documentElement.dataset.theme;
            for(const img of icons){
              ctx.clearRect(0,0,32,32);
              ctx.drawImage(img,0,0,32,32);
              const data=ctx.getImageData(0,0,32,32).data;
              let low=0,high=0,total=0;
              for(let i=0;i<data.length;i+=4){
                const lum=data[i]*.2126+data[i+1]*.7152+data[i+2]*.0722;
                const alpha=data[i+3]/255;
                total+=alpha;
                if(lum<106)low+=alpha;
                if(lum>182)high+=alpha;
              }
              if(!total)failures.push(img.dataset.appLogo);
              if((mode==='dark'?low:high)>total*.65 && getComputedStyle(img.parentElement).backgroundColor==='rgba(0, 0, 0, 0)')failures.push(img.dataset.appLogo);
            }
          }
          return failures;
        });
        console.log(mode,view,total,failed.length);
        assert.deepEqual(failed,[]);
        for(const query of ['hi','gmail','notion']){
          await find(query);
          const logo=list.locator('img[data-app-logo="'+(query==='hi'?'Shiori':query==='notion'?'Notion':'Gmail')+'"]');
          await logo.waitFor();
          await logo.evaluate(img=>img.decode());
          await page.mouse.move(0,0);
          await page.waitForTimeout(300);
          if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+view+'-'+query+'-'+mode+'.png'});
        }
        if(view==='workspace')await page.keyboard.press('Escape');
      }
    }
    await page.evaluate(() => {
      const names = new Set(pluginApps.map(app => app.name));
      if (names.size !== Object.values(pluginGroups).flat().length) throw Error('Missing or duplicate plugin');
      for (const app of pluginApps) {
        renderPluginDetail(app);
        const detail = document.getElementById('plugin-detail');
        const link = detail.querySelector('.plugin-launch');
        if (link.protocol !== 'https:' || link.href !== new URL(app.url).href ||
            detail.querySelector('h1').textContent !== app.name ||
            detail.querySelectorAll('.plugin-example').length < 3) throw Error(app.name);
      }
    });
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});

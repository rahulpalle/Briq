const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

const pages=[
  ['mail','.mail-toolbar',['Accounts','New email options','Search mail','More email actions']],
  ['home','.hub-head',['Accounts','Customize','Rearrange widgets','Search Home','Home options']],
  ['recent','.topbar:has(.space-accounts-path)',['Accounts','New','Search recent','Filter files','View options','More file actions']],
  ['messages','.messages-toolbar',['Accounts','New','Search messages','More message actions']],
  ['meetings','.call-hub-actions',['Accounts','New meeting options','Join a meeting','Search meetings','More meeting actions']],
  ['tasks','.drive-task-controls',['Accounts','New','Search tasks','More task actions']],
  ['calendar','.calendar-workbar',['Previous period','Next period','New calendar item','Search this calendar','More calendar actions']]
];

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({apiKey:'',models:[]}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome'});
    const page=await browser.newPage({viewport:{width:328,height:740},locale:'en-US',reducedMotion:'reduce'});
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
      if(window===top)window.synchronousStaticPreview=true;
    });
    const user={user:'alex',name:'Alex',email:'alex@example.test',rooms:[],members:[],channels:[],workspaces:[]};
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname==='/api/collab')return route.fulfill({json:user});
      return route.continue();
    });
    for(const [path,selector,labels] of pages){
      await page.goto(origin+'/'+path,{waitUntil:'domcontentloaded'});
      // Home can live in the active browser tab's frame.
      await page.waitForFunction(s=>[document,...Array.from(document.querySelectorAll('iframe.live-tab-body'),f=>f.contentDocument)]
        .some(d=>d?.querySelector(s)?.getClientRects().length),selector);
      const host=await page.locator(selector).first().isVisible()?page:page.frameLocator('iframe.live-tab-body[data-nav-active]');
      const bar=host.locator(selector).first();
      const button=name=>bar.getByRole('button',{name,exact:true});
      // Cross the old 310px pane breakpoint one pixel at a time.
      for(const [theme,width] of [['dark',328],['dark',358],['dark',359],['light',359],['light',358],['light',390]]){
        await page.evaluate(mode=>synchronousTheme.set(mode),theme);
        await page.setViewportSize({width,height:740});
        await bar.evaluate(()=>document.fonts.ready.then(()=>true));
        const items=await bar.locator('button:visible').evaluateAll(nodes=>nodes.map(node=>{
          const r=node.getBoundingClientRect();
          const icons=[...node.querySelectorAll(':scope>svg')].filter(icon=>icon.getClientRects().length).map(icon=>icon.getBoundingClientRect());
          const gap=icons.length===2 ? icons[1].left-icons[0].right : null;
          return {name:node.ariaLabel,text:node.innerText.trim(),left:r.left,right:r.right,y:r.top+r.height/2,gap};
        }));
        assert.deepEqual(items.map(item=>item.name),labels,path);
        items.forEach((item,i)=>{
          assert.equal(item.text,'',item.name);
          if(item.name==='Accounts'||item.name==='Customize'||item.name.startsWith('New')){
            assert.equal(item.gap,4,path+' '+item.name+' chevron gap');
            assert.equal(item.right-item.left,54,path+' '+item.name+' menu width');
          }else{
            assert.equal(item.right-item.left,32,path+' '+item.name+' icon width');
          }
          if(i && (item.name.startsWith('Search ')||item.name.startsWith('More ')))
            assert.equal(item.left-items[i-1].right,4,path+' action spacing');
          assert.ok(Math.abs(item.y-items[0].y)<1 && (!i || item.left>=items[i-1].right),item.name);
        });
        assert.ok(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth+1),path);
        if(path==='calendar')assert.ok(await bar.locator('h2').evaluate(el=>
          el.querySelector('.calendar-short-date').offsetWidth<=el.clientWidth));
      }
      for(const label of labels){
        const b=button(label);
        const date=bar.locator('.calendar-short-date');
        const previous=path==='calendar'?await date.getAttribute('datetime'):null;
        await b.click();
        if(label.startsWith('Search ')){
          await host.locator('input[type=search]:focus').first().press('Escape');
        }else if(label==='Customize'){
          await host.locator('.hub-picker').getByRole('button',{name:'Close'}).click();
        }else if(label==='Rearrange widgets'){
          assert.equal(await b.getAttribute('aria-pressed'),'true');
          await b.click();
        }else if(label.endsWith('period')){
          assert.notEqual(await date.getAttribute('datetime'),previous);
        }else{
          const popup=bar.locator('[popover]:popover-open').first();
          await popup.waitFor();
          if(label==='More calendar actions'){
            await popup.getByRole('button',{name:'Today',exact:true}).waitFor();
            await popup.getByLabel('Calendar view').waitFor();
          }
          await page.keyboard.press('Escape');
          await popup.waitFor({state:'hidden'});
        }
      }
      await page.setViewportSize({width:1280,height:740});
      await bar.getByText(path==='calendar'?'Today':'Accounts',{exact:true}).first().waitFor();
      if(path==='home')await button('New').waitFor();
      console.log(path,'compact controls and wide layout passed');
    }
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

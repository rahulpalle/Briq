const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {mkdir,readFile}=require('node:fs/promises');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({apiKey:'',models:[]}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  const proof=process.env.UI_PROOF,errors=[];
  if(proof)await mkdir(proof,{recursive:true});
  try{
    browser=await chromium.launch({channel:'chrome'});
    const page=await browser.newPage({viewport:{width:1120,height:710},deviceScaleFactor:1.5,reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
    });
    await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const now=Date.now(),session={user:'alex',name:'Alex Rivera'};
    const conversation={id:'texts',name:'Aadi Katyal',kind:'direct',members:['alex','aadi'],last:'Project notes',updated:now};
    const image=await readFile(join(__dirname,'../vendor/briq-share.png'));
    const items=[
      {id:'1',author:'aadi',message:'Can you share the project notes?',sent:now-65000},
      {id:'2',author:'alex',message:'Here are the project notes.',sent:now-60000},
      {id:'3',author:'alex',message:'',file:{name:'Briq.png',key:'test',size:image.length,type:'image/png'},sent:now}
    ];
    const responses={session,bootstrap:{...session,rooms:[conversation]},inbox:{rooms:[conversation]},
      directory:{members:[{id:'aadi',name:'Aadi Katyal'},{id:'alex',name:'Alex Rivera'}]},
      channels:{channels:[]},workspaces:{workspace:'default',workspaces:[{id:'default',kind:'work',name:'Work'}]},
      history:{room:conversation,items,since:now}};
    await page.route('**/api/collab?*',r=>{
      const action=new URL(r.request().url()).searchParams.get('action');
      return r.fulfill(action==='file'?{contentType:'image/png',body:image}:{json:responses[action]||{}});
    });
    await page.goto(origin+'/messages',{waitUntil:'domcontentloaded',timeout:45000});
    const row=page.locator('.message-list-entry').getByRole('button',{name:'Aadi Katyal',exact:true});
    await row.waitFor();
    const find=page.getByRole('button',{name:'Find in conversation',exact:true});
    const bar=page.locator('.slack-main .conversation-find'),input=bar.locator('input');
    const card=page.locator('.slack-log .scout-file-card');

    const inboxSearch=page.locator('.slack-inbox-pane>.page-search-row');
    await page.getByRole('button',{name:'Search messages',exact:true}).click();
    assert.ok(await inboxSearch.evaluate(el=>{
      const r=el.getBoundingClientRect(),p=el.parentElement.getBoundingClientRect();
      return r.left>p.left && Math.abs(r.left-p.left-(p.right-r.right))<1 && getComputedStyle(el).borderRadius==='999px';
    }));
    await inboxSearch.locator('input').press('Escape');
    await row.click();
    await find.click();
    assert.ok(await input.evaluate(el=>document.activeElement===el));
    await card.locator('img').evaluate(img=>img.decode());
    const status=bar.locator('.conversation-find-count');
    await input.fill('project');
    assert.equal(await status.innerText(),'1 of 2');
    await input.press('Enter');
    assert.equal(await status.innerText(),'2 of 2');
    await input.press('Shift+Enter');
    assert.equal(await status.innerText(),'1 of 2');
    await input.fill('missing');
    assert.equal(await status.innerText(),'No matches');
    await input.press('Escape');
    assert.ok(await bar.isHidden());
    assert.ok(await find.evaluate(el=>document.activeElement===el));
    await find.click();
    assert.equal(await input.inputValue(),'');
    await page.mouse.move(0,0);
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    async function checkLayout(width){
      await page.setViewportSize({width,height:710});
      await page.waitForFunction(()=>{
        const frame=document.querySelector('iframe.live-tab-body[data-nav-active]');
        const doc=frame?.contentDocument || document,dx=frame?.getBoundingClientRect().left || 0;
        const mid=(d,sel)=>{
          const r=d.querySelector(sel)?.getBoundingClientRect();
          return r?.left+r?.width/2;
        };
        return Math.abs(mid(document,'.global-tab-bar .home-tab-navigation button')-dx-mid(doc,'.chat-header-back'))<1 &&
          Math.abs(mid(document,'.global-tab-bar .toolbar-more')-dx-mid(doc,'.message-conversation-shortcuts .library-button'))<1;
      });
    }
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await page.waitForFunction(theme=>document.documentElement.dataset.theme===theme,theme);
      await checkLayout(1120);
      const colors=await input.evaluate(el=>{
        const css=getComputedStyle(el),field=getComputedStyle(el.parentElement);
        return [field.backgroundColor,css.color,getComputedStyle(el,'::placeholder').color,
          ...['--hover','--text','--faint'].map(key=>css.getPropertyValue(key).trim())];
      });
      assert.deepEqual(colors.slice(0,3),colors.slice(3));
      assert.notEqual(colors[0],colors[1]);
      const luminance=rgb=>rgb.match(/\d+/g).slice(0,3).reduce((sum,channel,i)=>{
        const c=Number(channel)/255;
        return sum+[0.2126,0.7152,0.0722][i]*(c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4);
      },0);
      const bg=luminance(colors[0]),placeholder=luminance(colors[2]);
      assert.ok((Math.max(bg,placeholder)+0.05)/(Math.min(bg,placeholder)+0.05)>=4.5,
        'Find placeholder must remain readable on its actual field background');
      assert.ok(await input.evaluate(el=>getComputedStyle(el.parentElement).borderRadius==='999px' && getComputedStyle(el).borderWidth==='0px'));
      assert.ok(await card.evaluate(el=>getComputedStyle(el).borderWidth==='0px' && getComputedStyle(el,'::after').boxShadow==='none'));
      assert.ok(await find.evaluate(el=>getComputedStyle(el).borderRadius==='50%' && el.offsetWidth===el.offsetHeight));
      if(proof)await page.screenshot({path:join(proof,'messages-'+theme+'.png'),animations:'disabled',caret:'hide'});
      for(const width of [820,760,540,390,320]){
        await checkLayout(width);
        assert.ok(await bar.evaluate(el=>el.scrollWidth<=el.clientWidth));
        assert.ok(await page.locator('.slack-header-copy .comm-avatar').evaluate(el=>el.offsetWidth===el.offsetHeight));
      }
    }
    await checkLayout(1120);
    await card.locator('.scout-file-open').click();
    await page.locator('dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    assert.ok(await bar.isVisible());
    await page.evaluate(()=>window.openSavedWorkspacePage({params:'view=Messages',id:'fixture',title:'Messages',originalTitle:'Messages'}));
    const frame=page.frameLocator('iframe.live-tab-body[data-nav-active]');
    await frame.locator('.message-list-entry').getByRole('button',{name:'Aadi Katyal',exact:true}).click();
    await frame.getByRole('button',{name:'Find in conversation',exact:true}).click();
    for(const width of [1120,910,820,760,600,560,530,390,320])await checkLayout(width);
    console.log('PASS Messages search, file card and header alignment in native and secondary tabs');
    assert.deepEqual(errors,[]);
  }finally{
    await browser?.close();
    server.closeAllConnections();server.close();
  }
})().catch(e=>{console.error(e);process.exitCode=1;});

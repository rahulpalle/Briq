const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {mkdir}=require('node:fs/promises');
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
    const height=812;
    const page=await browser.newPage({viewport:{width:1340,height},deviceScaleFactor:1.5,reducedMotion:'reduce'});
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(()=>{
      localStorage.setItem('synchronous.displayName','Rahul Palle');
      if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
    });
    await page.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
    const now=Date.now(),session={user:'rahul',name:'Rahul Palle'};
    const conversation={id:'texts',name:'Aadi Katyal',kind:'direct',members:['rahul','aadi'],last:'Project notes',updated:now};
    const items=Array.from({length:20},(_,index)=>({id:'m'+index,author:index%3===1?'aadi':'rahul',message:'Earlier update '+(index+1),sent:now-1800000+index*60000}));
    items.push(
      {id:'h1',author:'aadi',message:'Is the team still free at three?',sent:now-560000},
      {id:'h2',author:'rahul',message:'Yes, I just checked the calendar.',sent:now-520000},
      {id:'h3',author:'aadi',message:'Perfect. I booked the small conference room.',sent:now-480000},
      {id:'h4',author:'rahul',message:'Thanks, I’ll bring my laptop.',sent:now-440000},
      {id:'h5',author:'aadi',message:'I put the agenda in the shared folder.',sent:now-400000},
      {id:'h6',author:'rahul',message:'Got it. I’ll take the first section.',sent:now-360000},
      {id:'a',author:'aadi',message:'I’m updating the launch deck. Have you seen the latest numbers?',sent:now-260000},
      {id:'b',author:'rahul',message:'Yes, the comparison is ready. The new chart shows both years side by side, with a short note on what changed.',sent:now-220000},
      {id:'c',author:'aadi',message:'Great, can we use it in the review?',sent:now-165000},
      {id:'d',author:'rahul',message:'Absolutely. I’ll put it just after the overview.',sent:now-120000},
      {id:'e',author:'rahul',message:'Do you want the full table in the appendix too?',sent:now-100000},
      {id:'f',author:'aadi',message:'That would be helpful. Thanks!',sent:now-65000},
      {id:'g',author:'rahul',message:'I’ll add it before we meet.',sent:now-20000}
    );
    let typing=['aadi'];
    const responses={session,bootstrap:{...session,rooms:[conversation]},inbox:{rooms:[conversation]},
      directory:{members:[{id:'aadi',name:'Aadi Katyal'},{id:'rahul',name:'Rahul Palle'}]},
      channels:{channels:[]},workspaces:{workspace:'default',workspaces:[{id:'default',kind:'work',name:'Work'}]},
      history:{room:conversation,items,since:now}};
    await page.route('**/api/collab?*',r=>{
      const action=new URL(r.request().url()).searchParams.get('action');
      return r.fulfill({json:action==='history'?{...responses.history,typing}:responses[action]||{}});
    });
    await page.goto(origin+'/messages',{waitUntil:'domcontentloaded',timeout:45000});
    await page.locator('.message-list-entry').getByRole('button',{name:'Aadi Katyal',exact:true}).click();
    const history=page.locator('.slack-history'),indicator=page.locator('.slack-typing'),profile=page.locator('#sidebar-profile');
    await indicator.waitFor();
    await page.evaluate(()=>document.fonts.ready.then(()=>true));
    const composer=page.locator('.slack-main>.slack-composer');
    const typingRow=history.locator('.slack-typing-row');
    const avatar=typingRow.locator('.comm-avatar');
    const header=page.locator('.slack-main>.slack-header');
    const incoming=history.locator('[data-source-message="f"]');
    const outgoing=history.locator('[data-source-message="g"]');
    const scroll=()=>history.evaluate(el=>el.scrollTop);
    const bottom=()=>history.evaluate(el=>{el.scrollTop=el.scrollHeight;});
    const position=async()=>[(await header.boundingBox()).y,(await composer.boundingBox()).y];
    const shot=async(name,clip)=>{
      if(proof)await page.screenshot({path:join(proof,name+'.png'),clip,animations:'disabled',caret:'hide'});
    };
    const changeTyping=async users=>{
      typing=users;
      await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
      await typingRow.waitFor({state:users.includes('aadi')?'visible':'hidden'});
    };
    const hoverSize=async el=>{
      await el.hover();
      const tooltip=page.locator('#rail-hover-label');
      await tooltip.waitFor();
      const label=await tooltip.boundingBox(),target=await el.boundingBox();
      assert.equal(label.y+label.height/2,target.y+target.height/2);
      assert.ok(await tooltip.evaluate(node=>{
        const style=getComputedStyle(node);
        return style.borderWidth==='0px' && style.outlineStyle==='none';
      }));
      return el.evaluate(button=>{
        const css=getComputedStyle(button);
        return [button.clientWidth,button.clientHeight,css.backgroundClip,css.borderRadius,css.backgroundColor];
      });
    };
    const dial=page.locator('.preview-account button:has(.rail-dial.usage)');
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      for(const width of [1340,390,320]){
        await page.setViewportSize({width,height});
        await page.mouse.move(0,0);
        await page.waitForFunction(()=>!document.getAnimations().some(a=>a.playState==='running' && a.effect.getTiming().iterations!==Infinity));
        await bottom();
        const fixed=await position();
        assert.equal(await avatar.textContent(),'AK');
        assert.equal(await typingRow.getAttribute('aria-label'),'Aadi Katyal is typing');
        const [face,dots,other,bubble,mine,box,viewport]=await Promise.all([
          avatar,indicator,incoming.locator('.comm-avatar'),incoming.locator('.slack-message-content'),
          outgoing.locator('.slack-message-content'),composer,history
        ].map(el=>el.boundingBox()));
        assert.ok(Math.abs(face.x-other.x)<1 && Math.abs(dots.x-bubble.x)<1);
        assert.ok(Math.abs(face.y+face.height/2-dots.y-dots.height/2)<1);
        const receipt=await outgoing.locator('.message-receipt').boundingBox();
        assert.ok(Math.abs(receipt.x+receipt.width-mine.x-mine.width)<1);
        assert.ok(Math.abs(receipt.y-mine.y-mine.height-4)<1);
        assert.ok(dots.y>receipt.y+receipt.height && dots.y-receipt.y-receipt.height<20);
        assert.ok(box.width<=800 && box.width<=viewport.width-18);
        assert.ok(Math.abs(box.x-face.x)<1 && Math.abs(box.x+box.width-mine.x-mine.width)<1);
        assert.ok(Math.abs(box.x-viewport.x-(viewport.width-box.width)/2)<1);
        assert.ok(await history.evaluate(el=>el.scrollWidth===el.clientWidth && el.scrollHeight>el.clientHeight));
        if(width!==320)await shot('conversation-'+width+'-'+theme);
        if(width===1340){
          await shot('typing-'+theme,{x:face.x-28,y:other.y-15,width:box.width+56,height:box.y+box.height-other.y+22});
          const reference=await hoverSize(dial);
          const storage=page.locator('.preview-account button:has(.rail-dial.storage)');
          assert.deepEqual(await hoverSize(storage),reference);
          assert.deepEqual(await hoverSize(profile),reference);
          assert.deepEqual(reference.slice(0,2),[34,34]);
          for(const button of [profile,storage,dial]){
            const bounds=await button.boundingBox();
            const icon=await button.locator('.sidebar-profile-avatar,.rail-dial').boundingBox();
            assert.deepEqual([bounds.width,bounds.height],[44,38]);
            assert.deepEqual([icon.width,icon.height],[25,25]);
            assert.equal(icon.x+icon.width/2,bounds.x+bounds.width/2);
            assert.equal(icon.y+icon.height/2,bounds.y+bounds.height/2);
          }
          assert.equal(reference[2],'padding-box');
          assert.equal(reference[3],'50%');
          await shot('profile-'+theme,{x:0,y:height-139,width:245,height:139});
          await profile.click();
          await page.locator('#rail-detail:popover-open').waitFor();
          await page.keyboard.press('Escape');
          assert.ok(await profile.evaluate(el=>el.matches(':focus-visible') &&
            getComputedStyle(el).outlineStyle==='none' && getComputedStyle(el,'::after').content!=='none'));
          await page.mouse.move(0,0);
        }
        await changeTyping(['rahul']);
        assert.deepEqual(await position(),fixed);
        await changeTyping(['rahul','aadi']);
        assert.deepEqual(await position(),fixed);
        assert.ok(await history.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<1));
        await page.mouse.move(viewport.x+viewport.width/2,viewport.y+viewport.height/2);
        const start=await scroll();
        await page.mouse.wheel(0,-275);
        await history.evaluate(async(el,start)=>{
          for(let n=0;n<60 && el.scrollTop===start;n++)await new Promise(requestAnimationFrame);
        },start);
        assert.ok(await scroll()<start);
        const reading=await scroll();
        await changeTyping([]);
        await changeTyping(['aadi']);
        assert.equal(await scroll(),reading);
        await bottom();
        await page.mouse.wheel(0,650);
        await page.mouse.move(box.x+12,box.y+10);
        await page.mouse.wheel(0,650);
        await page.evaluate(()=>window.scrollBy(0,1000));
        assert.equal(await page.evaluate(()=>window.scrollY),0);
        assert.deepEqual(await position(),fixed);
        assert.ok(await page.evaluate(()=>document.documentElement.scrollHeight<=innerHeight));
      }
      console.log('PASS',theme,'typing, aligned bubbles, rail hover and contained scrolling at desktop and phone widths');
    }
    assert.deepEqual(errors,[]);
  }finally{await browser?.close();server.closeAllConnections();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});

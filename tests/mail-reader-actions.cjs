const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');

async function verify(browser,base,colorScheme){
  const page=await browser.newPage({colorScheme,viewport:{width:1140,height:760}});
  page.setDefaultTimeout(5000);
  page.setDefaultNavigationTimeout(20000);
  const errors=[],requests=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  const provider=colorScheme==='dark'?'gmail':'outlook';
  const connectionId='test_mail_account_123';
  const message={id:'sample1',subject:'Product roadmap review',from:'Alex <alex@example.test>',to:'me@example.test',
    html:true,body:'<img alt="Logo" src="https://images.example.test/missing" srcset="//images.example.test/logo 2x"><img src="https://images.example.test/pixel" width="1" height="1"><table width="100%" bgcolor="#eeeeee"><tr><td background="https://images.example.test/background"><div style="background:#0044aa url(https://images.example.test/hero);color:white">Product roadmap</div>Can we review the updated roadmap on Friday?<a href="https://example.test/terms" style="color:#233848;border:1px solid #233848"><strong>Terms</strong></a></td></tr></table>',date:new Date().toISOString(),unread:false,starred:false};
  // A banner must not wait for slow product images lower in the email.
  message.body+=Array.from({length:6},(_,i)=>'<img src="https://images.example.test/slow'+i+'">').join('');
  message.body+='<p style="height:1600px">Meeting agenda</p><p>End of message</p>';
  const imageRequests=[];
  let releaseImages;
  const slowImages=new Promise(resolve=>{releaseImages=resolve});
  let archived=false,deleted=false;
  await page.route('https://**/*',r=>r.abort());
  await page.route('**/api/accounts/**',r=>{
    const req=r.request(),url=new URL(req.url()),action=url.pathname.split('/').pop();
    const status={gmail:{connected:false,configured:false},outlook:{connected:false,configured:false},
      [provider]:{connected:true,configured:true,email:message.to,connectionId}};
    if(action==='image'){
      const {url}=req.postDataJSON();
      imageRequests.push(url);
      if(url.includes('/slow'))return slowImages.then(()=>r.fulfill({status:404,json:{}}));
      if(!/^https:\/\/images.example.test\/(logo|background|hero)$/.test(url))return r.fulfill({status:404,json:{error:'Image unavailable'}});
      const padding=url.endsWith('/hero')?Buffer.alloc(390000):Buffer.alloc(0);
      return r.fulfill({json:{type:'image/png',data:Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvF5QAAAABJRU5ErkJggg==','base64'),padding]).toString('base64')}});
    }
    if(req.method()==='POST'){
      const data=req.postDataJSON();
      requests.push([action,data]);
      if(action==='archive')archived=!data.undo;
      if(action==='trash')deleted=true;
      if(action==='star')message.starred=data.starred;
      if(action==='mark')message.unread=data.unread;
    }
    return r.fulfill({json:{status,list:{items:archived||deleted?[]:[message]},message,archive:{id:message.id}}[action]||{}});
  });
  async function setTheme(mode){
    await page.evaluate(value=>window.synchronousTheme.set(value),mode);
    // The view transition applies the theme asynchronously.
    await page.waitForFunction(value=>document.documentElement.dataset.theme===value,mode);
  }
  await page.goto(base+'/mail');
  await setTheme(colorScheme);
  const row=page.locator('.mailbox-row[data-id=sample1]');
  const more=page.locator('.comm-reader-actions .mail-reader-more');
  const back=page.locator('.comm-reader-actions .comm-back');
  async function checkShape(control,iconOnly){
    const {width,height,radius}=await control.evaluate(el=>{
      const {width,height}=el.getBoundingClientRect();
      const r=getComputedStyle(el).borderTopLeftRadius;
      return {width,height,radius:r.endsWith('%')?parseFloat(r)*height/100:parseFloat(r)};
    });
    if(iconOnly)assert.equal(width,height,'Icon-only reader controls should be circular');
    assert.ok(radius>=height/2,'Reader controls should have fully rounded ends');
  }
  const menu=page.locator('.comm-reader-actions :popover-open');
  const dialog=page.locator('#file-action-dialog');
  const choose=async name=>{
    if(!await menu.isVisible())await more.click();
    await menu.getByRole('button',{name,exact:true}).click();
  };
  await row.waitFor();
  assert.equal(imageRequests.length,0);
  await row.click();
  try{
    await page.waitForFunction(()=>document.querySelector('.mail-html-body')?.contentDocument?.querySelector('div')?.style.backgroundImage.includes('data:image/png'),null,{timeout:2000});
  }finally{releaseImages()}
  const backFill=()=>back.evaluate(el=>getComputedStyle(el).backgroundColor);
  const transparent='rgba(0, 0, 0, 0)';
  await page.mouse.move(0,0);
  assert.equal(await backFill(),transparent);
  await page.keyboard.press('Tab');
  await back.focus();
  assert.ok(await back.evaluate(el=>el.matches(':focus-visible')));
  assert.equal(await backFill(),transparent,'Keyboard focus alone should leave the back arrow clear');
  await back.hover();
  assert.notEqual(await backFill(),transparent,'The back arrow should have a hover circle');
  await page.mouse.move(0,0);
  assert.equal(await backFill(),transparent,'The circle should disappear when the pointer leaves');
  await more.click();
  await checkShape(more,true);
  assert.deepEqual(await menu.locator('button').allTextContents(),['Pin','Star','Archive','Create event','Add to tasks','Snooze','Add tag','Delete','Mark as unread']);
  assert.equal(await menu.locator('small').count(),0);
  if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'.png'});
  await choose('Pin');
  await choose('Unpin');
  await choose('Star');
  await choose('Unstar');
  await choose('Create event');
  await dialog.waitFor();
  assert.equal(await dialog.locator('form input').first().inputValue(),message.subject);
  await dialog.locator('form .primary').first().click();
  await dialog.waitFor({state:'hidden'});
  assert.ok(await page.evaluate(()=>workspaceRecords.some(r=>r.type==='event' && r.title==='Product roadmap review')));
  await page.goto(base+'/mail');
  await row.click();
  const toolbar=page.locator('.comm-reader-actions .mail-message-actions');
  await toolbar.waitFor();
  const frame=page.frameLocator('.mail-html-body');
  await frame.locator('table').waitFor();
  const canvas=colorScheme==='dark'?'rgb(0, 0, 0)':'rgb(255, 255, 255)';
  for(const selector of ['html','table']){
    assert.equal(await frame.locator(selector).evaluate(el=>getComputedStyle(el).backgroundColor),canvas);
  }
  assert.equal(await frame.locator('div').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(0, 68, 170)');
  await page.waitForFunction(()=>{
    const doc=document.querySelector('.mail-html-body').contentDocument;
    return doc.images.length===1 && doc.images[0].naturalWidth>0 &&
      ['td','div'].every(tag=>doc.querySelector(tag).style.backgroundImage.includes('data:image/png'));
  });
  for(const mode of [colorScheme==='dark'?'light':'dark',colorScheme]){
    await setTheme(mode);
    const names=await page.locator('.comm-reader-actions .mail-address-line > :is(strong,.mail-address-trigger)').evaluateAll(
      els=>els.map(el=>getComputedStyle(el).color));
    assert.equal(names.length,2);
    assert.equal(names[0],names[1]);
    const terms=frame.locator('a[href="https://example.test/terms"]');
    assert.equal(await terms.locator('strong').evaluate(el=>getComputedStyle(el).color),
      mode==='dark'?'rgb(237, 237, 237)':'rgb(36, 36, 36)');
    assert.equal(await terms.evaluate(el=>getComputedStyle(el).borderTopColor),
      mode==='dark'?'rgb(85, 85, 85)':'rgb(170, 170, 170)');
    for(const tag of ['td','div']){
      assert.ok(await frame.locator(tag).evaluate(el=>getComputedStyle(el).backgroundImage.includes('data:image/png')));
    }
    assert.ok(await frame.locator('img').evaluate(el=>el.naturalWidth>0));
  }
  if(process.env.SHOTS)await page.waitForFunction(()=>!document.getAnimations().some(animation=>animation.playState==='running' && animation.effect.getTiming().iterations!==Infinity));
  if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-reader.png',clip:{x:0,y:0,width:1140,height:270}});
  await page.evaluate(()=>{
    document.documentElement.classList.add('pref-ui');
    document.documentElement.style.setProperty('--pref-ui','14px');
  });
  for(const width of [1140,960,760,450,320,260]){
    await page.setViewportSize({width,height:760});
    await page.mouse.move(0,0);
    const header=page.locator('.comm-reader-actions');
    assert.equal(await header.locator('h1').evaluate(el=>getComputedStyle(el).fontSize), (await page.locator('body > main').boundingBox()).width<=510?'15px':'16px');
    if(process.env.SHOTS)await header.screenshot({path:process.env.SHOTS+'/'+colorScheme+width+'.png'});
    const nav=page.locator('.global-tab-bar').first();
    const body=page.locator('.comm-reader > .mail-detail');
    const top=async()=>[(await nav.boundingBox()).y,(await header.boundingBox()).y,(await toolbar.boundingBox()).y];
    const initial=await top();
    await body.hover();
    await page.mouse.wheel(0,1200);
    await page.waitForFunction(()=>document.querySelector('.comm-reader > .mail-detail').scrollTop>100);
    assert.deepEqual(await top(),initial);
    await body.evaluate(el=>{el.scrollTop=0});
    const compact=(await header.boundingBox()).width<=620;
    await checkShape(back,true);
    assert.equal(await toolbar.locator('.mail-action-label:visible').count(),0);
    assert.equal(await toolbar.locator('.mail-reader-tag').isVisible(),!compact);
    const logo=await header.locator('.mail-profile').boundingBox();
    const arrow=await back.boundingBox();
    assert.ok(Math.abs(logo.y+logo.height/2-arrow.y-arrow.height/2)<1);
    assert.equal(await header.locator('h1').evaluate(el=>getComputedStyle(el).whiteSpace),'nowrap');
    // Scout now follows the tab menu on wide screens. The reader's last
    // action aligns with the trailing navigation control at each breakpoint.
    const navEnd=await nav.locator(':scope > :is(.toolbar-more,#assistant):visible').last().boundingBox();
    // Compact navigation narrows Scout to 27px, but Mail keeps a full toolbar slot.
    const slot=await back.boundingBox();
    const mailDots=await more.locator('svg').boundingBox();
    assert.ok(Math.abs(navEnd.x+navEnd.width-slot.width/2-mailDots.x-mailDots.width/2)<1,JSON.stringify({width,navEnd,mailDots,box:await more.boundingBox()}));
    const to=await header.locator('.mail-address-trigger').boundingBox();
    const sender=await header.locator('.mail-address-line strong').boundingBox();
    assert.ok(Math.abs(sender.y+sender.height/2-to.y-to.height/2)<1);
    assert.ok(sender.x+sender.width<to.x);
    assert.equal(await header.locator('.mail-address-line').textContent(),'Alex·me@example.test');

    for(const action of await toolbar.locator(':scope > button:visible').all()){
      await checkShape(action,true);
      const rect=await action.boundingBox();
      assert.ok(Math.abs(rect.y+rect.height/2-to.y-to.height/2)<1);
      assert.ok(to.x+to.width<=rect.x);
      if(!compact)continue;
      assert.equal(await action.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
      const icon=await action.locator('svg').boundingBox();
      assert.ok(icon.width>=14 && Math.abs(icon.x+icon.width/2-rect.x-rect.width/2)<1);
      assert.ok(rect.x+rect.width<=width);

    }
    if(width===1140 || width===320){
      for(const control of [back,...await toolbar.locator(':scope > button:visible').all()]){
        await control.hover();
        await checkShape(control,true);
        if(process.env.SHOTS && (control===back || await control.evaluate(el=>el.matches('.mail-reader-more')))){
          await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-'+width+'-'+(control===back?'back':'more')+'.png',
            animations:'disabled',clip:{x:0,y:0,width,height:165}});
        }
      }
    }
  }
  await page.setViewportSize({width:1140,height:760});
  await page.locator('.mail-address-trigger').click();
  const details=page.locator('.mail-address-panel:popover-open');
  assert.deepEqual((await details.locator('dt').allTextContents()).slice(0,2),['From:','To:']);
  await page.keyboard.press('Escape');
  assert.deepEqual((await toolbar.locator(':scope > button').allTextContents()).slice(0,3),['Add tag','Reply','Forward']);
  await page.locator('.comm-reader-actions .comm-back').click();
  const heroCount=()=>imageRequests.filter(url=>url.endsWith('/hero')).length;
  const before=heroCount();
  await row.click();
  await page.waitForFunction(()=>document.querySelector('.mail-html-body')?.contentDocument?.querySelector('div')?.style.backgroundImage.includes('data:image/png'));
  assert.equal(heroCount(),before,'large banner should be cached on reopen');
  await toolbar.getByRole('button',{name:'Add tag',exact:true}).click();
  await dialog.getByPlaceholder('Tag name').fill('Planning');
  await dialog.getByRole('button',{name:'Add tag'}).click();
  const chip=page.getByRole('button',{name:'Remove tag Planning'});
  await chip.waitFor();
  await checkShape(chip,false);
  const inline=page.locator('.mail-inline-compose:visible');
  const action=name=>toolbar.getByRole('button',{name,exact:true}).click();
  const tool=name=>inline.getByRole('button',{name,exact:true});
  const shot=async name=>{
    if(process.env.PROOF)await page.screenshot({path:process.env.PROOF+'/'+name+'-'+colorScheme+'.png',animations:'disabled'});
  };
  for(const mode of ['Forward','Reply']){
    await action(mode);
    await inline.locator('.compose-editor').waitFor();
    assert.equal(await dialog.isVisible(),false);
    assert.equal(await inline.locator('input[aria-label="Subject"]').inputValue(),(mode==='Reply'?'Re: ':'Fwd: ')+message.subject);
    assert.equal(await inline.locator('input[aria-label="To"]').inputValue(),mode==='Reply'?'alex@example.test':'');
    if(mode==='Forward'){
      assert.match(await inline.locator('.compose-editor').innerText(),/Forwarded message/);
      assert(await inline.locator('.compose-editor br').count()>1);
    }
    for(const name of ['Bold','Text color','Attach files','Insert from Space','Insert link','Insert signature','More options','Send','Send options','Cc','Bcc'])await tool(name).waitFor();
    await shot(mode);
    for(const name of ['Cc','Bcc']){
      await tool(name).click();
      await inline.getByPlaceholder(name,{exact:true}).fill(name.toLowerCase()+'@example.test');
    }
    await shot(mode+'-copies');
    await tool('Text color').click();
    await inline.locator('.compose-color-grid button').first().click();
    await tool('Send options').click();
    await tool('Schedule send').click();
    await inline.getByLabel('Send date').waitFor();
    await tool('Send options').click();
    await tool('More options').click();
    await tool('Save to drafts').waitFor();
    await tool('More options').click();
  }
  await inline.locator('.compose-editor').fill('Friday works for me.');
  await action('Forward');
  assert.equal(await inline.getByPlaceholder('Bcc',{exact:true}).inputValue(),'bcc@example.test');
  await action('Reply');
  assert.equal(await inline.locator('.compose-editor').innerText(),'Friday works for me.');
  await page.setViewportSize({width:390,height:800});
  await action('Reply');
  await shot('narrow');
  assert(await inline.locator('.compose-format').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await tool('Close reply').click();
  await inline.waitFor({state:'hidden'});
  await action('Reply');
  assert.equal(await inline.locator('.compose-editor').innerText(),'Friday works for me.');
  await page.setViewportSize({width:1140,height:760});
  await page.reload();
  await chip.click();
  await page.clock.install();
  await choose('Snooze');
  await dialog.getByRole('button',{name:'Snooze'}).click();
  await row.waitFor({state:'hidden'});
  await page.locator('.mail-undo button').click();
  await row.click();
  await choose('Snooze');
  await dialog.getByRole('button',{name:'Snooze'}).click();
  await row.waitFor({state:'hidden'});
  await page.clock.fastForward(3601000);
  await row.waitFor();
  assert.equal(await page.locator('.mail-undo').count(),0);
  await row.click();
  await choose('Archive');
  await page.locator('.mail-undo button').click();
  await row.click();
  await choose('Mark as unread');
  await page.locator('.mailbox-row.unread-message').waitFor();
  await row.click();
  await choose('Add to tasks');
  assert.equal(await dialog.locator('input').first().inputValue(),message.subject);
  await dialog.getByRole('button',{name:'Create task'}).click();
  await page.waitForURL('**/tasks');
  assert.ok(await page.evaluate(()=>files.some(f=>f.tasks?.some(t=>t.source?.id==='sample1'))));
  await page.goto(base+'/mail');
  await row.click();
  await choose('Delete');
  await page.waitForFunction(()=>!document.querySelector('.mailbox-row') && !document.querySelector('.comm-reader-actions'));
  assert.equal(deleted,true);
  assert.equal(archived,false);
  assert.deepEqual(requests.map(([action])=>action),['star','star','archive','archive','mark','mark','trash']);
  for(const [,data] of requests){assert.equal(data.id,message.id);assert.equal(data.connectionId,connectionId);}
  assert.deepEqual(errors,[]);
  console.log(colorScheme,provider,'reader menu passed');
  await page.close();
}
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    for(const mode of ['dark','light'])await verify(browser,'http://127.0.0.1:'+server.address().port,mode);
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

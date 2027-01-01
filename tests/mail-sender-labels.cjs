const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');

async function verify(browser,base,colorScheme){
  const page=await browser.newPage({colorScheme,viewport:{width:1140,height:760}});
  page.setDefaultTimeout(5000);
  const errors=[];
  page.on('pageerror',e=>{errors.push(e.message);console.error(e.message)});
  const providers=['gmail','outlook'];
  const connectionId='test_mail_account_123';
  const message={id:'sample1',subject:'Product roadmap review',from:'Alex <alex@example.test>',to:'me@example.test',
    body:'Can we review the updated roadmap on Friday?',date:new Date().toISOString(),unread:false,starred:false};
  const examples=[
    ['Zacks.com Profit from the Pros','Zacks'],
    ['ASOS Sale','ASOS'],
    ['StockNews.COM','StockNews'],
    ['PersonalizationMall.com','PersonalizationMall'],
    ['Best Buy Last-Minute Specials','Best Buy'],
    ['The New York Times','The New York'],
    ['Charles Schwab & Co., Inc.','Charles Schwab'],
    ['Wall Street Oasis via Newsletter','Wall Street Oasis'],
    ['www.ExampleShop.com Weekly','ExampleShop'],
    ['Steve Jobs','Steve Jobs','steve@abercrombie.com','S'],
    ['José.com Updates','José'],
    ['léa.müller@example.com','Léa Müller'],
    ['Jane Doe','Jane Doe','jane@work.example',null],
    ['Eric @ Jobright','Eric'],
    ['Jane Doe @ Example Inc.','Jane Doe'],
    ['Shop.computer','Shop.computer'],
    ['Example - Recruiting','Example'],
    ['Zoë García','Zoë García'],
    ['The New York Times','The New York Times'],
    ['Michael Yan','Michael Yan','stranger@gmail.com','M'],
    ['jane.doe@example.com','Jane Doe'],
    ['alerts@stocknews.com','Stocknews'],
    ['Abercrombie & Fitch','Abercrombie & Fitch','Abercrombie@em.abercrombie.com','AF'],
    ['Abercrombie & Fitch','Abercrombie & Fitch','promos@abercrombie.com','AF'],
    ['Maya Chen','Maya Chen','maya.chen@abercrombie.com',null],
    ['Abercrombie & Fitch','Abercrombie & Fitch','abercrombie@abercrombie.com.example.org','A'],
    ['Acme & Partners','Acme & Partners','acme@mail.acme.example','AP'],
    ['Acme & Partners','Acme & Partners','maya@acme.example','A'],
  ];
  const itemsFor=provider=>examples.map(([name],i)=>{
    const address=examples[i][2] || 'sender'+i+'@example.com';
    return {...message,id:'sample'+i,subject:i===0?'OUR BEST OFFER EVER: Earn up to 50K bonus miles — make the holidays count':i===1?'Sale is here: up to 50% off':'Test message '+(i+1),body:'',preview:i===1?"Save on the styles you've been watching":'Updates and reminders for the week ahead',unread:i%2===0,
      from:/^[^@\s]+@[^@\s]+$/.test(name)?name:provider==='gmail'?'"'+name+'" <'+address+'>':address,
      fromName:provider==='outlook'?name:''};
  });
  await page.route('https://**/*',r=>r.abort());
  const stars=new Set();
  await page.route('**/api/accounts/**',async r=>{
    const action=new URL(r.request().url()).pathname.split('/').pop();
    const provider=new URL(r.request().url()).pathname.split('/').at(-2);
    if(action==='star'){
      const {id,starred}=r.request().postDataJSON();
      await new Promise(resolve=>setTimeout(resolve,250));
      if(starred)stars.add(provider+id);else stars.delete(provider+id);
    }
    const params=new URL(r.request().url()).searchParams;
    const items=itemsFor(provider).map(item=>({...item,starred:stars.has(provider+item.id)}))
      .filter(item=>params.get('folder')!=='starred' || item.starred);
    const status=Object.fromEntries(providers.map(key=>[key,{connected:true,configured:true,email:key+'@example.test',connectionId:connectionId+key}]));
    return r.fulfill({json:{status,list:{items},message:items.find(item=>item.id===params.get('id')) || items[0]}[action]||{}});
  });
  await page.addInitScript(()=>{
    if(window!==top)return;
    localStorage.setItem('briq.messageContacts.["default","owner"]',JSON.stringify([
      {id:'maya',email:'Maya.Chen@abercrombie.com'},
      {id:'brand',email:'abercrombie@em.abercrombie.com'}
    ]));
    localStorage.setItem('briq.messageContacts.["other","owner"]',JSON.stringify([{id:'taylor',email:'steve@abercrombie.com'}]));
  });
  await page.route('**/api/collab?*',route=>route.fulfill({json:{
    workspace:'default',user:'owner',members:[{id:'kim',email:'jane@work.example'}],rooms:[],channels:[]
  }}));
  await page.goto(base+'/mail',{timeout:30000});
  await page.evaluate(mode=>window.synchronousTheme.set(mode),colorScheme);
  const rows=page.locator('.mailbox-row');
  await rows.first().waitFor();
  const hues=new Set();
  for(const provider of providers)for(const [i,item] of itemsFor(provider).entries()){
    const label=page.locator('.mailbox-row[data-provider="'+provider+'"][data-id="'+item.id+'"] .mail-sender-name');
    if(examples[i][2]){
      const avatar=page.locator('.mailbox-row[data-provider="'+provider+'"][data-id="'+item.id+'"] .mail-profile');
      if(examples[i][3]===null)await avatar.and(page.locator(':not([data-tone])')).waitFor({state:'attached'});
      if(examples[i][2].endsWith('abercrombie.com') && examples[i][3])hues.add(await avatar.getAttribute('data-tone'));
      assert.equal(await avatar.evaluate(el=>el.hasAttribute('data-tone')?el.textContent:null),examples[i][3],item.from);
      assert.equal(await avatar.getAttribute('data-brand'),null);
    }
    if(i>=4 && i<=7)assert.equal(await label.getAttribute('data-full-text'),examples[i][0]);
    else assert.equal(await label.innerText(),examples[i][1]);
    assert.ok((await label.getAttribute('title')).includes(item.from));
  }
  assert.equal(hues.size,1,'Company and delivery subdomains should share a hue');
  await page.setViewportSize({width:716,height:850});
  const long=page.locator('.mailbox-row[data-provider="gmail"][data-id="sample3"] .mail-sender-name');
  await long.scrollIntoViewIfNeeded();
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.match(await long.innerText(),/^Personal/);
  const sample=page.locator('.mailbox-row[data-provider="gmail"][data-id="sample4"] .mail-sender-name');
  for(let i=4;i<=7;i++){
    const sender=page.locator('.mailbox-row[data-provider="gmail"][data-id="sample'+i+'"] .mail-sender-name');
    const shown=await sender.innerText();
    assert.equal(shown,examples[i][1]);
  }
  if(process.env.SHOTS){
    const box=await sample.boundingBox();
    await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-names.png',clip:{x:box.x-6,y:box.y-7,width:box.width+12,height:220}});
  }
  if(process.env.SHOTS)await long.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-sender.png'});
  await page.setViewportSize({width:1140,height:800});
  await page.getByRole('button',{name:'New email options'}).click();
  const menu=page.locator('.mail-toolbar-menu:popover-open').filter({hasText:'Draft'});
  assert.deepEqual(await menu.locator('button').allTextContents(),['New','Email','Schedule','Draft','Tag']);
  if(process.env.SHOTS)await menu.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-menu.png'});
  await menu.getByRole('button',{name:'Tag',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'New mail tag'});
  await dialog.getByPlaceholder('Tag name').fill('Travel');
  const palette=dialog.locator('.compose-color-grid button');
  assert.equal(await palette.count(),96);
  await palette.nth(56).click();
  const custom=dialog.locator('input[type=color]');
  assert.equal(await custom.inputValue(),await palette.nth(56).getAttribute('title'));
  if(process.env.SHOTS)await dialog.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-tag.png'});
  await custom.fill('#123abc');
  await dialog.getByRole('button',{name:'Create tag'}).click();
  await page.reload();
  const nav=page.locator('.preview-context');
  const go=name=>nav.getByRole('button',{name,exact:true}).click();
  await go('Tags');
  await page.waitForURL(base+'/mail/tags');
  assert.equal(await nav.getByText('Travel').count(),0);
  assert.equal(await dialog.isVisible(),false);
  await page.reload();
  const dot=page.locator('.mail-tags-list .mail-tag-name .mail-tag-dot');
  await dot.waitFor();
  assert.equal(await dot.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(18, 58, 188)');
  await page.getByRole('button',{name:'New email options'}).click();
  await menu.getByRole('button',{name:'Tag',exact:true}).click();
  await dialog.getByPlaceholder('Tag name').fill('Planning');
  await palette.nth(40).click();
  await dialog.getByRole('button',{name:'Create tag'}).click();
  await page.locator('.mail-tags-list').getByText('Planning').waitFor();
  const click=name=>page.getByRole('button',{name,exact:true}).click();
  const shot=async name=>{
    await page.mouse.move(900,400);
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-'+name+'.png'});
  };
  await go('Inbox');
  const mailRow=page.locator('.mail-list-item').filter({has:page.locator('[data-provider="gmail"][data-id="sample0"]')});
  const rowMenu=mailRow.locator('.library-popup:popover-open');
  const openTags=async()=>{
    await mailRow.getByRole('button',{name:'More email actions'}).click();
    await rowMenu.getByRole('button',{name:'Tag',exact:true}).click();
  };
  await openTags();
  assert.deepEqual((await rowMenu.locator('button').allTextContents()).slice(0,5),['Tag','Travel','Planning','New tag','Pin']);
  await rowMenu.getByText('Travel',{exact:true}).click();
  const dots=mailRow.locator('.mail-inbox-tags .mail-tag-dot');
  assert.equal(await dots.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(18, 58, 188)');
  await page.mouse.move(100,100);
  if(process.env.SHOTS){
    const bounds=await mailRow.boundingBox();
    await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-inbox.png',clip:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height*3+8}});
  }
  await openTags();
  assert.equal(await rowMenu.getByRole('button',{name:'Travel'}).getAttribute('aria-pressed'),'true');
  if(process.env.SHOTS)await rowMenu.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-row-tags.png'});
  await rowMenu.getByText('Travel',{exact:true}).click();
  assert.equal(await dots.count(),0);
  await openTags();
  assert.equal(await rowMenu.getByRole('button',{name:'Travel'}).getAttribute('aria-pressed'),'false');
  await rowMenu.getByText('New tag',{exact:true}).click();
  await dialog.getByPlaceholder('Tag name').fill('Expenses');
  await dialog.getByRole('button',{name:'Create tag'}).click();
  await openTags();
  assert.equal(await rowMenu.getByRole('button',{name:'Expenses'}).getAttribute('aria-pressed'),'true');
  await page.keyboard.press('Escape');
  const topRows=page.locator('.mail-list-item');
  const changes=[[0,'Travel'],[0,'Planning'],[1,'Travel'],[1,'Planning'],[2,'Travel']];
  async function toggleTag([index,name]){
    const row=topRows.nth(index);
    await row.getByRole('button',{name:'More email actions'}).click();
    const popup=row.locator(':popover-open');
    await popup.getByRole('button',{name:'Tag',exact:true}).click();
    await popup.getByText(name,{exact:true}).click();
  }
  for(const change of changes)await toggleTag(change);
  await page.mouse.move(100,100);
  let rightEdge;
  for(let i=0;i<3;i++){
    const markers=await topRows.nth(i).locator('.mail-inbox-tags .mail-tag-dot').evaluateAll(nodes=>
      nodes.map(node=>node.getBoundingClientRect().toJSON()));
    assert.equal(markers.length,3-i);
    rightEdge ??=markers.at(-1).right;
    assert.equal(markers.at(-1).right,rightEdge);
    const timestamp=await topRows.nth(i).locator('time > span').boundingBox();
    assert.equal(timestamp.x-rightEdge,20);
    for(let j=1;j<markers.length;j++){
      assert.equal(markers[j].left-markers[j-1].right,20);
      assert.equal(markers[j].top,markers[0].top);
    }
  }
  if(process.env.SHOTS){
    const bounds=await topRows.first().boundingBox();
    await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-spacing.png',
      clip:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height*3+8}});
  }
  async function rowAction(name){
    await mailRow.getByRole('button',{name:'More email actions'}).click();
    await rowMenu.getByRole('button',{name,exact:true}).click();
  }
  await rowAction('Pin');
  await rowAction('Star');
  await go('Starred');
  await mailRow.waitFor();
  assert.equal(await rows.count(),1);
  for(const folder of ['Pinned','Starred','Tags','Inbox']){
    await go(folder);
    await page.waitForURL(base+'/mail'+(folder==='Inbox'?'':'/'+folder.toLowerCase()));
    await page.reload();
    if(folder==='Tags')await click('View emails tagged Expenses');
    await mailRow.waitFor();
    assert.equal(await mailRow.locator('.mail-inbox-tags svg').count(),2,folder);
    assert.equal(await dots.count(),folder==='Tags'?1:3,folder);
  }
  await mailRow.locator('.mail-inbox-tags svg').nth(1).waitFor();
  assert(await mailRow.locator('.mail-inbox-tags svg').evaluateAll(icons=>
    icons.length===2 && icons.every(icon=>getComputedStyle(icon.firstElementChild).fill===getComputedStyle(icon).color)));
  assert.equal(await dots.count(),3);
  await openTags();
  await rowMenu.getByText('New tag',{exact:true}).click();
  await dialog.getByPlaceholder('Tag name').fill('Review');
  await palette.nth(45).click();
  await dialog.getByRole('button',{name:'Create tag'}).click();
  await dots.nth(3).waitFor();
  for(const width of [1280,1140,900,716,480,390]){
    await page.setViewportSize({width,height:800});
    await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
    const starts=await page.locator('.mail-summary strong').evaluateAll(nodes=>nodes.slice(0,4).map(n=>n.getBoundingClientRect().left));
    assert.equal(new Set(starts).size,1,JSON.stringify({width,starts}));
    for(const summary of (await topRows.locator('.mail-summary').all()).slice(0,2)){
      const subject=summary.locator('strong'), preview=summary.locator('.mail-snippet');
      assert.match(await preview.innerText(),/^(Updates|Save(…| on))/);
      assert((await preview.boundingBox()).width>30);
      const text=await subject.evaluate(el=>{
        const row=el.closest('.mailbox-row');
        const color=selector=>getComputedStyle(row.querySelector(selector)).color;
        return {subject:getComputedStyle(el).color,sender:color('.mail-sender-name'),snippet:color('.mail-snippet')};
      });
      assert.equal(text.subject,width<=480?text.snippet:text.sender,JSON.stringify({width,text}));
    }
    assert.equal(await mailRow.locator('.mail-account:visible').count(),0);
    const icons=mailRow.locator('.mail-inbox-tags svg');
    const pin=await icons.first().boundingBox(),star=await icons.last().boundingBox();
    const subject=await mailRow.locator('.mail-summary').boundingBox();
    const center=b=>b.y+b.height/2;
    const sender=await mailRow.locator('.mail-sender-name').boundingBox();
    const stamp=await mailRow.locator('time').boundingBox();
    const actions=await mailRow.locator('.mail-row-actions').boundingBox();
    if(width<=480){
      assert.equal(pin,null);
      assert.equal(star,null);
      assert.equal(await dots.first().boundingBox(),null);
      assert(Math.abs(center(sender)-center(stamp))<2,JSON.stringify({sender,stamp}));
      assert(Math.abs(center(subject)-center(actions))<2,JSON.stringify({subject,actions}));
      assert(sender.x+sender.width+10<=stamp.x && subject.x+subject.width+10<=actions.x);
    }else{
      assert(pin.x<star.x && star.x<(await dots.first().boundingBox()).x);
      for(const marker of [pin,star,...await Promise.all((await dots.all()).map(dot=>dot.boundingBox()))]){
        assert(Math.abs(center(marker)-center(stamp))<1,JSON.stringify({width,marker,stamp}));
      }
      assert(subject.x+subject.width<=pin.x,JSON.stringify({width,subject,pin}));
      assert(await mailRow.locator('.mail-inbox-tags').evaluate(node=>node.scrollWidth<=node.clientWidth+1));
    }
    if(process.env.SHOTS){
      const bounds=await mailRow.boundingBox();
      await page.mouse.move(width-12,12);
      await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-states-'+width+'.png',clip:{x:bounds.x,y:bounds.y,width:bounds.width,height:bounds.height*4}});
    }
  }
  await page.setViewportSize({width:1140,height:800});
  await toggleTag([0,'Review']);
  await go('Starred');
  await rowAction('Unstar');
  await mailRow.waitFor({state:'detached'});
  await go('Pinned');
  await mailRow.waitFor();
  assert.equal(await mailRow.locator('.mail-inbox-tags svg').count(),1);
  await rowAction('Unpin');
  await mailRow.waitFor({state:'detached'});
  await go('Inbox');
  await mailRow.waitFor();
  await mailRow.locator('.mail-inbox-tags svg').waitFor({state:'detached'});
  for(const change of changes)await toggleTag(change);
  for(const provider of providers){
    await go('Inbox');
    await page.locator('.mailbox-row[data-provider="'+provider+'"][data-id="sample0"]').click();
    await page.locator('.comm-reader-actions .mail-reader-more').click();
    await page.locator(':popover-open').getByRole('button',{name:'Add tag',exact:true}).click();
    const addTag=page.getByRole('dialog',{name:'Add tag'});
    await addTag.getByPlaceholder('Tag name').fill('Travel');
    await addTag.getByRole('button',{name:'Add tag',exact:true}).click();
    await page.getByRole('button',{name:'Remove tag Travel'}).waitFor();
  }
  await go('Tags');
  await page.getByText('2 emails',{exact:true}).waitFor();
  assert.equal(await page.locator('.mail-tag-row time').count(),0);
  for(const width of [716,1500]){
    await page.setViewportSize({width,height:800});
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    const bounds=await page.getByRole('button',{name:'New email options'}).boundingBox();
    for(const count of await page.locator('.mail-tag-count').all()){
      const rect=await count.boundingBox();
      assert.ok(Math.abs(rect.x-bounds.x)<1,JSON.stringify({width,rect,bounds}));
    }
    if(process.env.SHOTS && width===1500)await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-counts.png',clip:{x:270,y:55,width:1230,height:160}});
  }
  await page.setViewportSize({width:1140,height:800});
  await shot('page');
  await click('Actions for Travel');
  await shot('actions');
  await click('Edit tag');
  await page.getByPlaceholder('Tag name').fill('Trips');
  await page.locator('.compose-color-grid button').nth(59).click();
  await shot('edit');
  await click('Save changes');
  await page.reload();
  await click('View emails tagged Trips');
  await rows.nth(1).waitFor();
  assert.equal(await rows.count(),2);
  const activeColor=await page.locator('.comm-tabs .mail-tag-dot').evaluate(e=>getComputedStyle(e).backgroundColor);
  for(const row of await page.locator('.mail-list-item').all()){
    const marker=row.locator('.mail-inbox-tags .mail-tag-dot');
    assert.equal(await marker.count(),1);
    assert.equal(await marker.evaluate(e=>getComputedStyle(e).backgroundColor),activeColor);
    const stamp=await row.locator('time > span').boundingBox();
    const dotBox=await marker.boundingBox();
    assert.ok(Math.abs(stamp.x-dotBox.x-dotBox.width-20)<1);
  }
  await shot('messages');
  if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-tagged.png',clip:{x:263,y:55,width:877,height:202}});
  await rows.first().click();
  await page.getByRole('button',{name:'Remove tag Trips'}).waitFor();
  await click('Back to messages');
  await click('Back to tags');
  await click('Actions for Trips');
  await click('Delete tag');
  await click('Delete tag');
  await page.getByRole('button',{name:'View emails tagged Trips'}).waitFor({state:'detached'});
  await go('Inbox');
  await page.locator('.mailbox-row[data-provider="'+providers[Number(colorScheme==='light')]+'"][data-id="sample0"]').click();
  const sender=page.locator('.mail-address-header strong').first();
  assert.equal(await sender.innerText(),'Zacks');
  assert.deepEqual(errors,[]);
  console.log(colorScheme,providers,'sender labels passed');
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

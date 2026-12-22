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
    ['Zacks.com','Zacks'],
    ['StockNews.COM','StockNews'],
    ['PersonalizationMall.com','PersonalizationMall'],
    ['Best Buy Last-Minute Specials','Best Buy'],
    ['The New York Times','The New York'],
    ['Charles Schwab & Co., Inc.','Charles Schwab'],
    ['Wall Street Oasis via Newsletter','Wall Street Oasis'],
    ['www.ExampleShop.com Weekly','ExampleShop'],
    ['Steve Jobs','Steve Jobs'],
    ['José.com Updates','José'],
    ['léa.müller@example.com','Léa Müller'],
    ['Jane Doe','Jane Doe'],
    ['Eric @ Jobright','Eric'],
    ['Jane Doe @ Example Inc.','Jane Doe'],
    ['Shop.computer','Shop.computer'],
    ['Example - Recruiting','Example'],
    ['Zoë García','Zoë García'],
    ['The New York Times','The New York Times'],
    ['Michael Yan','Michael Yan'],
    ['jane.doe@example.com','Jane Doe'],
    ['alerts@stocknews.com','Stocknews']
  ];
  const itemsFor=provider=>examples.map(([name],i)=>{
    const address='sender'+i+'@example.com';
    return {...message,id:'sample'+i,subject:'Test message '+(i+1),body:'',unread:i%2===0,
      from:/^[^@\s]+@[^@\s]+$/.test(name)?name:provider==='gmail'?'"'+name+'" <'+address+'>':address,
      fromName:provider==='outlook'?name:''};
  });
  await page.route('https://**/*',r=>r.abort());
  await page.route('**/api/accounts/**',r=>{
    const action=new URL(r.request().url()).pathname.split('/').pop();
    const provider=new URL(r.request().url()).pathname.split('/').at(-2);
    const items=itemsFor(provider);
    const status=Object.fromEntries(providers.map(key=>[key,{connected:true,configured:true,email:key+'@example.test',connectionId:connectionId+key}]));
    return r.fulfill({json:{status,list:{items},message:items[0]}[action]||{}});
  });
  await page.goto(base+'/mail');
  await page.evaluate(mode=>window.synchronousTheme.set(mode),colorScheme);
  const rows=page.locator('.mailbox-row');
  await rows.first().waitFor();
  for(const provider of providers)for(const [i,item] of itemsFor(provider).entries()){
    const label=page.locator('.mailbox-row[data-provider="'+provider+'"][data-id="'+item.id+'"] .mail-sender-name');
    if(i>=4 && i<=7)assert.equal(await label.getAttribute('data-full-text'),examples[i][0]);
    else assert.equal(await label.innerText(),examples[i][1]);
    assert.ok((await label.getAttribute('title')).includes(item.from));
  }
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
  assert.deepEqual(await menu.locator('button').allTextContents(),['Email','Schedule','Draft','Tag']);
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
  for(const provider of providers){
    await go('Inbox');
    await page.locator('.mailbox-row[data-provider="'+provider+'"][data-id="sample0"]').click();
    await page.locator('.comm-reader-actions .mail-reader-more').click();
    await click('Add tag');
    await page.getByPlaceholder('Tag name').fill('Travel');
    await click('Add tag');
    await page.getByRole('button',{name:'Remove tag Travel'}).waitFor();
  }
  await go('Tags');
  await page.getByText('2 emails',{exact:true}).waitFor();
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
  await shot('messages');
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

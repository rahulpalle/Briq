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
    ['www.ExampleShop.com Weekly','ExampleShop'],
    ['Steve Jobs','Steve Jobs'],
    ['José.com Updates','José'],
    ['léa.müller@example.com','Léa Müller'],
    ['Jane Doe','Jane Doe'],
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
      from:name.includes('@')?name:provider==='gmail'?'"'+name+'" <'+address+'>':address,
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
    assert.equal(await label.innerText(),examples[i][1]);
    assert.ok((await label.getAttribute('title')).includes(item.from));
  }
  if(process.env.SHOTS)await page.locator('.comm-mail-list').screenshot({path:process.env.SHOTS+'/'+colorScheme+'.png'});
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

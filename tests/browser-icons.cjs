const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium} = require('playwright');

async function verify(browser,base,mode,width){
  const page=await browser.newPage({colorScheme:mode,viewport:{width,height:820}});
  const errors=[];
  page.on('pageerror',error=>{console.error(error.message);errors.push(error.message)});
  page.setDefaultTimeout(30000);
  page.setDefaultNavigationTimeout(30000);
  await page.route('https://**/*',route=>route.abort());
  await page.addInitScript(value=>window===top && localStorage.setItem('synchronous.theme',value),mode);
  await page.goto(base+'/browser',{waitUntil:'domcontentloaded',timeout:90000});
  const active='iframe.live-tab-body[data-nav-active][data-browser-view]';
  const frame=page.locator(active);
  const search=page.frameLocator(active).locator('#search');
  await frame.waitFor();
  const home=page.frameLocator(active);
  const tiles=home.locator('.browser-tiles button');
  await search.waitFor();
  assert.equal(await tiles.count(),10);
  await home.locator('.browser-tiles img').evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
  const rows=home.locator('.browser-tiles');
  const icons=new Map();
  for(const [row,kind,count] of [[0,'search',15],[1,'create',9]]){
    const trigger=home.getByLabel('More '+kind+' options');
    const fields=home.locator('.browser-options:visible select');
    await trigger.click();
    const names=await fields.first().locator('option').allTextContents();
    assert.equal(names.length,count);
    for(let start=0;start<count;start+=5){
      const batch=names.slice(start,start+5);
      for(const [i,name] of batch.entries())await fields.nth(i).selectOption(name);
      await trigger.click();
      const grid=rows.nth(row);
      const data=await grid.locator('button').evaluateAll(async buttons=>Promise.all(buttons.map(async b=>{
        const img=b.querySelector('img'),svg=b.querySelector('svg');
        if(img)await img.decode();
        const r=document.createRange();
        r.selectNodeContents(b.lastChild);
        const box=b.getBoundingClientRect(),text=r.getBoundingClientRect(),icon=(img||svg).getBoundingClientRect();
        return {label:b.innerText,logo:img?.dataset.appLogo,art:img?.src||svg.innerHTML,
          fit:icon.width>0 && text.width<=box.width && r.getClientRects().length===1 &&
          [text,icon].every(x=>Math.abs(x.x+x.width/2-box.x-box.width/2)<1)};
      })));
      for(const [i,name] of batch.entries()){
        const item=data[i];
        assert.equal(item.label,name);
        if(!row)assert.equal(item.logo,name);
        assert.ok(item.fit,name+' alignment');
        assert.ok(item.art && !icons.has(item.art),name+' duplicate '+icons.get(item.art));
        icons.set(item.art,name);
      }
      if(process.env.SCREENSHOTS)await grid.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-'+kind+'-'+start+'.png'});
      if(start+5<count)await trigger.click();
    }
  }
  assert.deepEqual(errors,[]);
  console.log(mode,icons.size,'distinct shortcut icons verified');
  await page.close();
}

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:'',geminiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const base='http://127.0.0.1:'+server.address().port;
    await verify(browser,base,'light',1160);
    await verify(browser,base,'dark',720);
  }finally{
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

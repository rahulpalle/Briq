const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const fs=require('node:fs/promises');

async function check(browser,base){
  const sample=await browser.newPage({viewport:{width:720,height:416}});
  await sample.setContent(`<style>body{margin:0;display:grid;place-items:center;background:white}</style><svg width="244" height="244" viewBox="0 0 200 200" fill="none" stroke="#171717" stroke-width="7" stroke-linejoin="round"><defs><g id="cube"><path d="M0 20L37 0L74 20V62L37 84L0 62Z M0 20L37 41L74 20M37 41V84"/></g></defs><use href="#cube" x="63" y="22"/><use href="#cube" x="26" y="85"/><use href="#cube" x="100" y="85"/></svg>`);
  const logo=await sample.screenshot();
  await sample.setContent(`<style>body{margin:0;background:linear-gradient(153deg,#eee9de,#95bcd4);color:#162a40;padding:64px;font: bold 20px Arial}h1{font:80px/1 Georgia;margin:52px 0}b{letter-spacing:4px}</style><b>STUDIO NORTH &nbsp; / &nbsp; DESIGN</b><h1>Summer<br>collection</h1>`);
  const art=await sample.screenshot();
  await sample.setContent(`<style>body{font:15px Georgia;padding:28px}h1{text-align:center}h2{font:bold 14px Arial;letter-spacing:2px;border-bottom:1px solid;padding-bottom:6px;margin-top:24px}p{line-height:1.5}</style><h1>Alex Morgan</h1><center>Product Designer &nbsp; • &nbsp; New York, NY</center><h2>PROFILE</h2><p>Product designer working across digital products, brand identities and design systems. Experienced in research, prototyping and accessibility.</p><h2>EXPERIENCE</h2><b>Studio North &nbsp; / &nbsp; Senior Designer</b><p>Led the redesign of the product dashboard and developed a shared design system for mobile and desktop.</p>`);
  const pdf=await sample.pdf();
  await sample.close();
  const assets=[logo,art,pdf];
  const message={id:'files1',subject:'Design portfolio and résumé',from:'Alex Morgan <alex@example.test>',to:'reader@example.test',unread:false,date:new Date().toISOString(),
    body:'Here are the logo, the latest cover design and my résumé.',html:false,
    attachments:['sync-logo-2.png','Studio North – Summer collection.png','Alex Morgan – Resume 2026.pdf'].map((name,i)=>({id:String(i),name,size:assets[i].length,type:i===2?'application/pdf':'image/png'}))};
  const page=await browser.newPage({viewport:{width:1030,height:620}});
  page.setDefaultTimeout(25000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.abort());
  await page.route('**/api/accounts/**',r=>{
    const url=new URL(r.request().url()),action=url.pathname.split('/').pop();
    if(action==='attachment')return r.fulfill({body:assets[Number(url.searchParams.get('id'))],contentType:'application/octet-stream'});
    return r.fulfill({json:{status:{gmail:{connected:true,configured:true,email:message.to,connectionId:'test_mail_account_123'}},list:{items:[message]},message}[action]||{}});
  });
  await page.goto(base+'/mail');
  await page.locator('.mailbox-row[data-id=files1]').click();
  const cards=page.locator('.mail-file-card');
  await cards.nth(2).locator('canvas').waitFor();
  await cards.nth(1).locator('img').waitFor();
  assert.equal(await cards.count(),3);
  const shot=async name=>{
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/attachments-'+name+'.png',animations:'disabled'});
  };
  for(const mode of ['light','dark']){
    await page.evaluate(m=>synchronousTheme.set(m),mode);
    await cards.nth(1).hover();
    await shot(mode);
  }
  await cards.first().locator('.mail-file-open').click();
  const viewer=page.locator('.mail-file-viewer');
  await viewer.locator('img').waitFor();
  await page.keyboard.press('ArrowLeft');
  await viewer.locator('canvas').waitFor();
  await shot('viewer');
  await page.keyboard.press('Escape');
  await viewer.waitFor({state:'hidden'});
  const [zip]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download all'}).click()]);
  const bytes=await fs.readFile(await zip.path());
  assert.equal(zip.suggestedFilename(),'Attachments.zip');
  for(const file of assets)assert.ok(bytes.includes(file));
  await page.locator('.mail-files-head').getByRole('button',{name:'Save to Space'}).click();
  await page.locator('.mail-files-status:not(:empty)').waitFor();
  assert.equal(await page.locator('.mail-files-status').innerText(),'Saved to Space');
  assert.deepEqual(await page.evaluate(async()=>Promise.all(files.filter(f=>f.mailAttachmentKey||f.type==='PDF').map(async f=>(await readOfficeRevision(f.mailAttachmentKey||f.officeBlob)).size))),assets.map(a=>a.length));
  await page.locator('.mail-file-replies button').last().click();
  await page.locator('.comm-reader-actions :popover-open').waitFor();
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:760});
  await page.mouse.move(250,20);
  await shot('mobile');
  await page.locator('.mail-file-replies').getByRole('button',{name:'Reply'}).click();
  await page.locator('.mail-inline-reply .compose-editor').waitFor();
  assert.ok(await page.locator('.mail-files').evaluate(el=>el.scrollWidth<=el.clientWidth));
  assert.deepEqual(errors,[]);
  console.log('Attachment checks passed');
}
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
    await check(browser,'http://127.0.0.1:'+server.address().port);
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

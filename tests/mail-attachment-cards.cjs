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
  const message={id:'files1',threadId:'thread1',subject:'Design portfolio and résumé',from:'Alex Morgan <alex@example.test>',to:'reader@example.test',unread:false,date:new Date().toISOString(),
    body:'Here are the logo, the latest cover design and my résumé.',html:false,
    attachments:['sync-logo-2.png','Studio North – Summer collection.png','Alex Morgan – Resume 2026.pdf'].map((name,i)=>({id:String(i),name,size:assets[i].length,type:i===2?'application/pdf':'image/png'}))};
  const images=message.attachments.slice(0,2);
  const page=await browser.newPage({viewport:{width:1030,height:620}});
  page.setDefaultTimeout(25000);
  let singleHistory=false;
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.abort());
  await page.route('**/api/accounts/**',r=>{
    const url=new URL(r.request().url()),action=url.pathname.split('/').pop();
    const older={...message,id:'older',preview:'Here are the logo and the latest cover design.',body:'Here are the logo and the latest cover design.',attachments:images};
    const previous=[{...older,id:'one',body:'Here’s the first draft of my portfolio.',preview:'Here’s the first draft of my portfolio.',attachments:[]},
      {...older,id:'two',body:'Could you include the new cover?',to:'alex@example.test',from:'Rahul Palle <rahul@example.test>',preview:'Could you include the new cover?',attachments:[]},older];
    if(action==='thread')return r.fulfill({json:{items:singleHistory?[older,message]:[...previous,message]}});
    if(action==='message')return r.fulfill({json:previous.find(m=>m.id===url.searchParams.get('id'))||message});
    if(action==='attachment')return r.fulfill({body:assets[Number(url.searchParams.get('id'))],contentType:'application/octet-stream'});
    return r.fulfill({json:{status:{gmail:{connected:true,configured:true,email:message.to,connectionId:'test_mail_account_123'}},list:{items:[message]},message}[action]||{}});
  });
  await page.goto(base+'/mail');
  await page.locator('.mailbox-row[data-id=files1]').click();
  const cards=page.locator('.mail-file-card');
  await cards.nth(2).locator('canvas').waitFor();
  await cards.nth(1).locator('img').waitFor();
  assert.equal(await cards.count(),3);
  async function checkRound(controls,count){
    assert.equal(await controls.count(),count);
    assert.ok(await controls.evaluateAll(nodes=>nodes.every(el=>{
      const s=getComputedStyle(el);
      return el.offsetWidth>0 && el.offsetWidth===el.offsetHeight && s.borderRadius==='50%';
    })));
  }
  const summaries=page.locator('.mail-thread-history summary');
  const lastSummary=summaries.last();
  await lastSummary.waitFor();
  assert.equal(await summaries.count(),3);
  assert.equal(await page.locator('.mail-thread-group').count(),0);
  async function checkThreadOrder(){
    const files=await lastSummary.locator('.mail-thread-files').boundingBox();
    const date=await lastSummary.locator('time').boundingBox();
    const arrow=await lastSummary.locator('.mail-thread-arrow').boundingBox();
    assert.ok(files && date && arrow);
    assert.ok(files.x+files.width<=date.x && date.x+date.width<=arrow.x);
    assert.ok(await lastSummary.evaluate(el=>el.lastElementChild.matches('.mail-thread-arrow') && el.scrollWidth<=el.clientWidth));
  }
  const shot=async name=>{
    if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/attachments-'+name+'.png',animations:'disabled'});
  };
  for(const mode of ['light','dark']){
    await page.evaluate(m=>synchronousTheme.set(m),mode);
    const colors=await page.locator('.mail-files .mail-files-head > :is(strong,button)').evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n).color));
    assert.equal(colors.length,3);
    assert.equal(new Set(colors).size,1);
    await page.setViewportSize({width:1030,height:800});
    await page.mouse.move(0,0);
    await checkThreadOrder();
    const opacity=el=>getComputedStyle(el).opacity;
    const chevron=lastSummary.locator('.mail-thread-arrow');
    assert.equal(await chevron.evaluate(opacity),'0');
    await lastSummary.hover();
    assert.equal(await chevron.evaluate(opacity),'1');
    assert.equal(await summaries.first().locator('.mail-thread-arrow').evaluate(opacity),'0');
    await cards.nth(1).hover();
    await checkRound(cards.nth(1).locator('.scout-file-expand,.mail-file-tools>button'),4);
    await shot(mode);
  }
  await cards.first().locator('.mail-file-open').click();
  const viewer=page.locator('.mail-file-viewer');
  await viewer.locator('img').waitFor();
  await checkRound(viewer.locator('.mail-file-action'),5);
  await page.keyboard.press('ArrowLeft');
  await viewer.locator('canvas').waitFor();
  await shot('viewer');
  await page.keyboard.press('Escape');
  await viewer.waitFor({state:'hidden'});
  const [zip]=await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Download all'}).click()]);
  const bytes=await fs.readFile(await zip.path());
  assert.equal(zip.suggestedFilename(),'Attachments.zip');
  for(const file of assets)assert.ok(bytes.includes(file));
  await page.locator('.mail-files-head').getByRole('button',{name:'Save all'}).click();
  await page.locator('.mail-files-status:not(:empty)').waitFor();
  assert.equal(await page.locator('.mail-files-status').innerText(),'Saved to Space');
  assert.deepEqual(await page.evaluate(async()=>Promise.all(files.filter(f=>f.mailAttachmentKey||f.type==='PDF').map(async f=>(await readOfficeRevision(f.mailAttachmentKey||f.officeBlob)).size))),assets.map(a=>a.length));
  await page.locator('.mail-file-replies button').last().click();
  await page.locator('.comm-reader-actions :popover-open').waitFor();
  await page.keyboard.press('Escape');
  await page.setViewportSize({width:390,height:760});
  await page.mouse.move(250,20);
  await checkThreadOrder();
  await shot('mobile');
  await page.locator('.mail-file-replies').getByRole('button',{name:'Reply'}).click();
  await page.locator('.mail-inline-reply .compose-editor').waitFor();
  assert.ok(await page.locator('.mail-files').evaluate(el=>el.scrollWidth<=el.clientWidth));
  message.attachments=message.attachments.slice(-1);
  message.body='Here is my résumé.';
  await page.reload();
  await page.locator('.mail-file-card canvas').waitFor();
  for(const mode of ['dark','light']){
    await page.evaluate(m=>synchronousTheme.set(m),mode);
    await shot('single-'+mode);
  }
  const [single]=await Promise.all([page.waitForEvent('download'),page.locator('.mail-files-head').getByRole('button',{name:'Download',exact:true}).click()]);
  assert.deepEqual(await fs.readFile(await single.path()),pdf);
  await page.setViewportSize({width:1040,height:890});
  const header=page.locator('.comm-reader-actions');
  const menu=header.locator('.mail-reader-more');
  await page.locator('.mail-thread-count').waitFor();
  await header.screenshot({animations:'disabled'});
  const before=await header.boundingBox();
  await menu.click();
  await page.getByText('Expand all',{exact:true}).click();
  await page.locator('.mail-thread-history img').nth(1).waitFor();
  for(const mode of ['light','dark']){
    await page.evaluate(m=>synchronousTheme.set(m),mode);
    const rows=page.locator('.mail-detail .mail-message-actions');
    assert.equal(await rows.count(),4);
    for(const row of await rows.all()){
      await row.locator('.mail-reader-more').hover();
      const styles=await row.locator(':scope > button').evaluateAll(nodes=>nodes.map(n=>[getComputedStyle(n).backgroundColor,getComputedStyle(n).color]));
      assert.deepEqual(styles[0],styles[1]);
      assert.notEqual(styles[0][0],'rgba(0, 0, 0, 0)');
      assert.notEqual(styles[2][0],'rgba(0, 0, 0, 0)','More has a visible hover surface');
      const more=await row.locator('.mail-reader-more').boundingBox();
      assert.equal(more.width,more.height);
    }
    const card=cards.nth(1);
    await card.hover();
    await shot('thread-'+mode);
    const size=await card.locator('small').boundingBox();
    const tools=await card.locator('.mail-file-tools').boundingBox();
    assert.ok(Math.abs(size.y+size.height/2-tools.y-tools.height/2)<1);
  }
  await page.setViewportSize({width:390,height:760});
  const narrow=cards.nth(1);
  await narrow.hover();
  assert.ok(await narrow.evaluate(card=>{
    const range=document.createRange();
    range.selectNodeContents(card.querySelector('small'));
    return range.getBoundingClientRect().right < card.querySelector('.mail-file-tools').getBoundingClientRect().left;
  }));
  const smallHeader=await header.boundingBox();
  await page.locator('.comm-reader > .mail-detail').evaluate(el=>el.scrollTop=el.scrollHeight);
  assert.deepEqual(await header.boundingBox(),smallHeader);
  await page.setViewportSize({width:1040,height:890});
  await menu.click();
  await page.getByText('Collapse all',{exact:true}).click();
  assert.equal(await page.locator('.mail-file-card:visible').count(),1);
  assert.equal(await page.locator('.mail-thread-history details[open]').count(),0);
  await header.screenshot({animations:'disabled'});
  assert.deepEqual(await header.boundingBox(),before);
  await shot('compact-dark');
  await page.setViewportSize({width:1280,height:1140});
  await page.locator('.comm-reader > .mail-detail').evaluate(el=>el.scrollTop=0);
  await page.mouse.move(0,0);
  for(const mode of ['light','dark']){
    await page.evaluate(m=>synchronousTheme.set(m),mode);
    await shot('closed-'+mode);
  }
  for(const summary of await summaries.all()){
    assert.ok(await summary.evaluate(el=>el.lastElementChild.matches('.mail-thread-arrow') && el.lastElementChild.previousElementSibling.matches('time')));
  }
  await summaries.last().locator('.mail-thread-arrow').click();
  const earlier=page.locator('.mail-thread-history details[open]');
  await earlier.locator('img').nth(1).waitFor();
  await page.mouse.move(0,0);
  for(const mode of ['light','dark']){
    await page.evaluate(m=>synchronousTheme.set(m),mode);
    await shot('earlier-open-'+mode);
  }
  await page.setViewportSize({width:1280,height:1480});
  await menu.click();
  await page.getByText('Expand all',{exact:true}).click();
  await page.mouse.move(0,0);
  assert.equal(await page.locator('.mail-thread-history details[open]').count(),3);
  for(const mode of ['light','dark']){
    await page.evaluate(m=>synchronousTheme.set(m),mode);
    await shot('expanded-'+mode);
  }
  for(const row of (await summaries.all()).slice(0,2))await row.click();
  await page.setViewportSize({width:1040,height:890});
  await earlier.getByRole('button',{name:'Reply',exact:true}).click();
  await page.locator('.mail-thread-history .compose-editor').waitFor();
  const editor=page.locator('.mail-thread-history .compose-editor');
  await editor.fill('Draft preserved');
  await lastSummary.click();
  assert.equal(await editor.isVisible(),false);
  await lastSummary.click();
  assert.equal(await editor.innerText(),'Draft preserved');
  singleHistory=true;
  await page.reload();
  await lastSummary.waitFor();
  assert.equal(await summaries.count(),1);
  await lastSummary.hover();
  const arrow=lastSummary.locator('.mail-thread-arrow');
  assert.equal(await arrow.evaluate(el=>getComputedStyle(el).transform),'none');
  await shot('one-closed');
  await lastSummary.click();
  await earlier.locator('img').nth(1).waitFor();
  assert.equal(await page.locator('.mail-thread-history summary:visible').count(),1);
  assert.ok(await earlier.locator('.mail-address-header').isVisible());
  await shot('one-open');
  await lastSummary.click();
  assert.equal(await earlier.isVisible(),false);
  await lastSummary.press('Enter');
  assert.ok(await earlier.isVisible());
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

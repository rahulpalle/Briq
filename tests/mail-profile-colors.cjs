const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

const owner='550e8400-e29b-41d4-a716-446655440000';
const contactsKey='briq.messageContacts.'+JSON.stringify(['default',owner]);
const senders=[
  ['Abercrombie & Fitch','Abercrombie@em.abercrombie.com'],
  ['Taylor Reed','taylor@abercrombie.com'],
  ['Maya Chen','maya@abercrombie.com'],
  ['Acme Weekly','news@acme.example'],
  ['Jordan Park','jpark@gmail.com'],
  ['LinkedIn Job Alerts','jobs-noreply@linkedin.com'],
  ['Best Buy','BestBuy@email.bestbuy.com'],
  ['Supabase Security','security@supabase.io'],
  ['StockNews','alerts@stocknews.com'],
  ['AlphaSights','invitations@alphasights.com'],
  ['Alpha Signals','news@alphasignals.com'],
  ["Macy's",'offers@em.macys.com'],
  ['GitHub','notifications@github.com'],
  ["Macy’s",'macy@unrelated.example'],
  ['Acme Weekly','alerts@em.acme.example'],
  ['Taylor Reed','other@abercrombie.com']
];

async function checkProfile(browser,base,compact){
  const provider=compact?'gmail':'outlook';
  const context=await browser.newContext({viewport:{width:compact?390:1170,height:800},
    isMobile:compact,hasTouch:compact,deviceScaleFactor:compact?2:1,colorScheme:compact?'dark':'light'});
  try{
    const page=await context.newPage();
    // Only the first device has this previously saved, non-directory contact.
    if(compact)await page.addInitScript(key=>{
      if(window===top)localStorage.setItem(key,JSON.stringify([{id:'jordan',email:'jpark@gmail.com'}]));
    },contactsKey);
    page.setDefaultTimeout(10000);
    page.setDefaultNavigationTimeout(30000);
    const status={[provider]:{configured:true,connected:true,email:'owner@example.test',connectionId:'fixture_account'}};
    let reverse=compact;
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==base)return route.abort();
      if(url.pathname==='/api/collab' && url.searchParams.get('action')==='mail-matches')return route.continue();
      if(url.pathname==='/api/collab')return route.fulfill({json:{
        user:owner,workspace:'default',members:[{id:'maya',email:'MAYA@abercrombie.com'}],rooms:[],channels:[]
      }});
      if(!url.pathname.startsWith('/api/accounts/'))return route.continue();
      const items=senders.map(([name,address],i)=>({
        id:'sample'+i,subject:'Message '+i,body:'Example',to:'owner@example.test',
        from:compact?name+' <'+address+'>':address.toLowerCase(),fromName:compact?'':name,
        date:new Date(Date.now()-(reverse?senders.length-i:i)*60000).toISOString()
      }));
      if(reverse)items.reverse();
      const message=items.find(m=>m.id===url.searchParams.get('id')) || items[0];
      return route.fulfill({json:{status,list:{items},message}[url.pathname.split('/').pop()] || {}});
    });
    const row=i=>page.locator('.mailbox-row[data-id="sample'+i+'"]');
    async function snapshot(){
      await row(2).locator('.mail-profile[data-tone]').waitFor();
      await row(4).locator('.mail-profile:not([data-tone])').waitFor();
      return Promise.all(senders.map((_,i)=>row(i).locator('.mail-profile').evaluate(el=>
        el.dataset.brand || (el.dataset.tone?getComputedStyle(el).backgroundColor:'contact'))));
    }
    await page.goto(base+'/mail');
    const colors=await snapshot();
    await page.route('**/api/collab?action=mail-icon*',route=>{
      const domain=new URL(route.request().url()).searchParams.get('domain');
      return route.fulfill({json:{icon:domain==='email.example.org'?
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=':null}});
    });
    await page.evaluate(()=>{
      const logo=mailProfile('offers@email.example.org','Example Rewards');
      logo.id='remote-company';
      document.body.append(logo);
    });
    await page.locator('#remote-company[data-site-icon]').waitFor({state:'attached',timeout:5000});
    assert.equal(await page.locator('#remote-company').textContent(),'');
    for(const logo of [page.locator('#remote-company'),row(11).locator('.mail-profile')]){
      assert.deepEqual(await logo.evaluate(el=>{
        const style=getComputedStyle(el);
        return [style.width===style.height,style.borderRadius,style.backgroundPosition,/^(contain|[0-9]+% auto|auto [0-9]+%)$/.test(style.backgroundSize)];
      }),[true,'50%','50% 50%',true]);
    }
    // Verify every bundled logo, plus exact domain boundaries and a failed asset.
    const audit=await page.evaluate(async()=>{
      const problems=[];
      for(const [address,label,expected] of [
        ['robot@news.acmetravel.com','Acme Travel Reservations',true],
        ['talent@company.org','Recruitment Office',true],
        ['updates@gmail.com','Acme Travel',false],
        ['sam@acmetravel.com','Sam Jones',false],
        ['sam@acmetravel.com','Sam at Acme Travel',false]
      ]){
        if(Boolean(mailCompanyProfile(address,label))!==expected)problems.push(label);
      }
      await Promise.all([...mailBrandDomains].map(async ([domain,brand])=>{
        const logo=mailProfile('news@'+domain,'Newsletter');
        const fit=await checkMailLogo(logo,brand);
        if(logo.dataset.brand!==brand || !fit)return problems.push(domain);
        const size=logo.style.backgroundSize;
        const scale=Number(size.match(/(\d+)%/)?.[1]);
        if(size!=='contain' && (!size.includes('auto') || !(scale>=58 && scale<=100)))problems.push(domain);
        if(domain==='link.com' && (size!=='contain' || logo.style.backgroundColor!=='transparent'))problems.push('Link ring');
        if(['mercor.com','cvs.com'].includes(domain) && !(scale<90))problems.push('cropped '+domain);
      }));
      for(const address of ['news@bestbuy.com.example.org','news@notbestbuy.com','news@bad..bestbuy.com','xavier@x.com']){
        if(mailProfile(address,address.startsWith('xavier')?'Xavier Chen':'Best Buy').dataset.brand)problems.push(address);
      }
      // A cached candidate must only replace a lower resolution raster.
      const gt=mailProfile('news@gtalumni.org','Georgia Tech Alumni Association');
      const alumni=await checkMailLogo(gt,'gtalumni');
      if(alumni.pixels!==256 || mailRemoteIcons.has('gtalumni.org'))problems.push('GT quality');
      const replacement=document.createElement('span');
      const source=getComputedStyle(document.querySelector('#remote-company')).backgroundImage;
      await loadMailIcon(replacement,'email.example.org',64);
      if(replacement.style.backgroundImage)problems.push('lower resolution overwrite');
      await loadMailIcon(replacement,'email.example.org',0);
      if(replacement.style.backgroundImage!==source)problems.push('cached upgrade');
      const override=document.createElement('style');
      override.textContent='.mail-profile[data-brand=bestbuyca]{background-image:url(data:image/png;base64,AAAA)!important}';
      document.head.append(override);
      mailLogoChecks.delete('bestbuyca');
      const broken=mailProfile('news@bestbuy.ca','Best Buy');
      await checkMailLogo(broken,'bestbuyca');
      if(broken.dataset.brand || !broken.dataset.tone || broken.textContent!=='BB')problems.push('initials fallback');
      override.remove();
      const retry=mailProfile('news@bestbuy.ca','Best Buy');
      if(!await checkMailLogo(retry,'bestbuyca'))problems.push('logo retry');
      return problems;
    });
    console.log('Bundled mail domains',await page.evaluate(()=>mailBrandDomains.size));
    assert.deepEqual(audit,[]);
    assert.equal(colors[0],'abercrombie');
    assert.equal(colors[3],colors[14]);
    assert.notEqual(colors[1],colors[15]);
    assert.deepEqual(colors.slice(6,13),['bestbuy','supabase','stocknews','alphasights','alphasignals','macys','github']);
    assert.equal(await row(13).locator('.mail-profile').innerText(),'M');
    assert.equal(await row(1).locator('.mail-profile').innerText(),'TR');
    for(const i of [0,5,6,7,8,9,10,11,12]){
      assert.match(await row(i).locator('.mail-profile').evaluate(el=>getComputedStyle(el).backgroundImage),/^url/);
    }
    await row(6).click();
    await page.locator('.comm-reader-actions .mail-profile[data-brand=bestbuy]').waitFor();
    await page.locator('.comm-back').click();
    assert.match(colors[2],/^rgb/, 'Unsaved workspace members must keep their color');
    assert.equal(colors[5],'linkedin');
    assert.equal(colors[4],'contact');
    for(const i of [1,3,13])assert.match(colors[i],/^rgb/);
    const first=await page.locator('.mailbox-row').first().getAttribute('data-id');
    reverse=!reverse;
    await page.reload();
    assert.deepEqual(await snapshot(),colors);
    assert.notEqual(await page.locator('.mailbox-row').first().getAttribute('data-id'),first);

    // The hosted account store sends the same storage event as a second tab.
    const peer=await context.newPage();
    await peer.goto(base+'/favicon.ico');
    const save=people=>peer.evaluate(({key,people})=>localStorage.setItem(key,JSON.stringify(people)),{key:contactsKey,people});
    // Directory membership alone must not turn the opened message gray either.
    await row(2).click();
    const member=page.locator('.comm-reader-actions .mail-profile');
    await member.waitFor();
    assert.equal(await member.evaluate(el=>getComputedStyle(el).backgroundColor),colors[2]);
    await page.locator('.comm-back').click();
    await row(1).click();
    const head=page.locator('.comm-reader-actions .mail-profile');
    await head.waitFor();
    const original=await head.elementHandle();
    const existing=[{id:'jordan',email:'jpark@gmail.com'}];
    await save([...existing,{id:'taylor',email:senders[1][1]}]);
    await page.locator('.comm-reader-actions .mail-profile:not([data-tone])').waitFor();
    await save(existing);
    await page.locator('.comm-reader-actions .mail-profile[data-tone]').waitFor();
    assert.equal(await original.evaluate(el=>el.isConnected && getComputedStyle(el).backgroundColor),colors[1]);
    await page.locator('.comm-back').click();
    assert.deepEqual(await snapshot(),colors);
    if(!compact){
      // Editing a synced contact must clear the former email, including after a reload.
      await page.evaluate(async owner=>{
        await syncMailMatches('default',owner,[{id:'jordan',email:'taylor@abercrombie.com'}],true);
      },owner);
      await page.reload();
      await row(1).locator('.mail-profile:not([data-tone])').waitFor();
      await row(4).locator('.mail-profile[data-tone]').waitFor();
      await page.evaluate(async owner=>{
        await syncMailMatches('default',owner,[{id:'jordan',email:''}],true);
      },owner);
      await page.reload();
      await row(1).locator('.mail-profile[data-tone]').waitFor();
      assert.equal(await row(1).locator('.mail-profile').evaluate(el=>getComputedStyle(el).backgroundColor),colors[1]);
    }
    console.log(provider,colors);
    return colors;
  }finally{await context.close();}
}

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const {createCollabApi}=await import('../deploy/collab.mjs');
  const {createFsCollabStore}=await import('../deploy/collab-fs.mjs');
  const {mkdtemp,rm}=require('node:fs/promises');
  const dir=await mkdtemp(require('node:path').join(require('node:os').tmpdir(),'mail-colors-'));
  const api=createCollabApi(createFsCollabStore(dir),{local:false,cookie:'chat',secure:false});
  const workspace=createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''});
  const server=createServer((req,res)=>{
    if(!req.url.startsWith('/api/collab'))return workspace(req,res);
    req.briqAccountId=req.headers['x-test-peer']?'7c9e6679-7425-40de-944b-e07fc1f90ae7':owner;
    return api.handler(req,res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    assert.deepEqual(await checkProfile(browser,base,true),await checkProfile(browser,base,false));
    const url=base+'/api/collab?action=mail-matches&workspace=default';
    const miss=await fetch(base+'/api/collab?action=mail-icon&domain=gmail.com');
    assert.deepEqual(await miss.json(),{icon:null});
    const saved=await (await fetch(url)).json();
    assert.deepEqual(saved.entries,[['jordan','']]);
    assert.ok(!JSON.stringify(saved).includes('@'));
    const other=await (await fetch(url,{headers:{'x-test-peer':'1'}})).json();
    assert.deepEqual(other.entries,[]);
  }finally{
    await browser?.close();server.closeAllConnections();server.close();
    await rm(dir,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1});

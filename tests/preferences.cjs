const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({viewport:{width:1440,height:920}});
    page.setDefaultTimeout(10000);
    page.setDefaultNavigationTimeout(45000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://**/*',r=>r.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new');
    const dialog=page.locator('#settings-dialog');
    async function open(name){
      await page.locator('#sidebar-profile').click();
      await page.getByRole('button',{name,exact:true}).first().click();
      await dialog.waitFor();
    }
    const show=name=>page.locator('.settings-tabs').getByRole('tab',{name,exact:true}).click();
    const click=name=>dialog.getByRole('button',{name,exact:true}).click();
    await page.locator('#assistant').click();
    await page.frameLocator('.live-tab-body[data-side=right]:visible').locator('#assistant-prompt').waitFor();
    await open('Settings');
    await page.waitForTimeout(450);
    const [left,center,right,top]=await Promise.all(['.sidebar','#settings-dialog','.live-tab-body[data-side=right]:visible','.global-tab-bar'].map(s=>page.locator(s).boundingBox()));
    assert.ok(center.x>=left.x+left.width && center.x+center.width<=right.x+1 && center.y>=top.y+top.height);
    for(const section of ['Account','Usage','Storage','Billing','Password','General','Appearance','Notifications','Voice','Personalization','Plugins','Connections','Automations','Triggers','Chat','Space','Meetings','Calendar','Messages','Mail','SMS']){
      await show(section);
      const panel=dialog.locator('.settings-panels > [role=tabpanel]:visible');
      assert.equal(await panel.count(),1);
      assert.ok(await panel.evaluate(n=>n.scrollWidth<=n.clientWidth+1),section);
    }
    await show('Appearance');
    await click('Light');assert.equal(await page.locator('html').getAttribute('data-theme'),'light');
    await click('Dark');
    assert.equal(await dialog.getByLabel('Theme',{exact:true}).inputValue(),'Default');
    await dialog.getByLabel('Theme',{exact:true}).selectOption('Ocean');
    await dialog.locator('#settings-appearance .pref-advanced summary').click();
    for(const [label,size] of [['UI',16],['Content',17],['Code',13]]){
      const input=dialog.getByLabel(label+' font size',{exact:true});
      await input.fill(String(size));await input.blur();
    }
    await show('Notifications');
    await dialog.getByLabel('Upcoming events from Scout',{exact:true}).selectOption('In app');
    await page.evaluate(()=>briqPreferences.notify('responses','Local reply ready'));
    assert.equal(await page.locator('.pref-toast').count(),0);
    await click('Send test notification');
    await page.locator('.pref-toast').getByRole('button').click();
    assert.equal(await dialog.getByLabel('New tab shortcuts').count(),0);
    await show('Automations');await click('New reminder');
    await dialog.getByLabel('Reminder',{exact:true}).fill('Test reminder');
    await dialog.getByLabel('Trigger',{exact:true}).selectOption('When Briq opens');
    await click('Save reminder');await show('Triggers');await click('Pause');await click('Resume');
    await page.locator('.preview-rail [data-group=Home]').click();
    await dialog.waitFor({state:'hidden'});
    await open('Profile');await click('Edit profile');
    await dialog.locator('#settings-display-name').fill('Local tester');
    await click('Save profile');await click('View profile');
    await dialog.getByRole('heading',{name:'Local tester'}).waitFor();
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('.pref-toast').waitFor();
    assert.equal(await page.evaluate(()=>briqPreferences.get('alerts').responses),'In app');
    assert.deepEqual(await page.evaluate(()=>['ui','content','code'].map(k=>briqPreferences.get(k+'Size'))),[16,17,13]);
    assert.ok(await page.locator('html').evaluate(n=>n.style.getPropertyValue('--bg')==='#081522'));
    await open('Settings');await show('Triggers');await click('Remove');
    assert.equal(await dialog.getByText('Test reminder').count(),0);
    await show('Appearance');
    await page.setViewportSize({width:390,height:844});
    await page.waitForTimeout(400);
    assert.ok(await dialog.locator('.settings-panels').evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    if(process.env.PREF_SHOT)await page.screenshot({path:process.env.PREF_SHOT});
    assert.deepEqual(errors,[]);
    console.log('Settings navigation, layout, theme, reminders, profile and persistence passed.');
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});

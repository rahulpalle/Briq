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
    const context=await browser.newContext({viewport:{width:1440,height:920}});
    const page=await context.newPage();
    page.setDefaultTimeout(5000);
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await context.route('https://**/*',r=>r.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new');
    const dialog=page.locator('#settings-dialog');
    async function open(name){
      await page.locator('#sidebar-profile').click();
      await page.getByRole('button',{name,exact:true}).first().click();
      await dialog.waitFor();
    }
    const show=name=>page.locator('.settings-tabs').getByRole('tab',{name,exact:true}).click();
    const click=name=>dialog.getByRole('button',{name,exact:true}).click();
    await open('Settings');
    await show('Appearance');
    const panel=dialog.locator('#settings-appearance');
    const field=name=>panel.getByLabel(name,{exact:true});
    await panel.locator('summary').click();
    const font=field('Interface font');
    const choices=await font.locator('option').allTextContents();
    assert.ok(choices.length>=21);
    for(const name of choices.slice(4)){
      await font.selectOption(name);
      assert.ok(await page.evaluate(async name=>{
        const faces=await document.fonts.load('14px "Briq '+name+'"');
        return faces.length>0 && ['body','#sidebar-profile','.global-tab-bar','#settings-appearance select'].every(
          selector=>getComputedStyle(document.querySelector(selector)).fontFamily.includes(name));
      },name),name);
    }
    const secondary=await page.context().newPage();
    await secondary.goto(new URL('/privacy.html',page.url()).href);
    const token=(name,target=page)=>target.evaluate(name=>getComputedStyle(document.documentElement).getPropertyValue('--'+name).trim(),name);
    assert.match(await token('briq-font',secondary),/Fira Code/);
    const theme=field('Theme');
    for(const mode of ['Light','Dark']){
      await click(mode);
      const defaults=await token('bg');
      const presets=await theme.locator('option').allTextContents();
      const colors=new Set();
      for(const preset of presets.slice(1,-1)){
        await theme.selectOption(preset);
        const bg=await token('bg');
        colors.add(bg);
        assert.notEqual(bg,defaults);
        assert.equal(await token('panel'),bg);
        assert.equal(await token('paper'),bg);
        assert.equal(await token('focus'),await token('accent'));
        await secondary.waitForFunction(bg=>getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()===bg,bg);
      }
      assert.equal(colors.size,presets.length-2);
      await theme.selectOption(mode==='Light'?'Ocean':'Forest');
    }
    await click('System');
    for(const colorScheme of ['light','dark']){
      await page.emulateMedia({colorScheme});
      await page.waitForFunction(mode=>document.documentElement.dataset.theme===mode,colorScheme);
      assert.equal(await theme.inputValue(),colorScheme==='light'?'Ocean':'Forest');
    }
    await field('High contrast mode').selectOption('On');
    assert.equal(await token('muted'),await token('text'));
    await field('Accent').fill('#eeeeee');
    assert.equal(await token('accent-ink'),'#000');
    await field('Accent').fill('#111111');
    assert.equal(await token('accent-ink'),'#fff');
    await page.reload();
    assert.equal(await token('accent'),'#111111');
    await page.locator('#settings-dialog').waitFor();
    if(!(await panel.isVisible()))await show('Appearance');
    await secondary.emulateMedia({colorScheme:'dark'});
    await secondary.goto(new URL('/new/Doc',page.url()).href);
    await secondary.locator('.office-frame:not([data-opening])').waitFor({timeout:90000});
    const ribbon=secondary.frameLocator('.office-frame').locator('#ribbon');
    await ribbon.waitFor();
    assert.match(await ribbon.evaluate(el=>getComputedStyle(el).fontFamily),/Fira Code/);
    assert.equal(await ribbon.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(12, 25, 20)');
    await click('Reset appearance');
    await ribbon.evaluate(el=>new Promise((resolve,reject)=>{
      setTimeout(()=>reject(Error('Reset did not reach the editor')),5000);
      const check=()=>getComputedStyle(el).backgroundColor==='rgb(0, 0, 0)'?resolve():requestAnimationFrame(check);
      check();
    }));
    assert.equal(await token('briq-font'),'');
    assert.equal(await token('bg'),'#000');
    assert.deepEqual(errors,[]);
    console.log('Appearance passed including fonts, both palettes, system mode, persistence and reset.');
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(error=>{console.error(error);process.exitCode=1});

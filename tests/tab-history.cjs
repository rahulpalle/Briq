const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium} = require('playwright');

async function verify(browser, base, mode) {
  const page = await browser.newPage({colorScheme:mode, viewport:{width:1280,height:840}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  await page.route('https://**/*', route => route.abort());
  const rail = name => page.locator('.preview-rail [data-group="'+name+'"]').first().click();
  const back = page.locator('.home-tab-navigation button:first-child');
  const forward = page.locator('.home-tab-navigation button:last-child');
  const route = async path => {
    await page.waitForFunction(path=>location.pathname===path || location.pathname.startsWith(path+'/'),path);
    await page.waitForFunction(() => !!document.querySelector('[data-workspace-selected]'));
  };
  await page.addInitScript(value=>window===top && localStorage.setItem('synchronous.theme',value),mode);
  await page.goto(base+'/chat/new');
  assert.equal(await page.locator('html').getAttribute('data-theme'),mode);
  assert.equal(await page.locator('.briq-logo svg').first().evaluate(x=>getComputedStyle(x).color),
    mode==='dark' ? 'rgb(255, 255, 255)' : 'rgb(0, 0, 0)');
  await rail('Calendar');
  await route('/calendar');
  await rail('Mail');
  await route('/mail');
  await back.click();
  await route('/calendar');
  await forward.click();
  await route('/mail');
  await page.locator('#assistant-new').click();
  await route('/browser');
  const settings=page.locator('#settings-dialog');
  async function checkSettings(path){
    await page.locator('#sidebar-profile').click();
    await page.getByRole('button',{name:'Settings',exact:true}).first().click();
    await settings.waitFor();
    await route('/settings');
    const length=await page.evaluate(()=>history.length);
    await page.locator('#settings-tab-appearance').click();
    assert.equal(await page.evaluate(()=>history.length),length);
    await back.click();
    await route(path);
    await settings.waitFor({state:'hidden'});
    await forward.click();
    await route('/settings');
    await page.locator('#settings-tab-appearance[aria-selected=true]').waitFor();
    await page.goBack();
    await route(path);
    await page.goForward();
    await route('/settings');
    await settings.waitFor();
    await page.locator('#settings-close').click();
    await route(path);
  }
  await checkSettings('/browser');
  const menu = page.getByRole('button',{name:'Selected tab actions'});
  const action = name => page.locator(':popover-open').getByRole('button',{name,exact:true});
  await menu.click();
  for(const name of ['Rename','Pin','Star','Fork','Copy page link','Share','Archive','Delete','Move','Change location','Split','Close tab']){
    assert.equal(await action(name).count(),1,name);
  }
  await action('Rename').click();
  await page.locator('.workspace-dialog input').fill('Research');
  await page.keyboard.press('Enter');
  await page.locator('.launcher-tab[title="Research"]').waitFor();
  await menu.click();
  await action('Star').click();
  await menu.click();
  assert.equal(await action('Unstar').count(),1);
  await action('Fork').click();
  await page.waitForFunction(()=>document.querySelectorAll('.launcher-tab').length===2 &&
    document.querySelector('iframe.live-tab-body[data-nav-active]')?.contentWindow?.tabNavigationController!==undefined);
  await menu.click();
  assert.equal(await action('Star').count(),1,'Fork has independent state');
  await action('Close tab').click();
  await page.locator('.launcher-tab[title="Research"][aria-current]').waitFor();
  await rail('Meetings');
  await route('/meetings');
  await rail('Calendar');
  await route('/calendar');
  await back.click();
  await route('/meetings');
  await back.click();
  await route('/browser');
  await forward.click();
  await route('/meetings');
  await rail('Mail');
  await route('/mail');
  await page.waitForFunction(()=>document.querySelector('.home-tab-navigation button:last-child').disabled);
  await checkSettings('/mail');
  await page.goto(base+'/settings');
  await settings.waitFor();
  await page.reload();
  await settings.waitFor();
  assert.equal(page.url(),base+'/settings');
  await page.goto(base+'/browser');
  await page.locator('#sidebar-profile').click();
  await page.getByRole('button',{name:'Settings',exact:true}).first().click();
  await route('/settings');
  await page.reload();
  await settings.waitFor();
  await back.click();
  await route('/browser');
  await forward.click();
  await route('/settings');
  await page.goto(base+'/?file=sample-6');
  const note = page.locator('#editor .note-writing-area');
  await note.fill('Autosave check');
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('synchronous.files')).some(f=>f.id==='sample-6' && f.content==='Autosave check'));
  await page.reload();
  assert.equal(await note.inputValue(),'Autosave check');
  assert.deepEqual(errors,[]);
  await page.close();
  console.log(mode+' tab history, forward branching and logo passed');
}

(async()=>{
  const {createWorkspaceHandler} = await import('../server.mjs');
  const server = createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    for(const mode of ['light','dark']) await verify(browser,'http://127.0.0.1:'+server.address().port,mode);
  } finally {
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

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
  // Only freeze the date. A full clock mock erases the navigation timing
  // entry the app uses to distinguish an actual reload from a fresh visit.
  await page.addInitScript(now=>{
    const RealDate=Date;
    window.Date=class extends RealDate{
      constructor(...args){super(...(args.length?args:[now]));}
      static now(){return now;}
    };
  },Date.parse('2026-12-21T18:00:00Z'));
  const posts=[];
  await page.route('**/api/calendars/status',r=>r.fulfill({json:{google:{connected:true,email:'qa@example.test'}}}));
  await page.route('**/api/calendars/google/events*',r=>{
    if(r.request().method()==='POST')posts.push(r.request().postDataJSON());
    return r.fulfill({json:{ok:true,events:[]}});
  });
  await page.goto(base+'/calendar/timeGridWeek/2026-12-21',{waitUntil:'domcontentloaded'});
  const trigger=page.locator('.global-tab-bar #assistant');
  const chat=page.frameLocator('iframe.live-tab-body[data-side=right]:not([hidden])');
  const prompt=chat.locator('#assistant-prompt');
  await page.locator('.calendar-grid.fc').waitFor();
  await page.evaluate(()=>setWorkspacePreference('assistantModel','local'));
  assert.equal(await trigger.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
  await trigger.click();
  await prompt.waitFor();
  await prompt.evaluate(async()=>{
    await loadAssistantModels();
    setWorkspacePreference('assistantModel','local');
  });
  async function ask(text){
    await prompt.waitFor();
    await prompt.fill(text);
    await prompt.press('Enter');
  }
  await ask('hi');
  await chat.locator('.assistant-assistant').first().waitFor();
  await page.reload({waitUntil:'domcontentloaded'});
  await prompt.waitFor();
  assert.equal(await trigger.getAttribute('aria-expanded'),'true');
  await chat.locator('.assistant-assistant').first().waitFor();
  await ask('add event for today at 4 pm central. invite guest@example.test');
  await chat.locator('.scout-approve').waitFor();
  assert.equal(posts.length,0);
  await chat.locator('.scout-approve').click();
  await chat.locator('.assistant-assistant').filter({hasText:'on Google Calendar'}).waitFor();
  assert.equal(posts.length,1);
  assert.equal(posts[0].start,'2026-12-21T22:00:00.000Z');
  assert.deepEqual(posts[0].guests,['guest@example.test']);
  await ask('hello');
  await chat.locator('.assistant-assistant').nth(2).waitFor();
  if(process.env.SCREENSHOTS)await chat.locator('#assistant-panel').screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-scout.png'});
  await page.route('**/api/calendars/status',r=>r.fulfill({json:{}}));
  await page.reload({waitUntil:'domcontentloaded'});
  await ask('add event for today at 4 pm central. invite guest@example.test');
  await chat.locator('.assistant-assistant').filter({hasText:'Connect Google Calendar'}).waitFor();
  assert.equal(await chat.locator('#assistant-status').textContent(),'');
  assert.equal(posts.length,1);
  if(process.env.SCREENSHOTS)await chat.locator('#assistant-panel').screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-disconnected.png'});
  await trigger.click();
  assert.equal(await trigger.getAttribute('aria-expanded'),'false');
  const hoverColor=async control=>{
    await control.hover();
    return control.evaluate(async el=>{
      await new Promise(resolve=>requestAnimationFrame(resolve));
      await Promise.all(el.getAnimations().map(animation=>animation.finished));
      return getComputedStyle(el).backgroundColor;
    });
  };
  const menu=page.locator('.global-tab-bar button[aria-label="Selected tab actions"]');
  const reference=await hoverColor(menu);
  assert.notEqual(reference,'rgba(0, 0, 0, 0)');
  assert.equal(await hoverColor(trigger),reference);
  await page.mouse.move(0,0);
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.global-tab-bar #assistant')).backgroundColor==='rgba(0, 0, 0, 0)');
  assert.deepEqual(errors,[]);
  console.log(mode,'scout calendar verified');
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
    await verify(browser,base,'light',1780);
    await verify(browser,base,'dark',1780);
  }finally{
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

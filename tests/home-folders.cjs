const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium} = require('playwright');

async function verify(page, base) {
  const failures = [];
  page.on('pageerror', error => failures.push(error.message));
  // Start with a workspace from before folders and projects were unified.
  await page.addInitScript(() => {
    if (window !== window.top || location.protocol !== 'http:') return;
    if (localStorage.getItem('synchronous.files')) return;
    const task = {id:'review', title:'Review copy', status:'To do'};
    const saved = [
      {id:'launch',name:'Launch week',type:'Project',parent:null,tasks:[task],updated:1},
      {id:'assets',name:'Assets',type:'Folder',parent:'launch',updated:1}
    ];
    localStorage.setItem('synchronous.files',JSON.stringify(saved));
  });
  await page.goto(base + '/?view=Project');
  await page.waitForURL(url=>url.pathname==='/folders' || url.searchParams.get('view')==='Folders');
  assert.equal(await page.locator('#nav [data-view="Project"]').count(),0);
  await page.locator('#new').click();
  await page.locator('#new-menu').getByRole('button',{name:'New Scout chat',exact:true}).click();
  const composer = page.locator('main #assistant-prompt');
  await composer.waitFor();
  await page.locator('#assistant-add-icon').click();await page.locator('#assistant-document-context').click();
  await page.getByLabel('Entire workspace',{exact:true}).check();
  await composer.fill('Show my open tasks');
  await composer.press('Enter');
  const link = page.locator('main #assistant-thread').getByRole('button',{name:'Open Launch week'});
  await link.waitFor();
  assert.match(await page.locator('main #assistant-thread').innerText(), /Launch week · Review copy/);
  const threadUrl=page.url();
  await link.click();
  await page.getByRole('navigation',{name:'Folder views'}).getByText('Tasks').click();
  await page.getByRole('button',{name:'Review copy',exact:true}).waitFor();
  const records = await page.evaluate(() => JSON.parse(localStorage.getItem('synchronous.files')));
  assert.equal(records.find(item => item.id==='launch').type,'Folder');
  assert.equal(records.find(item => item.id==='assets').parent,'launch');
  assert.equal(records.find(item => item.id==='launch').tasks[0].id,'review');
  await page.goto(threadUrl);
  await link.waitFor();
  await page.setViewportSize({width:320,height:680});
  await page.waitForFunction(() => {
    const rail = document.querySelector('.preview-rail').getBoundingClientRect();
    const main = document.querySelector('main').getBoundingClientRect();
    return Math.abs(rail.right-main.left)<=1 && document.documentElement.scrollWidth===innerWidth;
  });
  assert.deepEqual(failures,[]);
}

(async () => {
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[]}));
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    await verify(await browser.newPage(), 'http://127.0.0.1:'+server.address().port);
    console.log('Home chat, folder migration, linked tasks and mobile layout passed.');
  } finally {
    try { await browser?.close(); }
    finally { await new Promise(resolve => server.close(resolve)); }
  }
})().catch(error => {console.error(error);process.exitCode=1});

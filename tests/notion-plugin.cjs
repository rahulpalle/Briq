// Exercise Notion OAuth, page import, database import and note copy against a simulated provider.
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium} = require('playwright');
(async () => {
  const {createWorkspaceHandler} = await import('../server.mjs');
  const env = {SYNCHRONOUS_NOTION_CLIENT_ID:'fixture', SYNCHRONOUS_NOTION_CLIENT_SECRET:'fixture'};
  const created = [];
  const upstream = async (target, opts = {}) => {
    const url = new URL(target);
    if (url.pathname === '/v1/oauth/token') {
      const body = JSON.parse(opts.body);
      assert.equal(opts.headers.Authorization, 'Basic ' + Buffer.from('fixture:fixture').toString('base64'));
      assert.equal(opts.headers['Notion-Version'], '2026-12-01');
      assert.equal(body.grant_type, 'authorization_code');
      assert.equal(body.code, 'synthetic');
      assert.match(body.redirect_uri, /\/api\/notion\/callback$/);
      return Response.json({access_token:'notion-fixture', refresh_token:'notion-refresh', workspace_name:'Notion fixture workspace'});
    }
    assert.equal(opts.headers.Authorization, 'Bearer notion-fixture');
    assert.equal(opts.headers['Notion-Version'], '2026-12-01');
    if (url.pathname === '/v1/search') {
      return Response.json({results:[
        {object:'page', id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', url:'https://www.notion.so/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', properties:{title:{type:'title', title:[{plain_text:'Notion fixture'}]}}},
        {object:'data_source', id:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', url:'https://www.notion.so/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', title:[{plain_text:'Notion table'}]}
      ], has_more:false});
    }
    if (url.pathname === '/v1/pages/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa') {
      return Response.json({url:'https://www.notion.so/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', properties:{title:{type:'title', title:[{plain_text:'Notion fixture'}]}}});
    }
    if (url.pathname === '/v1/blocks/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/children') {
      return Response.json({results:[
        {id:'c1', type:'paragraph', paragraph:{rich_text:[{plain_text:'Meeting text'}]}},
        {id:'c2', type:'to_do', to_do:{rich_text:[{plain_text:'Checked task'}], checked:true}}
      ], has_more:false});
    }
    if (url.pathname === '/v1/data_sources/bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/query') {
      return Response.json({results:[{properties:{
        Name:{type:'title', title:[{plain_text:'Launch'}]},
        Status:{type:'select', select:{name:'Open'}}
      }}], has_more:false});
    }
    if (url.pathname === '/v1/pages' && opts.method === 'POST') {
      const dto = JSON.parse(opts.body); created.push(dto);
      assert.equal(dto.parent.page_id, 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');
      assert.equal(dto.properties.title.title[0].text.content, 'Notion fixture');
      assert.match(JSON.stringify(dto.children), /Meeting text/);
      assert.match(JSON.stringify(dto.children), /"checked":true/);
      return Response.json({url:'https://www.notion.so/created'});
    }
    throw Error('Unexpected Notion request ' + url.pathname);
  };
  const server = createServer(createWorkspaceHandler({calendarOptions:{env, upstream}}));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page = await browser.newPage({viewport:{width:1440, height:900}});
    const errors = []; page.on('pageerror', e => errors.push(e.message));
    await page.route('https://**/*', route => route.abort());
    await page.route(/\/api\/notion\/connect(?:\?return=settings)?$/, async route => {
      const initial = await route.fetch({maxRedirects:0});
      const target = new URL(initial.headers().location), params = target.searchParams;
      assert.equal(target.host, 'api.notion.com');
      assert.equal(params.get('owner'), 'user');
      assert.equal(params.get('response_type'), 'code');
      const cb = new URL(params.get('redirect_uri'));
      cb.searchParams.set('state', params.get('state'));
      cb.searchParams.set('code', 'synthetic');
      await route.fulfill({status:302, headers:{Location:cb.href}, body:''});
    });
    await page.goto(url);
    const tab = page.frameLocator('iframe.live-tab-body[data-nav-active]:not([hidden])');
    await tab.locator('.workspace-hub:visible').waitFor();
    await tab.locator('body').evaluate(() => { navigate('Notes'); notionDialog(); });
    await tab.locator('#file-action-dialog button', {hasText:'Connect Notion'}).click();
    await page.locator('#crumb').getByText('Notes', {exact:true}).waitFor({state:'attached'});
    const dialog = page.locator('#file-action-dialog');
    await page.evaluate(() => notionDialog());
    await dialog.locator('button', {hasText:'Notion fixture'}).click();
    await page.waitForFunction(() => files.some(file => file.name === 'Notion fixture' && file.content === 'Meeting text' && file.note?.items?.[0]?.done));
    await page.evaluate(() => notionDialog(files.find(file => file.name === 'Notion fixture')));
    await dialog.locator('button', {hasText:'Notion fixture'}).click();
    await dialog.getByText('Page created in Notion.').waitFor();
    await dialog.locator('button[aria-label="Close"], button[title="Close"]').first().click().catch(async () => page.keyboard.press('Escape'));
    await page.evaluate(() => notionDialog());
    await dialog.locator('button', {hasText:'Notion table · Database'}).click();
    await page.waitForFunction(() => files.some(file => file.name === 'Notion table' && file.type === 'Sheet'), null, {timeout:60000});
    assert.equal(created.length, 1);
    await page.evaluate(() => openPluginDetail(pluginApps.find(app => app.name === 'Notion')));
    await page.locator('.plugin-state').getByText('Connected · Notion fixture workspace').waitFor();
    await page.evaluate(() => openWorkspaceSettings('connections'));
    const settings = page.locator('#settings-dialog');
    await settings.locator('button[aria-label="Disconnect Notion fixture workspace"]').click();
    await settings.locator('button[aria-label="Connect Notion"]').waitFor();
    assert.deepEqual(errors, []);
    console.log('Notion OAuth, page import, checklist copy, database import and disconnect passed with a simulated provider.');
  } finally {
    if (browser) await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(e => {console.error(e); process.exitCode = 1;});

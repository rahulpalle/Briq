const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');

test(async({page,call,type,pane,shot})=>{
  const url=page.url();
  const counts=await page.evaluate(()=>{
    const workflow=scoutLiveWorkflows.create({views:{active:[],displayed:[]}});
    const missed=[];
    for(const app of pluginApps){
      const question='Open the "'+app.name+'" plugin';
      const plan=workflow.plan(scoutLiveWorkflows.normalize(question));
      if(plan?.actions?.[0]?.term!==app.name || plan.actions[0].name!=='Plugins')missed.push(app.name);
    }
    return {missed,apps:pluginApps.length,groups:Object.keys(pluginGroups).length};
  });
  assert.deepEqual(counts.missed,[]);
  console.log('PASS exact plugin routing',counts);
  const connectors=await page.evaluate(async()=>{
    const server=pluginApps.find(app=>pluginServers.isServer(app));
    return Promise.all([server.name,'Evernote','Google Sheets'].map(async query=>
      (await scoutPluginDirectory({operation:'search',query},new AbortController()))[0].connector));
  });
  assert.deepEqual(connectors,['self-hosted server in Briq','Import from Evernote','drive']);
  console.log('PASS server, file import and account directory labels');
  const plugins=pane('Plugins');
  const detail=plugins.locator('#plugin-detail:not([hidden]) #plugin-detail-title');
  const open=async(name,text='Open the '+name+' plugin')=>{
    await type(text);
    await page.waitForFunction(name=>document.querySelector('iframe[data-scout-view="Plugins"]')?.contentDocument?.querySelector('#plugin-detail:not([hidden]) #plugin-detail-title')?.textContent===name,name);
    await plugins.locator('.scout-pane-expand').waitFor();
    assert.equal(await detail.innerText(),name);
    assert.equal(page.url(),url);
  };
  await open('Slack');
  await plugins.locator('.scout-pane-expand').click();
  await plugins.locator('.scout-pane-expand[aria-pressed=true]').waitFor();
  await plugins.locator('.scout-pane-expand').click();
  await plugins.locator('.scout-pane-expand[aria-pressed=false]').waitFor();
  console.log('PASS native plugin detail and restore');
  for(const name of ['Notion','Microsoft Teams','Google Sheets','Airtable','Figma','Stripe','Gmail','GitHub','Discord']){
    await open(name);
  }
  await page.evaluate(()=>synchronousTheme.set('light'));
  await open('Shopify','Open Shopify');
  await shot('catalog');
  await type('Search plugins for GitHub');
  await plugins.locator('#plugin-catalog:not([hidden]) .plugin-entry').filter({hasText:'GitHub'}).first().waitFor();
  await open('Microsoft Excel');
  const count=await plugins.locator('body').evaluate(body=>{
    const w=body.ownerDocument.defaultView;
    const apps=pluginApps;
    for(const app of apps){
      w.renderPluginDetail(app);
      if(body.querySelector('#plugin-detail-title')?.textContent!==app.name)throw Error(app.name);
    }
    return apps.length;
  });
  assert.equal(count,counts.apps);
  assert.equal(page.context().pages().length,1);
  assert.equal(page.url(),url);
  console.log('PASS all '+count+' native plugin detail renderers, no external navigation');
  await call.locator('.end-voice').click();
}).catch(e=>{console.error(e);process.exitCode=1;});

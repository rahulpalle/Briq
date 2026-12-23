const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium} = require('playwright');

async function verify(browser, base, mode) {
  const page = await browser.newPage({colorScheme:mode,reducedMotion:'reduce', viewport:{width:1280,height:840}});
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.setDefaultTimeout(20000);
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

  await page.goto(base+'/browser');
  const settings=page.locator('#settings-dialog');
  async function openSettings(){
    await page.locator('#sidebar-profile').click();
    await page.getByRole('button',{name:'Settings',exact:true}).first().click();
    await route('/settings');
    await page.locator('#settings-tab-appearance').click();
  }
  const check=async path=>{
    try{await route(path)}catch(e){throw Error('Expected '+path+' got '+page.url())}
    if(path==='/settings')await page.locator('#settings-tab-appearance[aria-selected=true]').waitFor();
    else await settings.waitFor({state:'hidden'});
  };
  const step=async (button,path)=>{await button.click();await check(path)};
  await openSettings();
  const appearance=settings.locator('#settings-appearance');
  await appearance.getByLabel('Theme',{exact:true}).selectOption('Ocean');
  await appearance.locator('summary').click();
  await appearance.getByLabel('Interface font').selectOption('Manrope');
  await rail('Mail');
  await check('/mail');
  await step(back,'/settings');
  await step(back,'/browser');
  await step(forward,'/settings');
  await step(forward,'/mail');
  await step(back,'/settings');
  await page.locator('#assistant-new').click({modifiers:['Shift']});
  await check('/browser');
  await rail('Meetings');
  await check('/meetings');
  await rail('Messages');
  await check('/messages');
  await step(back,'/meetings');
  // Both tabs have forward destinations, with Settings open in the background.
  await page.reload();
  await check('/meetings');
  const tabs=page.locator('.launcher-tab');
  await tabs.nth(0).click();
  await check('/settings');
  await step(forward,'/mail');
  await tabs.nth(1).click();
  await check('/meetings');
  await step(forward,'/messages');
  await step(back,'/meetings');
  await step(back,'/browser');
  await tabs.nth(0).click();
  await check('/mail');
  await step(back,'/settings');
  await rail('Calendar');
  await check('/calendar');
  assert(await forward.isDisabled());
  await step(back,'/settings');
  await step(forward,'/calendar');
  console.log('Independent tabs and settings branching passed');
  const routes={Recent:'recent',Starred:'starred',Shared:'space/shared',Folders:'folders',Docs:'docs',Sheets:'sheets',Slides:'slides',Notes:'notes',Forms:'forms',Drawings:'drawings',Charts:'charts',Databases:'databases',Snippets:'snippets',PDFs:'pdfs',Tasks:'tasks',CRM:'crm',Code:'code',Organizations:'organizations',Activity:'activity',Plugins:'plugins',Trash:'trash',Chats:'chats',Email:'mail',Drafts:'mail/drafts',Messages:'messages',Scheduled:'scheduled',Meetings:'meetings',Calendar:'calendar'};
  let previous='/calendar';
  for(const [name,slug] of Object.entries(routes)){
    await openSettings();
    await page.evaluate(name=>window.showTabRoute(name),name);
    await check('/'+slug);
    await step(back,'/settings');
    await step(back,previous);
    await step(forward,'/settings');
    await step(forward,'/'+slug);
    const expected=mode==='light'?'rgb(239, 247, 255)':'rgb(8, 21, 34)';
    for(const frame of [page.mainFrame(),...page.frames().filter(f=>f.parentFrame() && f.url().startsWith(base+'/') && !f.url().includes('/vendor/'))]){
      if(frame!==page.mainFrame() && !(await (await frame.frameElement()).isVisible()))continue;
      await frame.waitForLoadState('domcontentloaded');
      const style=await frame.evaluate(()=>{
        const body=getComputedStyle(document.body);
        return [body.fontFamily,body.backgroundColor];
      });
      assert.match(style[0],/Manrope/,frame.url());
      assert.equal(style[1],expected,frame.url());
    }
    previous='/'+slug;
    console.log(name);
  }
  await openSettings();
  await rail('Home');
  await page.waitForURL(base+'/');
  await step(back,'/settings');
  await forward.click();
  await page.waitForURL(base+'/');
  await page.goto(base+'/chat/new');
  await rail('Mail');
  await check('/mail');
  await openSettings();
  await page.locator('#assistant-new').click({modifiers:['Shift']});
  await check('/browser');
  await rail('Calendar');
  await check('/calendar');
  await page.locator('.home-chat-controls [data-page-current]').click();
  await check('/settings');
  await step(back,'/mail');
  await step(forward,'/settings');
  await rail('Messages');
  await check('/messages');
  await step(back,'/settings');
  await step(back,'/mail');
  for(const start of ['/browser','/messages']){
    await page.goto(base+start);
    await openSettings();
    await rail('Mail');
    await check('/mail');
    await page.goBack();
    await check('/settings');
    await page.goBack();
    await check(start);
    await page.goForward();
    await check('/settings');
    await page.goForward();
    await check('/mail');
  }
  console.log(mode+' native tabs and browser history passed');
  // Navigate out of an editor, then restore it in place. A matching URL
  // alone can hide a second launcher tab with a fresh history.
  const pdf=await page.pdf({pageRanges:'1'});
  const pdfId=await page.evaluate(async bytes=>{
    const blob=new Blob([new Uint8Array(bytes)],{type:'application/pdf'});
    const file=create('PDF','Navigation fixture',{annotations:[]});
    return (await commitOfficeBlob({...file,officeExtension:'pdf'},undefined,blob)).id;
  },Array.from(pdf));
  for(const target of ['sample-3','sample-4','sample-5','sample-6','sample-7',pdfId].map(id=>'/file/'+id)
    .concat(['/new/Chart','/new/Database','/new/Form','/new/Snippet'])){
    await page.goto(base+target);
    await page.locator('#editor').waitFor();
    await openSettings();
    await rail('Messages');
    await check('/messages');
    await step(back,'/settings');
    await step(back,target);
    await page.locator('#editor').waitFor();
    await step(forward,'/settings');
    await step(forward,'/messages');
    console.log(mode,target);
  }
  assert.deepEqual(errors,[]);
  await page.close();
}

(async()=>{
  const {createWorkspaceHandler} = await import('../server.mjs');
  const server = createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    for(const mode of process.argv.length>2 ? process.argv.slice(2) : ['light','dark']){
      const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
      try { await verify(browser,'http://127.0.0.1:'+server.address().port,mode); }
      finally { await browser.close(); }
    }
  } finally {
    server.closeAllConnections();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

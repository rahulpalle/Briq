const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {chromium} = require('playwright');

async function verify(browser,base,mode){
  const page=await browser.newPage({viewport:{width:1110,height:756},colorScheme:mode});
  const errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
  await page.route('https://**/*',r=>r.abort());
  await page.addInitScript(mode=>{if(self===top)localStorage.setItem('synchronous.theme',mode)},mode);
  page.setDefaultTimeout(8000);
  page.setDefaultNavigationTimeout(30000);
  const shot=async name=>{
    if(process.env.SCREENSHOTS)await page.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-'+name+'.png'});
  };
  const byName=(host,name)=>host.getByRole('button',{name,exact:true});
  const panel=page.locator('#rail-flyout');
  const sidebar=page.locator('#contextual-browser');
  const content=page.locator('#local-workspace');
  const tabs=page.locator('.home-chat-controls');
  const side=name=>byName(sidebar,name).click();
  const back=()=>page.locator('.home-tab-navigation button:first-child').click();
  const forward=()=>page.locator('.home-tab-navigation button:last-child').click();
  const rail=group=>page.locator('.preview-rail [data-group="'+group+'"]').click();
  const glyphs={Code:'code',CRM:'people',Organizations:'building'};
  async function check(name,path){
    await page.waitForURL(base+path);
    await sidebar.getByRole('heading',{name,exact:true}).waitFor();
    await tabs.locator('[data-workspace-selected]:visible[title="'+name+'"] .workspace-tab-icon[data-glyph="'+glyphs[name]+'"]').waitFor();
    assert.equal(await page.locator('.preview-rail [data-group="More"]').getAttribute('aria-current'),'page');
    assert.deepEqual(errors,[]);
  }
  async function more(name){
    await rail('More');
    await byName(panel,name).click();
    await page.mouse.move(960,640);
    await check(name,'/'+name.toLowerCase());
  }
  async function submit(host,name,values){
    const dialog=host.locator('#file-action-dialog');
    for(const [key,value] of Object.entries(values))await dialog.getByLabel(key,{exact:true}).fill(value);
    await byName(dialog,name).click();
    await dialog.waitFor({state:'hidden'});
  }
  try{
    await page.goto(base+'/chat/new');
    await rail('More');
    await byName(panel,'CRM').waitFor();
    assert.equal(await byName(panel,'Drawings').count(),0);
    for(const name of ['Activity','Plugins','Trash','Tasks','CRM','Code','Organizations','Simulations','Agents','Skills'])assert.ok(await byName(panel,name).isVisible());
    await shot('more');
    await byName(panel,'Organizations').click();
    await check('Organizations','/organizations');
    await sidebar.locator('summary[aria-label="New"]').click();
    await side('Organization');
    await submit(page,'Create organization',{Name:'Orchard Studio','Company domain':'orchard.example',Notes:'Design and research partner'});
    await page.waitForURL(base+'/organizations/company/*');
    const orgPath=new URL(page.url()).pathname;
    await byName(content,'Add contact').click();
    await submit(page,'Create person',{Name:'Avery Lee',Email:'avery@orchard.example'});
    await byName(content,'Add deal').click();
    await submit(page,'Create deal',{Name:'Website redesign','Deal value':'12000'});
    await content.getByText('Website redesign',{exact:true}).waitFor();
    await page.mouse.move(915,650);
    await shot('organizations');
    await side('Open deals');
    await check('Organizations','/organizations/deals');
    await byName(content,'Orchard Studio').click();
    await content.getByText('Avery Lee',{exact:true}).click();
    await page.waitForURL(base+'/crm/person/*');
    const personPath=new URL(page.url()).pathname;
    await check('CRM',personPath);
    await back();
    await check('Organizations',orgPath);
    await forward();
    await check('CRM',personPath);
    await sidebar.locator('summary[aria-label="New"]').click();
    await side('Person');
    await byName(page.locator('#file-action-dialog'),'Cancel').click();
    await side('Companies');
    await check('CRM','/crm/company');
    await content.getByText('Orchard Studio',{exact:true}).click();
    await byName(content,'Edit company').click();
    await submit(page,'Save changes',{Name:'Orchard Labs'});
    await side('Deals');
    await check('CRM','/crm');
    await content.getByText('Website redesign',{exact:true}).first().click();
    await content.getByLabel('Deal stage').selectOption('Proposal');
    await content.locator('.crm-stage').filter({hasText:'Proposal'}).getByText('Website redesign',{exact:true}).waitFor();
    await page.mouse.move(905,664);
    await shot('crm');
    await more('Organizations');
    await byName(content,'Search organizations').click();
    const orgSearch=content.getByRole('searchbox');
    await orgSearch.fill('no result');
    await content.getByText('No matches').waitFor();
    await orgSearch.fill('Avery');
    await byName(content,'Orchard Labs').waitFor();
    await orgSearch.press('Escape');
    for(const label of ['Members','Roles','Projects','Status','Audit','Teams']){
      await side(label);
      await content.getByRole('heading',{name:label,exact:true}).waitFor();
    }
    await byName(content,'Orchard Labs').click();
    await check('Organizations',orgPath);
    await more('Code');
    await sidebar.locator('summary[aria-label="New"]').click();
    await side('Snippet');
    const frame=page.frameLocator('iframe.live-tab-body[data-nav-active]');
    await frame.getByLabel('File name',{exact:true}).fill('format.js');
    await frame.getByLabel('Snippet text').fill('const format = value => value.trim();');
    await page.keyboard.press('Control+s');
    await page.waitForURL(base+'/file/*');
    const codeTab=tabs.locator('[title="Code"]:visible');
    await codeTab.click();
    await check('Code','/code');
    await byName(content,'format.js').click();
    await page.waitForURL(base+'/code/snippet/*');
    const snippetPath=new URL(page.url()).pathname;
    assert.equal(await content.locator('pre').textContent(),'const format = value => value.trim();');
    await page.mouse.move(920,649);
    await shot('code');
    const downloaded=page.waitForEvent('download');
    await byName(content,'Download').click();
    const download=await downloaded;
    assert.equal(download.suggestedFilename(),'format.js');
    assert.equal(await require('node:fs/promises').readFile(await download.path(),'utf8'),'const format = value => value.trim();');
    await byName(content,'Actions for format.js').click();
    await byName(page.locator('#file-menu'),'Add to Starred').click();
    await side('Starred');
    await check('Code','/code/starred');
    await byName(content,'format.js').waitFor();
    await byName(content,'Search snippets').click();
    await content.getByRole('searchbox').fill('trim');
    await byName(content,'format.js').waitFor();
    await content.getByRole('searchbox').fill('missing');
    await content.getByText('No matches').waitFor();
    await content.getByRole('searchbox').press('Escape');
    await back();
    await check('Code',snippetPath);
    await page.reload();
    await check('Code',snippetPath);
    await forward();
    await check('Code','/code/starred');
    await side('Recents');
    await check('Code','/code/recent');
    await byName(frame.locator('#local-workspace'),'Actions for format.js').click();
    await byName(frame.locator('#file-menu'),'Rename').click();
    await submit(frame,'Rename',{Name:'trim.js'});
    await side('trim.js');
    await check('Code',snippetPath);
    await more('CRM');
    await side('People');
    await check('CRM','/crm/person');
    await page.locator('#assistant-new').click();
    await page.waitForURL(base+'/browser');
    await more('Organizations');
    await side('Orchard Labs');
    await check('Organizations',orgPath);
    await byName(frame.locator('#local-workspace'),'Edit organization').click();
    await submit(frame,'Save changes',{Notes:'Updated from Organizations'});
    await frame.getByText('Updated from Organizations').waitFor();
    await tabs.locator('[title="CRM"]:visible').click();
    await check('CRM','/crm/person');
    await tabs.locator('[title="Organizations"]:visible').click();
    await check('Organizations',orgPath);
    await back();
    await check('Organizations','/organizations');
    await forward();
    await check('Organizations',orgPath);
    await page.reload();
    await check('Organizations',orgPath);
    await tabs.locator('[title="CRM"]:visible').click();
    await check('CRM','/crm/person');
    await rail('Space');
    await sidebar.locator('summary[aria-label="Files"]').click();
    await side('Drawings');
    await page.waitForURL(base+'/drawings');
    assert.deepEqual(errors,[]);
    console.log(mode,'passed');
  }catch(error){
    console.error(page.url(),await sidebar.locator('h2').allTextContents(),await tabs.locator('[data-workspace-selected]').evaluateAll(nodes=>nodes.map(n=>n.outerHTML.slice(0,210))));
    console.log(await page.evaluate(()=>{const doc=document.querySelector('iframe.live-tab-body[data-nav-active]')?.contentDocument;return [doc?.body?.dataset.route,doc?.querySelector('.preview-context h2')?.textContent,doc?.querySelector('#crumb')?.textContent]}));
    await shot('error');
    throw error;
  }finally{await page.close();}
}

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    for(const mode of ['light','dark'])await verify(browser,'http://127.0.0.1:'+server.address().port,mode);
  }finally{await browser?.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});

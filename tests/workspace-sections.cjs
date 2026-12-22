const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

async function verify(browser,base,mode){
  const page=await browser.newPage({viewport:{width:1130,height:810},colorScheme:mode,reducedMotion:'reduce'});
  const errors=[];
  page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
  page.setDefaultTimeout(8500);
  page.setDefaultNavigationTimeout(30000);
  await page.route('https://**/*',route=>route.abort());
  await page.addInitScript(value=>{if(self===top)localStorage.setItem('synchronous.theme',value)},mode);
  const sidebar=page.locator('#contextual-browser');
  let owner=page,content=owner.locator('#local-workspace'),dialog=owner.locator('#file-action-dialog');
  async function reload(){
    await page.reload();
    owner=page.frameLocator('iframe.live-tab-body[data-nav-active]');
    content=owner.locator('#local-workspace');
    dialog=owner.locator('#file-action-dialog');
    await content.waitFor();
  }
  const button=(host,name)=>host.getByRole('button',{name,exact:true});
  const click=name=>button(content,name).click();
  const path=suffix=>page.waitForURL(base+suffix);
  const side=async name=>{
    const row=button(sidebar,name);
    await row.click();
    await row.and(sidebar.locator('[aria-current=page]')).waitFor();
  };
  const snap=async name=>{
    if(!process.env.SCREENSHOTS)return;
    await page.mouse.move(990,730);
    await page.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-'+name+'.png',animations:'disabled'});
  };
  const more=async name=>{
    await page.locator('[data-group="More"]').click();
    await button(page.locator('#rail-flyout'),name).click();
    await path('/'+name.toLowerCase());
    await sidebar.getByRole('heading',{name,exact:true}).waitFor();
  };
  const start=async name=>{
    await sidebar.locator('summary[aria-label="New"]').click();
    await button(sidebar,name).click();
  };
  const submit=async (name,fields={})=>{
    for(const [key,value] of Object.entries(fields))await dialog.getByLabel(key,{exact:true}).fill(value);
    await button(dialog,name).click();
    await dialog.waitFor({state:'hidden'});
  };
  const spacing=()=>sidebar.locator('.sidebar-create-menu').evaluate(el=>{
    const rect=el.getBoundingClientRect(),next=el.nextElementSibling.getBoundingClientRect();
    return [rect.height,next.y-rect.bottom,next.height];
  });
  try{
    await page.goto(base+'/chat/new');
    const home=await spacing();
    for(const app of ['Organizations','CRM','Code','Simulations']){
      await more(app);
      assert.deepEqual(await spacing(),home,app+' spacing');
      if(app==='Organizations'){
        const menu=sidebar.locator('summary[aria-label="New"]');
        await menu.click();
        await button(sidebar,'Organization').waitFor();
        await snap('organization-menu');
        await menu.click();
      }
    }
    assert.equal(await page.locator('[data-workspace-selected]:visible .workspace-tab-icon').first().getAttribute('data-glyph'),'simulation');
    await side('Templates');
    await click('Inventory forecast');
    await submit('Create scenario',{Name:'Weekly inventory',Periods:'4'});
    await click('Pin');await click('Star');
    await side('Pinned');await click('Weekly inventory');
    await side('Starred');await click('Weekly inventory');
    await click('Add to queue');
    await path('/simulations/queue');
    await reload();
    await click('Run queue');
    await path('/simulations/runs/*');
    await content.getByText('460',{exact:true}).first().waitFor();
    await click('View trace');
    await path('/simulations/traces/*');
    assert.equal(await content.locator('tbody tr').count(),5);
    await snap('trace');
    await page.locator('.home-tab-navigation button:first-child').click();
    await path('/simulations/runs/*');
    await page.locator('.home-tab-navigation button:last-child').click();
    await path('/simulations/traces/*');
    await side('Variables');await click('Edit');
    await submit('Save changes',{'Starting value':'200'});
    await side('Parameters');await click('Edit');
    await submit('Save changes',{Periods:'2'});
    await side('Suites');await click('New suite');
    await dialog.getByRole('checkbox',{name:'Weekly inventory'}).check();
    await submit('Create suite',{Name:'Stock check'});
    await click('Run suite');await path('/simulations/runs/*');
    await side('Metrics');
    await content.getByText('180',{exact:true}).first().waitFor();
    await content.getByText('460',{exact:true}).first().waitFor();
    await snap('simulations');
    for(const name of ['Queue','Runs','Scenarios','Traces','Templates'])await side(name);
    await more('CRM');
    assert.equal(await sidebar.getByText('Collections',{exact:true}).count(),0);
    await start('Person');await submit('Create person',{Name:'River Reed',Email:'river@example.test'});
    await start('Call');
    await dialog.getByLabel('Contact',{exact:true}).selectOption({label:'River Reed'});
    await submit('Create call',{Name:'Proposal review',Notes:'Send estimate'});
    await side('Calls');await content.getByText('Proposal review',{exact:true}).first().click();
    await content.getByText('Send estimate',{exact:true}).waitFor();
    await start('List');
    await dialog.getByRole('checkbox',{name:'River Reed'}).check();
    await submit('Create list',{Name:'Customers'});
    await click('River Reed');
    await content.getByText('Proposal review',{exact:true}).waitFor();
    await side('Directory');await click('River Reed');
    await side('Reports');await snap('reports');
    await click('Lists');await path('/crm/list');
    await more('Code');
    await content.evaluate(()=>save([...files,create('Snippet','home.html','<h2>Welcome</h2><script>throw Error("Not allowed")</script>')]));
    await side('Preview');await click('home.html');
    await content.locator('.tool-preview h2').waitFor();
    assert.equal(await content.locator('.tool-preview script').count(),0);
    await click('New issue');await submit('Create issue',{Title:'Review copy'});
    await click('Close issue');await click('Reopen issue');
    await side('Deployments');await click('Create local deployment');await submit('Save deployment');
    await side('Review');await click('home.html');
    await content.getByText('No changes since this deployment.').waitFor();
    await side('Logs');assert.ok(await content.locator('.tool-row').count()>=3);
    await side('Terminal');
    const terminal=content.getByLabel('Command');
    await terminal.fill('ls');await terminal.press('Enter');
    await content.getByRole('log').filter({hasText:'home.html'}).waitFor();
    await terminal.fill('issues');await terminal.press('Enter');
    await content.getByRole('log').filter({hasText:'Review copy'}).waitFor();
    await side('Issues');await click('Review copy');await snap('issues');
    await reload();await click('Close issue');
    assert.deepEqual(errors,[]);
    console.log('PASS',mode,home,'sidebar spacing, CRM calls/lists/reports/directory, Code workflows, simulation inputs, queue, runs, traces, metrics, suites and history.');
  }catch(error){
    console.error(page.url(),await dialog.innerText().catch(()=>''),await content.innerText().then(s=>s.slice(0,400)).catch(()=>''));
    await snap('error');
    throw error;
  }finally{await page.close();}
}
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:'',geminiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try{
    for(const mode of ['light','dark'])await verify(browser,'http://127.0.0.1:'+server.address().port,mode);
  }finally{await browser.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});

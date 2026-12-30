const {createServer}=require('node:http');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({colorScheme:process.env.ORG_THEME||'dark'});
    page.setDefaultTimeout(5000);
    await page.addInitScript(()=>{
      window.briqIdentity={id:'owner',email:'owner@example.org'};
      const rows=[];
      window.briqOrganizations=async(operation,id,input)=>{
        if(operation==='list' && location.pathname.includes('/invitations/')){
          await new Promise(resolve=>{window.finishLoading=resolve;});
          return [{id,name:'Studio',accepted:true,owner:true,members:[],items:[]}];
        }
        if(operation==='create')rows.push({id:crypto.randomUUID(),name:input,accepted:true,owner:true,members:[{email:'owner@example.org',owner:true,accepted:true}]});
        if(operation==='invite')rows.find(item=>item.id===id).members.push({email:input,accepted:false});
        return rows;
      };
    });
    const base='http://127.0.0.1:'+server.address().port+'/organizations';
    for(const width of [390,1280]){
      await page.setViewportSize({width,height:850});
      await page.goto(base+'/invitations/test');
      const loading=page.locator('#local-workspace .org[aria-busy=true]');
      await loading.getByRole('heading',{name:'Invitations'}).waitFor();
      assert.equal((await loading.innerText()).trim(),'Invitations');
      const headerPosition=()=>page.locator('.org > .tool-header').evaluate(header=>[
        header.querySelector('h2').getBoundingClientRect().top,header.getBoundingClientRect().bottom
      ]);
      const before=await headerPosition();
      await page.evaluate(()=>window.finishLoading());
      await loading.waitFor({state:'detached'});
      assert.deepEqual(await headerPosition(),before);
    }
    await page.goto(base);
    const content=page.locator('#local-workspace');
    const dialog=page.locator('dialog.organization-dialog[open]');
    await content.getByText('New organization',{exact:true}).click();
    await dialog.getByPlaceholder('Organization name').fill('Studio');
    await dialog.locator('button[type=submit]').click();
    await content.getByText('Studio',{exact:true}).click();
    await content.getByText('Invite',{exact:true}).click();
    await dialog.getByPlaceholder('Briq account email').fill('member@example.org');
    await dialog.locator('button[type=submit]').click();
    await content.getByText('Pending',{exact:true}).waitFor();
    assert.ok(await content.getByText('member@example.org').isVisible());
  }finally{await browser?.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});

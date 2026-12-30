const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const {projectUrl}=await import('../deploy/auth-project.mjs');
  const account={id:crypto.randomUUID(),email:'test@example.org',user_metadata:{name:'Test </script>'}};
  const original=global.fetch;
  global.fetch=async(url,init)=>{
    if(String(url).startsWith(projectUrl+'/auth/v1/user')){
      assert.equal(new Headers(init.headers).get('authorization'),'Bearer test-token');
      return Response.json(account);
    }
    if(String(url).startsWith(projectUrl))throw Error('Unexpected auth request');
    return original(url,init);
  };
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage();
    page.setDefaultTimeout(6000);
    page.on('pageerror',e=>console.error(e.message));
    await page.route(projectUrl+'/**',route=>{
      const path=new URL(route.request().url()).pathname;
      const json=path.endsWith('/token')?{access_token:'test-token',refresh_token:'test-refresh',expires_in:3600,token_type:'bearer',user:account}:
        path.endsWith('/user')?account:path.endsWith('/briq_organizations')?[]:{};
      return route.fulfill({json});
    });
    await page.goto(base+'/organizations');
    assert.equal(await page.evaluate(()=>window.briqIdentity),undefined);
    await page.locator('#sidebar-profile').click();
    await page.getByRole('button',{name:'Sign in',exact:true}).click();
    await page.fill('input[name=email]',account.email);
    await page.fill('input[name=password]','fake-test-password');
    await page.locator('form button.primary').click();
    await page.waitForURL(base+'/');
    assert.equal(await page.evaluate(()=>window.briqIdentity?.name),account.user_metadata.name);
    await page.goto(base+'/organizations');
    await page.locator('#local-workspace').getByText('New organization',{exact:true}).waitFor();
    await page.goto(base+'/sign-in.html#logout');
    await page.waitForURL(base+'/sign-in.html');
    await page.goto(base+'/');
    assert.equal(await page.evaluate(()=>window.briqIdentity),undefined);
    const response=await fetch(base+'/?code=example&extra=ignored',{redirect:'manual'});
    assert.equal(response.headers.get('location'),'/sign-in.html?code=example');
  }finally{global.fetch=original;await browser?.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1});

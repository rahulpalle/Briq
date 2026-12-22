const {chromium}=require('playwright');
const {createServer}=require('node:http');
const assert=require('node:assert/strict');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'meeting-links-'));
  const server=createServer(createWorkspaceHandler({meetingArchiveDirectory:dir,meetingOrigin:null}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({channel:'chrome',args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
    async function client(){
      const page=await browser.newPage({viewport:{width:1450,height:820}});
      page.setDefaultTimeout(8000);
      page.on('pageerror',e=>console.error(e.message));
      await page.addInitScript(()=>Object.defineProperty(navigator.clipboard,'writeText',{value:async value=>window.copied=value}));
      return page;
    }
    const host=await client();
    await host.goto(origin+'/meetings');
    const tools=host.locator('.call-hub-actions');
    await tools.getByRole('button',{name:'New meeting options'}).click();
    await tools.getByRole('button',{name:'New meeting',exact:true}).click();
    const frame=host.frameLocator('#meeting-call-frame');
    await frame.getByText('Ready to start?').waitFor();
    await frame.locator('#name').fill('Rahul Palle');
    await frame.locator('#public').click();
    await frame.locator('#join-submit').click();
    await frame.locator('#stage').waitFor();
    await frame.locator('#invite').click();
    const link=await frame.locator('body').evaluate(()=>window.copied);
    assert.match(link,/\/join\/[\w-]{22}$/);
    const code=link.split('/').pop();
    const path=origin+'/meetings/'+code;
    assert.equal(host.url(),path);
    const guest=await client();
    await guest.goto(link);
    await guest.getByText('1 participant in the call').waitFor();
    await guest.fill('#name','Alex Morgan');
    await guest.click('#join-submit');
    for(const client of [frame,guest])await client.locator('#people-button[data-count="2"]').waitFor();
    const workspace=await client();
    await workspace.goto(path);
    const lobby=workspace.frameLocator('#meeting-call-frame');
    await lobby.getByText('Ready to join?').waitFor();
    await lobby.getByText('2 participants in the call').waitFor();
    assert.equal(workspace.url(),path);
    await lobby.locator('#name').fill('Taylor Chen');
    await lobby.locator('#name').blur();
    if(process.env.PROOF)for(const theme of ['light','dark']){
      for(const [role,page] of [['host',host],['guest',guest],['workspace',workspace]]){
        await page.evaluate(t=>window.synchronousTheme.set(t),theme);
        const target=role==='guest'?page:page.frameLocator('#meeting-call-frame');
        await target.locator('html[data-theme="'+theme+'"]').waitFor();
        await page.mouse.move(0,0);
        await page.screenshot({path:process.env.PROOF+'/'+role+'-'+theme+'.png'});
      }
    }
    await workspace.locator('#meeting-call-back').click();
    await workspace.waitForURL(origin+'/meetings');
    console.log('Host, public guest, workspace deep link and dashboard return passed');
  }finally{await browser?.close();server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1});

const toggleNotifications=require('./notification-menu.cjs');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium,webkit}=require('playwright');

async function run(){
  const {createBetaHandler}=await import('../beta/server.mjs');
  const {issueInvite}=await import('../beta/database.mjs');
  const dir=await mkdtemp(join(tmpdir(),'workspace-agent-'));
  let handler;
  const server=createServer((req,res)=>handler(req,res));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const beta=createBetaHandler({directory:dir,origin,editorOrigin:'http://localhost:9980',env:{}});
  handler=beta.handler;
  const browser=process.env.WORKSPACE_BROWSER==='webkit'?await webkit.launch():await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const errors=[];
  async function login(email){
    const context=await browser.newContext({viewport:{width:1100,height:800}});const p=await context.newPage();p.setDefaultTimeout(20000);p.on('pageerror',e=>errors.push(e.message));
    await p.goto(origin+'/beta/login#invite='+issueInvite(beta.db,email));await p.getByLabel('Email',{exact:true}).fill(email);
    await p.getByLabel('Password',{exact:true}).fill('fixture-account-password');await p.getByRole('button',{name:'Create beta account'}).click();await p.locator('#nav button').first().waitFor({state:'attached'});return p;
  }
  try{
    const page=await login('agent@example.test');
    await page.goto(origin+'/recent');
    await require('./delegate-scout.cjs')(page);
    const id=await page.evaluate(async()=>{
      openAssistantThread(null);
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantActions','true');
      await sendAssistantMessage('Create project "Launch", then add task "Review budget" to "Launch" assigned to "Mina" due 2030-12-15, then mark "Review budget" done in "Launch"');
      if($('assistant-status').textContent)throw Error($('assistant-status').textContent);
      const source=create('Note','Beta summary','First');
      save([...files,source]);
      await betaFlush();
      openWorkspaceFile(source,false,{nativeFileTab:true});
      Object.defineProperty(document,'hidden',{value:true,configurable:true});
      await sendAssistantMessage('Append "Final" to this note');
      delete document.hidden;
      if($('assistant-status').textContent)throw Error($('assistant-status').textContent);
      await betaFlush();return source.id;
    });
    await page.reload();
    assert.equal(await page.evaluate(()=>scoutAutoApproval()),true);
    const fresh=await page.context().newPage();
    await fresh.goto(origin+'/recent');
    assert.equal(await fresh.evaluate(()=>scoutAutoApproval()),true);
    await fresh.close();
    const result=await page.evaluate(id=>[workspacePreference('assistantContext'),scoutStoredFile(id).content,files.find(f=>f.name==='Launch').tasks[0].status],id);
    assert.deepEqual(result,['workspace','First\nFinal','Done']);
    await toggleNotifications(page);
    assert.equal(await page.locator('#workspace-notifications .scout-notice').count(),0);
    const other=await login('other@example.test');
    assert.equal(await other.evaluate(()=>scoutAutoApproval()),false);
    await toggleNotifications(other);
    assert.equal(await other.locator('#workspace-notifications .scout-notice').count(),0);
    assert.equal(await other.evaluate(id=>!!scoutStoredFile(id),id),false);
    assert.deepEqual(errors,[]);
    console.log('PASS signed-in local beta account task, note edits, reload, preference persistence and account isolation');
  }finally{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));beta.db.close();await rm(dir,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});

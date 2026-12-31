import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {createWorkspaceHandler} from '../server.mjs';
const workspace=createServer(createWorkspaceHandler({calendarOptions:{env:{}}}));
const received=[];
const run=async server=>{
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  return 'http://127.0.0.1:'+server.address().port;
};
const origin=await run(workspace);
const api=createServer((req,res)=>{
  if(req.url!=='/blocked')res.setHeader('Access-Control-Allow-Origin',origin);
  res.setHeader('Access-Control-Allow-Headers','Authorization,X-API-Key');
  res.setHeader('Content-Type','application/json');
  if(req.method==='OPTIONS'){res.writeHead(204);res.end();return;}
  received.push(req);
  if(req.url==='/redirect'){res.writeHead(302,{Location:'/unwanted'});res.end();return;}
  if(req.url==='/html'){res.setHeader('Content-Type','text/html');res.end('<p>Sign in</p>');return;}
  if(req.url==='/private' && req.headers.authorization!=='Bearer fixture-test-token'){
    res.writeHead(401);res.end('{}');return;
  }
  res.end(JSON.stringify({items:[{title:'Sample item',password:'must-not-render'},{name:'Second item'}]}));
});
const host=await run(api);
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined});
  const page=await browser.newPage();
  page.setDefaultTimeout(6000);
  const errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  await page.route('https://**/*',r=>r.abort());
  await page.goto(origin+'/plugins');
  const choose=async name=>{
    await page.locator('.plugin-scope').click();
    await page.locator('[data-plugin-scope="'+name+'"]').click();
  };
  await choose('Self-hosted');
  await page.locator('.plugin-entry').first().waitFor();
  assert.equal(await page.locator('.plugin-entry').count(),670);
  const app='Apache Superset';
  const selectRow=()=>page.locator('.plugin-row').filter({has:page.getByText(app,{exact:true})});
  await selectRow().locator('.plugin-row-action').click();
  const form=page.locator('.plugin-server');
  const url=form.getByLabel('API endpoint');
  const method=form.getByLabel('Authentication');
  const secret=form.getByLabel('Credential');
  const submit=form.locator('button[type=submit]');
  const expectStatus=async text=>form.locator('[role=status]').filter({hasText:text}).waitFor();
  for(const [path,error] of [['/html','JSON API'],['/redirect','Cannot reach'],['/blocked','Cannot reach'],['/private?token=test','external API']]){
    await url.fill(host+path);await submit.click();await expectStatus(error);
  }
  assert.equal(received.some(r=>r.url==='/unwanted'),false);
  await url.fill(host+'/private');
  await method.selectOption('bearer');
  await secret.fill('invalid');await submit.click();await expectStatus('Access denied');
  await secret.fill('fixture-test-token');await submit.click();await expectStatus('2 records');
  assert.equal(await form.locator('li').count(),2);
  assert.ok(!(await form.innerText()).includes('must-not-render'));
  assert.equal(await secret.inputValue(),'');
  const before=received.length;
  const snapshot=await page.evaluate(async name=>{
    const session=meetingSourceSession(),signal=new AbortController().signal;
    const {entries}=await session.discover(signal);
    const entry=entries.find(e=>e.name===name);
    const data=await session.read(entry.key,{},signal);
    await data.verify(signal);
    return {entry,data};
  },app);
  assert.equal(received.length,before+1);
  assert.deepEqual(snapshot.data.tables[0].cells,[['Name'],['Sample item'],['Second item']]);
  assert.doesNotMatch(JSON.stringify(snapshot),/fixture-test-token|must-not-render|127\.0\.0\.1/);
  await submit.click();await expectStatus('2 records');
  assert.equal(received.at(-1).headers.authorization,'Bearer fixture-test-token');
  assert.ok(received.every(r=>!r.headers.cookie && !r.headers.referer && r.method==='GET'));
  assert.ok(!await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('fixture-test-token')));
  await page.keyboard.press('Escape');
  await page.reload();
  await choose('Connected');
  await selectRow().locator('.plugin-row-action').click();
  await page.locator(':popover-open').getByText('Manage server',{exact:true}).click();
  assert.equal(await url.inputValue(),host+'/private');
  await submit.click();await expectStatus('Enter your credential');
  await url.fill(host+'/key');
  await method.selectOption('key');
  await secret.fill('fixture-api-key');
  await submit.click();await expectStatus('2 records');
  assert.equal(received.at(-1).headers['x-api-key'],'fixture-api-key');
  await method.selectOption('basic');
  await form.getByLabel('Username',{exact:true}).fill('test');
  await secret.fill('fixture-password');
  await submit.click();await expectStatus('2 records');
  assert.equal(received.at(-1).headers.authorization,'Basic '+Buffer.from('test:fixture-password').toString('base64'));
  await url.fill(host+'/public');
  await method.selectOption('none');
  await submit.click();await expectStatus('2 records');
  assert.equal(received.at(-1).headers.authorization,undefined);
  await form.getByText('Disconnect',{exact:true}).click();
  assert.equal(await selectRow().count(),0);
  await choose('Self-hosted');
  await selectRow().locator('.plugin-entry').click();
  await page.getByText('Connect your server',{exact:true}).filter({visible:true}).first().click();
  assert.equal(await url.inputValue(),'');
  assert.deepEqual(errors,[]);
  console.log('670 server controls, authenticated reads, validation, refresh, reload, edit and disconnect passed');
}finally{
  await browser?.close();
  for(const server of [workspace,api]){server.closeAllConnections();server.close();}
}

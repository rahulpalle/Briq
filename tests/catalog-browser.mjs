import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {chromium} from 'playwright';
import {createWorkspaceHandler} from '../server.mjs';
const requests=[];
const upstream=async(url,options)=>{
  requests.push([url,options.headers.Authorization]);
  return Response.json({bases:[{name:'Test base'}]});
};
const server=createServer(createWorkspaceHandler({calendarOptions:{env:{},upstream}}));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
let browser;
try{
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const page=await browser.newPage();
  page.setDefaultTimeout(6500);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.abort());
  await page.goto('http://127.0.0.1:'+server.address().port+'/plugins');
  await page.locator('.plugin-scope').click();
  await page.locator('[data-plugin-scope=Integrations]').click();
  await page.locator('.plugin-entry').first().waitFor();
  assert.equal(await page.locator('.plugin-entry').count(),87);
  const row=name=>page.locator('.plugin-row').filter({has:page.getByText(name,{exact:true})}).locator('.plugin-row-action');
  await row('Airtable').click();
  await page.locator('.plugin-credentials input[type=password]').fill('synthetic-value');
  await page.getByRole('button',{name:'Connect Airtable',exact:true}).filter({visible:true}).last().click();
  await page.locator('.account-entry').filter({hasText:'Test base'}).waitFor();
  assert.deepEqual(requests,[['https://api.airtable.com/v0/meta/bases','Bearer synthetic-value']]);
  assert.equal(await page.evaluate(()=>JSON.stringify([localStorage,sessionStorage]).includes('synthetic-value')),false);
  await page.getByRole('button',{name:'Disconnect Airtable'}).click();
  await page.locator('#file-action-dialog').waitFor({state:'hidden'});
  assert.equal(await page.evaluate(async()=>(await accountRequest('airtable','status')).connected),false);
  for(const app of ['Doodle','Microsoft Forms','Adobe Express','Framer','WeTransfer','Evernote']){
    await row(app).click();
    if(app==='Framer')await page.getByText('Import CMS CSV').click();
    await page.locator('#file-action-dialog input[type=file]').waitFor();
    await page.keyboard.press('Escape');
  }
  const notes=await page.evaluate(async()=>{
    const [file]=readEvernoteExport('<en-export><note><title>Sample</title><content><![CDATA[<en-note><div>First</div><en-todo checked="true"/>Task</en-note>]]></content></note></en-export>');
    return [file.name,await file.text()];
  });
  assert.deepEqual(notes,['Sample.txt','First\n[x] Task']);
  await row('Loom').click();
  const link=page.getByPlaceholder('Loom share URL');
  await link.fill('https://example.org/share/abc123456');
  await page.getByText('Load recording').click();
  assert.equal(await page.locator('#file-action-dialog iframe').count(),0);
  await link.fill('https://www.loom.com/share/abc123456?test=1');
  await page.getByText('Load recording').click();
  assert.equal(await page.locator('#file-action-dialog iframe').getAttribute('src'),'https://www.loom.com/embed/abc123456');
  assert.deepEqual(errors,[]);
  console.log('Catalog count, read, disconnect, file tools, ENEX conversion and Loom URL checks passed.');
}finally{
  await browser?.close();
  server.closeAllConnections();
  server.close();
}

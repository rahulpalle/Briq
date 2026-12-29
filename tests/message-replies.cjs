const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {mkdtemp,rm} = require('node:fs/promises');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {randomUUID} = require('node:crypto');
const {chromium} = require('playwright');

(async()=>{
  const {createBetaHandler}=await import('../beta/server.mjs');
  const {issueInvite}=await import('../beta/database.mjs');
  const directory=await mkdtemp(join(tmpdir(),'messages-browser-'));
  let handler,db,browser;
  const server=createServer((req,res)=>handler(req,res));
  try {
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    ({db,handler}=createBetaHandler({directory,origin,editorOrigin:'http://localhost:9980',env:{}}));
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    async function signIn(email){
      const page=await browser.newPage();
      const login=await page.request.post(origin+'/beta/login',{headers:{Origin:origin},form:{
        email,password:randomUUID(),invite:issueInvite(db,email)
      }});
      assert.equal(login.status(),200);
      await page.goto(origin+'/messages');
      page.setDefaultTimeout(12000);
      await page.locator('.messages-toolbar .messages-new').waitFor();
      return page;
    }
    const first='one@example.test',second='two@example.test';
    const alice=await signIn(first),bob=await signIn(second);
    await bob.locator("#sidebar-profile").click();
    await bob.locator(":popover-open button",{hasText:"Settings"}).click();
    await bob.locator("#settings-tab-notifications").click();
    await bob.locator("#settings-notifications select[aria-label=Messages]").selectOption("In app");
    await bob.locator('#settings-tab-messages').click();
    const sharing=bob.getByLabel('Send read receipts',{exact:true});
    const saved=bob.waitForResponse(r=>r.url().includes('/beta/messages?read-receipts') && r.request().method()==='POST');
    await sharing.check();
    assert.ok((await saved).ok());
    await bob.evaluate(()=>window.hideSettingsPage?.() || document.getElementById('settings-dialog')?.close());
    await bob.locator('#settings-dialog').waitFor({state:'hidden'});
    const button=(page,name)=>page.getByRole('button',{name,exact:true});
    await alice.locator('.messages-toolbar .messages-new').click();
    await alice.locator(':popover-open').getByRole('button',{name:'Messages',exact:true}).click();
    await alice.getByRole('textbox',{name:'To',exact:true}).fill(second);
    await alice.getByRole('textbox',{name:'Message',exact:true}).fill('Review slide three?');
    await button(alice,'Send').click();
    await bob.locator('.pref-toast').waitFor();
    await alice.locator('.message-receipt').filter({hasText:'Delivered'}).waitFor({timeout:15000});
    await bob.locator("button:visible").filter({hasText:first}).first().click();
    await alice.locator('.message-receipt').filter({hasText:/^Read · /}).waitFor({timeout:15000});
    await button(bob,'Reply').click();
    await button(bob,'Remove quote').click();
    assert.equal(await bob.locator('.messages-reply-preview').isHidden(),true);
    await button(bob,'Reply').click();
    await bob.getByRole('textbox',{name:'Message',exact:true}).fill('The chart looks good.');
    await button(bob,'Send').click();
    for(const [page,author] of [[alice,'You'],[bob,first]]){
      const response=page.locator('.messages-bubble').filter({hasText:'The chart looks good.'});
      await response.getByText('Review slide three?',{exact:true}).waitFor();
      assert.equal(await response.locator('blockquote strong').textContent(),author);
    }
    await bob.reload();
    assert.equal(await bob.locator('blockquote').first().innerText(),first+'\nReview slide three?');
    console.log('Two signed-in browsers sent, received, quoted and reopened a direct message.');
  } finally {
    await browser?.close();server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));db?.close();
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

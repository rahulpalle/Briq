const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const directory=await mkdtemp(join(tmpdir(),'local-messages-'));
  const server=createServer(createWorkspaceHandler({apiKey:'',models:[],collabDirectory:directory}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const pages=[];
  try{
    async function openSection(page,name){
      const summary=page.locator(`summary[aria-label="${name}"]`);
      if(await summary.count() && !(await summary.evaluate(node=>node.parentElement.open))) await summary.click();
    }
    async function openConversation(page,section,name){
      await openSection(page,section);
      await page.getByRole('button',{name}).first().click();
    }
    async function enter(name){
      const context=await browser.newContext();
      const page=await context.newPage();
      page.setDefaultTimeout(20000);
      pages.push(page);
      page.on('dialog',dialog=>dialog.accept(dialog.defaultValue()==='Design kickoff @sam'?'Design kickoff updated':dialog.defaultValue()));
      await page.addInitScript(value=>{
        localStorage.setItem('synchronous.displayName',value);
        localStorage.setItem('briq.preferences.local',JSON.stringify({handle:value}));
      },name);
      await page.goto(origin+'/messages');
      await page.getByRole('heading',{name:'# general',exact:true}).waitFor();
      return page;
    }
    const alex=await enter('alex');
    const sam=await enter('sam');
    const kim=await enter('kim');
    await alex.locator('.slack-composer').getByLabel('Message',{exact:true}).fill('Hello from Alex');
    await alex.locator('.slack-composer').getByRole('button',{name:'Send',exact:true}).click();
    await alex.getByRole('log').getByText('Hello from Alex').waitFor();
    await sam.getByRole('log').getByText('Hello from Alex').waitFor();
    await sam.getByRole('button',{name:'Reply',exact:true}).click();
    await sam.locator('.slack-thread .slack-composer').getByLabel('Message',{exact:true}).fill('Hello from Sam');
    await sam.locator('.slack-thread .slack-composer').getByRole('button',{name:'Send',exact:true}).click();
    await sam.locator('.slack-thread').getByText('Hello from Sam').waitFor();
    await alex.getByRole('button',{name:/repl(y|ies)/}).waitFor();
    await alex.getByRole('button',{name:'New message',exact:true}).click();
    await alex.getByLabel('Recipient',{exact:true}).fill('sam, kim');
    await alex.getByRole('button',{name:'Open conversation',exact:true}).click();
    await alex.locator('.slack-main .slack-composer').getByLabel('Message',{exact:true}).fill('Group hello');
    await alex.locator('.slack-main .slack-composer').getByRole('button',{name:'Send',exact:true}).click();
    await openConversation(kim,'Direct messages',/alex, sam|sam, alex/);
    await kim.getByRole('log').getByText('Group hello').waitFor();
    await alex.getByRole('button',{name:'React',exact:true}).first().click();
    await alex.getByRole('button',{name:/👍/}).waitFor();
    await alex.getByRole('button',{name:'New channel',exact:true}).click();
    await alex.getByLabel('Channel name',{exact:true}).fill('design');
    await alex.getByLabel('People',{exact:true}).fill('sam');
    await alex.getByRole('button',{name:'Create channel',exact:true}).click();
    await alex.getByRole('heading',{name:'# design'}).waitFor();
    await alex.locator('.slack-main .slack-composer').getByLabel('Message',{exact:true}).fill('Design kickoff @sam');
    await alex.locator('.slack-main .slack-composer').getByRole('button',{name:'Send',exact:true}).click();
    await openConversation(sam,'Channels',/^design/);
    await sam.getByRole('log').getByText('Design kickoff @sam').waitFor();
    await sam.getByRole('button',{name:'Mentions',exact:true}).click();
    await sam.locator('.slack-inbox').getByText('Design kickoff @sam').waitFor();
    await openConversation(alex,'Channels',/^design/);
    await alex.locator('.slack-main').getByRole('button',{name:'Edit',exact:true}).click();
    await alex.locator('.slack-main').getByRole('log').getByText('Design kickoff updated').waitFor();
    await alex.getByRole('searchbox',{name:'Search messages'}).fill('kickoff');
    await alex.locator('.slack-inbox').getByText(/kickoff/).waitFor();
    await openConversation(alex,'Channels',/^design/);
    await alex.getByRole('button',{name:'Members',exact:true}).click();
    await alex.locator('.slack-browse-row').filter({hasText:'sam'}).getByRole('button',{name:'Remove',exact:true}).click();
    await openSection(sam,'Channels');
    await sam.waitForFunction(()=>![...document.querySelectorAll('button[aria-label^="design"]')].some(button=>button.offsetParent));
    await sam.setViewportSize({width:390,height:844});
    await sam.getByRole('searchbox',{name:'Search messages',exact:true}).waitFor();
    async function openMessagesSpace(page,name){
      const menu=page.locator('.preview-context .section-disclosure').first();
      if(!(await menu.evaluate(node=>node.open))) await menu.locator('summary').click();
      await menu.getByRole('button',{name,exact:true}).click();
    }
    await openMessagesSpace(alex,'Personal');
    await alex.getByRole('heading',{name:'# general',exact:true}).waitFor();
    await openSection(alex,'Channels');
    await alex.locator('button[aria-label^="design"]').waitFor({state:'hidden'});
    await openMessagesSpace(alex,'Work');
    await openSection(alex,'Channels');
    await alex.locator('button[aria-label^="design"]').first().waitFor();
    await openMessagesSpace(alex,'New organization');
    await alex.getByLabel('Organization name',{exact:true}).fill('Friday');
    await alex.getByRole('button',{name:'Create organization',exact:true}).click();
    await alex.locator('.preview-context summary[aria-label="Friday"]').waitFor();
    await alex.getByRole('heading',{name:'# general',exact:true}).waitFor();
    console.log('PASS local Slack-like channels, threads, reactions, mentions, search and narrow layout');
  }finally{
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

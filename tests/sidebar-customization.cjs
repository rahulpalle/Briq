const toggleNotifications=require('./notification-menu.cjs');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

async function check(browser,base,mode){
  const page=await browser.newPage({viewport:{width:1150,height:808},colorScheme:mode});
  const errors=[];
  page.on('pageerror',err=>{errors.push(err.message);console.error(err.message)});
  await page.route('https://**/*',r=>r.abort());
  page.setDefaultTimeout(15000);
  page.setDefaultNavigationTimeout(30000);
  const shot=async name=>{
    await page.mouse.move(860,100);
    if(process.env.SCREENSHOTS && ['calendar','meetings','messages','docs'].includes(name))await nav.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-'+name+'-section.png',animations:'disabled'});
    if(process.env.SCREENSHOTS)await page.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-'+name+'.png',animations:'disabled'});
  };
  const rail=page.locator('.preview-rail');
  const button=(parent,name)=>parent.getByRole('button',{name,exact:true});
  const panel=page.locator('#rail-flyout');
  const dialog=page.locator('dialog.sidebar-customizer');
  const nav=page.locator('.preview-context');
  const row=name=>button(nav,name);
  const summary=name=>nav.locator('summary[aria-label="'+name+'"]');
  const railOrder=()=>rail.locator(':is([data-group],#scout-voice-launch):visible').evaluateAll(nodes=>
    nodes.map(node=>node.id==='scout-voice-launch'?'Calls':node.getAttribute('aria-label')));
  const more=()=>button(rail,'More').click();
  const customize=()=>button(panel,'Customize sidebar').click();
  const checkBox=name=>dialog.getByRole('checkbox',{name,exact:true});
  const app=name=>button(rail,name).click();
  const current=async name=>{
    await page.mouse.move(709,320);
    await row(name).and(nav.locator('[aria-current=page]')).waitFor();
    const bg=await row(name).evaluate(el=>getComputedStyle(el).backgroundColor);
    assert.notEqual(bg,'rgba(0, 0, 0, 0)',name);
    return bg;
  };
  try{
    await page.addInitScript(()=>{window.scoutVoiceEnabled=true;});
    await page.goto(base+'/chat/new');
    await page.evaluate(mode=>synchronousTheme.set(mode),mode);
    const primary=['Home','Calls','Chat','Bots','Space','Mail','Messages','Calendar','Meetings'];
    assert.deepEqual(await railOrder(),[...primary,'More']);
    await page.locator('#assistant-add-icon').click();
    const add=page.locator('#assistant-add .assistant-add-menu');
    assert.deepEqual(await add.locator('button').allTextContents(),['Upload','Image','Video','File','Folder','Skill','Plugins']);
    const skillPath=await button(add,'Skill').locator('svg path').getAttribute('d');
    assert.ok(skillPath);
    await shot('chat-add');
    await button(add,'Skill').click();
    await page.locator('#assistant-attach-dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    await more();
    assert.equal(await button(panel,'Skills').locator('svg path').getAttribute('d'),skillPath);
    assert.equal(await button(panel,'Activity').count(),0);
    await shot('more');
    await customize();
    await dialog.waitFor();
    await shot('customize');
    const pages=[...primary,'Tasks','Code','Organizations','CRM','Plugins','Skills','Simulations','Trash'];
    assert.deepEqual(await dialog.locator('.sidebar-app-option label').allTextContents(),pages);
    assert.deepEqual(await dialog.locator('.sidebar-app-option:has(input:checked) label').allTextContents(),primary);
    await checkBox('Calls').uncheck();
    assert(!await rail.locator('#scout-voice-launch').isVisible());
    await checkBox('Calls').check();
    await button(dialog,'Reorder Calls').press('ArrowDown');
    await checkBox('Mail').uncheck();
    await checkBox('CRM').check();
    await checkBox('Organizations').check();
    await checkBox('Home').scrollIntoViewIfNeeded();
    await button(dialog,'Reorder Meetings').dragTo(button(dialog,'Reorder Home'),{targetPosition:{x:10,y:5}});
    await button(dialog,'Reorder CRM').press('ArrowUp');
    await shot('reordered');
    await button(dialog,'Close sidebar customizer').click();
    const order=['Meetings','Home','Chat','Calls','Bots','Space','Messages','Calendar','CRM','Organizations','More'];
    assert.deepEqual(await railOrder(),order);
    await page.reload();
    await rail.waitFor();
    assert.deepEqual(await railOrder(),order);
    await more();
    assert.ok(await button(panel,'Mail').isVisible());
    assert.ok(!await button(panel,'CRM').isVisible());
    await button(panel,'Mail').click();
    await current('Inbox');
    await app('CRM');
    await nav.getByRole('heading',{name:'CRM',exact:true}).waitFor();
    assert.equal(await button(rail,'CRM').getAttribute('aria-current'),'page');
    await app('Space');
    await row('Shared').click();
    const selected=await current('Shared');
    await summary('All files').click();
    assert.ok(await nav.getByRole('checkbox').count());
    await summary('All files').click();
    for(const label of ['Starred','Recents','Library','Shared']){
      await row(label).click();
      assert.equal(await current(label),selected);
      assert.equal(await button(rail,'Space').getAttribute('aria-current'),'page');
    }
    await shot('docs');
    await app('Meetings');
    for(const name of ['Directory','Past','Live','Pinned','Starred','Upcoming']){
      await row(name).click();
      assert.equal(await current(name),selected);
    }
    await shot('meetings');
    await app('Calendar');
    for(const name of ['Scheduled','Events']){
      await row(name).click();
      assert.equal(await current(name),selected);
    }
    await shot('calendar');
    const recipient='team@example.com';
    const room={id:'texts',kind:'direct',members:['me','team'],name:recipient,last:'See you at the design review.',updated:Date.now()};
    const session={user:'me',email:'me@example.com',name:'Me'};
    const responses={bootstrap:{...session,rooms:[room]},session,inbox:{rooms:[room]},directory:{members:[]},channels:{channels:[]}};
    await page.route('**/api/collab?*',route=>{
      const action=new URL(route.request().url()).searchParams.get('action');
      return responses[action]?route.fulfill({json:responses[action]}):route.continue();
    });
    await app('Messages');
    for(const label of ['Channels','Texts','Recents']){
      await row(label).click();
      assert.equal(await current(label),selected);
      assert.equal(await nav.locator('[aria-current=page]').count(),1);
      if(label==='Texts'){
        await page.locator('.message-list-entry').filter({hasText:recipient}).first().waitFor();
        await shot('messages');
      }
    }
    await shot('conversation');
    await app('Chat');
    await summary('Chats').click();
    await page.mouse.move(860,100);
    assert.equal(await summary('Chats').evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    await page.locator('#assistant-new').click({modifiers:['Shift']});
    await page.waitForURL(base+'/chat/new');
    await page.frameLocator('iframe.live-tab-body[data-nav-active]').locator('#assistant-prompt').waitFor();
    await app('Meetings');
    await row('Past').click();
    await current('Past');
    await app('Calendar');
    await row('Scheduled').click();
    await current('Scheduled');
    await app('Space');
    await button(rail,'Space').and(rail.locator('[aria-current=page]')).waitFor();
    await app('Space');
    await row('Shared').click();
    await current('Shared');
    await page.setViewportSize({width:710,height:780});
    await app('Meetings');
    await row('Past').click();
    await current('Past');
    await nav.getByRole('button',{name:'Collapse sidebar'}).click();
    await nav.waitFor({state:'hidden'});
    await button(page,'Open sidebar').click();
    await current('Past');
    await page.setViewportSize({width:1150,height:808});
    await more();
    await customize();
    const choices=dialog.getByRole('checkbox');
    const count=await choices.count();
    for(const input of await choices.all())await input.check();
    await page.keyboard.press('Escape');
    assert.equal((await railOrder()).length,count+1);
    let reference;
    for(const name of pages){
      if(name==='Calls')continue; // The dedicated Calls page is covered in scout-call-page.cjs.
      const trigger=button(rail,name);
      await trigger.hover();
      await panel.getByRole('heading',{name,exact:true}).waitFor();
      if(name==='Bots')await button(panel,'Agents').waitFor();
      const rows=panel.locator('.rail-flyout-body:visible').locator('button:visible,summary:visible');
      assert.ok(await rows.count(),name);
      const style=await panel.evaluate(el=>{
        const panel=getComputedStyle(el),title=getComputedStyle(el.querySelector('h2'));
        return [panel.backgroundColor,panel.borderRadius,title.color,title.fontSize];
      });
      reference ||= style;
      assert.deepEqual(style,reference,name);
      if(process.env.SCREENSHOTS)await panel.screenshot({path:process.env.SCREENSHOTS+'/'+mode+'-hover-'+name+'.png'});
    }
    for(const [name,label] of [['CRM','Companies'],['Simulations','Runs'],['Tasks','Active'],['Code','Starred'],['Organizations','Members'],['Plugins','Connected'],['Trash','Recently deleted'],['Bots','Logs']]){
      await button(rail,name).hover();
      await button(panel,label).click();
      await current(label);
    }
    await button(rail,'Skills').hover();
    await panel.locator('summary[aria-label="New"]').click();
    await button(panel,'Skill').click();
    const active=page.frameLocator('iframe.live-tab-body[data-nav-active]');
    await active.locator('#file-action-dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    for(const name of pages.slice(primary.length)){
      await app(name);
      await button(rail,name).and(rail.locator('[aria-current=page]')).waitFor();
      assert.equal(await rail.locator('[aria-current=page]').count(),1);
    }

    assert.equal(await button(rail,'Skills').locator('svg path').getAttribute('d'),skillPath);
    await app('Skills');
    await page.waitForURL(url=>url.pathname==='/agents/skills');
    await current('Skills');
    await active.locator('#local-workspace .agents-bar').filter({hasText:'All skills'}).waitFor();
    await toggleNotifications(page);
    await page.locator('#workspace-notifications:popover-open').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#sidebar-profile').click();
    await button(page.locator('#rail-detail'),'Settings').click();
    await page.locator('#settings-dialog[open]').waitFor();

    await page.keyboard.press('Escape');
    assert(await page.locator('#settings-dialog[open]').isVisible());
    await app('Meetings');
    await page.locator('#settings-dialog[open]').waitFor({state:'hidden'});
    await current('Directory');
    await more();
    await customize();
    for(const input of await choices.all())await input.uncheck();
    await button(dialog,'Close sidebar customizer').click();
    assert.deepEqual(await railOrder(),['More']);
    await more();
    assert.deepEqual(await panel.locator('button:visible').allTextContents().then(labels=>labels.filter(label=>pages.includes(label)).sort()),[...pages].sort());
    await button(panel,'Home').click();
    await nav.getByRole('heading',{name:'Home',exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log(mode,'passed');
  }catch(error){
    console.error(page.url(),await railOrder(),errors);
    await shot('failure');
    throw error;
  }finally{await page.close()}
}
async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:'',geminiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    for(const mode of ['dark','light'])await check(browser,'http://127.0.0.1:'+server.address().port,mode);
  }finally{await browser?.close();server.closeAllConnections();server.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});

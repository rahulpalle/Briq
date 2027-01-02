const assert = require('node:assert/strict');
const { createServer } = require('node:http');
const { mkdtemp, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const { join } = require('node:path');
const { chromium } = require('playwright');

(async () => {
  const { createWorkspaceHandler } = await import('../server.mjs');
  const directory = await mkdtemp(join(tmpdir(), 'messages-meeting-tabs-'));
  const server = createServer(createWorkspaceHandler({ models: [], meetingOrigin: null, meetingNetworkConfig: {}, meetingArchiveDirectory: directory }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const origin = 'http://127.0.0.1:' + server.address().port;
  let browser;
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream']
    });
    for (const theme of ['dark', 'light']) {
      const page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
      page.setDefaultTimeout(12000);
      page.on('pageerror', error=>console.error(error.message));
      await page.addInitScript(mode => {
        if (window !== top) return;
        // Avoid loading the unrelated Office engine on every navigation.
        if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});
        localStorage.setItem('synchronous.theme', mode);
        window.SpeechRecognition = class {
          start() {
            queueMicrotask(() => {
              this.onresult({ results: [[{ transcript: 'Dictated draft' }]] });
              this.onend();
            });
          }
          abort() { this.onend(); }
        };
      }, theme);
      const now = Date.now();
      const previousDay=new Date(now);
      previousDay.setDate(previousDay.getDate()-1);
      const previousLabel=previousDay.toLocaleDateString('en-US',{month:'short',day:'numeric'});
      const lastDecember=new Date(new Date(now).getFullYear()-1,11,26,12).getTime();
      const conversation = { id: 'texts', name: 'Aadi Katyal', kind: 'direct', members: ['rahul', 'aadi'], last: 'See you then!', updated: now };
      const channel = {id:'channel',provider:'slack',name:'design',kind:'channel',members:['rahul','aadi'],last:'Design review at noon',updated:previousDay.getTime(),unread:1,tags:[{name:'Design',color:'#a56eff'}]};
      const group = {id:'group',provider:'Discord.com',name:'Design team',kind:'group',members:['rahul','aadi','sam'],last:'Notes are ready',updated:lastDecember};
      const items = [
        { id: '1', author: 'aadi', message: 'Are we still on for the design review?', sent: now - 60000 - 6*3600000 },
        { id: '2', author: 'rahul', message: 'Yes, I’ll send the updated files before we meet.', sent: now - 60000 },
        { id: '3', author: 'aadi', message: 'See you then!', sent: now }
      ];
      const responses = {
        bootstrap: {user:'rahul',name:'Rahul Palle',email:'rahul@example.test',rooms:[conversation,channel,group]},
        session: { user: 'rahul', name: 'Rahul Palle', email:'rahul@example.test' },
        inbox: { rooms: [conversation, channel, group] },
        directory: { members: [{id:'aadi',name:'Aadi Katyal'}, {id:'rahul',name:'Rahul Palle'}] },
        channels: { channels: [] },
        workspaces: { workspace:'default',workspaces:[{id:'default',kind:'work',name:'Work'},{id:'personal-rahul',kind:'personal',name:'Personal'}] },
        history: { room: conversation, items, since: now }
      };
      await page.route('**/api/collab?*', route => {
        const params = new URL(route.request().url()).searchParams;
        const action = params.get('action');
        if(action==='inbox' && params.get('workspace')==='personal-rahul')
          return route.fulfill({json:{workspace:'personal-rahul',rooms:[]}});
        const data = action==='history' && params.get('room')==='channel'
          ? {room:channel,items,since:now} : responses[action] || {};
        return route.fulfill({json:data});
      });
      await page.goto(origin + '/messages',{waitUntil:'domcontentloaded',timeout:45000});
      const sidebar=page.locator('.preview-context');
      const feed=sidebar.getByRole('button',{name:'Feed',exact:true});
      const toolbar=page.locator('.messages-toolbar');
      const entries=page.locator('.message-list-entry .message-section-row');
      await page.locator('.message-list-entry').getByRole('button',{name:'design',exact:true}).waitFor();
      assert.equal(await feed.getAttribute('aria-current'),'page');
      const readEntry=page.locator('.message-list-entry').filter({has:page.getByRole('button',{name:'Aadi Katyal',exact:true})});
      const unreadEntry=page.locator('.message-list-entry').filter({has:page.getByRole('button',{name:'design',exact:true})});
      await page.mouse.move(20,105);
      assert.equal(await unreadEntry.evaluate(row=>getComputedStyle(row).backgroundColor),'rgba(0, 0, 0, 0)');
      assert.equal(await readEntry.locator('strong').evaluate(label=>getComputedStyle(label).fontWeight),'400');
      assert.equal(await unreadEntry.locator('strong').evaluate(label=>getComputedStyle(label).fontWeight),'500');
      await unreadEntry.hover();
      const hoverColor=await unreadEntry.evaluate(entry=>{
        // Resolve the theme token to the same color format as backgroundColor.
        const probe=document.createElement('span');
        probe.style.backgroundColor='var(--row-hover)';
        entry.append(probe);
        const color=getComputedStyle(probe).backgroundColor;
        probe.remove();
        return color;
      });
      assert.notEqual(hoverColor,'rgba(0, 0, 0, 0)');
      await page.waitForFunction(color=>{
        const entry=document.querySelector('.message-list-entry[data-unread]:hover');
        return entry && getComputedStyle(entry).backgroundColor===color;
      },hoverColor);
      if(process.env.PROOF)await page.screenshot({path:join(process.env.PROOF,'messages-hover-'+theme+'.png'),animations:'disabled'});
      await page.mouse.move(20,105);
      if(process.env.PROOF)await page.screenshot({path:join(process.env.PROOF,'feed-'+theme+'.png'),animations:'disabled'});
      for(const width of [1280, 450, 344]){
        await page.setViewportSize({width,height:820});
        await page.waitForFunction(()=>!document.getAnimations().some(animation=>animation.playState==='running' && animation.effect.getTiming().iterations!==Infinity));
        const inbox=await page.locator('.slack-inbox-pane').boundingBox();
        const conversation=await page.locator('.slack-main').boundingBox();
        const shell=await page.locator('.slack-shell').boundingBox();
        assert(inbox && shell && Math.abs(inbox.width-shell.width)<1, JSON.stringify({inbox,shell}));
        assert.equal(conversation,null);
        const starts=await entries.locator('time').evaluateAll(times=>times.map(time=>{
          const range=document.createRange();
          range.selectNodeContents(time);
          return range.getBoundingClientRect().left;
        }));
        assert.ok(Math.max(...starts)-Math.min(...starts)<1,JSON.stringify({width,starts}));
        for(const entry of await page.locator('.message-list-entry').all()){
          const time=await entry.locator('time').boundingBox();
          const dots=await entry.locator('button.toolbar-more > svg').boundingBox();
          const row=await entry.boundingBox();
          assert(time && dots && row, JSON.stringify({width,time,dots,row}));
          if(width===1280){
            assert(time.x+time.width<=dots.x+1, JSON.stringify({width,time,dots}));
          }else{
            const avatar=await entry.locator('.comm-avatar').boundingBox();
            const name=await entry.locator('strong').boundingBox();
            const preview=await entry.locator('.message-section-row > span:not(.comm-avatar,.message-list-meta)').boundingBox();
            const center=b=>b.y+b.height/2;
            assert(avatar.x+avatar.width<=name.x && name.x===preview.x);
            assert(name.x+name.width<=time.x && preview.x+preview.width<=dots.x);
            assert(Math.abs(center(name)-center(time))<1);
            assert(Math.abs(center(preview)-center(dots))<1);
            assert(Math.abs(center(avatar)-center(row))<1 && center(preview)>center(name));
          }
        }
      }
      await page.setViewportSize({width:1280,height:820});

      assert.equal(await entries.count(),3);
      const channelMeta=entries.filter({hasText:'Design review at noon'}).locator('.message-list-meta');
      const currentTime=await page.evaluate(now=>new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'}).format(now),now);
      assert.equal(await readEntry.locator('time').textContent(),currentTime);
      assert.equal(await channelMeta.textContent(),previousLabel);
      assert.equal(await entries.filter({hasText:'Notes are ready'}).locator('time').textContent(),'Dec 26');
      await channelMeta.getByRole('img',{name:'Design',exact:true}).waitFor();
      const lastLabels=await sidebar.locator('[data-nav-group=Messages] > button').allTextContents();
      assert.deepEqual(lastLabels.slice(-4).map(label=>label.trim()),['Invites','Contacts','Archived','Trash']);
      const sidebarBox=name=>sidebar.getByRole('button',{name,exact:true}).boundingBox();
      const [recents,channels,textsRow,invites,trash]=await Promise.all(
        ['Recents','Channels','Texts','Invites','Trash'].map(sidebarBox));
      assert.equal(channels.y-recents.y-recents.height,invites.y-textsRow.y-textsRow.height);
      if(process.env.PROOF){
        const box=await sidebar.boundingBox();
        await page.screenshot({path:join(process.env.PROOF,'sidebar-'+theme+'.png'),animations:'disabled',
          clip:{x:Math.round(box.x),y:Math.round(box.y),width:Math.round(box.width),height:Math.ceil(trash.y+trash.height-box.y+13)}});
      }
      assert(!lastLabels.includes('Sent') && !lastLabels.includes('Shared'));
      await toolbar.getByRole('button',{name:'Accounts',exact:true}).click();
      const accountOptions=toolbar.getByRole('group',{name:'Accounts',exact:true});
      await accountOptions.getByRole('button',{name:'rahul@example.test',exact:true}).waitFor();
      const choice=name=>accountOptions.getByRole('button',{name,exact:true});
      for(const name of ['Slack','Discord','Microsoft Teams','Google Chat']){
        const image=choice(name).locator('img');
        await image.waitFor();
        assert.ok(await image.evaluate(el=>el.complete && el.naturalWidth>0),name+' logo');
      }
      for(const name of ['Work','Personal','New organization']){
        assert.equal(await accountOptions.getByRole('button',{name,exact:true}).count(),0);
      }
      const addAccount=accountOptions.getByRole('button',{name:'Add messages',exact:true});
      await addAccount.locator('svg').waitFor();
      if(process.env.PROOF)await page.screenshot({path:join(process.env.PROOF,'accounts-'+theme+'.png')});
      if(process.env.PROOF)await accountOptions.screenshot({path:join(process.env.PROOF,'dropdown-'+theme+'.png')});
      const toggleSource=async(name,count)=>{
        await choice(name).click();
        await choice('Close Accounts menu').click();
        await page.waitForFunction(n=>document.querySelectorAll('.message-list-entry .message-section-row').length===n,count);
        await toolbar.getByRole('button',{name:'Accounts',exact:true}).click();
        assert.equal(await choice('Work').count(),0);
      };
      await toggleSource('Slack',1);
      assert.equal(await choice('Slack').getAttribute('aria-pressed'),'true');
      assert.match(await entries.first().innerText(),/Design review at noon/);
      await toggleSource('Discord',2);
      await toggleSource('Slack',1);
      assert.match(await entries.first().innerText(),/Notes are ready/);
      await toggleSource('Discord',3);
      await toggleSource('rahul@example.test',1);
      assert.match(await entries.first().innerText(),/Aadi Katyal/);
      await toggleSource('rahul@example.test',3);
      await addAccount.click();
      await page.getByRole('button',{name:'Manage connections',exact:true}).click();
      await page.locator('#settings-dialog').waitFor();
      await page.locator('#settings-providers').waitFor();
      await page.goto(origin + '/messages',{waitUntil:'domcontentloaded',timeout:45000});
      await sidebar.getByRole('button',{name:'Invites',exact:true}).click();
      await page.getByRole('button',{name:'Invite teammate',exact:true}).waitFor();
      await feed.click();
      assert.equal(await entries.count(),3);
      const rowOptions=page.getByRole('button',{name:'Actions for Aadi Katyal'});
      const move=async label=>{
        await rowOptions.click();
        await page.getByRole('group',{name:'Actions for Aadi Katyal'}).getByRole('button',{name:label,exact:true}).click();
      };
      await move('Archive');
      await rowOptions.waitFor({state:'detached'});
      await sidebar.getByRole('button',{name:'Archived',exact:true}).click();
      await move('Move to Trash');
      await rowOptions.waitFor({state:'detached'});
      await sidebar.getByRole('button',{name:'Trash',exact:true}).click();
      await move('Restore');
      await rowOptions.waitFor({state:'detached'});
      await feed.click();
      await rowOptions.waitFor();
      for(const action of ['Pin','Star']){
        await rowOptions.click();
        await page.getByRole('group',{name:'Actions for Aadi Katyal'}).getByRole('button',{name:action,exact:true}).click();
      }
      await entries.first().getByRole('img',{name:'Pinned',exact:true}).waitFor();
      await entries.first().getByRole('img',{name:'Starred',exact:true}).waitFor();
      for(const [label,roomName] of [['Pinned','Aadi Katyal'],['Starred','Aadi Katyal'],['Recents','Aadi Katyal'],['Groups','Design team']]){
        await sidebar.getByRole('button',{name:label,exact:true}).click();
        const entry=page.locator('.message-list-entry').filter({has:page.getByRole('button',{name:roomName,exact:true})});
        await entry.locator('time').waitFor();
        await entry.getByRole('button',{name:'Actions for '+roomName}).waitFor();
        assert.equal(await entry.locator('.message-section-row').evaluate(el=>getComputedStyle(el).display),'grid');
      }
      const texts = sidebar.getByRole('button', { name: 'Texts', exact: true });
      await texts.click();
      const row = page.locator('.message-list-entry');
      await row.getByRole('button', { name: 'Aadi Katyal', exact: true }).waitFor();
      assert.equal(await row.locator('.message-section-row > svg').count(), 0);
      await row.locator('time').waitFor();
      await row.getByRole('button', { name: 'Actions for Aadi Katyal' }).click();
      const rowMenu=row.getByRole('group',{name:'Actions for Aadi Katyal'});
      for(const name of ['Open conversation','Call','Show in Contacts','Block','Video call','Mail','Mute','Edit','Unpin','Unstar','Archive']){
        await rowMenu.getByRole('button',{name,exact:true}).waitFor();
      }
      if (process.env.PROOF) await page.screenshot({ path: join(process.env.PROOF, 'texts-' + theme + '.png') });
      await row.getByRole('button', { name: 'Open conversation' }).click();
      const thread = page.locator('.chat-conversation');
      await thread.locator('.slack-header .comm-avatar').getByText('AK', { exact: true }).waitFor();
      for(const width of [1280,450]){
        await page.setViewportSize({width,height:820});
        await page.waitForFunction(()=>!document.getAnimations().some(animation=>animation.playState==='running' && animation.effect.getTiming().iterations!==Infinity));
        const layout=await thread.locator('.slack-shell').evaluate(shell=>({
          inbox:shell.querySelector('.slack-inbox-pane').getClientRects().length,
          conversation:shell.querySelector('.slack-main').getBoundingClientRect().width,
          shell:shell.getBoundingClientRect().width
        }));
        assert.equal(layout.inbox,0);
        assert(layout.conversation>0 && Math.abs(layout.conversation-layout.shell)<1,JSON.stringify(layout));
        const back=thread.getByRole('button',{name:'Back to conversations'});
        await back.click();
        const restored=row.getByRole('button',{name:'Aadi Katyal',exact:true});
        assert.equal(await restored.evaluate(button=>document.activeElement===button),true);
        await restored.click();
        await thread.locator('.slack-header .comm-avatar').getByText('AK',{exact:true}).waitFor();
      }
      await page.setViewportSize({width:1280,height:820});
      await page.waitForFunction(()=>!document.getAnimations().some(animation=>animation.playState==='running' && animation.effect.getTiming().iterations!==Infinity));
      assert.equal(await thread.locator('.messages-toolbar').isVisible(),false);
      assert.deepEqual(await thread.locator('.message-conversation-shortcuts > button').evaluateAll(buttons=>
        buttons.map(button=>button.getAttribute('aria-label'))),['Call','Find in conversation','Conversation options']);
      const chatDots=await thread.getByRole('button',{name:'Conversation options'}).locator('svg').boundingBox();
      assert(chatDots, 'Conversation options should stay visible beside the open thread');
      const header=thread.locator('.slack-main>.slack-header');
      const composerFrame=thread.locator('.slack-main>.slack-composer');
      const history=thread.locator('.slack-history');
      await history.evaluate(el=>{
        const spacer=document.createElement('div');
        spacer.id='test-overflow';
        spacer.style.height='1400px';
        el.append(spacer);
      });
      const fixedBefore=[(await header.boundingBox()).y,(await composerFrame.boundingBox()).y];
      const scrolled=await history.evaluate(el=>{el.scrollTop=500;return el.scrollTop;});
      assert(scrolled>0);
      assert.deepEqual([(await header.boundingBox()).y,(await composerFrame.boundingBox()).y],fixedBefore);
      await history.evaluate(el=>el.querySelector('#test-overflow').remove());

      const incoming = thread.locator('.slack-message').first();
      const outgoing = thread.locator('.slack-message.own-message');
      assert((await incoming.boundingBox()).x < (await outgoing.boundingBox()).x);
      const [avatar,sender,bubble]=await Promise.all([
        incoming.locator('.comm-avatar').boundingBox(),incoming.locator('.messages-bubble-meta strong').boundingBox(),
        incoming.locator('.slack-message-content').boundingBox()
      ]);
      assert(Math.abs(avatar.y+avatar.height/2-bubble.y-bubble.height/2)<1);
      assert.equal(sender.x,avatar.x);
      assert(sender.y+sender.height<=Math.min(avatar.y,bubble.y));
      assert(bubble.x>avatar.x+avatar.width);
      const messageDots=incoming.locator('.message-options-trigger');
      await page.mouse.move(1,1);
      assert.equal(await messageDots.evaluate(el=>getComputedStyle(el).visibility),'hidden');
      await incoming.hover();
      await messageDots.waitFor();
      const [stampBox,dotsBox]=await Promise.all([incoming.locator('time').boundingBox(),messageDots.boundingBox()]);
      assert(dotsBox.x>=stampBox.x+stampBox.width);
      assert.equal(await messageDots.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
      await messageDots.click();
      for(const name of ['Copy','Save','Delete','Reply','React']){
        await incoming.getByRole('button',{name,exact:true}).waitFor();
      }
      assert(await incoming.getByRole('button',{name:'Delete',exact:true}).isDisabled());
      if(process.env.PROOF)await page.screenshot({path:join(process.env.PROOF,'message-menu-'+theme+'.png')});
      await page.keyboard.press('Escape');
      await thread.getByRole('heading',{name:'Aadi Katyal',exact:true}).click();
      await incoming.hover();
      await messageDots.click();
      const download=page.waitForEvent('download');
      await incoming.getByRole('button',{name:'Save',exact:true}).click();
      assert.equal((await download).suggestedFilename(),'message.txt');
      await incoming.hover();
      await messageDots.click();
      await incoming.getByRole('button',{name:'React',exact:true}).click();
      await incoming.getByRole('button',{name:'👍',exact:true}).waitFor();
      await page.keyboard.press('Escape');
      await thread.getByRole('heading',{name:'Aadi Katyal',exact:true}).click();

      const ownStamp=outgoing.locator('time');
      assert.equal(await ownStamp.evaluate(el=>getComputedStyle(el).visibility),'hidden');
      await outgoing.hover();
      await ownStamp.waitFor();
      if(process.env.PROOF)await page.screenshot({path:join(process.env.PROOF,'own-hover-'+theme+'.png')});
      assert.equal(await thread.getByRole('button',{name:/^(Reply|React|Edit|Delete)$/}).count(),0);
      assert.equal(await thread.locator('.slack-activity-time time').count(),1);
      const incomingStamp=incoming.locator('time');
      assert.equal(await incomingStamp.evaluate(el=>getComputedStyle(el).visibility),'hidden');
      await incoming.hover();
      await incomingStamp.waitFor();
      assert.match(await incomingStamp.textContent(),/\d+:\d{2}/);
      if (process.env.PROOF) await page.screenshot({ path: join(process.env.PROOF, 'thread-' + theme + '.png') });
      const composer = thread.locator('.message-chat-composer');
      const box = composer.getByRole('textbox', { name: 'Message' });
      assert.equal(await composer.evaluate(el => getComputedStyle(el).borderWidth), '1px');
      await box.focus();
      assert.equal(await box.evaluate(el=>getComputedStyle(el).outlineStyle),'none');
      const attach = composer.getByRole('button', { name: 'Attach files', exact: true });
      const emoji = composer.getByRole('button', { name: 'Emoji', exact: true });
      const mic = composer.getByRole('button', { name: 'Dictate message' });
      const positions = await Promise.all([attach.boundingBox(), emoji.boundingBox(), mic.boundingBox()]);
      assert(positions[0].x < positions[1].x && positions[1].x < positions[2].x);
      await emoji.click();
      if (process.env.PROOF) await page.screenshot({ path: join(process.env.PROOF, 'composer-emoji-' + theme + '.png') });
      await composer.getByRole('button', { name: '👍', exact: true }).click();
      assert.equal(await box.inputValue(), '👍');
      await box.fill('');
      await mic.click();
      assert.equal(await box.inputValue(), 'Dictated draft');
      await composer.getByRole('button', { name: 'Send', exact: true }).waitFor();
      await box.fill('');
      const fileChooser = page.waitForEvent('filechooser');
      await attach.click();
      await composer.getByRole('button',{name:'Upload',exact:true}).click();
      await fileChooser;
      await thread.getByRole('button', { name: 'Conversation options' }).click();
      const menu = thread.getByRole('group', { name: 'Conversation options' });
      for (const name of ['Call','Show in Contacts','Block','Video call','Mail','Mute','Edit','Unpin','Unstar','Members','Find']) await menu.getByRole('button', { name, exact: true }).waitFor();
      if (process.env.PROOF) await page.screenshot({ path: join(process.env.PROOF, 'conversation-options-' + theme + '.png') });
      await sidebar.getByRole('button',{name:'Channels',exact:true}).click();
      const channelRow=page.locator('.message-list-entry');
      await channelRow.getByRole('button',{name:'design',exact:true}).waitFor();
      assert.equal(await channelRow.locator('time').textContent(),previousLabel);
      await channelRow.getByRole('button',{name:'Actions for design'}).click();
      if(process.env.PROOF)await page.screenshot({path:join(process.env.PROOF,'channels-'+theme+'.png')});
      await channelRow.getByRole('button',{name:'Open conversation'}).click();
      await thread.getByRole('heading',{name:'# design',exact:true}).waitFor();
      await thread.getByRole('log').getByText('See you then!',{exact:true}).waitFor();
      await thread.locator('.message-chat-composer').waitFor();
      await thread.getByRole('button',{name:'Conversation options'}).click();
      await thread.getByRole('button',{name:'Leave',exact:true}).waitFor();
      if(process.env.PROOF)await page.screenshot({path:join(process.env.PROOF,'channel-thread-'+theme+'.png')});
      if(process.env.MESSAGES_ONLY){
        console.log(theme, 'Messages single view and conversation menus passed');
        await page.close();
        continue;
      }
      await page.addInitScript(()=>{if(window===top)localStorage.setItem('synchronous.displayName','Rahul Palle')});
      await page.goto(origin + '/meetings');
      const tools = page.locator('.call-hub-actions');
      await tools.getByRole('button', { name: 'New meeting options' }).click();
      await tools.getByRole('button', { name: 'New meeting', exact: true }).click();
      const stage = page.locator('#meeting-call-stage');
      const frame = page.frameLocator('#meeting-call-frame');
      await frame.getByText('Ready to start?', { exact: true }).waitFor();
      await frame.locator('#name').waitFor({state:'hidden'});
      assert.equal(await frame.getByText(/participants? in the call/).count(),0);
      await frame.locator('#access-public').click();
      const invalid = await frame.locator('#join').evaluate(form=>Array.from(form.elements).filter(el=>el.validity && !el.validity.valid).map(el=>el.id));
      assert.deepEqual(invalid, []);
      await frame.locator('#join-submit').click();
      await frame.locator('#stage').waitFor().catch(async error => {
        console.error(await frame.locator('#join-status').textContent(), await frame.locator('#status').textContent());
        throw error;
      });
      const owner = page.locator('.global-tab-bar [data-workspace-selected]');
      await owner.waitFor();
      const original = await owner.elementHandle();
      await page.locator('#assistant-new').click({ modifiers: ['Shift'] });
      await stage.waitFor({ state: 'hidden' });
      assert.equal(await stage.getAttribute('hidden'), null);
      if (process.env.PROOF && theme==='dark') await page.screenshot({ path: join(process.env.PROOF, 'meeting-other-tab.png') });
      await original.click();
      await stage.waitFor();
      await frame.locator('#stage').waitFor();
      assert.equal(await frame.locator('#lobby').isVisible(), false);
      if (process.env.PROOF && theme==='dark') await page.screenshot({ path: join(process.env.PROOF, 'meeting-original-tab.png') });
      console.log(theme, 'Texts actions, chat layout, hover timestamp and meeting tab switching passed');
      await page.close();
    }
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
    await rm(directory, { recursive: true, force: true });
  }
})().catch(error => { console.error(error); process.exitCode = 1; });

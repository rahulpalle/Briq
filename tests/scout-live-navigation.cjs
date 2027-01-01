const assert=require('node:assert/strict');
const test=require('./scout-live-workflows.cjs');
test(async({page,call,type,voice,pane,shot,show,shown,verifyHeaders})=>{
  const picker=call.locator('.live-picker');
  const open=async()=>{
    await call.locator('.voice-options').click();
    await call.getByRole('button',{name:'Manage views',exact:true}).click();
    await picker.waitFor();
  };
  const choose=async label=>{
    if(!await picker.isVisible())await open();
    await picker.getByRole('button',{name:label,exact:true}).click();
  };
  const mail=pane('Mail'),messages=pane('Messages');
  const room={id:'launch',kind:'channel',members:['maya','avery'],name:'Launch team',last:'Review is ready',updated:Date.now()};
  await page.route('**/api/collab?*',route=>route.fulfill({json:{user:'maya',workspace:'default',rooms:[room],room,
    messages:[],items:[],people:[],channels:[room],members:[],workspaces:[]}}));
  await show(['Mail','Messages']);
  const email=mail.locator('.mailbox-row').first();
  const message=messages.locator('.message-section-row').first();
  await email.click();
  await mail.locator('.comm-reader-actions h1').waitFor();
  await message.click();
  await messages.locator('.chat-header-back').first().waitFor({state:'attached'});
  await shot('open-threads');
  await choose('Add Tasks');
  await choose('Add Calendar');
  assert.deepEqual(await shown(),['Mail','Messages','Tasks','Calendar']);
  await pane('Calendar').locator('.scout-week').waitFor();
  await shot('thread-grid');
  await open();
  await shot('manage-threads');
  await choose('Back to email list');
  await email.waitFor();
  await email.click();
  await mail.locator('.comm-back').click();
  await email.waitFor();
  await messages.locator('.chat-header-back').first().click();
  await message.waitFor();
  await shot('returned');
  console.log('PASS native email and message back buttons in four-pane grid');
  await email.click();
  await message.click();
  await voice('Go back to conversations');
  await message.waitFor();
  await mail.locator('.comm-reader-actions h1').waitFor();
  await type('Back to inbox');
  await email.waitFor();
  assert.deepEqual(await shown(),['Mail','Messages','Tasks','Calendar']);
  console.log('PASS spoken and typed back preserve siblings');
  await open();
  await shot('manage');
  await choose('Replace a view with Web');
  await choose('Replace Tasks');
  await pane('Web').getByRole('button',{name:'Search the web'}).click();
  assert.equal(await call.locator('footer form input').inputValue(),'Search the web for ');
  await call.locator('footer form input').fill('');
  await call.locator('.voice-key').click();
  await choose('Remove Web');
  await choose('Remove Calendar');
  assert.deepEqual(await shown(),['Mail','Messages']);
  await choose('Remove Mail');
  await choose('Remove Messages');
  assert.deepEqual(await shown(),[]);
  await open();
  await shot('picker');
  const names=await page.evaluate(()=>scoutLiveViews.choices);
  assert.equal(names.length,47);
  assert.equal(await picker.locator('.live-choice svg').count(),names.length);
  for(const name of names)assert.equal(await picker.getByRole('button',{name:'Add '+name,exact:true}).count(),1);
  await picker.getByRole('searchbox').fill('folders');
  assert.equal(await picker.locator('.live-choice:visible').count(),1);
  await picker.getByRole('button',{name:'Close Manage views'}).click();
  for(const group of [['Review','Checklist','Deadlines','Usage'],['Drafts','Scheduled','Companies','Deals'],['Reports','Lists','Directory'],['Web','Watchlist','Dashboard']]){
    for(const name of group)await choose('Add '+name);
    await Promise.all(group.map(name=>pane(name).locator('body.scout-pane main').waitFor()));
    console.log('Opened',await shown());
    await verifyHeaders('dark',group);
    await verifyHeaders('light',group);
    for(const name of group.slice(0,4)){
      if(['Review','Checklist','Deadlines','Usage'].includes(name))
        await pane(name).locator('.hub-content[data-card="'+name+'"]').waitFor();
    }
    await shot(group[0]);
    for(const name of group)await choose('Remove '+name);
  }
  for(const mode of ['Window','Miniplayer']){
    await call.locator('.voice-options').click();
    await call.locator('#voice-views').getByRole('button',{name:mode,exact:true}).click();
    await choose('Add Mail');
    await email.click();
    await mail.locator('.comm-back').waitFor();
    await choose('Add Messages');
    await message.waitFor();
    // Playwright's frame locator checks a translated but unscaled point in
    // the child. Use the actual painted center, including the preview scale.
    const clickInPlayer=async locator=>{
      await locator.waitFor();
      const coords=await locator.evaluate(node=>{
        const frame=window.frameElement,box=frame.getBoundingClientRect(),r=node.getBoundingClientRect();
        const x=r.x+r.width/2,y=r.y+r.height/2;
        if(!node.contains(document.elementFromPoint(x,y)))throw Error('Control is covered');
        return [box.x+x*box.width/frame.offsetWidth,box.y+y*box.height/frame.offsetHeight];
      });
      await page.mouse.click(...coords);
    };
    await clickInPlayer(message);
    await messages.locator('.chat-header-back').first().waitFor();
    await choose('Back to conversations');
    await message.waitFor();
    await clickInPlayer(mail.locator('.comm-back'));
    await email.waitFor();
    await clickInPlayer(message);
    await clickInPlayer(messages.locator('.chat-header-back').first());
    await message.waitFor();
    await shot('navigation-'+mode);
    await choose('Remove Mail');
    await choose('Remove Messages');
    assert.deepEqual(await shown(),[]);
  }
  console.log('PASS picker adds, removes and returns from threads in fullscreen, window and miniplayer');
}).catch(e=>{console.error(e);process.exitCode=1});

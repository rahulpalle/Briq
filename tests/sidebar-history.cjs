const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    for(const colorScheme of ['dark','light']){
      const page=await browser.newPage({colorScheme,viewport:{width:1280,height:840}});
      const errors=[];
      page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
      page.setDefaultTimeout(5000);
      await page.route('https://**/*',r=>r.abort());
      await page.goto(base+'/chat/new');
      await page.evaluate(mode=>{
        window.synchronousTheme.set(mode);
        save([...files,{...create('Chat','Product roadmap',[]),assistantChat:true,id:'roadmap'},
          {...create('Folder','Research'),id:'research'}]);
      },colorScheme);
      const shot=async name=>{if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+colorScheme+'-'+name+'.png'})};
      const menu=page.locator('#file-menu:popover-open');
      const action=name=>menu.getByRole('button',{name,exact:true}).click();
      const record=()=>page.evaluate(()=>files.find(f=>f.id==='roadmap'));
      async function check(root,name){
        const sections=root.locator('.history-disclosure');
        const summary=label=>sections.locator(':scope > summary').filter({hasText:label});
        const chats=summary('Chats');
        const arrow=chats.locator('svg:last-child');
        await chats.waitFor();
        assert.equal(await sections.count(),5);
        assert.equal(await root.locator('details[open]').count(),0);
        await page.mouse.move(600,200);
        assert.equal(await arrow.evaluate(e=>getComputedStyle(e).opacity),'0');
        await shot(name+'-compact');
        for(const label of ['Pinned','Starred','Recents','Folders','Chats']){
          const header=summary(label);
          await header.hover();
          const icon=header.locator('svg:last-child');
          assert.equal(await icon.evaluate(e=>getComputedStyle(e).opacity),'1');
          const text=await header.locator('span').boundingBox(),box=await icon.boundingBox();
          assert.ok(Math.abs(text.y+text.height/2-box.y-box.height/2)<1);
          await header.click();
          if(label==='Folders'){
            const folder=root.locator('.file-actions[data-id=research]:visible');
            await folder.hover();
            await folder.click();
            await action('Pin');
            assert.ok(await page.evaluate(()=>files.find(f=>f.id==='research').tabPinned));
            await summary('Pinned').click();
            const pinned=root.locator('.history-disclosure').first().locator('.file-actions[data-id=research]');
            await pinned.click();
            await action('Unpin');
            await summary('Pinned').click();
            await folder.hover();
            await shot(name+'-folder');
            if(name==='scout'){
              const nested=root.locator('details[data-container=research]');
              await nested.locator('summary').click();
              await nested.getByRole('button',{name:'Resume Product roadmap'}).hover();
              assert.equal(await nested.locator('.file-actions:visible').count(),1);
              await nested.locator('summary').click();
            }
          }
          if(label!=='Chats')await header.click();
        }
        const row=root.locator('.scout-history-row:visible').filter({hasText:'Product roadmap'}).first();

        await row.hover();
        const dots=row.locator('.file-actions');
        assert.equal(await arrow.evaluate(e=>getComputedStyle(e).opacity),'1');
        assert.equal(await dots.evaluate(e=>getComputedStyle(e).opacity),'1');
        const label=await chats.locator('span').boundingBox();
        const x=await row.locator('button').first().evaluate(el=>{
          const range=document.createRange();
          range.selectNodeContents(el.querySelector('.context-item-label')||el);
          return range.getBoundingClientRect().x;
        });
        await shot(name);
        assert.ok(Math.abs(x-label.x)<1,[name,x,label.x].join(' '));
        await dots.click();
        await shot(name+'-actions');
        const box=await menu.boundingBox(),trigger=await dots.boundingBox();
        assert.ok(box.x>=trigger.x+trigger.width || box.x+box.width<=trigger.x);
        await action(name==='home'?'Star':'Unstar');
        assert.equal((await record()).starred,name==='home');
        await dots.click();
        await action(name==='home'?'Pin':'Unpin');
        assert.equal((await record()).tabPinned,name==='home');
        await dots.click();
        if(name==='home'){
          await action('Add to folder');
          await page.locator('#file-action-dialog').getByText('Research',{exact:true}).click();
          assert.equal((await record()).parent,'research');
        }else{
          await action('Move to folder');
          const dialog=page.locator('#file-action-dialog');
          await dialog.locator('select').selectOption('');
          await dialog.getByRole('button',{name:'Move',exact:true}).click();
          assert.equal((await record()).parent,null);
        }
        console.log(colorScheme,name,'passed');
      }
      await check(page.locator('.preview-context [data-nav-group=Home]'),'home');
      await page.getByRole('button',{name:'Search sidebar',exact:true}).click();
      const filter=page.getByLabel('Filter sidebar');
      await filter.fill('Product roadmap');
      assert.ok(await page.locator('.preview-context .file-actions[data-id=roadmap]:visible').count());
      assert.equal(await page.locator('.preview-context .file-actions[data-id=research]:visible').count(),0);
      await filter.press('Escape');
      await page.locator('.preview-rail [data-group=Calendar]').first().click();
      await page.locator('#assistant').click();
      await page.locator('#assistant-history-toggle').click();
      await check(page.locator('#assistant-history-list'),'scout');
      await page.locator('#assistant-history-toggle').click();
      await page.locator('#assistant-history-toggle').click();
      assert.equal(await page.locator('#assistant-history-list details[open]').count(),0);
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser?.close();server.closeAllConnections();server.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

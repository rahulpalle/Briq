const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtempSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const calls=[];
  const dir=mkdtempSync(join(tmpdir(),'agent-runs-'));
  const reply=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',collabDirectory:dir,
    queryModel:async(url,opts)=>{
      calls.push(opts.body);
      return reply('Agent result ready');
    }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try{
    for(const theme of ['light','dark']){
      const page=await browser.newPage({viewport:{width:1360,height:900},colorScheme:theme,reducedMotion:'reduce'});
      const errors=[];
      page.on('pageerror',e=>{console.error(e.message);errors.push(e.message);});
      page.setDefaultTimeout(7000);
      await page.route('https://**/*',route=>route.abort());
      await page.addInitScript(t=>{if(self===top)localStorage.setItem('synchronous.theme',t)},theme);
      const content=page.locator('#local-workspace');
      const btn=(name,root=content)=>root.getByRole('button',{name,exact:true});
      const menu=name=>page.getByRole('menuitem',{name,exact:true}).click();
      const shot=async name=>{
        if(process.env.SCREENSHOTS){
          await page.mouse.move(10,5);
          await page.screenshot({path:process.env.SCREENSHOTS+'/'+theme+'-'+name+'.png',animations:'disabled'});
        }
      };
      const home=async()=>{
        await page.goto(base+'/agents');
        await page.evaluate(()=>loadAssistantModels());
        await content.locator('.agents-entry').first().waitFor();
      };
      await home();
      await btn('General').click();
      assert.equal(await page.getByRole('menuitem',{name:'Archived'}).count(),0);
      await menu('Custom');
      await content.getByText('No custom agents yet',{exact:true}).waitFor();
      assert.equal(await content.getByText('Saved workflows').count(),0);
      await btn('Custom').waitFor();
      await page.reload();
      await btn('General').waitFor();
      const namesList=content.locator('.agents-open strong');
      assert.deepEqual(await namesList.allTextContents(),['Executive assistant','Research analyst','Data analyst','Project manager','Finance analyst','File organizer']);
      const picker=page.getByRole('dialog',{name:'Organize'});
      const boxes=picker.getByRole('checkbox');
      await shot('desktop');
      await page.setViewportSize({width:910,height:860});
      await shot('compact');
      await btn('Organize').click();
      assert.equal(await boxes.count(),12);
      assert.equal(await picker.locator('input:checked').count(),6);
      await shot('customize');
      await boxes.first().uncheck();
      await boxes.last().check();
      await btn('Close',picker).click();
      await page.reload();
      await btn('Run News monitor').waitFor();
      assert.equal(await btn('Executive assistant').count(),0);
      await btn('Organize').click();
      for(const box of await boxes.all())await box.check();
      await page.keyboard.press('Escape');
      const names=await namesList.allTextContents();
      assert.equal(names.length,12);
      assert(!names.includes('Scout'));
      assert.equal(await content.locator('.agents-face').evaluateAll(es=>new Set(es.map(e=>getComputedStyle(e).backgroundColor)).size),12);
      await btn('New').click();
      await menu('Create from template');
      await content.locator('.bot-row').first().waitFor();
      assert.equal(await content.locator('.bot-row').count(),28);
      await shot('templates');
      await btn('All templates').click();
      await menu('Custom');
      await content.getByText('No templates here').waitFor();
      await page.setViewportSize({width:1360,height:900});
      await home();
      const dialog=page.locator('#file-action-dialog');
      const side=name=>btn(name,page.locator('#contextual-browser')).click();
      await btn('Organize').click();
      await shot('edit');
      await btn('Add Executive assistant to Custom',picker).click();
      assert.equal(await dialog.getByLabel('Name',{exact:true}).inputValue(),'Executive assistant');
      assert(await dialog.getByLabel('Recent email').isChecked());
      await dialog.getByLabel('Name',{exact:true}).fill('Team coordinator');
      await btn('Create agent',dialog).click();
      await content.getByRole('heading',{name:'Team coordinator'}).waitFor();
      await side('Agents');
      await btn('Team coordinator').waitFor();
      await shot('custom');
      await btn('Options for Team coordinator').click();
      await menu('Archive');
      await btn('Archive',page.locator('.workspace-dialog')).click();
      await side('Archived');
      await btn('Restore Team coordinator').waitFor();
      await shot('archived');
      await btn('Options for Team coordinator').click();
      await menu('Move to Trash');
      await btn('Move to Trash',page.locator('.workspace-dialog')).click();
      await side('Trash');
      await btn('Restore Team coordinator').waitFor();
      await shot('trash');
      await btn('Restore Team coordinator').click();
      await side('Agents');
      await btn('Team coordinator').waitFor();
      await btn('Custom').click();
      await menu('General');
      await btn('Executive assistant').click();
      await content.getByRole('heading',{name:'Executive assistant'}).waitFor();
      assert.equal(await btn('Delete').count(),0);
      await side('Agents');
      console.log('PASS',theme,'copy, archive, trash, restore, details');
      for(const name of names){
        await home();
        const start=calls.length;
        await btn('Run '+name).click();
        const dialog=page.locator('.workspace-dialog');
        if(['Content creator','Research analyst','News monitor'].includes(name)){
          await dialog.locator('input').fill('Solar panels');
          await btn('OK',dialog).click();
        }
        await btn('Run agent',dialog).click();
        await page.locator('.assistant-assistant').filter({hasText:'Agent result ready'}).waitFor();
        assert(calls.slice(start).some(body=>body.includes(name)),name);
        assert.equal(await page.evaluate(()=>chatAgent(assistantThreadId).name),name);
        console.log('PASS',theme,name);
      }
      await home();
      await shot('runs');
      await page.setViewportSize({width:910,height:860});
      await shot('split');
      await page.setViewportSize({width:390,height:844});
      await shot('mobile');
      assert(await content.locator('.agents-entry').evaluateAll(rows=>rows.every(row=>{
        const bounds=key=>row.querySelector(key).getBoundingClientRect();
        return bounds('small').right<=bounds('.tool-action').left && bounds('.tool-action').right<=bounds('.automation-icon').left+1;
      })));
      assert.equal(await content.locator('time:not(:empty)').count(),12);
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close();server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1});

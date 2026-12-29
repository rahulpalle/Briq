const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    for(const theme of ['light','dark']){
      const page=await browser.newPage({viewport:{width:1050,height:800}});
      page.setDefaultTimeout(5000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.addInitScript(t=>window===top && localStorage.setItem('synchronous.theme',t),theme);
      await page.route('https://**/*',r=>r.abort());
      await page.route('**/api/assistant/models',r=>r.fulfill({json:{models:['test-model']}}));
      let sends=0,context;
      await page.route('**/api/assistant',r=>{
        sends++;
        context=JSON.parse(r.request().postDataJSON().context);
        return r.fulfill({json:{text:'Here is the weekly summary.\n\n| Day | Orders |\n| --- | --- |\n| Monday | 24 |\n| Tuesday | 36 |\n| Wednesday | 42 |\n| Thursday | 39 |\n| Friday | 48 |\n\nFriday had the most orders. Monday had the fewest.'}});
      });
      await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new');
      const input=page.locator('#assistant-prompt');
      await input.fill('Summarize the weekly orders');
      await input.press('Enter');
      await page.getByText(/Friday had the most/).first().waitFor();
      await input.fill('Compare with last week');
      const panel=page.locator('.scout-home-page #assistant-panel');
      const overlay=panel.locator('.scout-drop-overlay');
      const box=await panel.boundingBox();
      const tabs=await page.locator('.workspace-page-header>.global-tab-bar').boundingBox();
      assert.equal(box.y,tabs.y+tabs.height);
      const drag=await page.evaluateHandle(()=>{
        const data=new DataTransfer();
        data.items.add(new File(['sample'],'sample.txt',{type:'text/plain'}));
        return data;
      });
      await panel.dispatchEvent('dragenter',{dataTransfer:drag});
      await overlay.waitFor();
      assert.deepEqual(await overlay.boundingBox(),box);
      const tint=await overlay.evaluate(el=>getComputedStyle(el).backgroundColor);
      const colors=await overlay.evaluate(el=>{
        const pill=getComputedStyle(el.firstElementChild);
        return [pill.backgroundColor,pill.color,pill.borderWidth];
      });
      assert.equal(tint,theme==='light'
        ?'color(srgb 0.929412 0.929412 0.933333 / 0.8)'
        :'color(srgb 0.0784314 0.0784314 0.0784314 / 0.8)');
      assert.deepEqual(colors,theme==='light'
        ?['rgb(240, 240, 241)','rgb(20, 20, 20)','0px']
        :['rgb(32, 32, 32)','rgb(255, 255, 255)','0px']);
      if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/chat-drop-'+theme+'.png',animations:'disabled'});
      await panel.dispatchEvent('dragleave',{dataTransfer:drag});
      await overlay.waitFor({state:'hidden'});
      for(const [i,position] of [{x:4,y:1},{x:box.width/2,y:box.height/2},{x:box.width-5,y:box.height-5}].entries()){
        const name='sample'+i+'.txt';
        await panel.drop({position,files:{name,mimeType:'text/plain',buffer:Buffer.from('test')}});
        await page.getByRole('button',{name:'Remove attachment '+name,exact:true}).waitFor();
        assert.equal(await overlay.isVisible(),false);
      }
      const remove=page.getByRole('button',{name:'Remove attachment sample0.txt'});
      const opacity=()=>remove.evaluate(el=>getComputedStyle(el).opacity);
      await input.hover();
      assert.equal(await opacity(),'0');
      await page.locator('.assistant-context-tab').filter({has:remove}).hover();
      assert.equal(await opacity(),'1');
      await input.hover();
      assert.equal(await opacity(),'0');
      await remove.focus();
      assert.equal(await opacity(),'1');
      await remove.press('Enter');
      await remove.waitFor({state:'detached'});
      assert.equal(await input.inputValue(),'Compare with last week');
      assert.equal(sends,1);
      const names=['weekly-orders','customer-feedback','monthly-sales','inventory-report','returns','forecast'];
      await page.getByRole('button',{name:'Remove attachment sample1.txt'}).click();
      await page.getByRole('button',{name:'Remove attachment sample2.txt'}).click();
      await panel.drop({files:names.map(name=>({name:name+'.txt',mimeType:'text/plain',buffer:Buffer.from(name)}))});
      await page.getByRole('button',{name:'Remove attachment forecast.txt'}).waitFor();
      const row=page.locator('#assistant-attachments');
      assert.ok(await row.evaluate(el=>el.scrollWidth<=el.clientWidth));
      await input.hover();
      const capture=async state=>{
        if(process.env.SHOTS)await page.screenshot({path:process.env.SHOTS+'/'+state+'-'+theme+'.png',animations:'disabled',
        clip:{x:box.x,y:box.y+box.height-220,width:box.width,height:220}});
      };
      await capture('six');
      const close=page.getByRole('button',{name:'Remove attachment customer-feedback.txt'});
      await row.locator('.assistant-context-tab').filter({has:close}).hover();
      await capture('tab');
      await close.hover();
      assert.equal(await close.evaluate(el=>getComputedStyle(el).borderRadius),'50%');
      await capture('close');
      await input.press('Enter');
      await row.waitFor({state:'hidden'});
      await page.waitForFunction(()=>document.querySelectorAll('.assistant-assistant').length>=2);
      assert.equal(sends,2);
      assert.deepEqual(context.attachments.map(a=>a.name),names.map(n=>n+'.txt'));
      assert.deepEqual(errors,[]);
      console.log(theme,tint,box);
      await page.close();
    }
  }finally{await browser?.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1});

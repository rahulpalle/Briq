const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const models=['gpt-6.2-sol','claude-sonnet-5-5','gemini-3.8-flash','gpt-6-luna','claude-opus-5-5'];
  const calls=[],errors=[];
  const clock=Promise.withResolvers();
  let checkClock=false,createChart=false;
  const server=createServer(createWorkspaceHandler({
    models,apiKey:'fixture',anthropicKey:'fixture',geminiKey:'fixture',
    queryModel:async(url,init)=>{
      calls.push({url:String(url),body:JSON.parse(init.body)});
      if(createChart){
        createChart=false;
        const actions=[{action:'write_file',fileType:'Chart',name:'Regional sales',destination:'',
          text:JSON.stringify([['Region','Sales'],['East',32],['West',24]])}];
        return Response.json({output:[{type:'function_call',name:'run_workspace_actions',arguments:JSON.stringify({actions})}]});
      }
      if(checkClock){
        checkClock=false;
        await clock.promise;
        return Response.json({output:[{type:'function_call',name:'get_current_time',arguments:JSON.stringify({zones:['Europe/Paris']})}]});
      }
      const text='Scout test reply '+calls.length;
      return Response.json({
        output:[{content:[{type:'output_text',text}]}],
        content:[{type:'text',text}],candidates:[{content:{parts:[{text}]}}]
      });
    }
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({viewport:{width:1160,height:860},deviceScaleFactor:process.env.SCREENSHOTS?2:1,colorScheme:'dark'});
    page.setDefaultTimeout(7000);
    page.setDefaultNavigationTimeout(30000);
    page.on('pageerror',error=>errors.push(error.message));
    await page.route('https://**/*',r=>r.abort());
    const url='http://127.0.0.1:'+server.address().port+'/chat/new';
    let surface,trigger,choice,options,slider,prompt;
    function useChat(root){
      surface=root;
      trigger=root.locator('#assistant-model-trigger');
      choice=root.locator('#assistant-model-choice');
      options=root.locator('#assistant-model-options button');
      slider=root.locator('#assistant-effort');
      prompt=root.locator('#assistant-prompt');
    }
    useChat(page);
    const label=()=>page.locator('#assistant-effort-label').textContent();
    const checkAuto=async()=>{
      assert.equal(await choice.innerText(),'Auto');
      assert.equal(await trigger.getAttribute('title'),'Model options · Auto');
      assert.equal(await page.locator('#assistant-model-label').textContent(),'Auto');
      assert.ok(await page.locator('#assistant-effort-label').isHidden());
      assert.ok(await page.locator('.scout-effort-track').isHidden());
      assert.ok(await slider.isDisabled());
    };
    const theme=mode=>page.evaluate(mode=>synchronousTheme.set(mode),mode);
    const shot=async name=>{
      if(await slider.isVisible()){
        const track=await slider.evaluate(input=>getComputedStyle(input.parentElement,'::before').backgroundImage);
        const colors=Array.from(track.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g));
        assert.ok(colors.length>=2 && colors.every(([,r,g,b])=>r===g && g===b),track);
      }
      const menu=surface.locator('#assistant-provider-menu');
      if(await menu.isVisible()){
        const options=await menu.boundingBox();
        const panel=await surface.locator('.scout-model-panel').boundingBox();
        assert.ok(Math.abs(options.y+options.height-panel.y)<1);
        assert.equal(await menu.evaluate(node=>getComputedStyle(node).boxShadow),'none');
      }
      if(!process.env.SCREENSHOTS)return;
      await page.mouse.move(0,0);
      await page.screenshot({path:process.env.SCREENSHOTS+'/'+name+'.png',animations:'disabled'});
      if(name.startsWith('dark-') || name.startsWith('light-')){
        const box=await page.locator('.scout-model-stack').boundingBox();
        const clip={x:box.x-20,y:box.y-16,width:box.width+40,height:box.height+21};
        await page.screenshot({path:process.env.SCREENSHOTS+'/'+name+'-detail.png',animations:'disabled',clip});
      }
    };
    const open=async()=>{if(!await choice.isVisible())await trigger.click();await choice.waitFor()};
    const select=async index=>{
      await open();
      if(!await options.first().isVisible())await choice.click();
      await options.nth(index).click();
      await options.first().waitFor({state:'hidden'});
      assert.equal(await choice.isVisible(),true);
      assert.equal(await surface.locator('#settings-model').inputValue(),models[index-1] || ':auto');
      if(index===0)await checkAuto();
      else{
        assert.ok(await surface.locator('#assistant-effort-label').isVisible());
        assert.ok(await slider.isVisible());
      }
    };
    const send=async (index,promptText,expectedEffort)=>{
      const count=calls.length;
      await prompt.fill(promptText);
      await prompt.press('Enter');
      await page.getByText('Scout test reply '+(count+1),{exact:true}).first().waitFor();
      assert.equal(await choice.isVisible(),false);
      assert.equal(calls.length,count+1);
      const {body,url}=calls[count];
      const expected=models[index-1];
      assert.ok(body.model===expected || url.includes(expected),expected);
      if(index===2 || index===3){
        assert.equal(body.reasoning ?? body.output_config,undefined);
        const instructions=body.system ?? body.systemInstruction.parts[0].text;
        assert.match(instructions,expectedEffort==='high'?/Cross-check assumptions/:/shortest reliable approach/);
        assert.equal(body.max_tokens ?? body.generationConfig.maxOutputTokens,expectedEffort==='high'?8192:3500);
      }else assert.equal(body.reasoning?.effort ?? body.output_config?.effort,expectedEffort);
      const tools=(body.tools[0]?.functionDeclarations || body.tools).map(t=>t.name);
      for(const tool of ['run_workspace_actions','inspect_suite'])assert.ok(tools.includes(tool),expected+' '+tool);
    };
    await page.goto(url);
    await options.nth(5).waitFor({state:'attached'});
    assert.equal(await choice.isVisible(),false);
    await theme('dark');
    await open();
    await checkAuto();
    await shot('dark-auto');
    await choice.click();
    assert.equal(await options.count(),6);
    await shot('dark-providers');
    await page.keyboard.press('Escape');
    assert.equal(await choice.isVisible(),true);
    assert.equal(await options.first().isVisible(),false);
    await select(1);
    assert.ok(await slider.isEnabled());
    await shot('dark-medium');
    await slider.click({position:{x:10,y:14}});
    assert.equal(await label(),'Light');
    await shot('dark-light');
    for(const [key,name] of [['Home','Light'],['ArrowRight','Medium'],['End','High']]){
      await slider.press(key);
      assert.equal(await label(),name);
      assert.equal(await slider.getAttribute('aria-valuetext'),name);
    }
    await theme('light');
    await slider.evaluate(el=>el.blur());
    await shot('light-high');
    await choice.click();
    await shot('light-providers');
    await select(0);
    await shot('light-auto');
    await select(1);
    await page.reload();
    await options.nth(5).waitFor({state:'attached'});
    await open();
    assert.equal(await label(),'High');
    await send(1,'Tell me about whiteboards','high');
    for(const index of [2,3,4,5]){
      await select(index);
      assert.ok(await slider.isEnabled());
      const high=index===2;
      await slider.press(high?'End':'Home');
      await send(index,'What is a spreadsheet?',high?'high':'low');
    }
    await select(0);
    // Auto stays on the strongest allowed model and effort, even on short
    // follow-ups. Speed improvements must preserve the selected reasoning.
    await send(1,'Hello','xhigh');
    await send(1,'Compare these options','xhigh');
    await send(1,'Review thoroughly','xhigh');
    // A switch while a tool is running should only affect the next message.
    await select(1);
    await slider.press('End');
    const start=calls.length;
    checkClock=true;
    await prompt.fill('What time is it in Paris?');
    await prompt.press('Enter');
    await page.locator('#assistant-stop').waitFor();
    await select(5);
    await slider.press('Home');
    clock.resolve();
    await page.getByText('Scout test reply '+(start+2),{exact:true}).first().waitFor();
    assert.deepEqual(calls.slice(start).map(({body})=>[body.model,body.reasoning?.effort]),
      [[models[0],'high'],[models[0],'high']]);
    await send(5,'Suggest a book','low');
    await select(0);
    await page.route('**/api/assistant/models',r=>r.fulfill({json:{models:[models[1],models[4]],reasoningLevels:{[models[4]]:['low','medium','high']}}}));
    await page.evaluate(()=>loadAssistantModels());
    await choice.click();
    assert.ok(await options.nth(1).isDisabled());
    assert.ok(await options.nth(2).isEnabled());
    await checkAuto();
    await page.keyboard.press('ArrowDown');
    assert.ok(await options.nth(2).evaluate(el=>el===document.activeElement));
    await page.keyboard.press('Escape');
    await send(5,'Quick question','high');
    await page.setViewportSize({width:390,height:640});
    await open();
    await choice.click();
    const box=await page.locator('.scout-model-stack').boundingBox();
    assert.ok(box.x>=0 && box.x+box.width<=390 && box.y>=0);
    await shot('mobile');
    await page.unroute('**/api/assistant/models');
    await page.setViewportSize({width:1440,height:900});
    await page.goto(new URL('/recent',url).href);
    await page.locator('#assistant').click();
    // The toolbar opens a second, live chat pane. The shell's copy is hidden.
    useChat(page.frameLocator('iframe.live-tab-body[data-side=right]'));
    await prompt.waitFor();
    await options.nth(5).waitFor({state:'attached'});
    await select(1);
    await slider.press('Home');
    await slider.press('ArrowRight');
    await slider.evaluate(el=>el.blur());
    await theme('dark');
    await shot('drawer');
    createChart=true;
    await prompt.fill('Create a chart file named Regional sales with East 32 and West 24');
    await prompt.press('Enter');
    const chartLink=surface.locator('#assistant-thread').getByRole('button',{name:'Open Regional sales'});
    await chartLink.first().waitFor();
    assert.equal(calls.at(-1).body.model,models[0]);
    assert.equal(calls.at(-1).body.reasoning.effort,'medium');
    assert.ok(await prompt.evaluate(()=>files.some(file=>file.type==='Chart' && file.name==='Regional sales' && validChartReport(file.content))));
    await chartLink.first().click();
    await page.frameLocator('iframe.live-tab-body[data-side=left]:not([hidden])').locator('.report-plot svg').first().waitFor()
      .catch(async error=>{await shot('chart-failure');throw error});
    await shot('chart');
    assert.deepEqual(errors,[]);
    console.log('Picker, routing, persistence and suite tools passed for all five models and Auto');
  }finally{
    clock.resolve();
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1});

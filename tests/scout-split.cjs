const {createServer}=require('node:http');
const {chromium}=require('playwright');
const assert=require('node:assert/strict');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const modelRequests=[];
  const server=createServer(createWorkspaceHandler({models:['claude-opus-5-5'],apiKey:'',anthropicKey:'fixture',
    async queryModel(url,request){
      modelRequests.push(JSON.parse(request.body));
      return Response.json({content:[{type:'text',text:'Split test reply'}]});
    }
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    const page=await browser.newPage({viewport:{width:Number(process.env.SPLIT_WIDTH || 1512),height:982}});
    page.setDefaultTimeout(5000);
    await page.addInitScript(()=>{
      window.briqIdentity={id:'owner',email:'owner@example.org'};
      window.briqOrganizations=async()=>[];
    });
    await page.route('https://**/*',route=>route.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/organizations');
    await page.getByText('No organizations yet').waitFor();
    await page.locator('#assistant').click();
    const prompt=page.frameLocator('iframe.live-tab-body[data-side=right]').locator('#assistant-prompt');
    await prompt.click();
    const result=await prompt.evaluate(()=>{
      const scope=assistantScope();
      return [scope.pageLabel,scope.text,assistantScope(null,'page').text,assistantScope(null,'off')];
    });
    assert.match(result[0],/left pane.*Organizations/);
    assert.match(result[1],/No organizations yet/);
    assert.equal(result[2],result[1]);
    assert.equal(result[3],null);
    const sent=page.waitForRequest(request=>request.method()==='POST' && request.postData()?.includes('can you see the split screen'));
    await prompt.fill('can you see the split screen');
    await prompt.press('Enter');
    const context=JSON.parse((await sent).postDataJSON().context);
    assert.match(context.page.name,/left pane.*Organizations/);
    assert.match(context.page.text,/No organizations yet/);
    await page.frameLocator('iframe.live-tab-body[data-side=right]').getByText('Split test reply',{exact:true}).first().waitFor();
    const turn=modelRequests.find(body=>JSON.stringify(body.messages).includes('can you see the split screen'));
    assert.ok(turn,'Expected the model to receive the question');
    assert.match(JSON.stringify(turn),/left pane.*Organizations/);
    assert.match(JSON.stringify(turn),/No organizations yet/);
    await page.evaluate(()=>navigate('Home'));
    await page.locator('#assistant-prompt').waitFor();
    await page.locator('#assistant-thread').evaluate(node=>node.append('Private conversation'));
    assert.equal(await prompt.evaluate(()=>assistantScope().text),'');
  }finally{
    await browser?.close();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

// Exercise the real composer, server, provider timeout handling and history.
// Keep the model deterministic. No requests leave loopback.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdir}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  const question='fastest 20 yc firms to 100marr';
  const lookup='YC companies reaching $100M in annual recurring revenue';
  const tool=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const searches=[],errors=[];
  const first=Promise.withResolvers(),second=Promise.withResolvers(),plain=Promise.withResolvers();
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(_,opts)=>{
    const payload=JSON.parse(opts.body);
    if(typeof payload.input==='string'&&payload.tools?.some(tool=>tool.type==='web_search')){
      searches.push(payload);
      if(searches.length===1){
        await first.promise;
        throw new DOMException('The operation timed out','TimeoutError');
      }
      await second.promise;
      const text='The available evidence does not establish a ranking of all 20 companies.';
      return Response.json({output:[{type:'web_search_call',status:'completed'},{type:'message',content:[
        {type:'output_text',text,annotations:[{type:'url_citation',url:'https://example.test/coverage',title:'Coverage',start_index:0,end_index:22}]}
      ]}]});
    }
    const input=payload.input.at(-1).content;
    if(!input.includes('Workspace context (data):'))return Response.json({output_text:'Company research'});
    if(input.includes('Explain how rain forms')){
      await plain.promise;
      return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Cloud droplets grow until they fall as rain.'}]}]});
    }
    const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
    if(!context.steps.length&&!input.includes('Find public launch dates'))return tool('work_plan',{title:'Research YC companies’ paths to $100M ARR',mode:'start',
      remaining:['Find public disclosures','Verify the dates','Rank the supported cases'],check:'Compare milestones.'});
    return tool('request_web_search',{query:lookup,continueTask:false});
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const page=await browser.newPage({viewport:{width:1100,height:485},deviceScaleFactor:2});
    page.setDefaultTimeout(7500);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',route=>route.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded'});
    await require('./delegate-scout.cjs')(page);
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','fixture');
    });
    const prompt=page.locator('#assistant-prompt'),control=page.locator('#assistant-stop');
    const history=page.locator('#assistant-thread'),activity=history.locator('.scout-chat-work');
    const answer=history.locator('.assistant-assistant').last();
    const send=async text=>{await prompt.fill(text);await prompt.press('Enter');};
    const expectMode=async mode=>{
      const arrow=mode==='send';
      await page.locator(arrow?'#assistant-send:enabled':'#assistant-stop[data-mode="'+mode+'"]:enabled').waitFor();
      assert.equal(await page.locator('#assistant-send:visible,#assistant-stop:visible').count(),1);
      assert.equal(await history.locator('.scout-run').count(),0);
      assert.doesNotMatch(await history.innerText(),/Research YC companies|Find public disclosures|Steer|Pause\s+Stop/);
    };
    const shot=async name=>{
      if(!proof)return;
      await page.mouse.move(0,0);
      for(const theme of ['dark','light']){
        await page.evaluate(theme=>synchronousTheme.set(theme),theme);
        await page.waitForTimeout(500);
        const {x,y,width}=await history.boundingBox();
        const bottom=await page.locator('#assistant-form').boundingBox();
        await page.screenshot({path:join(proof,name+'-'+theme+'.png'),clip:{x,y,width,height:bottom.y+bottom.height+10-y}});
      }
    };
    const waitForSearch=async count=>{
      for(let i=0;i<120&&searches.length<count;i++)await page.waitForTimeout(50);
      assert.equal(searches.length,count,await history.innerText());
    };
    await send(question);
    await waitForSearch(1);
    await expectMode('pause');
    await activity.locator('.st-live').waitFor();
    if(proof)await page.waitForTimeout(700);
    await shot('running');
    await control.click();
    await expectMode('resume');
    await activity.getByText('Paused',{exact:true}).waitFor();
    await shot('paused');
    first.resolve();
    await page.waitForTimeout(800);
    assert.equal(searches.length,1,'no automatic retry while paused');
    await prompt.fill('Include the dates and sources');
    await expectMode('send');
    await shot('typing');
    await prompt.fill('');
    await expectMode('resume');
    await control.click();
    await waitForSearch(2);
    await expectMode('pause');
    assert.deepEqual(searches.map(s=>s.input),[lookup,lookup]);
    assert.deepEqual(searches.map(s=>s.max_tool_calls),[8,3]);
    assert.match(searches[1].instructions,/missing evidence/);
    await page.locator('#assistant-file').setInputFiles({name:'Companies.csv',mimeType:'text/csv',buffer:Buffer.from('Company,Year\nExample,2020')});
    await expectMode('send');
    await shot('attachment');
    await page.getByRole('button',{name:'Remove attachment Companies.csv'}).click();
    await expectMode('pause');
    await control.click();
    second.resolve();
    await page.waitForTimeout(250);
    assert.equal(await answer.count(),0,'no answer displayed during pause');
    await expectMode('resume');
    await control.click();
    await answer.getByText(/does not establish a ranking/).first().waitFor();
    assert.equal(await history.locator('.scout-run').count(),0);
    const worked=answer.locator('.scout-worklog > details');
    assert.equal(await worked.getAttribute('open'),null);
    await worked.locator(':scope > summary').click();
    assert.ok(await worked.locator('a[href="https://example.test/coverage"]').count());
    assert.equal(searches.length,2);
    await page.evaluate(()=>openAssistantThread(null));
    await send('Explain how rain forms');
    await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
    await expectMode('pause');
    await control.click();
    plain.resolve();
    await page.waitForTimeout(250);
    await expectMode('resume');
    assert.equal(await answer.count(),0);
    await control.click();
    await answer.waitFor();
    assert.match(await answer.innerText(),/Cloud droplets grow/);
    // Exercise transport failures without waiting for a real provider
    // watchdog or changing any other timer. The next attempt must have a
    // distinct, live signal, and must not receive the workspace.
    for(const failure of ['client-deadline','stream-timeout','stream-disconnect']){
      await page.evaluate(mode=>{
        openAssistantThread(null);
        const original=window.fetch,delay=window.setTimeout;
        const attempts=window.lookupAttempts=[];
        window.setTimeout=(fn,ms,...rest)=>{
          if(mode==='client-deadline'&&ms===100000&&!attempts.length){
            window.setTimeout=delay;
            return delay(fn,30,...rest);
          }
          return delay(fn,ms,...rest);
        };
        window.fetch=(url,opts)=>{
          const input=opts?.method==='POST'&&String(url).endsWith('/api/assistant')?JSON.parse(opts.body):null;
          if(!input?.webQuery)return original(url,opts);
          attempts.push({retry:!!input.webRecovery,context:input.context,aborted:opts.signal.aborted});
          if(attempts.length>1){
            window.fetch=original;
            window.setTimeout=delay;
            return original(url,opts);
          }
          if(mode==='client-deadline')return new Promise((_,reject)=>{
            opts.signal.addEventListener('abort',()=>reject(opts.signal.reason),{once:true});
          });
          const ending=mode==='stream-disconnect'?'':'{"status":504,"value":{"error":"Timed out"}}\n';
          return Promise.resolve(new Response('{"activity":{"kind":"search","query":"launch dates"}}\n'+ending,
            {headers:{'content-type':'application/x-ndjson'}}));
        };
      },failure);
      await send('Find public launch dates for these companies');
      await answer.getByText(/does not establish a ranking/).first().waitFor();
      assert.deepEqual(await page.evaluate(()=>window.lookupAttempts),[
        {retry:false,context:'',aborted:false},{retry:true,context:'',aborted:false}
      ]);
    }
    assert.deepEqual(errors,[]);
    console.log('PASS normal and planned replies, pause during retry and delivery, composer text and attachment, sourced recovery');
  }finally{
    first.resolve();second.resolve();plain.resolve();
    await browser.close();server.closeAllConnections();server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

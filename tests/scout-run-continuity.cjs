// Use a real browser profile across two processes. The provider is deliberately
// gated so verification cannot finish before the first browser has exited.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));

async function check(origin){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const profile=await mkdtemp(join(tmpdir(),'scout-continuity-'));
  const draft=Promise.withResolvers(),review=Promise.withResolvers(),errors=[];
  let responses=0,context;
  const restart=process.argv.includes('--restart');
  const make=()=>createServer(createWorkspaceHandler({persistScoutJobs:restart,collabDirectory:join(profile,'fixture-data'),models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',
    queryModel:async()=>{
      const step=++responses;
      await (step===1?draft:review).promise;
      return Response.json({usage:{input_tokens:30,output_tokens:8,input_tokens_details:{cached_tokens:10}},
        output:[{content:[{type:'output_text',text:step===1?'Private preliminary report':'Verified launch report'}]}]});
    }}));
  let server=make();
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    const url='http://127.0.0.1:'+server.address().port;
    async function open(path){
      context=await chromium.launchPersistentContext(profile,{executablePath:process.env.CHROME_PATH,
        viewport:{width:1350,height:830},args:['--no-first-run']});
      context.on('weberror',e=>errors.push(String(e.error())));
      await context.route(/^https?:/,r=>r.request().url().startsWith(url+'/')?r.continue():r.abort());
      const page=context.pages()[0] || await context.newPage();
      page.setDefaultTimeout(15000);
      await page.goto(url+path,{waitUntil:'domcontentloaded'});
      return page;
    }
    const page=await open('/chat/new');
    await page.locator('#assistant-prompt').waitFor();
    await require('./delegate-scout.cjs')(page);
    const drop=process.argv.includes('--drop-ack');
    if(drop)await page.evaluate(()=>{
      const send=window.fetch;
      window.submitted=0;
      window.fetch=async(...args)=>{
        if(args[0]!=='/api/assistant/jobs')return send(...args);
        window.submitted++;
        const result=await send(...args);
        if(result.status===202)throw TypeError('Response lost');
        return result;
      };
    });
    const job=await page.evaluate(async origin=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantModel',':auto');
      setWorkspacePreference('assistantContext','workspace');
      openAssistantThread(null);
      const prompt='Prepare a launch report in the background';
      if(origin==='voice'){
        const controller=new AbortController(),done=Promise.withResolvers();
        const call=createScoutVoiceSession(controller.signal,done.resolve);
        const error=call.send(prompt,call.status());
        if(error)throw Error(error);
        await Promise.race([done.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('Call timed out')),15000))]);
        controller.abort();
      }else await sendAssistantMessage(prompt);
      const pending=scoutPending()[0];
      if(!pending)throw Error(assistantConversation()?.content.at(-1)?.text || 'No job');
      return pending;
    },origin);
    assert.equal(job.origin,origin);
    if(drop){
      assert.equal(await page.evaluate(()=>window.submitted),1);
      await page.evaluate(()=>scoutPollWork());
      await page.waitForFunction(()=>scoutPending()[0]?.execution==='local');
    }else assert.equal(job.execution,'local');
    const order=await page.evaluate(job=>{
      // Rechecking an older job must not retarget “cancel my background task”.
      const newer={...job,id:crypto.randomUUID(),at:job.at+1};
      scoutPendingChange(newer.id,newer);
      scoutPendingChange(job.id,job);
      const newest=scoutPending().at(-1)?.id;
      scoutPendingChange(newer.id);
      return newest===newer.id;
    },job);
    assert.ok(order);
    const clock=page.locator('.assistant-message [data-scout-clock]').last();
    await clock.filter({hasText:'Analyzing'}).waitFor();
    draft.resolve();
    await clock.filter({hasText:'Verifying'}).waitFor();
    assert.match(await clock.innerText(),/38 reported tokens/);
    const status=async()=>page.evaluate(id=>scoutJobCall('job',null,id),job.id);
    const live=await status();
    assert.equal(live.usage.requests,1);
    assert.equal(live.stepCount,1);
    assert.ok(!JSON.stringify(live).includes('preliminary'));
    assert.equal(live.identity,undefined);
    await page.goto(url+'/agents/logs',{waitUntil:'domcontentloaded'});
    const running=page.locator('.bot-row').filter({hasText:'Running'});
    await running.first().waitFor();
    assert.equal(await running.count(),1);
    await running.locator('.agents-open').click();
    await page.getByText('Verifying',{exact:true}).waitFor();
    await page.locator('.bot-fact').filter({hasText:origin==='voice'?'Call Scout':'Chat'}).first().waitFor();
    if(process.env.UI_PROOF)await page.screenshot({path:join(process.env.UI_PROOF,'running-'+origin+'.png')});
    await context.close();
    context=null;
    const closed=Date.now();
    review.resolve();
    // No browser or status poll drives this worker.
    await pause(700);
    assert.equal(responses,2);
    if(restart){
      const port=server.address().port;
      await new Promise(resolve=>server.close(resolve));
      server=make();
      await new Promise((resolve,reject)=>server.once('error',reject).listen(port,'127.0.0.1',resolve));
    }
    const reopening=Date.now();
    const next=await open('/agents/logs');
    await next.waitForFunction(id=>files.some(f=>f.content?.some?.(m=>m.scoutJob===id)) && !scoutPending().length,job.id);
    const [result,receipts]=await next.evaluate(async id=>{
      await scoutPollWork();
      return [await scoutJobCall('job',null,id),files.filter(f=>f.assistantChat).flatMap(f=>f.content.filter(m=>m.scoutJob===id))];
    },job.id);
    assert.equal(result.state,'done');
    assert.ok(result.finishedAt>=closed && result.finishedAt<reopening);
    assert.equal(receipts.length,1);
    assert.equal(receipts[0].agentOrigin,origin);
    assert.equal(receipts[0].agentFinishedAt,result.finishedAt);
    assert.equal(receipts[0].agentElapsedMs,result.finishedAt-result.at);
    assert.equal(receipts[0].agentUsage.tokens,76);
    assert.equal(receipts[0].text,'Verified launch report');
    const completed=next.locator('.bot-row').filter({hasText:'Verified launch report'});
    await completed.locator('.agents-open').click();
    await next.locator('.bot-fact').filter({hasText:'Reported tokens'}).filter({hasText:'76'}).waitFor();
    if(process.env.UI_PROOF)await next.screenshot({path:join(process.env.UI_PROOF,'completed-'+origin+'.png')});
    assert.equal(responses,2);
    assert.deepEqual(errors,[]);
    console.log(JSON.stringify({origin,workerMs:result.elapsedMs,finishAfterBrowserExitMs:result.finishedAt-closed,
      recoveredMs:receipts[0].at-reopening,responses,receipts:receipts.length,steps:result.stepCount,tokens:result.usage.tokens}));
  }finally{
    draft.resolve();review.resolve();
    await context?.close();
    server.closeAllConnections();
    await new Promise(resolve=>server.close(resolve));
    await rm(profile,{recursive:true,force:true});
  }
}
(async()=>{for(const mode of ['text','voice'])await check(mode);})().catch(error=>{console.error(error);process.exitCode=1;});

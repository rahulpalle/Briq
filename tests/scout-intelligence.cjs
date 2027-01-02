// Synthetic provider, real request loop, account-scoped stores and editor actions.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const call=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
const answer=text=>Response.json({output:[{content:[{type:'output_text',text}]}]});

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const calls=[],errors=[];
  let target;
  const server=createServer(createWorkspaceHandler({
    apiKey:'fixture',anthropicKey:'fixture',geminiKey:'',models:['gpt-5-mini','claude-3-fixture','gpt-5.4'],
    queryModel:async(url,init)=>{
      const payload=JSON.parse(init.body);
      const input=payload.input.at(-1).content;
      const ctx=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      const tools=payload.tools?.map(tool=>tool.name)||[];
      calls.push({model:payload.model,ctx,tools});
      if(input.endsWith('Check independent totals and the dossier')){
        if(!ctx.steps.length)return call('search_and_check',{queries:['carambola','carambola'],
          checks:[{operation:'sum',values:[8,9]},{operation:'average',values:[6,10]}]});
        return answer('Checked both');
      }
      if(input.endsWith('Check the dossier')){
        if(calls.length===1)return Response.json({error:{message:'Busy'}},{status:429});
        if(ctx.steps.length===0)return call('search_workspace',{query:'carambola',offset:0});
        if(ctx.steps.length===1)return call('read_workspace_passage',{fileId:target,offset:16000});
        return answer('Dossier checked');
      }
      if(input.endsWith('Inspect saved pipeline')){
        if(!ctx.steps.length)return call('inspect_business',{source:'deals',query:'',offset:0});
        return answer('Pipeline checked');
      }
      if(input.endsWith('Guess a hidden record'))return call('inspect_business',{source:'deals',query:'',offset:0});
      if(input.endsWith('Test duplicate protection')){
        return call('workspace_app',{operation:'issue',name:'Review unit economics',notes:'',inputs:[]});
      }
      return answer('Finished');
    }
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
    const page=await browser.newPage();
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.goto(origin+'/chat/new',{waitUntil:'domcontentloaded'});
    await page.locator('#assistant-prompt').waitFor();
    await require('./delegate-scout.cjs')(page);
    target=await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantModel',':auto');
      setWorkspacePreference('assistantContext','folder');
      const folder=create('Folder','Study');
      const items=Array.from({length:230},(_,i)=>({...create('Note','Unsorted '+i,'Brief'),parent:folder.id}));
      items.at(-1).content='x'.repeat(16200)+' carambola confirmed 4201';
      const outside=create('Note','Outside','carambola hidden 9945');
      const trash={...create('Note','Trash','carambola deleted 987'),parent:folder.id,trash:true};
      save([...files,folder,...items,outside,trash]);
      if(!assistantThreadId)openAssistantThread(null);
      assistantProjects.set(assistantThreadId,folder.id);
      return items.at(-1).id;
    });
    const ask=async text=>page.evaluate(async text=>{
      await sendAssistantMessage(text);
      return [$('assistant-status').textContent,assistantConversation()?.content.at(-1)?.text];
    },text);
    const first=await ask('Check the dossier');
    assert.equal(first[1],'Dossier checked',JSON.stringify([first,calls.map(c=>[c.model,c.ctx.page?.name,c.ctx.steps.length]),errors]));
    // Auto starts at the strongest supported model. The first request
    // receives a 429, so the rest of this run uses its same-vendor fallback.
    assert.deepEqual(calls.map(c=>c.model),['gpt-5.4','gpt-5-mini','gpt-5-mini','gpt-5-mini']);
    assert.ok(!calls[0].ctx.files.some(f=>f.id===target));
    assert.ok(calls[0].tools.includes('search_workspace')&&!calls[0].tools.includes('inspect_business'));
    const steps=calls.at(-1).ctx.steps;
    assert.equal(JSON.parse(steps[0].result).total,1);
    assert.match(JSON.parse(steps[1].result).text,/confirmed 4201/);
    assert.doesNotMatch(JSON.stringify(calls),/hidden 9945|deleted 987/);
    console.log('PASS same-provider retry, folder boundary, search beyond initial manifest, later passage');
    const priorCount=calls.length;
    assert.equal((await ask('Check independent totals and the dossier'))[1],'Checked both');
    assert.equal(calls.length,priorCount+2);
    const group=calls.at(-1).ctx.steps.map(step=>JSON.parse(step.result));
    assert.equal(group.length,3);
    assert.equal(group[0].total,1);
    assert.match(JSON.stringify(group[1]),/17/);
    assert.match(JSON.stringify(group[2]),/8/);
    assert.doesNotMatch(JSON.stringify(calls),/hidden 9945|deleted 987/);
    const routes=await page.evaluate(()=>{
      scoutBusyUntil.clear();
      const complex=assistantRoute('Audit our quarterly plan');
      for(const sample of ['What date is 18 days after 2032-08-02?', 'Implement a sorting algorithm', 'Explain why the tides change', 'An item costs 8 dollars. How much do 15 cost?']){
        const route=assistantRoute(sample);
        if(route.model!==complex.model || route.reasoningEffort!=='xhigh')throw Error('Reasoning route missed '+sample);
      }
      const previous='There are twenty children and four tables. How many seats per table?';
      for(const sample of [previous,'What does this Python function return?','Compare the evidence for these two hypotheses',
        'Explain the causes of the industrial revolution','Fix the error then rerun the tests','Why does the compiler throw an exception?']){
        if(assistantRoute(sample).model!==complex.model)throw Error('Missing reasoning route: '+sample);
      }
      const correction=assistantRoute('Actually, use twelve instead.',{prior:previous,attachmentCount:0});
      if(correction.model!==complex.model || correction.reasoningEffort!=='xhigh')throw Error('Lost previous question');
      if(assistantRoute('Hi there',{prior:previous,attachmentCount:0}).model!==complex.model)throw Error('Unexpected model switch');
      if(assistantRoute('Compare them',{attachmentCount:3}).model!==complex.model)throw Error('Dropped queued attachments');
      if(assistantRoute('What is the weather?',{attachmentCount:0}).model!==complex.model)throw Error('Unexpected model switch');
      setWorkspacePreference('assistantModel','gpt-5-mini');
      const manual=assistantRoute('Audit our quarterly plan');
      return [complex.model,complex.reasoningEffort,manual.model,manual.fallbackModel];
    });
    assert.deepEqual(routes,['gpt-5.4','xhigh','gpt-5-mini',undefined]);
    await page.evaluate(()=>{
      localStorage.setItem(crmStorageKey(),JSON.stringify(Array.from({length:12},(_,i)=>({
        kind:'deal',id:'deal'+i,name:'Deal '+i,amount:i===1?'':5,currency:i===0?'EUR':'USD',stage:'Qualified',notes:'private detail'
      }))));
      setWorkspacePreference('assistantContext','workspace');
    });
    const second=await ask('Inspect saved pipeline');
    assert.equal(second[1],'Pipeline checked',JSON.stringify(second));
    const report=JSON.parse(calls.at(-1).ctx.steps[0].result);
    assert.equal(report.next,8);
    assert.equal(report.total,12);
    assert.equal(report.byStage.find(g=>g.currency==='USD').amount,50);
    assert.equal(report.byStage.find(g=>g.currency==='USD').missing,1);
    assert.equal(report.byStage.find(g=>g.currency==='EUR').amount,5);
    assert.doesNotMatch(JSON.stringify(report),/private detail/);
    await page.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    const blocked=await ask('Guess a hidden record');
    assert.ok(!calls.at(-1).tools.includes('inspect_business')&&!calls.at(-1).tools.includes('search_workspace'));
    assert.match(blocked.join(' '),/unavailable tool/);
    console.log('PASS scoped deal summaries, separate currencies, unavailable amounts, off-mode refusal and manual routing');
    const duplicate=await ask('Test duplicate protection');
    assert.match(duplicate.join(' '),/repeating an app action/);
    assert.equal(await page.evaluate(()=>codeTools.store.read().filter(r=>r.name==='Review unit economics').length),1);
    await page.evaluate(()=>{
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','local');
    });
    const count=calls.length;
    assert.match((await ask('Show deal totals by stage and currency'))[1],/USD.+50\.00/);
    assert.match((await ask('List open code issues'))[1],/Review unit economics/);
    const found=await ask('Find files mentioning carambola');
    assert.match(found[1],/Unsorted 229/);
    assert.doesNotMatch(found[1],/deleted 987/);
    assert.equal(calls.length,count);
    console.log('PASS built-in CRM, issue and file summaries without a model');
    assert.deepEqual(errors,[]);
    console.log('PASS repeated action stopped after one verified save');
  }finally{
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }
}
main().catch(e=>{console.error(e);process.exitCode=1;});

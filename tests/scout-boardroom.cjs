// Synthetic quarterly close. The provider scripts the tool choices, while
// Briq performs all searches, calculations, simulation runs and actual saves.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const tool=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
const act=(actions,continueTask=true)=>tool('run_workspace_actions',{actions,continueTask});
const original='Closed quarter. Opening cash 100. Receipts 120, costs 80. Draft claims net 45. Finance confirmed 40.';
const names=['Base','Upside','Downside'];
const prompt='Prepare our quarterly board meeting. Check the signed financials, compare three scenarios, build a workbook, deck, summary and follow-up tasks. Find a free slot and save an unsent invitation for the board.';
async function run(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const trace=[],errors=[];
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',geminiKey:'',anthropicKey:'',
    queryModel:async(_,opts)=>{
      const payload=JSON.parse(opts.body),input=payload.input.at(-1).content;
      const ctx=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      const step=ctx.steps.length;
      trace.push(step);
      const prev=JSON.parse(ctx.steps.at(-1)?.result||'null');
      if(step===0)return tool('work_plan',{remaining:['Check evidence','Compare risks','Save package','Review calendar'],check:'Reconcile cash.'});
      if(step===1)return tool('search_workspace',{query:'Signed financials',offset:0});
      if(step===2)return tool('read_workspace_passage',{fileId:prev.items[0].id,offset:0});
      if(step===3){
        assert.equal(prev.text.includes(original),true);
        return tool('check_calculation',{operation:'sum',values:[120,-80]});
      }
      if(step<=9){
        if(step===4)assert.equal(prev.result,40);
        const j=Math.floor((step-4)/2);
        return tool('workspace_app',{operation:step%2?'run':'scenario',name:names[j],notes:'',
          inputs:step%2?[]:[100,[120,140,90][j],80,0,1]});
      }
      if(step===10){
        const values=[5,7,9].map(index=>Number(JSON.parse(ctx.steps[index].result).match(/Final value (\d+)/)[1]));
        assert.deepEqual(values,[140,160,110]);
        const rows=names.map((n,i)=>[n,values[i]]);
        return act([
          {action:'create_folder',name:'Quarter close',destination:''},
          {action:'write_file',fileType:'Sheet',name:'Forecast',destination:'Quarter close',text:JSON.stringify([['Scenario','Cash'],...rows])},
          {action:'write_file',fileType:'Slide',name:'Board deck',destination:'Quarter close',text:JSON.stringify(rows.map(([n,v])=>[n,'Cash '+v]))},
          {action:'create_note',name:'Summary',destination:'Quarter close',text:'Signed financials show net 40. The draft overstates net by 5.'},
          {action:'add_task',title:'Reconcile draft',folder:'Quarter close',assignee:'Finance',due:'2031-02-10'}
        ]);
      }
      if(step===11){
        assert.equal(prev.outputs.length,4);
        return tool('inspect_suite',{source:'calendar',start:'2031-02-11',end:'2031-02-12',id:''});
      }
      if(step===12){
        assert.equal(prev.length,1);
        assert.equal(prev[0].when,'2031-02-11T09:00');
        return act([{action:'draft_email',to:'board@example.test',subject:'Quarter close',body:'Proposed review on Feb 11 at 11 AM.'}],false);
      }
      throw Error('Unexpected tool request');
    }
  }));
  let browser;
  try{
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
    const page=await browser.newPage({timezoneId:'UTC'});
    page.on('pageerror',e=>errors.push(e.message));
    const base='http://127.0.0.1:'+server.address().port;
    await page.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    const open=async()=>{await page.goto(base+'/chat/new',{waitUntil:'domcontentloaded'});await page.locator('#assistant-prompt').waitFor();};
    await open();await require('./delegate-scout.cjs')(page);
    const response=await page.evaluate(async({prompt,original,voice})=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantModel',':auto');
      setWorkspacePreference('assistantContext','workspace');
      const file=create('Note','Signed financials',original);
      const event={id:crypto.randomUUID(),type:'event',title:'Busy',when:'2031-02-11T09:00',end:'2031-02-11T10:00',guests:[],availability:'busy'};
      commitScoutRecords([...files,file],[...workspaceRecords,event],true);
      openAssistantThread(null);
      if(voice){
        const controller=new AbortController();
        const done=Promise.withResolvers();
        const session=createScoutVoiceSession(controller.signal,done.resolve);
        const routed=session.send(prompt,session.status());
        if(routed)throw Error(routed);
        await Promise.race([done.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error('Voice workflow timed out')),90000))]);
        controller.abort();
      }else await sendAssistantMessage(prompt);
      return assistantConversation()?.content.at(-1)?.text;
    },{prompt,original,voice:process.argv.includes('--voice')});
    assert.equal(trace.length,13,JSON.stringify({response,trace,errors}));
    await open();
    const result=await page.evaluate(()=>({
      items:files.filter(f=>!f.assistantChat),
      records:workspaceRecords,runs:simulations.store.read().filter(r=>r.kind==='run').map(r=>simulations.compute(r).at(-1))
    }));
    const item=name=>result.items.find(f=>f.name===name);
    assert.equal(item('Signed financials').content,original);
    assert.deepEqual(result.runs.sort((a,b)=>a-b),[110,140,160]);
    const folder=item('Quarter close');
    assert.equal(folder.tasks.length,1);
    assert.equal(folder.tasks[0].assignee,'Finance');
    assert.equal(folder.tasks[0].due,'2031-02-10');
    for(const name of ['Forecast','Board deck','Summary'])assert.equal(item(name).parent,folder.id);
    assert.deepEqual(item('Forecast').content,[['Scenario','Cash'],['Base','140'],['Upside','160'],['Downside','110']]);
    assert.deepEqual(item('Board deck').content,[['Base','Cash 140'],['Upside','Cash 160'],['Downside','Cash 110']]);
    assert.match(item('Summary').content,/overstates net by 5/);
    assert.equal(result.records.length,2,response);
    const draft=result.records.find(r=>r.type==='draft');
    assert.equal(draft.recipient,'board@example.test');
    assert.match(draft.body,/11 AM/);
    assert.deepEqual(errors,[]);
    console.log('PASS quarterly board package, 13 scripted model steps, 3 saved simulations, reopened workbook, deck, summary, assignment and unsent invitation');
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1});

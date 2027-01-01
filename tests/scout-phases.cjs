// Test real request routing, durable receipts and final approvals without a provider account.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const call=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
const answer=text=>Response.json({output:[{content:[{type:'output_text',text}]}]});
async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const errors=[],requests=[];
  const server=createServer(createWorkspaceHandler({
    apiKey:'fixture',anthropicKey:'',geminiKey:'',models:['gpt-5-mini'],
    queryModel:async(url,init)=>{
      const data=JSON.parse(init.body);
      const input=data.input.at(-1).content;
      if(!data.tools){
        if(data.input.length===1)return answer('Summarize launch milestones');
        return answer(JSON.stringify({text:'Review the launch package.',files:[{type:'Note',name:'Launch paper',content:'Summary'}],
          tasks:[{title:'Review dependencies',assignee:'Ari',due:'2031-02-18'}],
          drafts:[{to:'ari@example.test',subject:'Plan',body:'Review dependencies'}]}));
      }
      const ctx=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      requests.push({ctx,input});
      if(input.endsWith('Write the revised outline in a new note') || input.endsWith('Keep returning an invalid action')){
        if(!ctx.steps.length || input.endsWith('invalid action'))return call('run_workspace_actions',{
          actions:[{action:'create_note',text:'Incomplete'}],continueTask:false});
        assert.equal(ctx.steps.at(-1).action,'Rejected tool arguments');
        assert.match(ctx.steps.at(-1).result,/name/);
        return call('run_workspace_actions',{actions:[{action:'create_note',name:'Corrected outline',text:'First decision'}],continueTask:false});
      }
      if(input.endsWith('Build the handoff package')){
        const text='Ship in June';
        if(ctx.steps.length)assert.match(ctx.steps.at(-1).result,/write_file/);
        return call('run_workspace_actions',{actions:[
          {action:'create_note',name:'Package summary',text},
          {action:'write_file',fileType:'Doc',name:'Handoff instructions',text:ctx.steps.length?JSON.stringify(text):text}
        ],continueTask:false});
      }
      if(input.endsWith('Create a pilot brief as a Doc')){
        if(!ctx.steps.length)return call('work_plan',{remaining:['Save the brief'],check:'Verify saved file'});
        if(ctx.steps.length===1)return answer('I created your document.');
        assert.equal(ctx.steps.at(-1).action,'Missing file receipt');
        return call('compose_workspace_file',{title:'Verified pilot',sections:[{heading:'Goal',body:'Test the workflow.'}],continueTask:false});
      }
      if(input.endsWith('Send the launch brief to Ana'))return answer('**Sent** the launch brief to Ana.');
      if(input.endsWith('Send the outline to the team'))return answer('I sent the outline to the team.');
      if(input.includes('Prepare the summary package and save both files')){
        if(!ctx.completed)return call('compose_workspace_file',{title:'Blueprint',fileType:'Doc',
          sections:[{heading:'Plan',body:'Ship a trial on Friday.'}],continueTask:true});
        if(!input.includes('Resume the assignment'))return Response.json({error:{message:'Unavailable'}},{status:400});
        assert.equal(ctx.completed[0].action,'Reopened saved output');
        const saved=JSON.parse(ctx.completed[0].summary);
        if(!ctx.attachments.length)return call('read_workspace_files',{ids:[saved.id]});
        assert.match(ctx.attachments[0].text,/Ship a trial on Friday/);
        return call('compose_workspace_file',{title:'Companion',fileType:'Note',
          sections:[{heading:'Milestone',body:'Friday'}],continueTask:false});
      }
      if(input.endsWith('Run overlapping batches')){
        const event={action:'schedule_event',title:'Review results',start:'2031-05-04T12:00',end:'2031-05-04T13:00'};
        if(!ctx.completed)return call('run_workspace_actions',{actions:[event],continueTask:true});
        return call('run_workspace_actions',{actions:[{action:'create_note',name:'Unwanted',text:'Repeated batch'},event],continueTask:false});
      }
      if(input.includes('Prepare interrupted')){
        const name=input.includes('stale')?'Stale':input.includes('duplicate')?'Duplicate':'Atlas';
        const write=()=>call('run_workspace_actions',{actions:[{action:'create_note',name,text:'Approved plan',destination:''}],continueTask:true});
        if(!ctx.completed)return write();
        if(!input.includes('Resume the assignment'))return Response.json({error:{message:'Service unavailable'}},{status:400});
        if(name==='Duplicate')return write();
        if(!ctx.steps.length)return call('check_calculation',{operation:'change_percent',values:[200,250]});
        return call('run_workspace_actions',{actions:[{action:'create_note',name:'Forecast',text:'Growth 25%',destination:''}],continueTask:false});
      }
      if(input.includes('Save a new manual agent')){
        if(!ctx.steps.length)return call('create_agent',{name:'Delivery review',task:'Check milestones',repeat:'manual',time:''});
        return answer('Saved the reviewed agent');
      }
      if(input.includes('Test the add snippet')){
        if(ctx.steps.length)return answer('Checked add');
        return call('test_snippet',{fileId:ctx.files.find(f=>f.name==='add.js').id,entry:'add',
          tests:[{args:'[2,3]',expected:'5'},{args:'[-1,1]',expected:'2'}]});
      }
      if(input.includes('Change inspected deal')){
        if(!ctx.steps.length)return call('inspect_business',{source:'deals',query:'Artemis',offset:0});
        if(ctx.steps.length===1)return call('move_deal',{id:'deal1',stage:input.includes('close')?'Won':'Proposal'});
        return answer('Deal verified');
      }
      return answer('Done');
    }
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    const base='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
    const p=await browser.newPage();
    p.setDefaultTimeout(20000);
    p.setDefaultNavigationTimeout(60000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    const open=async id=>{
      await p.goto(base+'/chat/new',{waitUntil:'domcontentloaded'});
      await p.locator('#assistant-prompt').waitFor();
      await require('./delegate-scout.cjs')(p);
      await p.evaluate(async id=>{
        await loadAssistantModels();
        setWorkspacePreference('assistantModel',':auto');
        setWorkspacePreference('assistantContext','workspace');
        openAssistantThread(id);
      },id||null);
    };
    await open();
    const ask=q=>p.evaluate(async q=>{
      await sendAssistantMessage(q);
      return assistantConversation()?.content.at(-1)?.text||$('assistant-status').textContent;
    },q);
    const approve=name=>p.locator('.scout-review,.workspace-dialog').getByRole('button',{name,exact:true}).click();
    const count=name=>p.evaluate(name=>files.filter(f=>f.name===name&&!f.assistantChat).length,name);
    const interrupt=async kind=>{
      const result=await ask('Prepare interrupted '+kind);
      const saved=await p.evaluate(()=>[assistantThreadId,assistantConversation()?.content.at(-1)?.checkpoint]);
      assert.ok(saved[1]?.keys?.length,JSON.stringify({saved,result,errors}));
      return saved[0];
    };
    await ask('Write the revised outline in a new note');
    assert.equal(await count('Corrected outline'),1);
    await ask('Create a pilot brief as a Doc');
    assert.equal(await count('Verified pilot'),1);
    console.log('PASS a plan and an unverified creation claim trigger a real save');
    await ask('Build the handoff package');
    assert.equal(await count('Package summary'),1);
    assert.equal(await count('Handoff instructions'),1);
    let started=requests.length;
    assert.match(await ask('Keep returning an invalid action'),/invalid action plan/);
    assert.equal(requests.length-started,2);
    started=requests.length;
    assert.match(await ask('Send the outline to the team'),/couldn’t verify a send/);
    assert.equal(requests.length-started,2);
    assert.equal(requests.at(-1).ctx.steps.at(-1).action,'Missing delivery receipt');
    assert.match(await ask('Send the launch brief to Ana'),/couldn’t verify a send/);
    console.log('PASS malformed actions repaired before writing, bounded failure and unverified delivery claims blocked');

    await p.evaluate(()=>openAssistantThread(null));
    assert.match(await ask('Run overlapping batches'),/repeating a saved action/);
    assert.equal(await p.evaluate(()=>workspaceRecords.filter(r=>r.title==='Review results').length),1);
    assert.equal(await count('Unwanted'),0);
    console.log('PASS overlapping calendar batch rejected without partial writes');

    await p.evaluate(()=>openAssistantThread(null));
    assert.match(await ask('Prepare the summary package and save both files'),/Saved progress/);
    await open(await p.evaluate(()=>assistantThreadId));
    const resumedDraft=await ask('Continue');
    assert.equal(await count('Blueprint'),1);
    assert.equal(await count('Companion'),1,resumedDraft);
    console.log('PASS interrupted composed file resumes, reads the saved document and creates a second output once');
    await p.evaluate(()=>openAssistantThread(null));
    const id=await interrupt('board work');
    await open(id);
    const resumed=await ask('Continue');
    assert.equal(await count('Atlas'),1);
    assert.equal(await count('Forecast'),1,resumed);
    const ctx=requests.at(-1).ctx;
    assert.match(ctx.completed[0].summary,/Atlas/);
    assert.equal(JSON.parse(ctx.steps[0].result).result,25);
    console.log('PASS interrupted assignment after reload, verified output, calculation, no duplicate');
    await p.evaluate(()=>openAssistantThread(null));
    await interrupt('duplicate');
    assert.match(await ask('Resume'),/repeating a saved action/);
    assert.equal(await count('Duplicate'),1);
    await p.evaluate(()=>openAssistantThread(null));
    await interrupt('stale');
    await p.evaluate(()=>save(files.map(f=>f.name==='Stale'?{...f,updated:f.updated+1,content:'New version'}:f)));
    const before=requests.length;
    assert.match(await ask('Continue'),/output changed/);
    assert.equal(requests.length,before);
    console.log('PASS stale and repeated writes blocked');
    await p.evaluate(()=>{
      openAssistantThread(null);
      localStorage.setItem(crmStorageKey(),JSON.stringify([{kind:'deal',id:'deal1',name:'Artemis',stage:'Qualified',currency:'USD',notes:'secret'}]));
    });
    assert.equal(await ask('Change inspected deal to proposal'),'Deal verified');
    assert.equal(await p.evaluate(()=>crmRead()[0].stage),'Proposal');
    assert.doesNotMatch(JSON.stringify(requests),/secret/);
    let pending=ask('Change inspected deal to close');
    await approve('Cancel');await pending;
    assert.equal(await p.evaluate(()=>crmRead()[0].stage),'Proposal');
    pending=ask('Change inspected deal to close');
    await approve('Update deal');await pending;
    assert.equal(await p.evaluate(()=>crmRead()[0].stage),'Won');
    console.log('PASS scoped pipeline inspection, internal stage, cancelled and approved close');
    pending=ask('Remember for the company: Nimbus uses UTC for dates');
    await approve('Remember');await pending;
    pending=ask('Remember procedure: Nimbus release checks require QA');
    await approve('Remember');await pending;
    pending=ask('Edit memory 1: Nimbus uses GMT for dates');
    await approve('Update');await pending;
    assert.deepEqual(await p.evaluate(()=>scoutRecall(null,'Nimbus').sort()),['Nimbus release checks require QA','Nimbus uses GMT for dates']);
    assert.deepEqual(await p.evaluate(()=>scoutRecall(null,'potatoes')),[]);
    assert.match(await ask('Show my memories'),/Company · private to you/);
    console.log('PASS memory approval, procedure, correction and relevance');
    pending=ask('Prepare a daily exception report at 9 AM on workdays.');
    await approve('Schedule report');await pending;
    assert.equal(await p.evaluate(()=>agentTools.directory()[0].repeat),'weekdays');
    assert.match(await ask('Show workspace exceptions'),/Overdue tasks/);
    assert.match(await ask('Prepare a daily exception report at 9 AM on workdays.'),/already exists/);
    await p.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    assert.match(await ask('Show workspace exceptions'),/Entire workspace/);
    console.log('PASS opt-in monitoring, duplicate schedule prevention and access scope');
    await p.evaluate(()=>{openAssistantThread(null);setWorkspacePreference('assistantContext','workspace');});
    assert.match(await ask('Background: Team: Draft a launch report, tasks and email.'),/Working in the background/);
    await p.waitForFunction(()=>!scoutPending().length,null,{timeout:45000});
    const finished=await p.evaluate(()=>assistantConversation()?.content.at(-1));
    assert.ok(finished.proposal,JSON.stringify([finished,errors]));
    assert.equal(await count('Launch paper'),0);
    await p.locator('button[data-scout-review]').click();
    await approve('Save to workspace');
    await p.waitForFunction(()=>files.some(f=>f.name==='Launch paper'));
    assert.equal(await p.evaluate(()=>workspaceRecords.filter(r=>r.type==='draft'&&r.recipient==='ari@example.test').length),1);
    assert.equal(await p.evaluate(()=>files.flatMap(f=>f.tasks||[]).filter(t=>t.title==='Review dependencies').length),1);
    assert.equal(await p.locator('button[data-scout-review]').count(),0);
    await p.evaluate(()=>{
      openAssistantThread(null);
      save([...files,create('Snippet','add.js','function add(a,b){return a+b}')]);
    });
    assert.equal(await ask('Test the add snippet'),'Checked add');
    const codeHistory=p.locator('#assistant-thread .assistant-assistant').last().locator('.st-list');
    assert.match(await codeHistory.textContent(),/Tested add.js · 1 of 2 passed · Unsuccessful/);
    assert.equal(await codeHistory.locator('.st-error').count(),1);
    const report=JSON.parse(requests.at(-1).ctx.steps[0].result);
    assert.deepEqual(report.results,[{pass:true,actual:5},{pass:false,actual:0}]);
    const [isolated,timeout]=await p.evaluate(async()=>{
      const check=(source,expected)=>scoutTestSnippet({type:'Snippet',content:source},{
        entry:'check',tests:[{args:'[]',expected}]},new AbortController().signal);
      return [await check('function check(){return [typeof fetch,typeof window,typeof localStorage,typeof process].join()}','"undefined,undefined,undefined,undefined"'),
        await check('function check(){while(true){}}','0')];
    });
    const nested=await p.evaluate(()=>scoutTestSnippet({type:'Snippet',content:'function stats(xs){return {values:xs, count:xs.length}}'},{
      entry:'stats',tests:[{args:'[[3,5]]',expected:'{"count":2,"values":[3,5]}'},
        {args:'[[3,5]]',expected:'{"count":2,"values":[5,3]}'}]},new AbortController().signal));
    assert.deepEqual(nested.results.map(r=>r.pass),[true,false]);
    assert.equal(isolated.passed,1);
    assert.equal(timeout.passed,0);
    console.log('PASS isolated JS tests, wrong output, no host primitives and infinite-loop timeout');
    await p.route('**/api/accounts/gmail/**',route=>{
      const url=new URL(route.request().url()),params=url.searchParams;
      const box=params.get('connection').slice(0,1);
      const ids=box==='b'?['b0']:params.has('cursor')?['a6','a7']:['a1','a2','a3','a4','a5','a6'];
      return route.fulfill({json:url.pathname.endsWith('list')?{items:ids.map(id=>({id})),next:box==='a'&&!params.has('cursor')?'cursor1':null}:
        {subject:params.get('id'),from:'Fixture',body:'Details'}});
    });
    const pages=await p.evaluate(async()=>{
      const request=new AbortController();request.mailItems=new Map();
      pluginAccounts.gmail={connected:true,mailboxes:['a','b'].map(id=>({connectionId:id.repeat(16),email:id+'@example.test'}))};
      const pages=[];
      for(let i=0;i<3;i++)pages.push(await scoutMailPage('gmail','project',i,request));
      return pages;
    });
    assert.equal(pages[0].matches[1].account,'b@example.test');
    assert.deepEqual(pages.flatMap(r=>r.matches.map(m=>m.subject)).sort(),['a1','a2','a3','a4','a5','a6','a7','b0']);
    assert.equal(pages.at(-1).next,null);
    assert.doesNotMatch(JSON.stringify(pages),/cursor1|aaaaaaaaaaaaaaaa/);
    console.log('PASS interleaved mailbox pages, hidden cursors and deduplication');
    pending=ask('Save a new manual agent to check milestones');
    await approve('Create agent');await pending;
    await p.locator('.assistant-assistant').last().getByRole('button',{name:'Open Delivery review'}).waitFor();
    const created=await p.evaluate(()=>agentTools.directory().find(a=>a.name==='Delivery review'));
    assert.equal(created.repeat,'manual');
    assert.equal(created.status,'No runs');
    console.log('PASS new reviewed agent, saved schedule and run status');
    assert.deepEqual(errors,[]);
    console.log('PASS background review commits files, tasks and an unsent draft exactly once');
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});

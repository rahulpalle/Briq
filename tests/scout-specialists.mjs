import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scoutJobs} from '../server/scout/scout-jobs.mjs';
import knowledge from '../src/features/scout/scout-knowledge.js';

const body={model:'fixture',prompt:'Forecast revenue and prepare a deck',context:JSON.stringify({
  sources:[{name:'Approved sales',text:'Revenue is 120.'},{name:'Other',text:'Headcount 12'}]
})};
function harness(model){
  const handle=scoutJobs();
  let promise;
  const invoke=(data,id='',account='test',path=data?'jobs':'job')=>handle({
    method:data?'POST':'GET',workspaceAccount:account,headers:{'content-type':'application/json'},
    url:'/?id='+id,body:data,scoutWaitUntil:p=>promise=p
  },'/api/assistant/'+path,(status,result)=>({status,...result}),async(req,res,path,reply)=>{
    assert.equal(req.scoutDraft,true);
    assert.equal(req.body.allowActions,undefined);
    const result=await model(req.body,req.scoutReview);
    return reply(result.error?503:200,result);
  });
  const dispatch=async(data,account)=>{
    const {id}=await invoke(data,'',account);
    await promise;
    return {id,...await invoke(null,id,account)};
  };
  return {invoke,dispatch,finish:()=>promise};
}
test('Independent roles use bounded read-only tools before one reviewer receives the work',async()=>{
  const calls=[];
  let running=0,peak=0;
  const {dispatch}=harness(async({messages},review)=>{
    peak=Math.max(peak,++running);
    await new Promise(resolve=>setImmediate(resolve));running--;
    const first=messages[0].content;
    calls.push(first);
    if(review)return {text:messages[1].content};
    if(first.includes('Computed tool result'))return {text:first.split('Computed tool result')[1]};
    if(first.startsWith('Research'))return {text:JSON.stringify({tool:'search',query:'revenue'})};
    if(first.startsWith('Analyst'))return {text:JSON.stringify({tool:'calculate',operation:'forecast',values:[120,0,0,10,1]})};
    return {text:'Planned visual'};
  });
  const report=await dispatch({...body,team:true});
  assert.equal(report.state,'done');
  assert.equal(calls.length,6);
  assert.equal(peak,2);
  assert.match(report.text,/Approved sales/);
  assert.match(report.text,/\[120,132\]/);
  assert.match(report.text,/Planned visual/);
  assert.doesNotMatch(report.text,/Headcount/);
});
test('Failed review can resume only with the same user, model, task and evidence',async()=>{
  let drafts=0,reviews=0;
  const {dispatch}=harness(async({messages},review)=>{
    if(!review)return {text:'Private intermediate '+(++drafts)};
    return ++reviews===1?{error:'Transient failure'}:{text:messages[1].content};
  });
  const failed=await dispatch(body);
  assert.equal(failed.resumable,true);
  assert.doesNotMatch(JSON.stringify(failed),/Private|identity/);
  const resume={...body,resumeId:failed.id};
  assert.equal((await dispatch(resume)).text,'Private intermediate 1');
  assert.equal((await dispatch({...resume,context:'different'})).text,'Private intermediate 2');
  assert.equal((await dispatch(resume,'other')).text,'Private intermediate 3');
  assert.equal((await dispatch({...resume,model:'other'})).text,'Private intermediate 4');
});
test('Late result cannot replace cancellation during review and progress omits the draft',async()=>{
  const reviewing=Promise.withResolvers(),paused=Promise.withResolvers();
  const {invoke,finish}=harness(async(_,review)=>{
    if(review){reviewing.resolve();await paused.promise;}
    return {text:'Private intermediate'};
  });
  const {id}=await invoke(body);
  await reviewing.promise;
  const progress=await invoke(null,id);
  assert.equal(progress.phase,'Verifying');
  assert.ok(!progress.draft&&!progress.identity);
  await invoke({id},id,'test','cancel-job');
  paused.resolve();await finish();
  assert.equal((await invoke(null,id)).state,'cancelled');
});
test('Busy retries are limited and unknown worker tools fail closed',async()=>{
  let count=0;
  const {dispatch}=harness(async()=>++count===1?{error:'Busy',modelBusy:true}:{text:'{"tool":"send_email"}'});
  assert.equal((await dispatch({...body,team:true})).state,'failed');
  assert.ok(count<=4);
});
test('Business terminology finds supporting passages but prefers exact terms and omits trash',()=>{
  const files=[{name:'Expenses',content:' '.repeat(2400)+'The policy caps costs at $40.'},{name:'Spend'},{name:'Hidden',content:'spend',trash:true}];
  const result=knowledge.search(files,'spend');
  assert.equal(result.total,2);
  assert.equal(result.items[0].name,'Spend');
  assert.match(result.items[1].excerpt,/\$40/);
  assert.throws(()=>knowledge.calculate({operation:'change_percent',values:[0,1]}));
  assert.throws(()=>knowledge.calculate({operation:'forecast',values:[1,0,0,3,150]}));
  assert.throws(()=>knowledge.calculate({operation:'sum',values:[Infinity]}));
});

test('domain selection covers finance, business, coding, research and writing',async()=>{
  const {specialists}=await import('../server/scout/scout-checks.mjs');
  for(const [prompt,role] of [['cash flows','Finance'],['product launch','Business'],['debug JavaScript','Developer'],['rewrite this memo','Writer']]){
    const roles=specialists(prompt).map(r=>r.name);
    assert.deepEqual(roles,['Research',role]);
  }
});
test('reviewer checks exact source quotations, decimal equations and syntax without executing output',async()=>{
  const {reviewIssue}=await import('../server/scout/scout-checks.mjs');
  for(const item of ['[Source: Fake]','[Source: Approved sales] “Revenue is 121.”','1 + 2 = 2','0 ÷ 0 = 0',
     '```json\n{"not":}\n```','```js\nconst value = ;\n```'])assert.ok(reviewIssue(item,body.context),item);
  for(const item of ['[Source: Approved sales] “Revenue is 120.”','0.1 + 0.2 = 0.3','1 ÷ 3 = 0.333',
     '```js\nthrow Error("This code must never run");\n```','```json\n{"yes":true}\n```'])assert.equal(reviewIssue(item,body.context),undefined,item);
  for(const fix of [true,false]){
    let count=0;
    const {dispatch}=harness(async()=>({text:++count===3 && fix?'[Source: Approved sales] “Revenue is 120.”':'[Source: Fake] “Revenue is 500.”'}));
    const result=await dispatch(body);
    assert.equal(count,3);
    assert.equal(result.state,fix?'done':'failed');
    assert.doesNotMatch(JSON.stringify(result),/Fake/);
  }
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {scoutJobs} from '../server/scout/scout-jobs.mjs';

function runner(model){
  const jobs=scoutJobs();
  let worker;
  const invoke=(workspaceAccount,action,body,id='')=>jobs({
    method:body?'POST':'GET',headers:{'content-type':'application/json'},url:'/api/assistant/'+action+'?id='+id,
    workspaceAccount,body,scoutWaitUntil:pending=>worker=pending
  },'/api/assistant/'+action,(status,value)=>({status,...value}),model);
  return {invoke,finish:()=>worker};
}
const task={model:'test',reasoningEffort:'high',prompt:'Write a plan',context:'Some source data'};

test('A cancelled draft does not start verification, leak across accounts or return late',async()=>{
  const pause=Promise.withResolvers();
  let calls=0;
  const {invoke,finish}=runner(async(req,res,path,reply)=>{
    calls++;
    await pause.promise;
    return reply(200,{text:'private'});
  });
  const {id,status}=await invoke('A','jobs',task);
  assert.equal(status,202);
  assert.equal((await invoke('B','job',null,id)).status,404);
  assert.equal((await invoke('B','cancel-job',{id})).status,409);
  assert.equal((await invoke('A','job',null,id)).state,'working');
  assert.equal((await invoke('A','cancel-job',{id})).state,'cancelled');
  pause.resolve();
  await finish();
  assert.equal(calls,1);
  const receipt=await invoke('A','job',null,id);
  assert.equal(receipt.state,'cancelled');
  assert.equal(receipt.text,undefined);
});

test('Worker runs two tool-free passes, handles a failed review and returns only the final result',async()=>{
  for(const failure of [false,true]){
    let count=0;
    const {invoke,finish}=runner(async(req,res,path,reply)=>{
      assert.equal(req.scoutDraft,true);
      assert.equal(req.body.allowActions,undefined);
      assert.equal(req.body.context,task.context);
      assert.equal(req.body.model,task.model);
      assert.equal(req.body.reasoningEffort,task.reasoningEffort);
      if(!count++)return reply(200,{text:'first try'});
      assert.equal(req.body.messages[1].content,'first try');
      return failure?reply(503,{error:'Busy'}):reply(200,{text:'revised'});
    });
    const {id}=await invoke('A','jobs',task);
    await finish();
    const result=await invoke('A','job',null,id);
    assert.equal(count,2);
    assert.equal(result.state,failure?'failed':'done');
    assert.equal(result.text,failure?undefined:'revised');
    assert.equal(result.context,undefined);
    assert.equal((await invoke('A','cancel-job',{id})).status,409);
  }
});

test('Independent review keeps two analyses separate until the final tool-free pass',async()=>{
  const calls=[];
  const {invoke,finish}=runner(async(req,res,path,reply)=>{
    calls.push(req.body);
    assert.equal(req.scoutDraft,true);
    assert.equal(req.body.allowActions,undefined);
    return reply(200,{text:['evidence report','risk report','verified answer'][calls.length-1]});
  });
  const {id}=await invoke('A','jobs',{...task,independentReview:true});
  await finish();
  assert.equal((await invoke('A','job',null,id)).text,'verified answer');
  assert.equal(calls.length,3);
  assert.match(calls[0].messages[0].content,/Analyze the evidence/);
  assert.match(calls[1].messages[0].content,/Independently check/);
  assert.equal(calls[1].messages.length,1);
  assert.match(calls[2].messages[1].content,/evidence report[\s\S]+risk report/);
  assert.ok(calls.every(c=>c.context===task.context));
});

test('Reject empty, malformed or unbounded requests before starting any work',async()=>{
  const {invoke,finish}=runner(()=>assert.fail('unexpected model call'));
  for(const input of [{},{...task,context:'x'.repeat(40001)},{...task,prompt:' '},{...task,model:'local'}])
    assert.equal((await invoke('A','jobs',input)).status,400);
  assert.equal((await invoke('A','job',null,'bad-id')).status,400);
  assert.equal(finish(),undefined);
});

test('a lost submission response is recoverable by the original account without replaying work',async()=>{
  const release=Promise.withResolvers();
  let calls=0;
  const {invoke,finish}=runner(async(req,res,path,reply)=>{
    calls++;
    await release.promise;
    return reply(200,{text:'Reviewed'});
  });
  const requestId=crypto.randomUUID();
  const payload={...task,requestId,origin:'voice'};
  assert.equal((await invoke('A','jobs',{...payload,requestId:'invalid'})).status,400);
  const submitted=await Promise.all([invoke('A','jobs',payload),invoke('A','jobs',payload)]);
  assert.deepEqual(submitted.map(r=>r.status).sort(),[202,409]);
  assert.equal(submitted.find(r=>r.status===202).id,requestId);
  assert.equal((await invoke('B','job',null,requestId)).status,404);
  assert.equal((await invoke('A','job',null,requestId)).state,'working');
  release.resolve();
  await finish();
  assert.equal((await invoke('A','jobs',payload)).status,409);
  assert.equal((await invoke('A','job',null,requestId)).text,'Reviewed');
  assert.equal(calls,2);
});

test('Hosted Scout routes keep drafts private and deliver the verified result across requests',async t=>{
  const env={
    SYNCHRONOUS_FILES_SUPABASE_URL:'https://store.example.test',
    SYNCHRONOUS_FILES_SUPABASE_SECRET:'fixture',
    OPENAI_API_KEY:'fixture',
    SYNCHRONOUS_MODELS:'test'
  };
  for(const [name,value] of Object.entries(env)){
    const before=process.env[name];
    t.after(()=>{if(before===undefined)delete process.env[name];else process.env[name]=before;});
    process.env[name]=value;
  }
  const db=new Map();
  let count=0;
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const payload=JSON.parse(options.body);
    if(String(url).startsWith('https://store.example.test/')){
      const {operation,path,expected}=payload;
      const previous=db.get(path);
      if(operation==='meter')return Response.json({limited:false});
      if(operation==='read')return Response.json(previous || null);
      assert.equal(operation,'write');
      assert.equal(expected,previous?.etag || null);
      const row={value:payload.payload,etag:(expected||0)+1};
      db.set(path,row);
      return Response.json(row);
    }
    assert.equal(String(url),'https://api.openai.com/v1/responses');
    assert.equal(payload.tools,undefined);
    if(count){
      assert.match(payload.input.at(-1).content,/Original assignment:\nWrite a plan/);
      assert.match(payload.input.at(-1).content,/Draft:\nDraft/);
    }
    return Response.json({output:[{content:[{type:'output_text',text:count++?'Verified result':'Draft'}]}]});
  });
  const {default:handler}=await import('../deploy/collab.mjs');
  const call=async(action,user,id='',body,origin='https://briq.test')=>{
    const req={briqAccountId:user,url:'/api/collab?space=files&action=scout-'+action+'&id='+id,method:body?'POST':'GET',
      headers:{host:'briq.test',origin,'content-type':'application/json'},body};
    const res={setHeader(){},end(value){this.value=JSON.parse(value);}};
    await handler(req,res);
    return {status:res.statusCode,...res.value};
  };
  assert.equal((await call('jobs',undefined,'',task)).status,401);
  assert.equal((await call('jobs','user-a','',task,'https://other.test')).status,403);
  const job=await call('jobs','user-a','',task);
  assert.equal(job.status,202);
  assert.equal((await call('job','user-b',job.id)).status,404);
  for(let i=0;i<40;i++){
    const result=await call('job','user-a',job.id);
    if(result.state==='working'){await new Promise(resolve=>setTimeout(resolve,5));continue;}
    assert.equal(result.text,'Verified result',JSON.stringify(result));
    assert.equal(count,2);
    assert.ok(!JSON.stringify([...db.values()]).includes(task.context));
    return;
  }
  assert.fail('Hosted job never completed');
});

for(const origin of ['text','voice']){
  test(origin+' background status survives a model retry and hides the review checkpoint',async()=>{
    const reviewing=Promise.withResolvers(),release=Promise.withResolvers();
    let calls=0;
    const {invoke,finish}=runner(async(req,res,path,reply)=>{
      if(++calls===1)return reply(503,{modelBusy:true});
      req.scoutMeasureUsage({measured:1,input:17,output:3,cached:9});
      if(!req.scoutReview)return reply(200,{text:'Private material'});
      reviewing.resolve();
      await release.promise;
      return reply(200,{text:'Checked'});
    });
    const {id}=await invoke('A','jobs',{...task,origin});
    await reviewing.promise;
    try{
      const live=await invoke('A','job',null,id);
      assert.equal(live.origin,origin);
      assert.equal(live.phase,'Verifying');
      assert.equal(live.retries,1);
      assert.equal(live.stepCount,1);
      assert.equal(live.usage.tokens,20);
      assert.equal(live.draft,undefined);
      assert.equal(live.identity,undefined);
      assert.ok(!JSON.stringify(live).includes('Private material'));
      assert.equal((await invoke('B','job',null,id)).status,404);
    }finally{release.resolve();}
    await finish();
    const result=await invoke('A','job',null,id);
    assert.equal(result.usage.tokens,40);
    assert.equal(result.elapsedMs,result.finishedAt-result.at);
    assert.equal(result.stepCount,2);
    assert.equal(result.text,'Checked');
  });

  test(origin+' interrupted worker times out without replaying its private draft',async t=>{
    let clock=Date.now();
    t.mock.method(Date,'now',()=>clock);
    const reviewing=Promise.withResolvers(),release=Promise.withResolvers();
    const {invoke,finish}=runner(async(req,res,path,reply)=>{
      if(!req.scoutReview)return reply(200,{text:'Private draft'});
      reviewing.resolve();
      await release.promise;
      return reply(200,{text:'Late'});
    });
    const {id}=await invoke('A','jobs',{...task,origin});
    await reviewing.promise;
    clock+=160000;
    release.resolve();
    await finish();
    const result=await invoke('A','job',null,id);
    assert.equal(result.state,'failed');
    assert.equal(result.resumable,true);
    assert.equal(result.elapsedMs,150000);
    assert.equal(result.text,undefined);
    assert.equal(result.draft,undefined);
    assert.equal((await invoke('A','cancel-job',{id})).status,409);
  });
}

test('background workers stop on permanent errors, truncated replies and failed verification',async()=>{
  for(const problem of [{retryable:false},{verificationFailed:true},{incomplete:true},{rejectedTool:true}]){
    let calls=0;
    const {invoke,finish}=runner(async(req,res,path,reply)=>{
      calls++;
      return reply(502,{...problem,error:'Held for review.'});
    });
    const {id}=await invoke('A','jobs',task);
    await finish();
    assert.equal(calls,1);
    assert.equal((await invoke('A','job',null,id)).state,'failed');
  }
});

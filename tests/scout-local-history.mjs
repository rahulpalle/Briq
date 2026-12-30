import {test} from 'node:test';
import {randomBytes} from 'node:crypto';
import {tmpdir} from 'node:os';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {isBuiltin} from 'node:module';
import assert from 'node:assert/strict';
import {localJobHistory} from '../server/scout/local-job-history.mjs';
import {scoutJobs} from '../server/scout/scout-jobs.mjs';

test('local opt-in preserves results and makes interrupted drafts resumable without replay',
    {skip:!isBuiltin('node:sqlite')},async t=>{
  const dir=await mkdtemp(join(tmpdir(),'scout-history-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const secret=randomBytes(32);
  let store=localJobHistory(dir,()=>secret);
  let handler=scoutJobs();
  const task={model:'fixture',prompt:'Make a private plan',context:'Context private to this device'};
  const partial='Private revision that needs review',final='Verified private reply';
  let requests=0;
  const never=new Promise(()=>{});
  const reached=Promise.withResolvers();
  async function model(req,res,path,reply){
    if(++requests===1)return reply(200,{text:partial});
    assert.equal(req.body.messages[1].content,partial);
    if(requests===2){reached.resolve();return never;}
    return reply(200,{text:final});
  }
  const run=(body,id,workspaceAccount='test')=>handler({method:body?'POST':'GET',workspaceAccount,
      headers:{'content-type':'application/json'},body,scoutJobStore:store,url:'/api/assistant/job?id='+id},
    body?'/api/assistant/jobs':'/api/assistant/job',(status,result)=>({status,...result}),model);
  const job=await run(task);
  assert.equal(job.status,202);
  await reached.promise;
  const live=await run(null,job.id);
  assert.equal(live.state,'working');
  assert.equal(live.draft,undefined);
  store=localJobHistory(dir,()=>secret);
  handler=scoutJobs();
  assert.equal((await run(null,job.id,'other')).status,404);
  const interrupted=await run(null,job.id);
  assert.equal(interrupted.resumable,true);
  assert.equal(interrupted.state,'failed');
  assert(!JSON.stringify(interrupted).includes(partial));
  assert.equal((await run({...task,requestId:job.id})).status,409);
  assert.equal(requests,2);
  const resumed=await run({...task,resumeId:job.id});
  for(let i=0;i<40&&(await run(null,resumed.id)).state==='working';i++)
    await new Promise(r=>setTimeout(r,20));
  store=localJobHistory(dir,()=>secret);
  assert.equal((await run(null,resumed.id)).text,final);
  assert.equal(requests,3);
  const bytes=await readFile(join(dir,'scout-history.sqlite'));
  for(const s of [task.prompt,task.context,partial,final])assert(!bytes.includes(s));
  const first=await store.write('other',{state:'working'});
  await assert.rejects(store.write('other',{state:'cancelled'},{ifMatch:'stale'}),{status:412});
  await store.write('other',{state:'cancelled'},{ifMatch:first.etag,ttlDays:0});
  assert.equal(await store.read('other'),null);
});

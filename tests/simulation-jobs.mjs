import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createFsCollabStore} from '../deploy/collab-fs.mjs';
import {createSimulationJobs} from '../deploy/simulation-jobs.mjs';
import {simulationBlobCas} from '../deploy/simulation-blob-cas.mjs';

const ACCOUNT='97f33cb4-f568-4a89-bcc5-3d2744246255';
const ORIGIN='https://briq.example';
const wait=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
  return {id:randomUUID(),name:'Analysis batch',snapshots:[
    {id:randomUUID(),name:'Legacy balance',initial:100,inflow:10,outflow:3,rate:0,periods:20},
    {id:randomUUID(),name:'Inventory',templateId:'inventory-forecast',
      settings:{initial:500,inflow:80,outflow:90,rate:0,periods:12},mode:'fixed',threshold:100,variation:0,samples:10,seed:42}
  ]};
}
async function harness(t,overrides){
  const directory=await mkdtemp(join(tmpdir(),'briq-durable-jobs-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const plain=createFsCollabStore(directory),active=[];
  const store=overrides?overrides(plain):plain;
  const service=createSimulationJobs({store,secret:'server-test-secret',body:async req=>req.payload,
    json:(res,value)=>{res.value=value;},background:promise=>active.push(promise)});
  async function call(action,{owner=ACCOUNT,id,method='GET',payload,secret,params={}}={}){
    const url=new URL('/api/collab',ORIGIN);
    url.searchParams.set('action',action);
    if(id)url.searchParams.set('id',id);
    for(const [name,value] of Object.entries(params))url.searchParams.set(name,value);
    const req={headers:{host:'briq.example',origin:ORIGIN,...(secret?{authorization:'Bearer '+secret}:{})},method,payload};
    const res={statusCode:200};
    await service.handler(req,res,url,owner);
    return res;
  }
  return {plain,service,active,call};
}
test('accepted work finishes without browser traffic and repeated submissions keep the same cases',async t=>{
  const {active,call}=await harness(t);
  const batch=fixture();
  const parentRunId=randomUUID();
  batch.snapshots[1]={...batch.snapshots[1],parentRunId,decisionQuestion:'Will inventory cover the next delivery?'};
  const response=await call('submit',{method:'POST',payload:batch});
  assert.equal(response.statusCode,202);
  assert.equal(response.value.job.status,'queued');
  await call('submit',{method:'POST',payload:batch});
  await Promise.all(active);
  const {job}=(await call('job',{id:batch.id})).value;
  assert.equal(job.status,'completed');
  assert.equal(job.results.length,2);
  assert.deepEqual(job.results.map(row=>row.id),batch.snapshots.map(row=>row.id));
  assert.equal(job.results[1].analysis.end[1],380);
  assert.equal(job.snapshots[1].decisionQuestion,batch.snapshots[1].decisionQuestion);
  assert.equal(job.results[1].parentRunId,parentRunId);
  await assert.rejects(call('job',{id:batch.id,owner:randomUUID()}),{status:404});
});
test('pause preserves saved cases and resume processes only the remaining cases',async t=>{
  let release,blocked=false;
  const gate=new Promise(resolve=>{release=resolve;});
  const {call,active,plain}=await harness(t,store=>({...store,async write(path,value,options){
    if(!blocked&&value.results?.length===2&&value.status==='completed'){blocked=true;await gate;}
    return store.write(path,value,options);
  }}));
  const batch=fixture();
  try{
    await call('submit',{method:'POST',payload:batch});
    while(!blocked){
      const row=await plain.read('simulation-jobs/'+ACCOUNT+'/'+batch.id);
      assert.notEqual(row?.value.status,'failed',row?.value.error);
      await wait();
    }
    const result=(await call('pause',{method:'POST',id:batch.id})).value.job;
    assert.equal(result.status,'paused');
    assert.equal(result.results.length,1);
    release();
    await Promise.all(active);
    await call('resume',{method:'POST',id:batch.id});
    await Promise.all(active);
    const {job}=(await call('job',{id:batch.id})).value;
    assert.equal(job.status,'completed');
    assert.equal(job.results.length,2);
    assert.equal(job.results[0].updated,result.results[0].updated);
  }finally{release();}
});
test('scheduler recovers a stale lease from a saved checkpoint',async t=>{
  const {call,plain,active}=await harness(t);
  const batch=fixture(),path='simulation-jobs/'+ACCOUNT+'/'+batch.id;
  const {job}= (await call('submit',{method:'POST',payload:batch})).value;
  await Promise.all(active);
  const completed=(await plain.read(path)).value;
  await plain.write(path,{...completed,status:'running',results:completed.results.slice(0,1),
    revision:completed.revision+1,lease:{token:'old',until:Date.now()-100}});
  await plain.insert('simulation-pending/'+ACCOUNT+'/'+job.id,{id:job.id});
  await assert.rejects(call('recover'),{status:401});
  await call('recover',{secret:'server-test-secret'});
  await Promise.all(active);
  const recovered=(await plain.read(path)).value;
  assert.equal(recovered.status,'completed');
  assert.equal(recovered.results.length,2);
  assert.equal(recovered.results[0].updated,completed.results[0].updated);
});

test('recurring execution freezes its inputs and only starts one job for a due slot',async t=>{
  const {call,plain,active}=await harness(t);
  const id=randomUUID(),batch=fixture(),path='simulation-schedules/'+ACCOUNT+'/'+id;
  await call('schedule',{method:'POST',payload:{id,batch,frequency:'daily',firstAt:new Date(Date.now()+60000).toISOString(),muteSuccess:true}});
  const current=(await plain.read(path)).value;
  const due=Date.now()-500;
  await plain.write(path,{...current,nextAt:due});
  await Promise.all([call('recover',{secret:'server-test-secret'}),call('recover',{secret:'server-test-secret'})]);
  await Promise.all(active);
  const completed=(await plain.read('simulation-jobs/'+ACCOUNT+'/'+batch.id)).value;
  assert.equal(completed.status,'completed');
  assert.equal(completed.muteSuccess,true);
  assert.equal(completed.results.length,batch.snapshots.length);
  const saved=(await plain.read(path)).value;
  assert.equal(saved.lastRun,batch.id);
  assert.equal(saved.nextAt,due+86400000);
  const listed=(await call('list')).value.jobs;
  assert.equal(listed.length,1);
  await call('schedule-toggle',{method:'POST',id,payload:{enabled:false}});
  assert.equal((await call('schedule-list')).value.schedules[0].enabled,false);
});

test('cancellation is terminal and leaves completed case results available',async t=>{
  let release,blocked=false;
  const gate=new Promise(resolve=>{release=resolve;});
  const {call,active}=await harness(t,store=>({...store,async write(path,value,options){
    if(!blocked&&value.status==='completed'){blocked=true;await gate;}
    return store.write(path,value,options);
  }}));
  const batch=fixture();
  try{
    await call('submit',{method:'POST',payload:batch});
    while(!blocked)await wait();
    const cancelled=(await call('cancel',{method:'POST',id:batch.id})).value.job;
    assert.equal(cancelled.status,'cancelled');
    assert.equal(cancelled.results.length,1);
    release();await Promise.all(active);
    const resumed=(await call('resume',{method:'POST',id:batch.id})).value.job;
    assert.equal(resumed.status,'cancelled');
    assert.equal(resumed.results.length,1);
  }finally{release();}
});

test('24 hosted cases checkpoint using the management version without browser traffic',async t=>{
  const {call,active,plain}=await harness(t,plain=>simulationBlobCas({
    ...plain,
    async head(path){
      const entry=await plain.read(path);
      return entry&&{etag:entry.etag};
    },
    async read(path){
      const entry=await plain.read(path);
      return entry&&{...entry,etag:'"'+entry.etag+'"'};
    }
  }));
  const batch=fixture();
  batch.snapshots=Array.from({length:24},(_,index)=>({
    ...batch.snapshots[1],id:randomUUID(),name:'Case '+(index+1),mode:'monte',
    settings:{...batch.snapshots[1].settings,outflow:80+index},scenarioUpdated:1700000000000
  }));
  const response=await call('submit',{method:'POST',payload:batch});
  assert.equal(response.statusCode,202);
  assert.equal(response.value.job.status,'queued');
  await Promise.all(active);
  const {job}=(await call('job',{id:batch.id})).value;
  assert.equal(job.status,'completed');
  assert.deepEqual(job.results.map(row=>row.id),batch.snapshots.map(row=>row.id));
  const saved=(await plain.read('simulation-jobs/'+ACCOUNT+'/'+batch.id)).value;
  assert(saved.results.every(row=>row.stored&&!row.analysis));
  const summary=(await call('job',{id:batch.id,params:{view:'summary'}})).value.job;
  assert.equal(summary.done,24);
  assert.equal(summary.results,undefined);
  assert.equal(summary.snapshots[0].scenarioUpdated,1700000000000);
  const ids=[];
  let offset=0;
  do{
    const page=(await call('results',{id:batch.id,params:{offset}})).value;
    assert.equal(page.total,24);
    assert.equal(page.results.length,4);
    assert(page.results.every(row=>row.analysis?.pathOutcomes.length===10));
    ids.push(...page.results.map(row=>row.id));
    offset=page.next;
  }while(offset!==null);
  assert.deepEqual(ids,batch.snapshots.map(row=>row.id));
  await assert.rejects(call('results',{id:batch.id,owner:randomUUID()}),{status:404});
  await assert.rejects(call('results',{id:batch.id,params:{offset:-1}}),{status:400});
});


test('older inline results remain available through result pages',async t=>{
  const {call,plain,active}=await harness(t);
  const batch=fixture();
  await call('submit',{method:'POST',payload:batch});
  await Promise.all(active);
  const {job}=(await call('job',{id:batch.id})).value;
  const path='simulation-jobs/'+ACCOUNT+'/'+batch.id;
  const {value}=await plain.read(path);
  await plain.write(path,{...value,resultStorage:undefined,results:job.results});
  const page=(await call('results',{id:batch.id,params:{offset:1,limit:1}})).value;
  assert.deepEqual(page.results,[job.results[1]]);
  assert.equal(page.total,2);
  assert.equal(page.next,null);
});

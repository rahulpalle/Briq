import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createAgentSchedules} from '../deploy/agent-schedules.mjs';
import {createFsCollabStore} from '../deploy/collab-fs.mjs';
import {createScoutHandler} from '../scout-server.mjs';
import {dueOccurrence,detectEvents,watchState,cleanWorkspace} from '../agent-runtime.mjs';

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'agent-schedules-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const calls=[];
  const scout=createScoutHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,opts)=>{
    const payload=JSON.parse(opts.body);
    calls.push(payload);
    if(payload.tools && !payload.input[0].content.includes('Tool result list_tasks'))
      return Response.json({output:[{type:'function_call',name:'list_tasks',arguments:JSON.stringify({status:'open',query:''})}]});
    return Response.json({output:[{content:[{type:'output_text',text:'Result '+calls.length}]}]});
  }});
  const clock={now:Date.parse('2026-12-28T08:00:00Z')};
  const pending=[];
  const service=createAgentSchedules({store:createFsCollabStore(dir),body:async req=>req.body,json:(res,value)=>{res.value=value;},
    background:task=>pending.push(task),scout:()=>scout,secret:'secret',now:()=>clock.now});
  const owner=randomUUID();
  const call=async(action,body,who=owner,headers={})=>{
    const req={method:body?'POST':'GET',headers:{host:'briq.test',origin:'https://briq.test',...headers},body};
    const res={statusCode:200};
    try{await service.handler(req,res,new URL('https://briq.test/?action='+action),who);}
    catch(error){return {status:error.status,error:error.message};}
    await Promise.all(pending.splice(0));
    return {status:res.statusCode,...res.value};
  };
  return {call,clock,calls,owner};
}
const workspace={label:'Entire workspace',files:[{id:'f1',name:'Plan',type:'Note',updated:1,text:'Launch in May'}],
  tasks:[{id:'t1',title:'Confirm venue',board:'Launch',status:'To do'}],events:[]};
const agent=extra=>({id:randomUUID(),name:'Brief',task:'Brief me',prompt:'Brief me',model:'fixture',timeZone:'UTC',
  schedule:{repeat:'daily',time:'09:00',day:1,since:Date.parse('2026-12-28T08:00:00Z')},workspace,...extra});

test('Schedules run on the server without a browser and remember earlier results',async t=>{
  const {call,clock,calls}=await fixture(t);
  const item=agent();
  assert.equal((await call('sync',item)).status,200);
  assert.equal((await call('dispatch',null,null)).status,401);
  assert.equal((await call('dispatch',null,null,{authorization:'Bearer secret'})).status,202);
  assert.equal(calls.length,0);
  clock.now=Date.parse('2026-12-28T09:05:00Z');
  await call('dispatch',null,null,{authorization:'Bearer secret'});
  await call('dispatch',null,null,{authorization:'Bearer secret'});
  const {results}=await call('status');
  assert.equal(results.length,1);
  assert.equal(results[0].state,'done');
  assert.deepEqual(results[0].steps,['list_tasks']);
  assert.ok(calls[1].input[0].content.includes('Confirm venue'));
  assert.deepEqual(calls[0].tools.map(tool=>tool.name),['search_files','read_files','list_tasks','read_calendar']);
  assert.equal((await call('status',null,randomUUID())).results.length,0);
  await call('ack',{agent:item.id,ids:[results[0].id]});
  assert.equal((await call('status')).results.length,0);

  await call('sync',{...item,workspace:{...workspace,tasks:[{...workspace.tasks[0],status:'Done'}]}});
  clock.now=Date.parse('2026-12-29T09:05:00Z');
  await call('tick',{});
  const next=calls.findLast(payload=>payload.input[0].content.includes('changesSinceLastRun'));
  assert.ok(next.input[0].content.includes('moved from To do to Done'));
  assert.ok(next.tools.some(tool=>tool.name==='previous_runs'));
  await call('remove',{id:item.id});
  assert.equal((await call('status')).agents.length,0);
});

test('Event triggers fire once for new activity',async t=>{
  const {call,clock}=await fixture(t);
  const item=agent({schedule:null,trigger:{event:'task_added',since:clock.now}});
  await call('sync',item);
  await call('tick',{});
  assert.equal((await call('status')).results.length,0);
  await call('sync',{...item,workspace:{...workspace,tasks:[...workspace.tasks,{id:'t2',title:'Book catering',board:'Launch'}]}});
  await call('tick',{});
  clock.now+=3600000;
  await call('tick',{});
  const {results}=await call('status');
  assert.equal(results.length,1);
  assert.match(results[0].reason,/Book catering/);
});

test('Requests are validated and isolated',async t=>{
  const {call}=await fixture(t);
  assert.equal((await call('sync',agent(),null)).status,401);
  assert.equal((await call('sync',agent({model:'personal:x'}))).status,400);
  assert.equal((await call('sync',agent({schedule:null}))).status,400);
  assert.equal((await call('sync',agent(),randomUUID(),{origin:'https://evil.test'})).status,403);
});

test('Occurrences respect time zones and weekdays',()=>{
  const plan={repeat:'weekdays',time:'09:00',day:1,since:0};
  // Monday 2026-12-28 15:30 UTC is 09:30 in Chicago.
  assert.equal(dueOccurrence(plan,'America/Chicago',Date.parse('2026-12-28T15:30:00Z')).day,'2026-12-28');
  assert.equal(dueOccurrence(plan,'America/Chicago',Date.parse('2026-12-28T14:30:00Z')),null);
  const data=cleanWorkspace({events:[{id:'m',title:'Sync',type:'meeting',when:'2026-12-28T09:00',startAt:1000,endAt:5000}]});
  assert.equal(detectEvents('meeting_ended',watchState(data,'UTC',2000),data,'UTC',6000).length,1);
});

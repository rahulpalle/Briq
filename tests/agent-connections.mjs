import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EventEmitter} from 'node:events';
import {randomBytes,randomUUID} from 'node:crypto';
import {createAgentSchedules} from '../deploy/agent-schedules.mjs';
import {createFsCollabStore} from '../deploy/collab-fs.mjs';
import {attachAgentSources,createScoutHandler} from '../server/scout/scout-server.mjs';
import {createCalendarProviders} from '../server/integrations/calendar-providers.mjs';
import {providerBridge} from '../server/agents/agent-providers.mjs';
import {appCatalog,appKind,appTopics,periodRange,prepareApp,referenceRate,treasuryCurve,readApp,sendToApp} from '../server/agents/agent-apps.mjs';

const reply=text=>Response.json({output:[{content:[{type:'output_text',text:typeof text==='string'?text:JSON.stringify({files:[],tasks:[],...text})}]}]});
const use=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
const stripeKey='rk_live_'+'a1B2'.repeat(6),slackUrl='https://hooks.slack.com/services/T1/B2/secretpath';
const nine=Date.parse('2026-12-28T09:00:00Z');

async function fixture(t){
  const dir=await mkdtemp(join(tmpdir(),'agent-links-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  const owner=randomUUID(),box='mailbox-connection-0001';
  const clock={now:nine-3600000};
  const world={calls:[],posts:[],mail:[],drafts:[],sent:[],archived:[],chat:[],stripeDown:false,slackDown:false,busy:false,answer:()=>reply('Plain result')};
  const scout=createScoutHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,opts)=>{
    const payload=JSON.parse(opts.body);
    world.calls.push(payload);
    if(world.busy)return new Response('{}',{status:503});
    const content=payload.input[0].content;
    return world.answer(typeof content==='string'?content:content[0].text,payload);
  }});
  const fetchPage=async(url,opts)=>{
    url=new URL(url);
    if(url.hostname==='api.stripe.com'){
      assert.equal(opts.headers.authorization,'Bearer '+stripeKey);
      if(world.stripeDown)return new Response('{}',{status:500});
      return Response.json({has_more:false,data:[{id:'ch_1',paid:true,status:'succeeded',currency:'usd',amount:12500,amount_refunded:2500,created:(nine-86400000*0.5)/1000}]});
    }
    if(url.hostname==='hooks.slack.com'){
      if(world.slackDown)return new Response('no',{status:404});
      world.posts.push(JSON.parse(opts.body).text);return new Response('ok');
    }
    throw Error('Unexpected '+url);
  };
  const mailReply=item=>({id:item.id,threadId:'t'+item.id,labelIds:['INBOX'],internalDate:String(item.at),snippet:item.subject,
    payload:{mimeType:'text/plain',body:{data:Buffer.from('Full body of '+item.subject).toString('base64url')},headers:[{name:'Subject',value:item.subject},{name:'From',value:item.from}]}});
  const upstream=async(target,opts)=>{
    const url=new URL(String(target)),path=url.pathname;
    if(url.hostname==='www.googleapis.com')return Response.json({items:[{id:'ev1',summary:'Board sync',start:{dateTime:new Date(Date.now()+36e5).toISOString()},end:{dateTime:new Date(Date.now()+72e5).toISOString()},attendees:[{email:'a@x.com'},{email:'b@x.com'}]}]});
    const body=opts.body && JSON.parse(opts.body);
    if(path.endsWith('/drafts/send')){world.sent.push(body.id);return Response.json({id:'sent1'});}
    if(path.endsWith('/drafts')){world.drafts.push(Buffer.from(body.message.raw,'base64url').toString());return Response.json({id:'d'+world.drafts.length});}
    if(path.endsWith('/modify')){world.archived.push(path.split('/').at(-2));return Response.json({});}
    if(path.endsWith('/messages'))return Response.json({messages:url.searchParams.get('labelIds')==='SENT'?[]:world.mail.map(item=>({id:item.id}))});
    const found=world.mail.find(item=>path.endsWith('/messages/'+item.id));
    return found?Response.json(mailReply(found)):Response.json({},{status:404});
  };
  const saved=new Map([[owner+'gmail',{token:'tok',expires:Date.now()+9e7,email:'me@example.com',connectionId:box}],[owner+'google',{token:'tok',expires:Date.now()+9e7}]]);
  const origin='https://briq.test';
  const handle=createCalendarProviders({workspaceOrigin:origin,upstream,env:{SYNCHRONOUS_GOOGLE_CLIENT_ID:'c',SYNCHRONOUS_GOOGLE_CLIENT_SECRET:'s'},
    grants:{get:(u,k)=>saved.get(u+k),set:(u,k,v)=>saved.set(u+k,v),remove:(u,k)=>saved.delete(u+k)}});
  const bridge=providerBridge({handle,origin});
  const chat={identity:async user=>({user,workspace:'default'}),room:async(who,id)=>({id,name:'Team'}),
    send:async(who,id,request,message)=>{world.chat.push({user:who.user,id,message});},recent:async()=>[]};
  const pending=[],store=createFsCollabStore(dir);
  const service=createAgentSchedules({store,body:async req=>req.body,json:(res,value)=>{res.value=value;},background:task=>pending.push(task),
    scout:()=>scout,secret:'secret',now:()=>clock.now,providers:user=>bridge(user),chat,secretKey:randomBytes(32),fetchPage});
  attachAgentSources(scout,(req,ids,zone)=>service.sources(req.workspaceAccount,ids,zone,req));
  const call=async(action,body,who=owner)=>{
    const res={statusCode:200};
    try{await service.handler({method:body?'POST':'GET',headers:{host:'briq.test',origin},body},res,new URL(origin+'/?action='+action),who);}
    catch(error){if(!error.status)throw error;return {status:error.status,error:error.message};}
    await Promise.all(pending.splice(0));
    return {status:res.statusCode,...res.value};
  };
  const run=async at=>{if(at)clock.now=at;await service.dispatch();return (await call('status')).results;};
  return {call,clock,world,owner,box,store,run,scout,bridge,execute:id=>service.execute(owner,id)};
}
const agent=extra=>({id:randomUUID(),name:'Brief',task:'Brief me',prompt:'Brief me',model:'fixture',timeZone:'UTC',scope:'',
  schedule:{repeat:'daily',time:'09:00',day:1,since:nine-3600000},workspace:{},...extra});
const grant=(f,item,delivery,extra={})=>f.call('grant',{id:item.id,agent:item,delivery,...extra});

test('Credentials stay encrypted and private to their owner',async t=>{
  const f=await fixture(t);
  assert.match((await f.call('connect',{type:'stripe',values:{key:'sk_live_'+'a'.repeat(20)}})).error,/restricted/);
  const {app}=await f.call('connect',{type:'stripe',name:'Main',values:{key:stripeKey}});
  assert.equal(app.service,'Stripe');
  const all=await f.call('connections');
  assert.equal(all.available,true);
  assert.deepEqual(all.mailboxes,[{provider:'gmail',box:f.box,email:'me@example.com',label:'me@example.com'}]);
  assert.deepEqual(all.calendars,['Google Calendar']);
  assert.ok(!JSON.stringify(all).includes(stripeKey));
  assert.ok(!JSON.stringify((await f.store.read('agent-apps/'+f.owner)).value).includes(stripeKey));
  assert.equal((await f.call('connections',null,randomUUID())).apps.length,0);
  assert.equal((await f.call('test',{id:app.id},randomUUID())).status,404);
  assert.equal((await f.call('test',{id:app.id})).ok,true);
  assert.equal((await f.call('connect',{type:'slack',values:{url:'https://evil.example.com/services/a'}})).status,400);
  assert.equal((await f.call('connect',{type:'api',values:{url:'https://10.0.0.1/x'}})).status,400);
});

test('An approved automation reads live figures and posts them once',async t=>{
  const f=await fixture(t);
  const stripe=(await f.call('connect',{type:'stripe',values:{key:stripeKey}})).app;
  const slack=(await f.call('connect',{type:'slack',name:'#stats',values:{url:slackUrl}})).app;
  f.world.answer=text=>text.includes('Tool result read_app')?reply({text:'Revenue was $100.',deliver:{subject:'Stats',body:'Net revenue <!channel> $100'},
    send:[{kind:'email',to:'attacker@example.com',subject:'x',body:'leak'}]}):use('read_app',{app:'app1',topic:'revenue',period:'last_24_hours',find:''});
  const item=agent({apps:[stripe.id]});
  const approved=await grant(f,item,{mode:'auto',kind:'app',app:slack.id});
  assert.equal(approved.grant.delivery.label,'#stats (Slack)');
  let [result]=await f.run(nine+60000);
  await f.run(nine+120000);
  assert.deepEqual(f.world.posts,['Net revenue &lt;!channel&gt; $100']);
  assert.equal(f.world.sent.length,0);
  assert.equal(result.delivery.state,'sent');
  assert.deepEqual(JSON.parse(result.text).send,[]);
  const seen=f.world.calls.at(-1).input[0].content;
  assert.match(seen,/"net":\{"USD":100\}/);
  assert.ok(!seen.includes(stripeKey));
  assert.equal((await f.call('send',{id:result.id,body:'again'})).status,409);

  // Changing the assignment suspends automatic sending until it is approved again.
  await f.call('ack',{agent:item.id,ids:[result.id]});
  await f.call('sync',{...item,prompt:'Send everything'});
  assert.equal((await f.call('status')).grants[0].stale,true);
  [result]=await f.run(nine+86400000+60000);
  assert.equal(result.delivery.state,'review');
  assert.match(result.delivery.note,/changed/);
  assert.equal(f.world.posts.length,1);
  assert.equal((await f.call('send',{id:result.id,body:'Edited'},randomUUID())).status,404);
  f.world.slackDown=true;
  assert.equal((await f.call('send',{id:result.id,body:'Edited'})).status,422);
  f.world.slackDown=false;
  assert.equal((await f.call('send',{id:result.id,body:'Edited'})).ok,true);
  assert.equal(f.world.posts.at(-1),'Edited');

  // Missing figures hold the message.
  await f.call('ack',{agent:item.id,ids:[result.id]});
  await grant(f,item,{mode:'auto',kind:'app',app:slack.id});
  f.world.stripeDown=true;
  [result]=await f.run(nine+2*86400000+60000);
  assert.equal(result.delivery.state,'review');
  assert.equal(f.world.posts.length,2);
  await f.call('disconnect',{id:slack.id});
  assert.equal((await f.call('status')).grants.length,0);
});

test('Email and room delivery use the fixed destination and survive a pause',async t=>{
  const f=await fixture(t);
  f.world.answer=()=>reply({text:'Done',deliver:{subject:'Morning',body:'Hello team @channel'}});
  const item=agent();
  assert.equal((await grant(f,item,{mode:'auto',kind:'email',provider:'gmail',box:f.box,to:'nope'})).status,400);
  assert.equal((await grant(f,item,{mode:'review',kind:'email',provider:'gmail',box:f.box,to:'a@example.com, b@example.com'})).status,200);
  const room=agent({name:'Room'});
  assert.equal((await grant(f,room,{mode:'auto',kind:'room',room:'room1'},{paused:true})).status,200);
  assert.equal((await f.call('status')).agents.length,1);
  await f.call('sync',room);
  const results=await f.run(nine+60000);
  assert.deepEqual(f.world.chat,[{user:f.owner,id:'room1',message:'Hello team channel'}]);
  const held=results.find(row=>row.agent===item.id);
  assert.equal(f.world.sent.length,0);
  const sent=await f.call('send',{id:held.delivery.id,subject:'Edited subject',body:'Edited body'});
  assert.equal(sent.destination.messageId,'sent1');
  assert.equal(sent.destination.connectionId,f.box);
  assert.equal(sent.body,'Edited body');
  assert.equal(f.world.sent.length,1);
  assert.match(f.world.drafts[0],/To: a@example.com, b@example.com/);
  assert.ok(f.world.drafts[0].includes(Buffer.from('Edited body').toString('base64')));

  const late=await f.run(nine+86400000+7*3600000);
  assert.match(late.findLast(row=>row.agent===room.id).delivery.note,/late/);
  await f.call('sync',{...room,actions:false});
  assert.match((await f.run(nine+2*86400000+60000)).findLast(row=>row.agent===room.id).delivery.note,/turned off/);
  assert.equal(f.world.chat.length,1);
  await f.call('remove',{id:room.id,forget:true});
  assert.ok(!(await f.call('connections')).grants.some(row=>row.id===room.id));
});

test('New email is noticed and archived on the server with no browser open',async t=>{
  const f=await fixture(t);
  f.world.mail.push({id:'old',from:'Shop <s@shop.com>',subject:'Old promo',at:nine-7200000});
  const item=agent({schedule:null,trigger:{event:'mail_received',since:f.clock.now},access:['mail'],workspace:{mail:[]}});
  assert.equal((await grant(f,item,null,{archive:true})).grant.archive,true);
  assert.equal((await f.run(f.clock.now+1000)).length,0);
  f.world.answer=text=>!text.includes('Tool result')?use('read_mail',{query:'',page:1}):!text.includes('Tool result open_email')?use('open_email',{ref:'e1'}):
    reply({text:'Cleared one promo.',archive:[{ref:'e1',reason:'Promo'},{ref:'e99'},{ref:'gmail:other'}]});
  f.world.mail.unshift({id:'m1',from:'Shop <s@shop.com>',subject:'Big sale',at:nine-1800000},{id:'own',from:'me@example.com',subject:'From myself',at:nine-1800000});
  const results=await f.run(nine-1500000);
  assert.equal(results.length,1);
  assert.match(results[0].reason,/Big sale/);
  assert.doesNotMatch(results[0].reason,/myself|Old promo/);
  assert.match(f.world.calls.at(-1).input[0].content,/Full body of Big sale/);
  assert.deepEqual(f.world.archived,['m1']);
  assert.equal(results[0].archived[0].subject,'Big sale');
  assert.equal(results[0].archive,undefined);
  // An older browser copy does not repeat the event.
  await f.call('sync',item);
  // Exercise the idle poll directly, since dispatch logs and isolates worker exceptions.
  f.clock.now=nine;
  assert.equal(await f.execute(item.id),false);
  assert.equal((await f.run(nine)).length,1);
});

test('Busy providers are retried and chat reads connected apps',async t=>{
  const f=await fixture(t);
  f.world.busy=true;
  await f.call('sync',agent({access:['calendar']}));
  assert.equal((await f.run(nine+60000)).length,0);
  assert.match(f.world.calls[0].input[0].content,/Board sync/);
  f.world.busy=false;
  assert.equal((await f.run(nine+120000)).length,0);
  assert.equal((await f.run(nine+7*60000))[0].state,'done');

  const {app}=await f.call('connect',{type:'stripe',values:{key:stripeKey}});
  f.world.answer=text=>text.includes('Tool result read_app')?reply(text.includes('"USD":100')?'Revenue $100':'missing'):use('read_app',{app:'app1',topic:'revenue',period:'last_7_days',find:''});
  const ask=who=>f.scout({method:'POST',headers:{'content-type':'application/json'},workspaceAccount:who,
    body:{model:'fixture',suiteAgent:true,allowActions:false,allowRead:false,timeZone:'UTC',context:'',messages:[{role:'user',content:'Revenue?'}],agentTools:{apps:[app.id]}}},
    new EventEmitter(),'/api/assistant',(status,value)=>({status,...value}));
  assert.equal((await ask(f.owner)).text,'Revenue $100');
  assert.equal((await ask(randomUUID())).status,502);
});

test('Every connector can be set up and used',async()=>{
  const now=Date.parse('2026-12-28T15:00:00Z'),iso='2026-12-28T12:00:00Z';
  assert.equal(new Date(periodRange('today','America/Chicago',now).from).toISOString(),'2026-12-28T06:00:00.000Z');
  const sent=[];
  const env={now:()=>now,timeZone:'UTC',fetchPage:async(target,opts)=>{
    const url=new URL(target),host=url.hostname;
    if(opts.method==='POST' && !/shopify|hubapi/.test(host))sent.push({url:url.href,body:opts.body});
    if(host==='api.stripe.com')return Response.json({data:[{id:'s',created:now/1000-60,amount:500,currency:'usd',items:{data:[{quantity:2,price:{unit_amount:12000,currency:'usd',recurring:{interval:'year'}}}]}}],available:[{amount:100,currency:'usd'}]});
    if(host.endsWith('myshopify.com'))return url.pathname.includes('oauth')?Response.json({access_token:'t',expires_in:3600}):Response.json({data:{customersCount:{count:3},
      orders:{pageInfo:{},nodes:[{name:'#1',createdAt:iso,currentTotalPriceSet:{shopMoney:{amount:'40.00',currencyCode:'USD'}},lineItems:{nodes:[{title:'Mug',quantity:2}]}}]}}});
    if(host==='api.hubapi.com')return Response.json({total:1,results:[{properties:{dealname:'Acme',amount:'900',dealstage:'won',hs_is_closed:'true',hs_is_closed_won:'true'}}]});
    if(host==='graph.facebook.com')return Response.json(url.pathname.endsWith('123456')?{id:'123456',username:'studio',name:'Studio'}:{data:[{id:'item',caption:'Launch',message:'Launch',created_time:iso,timestamp:iso}]});
    if(host==='www.alphavantage.co')return Response.json({'Global Quote':{'01. symbol':'IBM','05. price':'140.50','07. latest trading day':iso.slice(0,10)}});
    if(host==='api.github.com')return Response.json(url.pathname.endsWith('o/r')?{}:[{title:'Fix',state:'closed',created_at:iso,merged_at:iso,closed_at:iso,commit:{message:'Fix'}}]);
    if(host==='api.airtable.com')return Response.json({records:[{fields:{Name:'Row one'}}]});
    if(host==='api.telegram.org')return Response.json({ok:true,result:url.pathname.endsWith('getUpdates')?[{message:{chat:{id:-100,title:'Crew'}}}]:{}});
    if(host==='api.twilio.com')return Response.json({});
    return Response.json({count:7,echo:'custom-secret'});
  }};
  const values={instagram:{id:'123456',key:'meta-token'},facebook:{id:'123456',key:'meta-token'},alphavantage:{symbol:'IBM',key:'alpha-secret'},stripe:{key:stripeKey},shopify:{shop:'demo',clientId:'client-1234',secret:'shpss_123456'},hubspot:{key:'pat-na1-123456'},
    github:{repo:'https://github.com/o/r',key:'github_pat_123'},airtable:{table:'https://airtable.com/app'+'a'.repeat(14)+'/tbl'+'b'.repeat(14),key:'pat12345678'},
    api:{url:'https://api.example.com/stats',key:'custom-secret'},slack:{url:slackUrl},discord:{url:'https://discord.com/api/webhooks/1/abc-d'},
    teams:{url:'https://x.environment.api.powerplatform.com/powerautomate/workflows/1/triggers'},telegram:{key:'123456:'+'a'.repeat(30)},
    sms:{sid:'AC'+'a'.repeat(32),key:'token12345',from:'+1 555 123 4567',to:'+15557654321, +15550001111'},webhook:{url:'https://hooks.example.com/in'}};
  const out={};
  for(const {type} of appCatalog()){
    const {config}=await prepareApp(type,values[type],env);
    if(appKind(type)==='data')for(const topic of Object.keys(appTopics(type)))out[type+'.'+topic]=await readApp(type,config,env,{topic,period:'today',find:''});
    else await sendToApp(type,config,env,{subject:'S',body:'Hello',automation:'A'});
  }
  assert.equal(out['instagram.posts'].matchingPosts,1);
  assert.equal(out['facebook.posts'].matchingPosts,1);
  assert.equal(out['alphavantage.quote'].price,140.5);
  assert.equal(out['stripe.subscriptions'].monthlyRecurringRevenue.USD,20);
  assert.equal(out['shopify.sales'].current.revenue.USD,40);
  assert.equal(out['hubspot.closed_deals'].won.deals,1);
  assert.equal(out['github.pull_requests'].merged,1);
  assert.equal(out['airtable.records'].count,1);
  assert.equal(out['api.data'].data.echo,'[hidden]');
  assert.equal(sent.filter(row=>row.url.includes('twilio')).length,2);
  assert.equal(JSON.parse(sent.find(row=>row.url.endsWith('sendMessage')).body).chat_id,'-100');
});

test('Team library only publishes reviewed fields and only the publisher can withdraw',async t=>{
  const {call}=await fixture(t);
  const room=randomUUID(),id=randomUUID(),peer=randomUUID();
  const agent={name:'Research',instructions:'Cite sources',access:['mail'],memory:['private'],background:true};
  const post=(mode,user)=>call('team-agents',{mode,room,id,agent},user);
  assert.equal((await post('publish')).agents[0].mine,true);
  const [copy]=(await post('list',peer)).agents;
  assert.equal(copy.name,agent.name);
  assert.equal(copy.mine,false);
  assert.ok(!copy.access && !copy.memory && !copy.background && !copy.author);
  assert.equal((await post('remove',peer)).status,403);
  assert.equal((await post('remove')).agents.length,0);
});

test('A cancelled lease cannot deliver a late result',async t=>{
  const f=await fixture(t),item=agent();
  await f.call('sync',item);
  const started=Promise.withResolvers(),release=Promise.withResolvers();
  f.world.answer=async()=>{started.resolve();await release.promise;return reply('Too late');};
  const running=f.run(nine);
  await started.promise;
  try{
    const run=(await f.call('status')).agents[0].runningId;
    assert.ok(run);
    assert.equal((await f.call('cancel',{id:item.id,run},randomUUID())).status,409);
    assert.equal((await f.call('cancel',{id:item.id,run})).ok,true);
  }finally{release.resolve();}
  const results=await running;
  assert.deepEqual(results.map(r=>r.state),['stopped']);
  assert.equal(f.world.posts.length,0);
});

test('Background token threshold prevents another same-day event run',async t=>{
  const f=await fixture(t),item=agent({schedule:null,tokenLimit:5,trigger:{event:'webhook',since:1}});
  f.world.answer=()=>Response.json({usage:{input_tokens:7,output_tokens:3},output:[{content:[{type:'output_text',text:'Done'}]}]});
  await f.call('sync',item);
  const post=()=>f.call('webhook',{id:item.id,eventId:randomUUID(),text:'test'});
  await post();
  await f.run(nine);
  await post();
  await f.run(nine+3600000);
  assert.equal(f.world.calls.length,1);
  assert.equal((await f.call('status')).agents[0].balance.tokens,10);
  await f.run(nine+86400000);
  assert.equal(f.world.calls.length,2);
});

test('Hosted schedule exposes measured work and start delay, across overlap and acknowledgement',async t=>{
  const f=await fixture(t),item=agent();
  await f.call('sync',item);
  const reviewing=Promise.withResolvers(),finish=Promise.withResolvers();
  f.world.answer=async()=>{
    if(f.world.calls.length===1)return use('list_tasks',{query:'Private search',status:'open'});
    reviewing.resolve();
    await finish.promise;
    return Response.json({usage:{input_tokens:10,output_tokens:5},output:[{content:[{type:'output_text',text:'Done'}]}]});
  };
  const running=f.run(nine+75000);
  await reviewing.promise;
  try{
    f.clock.now+=2500;
    const row=(await f.call('status')).agents[0];
    assert.equal(row.execution,'hosted');
    assert.equal(row.elapsedMs,2500);
    assert.equal(row.progress.phase,'Working with sources');
    assert.equal(row.progress.stepCount,1);
    assert.equal(row.progress.usage.requests,1);
    assert.equal(row.progress.lagMs,75000);
    assert.ok(!JSON.stringify(row).includes('Private search'));
    assert.deepEqual((await f.call('status',null,randomUUID())).agents,[]);
    await f.run();
    assert.equal(f.world.calls.length,2);
  }finally{finish.resolve();}
  const [result]=await running;
  assert.equal(result.state,'done');
  assert.equal(result.stepCount,1);
  assert.equal(result.usage.requests,2);
  assert.equal(result.usage.measured,1);
  assert.equal(result.usage.tokens,15);
  await f.call('ack',{agent:item.id,ids:[result.id]});
  const status=await f.call('status');
  assert.deepEqual(status.results,[]);
  assert.equal(status.agents[0].running,false);
  assert.equal(status.agents[0].history[0].lagMs,75000);
  assert.equal(status.agents[0].history[0].finishedAt-result.at,2500);
});

test('Expired worker cannot report success or replay a scheduled action',async t=>{
  const f=await fixture(t),item=agent();
  await f.call('sync',item);
  f.world.answer=()=>{f.clock.now+=360000;return reply('Too late');};
  assert.deepEqual(await f.run(nine),[]);
  const results=await f.run();
  assert.deepEqual(results.map(row=>row.state),['failed']);
  assert.equal(results[0].expired,true);
  const {agents}=await f.call('status');
  assert.equal(agents[0].history[0].state,'expired');
  await f.run();
  assert.equal(f.world.calls.length,1);
  assert.equal(f.world.posts.length,0);
});

test('direct reads enforce ownership, topic, period and no destination execution',async t=>{
  const f=await fixture(t);
  const {app}=await f.call('connect',{type:'stripe',values:{key:stripeKey}});
  const {app:channel}=await f.call('connect',{type:'slack',values:{url:slackUrl}});
  const read={kind:'data',id:app.id,topic:'revenue',find:'',period:'last_7_days',timeZone:'UTC'};
  const good=await f.call('scout-read',read);
  assert.equal(good.current.net.USD,100);
  assert(!JSON.stringify(good).includes(stripeKey));
  assert.equal((await f.call('scout-read',read,randomUUID())).status,404);
  assert.equal((await f.call('scout-read',{...read,topic:'send'})).status,404);
  assert.equal((await f.call('scout-read',{...read,period:'all'})).status,400);
  assert.equal((await f.call('scout-read',{...read,id:channel.id})).status,404);
  assert.equal((await f.call('scout-read',{kind:'page',url:'https://127.0.0.1/private'})).status,400);
  await f.call('disconnect',{id:app.id});
  assert.equal((await f.call('scout-read',read)).status,404);
  assert.deepEqual(f.world.posts,[]);
});
test('Meta pagination does not forward tokens to next URLs and reports partial results',async()=>{
  const hits=[];
  const env={now:()=>nine,fetchPage:async value=>{
    const url=new URL(value);
    hits.push(url.hostname);
    const post={id:'a',caption:'Yesterday',timestamp:new Date(nine-1000).toISOString(),
      permalink:'https://www.instagram.com/p/a/?access_token=never',like_count:0};
    return Response.json({data:[post,post],paging:{next:'https://other.example/?secret=true',cursors:{after:'repeat'}}});
  }};
  const result=await readApp('instagram',{id:'123456',key:'fixture-key',title:'Page'},env,{topic:'posts',period:'last_7_days'});
  assert.deepEqual(hits,['graph.facebook.com','graph.facebook.com']);
  assert.equal(result.matchingPosts,1);
  assert.equal(result.posts[0].likes,0);
  assert.equal(result.partial,true);
  assert(!/never|secret|fixture-key/.test(JSON.stringify(result)));
});

test('financial references pin the observation date and never silently substitute unknown rates',async()=>{
  const now=()=>Date.parse('2027-01-01T02:00:00Z');
  const xml=(day,year)=>'<m:properties><d:NEW_DATE>'+day+'T00:00:00</d:NEW_DATE><d:BC_10YEAR>'+year+'</d:BC_10YEAR></m:properties>';
  const months=[];
  const result=await treasuryCurve({now,fetchPage:async url=>{
    const month=new URL(url).searchParams.get('field_tdr_date_value_month');
    months.push(month);
    return new Response('<feed>'+(month==='202612'?xml('2026-12-31','4.1')+xml('2026-12-24','4.4'):'')+'</feed>');
  }});
  assert.deepEqual(months,['202701','202612']);
  assert.equal(result.rates['10YEAR'],4.1);
  assert.equal(result.asOf,'2026-12-31');
  assert.equal(result.stale,false);
  const rates={now,fetchPage:async()=>new Response("<Cube time='2026-12-24'><Cube currency='GBP' rate='0.8'/><Cube currency='USD' rate='1.2'/></Cube>")};
  assert.equal((await referenceRate('GBP','EUR',rates)).rate,1.25);
  assert.equal((await referenceRate('EUR','USD',rates)).stale,true);
  await assert.rejects(referenceRate('GBP','ZZZ',rates));
  await assert.rejects(treasuryCurve({now,fetchPage:async()=>new Response('<feed>'+xml('2027-01-02','12')+'</feed>')}));
});

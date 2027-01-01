import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {roomIntent,sharedMeetingAnswer} from '../server/meetings/scout-room.mjs';
import {participantService} from '../server/meetings/participant.mjs';
import {createScoutHandler,hostedScoutModels} from '../server/scout/scout-server.mjs';

function setup(askShared){
  const events=[],room=new Map();
  room.host='host';room.chat=[];
  const [host,guest]=['host','guest'].map(id=>{
    const peer={room,id,name:id,state:{audio:true},events:[]};
    room.set(id,peer);return peer;
  });
  const service=participantService({broadcast:(_,__,event)=>events.push(event),deliver:(peer,event)=>peer.events.push(event),
    shareEntry:(r,k,n,e)=>r.chat.push(e),askShared,voice:async()=>null});
  const id=service.command(host,{op:'invite'}).value.id;
  const op=(peer,op,data={})=>service.command(peer,{op,id,...data});
  const ask=(peer,question)=>op(peer,'ask',{question});
  const say=(peer,text,utterance)=>service.caption(peer,{type:'caption',at:Date.now(),text},{utterance,participant:id});
  return {service,room,host,guest,events,op,ask,say};
}

test('addressed requests distinguish direct controls from discussion and negation',()=>{
  const samples=[
    ['show everyone the dashboard','views'],['show my home page','views'],['open calls and meetings','views'],
    ['open my Scout chat','chat'],['analyze the shared screen','vision'],['describe my camera','vision'],
    ['mute Maya','mute'],['mute everyone except me','muteAll'],['turn on my camera','camera'],
    ['lock this room','lock'],['end the call for everyone','end'],['stop recording','record'],
    ['start transcription','transcribe'],['enable waiting room','waiting'],['decline Taylor','decline'],
    ['admit Adrián','admit'],['remove Maya from the room','remove'],['call Marta','call'],
    ['invite Maya to this meeting','invite'],['video call with Maya','call'],['open a new meeting','newMeeting'],
    ['join meeting named Weekly sync','join'],['share my screen','screen'],['unmute me','mic'],
    ['privately draft the release notes','chat'],['research the market and write a brief','chat'],
    ['create a sheet then send a report','chat'],['what is in my inbox?','chat']
  ];
  for(const [text,kind] of samples)assert.equal(roomIntent(text)?.kind,kind,text);
  for(const text of ['what happens when we mute Alex?', 'do not lock the room','never end the call',
    'We agreed to remove Taylor', 'stop by the shop', 'please stop recording tomorrow', 'what is a stack?',
    'show meeting decisions and actions in a table','show https://example.test'])assert.equal(roomIntent(text),null,text);
});

test('shared responses use the same configured provider family, reasoning effort and tool restrictions',async()=>{
  const models=['gpt-5-mini','claude-opus-5-5','gpt-5.4'],calls=[];
  const config={models,apiKey:'fixture',anthropicKey:'fixture',queryModel:async(url,init)=>{
    calls.push(JSON.parse(init.body));
    return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Fixture response.'}]}]});
  }};
  const ask=sharedMeetingAnswer(createScoutHandler(config),models,config);
  const entries=[{name:'Guest',text:'We chose June.'},{name:'Guest',text:'hidden interim',type:'caption-interim'}];
  const signal=new AbortController().signal;
  assert.equal(await ask({question:'Hello',history:[],entries,signal}),'Fixture response.');
  assert.equal(await ask({question:'Explain the trade-offs',history:[],entries,signal,spoken:true}),'Fixture response.');
  assert.equal(await ask({question:'Hello again',history:[],entries,signal,preferred:'gpt-5-mini'}),'Fixture response.');
  assert.deepEqual(calls.map(c=>[c.model,c.reasoning.effort]),[['gpt-5.4','xhigh'],['gpt-5.4','xhigh'],['gpt-5-mini','high']]);
  for(const call of calls){
    assert.equal(call.tools,undefined);
    assert.equal(call.store,false);
    assert.match(call.instructions,/public meeting/);
    assert.match(JSON.stringify(call.input),/We chose June/);
    assert.doesNotMatch(JSON.stringify(call.input),/hidden interim/);
  }
  assert.match(calls[1].instructions,/live call/);
  assert.equal(sharedMeetingAnswer(createScoutHandler(),hostedScoutModels(),{}),undefined);
});

test('review tokens are private, bound to the speaker, single use and invalid after replacement or revocation',()=>{
  const {host,guest,room,events,op,ask}=setup();
  ask(guest,'lock meeting');
  assert.match(guest.events.pop().error,/host/);
  ask(host,'privately research Project Oriole');
  const first=host.events.at(-1);
  assert.equal(first.intent.prompt,'research Project Oriole');
  assert.equal(guest.events.length,0);assert.equal(room.chat.length,0);
  assert.doesNotMatch(JSON.stringify(events),/Oriole/);
  const approve=(peer,token)=>op(peer,'approve',{token});
  assert.ok(approve(guest,first.token).error);
  ask(host,'open Home');
  const second=host.events.at(-1);
  assert.ok(approve(host,first.token).error);
  assert.ok(approve(host,second.token).approved);
  assert.ok(approve(host,second.token).error);
  ask(host,'remove Chris');room.host='guest';
  assert.ok(approve(host,host.events.at(-1).token).error);
  room.host='host';
  ask(guest,'open meetings');op(guest,'consent',{enabled:false});
  assert.ok(approve(guest,guest.events.at(-1).token).error);
  ask(host,'open Home');op(host,'remove');
  assert.ok(approve(host,host.events.at(-1).token).error);
  assert.ok(ask(host,'lock meeting'+' '.repeat(4100)+'actually cancel').error);
});

test('overlapping addressed captions retain both turns and revocation drops a pending one',async()=>{
  const {host,guest,say,op}=setup();
  say(host,'Hey Scout show Home','h1');
  say(guest,'Hey Briq show Meetings','g1');
  await delay(940);
  assert.equal(host.events[0].intent.command,'show Home');
  assert.equal(guest.events[0].intent.command,'show Meetings');
  say(guest,'Hey Scout share my screen','g2');op(guest,'consent',{enabled:false});
  await delay(910);assert.equal(guest.events.length,1);
});

test('per-speaker traffic limits, queued answers, untruncated text and memory erasure',async()=>{
  const calls=[],gate=Promise.withResolvers();
  const full='A'.repeat(3949)+'🙂'+' B'.repeat(1500);
  const {host,guest,room,ask,op}=setup(async input=>{
    calls.push(input);
    return calls.length===1?gate.promise:'Second';
  });
  ask(host,'What was the first proposal?');ask(guest,'What was the second proposal?');
  assert.equal(calls.length,1);
  gate.resolve(full);await delay(30);
  assert.deepEqual(calls[1].history,[]);
  assert.equal(room.chat.filter(e=>e.scout).map(e=>e.text).join(''),full+'Second');
  op(host,'consent',{enabled:false});
  ask(host,'How does it work?');await delay(20);
  assert.deepEqual(calls[2].history,[]);
  for(let n=0;n<26;n++)ask(host,'What is 5 plus 6?');
  assert.match(host.events.at(-1).error,/busy/);
  ask(guest,'What is 6 times 17?');assert.equal(room.chat.at(-1).text,'102');
});

const visual={kind:'dashboard',title:'Net sales',metric:'Sales',rows:[['West',0],['East',-4]],style:'bar'};
test('presentation requests are private, preserve regular workspace views and require the host',()=>{
  const {ask,host,guest,room,service}=setup();
  assert.equal(roomIntent('show dashboard').kind,'views');
  assert.equal(roomIntent('present my dashboard').kind,'views');
  assert.equal(roomIntent('present the launch slides').deck,true);
  assert.equal(roomIntent('do not present the launch slides'),null);
  ask(guest,'show us a dashboard of sales');
  assert.match(guest.events.at(-1).error,/Only the host/);
  ask(host,"show us a dashboard of this quarter's sales");
  assert.equal(host.events.at(-1).intent.kind,'present');
  assert.equal(room.chat.length,0);
  assert.equal(service.state(room).stage,null);
});

test('invalid presentation input and stale or unauthorized controls never replace a live view',()=>{
  const {host,guest,op,service,room}=setup();
  const start=(content,revision=0)=>op(host,'stage',{action:'start',revision,content});
  for(const rows of [[],[['Missing']],[[1,1]],[['Blank',null]],[['West',Infinity]],[['West','20']],[['West',0,'extra']],
    Array(101).fill(['A',1])])assert.ok(start({...visual,rows}).error);
  assert.ok(start({...visual,style:'external'}).error);
  assert.ok(start({kind:'slides',title:'Too big',rows:Array(40).fill(['A','B'.repeat(1000)])}).error);
  assert.equal(start({...visual,secret:'secret',id:'untrusted'}).ok,true);
  const live=service.state(room).stage;
  assert.equal(live.secret,undefined);
  assert.notEqual(live.id,'untrusted');
  for(const action of ['stop','select','start','style','explain']){
    assert.match(op(guest,'stage',{action,revision:1}).error,/host/);
    assert.match(op(host,'stage',{action,revision:0}).error,/changed/);
  }
  assert.ok(op(host,'stage',{action:'select',index:4,revision:1}).error);
  assert.deepEqual(service.state(room).stage,live);
  op(host,'stage',{action:'stop',revision:1});
  assert.equal(service.state(room).stage,null);
  assert.match(start(visual).error,/changed/);
  service.left(host);
  assert.equal(service.state(room),null);
});

test('numeric follow-ups handle ties, zero, negative values and mismatched metrics without letting guests steer',async()=>{
  const {host,guest,op,service,room,ask}=setup(async()=> 'Ask about a displayed measure.');
  const present=(rows,revision)=>op(host,'stage',{action:'start',content:{...visual,rows},revision});
  present(visual.rows,0);
  const reply=()=>room.chat.at(-1).text;
  ask(guest,'What are sales for East?');
  assert.equal(reply(),'Sales for East: -4.');
  assert.equal(service.state(room).stage.index,null);
  ask(host,'Which category had the most sales?');
  assert.equal(reply(),'Highest Sales: 0 (West).');
  assert.equal(service.state(room).stage.index,0);
  ask(guest,'What is the average sales?');
  assert.equal(reply(),'Average Sales: -2.');
  ask(guest,'What is the total profit?');await delay(0);
  assert.equal(reply(),'Ask about a displayed measure.');
  present([['East',1],['East',3],['North',3]],2);
  ask(host,'What is the highest sales?');
  assert.equal(reply(),'Highest Sales: 3 (East, North).');
  assert.equal(service.state(room).stage.index,null);
  ask(host,'What are sales for East?');
  assert.match(reply(),/More than one/);
  ask(host,'What are sales for South?');
  assert.match(reply(),/not on the current dashboard/);
});

test('slide boundaries, review cleanup, mute and stop invalidate pending narration',async()=>{
  const {host,op,service,room,ask,events}=setup();
  const content={kind:'slides',title:'Plan',rows:[['Pilot','First'],['Launch','Second']],narrate:true};
  op(host,'stage',{action:'start',revision:0,content});
  ask(host,'next slide');
  ask(host,'next slide');
  assert.equal(service.state(room).stage.index,1);
  assert.match(host.events.at(-1).error,/slide/);
  ask(host,'stop presenting');await delay(0);
  assert.equal(service.state(room).stage,null);
  op(host,'mute',{enabled:true});
  op(host,'stage',{action:'start',revision:3,content});await delay(0);
  assert.equal(events.some(e=>e.type==='scout-audio'),false);
  op(host,'remove');
  assert.equal(service.state(room),null);
});

test('public visuals respect private requests, corrections, permission boundaries and stage priority',async()=>{
  const {ask,host,guest,room,service,op}=setup();
  const visual=()=>service.state(room).visual;
  const share=text=>{
    const item={name:'Team',text,at:Date.now()};
    service.retain(room,item);room.chat.push(item);
  };
  share('Sales: Jan $100, Feb $175');
  ask(guest,'privately show me a chart of sales');
  assert.ok(!visual());
  ask(guest,'show us a sales chart');
  assert.deepEqual(visual().panels[0].rows,[['January',100],['February',175]]);
  const id=visual().id;
  assert.ok(op(guest,'close-visual',{visualId:id}).error);
  share('Sales: Feb $160');
  await delay(180);
  assert.equal(visual().id,id);
  assert.equal(visual().panels[0].rows[1][1],160);
  ask(guest,'compare that against last quarter');
  assert.match(guest.events.at(-1).error,/adjacent quarters/);
  assert.equal(visual().id,id);
  ask(guest,'show us a chart of sales in my spreadsheet');
  assert.equal(visual().id,id);
  op(host,'stage',{action:'start',revision:0,content:{kind:'slides',title:'Reviewed',rows:[['One','A']]}});
  ask(guest,'show us a sales dashboard');
  assert.equal(service.state(room).stage.title,'Reviewed');
  assert.ok(!visual());
  op(host,'remove');
});

test('meeting chart and report are both available to a guest, and private review is unnecessary',()=>{
  const {ask,guest,room,service}=setup();
  room.chat.push({name:'Maya',text:'We agreed to launch on Thursday.',at:Date.now()});
  ask(guest,'show us a chart of meeting decisions');
  assert.deepEqual(service.state(room).visual.panels[0].rows,[['Maya',1]]);
  assert.ok(room.chat.some(entry=>entry.report?.chart));
  assert.ok(!guest.scoutReview);
});

test('board edits stay scoped to their visual and participant',async()=>{
  const {ask,host,guest,room,service,op}=setup();
  const current=()=>service.state(room).visual;
  ask(guest,'open a whiteboard');
  const visualId=current().id;
  assert.ok(op(host,'canvas-edit',{visualId,points:[[1001,0]]}).error);
  assert.ok(!op(guest,'canvas-edit',{visualId,points:[[40,100],[300,500]]}).error);
  await delay(80);
  op(host,'canvas-edit',{visualId,undo:true});
  assert.equal(current().rows.length,1);
  ask(host,'show a kanban: To do | Launch');
  assert.ok(op(guest,'canvas-edit',{visualId,undo:true}).error);
  assert.deepEqual(current().rows,[['To do','Launch']]);
});

test('public boards require valid data and do not execute expressions',async()=>{
  const {visualRequest,projectVisual}=await import('../server/meetings/live-visual.mjs');
  const entries=[{text:'Revenue $50k, Expenses $32k, Profit $18k',at:1}];
  const show=q=>projectVisual(visualRequest(q),entries,{tasks:[]});
  assert.equal(visualRequest('show my availability'),undefined);
  assert.equal(visualRequest('show a private mind map'),undefined);
  assert.equal(show('show a pie chart: invalid').rows.length,0);
  assert.equal(show('show KPIs: Revenue $50k, Expenses $32k, Profit $18k').rows[2][1],18000);
  assert.equal(show('show our revenue, expenses and profit').rows.length,3);
  assert.equal(show('show a map of customers: Here 99 120').rows.length,0);
  assert.equal(show('show candlesticks: Jan 5 4 3 2').rows.length,0);
  assert.equal(show('show website https://user:password@example.org').rows.length,0);
  assert.equal(show('graph y = process.exit()').rows.length,0);
  assert.equal(show('graph y = 2x^2 - 1').rows[120][1],7);
});

test('meeting visual fallback uses only shared evidence and ignores unsupported answers',async()=>{
  let data='Alex > Maya';
  const {host,guest,ask,room,service}=setup(async({entries,history})=>{
    assert.deepEqual(history,[]);
    assert.deepEqual(entries,[{name:'Team',text:'Alex is the direct superior of Maya'}]);
    return JSON.stringify({data});
  });
  room.chat.push({name:'Team',text:'Alex is the direct superior of Maya',at:1});
  ask(guest,'Show our team hierarchy');
  await delay(10);
  assert.deepEqual(service.state(room).visual.rows,[['Alex','Maya']]);
  data='Alex > Invented';
  ask(host,'Show our team hierarchy');
  await delay(10);
  assert.deepEqual(service.state(room).visual.rows,[]);
  data='Alex > Maya';
  ask(guest,'Show our team hierarchy');
  ask(host,'Open a whiteboard');
  await delay(10);
  assert.equal(service.state(room).visual.style,'board');
});

test('natural visual requests do not disclose excluded evidence or replace a stage',async()=>{
  const {service,room,host,guest,op,ask,say}=setup();
  const current=()=>service.state(room).visual;
  say(host,'Marketing gets forty percent.','m');
  say(guest,'Product gets sixty percent.','p');
  say(host,'Off the record, Sales gets thirty percent.','private');
  op(guest,'consent',{enabled:false});
  say(guest,'Product gets eighty percent.','excluded');
  ask(host,'Show the budget split');
  const {id}=current();
  assert.deepEqual(current().rows,[['Marketing',40,'%'],['Product',60,'%']]);
  ask(host,'Change marketing to thirty percent');
  assert.match(current().example,/remaining 10%/);
  say(host,'Product gets seventy percent.','correction');
  await delay(180);
  assert.equal(current().id,id);
  assert.deepEqual(current().rows,[['Marketing',30,'%'],['Product',70,'%']]);
  ask(guest,'Make that a bar chart');
  assert.equal(current().id,id);
  assert.equal(current().panels[0].rows[1][1],70);
  ask(guest,'Close that chart');
  assert.equal(current().id,id);
  ask(host,'Close that chart');
  assert.equal(current(),null);
});

test('scoped model interpretation supports unfamiliar phrasing and rejects invented or swapped values',async()=>{
  const scenarios=[
    ['org','Alex > Maya',['Alex is the direct superior of Maya'],true],
    ['org','Alex > NewName',['Alex is the direct superior of Maya'],false],
    ['site','https://example.org',['A web address'],false],
    ['compare','Orbit | $10; Atlas | $25',['Orbit quotes $25','Atlas quotes $10'],false],
    ['compare','Orbit | $25; Atlas | $10',['Orbit quotes $25','Atlas quotes $10'],true]
  ];
  for(const [style,data,texts,accepted] of scenarios){
    let calls=0;
    const {host,ask,room,service}=setup(async({entries,history})=>{
      assert.equal(entries.length,texts.length);
      assert.deepEqual(history,[]);
      calls++;
      return JSON.stringify({style,data});
    });
    for(const text of [...texts,'Off the record: confidential'])room.chat.push({name:'Team',text,at:1});
    ask(host,'Pick the best visual for what we discussed');
    await delay(5);
    assert.equal(calls,1);
    assert.equal(service.state(room).visual.style===style,accepted,style);
  }
});

test('workspace and connected app questions go to the requester for review in text, voice and chat-only rooms',async()=>{
  const {host,guest,ask,say,events,room,service}=setup();
  for(const question of ['Search my workspace for Cobalt','Check my Stripe revenue','List my GitHub issues',
    'What is in my Google Drive?','List my connected integrations','Find plugin Canva','Show my CRM deals',
    'Which plugins are available?','What apps are connected?','Remove Slack plugin']){
    ask(guest,question);
    assert.deepEqual(guest.events.pop().intent,{kind:'chat',prompt:question},question);
  }
  ask(host,'Show everyone the Stripe dashboard');
  assert.equal(host.events.at(-1).intent.sourceTag,'stripe');
  assert.equal(host.events.at(-1).intent.host,true);
  say(host,'Hey Scout show my Shopify sales','scoped');
  await delay(950);
  assert.equal(host.events.at(-1).intent.prompt,'show my Shopify sales');
  assert.equal(room.chat.length,0);
  assert.doesNotMatch(JSON.stringify(events),/Cobalt|Stripe|Canva|Shopify/);
  for(const q of ['Show my calendar','Open Plugins','Show my CRM','Show everyone my workspace dashboard'])
    assert.equal(roomIntent(q)?.kind,'views',q);
  assert.equal(roomIntent('What did we say about Stripe?'),null);
  const isolated={room:new Map(),id:'alone',name:'Guest',events:[]};
  isolated.room.set(isolated.id,isolated);
  service.command(isolated,{op:'chat-only',question:'Find plugin Canva'});
  assert.equal(isolated.events.at(-1).intent.prompt,'Find plugin Canva');
  assert.equal(isolated.room.chat?.length||0,0);
});

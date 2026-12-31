import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as flush} from 'node:timers/promises';
import {participantService} from '../server/meetings/participant.mjs';
import {sharedMeetingAnswer} from '../server/meetings/scout-room.mjs';
import {createScoutHandler} from '../server/scout/scout-server.mjs';
import {sourceRequest,fetchVisual} from '../server/meetings/web-visual.mjs';
import {automaticVisual,conversationalCue} from '../server/meetings/visual-director.mjs';
import fixtures from './meeting-conversation-fixtures.cjs';

function setup(t,options={}){
  t.mock.timers.enable({apis:['setTimeout']});
  const room=Object.assign(new Map(),{host:'h',chat:[]});
  const events=[];
  const service=participantService({broadcast:(_,__,e)=>events.push(e),deliver:(_,e)=>events.push(e),
    shareEntry:(room,k,limit,e)=>room[k].push(e),voice:async()=>null,...options});
  const [h,g]=['h','g'].map(id=>{
    const peer={id,room,name:id==='h'?'Host':'Maya',state:{audio:true}};
    room.set(id,peer);return peer;
  });
  const id=service.command(h,{op:'invite'}).value.id;
  let i=0;
  const op=(peer,op,data)=>service.command(peer,{id,op,...data});
  const ask=(peer,question)=>op(peer,'ask',{question});
  const say=(peer,text,type='caption')=>service.caption(peer,{type,text,at:Date.now()+i},{participant:id,utterance:String(++i)});
  const chat=(peer,text)=>{
    const entry={name:peer.name,id:peer.id,at:Date.now()+i++,text,type:'chat'};
    service.retain(room,entry);room.chat.push(entry);
  };
  return {service,room,h,g,op,ask,say,chat,events,tick:(ms=800)=>t.mock.timers.tick(ms),view:()=>service.state(room)?.visual};
}

test('shared speech becomes a visual without a wake word or request and changes in place',()=>{
  for(const [kind,,a,b] of fixtures){
    if(!['pie','scatter','heat','gantt','candles','map','org','compare','calendar','mock','kpi','kanban','mind'].includes(kind))continue;
    const entries=[a,b].map((text,i)=>({text,name:i?'Maya':'Host',at:Date.now()+i}));
    const result=automaticVisual(entries,{tasks:[],decisions:[]});
    assert.equal(result?.view.style,kind,kind);
  }
});

test('host and guest can continue a visual without repeatedly mentioning Scout',t=>{
  const {h,g,view,tick,say,chat,events}=setup(t);
  say(h,'Marketing gets forty percent.');
  say(g,'Product gets sixty percent.');
  tick();
  const id=view().id;
  assert.equal(view().style,'pie');
  assert.ok(view().automatic);
  chat(g,'How about a donut instead?');tick();
  assert.equal(view().id,id);assert.equal(view().style,'donut');
  say(h,'Actually marketing gets 30% and product gets 70%.');tick();
  assert.deepEqual(view().rows,[['Marketing',30,'%'],['Product',70,'%']]);
  say(g,'Can we see that in a table?');tick();
  assert.equal(view().id,id);assert.equal(view().style,'table');
  assert.ok(!events.some(e=>['scout-audio','scout-control'].includes(e.type)));
});

test('does not display an unfinished thought, notes from a private turn or an unshared microphone',t=>{
  const {op,h,g,tick,say,view,chat}=setup(t);
  say(h,'Marketing gets 40%.');
  say(g,'Product gets 60%.','caption-interim');
  say(h,'Secret expenses were $230.');say(h,'Off the record, product gets 60%.');
  op(g,'consent',{enabled:false});say(g,'Product gets 60%.');tick();
  assert.ok(!view());
  chat(h,'Do not show that in a chart');tick();assert.ok(!view());
  for(const s of ['We looked at a graph','Don’t graph it','Could we send the chart','Never show this on the screen','Maya, show a graph'])assert.equal(conversationalCue(s,true),undefined);
});

test('coalescing, host pause, presentation priority, personal board edits and room cleanup',t=>{
  const {op,h,g,say,chat,view,ask,tick}=setup(t);
  ask(h,'Pause automatic visuals');
  const facts=()=>{say(h,'Marketing gets forty percent');chat(g,'Product gets sixty percent');};
  facts();tick();assert.ok(!view());
  ask(g,'Resume automatic visuals');facts();tick();assert.ok(!view());
  ask(h,'Resume automatic visuals');facts();tick();assert.equal(view().style,'pie');
  op(h,'close-visual',{visualId:view().id});tick();assert.ok(!view());
  say(g,'Thanks.');tick();assert.ok(!view());
  facts();ask(g,'Open a whiteboard');tick();assert.equal(view().style,'board');
  facts();tick();assert.equal(view().style,'board');
  op(h,'stage',{action:'start',revision:0,content:{kind:'slides',title:'Reviewed',rows:[['One','A']]}});
  facts();tick();assert.ok(!view());
  op(h,'remove');tick();assert.ok(!view());
});

test('only canonical public parameters leave an unaddressed conversation',async t=>{
  const calls=[];
  const {h,g,say,chat,tick,view}=setup(t,{visualFetch:async url=>{
    calls.push(url.href);return Response.json({daily:{time:['2026-12-31'],temperature_2m_max:[9]},daily_units:{temperature_2m_max:'°C'}});
  }});
  say(h,'We have a project called Mercury.');chat(g,'Look up Mercury on the web');tick();
  chat(g,'Check the forecast for London privately.');tick();assert.equal(calls.length,0);
  say(h,'What is the weather forecast in London?');tick();await flush();
  assert.equal(calls.length,1);assert.doesNotMatch(calls[0],/Mercury|weather|London|Host|Maya/i);
  assert.equal(view().panels[0].rows[0][1],9);
  assert.ok(view().checkedAt);assert.equal(view().sources[0].name,'Open-Meteo');
});

test('a later visual wins over a slow public lookup, including a host closing it',async t=>{
  let resolve;
  const {h,g,ask,op,view,tick}=setup(t,{visualFetch:()=>new Promise(done=>resolve=done)});
  ask(g,'Show the current bitcoin price');await flush();assert.ok(view().loading);
  ask(h,'Open a whiteboard');
  resolve(Response.json({data:{base:'BTC',currency:'USD',amount:'25'}}));await flush();tick();
  assert.equal(view().style,'board');
  ask(h,'Show the current bitcoin price');await flush();
  op(h,'close-visual',{visualId:view().id});
  resolve(Response.json({data:{base:'BTC',currency:'USD',amount:'26'}}));await flush();tick();
  assert.ok(!view());
});

test('automatic refresh updates the same visual, labels a stale result and stops on close',async t=>{
  let n=0;
  const {h,g,ask,op,tick,view}=setup(t,{visualFetch:async()=>++n>=3?new Response('',{status:503}):Response.json({data:{base:'BTC',currency:'USD',amount:String(20+n)}})});
  ask(g,'What is Bitcoin trading at?');await flush();
  const id=view().id;
  assert.equal(view().rows[0][1],21);
  tick(60000);await flush();assert.equal(view().rows[0][1],22);assert.equal(view().id,id);
  tick(60000);await flush();assert.equal(view().stale,true);assert.equal(view().rows[0][1],22);
  op(h,'close-visual',{visualId:id});tick(60000);assert.equal(n,4);
});

test('public links require an explicit request and protected URLs never become feeds',async t=>{
  let calls=0;
  const {chat,h,g,ask,tick,view}=setup(t,{visualFetch:async()=>{
    calls++;return new Response('Month,Sales\nJan,$25\nFeb,$30',{headers:{'Content-Type':'text/csv'}});
  }});
  chat(g,'https://example.org/sales.csv');tick();assert.equal(calls,0);
  ask(g,'Chart the data from that link');await flush();assert.equal(calls,1);
  assert.deepEqual(view().panels[0].rows,[['Jan',25],['Feb',30]]);
  assert.equal(view().panels[0].unit,'$');
  ask(h,'Plot the data from https://127.0.0.1/data.csv');await flush();assert.equal(calls,1);assert.equal(view().style,'pending');
  for(const q of ['Read data from https://example.org/data.csv?secret=12','Show my revenue online','Send the latest prices to someone','Look up private sales online','Check the website'])assert.equal(sourceRequest(q,null,[],true),undefined,q);
});

test('provider lookup uses the existing search path with citations and no transcript',async()=>{
  let sent;
  const config={models:['gpt-5-mini'],apiKey:'fixture',queryModel:async(url,init)=>{
    sent=JSON.parse(init.body);
    return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Public finding.',annotations:[{type:'url_citation',url:'https://example.org/energy',title:'Energy'}]}]}]});
  }};
  const shared=sharedMeetingAnswer(createScoutHandler(config),config.models,config);
  const plan=sourceRequest('Search the web for solar power',null,[{text:'private context'}],true);
  const view=await fetchVisual(plan,{search:shared.search,signal:AbortSignal.timeout(5000)});
  assert.equal(view.sources[0].url,'https://example.org/energy');
  assert.equal(view.items[0][2],'Public finding.');
  assert.doesNotMatch(JSON.stringify(sent),/private context/);
  assert.deepEqual(sent.tools.map(t=>t.type),['web_search']);
});

test('a spoken place can ground a follow-up without leaking the transcript',()=>{
  const plan=lines=>sourceRequest('What is the weather there?',null,lines.map(text=>({text})));
  assert.equal(plan(['We are meeting in Tokyo.']).city,'Tokyo');
  assert.ok(!plan(['We are considering Paris and Seattle.']));
  assert.ok(!plan(['Off the record, we will be in Tokyo.']));
  assert.ok(!sourceRequest('What is our sales forecast in London?'));
  assert.ok(!sourceRequest('Show a kanban: Launch | Research',null,[],true));
});

test('auto design, process, decisions and equation use the actual spoken content',t=>{
  const {h,g,view,say,tick}=setup(t);
  say(g,'The button should say Start planning.');
  say(h,'The headline should be A better way to travel.');tick();
  assert.deepEqual(view().rows,[['A better way to travel','Start planning']]);
  say(g,'The tagline should say One plan for the whole team.');tick();
  say(h,'Change the button to Plan together.');tick();
  assert.deepEqual(view().rows,[['A better way to travel','One plan for the whole team','Plan together']]);
  say(h,'Review then build then test');tick();
  assert.deepEqual(view().steps,['Review','build','test']);
  say(g,'We decided to launch.');say(h,'We approved the budget.');tick();
  assert.equal(view().kind,'timeline');
  say(g,'The equation is x squared plus two');tick();
  assert.equal(view().style,'math');assert.equal(view().rows[100][1],2);
});

test('cited web comparisons preserve the source for every amount and reject uncited numbers',async()=>{
  const plan=sourceRequest('Look up the cost of apples and pears on the web',null,[],true);
  const text='Apples | $40 | per crate\nPears | $55 | per crate';
  const citations=[{url:'https://example.org/fruit',after:text.indexOf('\n')},{url:'https://example.org/pears',after:text.length}];
  const run=()=>fetchVisual(plan,{signal:AbortSignal.timeout(1000),search:async()=>({text,citations})});
  const result=await run();
  assert.deepEqual(result.rows,[['Apples · per crate',40,'$'],['Pears · per crate',55,'$']]);
  assert.equal(result.sources.length,2);
  citations.pop();
  const partial=await run();
  assert.equal(partial.style,'list');
  const {checkedAt,...content}=partial;
  assert.ok(Number.isFinite(checkedAt));
  assert.doesNotMatch(JSON.stringify(content),/55/);
  assert.deepEqual(content.items,[['Web','Apples','$40 · per crate']]);
});

test('brief acknowledgements keep the pending visual and closed topics stay out of follow-ups',t=>{
  const {h,g,view,op,tick,say}=setup(t);
  say(h,'Rent gets 80%.');say(g,'Insurance gets 20%.');tick();
  op(h,'close-visual',{visualId:view().id});
  say(h,'Marketing gets 40%.');say(g,'Product gets 60%.');say(h,'Okay.');tick();
  assert.equal(view().style,'pie');
  say(g,'Could we see that as a doughnut chart?');say(h,'Yes!');tick();
  assert.equal(view().style,'donut');
  say(h,'Sounds good.');tick();
  assert.deepEqual(view().rows,[['Marketing',40,'%'],['Product',60,'%']]);
});

test('public data can change format without losing its source or mixing in meeting figures',async t=>{
  const {h,g,say,ask,tick,view}=setup(t,{visualFetch:async()=>new Response('Region,Units\nEast,25\nWest,75',{headers:{'Content-Type':'text/csv'}})});
  say(h,'Marketing gets 40%.');say(g,'Product gets 60%.');tick();
  ask(g,'Plot the data from https://example.org/units.csv');await flush();
  const {id,sources,checkedAt}=view();
  say(h,'What about a donut?');tick();
  assert.equal(view().style,'donut');
  assert.deepEqual(view().rows,[['East',25,''],['West',75,'']]);
  say(g,'Can we see that in a table?');tick();
  assert.equal(view().id,id);assert.equal(view().style,'table');
  assert.deepEqual(view().panels[0].rows,[['East',25],['West',75]]);
  assert.deepEqual(view().sources,sources);assert.equal(view().checkedAt,checkedAt);
});

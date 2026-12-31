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
  assert.deepEqual(calls.map(c=>[c.model,c.reasoning.effort]),[['gpt-5-mini','low'],['gpt-5.4','high']]);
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

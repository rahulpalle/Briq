import assert from 'node:assert/strict';
import {participantService} from '../server/meetings/participant.mjs';
const room=Object.assign(new Map(),{host:'h',chat:[]});
const person=id=>{const p={room,id,name:id,state:{audio:true}};room.set(id,p);return p};
const h=person('h'),g=person('g'),events=[];
let finish;
const service=participantService({
 broadcast:(_,__,e)=>events.push(e),deliver:(peer,e)=>events.push({...e,to:peer.id}),
 shareEntry:(room,_,__,entry)=>room.chat.push(entry),
 voice:()=>new Promise(resolve=>{finish=()=>resolve(Buffer.from('audio'))})
});
const run=(peer,op,data={})=>service.command(peer,{op,id:service.state(room)?.id,...data});
assert.ok(run(g,'invite').requested);
assert.equal(events.at(-1).to,'h');
assert.equal(service.state(room),null);
const {id}=run(h,'invite',{mode:'On demand'}).value;
const caption=(p,text)=>service.caption(p,{type:'caption',text,at:Date.now()},{participant:id});
g.state.audio=false;caption(g,'We agreed on Tuesday');
assert.equal(service.summary(room).decisions.length,0);
g.state.audio=true;
caption(g,'We agreed on Thursday');
run(g,'consent',{enabled:false});
caption(g,'We agreed on Saturday');
assert.deepEqual(service.summary(room).decisions,['g · We agreed on Thursday']);
for(const op of ['mode','mute','remove'])assert.ok(run(g,op,{mode:'Participate'}).error);
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
run(g,'ask',{question:'What did we decide?'});
assert.equal(finish,undefined);
const late=person('late');service.joined(late);
assert.ok(service.consent(late));
caption(late,'Hey Scout, what did we decide?');
assert.equal(finish,undefined);
await delay(900);
assert.ok(service.state(room).thinking);
run(h,'mute',{enabled:true});
finish();await Promise.resolve();
assert.ok(!events.some(e=>e.type==='scout-audio'));
run(h,'mute',{enabled:false});
caption(h,'Hey Scout, what did we decide?');
await delay(900);
finish();await Promise.resolve();
const audio=events.find(e=>e.type==='scout-audio');
assert.equal(service.audio(room,audio.token).toString(),'audio');
assert.equal(service.audio(new Map(),audio.token),null);
service.left(h);
assert.equal(service.state(room),null);
assert.equal(service.audio(room,audio.token),null);
console.log('PASS host approval, automatic sharing, late join, mute and opt-out, role controls, cancelled voice, room isolation, host departure');

const mode='On demand';
const active=run(h,'invite',{mode}).value;
run(g,'consent',{enabled:true});
const utter=(text,index,type='caption')=>service.caption(g,{type,text,at:index},{participant:active.id,utterance:String(index)});
utter('We agreed on a Monday launch',1);
for(let i=2;i<1002;i++)utter('Planning discussion '+i,i);
assert.match(service.summary(room).decisions.join(' '),/Monday/);
utter('Hey Scout, what did we decide?',1002);await delay(900);
assert.ok(service.state(room).thinking);
run(g,'consent',{enabled:false});
finish();await Promise.resolve();
assert.ok(!service.state(room).thinking);
assert.equal(events.filter(e=>e.type==='scout-audio').length,1);
run(g,'consent',{enabled:true});
utter('Hey Scout',1003);
utter('What did we decide?',1004);await delay(900);
finish();await Promise.resolve();
assert.match(events.filter(e=>e.type==='scout-audio').at(-1).text,/Monday/);
utter('Hey Scout stop',1005,'caption-interim');
assert.equal(service.audio(room,events.filter(e=>e.type==='scout-audio').at(-1).token),null);
run(h,'remove');
console.log('PASS long discussion, pending consent revocation, two-part wake, interim interruption');

const calls=[];
const online=participantService({broadcast:()=>{},deliver:()=>{},shareEntry:(r,k,n,e)=>r.chat.push(e),
 apiKey:'fixture',transcribeFetch:async(url,init)=>{
   calls.push(JSON.parse(init.body));
   return Response.json({choices:[{message:{content:'Launch on Tuesday.'}}]});
 }});
room.chat=[{name:'Guest',text:'Tuesday launch',at:1}];
const invite=online.command(h,{op:'invite',mode:'On demand'}).value;
online.command(g,{op:'ask',id:invite.id,question:'When is launch?'});
await new Promise(resolve=>setTimeout(resolve,20));
assert.match(calls[0].messages[1].content,/Tuesday launch/);
assert.equal(room.chat.at(-1).text,'Launch on Tuesday.');
console.log('PASS meeting model adapter with fixture response');

online.command(g,{op:'ask',id:invite.id,question:'What is 18% of 2400?'});
assert.equal(room.chat.at(-1).text,'432');
online.command(g,{op:'ask',id:invite.id,question:'Double that'});
assert.equal(room.chat.at(-1).text,'864');
assert.equal(calls.length,1);
online.command(h,{op:'ask',id:invite.id,question:'Double that'});
await delay(20);
assert.equal(calls.length,2);
assert.ok(!JSON.stringify(calls[1].messages).includes('864'));
online.command(h,{op:'remove'});
run(g,'chat-only',{question:'What is seventeen times nineteen?'});
assert.equal(room.chat.at(-1).text,'323');
const live=run(h,'invite').value;
run(g,'ask',{question:'What is 37 times 14?'});
assert.equal(room.chat.at(-1).text,'518');
service.caption(g,{type:'caption',text:'Hey Scout, double that.',at:Date.now()},{participant:live.id});
await delay(950);
finish();await Promise.resolve();
assert.equal(events.filter(e=>e.type==='scout-audio').at(-1).text,'1036');
assert.equal(room.chat.at(-1).text,'1036');
run(h,'remove');
console.log('PASS shared Scout calculations, previous-speaker isolation, spoken follow-up with no model key');
// Shared cards are scoped to membership, independent of the voice participant.
{
  const shared=Object.assign(new Map(),{host:'host',chat:[]});
  const member=id=>({id,name:id,room:shared});
  const host=member('host'),guest=member('guest'),late=member('late');
  const events=[];
  const chat=participantService({
    broadcast:(room,except,event)=>events.push(event),
    deliver:()=>assert.fail('A shared request must not produce a private reply'),
    shareEntry:(room,key,limit,entry)=>room.chat.push({...entry,messageId:String(room.chat.length)})
  });
  chat.command(guest,{op:'chat-only',question:'draft an email about our next steps'});
  const entry=shared.chat.at(-1);
  assert.equal(entry.draft.author,guest.id);
  const change=(peer,change,extra={})=>chat.command(peer,{op:'draft',messageId:entry.messageId,revision:entry.draft.revision,change,...extra});
  assert.ok(change(guest,'edit',{fields:{from:'someone@example.test'}}).error);
  assert.ok(change(guest,'edit',{fields:{folder:'private'}}).error);
  assert.equal(change(host,'edit',{fields:{body:'Hello'}}).draft.fields.body,'Hello');
  assert.ok(change(late,'claim',{revision:0}).conflict);
  assert.equal(change(guest,'claim').draft.actor,guest.id);
  assert.ok(change(host,'claim').conflict);
  assert.ok(change(host,'finish',{result:'Sent'}).error);
  assert.equal(change(guest,'finish',{result:'Sent'}).draft.status,'Sent');
  assert.ok(change(host,'cancel').conflict);
  assert.equal(events.at(-1).draft.status,'Sent');
  assert.ok(change({...late,room:{chat:[]}},'edit',{fields:{body:'wrong room'}}).error);
  console.log('PASS shared edits, private field rejection, stale and duplicate submits, guest action and room isolation');
}

{
  const replies=[],requests=[];
  const hosted=participantService({apiKey:'fixture',broadcast:(_,__,event)=>replies.push(event),
    shareEntry:(room,key,limit,e)=>room.chat.push(e),transcribeFetch:async(url,init)=>{
      assert.equal(url,'https://api.openai.com/v1/audio/speech');
      requests.push(JSON.parse(init.body));
      return new Response('RIFFxxxxWAVE'+'x'.repeat(50));
    }});
  const {id}=hosted.command(h,{op:'invite'}).value;
  hosted.caption(g,{type:'caption',text:'Hey Scout, what is 12 times 3?',at:Date.now()},{participant:id});
  await delay(1100);
  const audio=replies.find(e=>e.type==='scout-audio');
  assert.equal(audio.wav,true);
  assert.equal(hosted.audio(room,audio.token).length,62);
  assert.deepEqual(requests.map(r=>r.input),['36']);
  hosted.command(h,{op:'mute',id,enabled:true});
  assert.ok(!hosted.audio(room,audio.token));
  console.log('PASS hosted voice generates one shared clip and revokes it on mute');
}

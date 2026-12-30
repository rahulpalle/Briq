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
assert.match(calls[0].messages[0].content,/Tuesday launch/);
assert.equal(room.chat.at(-1).text,'Launch on Tuesday.');
console.log('PASS meeting model adapter with fixture response');

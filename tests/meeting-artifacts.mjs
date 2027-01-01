import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import artifacts from '../src/features/meetings/scout-artifacts.js';
import {participantService} from '../server/meetings/participant.mjs';
import {rememberScoutArtifact} from '../server/meetings/meeting-archive.mjs';

function setup(){
  const room=Object.assign(new Map(),{archiveRun:randomUUID(),host:'host',chat:[]});
  const host={room,id:'host',name:'Host',state:{audio:true}};
  const guest={room,id:'guest',name:'Maya',state:{audio:true}};
  room.set(host.id,host);room.set(guest.id,guest);
  const bot=participantService({broadcast(){},deliver(){},voice:async()=>null,askShared:async()=> 'Here is the full plan.',
    shareEntry(r,key,limit,entry){
      entry.messageId=randomUUID();bot.retain(r,entry);
      r.chat.push(entry);
      if(r.chat.length>limit)r.chat.shift();
    }});
  const command=(peer,op,params)=>bot.command(peer,{id:bot.state(room)?.id,op,...params});
  const draft=question=>{
    command(guest,'chat-only',{question});
    const entry=room.chat.at(-1);
    assert.ok(entry.draft,question);
    return (change,fields,peer=guest)=>command(peer,'draft',{messageId:entry.messageId,change,revision:entry.draft.revision,...fields});
  };
  const saved=()=>Array.from(room.scoutArtifacts?.values()||[],s=>JSON.parse(s));
  return {room,host,guest,bot,command,draft,saved};
}

test('draft archive handles abandoned cards, cancellation, private fields, departure and rolling chat',()=>{
  const {room,host,guest,bot,command,draft,saved}=setup();
  const edit=draft('draft an email to test@example.test subject: Launch body: Thursday');
  assert.equal(saved()[0].data.title,'Launch');
  assert.ok(edit('claim',{fields:{from:'unshared@example.test'}}).error);
  assert.ok(edit('edit',{fields:{folder:'hidden'}}).error);
  edit('edit',{fields:{body:'Final version'}});
  edit('claim');
  assert.equal(saved()[0].state,'Unconfirmed');
  assert.ok(edit('finish',{result:'Sent'},host).error);
  bot.left(guest);
  assert.equal(saved()[0].state,'Unconfirmed');
  assert.equal(saved()[0].data.body,'Final version');
  assert.doesNotMatch(JSON.stringify(saved()),/hidden|unshared/);
  const aborted=draft('create a note "Abandoned"');
  aborted('cancel');
  assert.equal(saved().length,1);
  const message=draft('draft a message saying No external calls');
  message('claim');message('finish',{result:'Draft'});
  for(let i=0;i<110;i++)command(host,'chat-only',{question:'What is 7 times 6?'});
  assert.ok(!room.chat.some(e=>e.draft));
  assert.equal(saved().length,2);
  assert.equal(saved()[1].state,'Draft');
  assert.equal(saved()[1].data.body,'No external calls');
});

test('an addressed voice request survives removal of Scout and retains only the requested output',async()=>{
  const {host,guest,room,bot,command,saved}=setup();
  const {value:{id}}=command(host,'invite');
  command(host,'ask',{question:'Privately show me the dashboard in my workspace'});
  assert.deepEqual(saved(),[]);
  bot.caption(guest,{type:'caption',text:'Hey Scout, create a task called "Share release notes"',at:Date.now()},{utterance:randomUUID(),participant:id});
  await delay(1200);
  command(host,'remove');
  assert.equal(bot.state(room),null);
  assert.equal(saved().length,1);
  assert.equal(saved()[0].kind,'task');
  assert.equal(saved()[0].data.title,'Share release notes');
});

test('plain written deliverables are retained once, without archiving questions or unavailable answers',async()=>{
  const {guest,command,saved}=setup();
  command(guest,'chat-only',{question:'Please write a launch outline'});
  await delay(10);
  assert.equal(saved().length,1);
  assert.equal(saved()[0].data.body,'Here is the full plan.');
  assert.equal(artifacts.written('Where was the launch?','Here'),null);
  assert.equal(artifacts.written('Write a plan','I need a date first'),null);
});

test('public stage outputs preserve formats through changes, without storing rejected data or presenter controls',()=>{
  const {host,guest,command,saved}=setup();
  command(host,'invite');
  for(const [i,content] of [
    {kind:'document',title:'Brief',rows:[['Plan','Our plan']]},
    {kind:'sheet',title:'Projections',rows:[['Name','Q1'],['A','=123']]},
    {kind:'slides',title:'Slides',rows:[['Title','Text']],slides:[{layout:'columns',right:'Second'}]},
    {kind:'document',title:'Design',rows:[['Drawing','Sketch']],drawing:[{points:[[5,7],[13,20]],width:3,color:'#00ff00'}]}
  ].entries()){
    const args={action:'start',content:{...content,privateId:'unshared',token:'hidden'},revision:i};
    assert.ok(command(guest,'stage',args).error);
    const result=command(host,'stage',args);
    assert.ok(result.ok,result.error);
  }
  assert.deepEqual(saved().map(item=>item.kind),['doc','sheet','slide','drawing']);
  assert.doesNotMatch(JSON.stringify(saved()),/hidden|unshared/);
  assert.equal(saved()[0].data.body,'Plan\nOur plan');
  assert.equal(saved()[2].data.presentation.slides[0].right,'Second');
  assert.equal(saved()[3].data.presentation.drawing[0].width,3);
});

test('live visual corrections replace the original, including source attribution and board edits',()=>{
  const room={archiveRun:randomUUID()};
  const id=randomUUID(),v={id,title:'Sales',style:'line',panels:[{name:'Sales',unit:'USD',rows:[['Q1',50]]}],
    checkedAt:Date.now(),sources:[{url:'https://example.test',name:'Example'}],attribution:[['Q1','2027-01','1']]};
  rememberScoutArtifact(room,artifacts.visual(v));
  v.panels[0].rows[0][1]=150;
  rememberScoutArtifact(room,artifacts.visual(v));
  const saved=JSON.parse(room.scoutArtifacts.get(id));
  assert.equal(room.scoutArtifacts.size,1);
  assert.equal(saved.data.presentation.rows[0][1],150);
  assert.equal(saved.data.sources[1][1],'https://example.test');
  assert.equal(artifacts.visual({...v,loading:true}),null);
  assert.equal(artifacts.visual({...v,example:'What data?'}),null);
  const whiteboard={id:randomUUID(),style:'board',title:'Sketch',rows:[[1,'[[12,13],[14,15]]']]};
  assert.deepEqual(artifacts.visual(whiteboard).data.presentation.drawing[0].points,[[12,13],[14,15]]);
  assert.equal(artifacts.visual({...whiteboard,rows:[]}),null);
  assert.deepEqual(artifacts.visual({id,title:'Workflow',steps:['Draft','Review']}).data.presentation.rows[2],['2','Review']);
  assert.equal(artifacts.visual({id,title:'Ratio',style:'donut',rows:[['A',10,'%'],['B',90,'%']]}).kind,'chart');
});

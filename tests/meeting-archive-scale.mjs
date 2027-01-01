import {test} from 'node:test';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createMeetingArchive,rememberScoutArtifact} from '../server/meetings/meeting-archive.mjs';

async function setup(t){
  const directory=await mkdtemp(join(tmpdir(),'meeting-volume-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  const archive=createMeetingArchive(directory),key=randomUUID();
  const room={archiveRun:randomUUID(),startedAt:Date.now()-12*3600000,endedAt:Date.now(),chat:[],transcript:[]};
  await archive.reserve(key,randomUUID());
  archive.begin(key,room);
  const folder=join(directory,key,room.archiveRun);
  return {directory,archive,key,room,folder,run:room.archiveRun};
}
const doc=(sourceId,body)=>({sourceId,kind:'doc',state:'Created',data:{title:'Report '+sourceId,body}});

test('a long meeting persists every Scout output beyond both 8 MiB and 30 MiB, in order after restart',async t=>{
  const {archive,directory,key,room,folder,run}=await setup(t);
  const count=3200,ids=Array.from({length:count},()=>randomUUID());
  const body='量'.repeat(3650);
  for(let i=0;i<count;i++){
    rememberScoutArtifact(room,doc(ids[i],body+i));
    if(i%37===0)await room.scoutStore.flush();
  }
  assert.equal(room.scoutArtifacts,undefined);
  const deleted=randomUUID();
  rememberScoutArtifact(room,doc(deleted,'discard'));
  rememberScoutArtifact(room,null,deleted);
  for(let edit=0;edit<=100;edit++)rememberScoutArtifact(room,doc(ids[0],'edit '+edit));
  assert.equal(await archive.artifacts(key,run,0),null);
  assert.equal(await archive.finalize(key,room),true);
  const fresh=createMeetingArchive(directory);
  const [session]=await fresh.list(key);
  assert.equal(session.scoutCount,count);
  assert.ok(session.materialsSize>30*1024*1024);
  const summary=await fresh.summary(key,run);
  assert.equal(summary.scoutArtifacts,undefined);
  assert.equal(summary.scoutPages,session.scoutPages);
  let n=0;
  for(let i=0;i<session.scoutPages;i++){
    const items=await fresh.artifacts(key,run,i);
    assert.ok(items.length<=32&&items.length>0);
    for(const item of items){
      assert.equal(item.sourceId,ids[n]);
      assert.equal(item.data.body,n?body+n:'edit 100');
      n++;
    }
  }
  assert.equal(n,count);
  assert.equal(await fresh.artifacts(key,run,session.scoutPages),null);
  if(process.platform==='darwin')execFileSync('/usr/bin/unzip',['-tq',join(folder,'materials.zip')]);
  const bytes=await readFile(join(folder,'materials.zip'));
  const end=bytes.length-22;
  let pos=bytes.readUInt32LE(end+16);
  const entries=new Map();
  while(pos<end){
    assert.equal(bytes.readUInt32LE(pos),0x02014b50);
    const nameSize=bytes.readUInt16LE(pos+28);
    const name=bytes.subarray(pos+46,pos+46+nameSize).toString();
    const local=bytes.readUInt32LE(pos+42);
    const at=local+30+bytes.readUInt16LE(local+26)+bytes.readUInt16LE(local+28);
    entries.set(name,bytes.subarray(at,at+bytes.readUInt32LE(pos+24)));
    pos+=46+nameSize+bytes.readUInt16LE(pos+30)+bytes.readUInt16LE(pos+32);
  }
  const data=entries.get('scout-artifacts.json');
  assert.equal(JSON.parse(data).length,count);
  assert.equal(JSON.parse(entries.get('meeting.json')).room,key);
  console.log({hours:12,files:n,bytes:data.length,pages:session.scoutPages});
});

test('storage failure blocks publication and retries without silently dropping pending writes',async t=>{
  const {archive,key,room,folder}=await setup(t);
  await mkdir(folder);
  const blocker=join(folder,'scout-work');
  await writeFile(blocker,'busy');
  rememberScoutArtifact(room,doc('one','hello'));
  await assert.rejects(archive.finalize(key,room));
  assert.deepEqual(await archive.list(key),[]);
  await rm(blocker);
  assert.ok(await archive.finalize(key,room));
  assert.deepEqual((await archive.summary(key,room.archiveRun)).scoutArtifacts,[doc('one','hello')]);
});

test('many small outputs use bounded pages, retain the last item and keep the summary small',async t=>{
  const {archive,key,room,run}=await setup(t);
  for(let i=0;i<65;i++)rememberScoutArtifact(room,doc(String(i),'small'));
  await archive.finalize(key,room);
  assert.equal((await archive.summary(key,run)).scoutPages,3);
  assert.deepEqual(await archive.artifacts(key,run,2),[doc('64','small')]);
});

test('a few large outputs split by byte size also keep the last page',async t=>{
  const {archive,key,room,run}=await setup(t);
  const first=doc('one','a'.repeat(170000)),second=doc('two','b'.repeat(170000));
  for(const item of [first,second])rememberScoutArtifact(room,item);
  await archive.finalize(key,room);
  assert.equal((await archive.summary(key,run)).scoutPages,2);
  assert.deepEqual(await archive.artifacts(key,run,0),[first]);
  assert.deepEqual(await archive.artifacts(key,run,1),[second]);
});

test('human chat survives rollover without adding Scout commands or raw cards to summary sources',async t=>{
  const {archive,key,room,run}=await setup(t);
  for(let i=0;i<250;i++){
    room.scoutStore.retainMessage({at:i,name:'Maya',text:i?'Update '+i:'We decided to launch Thursday.',draft:{token:'secret'}});
  }
  room.scoutStore.retainMessage({at:251,name:'Alex',text:'Make a draft',scoutPrompt:true});
  room.scoutStore.retainMessage({at:251,name:'Scout',text:'Email draft',scout:true,draft:{mailbox:'secret'}});
  room.chat=[{name:'Maya',text:'I will follow up.',at:252},{name:'Scout',text:'Here is a draft.',at:253,scout:true}];
  await archive.finalize(key,room);
  const saved=await archive.summary(key,run);
  assert.equal(saved.chatLines.length,251);
  assert.equal(saved.chatCount,254);
  assert.match(saved.chat,/Alex: Make a draft\n.*Scout: Email draft/);
  assert.doesNotMatch(saved.chat,/secret/);
  assert.equal(saved.chatLines.at(0).text,'We decided to launch Thursday.');
  assert.equal(saved.chatLines.at(-1).text,'I will follow up.');
  assert.doesNotMatch(JSON.stringify(saved.chatLines),/secret|draft/);
  assert.ok(await archive.finalize(key,room));
});

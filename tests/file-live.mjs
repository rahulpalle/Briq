import test from 'node:test';
import assert from 'node:assert/strict';
import {readSharedFileLive,sharedFileLive} from '../deploy/file-live.mjs';

function memoryStore(){
  const db=new Map();
  return {
    async read(key){return db.has(key)?{value:structuredClone(db.get(key).value),etag:db.get(key).etag}:null;},
    async write(key,value,options){
      const current=db.get(key);
      if(options?.ifMatch && current?.etag!==options.ifMatch)throw Object.assign(Error('conflict'),{status:412});
      db.set(key,{value:structuredClone(value),etag:crypto.randomUUID()});
    },
    async insert(key,value){
      if(db.has(key))return structuredClone(db.get(key).value);
      db.set(key,{value:structuredClone(value),etag:crypto.randomUUID()});
      return value;
    }
  };
}

test('live room stores presence and ordered edits for collaborators',async()=>{
  const store=memoryStore();
  const fileId=crypto.randomUUID();
  const first=await sharedFileLive(store,fileId,'owner','owner','Owner',{
    presence:{typing:true,view:{kind:'note',start:2,end:2},color:'#5b8def',pointer:{surface:'note',x:.2,y:.3}},
    ops:[{id:'op-owner-1',kind:'note-text',payload:{op:'insert',after:'start',text:'Hi',ids:['a','b']}}]
  });
  assert.equal(first.seq,1);
  assert.equal(first.ops[0].payload.text,'Hi');
  assert.equal(first.people[0].pointer,null);
  const peer=await sharedFileLive(store,fileId,'editor','editor','Editor',{
    presence:{view:{kind:'note',start:0,end:0}},
    ops:[{id:'op-editor-1',kind:'note-text',payload:{op:'insert',after:'b',text:'!',ids:['c']}}]
  },0);
  assert.equal(peer.ops.length,2);
  assert.equal(peer.people.length,2);
  await assert.rejects(sharedFileLive(store,fileId,'viewer','viewer','Viewer',{
    ops:[{id:'op-viewer-1',kind:'note-text',payload:{op:'insert',after:'start',text:'no',ids:['z']}}]
  }),{status:403});
  const view=await sharedFileLive(store,fileId,'viewer','viewer','Viewer',{presence:{view:{kind:'note',start:1}}});
  assert.equal(view.people.some(person=>person.user==='viewer'),true);
  await sharedFileLive(store,fileId,'owner','owner','Owner',{checkpoint:{seq:2,contentVersion:3}});
  const after=await readSharedFileLive(store,fileId,'editor',0);
  assert.equal(after.checkpointSeq,2);
  assert.equal(after.ops.length,2);
  const missed=await readSharedFileLive(store,fileId,'editor',0);
  assert.equal(missed.ops[0].payload.text,'Hi');
});

test('concurrent live writes keep both collaborators and their edits',async()=>{
  const store=memoryStore();
  const fileId=crypto.randomUUID();
  const preferred='#d62828';
  await sharedFileLive(store,fileId,'owner','owner','Owner',{presence:{color:preferred}});
  const [owner,editor]=await Promise.all([
    sharedFileLive(store,fileId,'owner','owner','Owner',{
      presence:{color:preferred,typing:true,view:{kind:'note',start:4,end:4}},
      ops:[{id:'op-owner-race',kind:'note-text',payload:{op:'insert',after:'start',text:'A',ids:['a']}}]
    }),
    sharedFileLive(store,fileId,'editor','editor','Editor',{
      presence:{color:preferred,typing:true,view:{kind:'note',start:1,end:1}},
      ops:[{id:'op-editor-race',kind:'note-text',payload:{op:'insert',after:'start',text:'B',ids:['b']}}]
    })
  ]);
  const room=await readSharedFileLive(store,fileId,'owner',0);
  assert.equal(room.people.some(person=>person.user==='owner' && person.typing),true);
  assert.equal(room.people.some(person=>person.user==='editor' && person.typing),true);
  assert.equal(room.ops.some(op=>op.id==='op-owner-race'),true);
  assert.equal(room.ops.some(op=>op.id==='op-editor-race'),true);
  const colors=Object.fromEntries(room.people.map(person=>[person.user,person.color]));
  assert.equal(colors.owner,preferred);
  assert.notEqual(colors.editor,colors.owner);
  const caret={x:2520,y:1440,points:12,layout:0};
  const pointer={action:'click',surface:'office',x:.4,y:.5};
  await sharedFileLive(store,fileId,'editor','editor','Editor',{
    presence:{color:preferred,typing:true,view:{kind:'doc',start:16,end:16,caret},pointer}
  });
  const refreshed=await readSharedFileLive(store,fileId,'owner');
  const editorPresence=refreshed.people.find(person=>person.user==='editor');
  assert.equal(editorPresence.color,colors.editor);
  assert.deepEqual(editorPresence.view.caret,caret);
  assert.deepEqual(editorPresence.pointer,pointer);
  assert.equal(owner.people.length>=1,true);
  assert.equal(editor.people.length>=1,true);
});

test('the first ten collaborators get distinct room palette colors',async()=>{
  const store=memoryStore();
  const fileId=crypto.randomUUID();
  for(let index=0;index<10;index++){
    const user='collaborator-'+index;
    await sharedFileLive(store,fileId,user,'editor',user,{presence:{color:'#5b8def'}});
  }
  const {people}=await readSharedFileLive(store,fileId,'collaborator-0');
  const colors=new Set(people.map(person=>person.color));
  assert.equal(colors.size,10);
  assert.ok(colors.has('#db4d81'));
  assert.ok(colors.has('#879d29'));
  const original=people.find(person=>person.user==='collaborator-9').color;
  const refreshed=await sharedFileLive(store,fileId,'collaborator-9','editor','Collaborator 9',{presence:{color:'#5b8def'}});
  assert.equal(refreshed.people.find(person=>person.user==='collaborator-9').color,original);
});

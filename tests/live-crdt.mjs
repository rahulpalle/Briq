import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source=await readFile(new URL('../src/features/sharing/live-collab.js',import.meta.url),'utf8');
const start=source.indexOf('function liveId');
const end=source.indexOf('function noteSurface');
const load=new Function(source.slice(start,end)+'\nreturn {createTextCrdt,textDiffOps,translateDocOp};');
const {createTextCrdt,textDiffOps,translateDocOp}=load();

test('replacing a note keeps the shared prefix and suffix in order',()=>{
  const local=createTextCrdt('Ready for review');
  local.kind='note-text';
  const remote=createTextCrdt('Ready for review');
  remote.kind='note-text';
  const ops=textDiffOps(local,'Approved for review','editoruser');
  for(const op of ops)remote.apply(op);
  assert.equal(local.render(),'Approved for review');
  assert.equal(remote.render(),'Approved for review');
});

test('concurrent inserts after the same character converge',()=>{
  const a=createTextCrdt('Agenda');
  const b=createTextCrdt('Agenda');
  a.kind='doc-text';
  b.kind='doc-text';
  const opA={id:'op-owner-a',kind:'doc-text',payload:{op:'insert',after:'seed-5',text:' owner',ids:[...' owner'].map((_,i)=>'a'+i)}};
  const opB={id:'op-editor-b',kind:'doc-text',payload:{op:'insert',after:'seed-5',text:' editor',ids:[...' editor'].map((_,i)=>'b'+i)}};
  a.apply(opA);a.apply(opB);
  b.apply(opB);b.apply(opA);
  assert.equal(a.render(),b.render());
  assert.match(a.render(),/owner/);
  assert.match(a.render(),/editor/);
});

test('concurrent Writer inserts follow the CRDT position',()=>{
  function applyWriter(text,ops){
    for(const op of ops){
      if(op.payload.op==='insert')text=text.slice(0,op.payload.index)+op.payload.text+text.slice(op.payload.index);
      else text=text.slice(0,op.payload.index)+text.slice(op.payload.index+(op.payload.length || 1));
    }
    return text;
  }
  const owner=createTextCrdt('Agenda');
  const editor=createTextCrdt('Agenda');
  owner.kind='doc-text';
  editor.kind='doc-text';
  let ownerText='Agenda',editorText='Agenda';
  const ownerOps=textDiffOps(owner,'Agenda owner','owneruser');
  const editorOps=textDiffOps(editor,'Agenda editor','editoruser');
  ownerText=applyWriter(ownerText,ownerOps.map(op=>({...op,payload:{...op.payload,index:6}})));
  editorText=applyWriter(editorText,editorOps.map(op=>({...op,payload:{...op.payload,index:6}})));
  ownerText=applyWriter(ownerText,editorOps.flatMap(op=>translateDocOp(owner,op)));
  editorText=applyWriter(editorText,ownerOps.flatMap(op=>translateDocOp(editor,op)));
  assert.equal(owner.render(),editor.render());
  assert.equal(ownerText,owner.render());
  assert.equal(editorText,editor.render());
});

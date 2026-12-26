import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';

const source=await readFile(new URL('../live-collab.js',import.meta.url),'utf8');
const start=source.indexOf('function liveId');
const end=source.indexOf('function noteSurface');
const load=new Function(source.slice(start,end)+'\nreturn {createTextCrdt,textDiffOps};');
const {createTextCrdt,textDiffOps}=load();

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

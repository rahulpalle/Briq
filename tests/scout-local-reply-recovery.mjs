import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync('src/features/scout/assistant.js','utf8').match(/async function scoutReasonLocally[\s\S]+?\n}/)[0];
function setup(responses,controller){
  const sent=[];
  const ask=runInNewContext(source+'\nscoutReasonLocally',{
    scoutEndpoint:x=>x,performance,SyntaxError,TypeError,fetch:async(url,init)=>{
      assert.equal(url,'reason');
      sent.push(init.body);
      if(controller)controller.abort();
      return responses.shift();
    }
  });
  return {ask,sent};
}
test('repair malformed, empty or missing successful payloads once, preserving history',async()=>{
  for(const bad of [new Response('{'),Response.json(null),Response.json({text:'  '}),Response.json({text:123})]){
    const {ask,sent}=setup([bad,Response.json({text:'Done'})]);
    assert.equal(await ask('Next?',new AbortController().signal,[{role:'user',content:'Earlier'}]),'Done');
    assert.equal(sent.length,2);
    assert.equal(sent[1],sent[0]);
  }
});
test('never retry errors, cancellations or repeated blank responses indefinitely',async()=>{
  for(const [first,count] of [[Response.json({error:'busy'},{status:429}),1],[Response.json({error:'declined'}),1],[Response.json({}),2]]){
    const {ask,sent}=setup([first,Response.json({text:''})]);
    await assert.rejects(ask('Next?'));
    assert.equal(sent.length,count);
  }
  const controller=new AbortController();
  const {ask,sent}=setup([Response.json({})],controller);
  await assert.rejects(ask('Next?',controller.signal),{name:'AbortError'});
  assert.equal(sent.length,1);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const source=readFileSync('src/features/scout/assistant.js','utf8').match(/async function scoutReasonLocally[\s\S]+?\n}/)[0];
function setup(responses,controller){
  const sent=[];
  const ask=runInNewContext(source+'\nscoutReasonLocally',{
    scoutEndpoint:x=>x,performance,SyntaxError,TypeError,AbortSignal,fetch:async(url,init)=>{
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

test('a stalled local response shares the original deadline across both attempts',async()=>{
  const expires=new AbortController(),signals=[];
  const ask=runInNewContext(source+'\nscoutReasonLocally',{
    performance,SyntaxError,TypeError,scoutEndpoint:s=>s,
    AbortSignal:{any:signals=>AbortSignal.any(signals),timeout:ms=>{
      assert.equal(ms,80000);
      return expires.signal;
    }},
    fetch:async(url,{signal})=>{
      signals.push(signal);
      if(signals.length===1)return Response.json({});
      return {ok:true,json:async()=>{
        expires.abort(new DOMException('Timed out','TimeoutError'));
        signal.throwIfAborted();
      }};
    }
  });
  await assert.rejects(ask('Hello',new AbortController().signal),{name:'TimeoutError'});
  assert.equal(signals.length,2);
  assert.equal(signals[0],signals[1]);
});

test('inline questions allow time for reasoning and preserve a stalled body timeout without a second submission',async()=>{
  const inline=readFileSync('src/features/scout/assistant.js','utf8').match(/async function answerScoutInline[\s\S]+?\n}/)[0];
  for(const effort of [undefined,'high','xhigh']){
    const expires=new AbortController();
    let sent=0;
    const ask=runInNewContext(inline+'\nanswerScoutInline',{
      pendingAssistantModels:null,$:()=>null,scoutPromptLimit:4000,scoutEndpoint:()=>'/api/assistant',
      assistantRoute:()=>({model:'fixture',reasoningEffort:effort}),scoutUtilities:{answerTurn:()=>undefined},
      AbortSignal:{timeout:ms=>{
        assert.equal(ms,effort?95000:45000);
        return expires.signal;
      }},
      fetch:async(url,{body,signal})=>{
        sent++;
        assert.equal(signal,expires.signal);
        const payload=JSON.parse(body);
        assert.equal(payload.allowActions,false);
        assert.equal(payload.sharedReply,true);
        return {ok:true,json:async()=>{
          expires.abort(new DOMException('Timed out','TimeoutError'));
          signal.throwIfAborted();
        }};
      }
    });
    await assert.rejects(ask('Explain the proposal.',{page:{label:'Plan',text:'Some text'}}),{name:'TimeoutError'});
    assert.equal(sent,1);
  }
});

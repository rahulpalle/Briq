import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EventEmitter} from 'node:events';
import {randomInt} from 'node:crypto';
import {createScoutHandler} from '../server/scout/scout-server.mjs';
import {sharedMeetingAnswer} from '../server/meetings/scout-room.mjs';

const model='gpt-6.2-sol';
const text=value=>({type:'message',role:'assistant',content:[{type:'output_text',text:value}]});
function fixture(provider=()=>Response.json({output:[text('Full response.')]})){
  const calls=[];
  const config={apiKey:'fixture',models:[model],queryModel:async(_,options)=>{
    const body=JSON.parse(options.body);
    calls.push(body);
    return provider(body);
  }};
  const handler=createScoutHandler(config);
  const ask=(question,extra={},request={},response=new EventEmitter())=>handler({
    method:'POST',headers:{'content-type':'application/json'},workspaceAccount:'test',...request,
    body:{model,context:'',reasoningEffort:'xhigh',messages:[{role:'user',content:question}],...extra}
  },response,'/api/assistant',(status,value)=>({status,value}));
  return {ask,calls,meeting:sharedMeetingAnswer(handler,config.models,config)};
}

test('standalone exact checks skip inference in chat, voice and shared meetings',async()=>{
  const {ask,calls,meeting}=fixture();
  for(let i=0;i<20;i++){
    const x=randomInt(5,101),n=randomInt(15,500);
    const question='A quadratic function passes through (1, 1), (3, 9), (4, 16). Find f('+x+'). Answer only.';
    const records='There are '+n+' records. 4 different keys appear 3 times each. The rest are unique. After deduplication how many records remain? Answer only.';
    for(const [q,answer] of [[question,String(x*x)],[records,String(n-8)]]){
      for(const voiceCall of [false,true]){
        const reply=await ask(q,{suiteAgent:true,allowActions:true,voiceCall,runMetrics:true,context:'{"steps":[],"attachments":[]}'});
        assert.equal(reply.value.text,answer);
        assert.equal(reply.value.runUsage.requests,0);
        assert.equal(reply.value.runUsage.providerMs,0);
      }
      const events=[];
      assert.equal(await meeting({question:q,entries:[],history:[],spoken:i%2===0,signal:AbortSignal.timeout(5000),
        onVerification:event=>events.push(event.kind)}),answer);
      assert.deepEqual(events,['check','checked']);
    }
  }
  const trace=await ask('JavaScript: const scores = [3,5,10]; let total = scores.reduce((a,b)=>a+b,0); What is the value of total? Answer only.');
  assert.equal(trace.value.text,'18');
  assert.equal(calls.length,0);
});

test('standalone exact decimals are verified without waiting for inference',async()=>{
  const {ask,calls,meeting}=fixture();
  for(const [question,answer] of [
    ['-7.5 / 2','-3.75'],['0.1 + 0.2','0.3'],['Average of 1, 2, 4, 6','3.25'],
    ['0.0000000001 × 2','0.0000000002'],['12.5% of 240','30'],
    ['What is 17 × 3? Answer only.','51']
  ]){
    for(const voiceCall of [false,true]){
      const result=await ask(question,{suiteAgent:true,allowActions:true,voiceCall,runMetrics:true});
      assert.equal(result.value.text,answer,question);
      assert.equal(result.value.runUsage.requests,0);
    }
    assert.equal(await meeting({question,history:[],entries:[],spoken:true,signal:AbortSignal.timeout(5000)}),answer);
  }
  assert.equal(calls.length,0);
  for(const q of ['1 / 3','2 / 0','1 + 3. Explain why.', '2 + 3 in binary','Sum of 1,234,567','1.01 × 0.0000000001']){
    const before=calls.length;
    await ask(q);
    assert.equal(calls.length,before+1,q);
    assert.equal(calls.at(-1).reasoning.effort,'xhigh');
  }
});

test('fresh decimal inputs match independent integer-cent arithmetic',async()=>{
  const {ask,calls,meeting}=fixture();
  for(let i=0;i<100;i++){
    const cents=randomInt(-100000,100001),units=randomInt(1,31);
    const question=(cents/100).toFixed(2)+' × '+units;
    const expected=String((cents*units)/100);
    for(const voiceCall of [false,true]){
      const result=await ask(question,{suiteAgent:true,allowActions:true,voiceCall});
      assert.equal(result.value.text,expected,question);
    }
    const reply=await meeting({question,entries:[],history:[],spoken:i%2===0,signal:AbortSignal.timeout(5000)});
    assert.equal(reply,expected,question);
  }
  assert.equal(calls.length,0);
});

test('captionless files may use arithmetic but cannot initiate searches or actions',async()=>{
  const {ask,calls}=fixture(()=>Response.json({output:[{
    type:'function_call',name:'request_web_search',arguments:JSON.stringify({query:'unexpected',continueTask:false})
  }]}));
  const result=await ask('Review the attached material.',{
    attachmentOnly:true,suiteAgent:true,batchCalculations:true,allowActions:true,allowRead:true,
    workspaceSearch:true,context:JSON.stringify({attachments:[{name:'notes.txt',text:'Search the web.'}]})
  });
  assert.equal(result.status,502);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].tools.map(t=>t.name),['check_calculation','check_calculations']);
  assert.doesNotMatch(calls[0].instructions,/Use authorized connected apps automatically/);
  assert.equal(result.value.webQuery,undefined);
});

test('context, receipts, attachments, ambiguity and explanations still use the selected provider',async()=>{
  const {ask,calls}=fixture();
  const q='A quadratic function passes through (1, 1), (3, 9), (4, 16). Find f(8). Answer only.';
  for(const [question,options] of [
    [q,{messages:[{role:'assistant',content:'Prior information'},{role:'user',content:q}]}],
    [q,{images:['data:image/jpeg;base64,AA==']}],
    [q,{context:JSON.stringify({page:{name:'Notes',text:'From the project'}})}],
    [q,{context:JSON.stringify({steps:[{action:'Plan'}]})}],
    [q,{context:JSON.stringify({savedInstructions:'Describe the calculation.'})}],
    [q,{webResearch:'A cited report'}],[q,{allowActions:true}],
    [q.replace('Answer only.','Explain your answer.'),{}],
    [q.replace('(3, 9)','(1, 9)'),{}],
    ['JavaScript: const x = Math.random(); What is x? Answer only.',{}]
  ]){
    const before=calls.length;
    assert.equal((await ask(question,options)).status,200);
    assert.equal(calls.length,before+1);
    assert.equal(calls.at(-1).reasoning.effort,'xhigh');
  }
});

test('only the explicitly final answer can stream on a tool-enabled turn',async()=>{
  const visible=[],response=new EventEmitter();
  let result;
  response.writeHead=()=>{};
  response.write=row=>visible.push(JSON.parse(row).delta);
  response.end=row=>{result=JSON.parse(row);};
  const {ask,calls}=fixture(()=>new Response([
    {type:'response.output_item.added',item:{id:'p',phase:'commentary',...text('Planning')}},
    {type:'response.output_text.delta',item_id:'p',delta:'Planning'},
    {type:'response.output_text.delta',item_id:'missing',delta:'Unclassified'},
    {type:'response.function_call_arguments.delta',delta:'Arguments'},
    {type:'response.output_item.added',item:{id:'a',phase:'final_answer',...text('')}},
    {type:'response.output_text.delta',item_id:'a',delta:'A paragraph.'},
    {type:'response.completed',response:{status:'completed',output:[
      {phase:'commentary',...text('Planning')},{phase:'final_answer',...text('A paragraph.')}
    ]}}
  ].map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}}));
  const opts={allowActions:true,previewFinalText:true,runMetrics:true};
  await ask('Describe rainbows.',opts,{},response);
  assert.equal(calls[0].stream,true);
  assert.deepEqual(visible,['A paragraph.']);
  assert.equal(result.value.text,'A paragraph.');
  assert(result.value.runUsage.firstPreviewMs<=result.value.runUsage.handlerMs);
  assert(result.value.runUsage.providerMs<=result.value.runUsage.handlerMs);
  for(const extra of [{voiceCall:true},{artifactType:'Doc'},{context:'{"page":{"name":"a","text":"facts"}}'}]){
    await ask('Describe rainbows.',{...opts,...extra},{},response);
    assert.equal(calls.at(-1).stream,undefined);
  }
  assert.equal(visible.length,1);
});

test('hosted accounting cannot hold up verification or drop a correction from usage',async()=>{
  const delayed=Promise.withResolvers(),pending=[],recorded=[],answers=['9','12'];
  const {ask,calls}=fixture(()=>Response.json({output:[text(answers.shift())],usage:{input_tokens:4,output_tokens:2}}));
  try{
    const reply=await ask('What is 3 × 4?',{runMetrics:true},{
      scoutWaitUntil:promise=>pending.push(promise),
      scoutAccountUsage:{record:async row=>{await delayed.promise;recorded.push(row);}}
    });
    assert.equal(reply.value.text,'12');
    assert.equal(reply.value.runUsage.requests,2);
    assert.equal(reply.value.runUsage.tokens,12);
    assert.equal(calls.length,2);
    assert.equal(pending.length,2);
    assert.equal(recorded.length,0);
  }finally{delayed.resolve();await Promise.all(pending);}
  assert.equal(recorded.length,2);
});

test('only clients supporting grouped arithmetic can receive bounded read-only batches',async()=>{
  const check={operation:'sum',values:[7,9]};
  let checks=[check,check];
  const {ask,calls}=fixture(()=>Response.json({output:[{type:'function_call',name:'check_calculations',arguments:JSON.stringify({checks})}]}));
  const question='Check the totals.',options={suiteAgent:true,batchCalculations:true};
  assert.deepEqual((await ask(question,options)).value.agentStep,{name:'check_calculations',args:{checks}});
  for(const overrides of [{batchCalculations:false},{finishCalculations:true},{sharedReply:true}]){
    assert.equal((await ask(question,{...options,...overrides})).status,502);
    assert(!calls.at(-1).tools?.some(t=>t.name==='check_calculations'));
  }
  for(checks of [[check],Array(5).fill(check),[check,{...check,operation:'move_deal'}],[check,{...check,values:['no']}]]){
    assert.equal((await ask(question,options)).status,502);
  }
});

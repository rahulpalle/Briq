import assert from 'node:assert/strict';
import {test} from 'node:test';
import {EventEmitter} from 'node:events';
import {randomInt} from 'node:crypto';
import {createScoutHandler} from '../server/scout/scout-server.mjs';
import {sharedMeetingAnswer} from '../server/meetings/scout-room.mjs';
import utilities from '../src/features/scout/scout-utilities.js';
import {requestedFormat} from '../server/scout/quantity-checks.mjs';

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
  await ask('Describe rainbows.',{...opts,voiceCall:true,captionPreview:true},{},response);
  assert.equal(calls.at(-1).stream,true);
  assert.deepEqual(visible,['A paragraph.','A paragraph.']);
  for(const extra of [{callFormat:'visual'},{optionalViews:true},{sharedReply:true}]){
    await ask('Describe rainbows.',{...opts,voiceCall:true,captionPreview:true,...extra},{},response);
    assert.equal(calls.at(-1).stream,undefined);
  }
});

test('strict exact shortcuts agree across controllers and skip only standalone work',async()=>{
  const {ask,calls,meeting}=fixture();
  for(const [prompt,expected] of [
    ['Decrease 20.50 by 12.5%. Return only the number.','17.9375'],
    ['Which number is smaller: -2.3100 or -2.302? Answer only.','-2.3100'],
    ['Which is greater, 9007199254740993 or 9007199254740992? Answer only.','9007199254740993'],
    ['Convert 2 days and 10 minutes to minutes. Answer only.','2890 minutes'],
    ['Calculate the yearly cost of 11 accounts at $2.75 per account per month. Answer only.','$363'],
    ['What does Python print? Reply with only the output.\nprint(sum(range(14, -1, -3)))','40'],
    ['What does Python print?\nprint(len(range(-2)))','0'],
    ['What does Python print?\nprint(sum(range(10000000000)))','49999999995000000000']
  ]){
    assert.equal(utilities.answer(prompt),expected,prompt);
    for(const voiceCall of [false,true]){
      const res=await ask(prompt,{suiteAgent:true,allowActions:true,voiceCall});
      assert.equal(res.value.text,expected,prompt);
    }
    assert.equal(await meeting({question:prompt,entries:[],history:[],spoken:true,signal:AbortSignal.timeout(5000)}),expected,prompt);
  }
  assert.equal(calls.length,0);
  for(const q of ['Increase 80 by 10% and explain. Answer only.','Which is larger, 2.0 or 2? Answer only.',
    'Convert 1 hour and 3 minutes to hours. Answer only.','What does Python print?\nprint(sum(range(1,2,0)))',
    'What does Python print?\nprint(sum(range(4)))\nprint(7)','Decrease 500 by 20% then send it. Answer only.',
    'What is the annual cost of 5 users at $9 per account per month? Answer only.'])
    assert.equal(utilities.exactRequest(q),undefined,q);
});

test('automatic effort is conservative and only applies to isolated literal operations',async()=>{
  const {ask,calls,meeting}=fixture();
  const q='Convert this text to uppercase: hello world';
  await ask(q,{automaticEffort:true});
  assert.equal(calls.at(-1).reasoning.effort,'medium');
  for(const extra of [{automaticEffort:false},{context:'{"attachments":[{"name":"memo","text":"draft"}]}'},
    {messages:[{role:'user',content:'test'},{role:'assistant',content:'prior'},{role:'user',content:q}]}]){
    await ask(q,{automaticEffort:true,...extra});
    assert.equal(calls.at(-1).reasoning.effort,'xhigh');
  }
  await ask('Explain the economic impact of inflation.',{automaticEffort:true});
  assert.equal(calls.at(-1).reasoning.effort,'xhigh');
  await ask(q,{reasoningEffort:'low'});
  assert.equal(calls.at(-1).reasoning.effort,'low');
  await meeting({question:q,entries:[],history:[],spoken:true,signal:AbortSignal.timeout(5000)});
  assert.equal(calls.at(-1).reasoning.effort,'medium');
});

test('independent lookups cannot add writes or bypass scope and client capabilities',async()=>{
  const question='Find our reports and add 20 + 45.';
  const options={suiteAgent:true,workspaceSearch:true,batchCalculations:true,parallelChecks:true};
  const args={queries:['fee','volume'],checks:[{operation:'sum',values:[20,45]}]};
  const {ask,calls}=fixture(()=>Response.json({output:[{type:'function_call',name:'search_and_check',arguments:JSON.stringify(args)}]}));
  assert.deepEqual((await ask(question,options)).value.agentStep,{name:'search_and_check',args});
  assert.equal(calls[0].parallel_tool_calls,false);
  for(const extra of [{workspaceSearch:false},{parallelChecks:false},{sharedReply:true},{finishCalculations:true}]){
    assert.equal((await ask(question,{...options,...extra})).status,502);
  }
  args.checks[0].operation='create_file';
  assert.equal((await ask(question,options)).status,502);
});

test('single-field output preserves the exact identifier and leaves other text alone',()=>{
  const prompt='Return only the ticket ID from this record. Ticket J-007 starts soon.';
  assert.equal(requestedFormat(prompt,'Ticket ID: J-007'),'J-007');
  for(const text of ['Project ID: J-007','Ticket ID: J-07','Ticket ID: J-007 (tentative)'])
    assert.equal(requestedFormat(prompt,text),text);
});

test('fresh exact inputs agree with independent traversal, integer cents and decimal ordering',()=>{
  for(let i=0;i<400;i++){
    const a=randomInt(-90,91),b=randomInt(-90,91),step=randomInt(1,11)*(i%2?1:-1);
    let total=0;
    for(let j=a;step>0?j<b:j>b;j+=step)total+=j;
    const code='What does Python print?\nprint(sum(range('+[a,b,step].join(', ')+')))';
    assert.equal(utilities.exactRequest(code),String(total),code);
    const n=randomInt(1,121),cents=randomInt(1,100000);
    const monthly=(cents/100).toFixed(2);
    const fee='Find the annual cost of '+n+' seats at $'+monthly+' per seat per month. Return only the number.';
    assert.equal(utilities.exactRequest(fee),String(n*cents*12/100),fee);
    const pct='Reduce '+monthly+' by '+n+' percent. Answer only.';
    assert.equal(utilities.exactRequest(pct),String((100*cents-n*cents)/10000),pct);
    const larger='Which is larger, '+a/100+' or '+b/100+'? Answer only.';
    assert.equal(utilities.exactRequest(larger),a===b?undefined:String(Math.max(a,b)/100),larger);
    const duration='Convert '+n+' days and '+Math.abs(b)+' minutes to seconds. Return only the number.';
    assert.equal(utilities.exactRequest(duration),String((n*24*60+Math.abs(b))*60),duration);
  }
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

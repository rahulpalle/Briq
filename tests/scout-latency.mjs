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
    return provider(body,options.signal);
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

test('isolated transformations and flat records preserve requested order and literal values',()=>{
  for(let i=0;i<40;i++){
    const qty=randomInt(-5000,5000);
    const question='Return only JSON with keys city, stock and visible. Visible is true and stock is '+qty+' and city is Oslo.';
    assert.equal(utilities.answerTurn(question),undefined,'case mismatch requires review');
    assert.equal(utilities.answerTurn(question.replace('Visible','visible')),
      '{"city": "Oslo", "stock": '+qty+', "visible": true}');
  }
  for(const [q,answer] of [
    ['Convert this text to lowercase: Test BLOCK','test block'],
    ['Uppercase: Four seasons','FOUR SEASONS'],
    ['Count the words in this text:  quiet  summer night','3'],
    ['Remove extra spaces: two    words','two words'],
    ['Reverse this word: theta','ateht']
  ])assert.equal(utilities.answerTurn(q),answer);
  for(const q of ['Count the words in this text: part-time jobs','Uppercase: some text, then explain',
    'Reverse this word: apples and oranges','Return only JSON with keys city and count. City is Oslo and count is 42.',
    'Return only JSON with keys city and count. city is Lima and count is 03.',
    'Return only JSON with keys city and city. city is Lima and city is Paris.',
    'Return only JSON with keys zip and city. zip is 48123 and city is London.',
    'Return only JSON with keys city and count. city is Lima and count is 3. Then add one.'])
    assert.equal(utilities.answerTurn(q),undefined,q);
});

test('note retrieval checks corrections and refuses vague, stale or inconsistent ownership',()=>{
  const q='From these notes, give only the owner of rollout: Ada Chen owns rollout. Lea leads QA. Jack owns intake.';
  const update='Update: Ali now owns rollout. Who owns it now? Name only.';
  const pair=(content,result)=>[{role:'user',content},{role:'assistant',content:result}];
  const prior=pair(q,'Ada Chen'),history=[...prior,...pair(update,'Ali')];
  assert.equal(utilities.answerTurn(q),'Ada Chen');
  assert.equal(utilities.answerTurn(update,prior),'Ali');
  assert.equal(utilities.answerTurn('Who still owns intake? Name only.',history),'Jack');
  assert.equal(utilities.answerTurn('Who owns rollout? Only the name.',history),'Ali');
  assert.equal(utilities.answerTurn('Who leads QA? Only the name.',history),'Lea');
  for(const query of [q+' Sue owns rollout.',q+' Except Jack.',q.replace('Ada Chen','They'),
      'Who owns QA? Name only.',update.replace('rollout','payments'),q+' Delete records.',
      'Who owns intake? Name only. Explain.'])assert.equal(utilities.answerTurn(query,history),undefined,query);
  assert.equal(utilities.answerTurn(update,pair(q,'Jack')),undefined);
  assert.equal(utilities.answerTurn(update,[]),undefined);
});

test('permanent provider errors are distinguished from transient failures',async()=>{
  for(const status of [400,401,402,403,404,413,422,408,502,503,504]){
    const {ask}=fixture(()=>new Response('',{status}));
    for(const webQuery of [undefined,'public question']){
      const result=await ask('public question',{webQuery});
      assert.equal(result.value.retryable===false,status<500&&status!==408,status+' '+webQuery);
    }
  }
});

test('room research retries once with the same public query, still requiring citations',async()=>{
  const cited={...text('Read the report.')};
  cited.content[0].annotations=[{type:'url_citation',url:'https://example.org/reports',title:'Report',start_index:0,end_index:15}];
  for(const failure of ['timeout','busy','forbidden','uncited','cancel','repeated']){
    const controller=new AbortController();
    let count=0;
    const {meeting,calls}=fixture(()=>{
      count++;
      if(failure==='cancel')controller.abort();
      if(failure==='busy'||failure==='forbidden')return new Response('',{status:failure==='busy'?429:403});
      if(count===1||failure==='repeated')throw new DOMException('Timed out','TimeoutError');
      return Response.json({output:[failure==='uncited'?text('No attribution.'):cited]});
    });
    const pending=meeting.search('public question',controller.signal,undefined,'private context');
    if(failure==='cancel')await assert.rejects(pending,{name:'AbortError'});
    else {
      const result=await pending;
      if(failure==='timeout')assert.equal(result.citations[0].url,'https://example.org/reports');
      else assert.equal(result,undefined,failure);
    }
    assert.equal(count,['busy','forbidden','cancel'].includes(failure)?1:2,failure);
    for(const body of calls){
      assert.equal(body.input,'public question');
      assert.ok(!JSON.stringify(body).includes('private context'));
    }
    if(count===2)assert.deepEqual(calls.map(p=>p.max_tool_calls),[8,3]);
  }
});

test('an idle streaming search can recover early but completed lookup events retain the full deadline',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const progress of [false,true]){
    const controller=new AbortController();
    const output=[{type:'web_search_call',status:'completed',action:{type:'search',query:'official release schedule'}},
      {type:'message',content:[{type:'output_text',text:'See report.',annotations:[
        {type:'url_citation',url:'https://example.test/news',title:'News',start_index:0,end_index:10}]}]}];
    let searches=0,firstSignal;
    const {meeting}=fixture((body,signal)=>{
      firstSignal??=signal;
      if(++searches===2)return Response.json({output});
      assert.equal(body.stream,true);
      return new Response(new ReadableStream({
        start(stream){
          const send=event=>stream.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\n\n'));
          if(progress)send({type:'response.output_item.done',item:output[0]});
          firstSignal.addEventListener('abort',()=>stream.error(firstSignal.reason),{once:true});
          setTimeout(()=>{
            if(!firstSignal.aborted){
              send({type:'response.completed',response:{output}});
              stream.close();
            }
          },39000);
        }
      }),{headers:{'content-type':'text/event-stream'}});
    });
    const pending=meeting.search('release schedule',controller.signal,undefined,'private context',()=>{});
    await new Promise(resolve=>setImmediate(resolve));
    t.mock.timers.tick(34001);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(firstSignal.aborted,!progress);
    t.mock.timers.tick(5000);
    const answer=await pending;
    assert.equal(answer.text,'See report.');
    assert.equal(searches,progress?1:2);
  }
});

test('supplied text and expressions omit workspace tools without changing effort or weakening context checks',async()=>{
  const {ask,calls}=fixture();
  const phrase='Rewrite the following sentence in active voice: The package was returned by Lee.';
  const opts={suiteAgent:true,allowActions:true,batchCalculations:true,workspaceSearch:true};
  for(const voiceCall of [true,false]){
    for(const q of [phrase,'Differentiate 3x^2 + 5x','Reverse this word: Sunday']){
      await ask(q,{...opts,voiceCall});
      assert.deepEqual(calls.at(-1).tools.map(t=>t.name),['check_calculation','check_calculations']);
      assert.equal(calls.at(-1).reasoning.effort,'xhigh');
    }
  }
  for(const [q,extra] of [
    [phrase,{context:'{"files":[{"name":"draft"}]}'}],
    [phrase,{context:'{"page":{"text":"notes"}}'}],
    [phrase,{context:'{"steps":[{"action":"read"}]}'}],
    [phrase,{context:'{"savedInstructions":"Include footnotes."}'}],
    [phrase,{messages:[{role:'user',content:'Background'},{role:'assistant',content:'OK'},{role:'user',content:phrase}]}],
    [phrase,{images:['data:image/jpeg;base64,AA==']}],
    ['Rewrite this sentence in active voice: Send my calendar to Ana.',{}],
    ['Differentiate 3x^2 and create a document',{}],
    ['Use my notes to calculate project costs.',{}],
  ]){
    await ask(q,{...opts,...extra});
    assert.ok(calls.at(-1).tools.some(t=>t.name==='search_workspace'),q);
  }
});

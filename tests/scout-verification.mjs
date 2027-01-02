import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {randomInt} from 'node:crypto';
import tools from '../src/features/scout/scout-utilities.js';
import {createScoutHandler} from '../server/scout/scout-server.mjs';
import {sharedMeetingAnswer} from '../server/meetings/scout-room.mjs';
import {planChecks,verifyAnswer,correctionMemory,evidenceReport,citationReport,checkedResult,requestedFormat,includePage} from '../server/scout/verification.mjs';

const model='gpt-6.2-sol';
function fixture(replies){
  const calls=[];
  const handler=createScoutHandler({apiKey:'fixture',models:[model],queryModel:async(url,options)=>{
    calls.push(JSON.parse(options.body));
    const text=replies.shift();
    return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  }});
  async function send(prompt,voiceCall=false,context='',account='one'){
    const body={model,voiceCall,context,messages:[{role:'user',content:prompt}]};
    return handler({method:'POST',workspaceAccount:account,headers:{'content-type':'application/json'},scoutGuest:true,body},
      new EventEmitter(),'/api/assistant',(status,value)=>({status,value}));
  }
  return {handler,send,calls};
}
const js=s=>'\x60\x60\x60js\n'+s+'\n\x60\x60\x60';
test('fixed unit comparisons check annual totals and recalculate from user inputs on count changes',async()=>{
  const question='Compare monthly and yearly costs for 12 seats on Team at $9 per seat per month and Studio at $12 per seat per month. How much would we save per year?';
  const table='| Plan | Monthly | Annual |\n| --- | ---: | ---: |\n| Team | $108 | $1,296 |\n| Studio | $144 | $1,728 |';
  const plan=planChecks(question);
  assert.match(plan.hint,/\$432 annually/);
  assert.equal((await verifyAnswer('Save $432 per year.\n\n'+table,plan)).error,undefined);
  assert.match((await verifyAnswer(table.replace('1,728','1,440'),plan)).error,/twelve monthly payments/);
  assert.match((await verifyAnswer('You save **$144 per year**.',plan)).error,/savings disagree/);
  assert.match((await verifyAnswer(table+'\n| Savings | $12 | $144 |',plan)).error,/table savings disagree/);
  assert.equal((await verifyAnswer(table+'\n| Savings | $36 | $432 |',plan)).error,undefined);
  const history=[{role:'user',content:question},{role:'assistant',content:'Save $144 per year.'}];
  const next=planChecks('Recalculate both plans for 20 seats instead. Keep the same columns.',undefined,history);
  assert.match(next.hint,/\$720 annually/);
  assert.match((await verifyAnswer('You save $600 per year.',next)).error,/savings disagree/);
  assert.equal((await verifyAnswer('You save $720 per year.',next)).error,undefined);
  for(const q of [question+' Include a 20% discount.',question.replace('$12','€12'),question.replace('$9 per seat','$9 per user'),question+' Tax applies.', 'Use 20 licenses instead.'])
    assert.equal(planChecks(q,undefined,history).costs,undefined);
});

test('comparison takeaways must agree with unambiguous numeric columns',async()=>{
  const plan=planChecks('Compare storage for three options.');
  const grid='\n\n| Provider | Storage |\n|---|---|\n| Atlas | 50 GB |\n| Beacon | 200 GB |\n| Cedar | 500 GB |';
  const high='Beacon provides the most storage, while Cedar offers the highest project capacity.';
  assert.match((await verifyAnswer(high+grid,plan)).error,/ranking.*maximum.*500/);
  assert.match((await verifyAnswer('Atlas has the least storage (50 GB) while Beacon offers the most storage (200 GB).'+grid,plan)).error,/ranking/);
  assert.match((await verifyAnswer('**Cedar** has the least storage.'+grid,plan)).error,/ranking/);
  for(const reply of ['Cedar offers the most storage.'+grid,'Atlas has the least storage.'+grid,high+grid.replace('200 GB','500 GB'),
    high+grid.replace('200 GB','2 TB'),high+grid.replace('500 GB','Unknown'),'Beacon has the most storage in the starter tier.'+grid]){
    assert.equal((await verifyAnswer(reply,plan)).error,undefined);
  }
});

test('a supplied remaining balance needs a time reference before adjusting the rate',()=>{
  const prompt='Yesterday 400 orders shipped. Today 630 remain before a 20% increase. How many per hour over 6 hours?';
  assert.match(planChecks(prompt).hint,/already reflected/);
  assert.match(planChecks(prompt).hint,/adjusted remaining count/);
  const cluster='Throughput dropped by 20%. Finish the backlog (600 items before a 15% surge) in 4 hours. How much above the current rate?';
  assert.match(planChecks(cluster).hint,/omit all past periods/);
  assert.match(planChecks(cluster.replace('before','after')).hint,/AFTER a change, use the count as given/);
  const problem='A team processes 800 items per day, reducing throughput by 25%. A 20% increase in backlog arrives. Finish the backlog (3,000 items before the increase) in 5 days. How many items per day above the current rate?';
  const early=planChecks(problem).quantity;
  assert.match(early,/800 × 0.75 = 600/);
  assert.match(early,/3,600 ÷ 5 = 720/);
  assert.match(early,/120 extra items per day/);
  const late=planChecks(problem.replace('before','after')).quantity;
  assert.match(late,/no extra capacity/);
  assert.doesNotMatch(late,/3,600/);
  const both=planChecks(problem.replace(' before the increase','')).quantity;
  assert.match(both,/120 extra items per day/);
  assert.match(both,/no extra capacity/);
  for(const other of ['0 days','5 hours','5 weeks','7 days']){
    assert.equal(planChecks(problem.replace('5 days',other)).quantity,undefined);
  }
  for(const other of [problem+' Explain why.',problem.replace('items per day','parts per day'),problem+' Only output JSON.',problem.replace('25%','2.5%')])
    assert.equal(planChecks(other).quantity,undefined);
  assert.doesNotMatch(planChecks('Show the remaining notes.').hint,/already reflected/);
});

test('workload calculations preserve units, exclude historical work and expose both readings across surfaces',async()=>{
  const question='A cluster processes 1,200 jobs per hour. A node goes offline, cutting total throughput by 25%. It runs for 3 hours. A 15% surge in incoming backlog arrives. Finish the remaining 5,400 jobs in 6 hours. How many jobs per hour above the reduced rate must the cluster average during those final 6 hours?';
  const answer=planChecks(question).quantity;
  assert.match(answer,/135 extra jobs per hour.*no extra capacity/);
  assert.match(answer,/6,210 ÷ 6 = 1,035/);
  assert.match(answer,/5,400 ÷ 6 = 900/);
  assert.equal(planChecks(question.replace('3 hours','17 hours')).quantity,answer);
  assert.equal(planChecks(question.replace('6 hours?','8 hours?')).quantity,undefined);
  const {handler,send}=fixture(['Recheck the totals.','Recheck the totals.','Recheck the totals.']);
  for(const voice of [false,true])assert.equal((await send(question,voice)).value.text,answer);
  const meeting=sharedMeetingAnswer(handler,[model],{apiKey:'fixture'});
  assert.equal(await meeting({question,entries:[],history:[],signal:AbortSignal.timeout(6000),feedbackScope:{}}),answer);
});

test('routing respects family, busy models and native reasoning',()=>{
  const ids=['gpt-mini','gpt-codex','gpt-pro','claude-opus'];
  const route=q=>{
    const {task,complex}=tools.turnRoute(q);
    return tools.routeOptions('gpt-pro',ids,complex,{'gpt-pro':['high'],'gpt-codex':['high','xhigh']},undefined,task);
  };
  assert.equal(route('Review the JavaScript')[0],'gpt-codex');
  assert.equal(route('Verify the latest sources')[0],'gpt-pro');
  assert.equal(route('hello')[0],'gpt-mini');
  assert(!route('Make a dashboard').includes('claude-opus'));
  assert.equal(tools.routeOptions('gpt-pro',ids,true,{},new Map([['gpt-pro',Date.now()+10000]]),'code')[0],'gpt-codex');
});
test('two concurrent reads preserve input order and stop on cancellation',async()=>{
  let active=0,peak=0;
  const rows=await tools.parallelReads([30,2,1,5],async ms=>{
    peak=Math.max(peak,++active);
    await new Promise(resolve=>setTimeout(resolve,ms));
    active--;
    return ms;
  });
  assert.equal(peak,2);
  assert.deepEqual(rows,[30,2,1,5]);
  let started=0;
  const abort=new AbortController();
  await assert.rejects(tools.parallelReads([1,2,3],async()=>{started++;abort.abort();},abort.signal),{name:'AbortError'});
  assert.equal(started,1);
});
test('fresh decimal and aggregate results reject wrong, accept correct, abstain on rounding',async()=>{
  for(let i=0;i<100;i++){
    const x=randomInt(-900,900),y=randomInt(1,80),z=randomInt(1,20);
    for(const [q,value] of [['What is '+x+' × '+y+'?',x*y],['Sum of '+[x,y,z].join(', '),x+y+z],
      ['Calculate '+y+'% of '+x,x*y/100],['Mean of '+[x-z,x,x+z].join(', '),x]]){
      const plan=planChecks(q);
      assert.equal((await verifyAnswer((value+1).toFixed(2),plan)).code,'arithmetic',q);
      assert.deepEqual((await verifyAnswer('**'+value+'**',plan)).passed,['arithmetic'],q);
    }
  }
  assert.deepEqual(await verifyAnswer('0.333',planChecks('1/3')),{passed:[]});
  assert.deepEqual(await verifyAnswer('10',planChecks('What is 1,200 + 5?')),{passed:[]});
});
test('chat and call repair once, adapt only for the same account and do not replay tools',async()=>{
  for(const voice of [false,true]){
    const {send,calls}=fixture(['9','12','15','18','0','1']);
    const result=await send('What is 3 × 4?',voice);
    assert.deepEqual(result,{status:200,value:{text:'12'}});
    assert.equal(calls.length,2);
    assert.equal(calls[1].tools,undefined);
    await send('What is 3 × 5?',!voice);
    await send('What is 3 × 6?',voice,'','two');
    assert.match(calls[2].instructions,/Recompute using the original/);
    assert.doesNotMatch(calls[3].instructions,/Recompute using the original/);
    const failed=await send('What is 9 + 7?',voice);
    assert.equal(failed.status,502);
    assert.equal(failed.value.verificationFailed,true);
    assert.equal(calls.length,6);
  }
});
test('failed or unsupported rechecks teach nothing, corrections expire by scope',()=>{
  const memory=correctionMemory(),a={},b={};
  const learn=()=>memory(a,model,'Write javascript');
  learn().confirm('tests',{passed:['syntax']});
  assert.equal(learn().hint,'');
  learn().confirm('tests',{passed:['tests'],error:'wrong'});
  assert.equal(learn().hint,'');
  learn().confirm('tests',{passed:['tests']});
  assert(learn().hint);
  assert.equal(memory(b,model,'Write javascript').hint,'');
  assert.equal(memory(a,model,'Write a poem').hint,'');
});
test('public meeting runs the same verifier with safe events and no workspace tools',async()=>{
  const {handler,calls}=fixture(['9','10']);
  const events=[];
  const ask=sharedMeetingAnswer(handler,[model],{apiKey:'fixture'});
  assert.equal(await ask({question:'What is 2 × 5?',entries:[],history:[],signal:AbortSignal.timeout(2000),
    onVerification:e=>events.push(e),feedbackScope:{}}),'10');
  assert.equal(calls.length,2);
  assert.equal(calls[1].tools,undefined);
  assert(events.some(e=>e.failed));
  assert.equal(events.at(-1).label,'Recomputed the result');
  assert(!JSON.stringify(events).includes('What is'));
});
test('only requester examples execute, cross-file scripts run in fresh QuickJS contexts',async()=>{
  const plan=planChecks('Write JavaScript\nadd(3, 4) => 7\nadd(2, -3) => -1');
  const valid=js('const sum=(x,y)=>x+y;')+'\n'+js('function add(x,y){return sum(x,y);}');
  const wrong=js('function add(x,y){return x-y;}');
  assert.deepEqual((await verifyAnswer(valid,plan)).passed,['syntax','tests']);
  assert.equal((await verifyAnswer(wrong,plan)).code,'tests');
  const {send,calls}=fixture([wrong,valid]);
  assert.equal((await send('Write JavaScript\nadd(3, 4) => 7')).value.text,valid);
  assert.equal(calls.length,2);
  const isolated=planChecks('Write JavaScript\nenv() => "undefinedundefinedundefined"');
  assert.deepEqual((await verifyAnswer(js('function env(){return typeof process+typeof require+typeof fetch;}'),isolated)).passed,['syntax','tests']);
  assert(!planChecks('Explain the following code').spec);
  assert(!planChecks('test(unknown) => 1').spec);
});
test('structured responses and exact references are checked against actual supplied evidence',async()=>{
  const {send}=fixture(['stray text','{"ok":true}','[Source: Log] “wrong”','[Source: Log] “confirmed”']);
  assert.equal((await send('Return JSON only.')).value.text,'{"ok":true}');
  const context=JSON.stringify({page:{name:'Log',text:'confirmed'}});
  assert.equal((await send('Quote the page',false,context)).value.text,'[Source: Log] “confirmed”');
});
test('dates and units scope conflicts, repeated domains are not corroboration',()=>{
  const a={name:'A',text:'2026-04-01 Revenue: $200'};
  const b={name:'B',text:'2026-04-01 Revenue: $201'};
  assert(evidenceReport([a,b]).conflict);
  assert(evidenceReport([a,{...a,name:'B'}]).agreement);
  assert(!evidenceReport([a,{...b,text:'2026-05-01 Revenue: $201'}]).conflict);
  assert(!evidenceReport([a,{...b,text:'2026-04-01 Revenue: €201'}]).conflict);
  const text=a.text+'\n'+b.text;
  const refs=[{url:'https://a.test/f',after:a.text.length},{url:'https://www.a.test/x',after:text.length}];
  assert.equal(citationReport({text,webCitations:refs}).sources,1);
  refs[1].url='https://b.test/f';
  assert(citationReport({text,webCitations:refs}).conflict);
});

test('bare identifiers preserve their digits, other output stays intact',()=>{
  const q='What is the locker number? Return the answer only.';
  assert.equal(requestedFormat(q,'Locker 0032'),'0032');
  assert.equal(requestedFormat(q,'Desk 0032'),'Desk 0032');
  assert.equal(requestedFormat(q,'Locker A0032'),'Locker A0032');
  assert.equal(requestedFormat('What is the locker number?','Locker 0032'),'Locker 0032');
  assert.equal(requestedFormat(q,'Locker 32 or 33'),'Locker 32 or 33');
});
test('independent calculations operate on other inputs and abstain for ambiguous constraints',async()=>{
  const result=q=>{
    const prompt=q+' Answer only.';
    return checkedResult(prompt,planChecks(prompt),()=>{},AbortSignal.timeout(10000));
  };
  assert.equal(await result('A quadratic function passes through (1, 1), (3, 9), (4, 16). Find f(8).'),'64');
  assert.equal(await result('A quadratic rule maps -1 to 1, 0 to 0, 2 to 4. Find the output at 6.'),'36');
  assert.equal(await result('A cubic function has f(0)=0, f(1)=1, f(2)=8 and f(3)=27. Find f(-2).'),'-8');
  assert.equal(await result('A quadratic function passes through (1, 2), (1, 3), (3, 5). Find f(9).'),undefined);
  assert.equal(await result('Among 8 students select one captain and three identical alternates. How many choices are possible?'),'280');
  assert.equal(await result('From 4 people pick a leader and two distinct advisers. How many choices?'),undefined);
  assert.equal(await result('A 2 kg cart travels east at 4 m/s. A uniform net force of 6 newtons acts east for 3 seconds. What is its final speed in m/s?'),'13');
  assert.equal(await result('A 2 kg cart travels west at 4 m/s. A uniform net force of 6 newtons acts east for 3 seconds. What is its final speed in m/s?'),undefined);
  assert.equal(await result('An order has 9 licenses at $9.50 each. Delivery is $3. A deposit of $4.25 was made. What is the unpaid balance?'),'84.25');
  assert.equal(await result('An order has 9 licenses at $9.50 each. Delivery is $3 per item. What is the unpaid balance?'),undefined);
  assert.equal(await result('An export has 20 records. Two rows have errors. How many records remain?'),undefined);
  assert.equal(await result('There are 32 records. 4 different keys appear 3 times each. The rest are unique. After deduplication how many records remain?'),'24');
  assert.equal(await result('Urgent comes before normal. Oldest wins. Sam is urgent at 12:34 and Kim is normal at 12:30. Sam is suspended. Who is next?'),'Kim');
  assert.equal(await result('Urgent comes before normal. Oldest wins. Sam is urgent at 12:34 and Kim is urgent at 12:34. Who is next?'),undefined);
  assert.equal(await result('JavaScript: const scores = [3,5,10]; let total = scores.reduce((a,b)=>a+b,0); What is the value of total?'),'18');
});
test('provider repair cannot silently replace requested code with an untested claim',async()=>{
  const {send,calls}=fixture([js('function triple(n){return n+n}'),'It works now.']);
  assert.equal((await send('Write JavaScript\ntriple(4) => 12')).status,502);
  assert.equal(calls.length,2);
});

test('actual page reads compare dated figures once per host without any extra requests',()=>{
  const plan=planChecks('Compare these reports.');
  const first={url:'https://a.test',title:'Sales',paragraphs:[{text:'2026-04-01 Revenue: $150'}]};
  includePage(plan,first);
  includePage(plan,{...first,url:'https://www.a.test/again'});
  assert(!plan.report.agreement);
  includePage(plan,{error:'blocked',url:'https://b.test',text:'2026-04-01 Revenue: $110'});
  assert(!plan.report.conflict);
  const note=includePage(plan,{title:'Report',url:'https://b.test/data',matches:[{text:'2026-04-01 Revenue: $110'}]});
  assert(plan.report.conflict);
  assert.match(note,/inconsistent/);
});

test('a meeting can return a bare identifier with transcript evidence and prior history',async()=>{
  const {handler}=fixture(['Locker 008']);
  const ask=sharedMeetingAnswer(handler,[model],{apiKey:'fixture'});
  const answer=await ask({question:'What is the locker number? Give only the number.',
    entries:[{name:'Amy',text:'Locker 008'}],history:[{role:'user',content:'Which locker?'},{role:'assistant',content:'Locker 008'}],
    signal:AbortSignal.timeout(2500)});
  assert.equal(answer,'008');
});

test('Auto routes specific factual and visual requests through higher reasoning effort',()=>{
  assert.equal(tools.turnRoute('Who originally published this paper?').task,'knowledge');
  assert.equal(tools.turnRoute('Who invented the phonograph?').reasoningEffort,'high');
  assert.equal(tools.turnRoute('What changed?',2,null,true).task,'visual');
  assert.equal(tools.turnRoute('What changed?',2,null,true).reasoningEffort,'high');
  assert.equal(tools.turnRoute('hello').reasoningEffort,'low');
  assert.match(planChecks('Which scientist investigated this?').hint,/primary source/);
});
test('measurements compare unambiguous dates and magnitude while refusing ambiguous dates',()=>{
  const compare=text=>evidenceReport([{name:'x',text:'2026-01-03 Revenue: $1,500,000'},{name:'y',text}]);
  assert(compare('January 3, 2026 Revenue: $1.5 million').agreement);
  assert(compare('3 Jan 2026 Revenue: $1.6 million').conflict);
  assert(!compare('03/01/2026 Revenue: $1.6 million').conflict);
  assert(!compare('February 30, 2026 Revenue: $1.6 million').conflict);
  assert(!compare('2026-01-03 Revenue: €1.6 million').conflict);
});
test('sandbox links named in-memory scripts, rejects missing modules, cycles and untested claims',async()=>{
  const plan=planChecks('Write JavaScript\ncharge(3) => 12\ncharge(5) => 20');
  const file=(name,code)=>'\x60\x60\x60js '+name+'.js\n'+code+'\n\x60\x60\x60\n';
  const main=file('main',"import { cost as unit } from './item.js';\nexport function charge(n){return n*unit;}");
  const helper=file('item','export const cost = 4;');
  assert((await verifyAnswer(main+helper,plan)).passed.includes('tests'));
  assert.equal((await verifyAnswer(main+file('item','export const cost = 8;'),plan)).code,'tests');
  assert((await verifyAnswer(main,plan)).unavailable);
  assert((await verifyAnswer(main+file('item',"import {charge} from './main.js';\nexport const cost=4;"),plan)).unavailable);
  assert((await verifyAnswer(main.replace('./item.js','node:fs'),plan)).unavailable);
  assert((await verifyAnswer(main+helper+helper,plan)).unavailable);
});
test('an unsubstantiated completion can resume only once, with no write evidence',async()=>{
  const {readFileSync}=await import('node:fs'),vm=await import('node:vm');
  const runs=vm.runInNewContext(readFileSync('src/features/scout/scout-runs.js','utf8')+'\n;scoutRuns');
  const request=()=>({run:{done:[],plan:{remaining:['Read files','Calculate totals','Explain changes']}}});
  const r=request();
  assert(runs.reconcile(r,'Done!',false).resume);
  assert.match(runs.reconcile(r,'All set.',false).text,/Calculate totals/);
  for(const state of [{applied:true},{externalAttempt:true},{checkpoint:{}},{outputs:[{}]}])
    assert(!runs.reconcile({...request(),...state},'All done!',false).resume);
  assert(!runs.reconcile(request(),'Done.',true).resume);
  assert.equal(runs.reconcile(request(),'Which file should I use?',false),undefined);
});

test('dated claims require independent readings, repair wrong scales and skip forecasts',async()=>{
  const context=JSON.stringify({sources:[
    {name:'Ledger',text:'2026-01-03 Revenue: $1,500,000'},
    {name:'Audit',text:'3 Jan 2026 Revenue: $1.5 million'}
  ]});
  const wrong='2026-01-03 Revenue: $1,500',correct='2026-01-03 Revenue: $1,500,000';
  const plan=planChecks('Compare the actual revenue figures.',context);
  assert.equal((await verifyAnswer(wrong,plan)).code,'measurement');
  assert((await verifyAnswer(correct,plan)).passed.includes('measurement'));
  assert(!((await verifyAnswer(wrong,planChecks('Give a hypothetical forecast',context))).error));
  const {send,calls}=fixture([wrong,correct]);
  assert.equal((await send('Reconcile the reported revenue.',true,context)).value.text,correct);
  assert.equal(calls[1].tools,undefined);
  const disputed=context.replace('1.5 million','1.6 million');
  const report=await verifyAnswer(wrong,planChecks('Compare revenue.',disputed));
  assert(!report.error&&!report.passed.includes('measurement'));
});

test('private corrections prefer exact scopes and require an enabled, matching subject',async()=>{
  const {readFileSync}=await import('node:fs'),vm=await import('node:vm');
  const note=(text,scope)=>({text,subject:'Acme rates',kind:'correction',preferenceKey:'correction:acme rates',...scope});
  const notes=[note('global',{at:300}),note('project',{project:'one'}),note('agent',{agentId:'a'}),
    note('private',{project:'one',agentId:'a'}),note('expired',{project:'one',agentId:'a',expires:1,at:400})];
  let enabled='true';
  const applicable=vm.runInNewContext(readFileSync('src/features/scout/scout-memory.js','utf8')+'\n;scoutApplicableMemories',{
    workspaceStorage:{getItem:()=>JSON.stringify(notes)},workspacePreference:()=>enabled});
  const recall=(p,a,q='What are the Acme rates?')=>Array.from(applicable(p,q,a),n=>n.text);
  assert.deepEqual(recall('one','a'),['private']);
  assert.deepEqual(recall('one','b'),['project']);
  assert.deepEqual(recall('two','a'),['agent']);
  assert.deepEqual(recall('two','b'),['global']);
  assert.deepEqual(recall('one','a','Acme workforce'),[]);
  enabled='false';
  assert.deepEqual(recall('one','a'),[]);
});

test('local inference keeps user notes out of meeting requests even when submitted',async()=>{
  const {localReasoning}=await import('../server/scout/local-reasoning.mjs');
  const {Readable}=await import('node:stream');
  const prompt='How does our Acme billing work?',note='Acme billing is quarterly.';
  const calls=[];
  const handler=localReasoning(21500,'fixture',async(_url,request)=>{
    calls.push(JSON.parse(request.body).messages);
    return Response.json({choices:[{finish_reason:'stop',message:{content:'Billing follows the agreed terms.'}}]});
  });
  async function run(meetingQuestion,corrections){
    const request=Readable.from([Buffer.from(JSON.stringify({prompt,corrections}))]);
    Object.assign(request,{method:'POST',headers:{'content-type':'application/json'},meetingQuestion});
    assert.equal(await handler(request,new EventEmitter(),status=>status),200);
    return calls.at(-1);
  }
  const privateRequest=await run(undefined,[note]);
  assert(privateRequest.at(-1).content.includes(note));
  assert(!privateRequest[0].content.includes(note));
  assert(!JSON.stringify(await run(prompt,[note])).includes(note));
  assert(!JSON.stringify(await run(undefined,[note,{},note])).includes(note));
});

test('JSON-only requests return the value, preserving data and rejecting extra prose',async()=>{
  const raw='{"sample":"**keep** x^2","rows":[1,2]}';
  for(const [i,prompt] of ['Please reply with JSON only.', 'Only return valid JSON.', 'Give two rows. Return this as JSON only.', 'Respond with only valid JSON.'].entries()){
    assert.equal(planChecks(prompt).json,true,prompt);
    const {calls,send}=fixture(['~~~json\n'+raw+'\n~~~']);
    const answer=await send(prompt,i%2===1);
    assert.equal(answer.value.text,raw,prompt);
    assert.equal(calls.length,1);
  }
  for(const prompt of ['Explain what JSON only means.','Never return JSON only.','Show JSON and explain it.','What is JSON?']){
    assert.equal(planChecks(prompt).json,false,prompt);
  }
  const {calls,send}=fixture(['Here you go\n'+raw,raw]);
  assert.equal((await send('Please return only JSON.')).value.text,raw);
  assert.equal(calls.length,2);
  const plan=planChecks('Return JSON only.');
  for(const bad of ['  ','{','x'.repeat(61000)])assert.equal((await verifyAnswer(bad,plan)).code,'json');
});

test('brief explanations recheck a recent one-way premise without copying history into instructions',()=>{
  const prior=[{role:'user',content:'All apples in this basket are green. Must every green fruit be an apple?'},{role:'assistant',content:'No.'}];
  const explain='Explain in one sentence.';
  const hint=planChecks(explain,undefined,prior).hint;
  assert.match(hint,/direction of the implication/);
  assert.match(hint,/Make the exception explicit/);
  assert.doesNotMatch(planChecks('Give a counterexample in one sentence.',undefined,prior).hint,/Skip introductions/);
  assert.doesNotMatch(planChecks('Explain why.',undefined,prior).hint,/one-sentence counterexample/);
  assert.doesNotMatch(hint,/apple|green/i);
  for(const history of [[],prior.slice(0,1),[...prior,{role:'user',content:'Are we done?'},prior[1]],
    [{role:'user',content:'If and only if the bell rings, class starts. Must it ring?'},prior[1]]]){
    assert.doesNotMatch(planChecks(explain,undefined,history).hint,/direction of the implication/);
  }
  assert.doesNotMatch(planChecks('Explain photosynthesis.',undefined,prior).hint,/direction of the implication/);
});

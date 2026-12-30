import test from 'node:test';
import assert from 'node:assert/strict';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {localReasoning} from '../server/scout/local-reasoning.mjs';
import audit from '../tools/scout-lab/choice-audit.cjs';
import split from '../tools/scout-lab/choice-data.cjs';

const {answer}=runInNewContext(readFileSync('src/features/scout/scout-utilities.js','utf8')+'\nscoutUtilities');
const opts=items=>'\nOptions:\n'+items.map((v,i)=>'('+String.fromCharCode(65+i)+') '+v).join('\n');
const math='A shop sold 21 units and 14 more. What is the total?'+opts(['30','35','37','44']);
async function simulate(packets,{prompt=math,history=[],profile='qwen35-9b-q6'}={}){
  const req=Readable.from([Buffer.from(JSON.stringify({prompt,history}))]);
  req.method='POST';
  req.headers={'content-type':'application/json'};
  const seen=[],meter=[],res=new EventEmitter();
  req.scoutMeasureUsage=usage=>meter.push(usage);
  const handle=localReasoning('16432','fixture',async(_url,request)=>{
    const opt=JSON.parse(request.body);
    seen.push(opt);
    const pkt=packets.shift();
    assert.ok(pkt);
    pkt.during?.();
    if(pkt.close)res.emit('close');
    if(pkt.error)throw pkt.error;
    if(pkt.status)return {ok:false,status:pkt.status};
    return {ok:true,json:async()=>({choices:[{message:{content:pkt.text},logprobs:pkt.logprobs,finish_reason:pkt.finish||'stop'}],usage:{prompt_tokens:42,completion_tokens:12}})};
  },profile);
  const body=await handle(req,res,(status,result)=>({status,...result}));
  return {seen,body,meter};
}
test('numeric options allow calculation and validate the final choice',async()=>{
  const {seen,meter,body}=await simulate([{text:'21+14=35\nAnswer: (B)'}]);
  assert.deepEqual(body,{status:200,text:'(B)'});
  assert.equal(seen.length,1);
  assert.equal(seen[0].messages.at(-1).content,math);
  assert.equal(meter.length,1);
  assert.equal(seen[0].grammar,undefined);
});
test('recover from truncated or malformed calculations once, without reusing partial answers',async()=>{
  for(const pkt of [{text:'Answer: Z'},{text:'Answer: B or C'},{text:'B'},{text:'Answer: A',finish:'length'},
      {text:''},{error:new DOMException('budget','TimeoutError')}]){
    const {seen,body,meter}=await simulate([pkt,{text:'B'}]);
    assert.equal(body.text,'(B)');
    assert.equal(seen.length,2);
    assert.equal(meter.length,pkt.error?1:2);
    assert.equal(seen[1].grammar,'root ::= [ABCD]');
    assert.equal(seen[1].messages.at(-1).content,math);
  }
  const fail=await simulate([{text:''},{text:'Z'}]);
  assert.equal(fail.body.status,503);
  assert.equal(fail.seen.length,2);
});
test('a cancellation, busy upstream, history, explanations and actions never trigger extra calculation calls',async()=>{
  const cancelled=await simulate([{close:true,text:'Answer: B'}]);
  assert.equal(cancelled.body,undefined);
  assert.equal(cancelled.seen.length,1);
  const busy=await simulate([{status:429}]);
  assert.equal(busy.seen.length,1);
  assert.equal(busy.body.reason,'busy');
  for(const options of [{prompt:'Explain your answer. '+math},{prompt:'Send my reply. '+math},
      {prompt:'Select all that apply. '+math},{prompt:'Which is greater?'+opts(['1','2','3'])},
      {history:[{role:'user',content:'Hi'},{role:'assistant',content:'Hello'}]},{profile:null}]){
    const {seen}=await simulate([{text:options.prompt?.startsWith('Explain')?'(B) The two amounts total 35.':'B'}],options);
    assert.equal(seen.length,1);
    assert.notEqual(seen[0].max_tokens,96);
  }
});
test('a close alternative triggers an independent check, with optional scores and no extra attempts',async()=>{
  const prompt='Which city is in France?'+opts(['Ghent','Lyon','Bonn']);
  const scores=(token,logprob)=>({text:'A',logprobs:{content:[{token:'A',logprob:-0.6,top_logprobs:[{token,logprob}]}]}});
  const checked=await simulate([scores('B',-1),{text:'Lyon is in France.\nAnswer: B'}],{prompt});
  assert.equal(checked.seen.length,2);
  assert.equal(checked.body.text,'(B)');
  assert.equal(checked.seen[0].logprobs,true);
  assert.equal(checked.seen[1].messages.length,2);
  assert.equal(checked.seen[1].messages[1].content,prompt);
  for(const pkt of [scores('B',-10),scores('Z',-0.7),{text:'A'}]){
    const {seen,body}=await simulate([pkt],{prompt});
    assert.equal(seen.length,1);
    assert.equal(body.text,'(A)');
  }
  for(const pkt of [{text:'invalid'},{status:503},{text:'Answer: C',finish:'length'}]){
    const {seen,body}=await simulate([scores('B',-1),pkt],{prompt});
    assert.equal(seen.length,2);
    assert.equal(body.text,'(A)');
  }
  const retried=await simulate([{text:''},{text:'B'}],{prompt});
  assert.equal(retried.seen.length,2);
  assert.equal(retried.body.text,'(B)');
});
test('translate a relation using its variables, word order and negation, deferring ambiguous requests',()=>{
  const q='Translate into predicate logic: Ada flies from Paris to Lima. (a: Ada; p: Paris; l: Lima; Fxyz: x flies to y from z)';
  const choices=opts(['Flpa','Fapl','Falp','Flap']);
  assert.equal(answer(q+choices),'(C)');
  const neg='Choose the correct translation into predicate logic. Tova does not follow Dee. (d: Dee; t: Tova; Fxy: x follows y)';
  assert.equal(answer(neg+opts(['Fdt','¬Ftd','Ftd'])),'(B)');
  for(const input of [q.replace('Ada flies','All pilots fly'),q.replace('Paris;', 'Lima;'),q+' Explain.',q.replace('x flies','x walks')]){
    assert.equal(answer(input+choices),undefined);
  }
  assert.equal(answer(q+opts(['Falp','Falp'])),undefined);
});
test('volume measurements distinguish US and metric containers',()=>{
  assert.equal(answer('Convert 2 US cups to mL'),'473.176473 mL');
  assert.equal(answer('Convert 2 metric cups to mL'),'500 mL');
  assert.equal(answer('Convert 2 cups to mL'),undefined);
  assert.equal(answer('Convert 2 cups to mL'+opts(['500 mL','473 mL'])),undefined);
});
test('one mode cannot hide a miss in the other mode or pass a strict percentage on a tie',()=>{
  const entry=(right,error=0)=>({right,error,failedRequests:0,blank:0});
  const exams={
    rematch:{count:1700,target:1650,totals:{text:entry(1649),voice:entry(1650)}},
    repeat:{count:300,target:286,totals:{text:entry(285),voice:entry(286)}},
    crosscheck:{count:300,target:271,totals:{text:entry(270),voice:entry(271,1)}}
  };
  const g=audit.goals({exams});
  assert.deepEqual(g.map(x=>x.scoreMet),[false,true,false,true,false,true]);
  assert.equal(g.at(-1).completeReplies,false);
  assert.equal(g.at(-1).allSubjectsPerfect,false);
  assert.equal(audit.kind({answer:'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',error:'missing-message'}),'blank');
});
test('opt-in projection starts inactive and is scoped to standalone four-way token answers',async()=>{
  const {flags}=await import('../tools/scout-local.mjs');
  assert(!flags('base.gguf',1234).includes('--lora-scaled'));
  const args=flags('base.gguf',1234,'update.gguf');
  assert.match(args[args.indexOf('--lora-scaled')+1],/update\.gguf:0$/);
  assert(flags('base.gguf',1234,'update.gguf').includes('--lora-init-without-apply'));
  const before=process.env.SCOUT_CHOICE_ACTIVE;
  try{
    process.env.SCOUT_CHOICE_ACTIVE='1';
    const prompt='Which one is a bird?'+opts(['Sparrow','Horse','Salmon','Whale']);
    const testCase=await simulate([{text:'A'}],{prompt});
    assert.deepEqual(testCase.seen[0].lora,[{id:0,scale:1}]);
    for(const options of [{prompt:'Explain. '+prompt},{prompt:'Who?'+opts(['Ann','Max'])},
      {prompt,profile:null},{prompt,history:[{role:'user',content:'Hello'},{role:'assistant',content:'Hi'}]}]){
      const {seen}=await simulate([{text:'(A)'}],options);
      assert.equal(seen[0].lora,undefined);
    }
    process.env.SCOUT_CHOICE_ACTIVE='0';
    const disabled=await simulate([{text:'A'}],{prompt});
    assert.equal(disabled.seen[0].lora,undefined);
  }finally{
    if(before===undefined)delete process.env.SCOUT_CHOICE_ACTIVE;
    else process.env.SCOUT_CHOICE_ACTIVE=before;
  }
});

test('a shuffled test question or duplicated stem cannot become a training example',()=>{
  const sample=(question,choices=['red','green','blue','black'])=>({row:{question,choices,answer:1,subject:'colors'},row_idx:0});
  const {out,excluded}=split.make([{name:'colors',subject:'colors',split:'validation',rows:[
    sample('What is blue?'),sample('Not in test?'),sample('Another?'),sample('NOT in test.')]}],
    ['What IS blue!\nOptions:\n(A) green\n(B) red']);
  assert.equal(excluded.length,2);
  assert.equal(out.train.length,1);
  assert.equal(out.check.length,1);
  assert.notEqual(out.check[0].id,out.train[0].id);
});
test('the full assessment rejects even one miss on the large exam',()=>{
  const full={scoreMet:true,allSubjectsPerfect:true,completeReplies:true};
  assert.equal(audit.passes(full),true);
  assert.equal(audit.passes({...full,allSubjectsPerfect:false}),false);
  assert.equal(audit.passes({...full,completeReplies:false}),false);
});
test('empty, bare or cut-off explanations get one fresh read-only attempt',async()=>{
  const prompt='Explain your choice. Which is liquid at room temperature?'+opts(['Iron','Water','Salt']);
  const text='(B) Water is liquid at room temperature.';
  for(const bad of [{text:''},{text:'(B)'},{text:'(A) Iron',finish:'length'}]){
    const r=await simulate([bad,{text}],{prompt});
    assert.equal(r.seen.length,2);
    assert.equal(r.seen[1].messages.at(-1).content,prompt);
    assert.equal(r.body.text,text);
  }
  assert.equal((await simulate([{text},{text:'A'}],{prompt})).seen.length,1);
  assert.equal((await simulate([{text:'A'},{text:'B'}],{prompt})).body.status,503);
  assert.equal((await simulate([{text:'',close:true}],{prompt})).seen.length,1);
});
test('bounded derivative and multiplicity cases verify unique matches or defer',()=>{
  const prompt='If f is a continuously differentiable real-valued function on the open interval (-2, 8), f(4) = 7 and f′(x) ≥ -2 for all x, what is the greatest possible value of f(1)?';
  const options=opts(['13','1','10']);
  assert.equal(answer(prompt+options),'(A)');
  assert.equal(answer(prompt.replace('on the','defined on the').replace('), f(',') such that f(')+options),'(A)');
  for(const q of [prompt.replace('greatest','least'),prompt.replace('≥','>'),prompt.replace('(-2','(1'),prompt.replace('for all x','only at x = 4')])
    assert.equal(answer(q+options),undefined);
  assert.equal(answer(prompt+opts(['13','13'])),undefined);
  const pick='Which integer is powerful?';
  assert.equal(answer(pick+opts(['18','72','42'])),'(B)');
  assert.equal(answer(pick+opts(['8','9','42'])),undefined);
  assert.equal(answer(pick+opts(['12','18','11'])),undefined);
  assert.equal(answer(pick+opts(['8','0','42'])),undefined);
  assert.equal(answer(pick.replace('is','is not')+opts(['8','12'])),undefined);
});
test('partial results stay incomplete and explanation prefixes stay separate',async()=>{
  const {progress}=await import('../tools/scout-lab/choice-progress.cjs');
  const {hash}=await import('./scout-exam100.cjs');
  const items=[{input:'Example',target:'(A)'}];
  const row={name:'rematch',mode:'text',i:0,answer:hash('(a)'),pass:true,question:hash('Example'),statuses:[],elapsed:1};
  assert.equal(progress('rematch',items,[row]).perfect,false);
  assert.throws(()=>progress('rematch',items,[row,row]),/Duplicate/);
  const voice={...row,mode:'voice'};
  assert.equal(progress('rematch',items,[row,voice]).perfect,true);
  const r=progress('rematch',items,[row,{...voice,pass:false,answer:hash('(a) reason'),leadingLabel:'A'}]);
  assert.equal(r.complete,true);
  assert.equal(r.perfect,false);
  assert.equal(r.different,1);
  assert.equal(r.totals.voice.matchingPrefix,1);
  assert.equal(r.totals.voice.right,0);
});

test('the larger profile is checksum pinned, isolated and cannot use the 9B projection',async()=>{
  const {selectProfile,profile,candidate,flags}=await import('../tools/scout-local.mjs');
  assert.equal(selectProfile(profile.sha256),profile);
  assert.equal(selectProfile(candidate.sha256),candidate);
  assert.throws(()=>selectProfile(candidate.sha256,'old.gguf'));
  assert.throws(()=>selectProfile('0000'));
  const args=flags('file',10400,null,candidate);
  assert.equal(args[args.indexOf('-np')+1],'1');
  assert.equal(args[args.indexOf('--host')+1],'127.0.0.1');
  const prompt='Which is a mammal?'+opts(['Bird','Whale','Frog','Shark']);
  const {seen,body}=await simulate([{text:'B'}],{profile:candidate.id,prompt});
  assert.equal(body.text,'(B)');
  assert.equal(seen[0].lora,undefined);
});

test('arithmetic errors trigger a new calculation, including in a choice explanation',async()=>{
  const prompt='A depot had 50 cases. Five cases were shipped. How many remain?';
  for(const profile of ['qwen35-9b-q6','qwen36-27b-q3']){
    const bad={text:'50 - 5 = 55\nAnswer: 55'};
    const fixed=await simulate([bad,{text:'50 - 5 = 45\nAnswer: 45'}],{prompt,profile});
    assert.equal(fixed.body.text,'45');
    assert.equal(fixed.seen.length,2);
    const repeated=await simulate([bad,bad],{prompt,profile});
    assert.equal(repeated.body.reason,'unverified');
    assert.equal(repeated.body.text,undefined);
    const choice=await simulate([{text:'21+14=30\nAnswer: A'},{text:'B'}],{profile});
    assert.equal(choice.body.text,'(B)');
  }
});

test('the global timeout during optional verification preserves a completed choice but Stop discards it',async t=>{
  const original=AbortSignal.timeout.bind(AbortSignal);
  let deadline;
  t.mock.method(AbortSignal,'timeout',ms=>{
    if(ms!==75000)return original(ms);
    deadline=new AbortController();
    return deadline.signal;
  });
  const prompt='Which city is in France?'+opts(['Lyon','Ghent','Bonn']);
  const first={text:'A',logprobs:{content:[{token:'A',logprob:-.6,top_logprobs:[{token:'B',logprob:-1}]}]}};
  const expire=()=>deadline.abort(new DOMException('Timed out','TimeoutError'));
  const delayed=await simulate([first,{text:'Answer: B',during:expire}],{prompt});
  assert.equal(delayed.seen.length,2);
  assert.deepEqual(delayed.body,{status:200,text:'(A)'});
  const cancelled=await simulate([first,{text:'Answer: B',close:true}],{prompt});
  assert.equal(cancelled.body,undefined);
});

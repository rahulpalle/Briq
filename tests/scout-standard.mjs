import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {meetingAskContext,meetingCalculation} from '../server/meetings/meeting-ask.mjs';
import {localMeetingAnswer} from '../server/meetings/scout-room.mjs';
import evidence from '../src/features/scout/scout-evidence.js';
import knowledge from '../src/features/scout/scout-knowledge.js';
import utilities from '../src/features/scout/scout-utilities.js';

const load=name=>readFileSync(new URL('../src/features/scout/scout-'+name+'.js',import.meta.url),'utf8');
const check=(prompt,answer)=>{
  assert.equal(utilities.answerTurn(prompt),String(answer),prompt);
  assert.equal(meetingCalculation(prompt),String(answer),prompt);
};
test('integer intervals and induction across positive and negative strides',()=>{
  let state=294561;
  const next=m=>(state=(Math.imul(state,1664525)+1013904223)>>>0)%m;
  for(let i=0;i<120;i++){
    const a=next(200)-100,b=next(200)-100,step=(next(7)+1)*(i%2?1:-1);
    const list=[];
    for(let x=a;step<0?x>b:x<b;x+=step)list.push(x);
    check('sum(range('+[a,b,step].join(', ')+'))',list.reduce((a,b)=>a+b,0));
    check('len(range('+[a,b,step].join(', ')+'))',list.length);
    const start=next(90),end=start+next(80)+1;
    check('How many integers are there from '+start+' through '+end+'?',end-start+1);
    check('We sum integers from '+start+' to excluding '+end+'. The upper limit was accidentally included. By how much is the sum too high?',end);
    check('I count integers from '+start+' to excluding '+end+'. The upper bound is incorrectly included. By how much is the count too high?',1);
  }
  check('Sum of integers from -2 through two?',0);
  check('What is the sum of integers from 999999999997 through 999999999999?',2999999999994);
});
test('ordered roles, combinations, exact affine arithmetic and surplus copies',()=>{
  check('How many ways can I pick four distinct candidates from 10 people if order matters?',5040);
  check('How many ways can you choose four players from ten when order does not matter?',210);
  check('Calculate 100 choose 50','100891344545564193334812497256');
  check('From 15 architects I appoint one manager and a different lead. How many assignments are possible?',210);
  check('If -4 maps to 3 and 8 maps to -9, what does 1 map to using this linear function?',-2);
  check('A database contains 26 rows. Delete six rows then merge 11 identical rows into two. How many rows remain?',11);
  check('A drive contains 75 files. Each of six distinct files has 4 extra copies among those files. After deleting the duplicates, how many files are left?',51);
  for(const q of ['Calculate sum(range(1,7,0))','Calculate 4 choose 8','Choose two files from 5 and email them.',
    'How many ways can we choose 3 records from 7 with replacement if order matters?',
    'What is the sum of integers from 1 to 2 inclusive? Include a derivation.',
    'How many integers are there from 1 to 5?','A log has 7 lines. Collapse 10 identical lines into 1. How many lines remain?',
    'If 3 becomes 4 and 3 becomes 5, what does 7 become under the same linear rule?'])
    assert.equal(utilities.answerTurn(q),undefined,q);
});
const transcript=[
  {name:'Kai',text:'The approved zirconium allowance is 35.78 tons.'},
  {name:'Kai',text:'Discarded hypothesis.',type:'caption-interim'},
  {name:'Scout',text:'Discarded reply.',scout:true},
  {name:'Kai',text:'Discarded prompt.',scoutPrompt:true},
  ...Array.from({length:100},()=>({name:'Pat',text:'Route logs to the internal metrics dashboard before lunch.'})),
  {name:'Jo',text:'Call ends at noon.'}
];
const question='What was the approved zirconium allowance?';
test('browser and service choose the same attributed quotes and preserve decimal quantities',()=>{
  const ctx=vm.createContext({transcript,question});
  const quotes=vm.runInContext(load('passage-model')+'\n'+load('evidence')+'\nscoutEvidence.highlights(transcript,question)',ctx);
  assert.equal(quotes,evidence.highlights(transcript,question));
  assert.match(quotes,/Kai · .*35\.78 tons/);
  assert.doesNotMatch(quotes,/Discarded/);
  assert.equal(evidence.highlights([{},null,{text:' \n '}],question),'');
  for(const limit of [0,5,598,600,1300,3500]){
    const ctx=meetingAskContext({transcript,question,limit});
    assert.ok(ctx.length<=limit);
    if(limit>=600){
      assert.match(ctx,/35\.78 tons/);
      assert.match(ctx,/ends at noon/);
    }
  }
});
test('user, folder, expiry, agent and memory toggle still limit ranked recall',()=>{
  const items=[{text:'Older documents'},{text:'Phase one funding for bridges'},
    {text:'Bridge clearance',agentId:'other'},{text:'Bridge sales',expires:1},
    {text:'Bridge count',project:'private'},{text:'No match here',kind:'procedure'}];
  let enabled=false;
  const ctx=vm.createContext({scoutEvidence:evidence,scoutKnowledge:knowledge,workspacePreference:()=>String(enabled),
    workspaceStorage:{getItem:()=>JSON.stringify(items)}});
  const recall=vm.runInContext(load('memory')+'\nscoutRecall',ctx);
  assert.deepEqual([...recall('one','funding for bridges','mine')],[]);
  enabled=true;
  assert.deepEqual([...recall('one','funding for bridges','mine')],['Phase one funding for bridges','Older documents']);
  assert.doesNotThrow(()=>recall('one',undefined,'mine'));
});
test('archive inspection rechecks approval, scope and cancellation between reads',async()=>{
  let approve=false,reads=0,mode='limited',switchAt=0;
  const ctx=vm.createContext({scoutEvidence:evidence,files:[],noteText:x=>x.text,meetingRoomId:()=>'r',assistantReadingMode:()=>mode,
    fetch:async()=>({ok:true,json:async()=>{
      if(++reads===switchAt)mode='other';
      return reads%2?{sessions:[{id:'x'}]}:{transcriptLines:transcript,transcript:'original'};
    }})});
  const inspect=vm.runInContext(load('agent')+'\nscoutInspect',ctx);
  ctx.scoutApprove=async()=>{if(!approve)throw Error('denied');};
  const abort=new AbortController();
  const request={scopeMode:mode,signal:abort.signal,prompt:question,events:new Map([['m',{type:'meeting',meetingArchiveAccess:'only-in-test'}]])};
  const read=()=>inspect({id:'m',source:'meeting_materials'},request);
  await assert.rejects(read,/denied/);assert.equal(reads,0);
  approve=true;
  const saved=await read();
  assert.equal(saved.transcript,'original');
  assert.match(saved.highlights,/35\.78/);
  assert.doesNotMatch(saved.highlights,/Discarded/);
  for(switchAt of [1,2]){
    reads=0;mode='limited';
    await assert.rejects(read,/scope changed/);assert.equal(reads,switchAt);
  }
  mode='limited';abort.abort();
  await assert.rejects(read,/abort/i);assert.equal(reads,2);
});

test('an incomplete short factual answer gets one read-only retry without the previous guess',async()=>{
  const {localReasoning}=await import('../server/scout/local-reasoning.mjs');
  const packets=[];
  const reason=localReasoning('8888','test-key',async(url,{body})=>{
    packets.push(JSON.parse(body));
    const first=packets.length===1;
    return Response.json({choices:[{finish_reason:first?'length':'stop',message:{content:first?'A discarded guess':'I do not know.'}}]});
  });
  const answer=localMeetingAnswer(reason);
  const signal=new AbortController().signal;
  const question='In 2013, how many of those 94 townships had railways? Just the answer. Do not guess.';
  assert.equal(await answer({question,signal}),'I do not know.');
  assert.equal(packets.length,2);
  for(const packet of packets){
    assert.equal(packet.messages.at(-1).content,question);
    assert.equal(packet.tools,undefined);
    assert.doesNotMatch(JSON.stringify(packet),/discarded guess/);
  }
  const cancelled=AbortSignal.abort();
  await assert.rejects(answer({question,signal:cancelled}),/abort/i);
  assert.equal(packets.length,2);
});

test('revised allocations stay read-only and cannot merge unlike units',()=>{
  for(let i=1;i<=30;i++){
    const q='Order 200 badges. Actually, order '+i+' badges for each of '+(i+2)+' classes and '+(i+3)+' extra badges. How many badges are needed?';
    check(q,i*(i+2)+i+3);
    assert.equal(utilities.answerTurn(q.replace('extra badges','extra desks')),undefined);
    assert.equal(utilities.answerTurn(q.split(' How many')[0]),undefined);
  }
  assert.equal(utilities.answerTurn('Book 100 seats. Cancel that and email the coordinator.'),undefined);
});
test('eligibility and attribution checks apply to both hosted and local short answers',async()=>{
  const {specialistChecks}=await import('../server/scout/scout-checks.mjs');
  const {localReasoning}=await import('../server/scout/local-reasoning.mjs');
  for(const [question,rule] of [
    ['Who gets served next if the first applicant is blocked? Just the answer.',/eligibility rules/],
    ['Whose drawing did Ari submit? Return only the answer.',/original author/]
  ]){
    assert.match(specialistChecks(question).join(' '),rule);
    const reason=localReasoning('8888','test-key',async(url,{body})=>{
      const {messages}=JSON.parse(body);
      assert.match(messages[0].content,rule);
      assert.equal(messages.at(-1).content,question);
      return Response.json({choices:[{finish_reason:'stop',message:{content:'unknown'}}]});
    },'qwen35-9b-q6');
    assert.equal(await localMeetingAnswer(reason)({question,signal:new AbortController().signal}),'unknown');
  }
});

test('dictated quantities preserve explicit scales, units, signs and punctuation',()=>{
  check('If -4 maps to 3 and 8 maps to -9. What does 1 map to using this linear function?',-2);
  check("A 2000g object starts at rest, a constant net force of 10 Newton's acts for 3 seconds. What is its speed in meters per second, give only the answer?",15);
  check('A 2 kg box starts at rest. A net force of 12 N acts for 5 s. Calculate the distance traveled in meters.',75);
  check('The proposed budget is $72,000. We approved 83,000. After using 4,000. How many thousand remain?',79);
  for(const q of ['A 2kg truck starts at rest. A varying force of 2 N acts for 3 seconds. Calculate the speed in m/s.',
    'A 2 kg box starts at rest. A net force of 4 N acts for 2 s. Calculate the speed in meters.',
    'The draft budget is $2300. We approved 5 thousand. After using 25 dollars. How many thousand remain?',
    'The proposed allocation is $15,000. Finance also approved 18,000. After using 12,000. How many dollars remain?'])
    assert.equal(utilities.answerTurn(q),undefined);
});

test('byline and passive agent are distinct, unsupported or conflicting roles stay unresolved',()=>{
  check('Morgan shared a paper written by Kai. Whose paper was shared?','Kai');
  check('The paper was shared by Morgan. Who shared the paper?','Morgan');
  check('Jo Chen wrote a story. Jo Chen submitted it. Whose story was submitted?','Jo Chen');
  check('Léa Dumas uploaded a design by Anna Kim. Who uploaded the design?','Léa Dumas');
  check('Nia delivered a plan by Tala. The file credits Bilal with a revision. Who authored the plan?','Tala');
  check('Jess wrote the book. The book was edited by Ira. Who edited the book?','Ira');
  for(const q of ['Ben submitted a story by Ava. Leo wrote it. Whose story was submitted?',
    'Ben submitted a story by Ava. Who approved the story?',
    'Mara signed the report. Who approved the report?',
    'The book was published by X. Who wrote the book?',
    'Ava wrote the memo. Someone else revised it. Who revised the memo?',
    'Ben sent a memo by courier. Whose memo was sent?',
    'Kim submitted a report by Ava. Ron wrote the article. Who authored the article?',
    'Kim uploaded a plan by Ava. Whose plan was filed?',
    'Remi shared a draft by Ivy. Whose draft was shared? Explain your answer.'])
    assert.equal(utilities.answerTurn(q),undefined,q);
});

test('an unquantified removal or category code must not become an invented quantity',()=>{
  for(const group of ['P1','2B','expired','all flagged','some']){
    const q='A table contains 100 rows, remove '+group+' rows then merge 6 identical rows into one. How many rows remain?';
    assert.match(utilities.answerTurn(q),/How many rows should be removed/);
    assert.equal(utilities.answerTurn(q),meetingCalculation(q));
  }
  check('A table has 99 rows, remove 6 invalid rows then merge 3 equivalent rows to one. How many rows remain?',91);
  assert.equal(utilities.answerTurn('Delete some rows then email the updated copy.'),undefined);
});

test('short facts retain evidence checks without changing user text or escalating to actions',async()=>{
  const {localReasoning}=await import('../server/scout/local-reasoning.mjs');
  for(const [q,check] of [
    ['Whose drawing did the editor submit?',/original author/],
    ['Who is next in the queue if the first applicant is blocked?',/eligibility rules/],
    ['What was the effective date of this release?',/first applicable release/],
    ['What was the reported fiscal budget in millions?',/reporting period/],
  ]){
    const question=q+' Just the answer. Do not guess.';
    const calls=[];
    const reason=localReasoning(8888,'test-key',async(_,{body})=>{
      calls.push(JSON.parse(body));
      return Response.json({choices:[{finish_reason:'stop',message:{content:'I do not know.'}}]});
    },'qwen35-9b-q6');
    assert.equal(await localMeetingAnswer(reason)({question,signal:new AbortController().signal}),'I do not know.');
    assert.equal(calls.length,1);
    assert.match(calls[0].messages[0].content,check);
    assert.equal(calls[0].messages.at(-1).content,question);
    assert.equal(calls[0].tools,undefined);
  }
});

test('short facts independently retry detected errors once and never publish an invalid fallback',async()=>{
  const {localReasoning}=await import('../server/scout/local-reasoning.mjs');
  const question='What percentage did they report? Just the answer. Never guess.';
  for(const valid of [true,false]){
    const packets=[];
    const reason=localReasoning(8888,'test-key',async(_,{body})=>{
      packets.push(JSON.parse(body));
      const content=valid&&packets.length===2?'15%':'25% of 80 = 100';
      return Response.json({choices:[{finish_reason:'stop',message:{content}}]});
    },'qwen35-9b-q6');
    const answer=await localMeetingAnswer(reason)({question,signal:new AbortController().signal});
    assert.equal(answer,valid?'15%':undefined);
    assert.equal(packets.length,2);
    assert.doesNotMatch(JSON.stringify(packets[1]),/25% of 80/);
  }
});

test('a truncated factual reply never publishes part of a date in the meeting',async()=>{
  const {localReasoning}=await import('../server/scout/local-reasoning.mjs');
  const question='What was the release date? Just the answer. Do not guess.';
  let attempts=0;
  const reason=localReasoning(8888,'test-key',async()=>{
    attempts++;
    return Response.json({choices:[{message:{content:'July 23, 20'},finish_reason:'length'}]});
  });
  const answer=await localMeetingAnswer(reason)({question,signal:new AbortController().signal});
  assert.equal(answer,"I can't verify that answer. My response was cut short.");
  assert.equal(attempts,2);
});

test('cancelling a short fact retry discards the partial reply and the fallback',async()=>{
  const {localReasoning}=await import('../server/scout/local-reasoning.mjs');
  const abort=new AbortController();
  let calls=0;
  const reason=localReasoning(8888,'test-key',async(_,{signal})=>{
    if(++calls===2){
      abort.abort();
      assert(signal.aborted);
      signal.throwIfAborted();
    }
    return Response.json({choices:[{message:{content:'Unverified guess'},finish_reason:'length'}]});
  });
  await assert.rejects(localMeetingAnswer(reason)({
    question:'Which date was approved? Just the answer. Never guess.',signal:abort.signal
  }),/abort/i);
  assert.equal(calls,2);
});

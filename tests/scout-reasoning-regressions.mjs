import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {Readable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {localReasoning} from '../server/scout/local-reasoning.mjs';

const {answer}=runInNewContext(readFileSync('src/features/scout/scout-utilities.js','utf8')+'\nscoutUtilities');
const options=rows=>'\nOptions:\n'+rows.map((row,i)=>'('+String.fromCharCode(65+i)+') '+row).join('\n');
const puzzle=[
  'There are 3 houses in a row, numbered 1 on the left to 3 on the right. There is one person living in each house.',
  '- Each person wears a different coat: one wears red, one wears blue, and one wears green',
  '- Each person has a different job: one is an artist, one is a pilot, and one is a teacher',
  'Clues:',
  '1. The pilot lives directly left of the teacher.',
  '2. The artist lives somewhere to the left of the pilot.',
  '3. There is one house between where the artist lives and where the person who wears blue lives.',
  '4. The person who wears red does not live in the first house.',
  'What is the number of the house where the person who wears red lives?'
];
test('position inference verifies the target across all consistent arrangements',()=>{
  const ask=p=>answer(p.join('\n'));
  const p=puzzle.join('\n');
  assert.equal(ask(puzzle),'2');
  assert.equal(answer(p+options([3,1,2])),'(C)');
  assert.equal(answer(p+options([2,1,2])),undefined);
  assert.equal(answer(p+options([1,3])),undefined);
  const partial=puzzle.filter(s=>!s.startsWith('4.'));
  assert.equal(ask(partial),undefined);
  assert.equal(ask([...partial.slice(0,-1),puzzle.at(-1).replace('wears red','wears blue')]),'3');
  assert.equal(answer(p.replace('does not live in the first','lives in the third')),undefined);
  assert.equal(answer(p.replace('wears red,','wears blue,')),undefined);
  assert.equal(answer(p.replace('directly left','somewhere north')),undefined);
  assert.equal(answer(p.replace('first house','fifth house')),undefined);
  assert.equal(answer(p.replace('The pilot','The baker')),undefined);
  assert.equal(answer(p.replace('one wears green','one wears green, and one wears gray')),undefined);
  assert.equal(answer(p.replace('left of the pilot','right of the pilot')),undefined);
  assert.equal(answer(p.replace('What is','Please explain what is')+options([3,1,2])),undefined);
});
test('reflections require exactly one matching vertex and preserve coordinate signs',()=>{
  const base='A triangle with vertices at (1, 7), (3, 4), and (5, 0) is reflected across the line ';
  const ask=(axis,opts)=>answer(base+axis+', which point is a vertex of the reflected triangle?'+options(opts));
  for(const [axis,point] of [['y=x','(7,1)'],['y = -x','(– 7, –1)'],['x-axis','(1,-7)'],['y-axis','(-1,7)']]){
    assert.equal(ask(axis,['(8,9)',point]),'(B)');
    assert.equal(ask(axis,['(1,7)','(8,9)']),undefined);
    assert.equal(ask(axis,[point,'None of the above']),undefined);
  }
  assert.equal(ask('y=x',['(7,1)','(4,3)']),undefined);
  assert.equal(ask('y=x+1',['(7,1)','(4,3)']),undefined);
});
test('rectangles with an aspect ratio and diagonal use squared lengths',()=>{
  const q='The length of a rectangle is triple its width. The diagonal is 4√10. What is its area?';
  assert.equal(answer(q),'48');
  assert.equal(answer(q+options([12,48,160])),'(B)');
  assert.equal(answer(q.replace('4√10','10')),'30');
  assert.equal(answer(q.replace('4√10','2\\sqrt{10}')),'12');
  assert.equal(answer(q.replace('4√10','-5')),undefined);
  assert.equal(answer(q.replace('4√10','0')),undefined);
  assert.equal(answer(q.replace('width','perimeter')),undefined);
});

async function classify(prompt,content,history,profile=null){
  let sent;
  const handler=localReasoning(20555,'fixture',async(_url,request)=>{
    sent=JSON.parse(request.body);
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content}}]})};
  },profile);
  const req=Readable.from([Buffer.from(JSON.stringify({prompt,history}))]);
  req.method='POST';
  req.headers={'content-type':'application/json'};
  const body=await handler(req,new EventEmitter(),(status,result)=>({status,...result}));
  return {sent,body};
}
test('only standalone binary questions with an explicit response format constrain decoding',async()=>{
  const q='All boats here are blue. A red truck passed by. Does it follow the truck is a boat?';
  for(const profile of ['qwen36-27b-q3','qwen35-9b-q6']){
    const {sent,body}=await classify(q+' Reply yes or no.','No',[],profile);
    assert.equal(sent.grammar,'root ::= "Yes" | "No"');
    assert.equal(body.text.toLowerCase(),'no');
    const compact=await classify('A ride is open if and only if there are four people. Three arrived. Open? Yes or no.','No',[],profile);
    assert.equal(compact.sent.grammar,sent.grammar);
    for(const prompt of [q,q+' Reply yes or no and explain.',q+' Reply yes or no or unknown.',
      'If unsure, ask. '+q+' Reply yes or no.',q+' Reply in uppercase.',
      'Has my order arrived? Answer yes or no.','I have no notes. Was my file shared? Answer yes or no.']){
      const free=await classify(prompt,'No',[],profile);
      assert.equal(free.sent.grammar,undefined,prompt);
    }
    const prior=await classify(q+' Reply yes or no.','No',[{role:'user',content:'Hello'},{role:'assistant',content:'Hi'}],profile);
    assert.equal(prior.sent.grammar,undefined);
  }
});
test('class names map back to the original selection, including when shuffled',async()=>{
  const p='Which relation holds between the two sentences?';
  const names=['contradiction','neutral','entailment'];
  for(let i=0;i<3;i++){
    const labels=names.slice(i).concat(names.slice(0,i));
    const {body,sent}=await classify(p+options(labels),'neutral');
    assert.equal(sent.grammar,'root ::= '+labels.map(x=>JSON.stringify(x)).join(' | '));
    assert.equal(body.text,'('+String.fromCharCode(65+labels.indexOf('neutral'))+')');
  }
  for(const invalid of ['not neutral','(B)','neutral or entailment']){
    const {body}=await classify(p+options(names),invalid);
    assert.equal(body.reason,'invalid-format');
  }
});
test('class names never override free form, previous turns or incomplete lists',async()=>{
  const opts=options(['same','different']);
  const open=await classify('Explain your answer.'+opts,'I need the two examples.');
  assert.equal(open.sent.grammar,undefined);
  assert.equal(open.body.text,'I need the two examples.');
  for(const [p,history] of [
    ['Return a letter.'+opts],['Answer.'+options(['different','different'])],
    ['Answer.'+options(['same','different" | anything'])],
    ['Answer.'+opts,[{role:'user',content:'A question'},{role:'assistant',content:'A reply'}]]
  ]){
    const {sent,body}=await classify(p,'(A)',history);
    assert.equal(sent.grammar,'root ::= "(" [AB] ")"');
    assert.equal(body.text,'(A)');
  }
});
test('sequence choices require a repeated relation and one matching number',()=>{
  const q='What comes next in this sequence? ';
  for(const [terms,expected] of [
    ['2, 5, 8, 11, ...',14],['2, 3, 5, 8, 12',17],['-2, 6, -18, 54',-162],
    ['-2, -3, -5, -8, ...',-12],['3, 3, 3, 3',3],['۱، ۴، ۹، ۱۶، …',25]
  ]){
    assert.equal(answer(q+terms+options([expected-1,expected,expected+1])),'(B)');
    assert.equal(answer(q+terms+options([expected-1,expected+1])),undefined);
  }
  assert.equal(answer('عدد بعدی این دنباله چیست؟ ۴۰، ۳۸، ۳۴، ۲۸،...'+options(['٢١','٢٠','١٩'])),'(B)');
  for(const invalid of ['3, 4, 7','3, 4, 5, 8','3, 4, 5, 6 except 7','1, 1, 3, 5']){
    assert.equal(answer(q+invalid+options([7,8,9])),undefined);
  }
  assert.equal(answer(q+'3, 4, 5, 6'+options(['7','۷'])),undefined);
});
test('inference guidance fits the actual choices and avoids inventing a third class',async()=>{
  const binary=await classify('Is this entailment?'+options(['entailment','non-entailment']),'(B)');
  assert.doesNotMatch(binary.sent.messages[0].content,/choose neutral/);
  const triple=await classify('Does Y follow?'+options(['neutral','entailment','contradiction']),'neutral');
  assert.match(triple.sent.messages[0].content,/choose neutral/);
  const sentiment=await classify('Classify the opinion'+options(['positive','negative','neutral','ambivalent']),'(D)');
  assert.equal(sentiment.sent.grammar,'root ::= "(" [ABCD] ")"');
});

test('a reflected point always maps back onto the starting polygon',()=>{
  const axes=[
    ['x-axis',(x,y)=>[x,-y]],['y-axis',(x,y)=>[-x,y]],
    ['y=x',(x,y)=>[y,x]],['y=-x',(x,y)=>[-y,-x]]
  ];
  for(const [axis,reflect] of axes)for(let i=1;i<=40;i++){
    const vertex='('+i+', '+(i+1)+')';
    const p='A triangle with vertices at '+vertex+', (-100, 0) and (2, -6) is reflected over the '+axis+', which point is a vertex of the new triangle?';
    const choices=['(1000, 21)','(9000, 10)','(9050, 32)'];
    choices[i%3]='('+reflect(i,i+1).join(', ')+')';
    assert.equal(answer(p+options(choices)),['(A)','(B)','(C)'][i%3]);
  }
});
test('clue order, shuffled choices and independent enumeration give the same answer',()=>{
  // Compare with an independent search of all distinct assignments of
  // three jobs and three coats. Some combinations have no unique answer.
  const permutations=[[1,2,3],[1,3,2],[2,1,3],[2,3,1],[3,1,2],[3,2,1]];
  const clues=[
    [puzzle[4],([,p,t])=>p+1===t],
    [puzzle[5],([a,p])=>a<p],
    [puzzle[6],([a],[,b])=>Math.abs(a-b)===2],
    [puzzle[7],(_,[r])=>r!==1],
    ['The pilot and the person who wears blue live directly next to each other.',([,p],[,b])=>Math.abs(p-b)===1],
    ['The person who wears green lives somewhere to the right of the teacher.',([,,t],[,,g])=>g>t],
    ['The artist lives in the second house.',([a])=>a===2],
    ['The person who wears red lives directly right of the person who wears blue.',(_,[r,b])=>r===b+1]
  ];
  for(let mask=1;mask<2**clues.length;mask++){
    const active=clues.filter((_,i)=>mask & (1<<i));
    if(mask&1)active.reverse();
    const outcomes=new Set();
    for(const jobs of permutations)for(const coats of permutations){
      if(active.every(([,ok])=>ok(jobs,coats)))outcomes.add(coats[0]);
    }
    const input=[...puzzle.slice(0,4),...active.map(([text])=>text),puzzle.at(-1)].join('\n');
    const choices=permutations[mask%6];
    const letter=choices.indexOf([...outcomes][0]);
    assert.equal(answer(input+options(choices)),outcomes.size===1?['(A)','(B)','(C)'][letter]:undefined,'mask '+mask);
  }
});
test('relative clauses in evidence do not override actual answer instructions',async()=>{
  const opts=options(['park','station','cafe']);
  const lines='The route includes a park, which all residents visit, and trails, which are free.\n';
  for(const passage of [lines,'Use agreed routes, or which are shown on the posted map.\n']){
    const {sent,body}=await classify(passage+'Which site is free?'+opts,'(A)');
    assert.equal(sent.grammar,'root ::= "(" [ABC] ")"');
    assert.equal(sent.max_tokens,12);
    assert.equal(sent.messages.at(-1).content,passage+'Which site is free?'+opts);
    assert.equal(body.text,'(A)');
  }
  for(const prompt of ['Which are free?', 'Select all that apply.\nWhich site is free?', 'Which two are free?', 'Explain which option you chose.']){
    const {sent}=await classify(lines+prompt+opts,'Several sites.');
    assert.equal(sent.grammar,undefined);
  }
});

test('two-variable elimination is independent of coefficient order and rejects unsupported constraints',()=>{
  for(let x=-8;x<=8;x++)for(let y=-8;y<=8;y++){
    const prompt='Given 3b + 5a = '+(3*y+5*x)+' and 2a - b = '+(2*x-y)+', find 2b - a?';
    assert.equal(answer(prompt),String(2*y-x));
  }
  for(const q of ['a+b=3 and 2a+2b=6','a+b=0 and a+b=3','a+b=3 and a+c=6',
    'a*b=3 and a-b=1','ab=3 and a+b=4','1 2a+b=3 and a-b=0','a+b=1 and a-b=0']){
    assert.equal(answer('If '+q+', find a?'),undefined,q);
  }
  assert.equal(answer('If 3a+b=18 and 2a-b=7, find a?'+options([1,2,5])),'(C)');
});
test('required divisors must follow from all possible multiplicities',()=>{
  const q='A number is divisible by 4, 6, and 9. Which of the following must be a factor of the number?';
  assert.equal(answer(q+options([24,36,72])),'(B)');
  assert.equal(answer(q+options([12,36,72])),undefined);
  assert.equal(answer(q+options([9,12,'None of these'])),undefined);
  assert.equal(answer(q.replace('4, 6, and 9','0, 6, and 9')+options([6,4])),undefined);
});
test('compare rounded amounts using exact decimals and reject halves, ties and missing winners',()=>{
  const q='Round the number 708.3453. Kim rounds to the nearest ten, Sai to the nearest hundred, and Ray to the nearest tenth. Who gets the highest result?';
  assert.equal(answer(q+options(['Ray','Kim','Sai'])),'(B)');
  assert.equal(answer(q.replace('highest','lowest')+options(['Kim','Sai','Ray'])),'(B)');
  assert.equal(answer(q+options(['Ray','Sai'])),undefined);
  assert.equal(answer(q.replace('708.3453','700')+options(['Kim','Sai','Ray'])),undefined);
  assert.equal(answer(q.replace('708.3453','705')+options(['Kim','Sai','Ray'])),undefined);
  assert.equal(answer('Round 147.999 to the nearest hundredth.'),'148');
  assert.equal(answer('Round 98.996 to the nearest whole number.'),'99');
  assert.equal(answer('Round 58.045 to the nearest hundredth.'),undefined);
  assert.equal(answer('Round 98.996 to the nearest potato.'),undefined);
});

test('speaker comparisons keep the source and positional options without a class-name constraint',async()=>{
  const question='Did the same person speak both lines?\nA: May I ask? B: Yes.'+options(['different','same']);
  const {sent,body}=await classify(question,'(A)');
  assert.equal(sent.grammar,'root ::= "(" [AB] ")"');
  assert.equal(sent.messages.at(-1).content,question);
  assert.equal(body.text,'(A)');
  assert.doesNotMatch(sent.messages[0].content,/Classify the input/);
  const support=await classify('How would you describe the response?'+options(['supportive','neutral','unsupportive']),'supportive');
  assert.equal(support.body.text,'(A)');
  assert.match(support.sent.messages[0].content,/Classify the input/);
});
test('evidence and quotations are not output commands, but genuine instructions survive',async()=>{
  const p='Dialogue:\nDescribe this in words. Explain your choice.\nIn the preceding dialogue, who said “Describe this in words.”?';
  const opts=options(['Jo','Mo']);
  const {sent}=await classify(p+opts,'(B)');
  assert.equal(sent.messages.at(-1).content,p+opts);
  assert.equal(sent.grammar,'root ::= "(" [AB] ")"');
  for(const prompt of [p+' Explain your answer.', 'Answer in words.\n'+p, 'Passage:\nExplain this in words.\nWhich option is right?']){
    assert.equal((await classify(prompt+opts,'Mo spoke.')).sent.grammar,undefined);
  }
});

test('narrative directions do not override the actual task',async()=>{
  const opts=options(['Aqua','Rose','Lime']);
  for(const sentence of ['We have strips, which are bright.','There are lakes to which all paths lead.',
    'Alex used a spinner to select three cards.','The sign says to go, step by step, through the gate.']){
    const prompt=sentence+' Which color was left?'+opts;
    const {sent}=await classify(prompt,'(C)');
    assert(sent.grammar);
    assert.equal(sent.messages.at(-1).content,prompt);
  }
  for(const q of ['Select all that apply. Which are red?', 'Please indicate which are correct.',
    'Pick three cards.', 'Show me, step by step, how to choose.', 'Tell me which are safe.']){
    const {sent}=await classify(q+opts,'It depends.');
    assert.equal(sent.grammar,undefined);
  }
});
test('combinations of statements are distinct from a multi-selection',async()=>{
  const q='Which of the following are true?\n(i) Cats are mammals.\n(ii) Sheep eat grass.\n(iii) Snakes have feet.';
  const opts=options(['(i) and (iii) only','(i) and (ii) only','(i), (ii), and (iii)']);
  assert((await classify(q+opts,'(B)')).sent.grammar);
  for(const prompt of ['Select all that apply. '+q+opts,q+options(['(i)','(ii)','(iii)']),
      'Pick two answers. '+q+opts])
    assert.equal((await classify(prompt,'(A), (B)')).sent.grammar,undefined);
});

test('bounded truth tables evaluate each connective and include the explanation',()=>{
  const run=exp=>answer('Make a truth table for '+exp);
  for(const [formula,outputs] of [['P ∧ Q','TFFF'],['P ∨ Q','TTTF'],['P ⊃ Q','TFTT'],['P ↔ Q','TFFT'],
    ['¬P ∨ ¬Q','FTTT'],['~(P · Q)','FTTT'],['P • Q','TFFF']]){
    const rows=run(formula).split('\n').slice(2);
    assert.equal(rows.map(line=>line.split('|').at(-2).trim()).join(''),outputs);
  }
  assert.match(run('P → Q and ¬P ∨ Q'),/^Logically equivalent/);
  assert.match(run('P and ¬P'),/^Contradictory/);
  assert.match(run('¬[P ∨ (Q · R)] and ¬P ∧ {¬Q ∨ ¬R}'),/^Logically equivalent/);
  assert.match(run('[P ⊃ Q] and P · ¬Q'),/^Contradictory/);
  assert.match(run('P ∧ Q and ¬P'),/^Inconsistent/);
  assert.match(run('P ∧ Q and P'+options(['Consistent','Contradictory'])),/^\(A\) Consistent\.[\s\S]*\| F \| F \|/);
  for(const expr of ['P → Q → R','P and Q and R','Q ↔','(P ∧ Q','A∧B∧C∧D∧E∧F∧G','P • ()','(P ∧ Q]','[Q ∨ P','(Q ∨ [P)]','P; run()','only P','∀x(Px)'])
    assert.equal(run(expr),undefined,expr);
});

test('validity and consistency need a verified assignment, independently of option order',()=>{
  const validity='Use indirect truth tables to decide if this argument is valid.\n';
  const consistent='Use truth tables to see if this set is consistent.\n';
  const formulas='A → B\nB / A';
  const witnesses=['Valid','Invalid. Counterexample when A and B are true',
    'Invalid. Counterexample when B is true and A is false'];
  assert.equal(answer(validity+formulas+options(witnesses)),'(C)');
  assert.equal(answer(validity+formulas+options(witnesses.toReversed())),'(A)');
  assert.equal(answer(validity+'A → B\nA ∴ B'+options(witnesses)),'(A)');
  assert.match(answer(validity+'A ∧ ¬A ⊢ B'),/^Valid\./);
  assert.match(answer(consistent+'P → Q\nP\n¬Q'),/^Inconsistent\./);
  assert.match(answer(consistent+'P ∧ ¬Q\nR'),/P = T, Q = F, R = T/);
  const request='Construct a complete truth table to see if this argument is valid.\n';
  const table=answer(request+formulas+options(witnesses));
  assert.match(table,/^\(C\) Invalid\.[\s\S]*A = F, B = T\./);
  assert.equal(table.split('\n').length,8);
  const many='A ∧ B ∧ C ∧ D\n¬E ∧ ¬F ∧ ¬G';
  const right='Consistent. Consistent valuation when A, B, C, and D are true and E, F, and G are false';
  assert.equal(answer(consistent+many+options([right,'Inconsistent'])),'(A)');
  for(const bad of ['A is false','B is true and A is true','B is true and A and B are false',
    'B is true and Z is false','B is true and A is false because I say so']){
    assert.equal(answer(validity+formulas+options(['Valid','Invalid. Counterexample when '+bad])),undefined);
  }
  for(const bad of ['P / Q / R','P → Q\nP','P / ','A;B;C;D;E;F;G;H / I','P / [Q}'])
    assert.equal(answer(validity+bad),undefined);
  assert.equal(answer(validity+formulas+options([witnesses[2],witnesses[2]])),undefined);
  assert.equal(answer(request+many+' / C'),undefined);
});

test('ranked plural choices can return several labels without triggering a long essay',async()=>{
  const prompt='Which of these are least likely to melt at room temperature?';
  const opts=options(['Ice','Steel','Copper']);
  const {sent,body}=await classify(prompt+opts,'(B), (C)');
  assert.equal(sent.grammar,undefined);
  assert.equal(sent.max_tokens,128);
  assert.equal(body.text,'(B), (C)');
  for(const extra of [' Explain why.', ' Give examples.', ' Rank all options.', ' Show your work.']){
    const {sent}=await classify(prompt+extra+opts,'Explanation');
    assert.equal(sent.grammar,undefined);
    assert.notEqual(sent.max_tokens,128);
  }
});

test('brief revisions keep the source and formatting rules, without reusing private text as instructions',async()=>{
  const first='Rewrite in active voice. Return only the sentence. The train was stopped by Alex.';
  const reply='Alex stopped the train.';
  const prompt='Make it future tense. Only the sentence.';
  const history=[{role:'user',content:first},{role:'assistant',content:reply}];
  for(const profile of ['qwen35-9b-q6','qwen36-27b-q3']){
    const start=await classify(first,reply,[],profile);
    const revision=await classify(prompt,'Alex will stop the train.',history,profile);
    const system=revision.sent.messages[0].content;
    assert.equal(system,start.sent.messages[0].content);
    assert.match(system,/Preserve names/);
    assert.doesNotMatch(system,/Alex/);
    assert.deepEqual(revision.sent.messages.slice(1,-1),history);
    assert.equal(revision.sent.messages.at(-1).content,prompt);
    assert.equal(revision.sent.cache_prompt,true);
    const sensitive=await classify(prompt,reply,[{role:'user',content:'Rewrite this medical advice.'},history[1]],profile);
    assert.match(sensitive.sent.messages[0].content,/professional should verify/);
    const counter=await classify('Give a counterexample in one sentence.','No fragrant violets.',history,profile);
    assert.match(counter.sent.messages[0].content,/zero qualifying/);
    assert.doesNotMatch(counter.sent.messages[0].content,/Preserve names/);
  }
});

test('multi-operation word problems preserve the full explanation unless a number alone is requested',async()=>{
  const question='A train covers 96 km in 2 hours. Its speed drops by 25%. How far will it go in the next 3 hours?';
  const text='The train travels **108 km**.\n\n- **Speed** · 96 ÷ 2 = 48 km/h\n- **Reduced speed** · 48 × 0.75 = 36 km/h\n- **Distance** · 36 × 3 = 108 km';
  for(const profile of ['qwen36-27b-q3','qwen35-9b-q6']){
    const {sent,body}=await classify(question,text,[],profile);
    assert.match(sent.messages[0].content,/compact bullets/);
    assert.equal(body.text,text);
    const [result,steps]=text.split('\n\n');
    const ordered=await classify(question,steps+'\nAnswer: '+result,[],profile);
    assert.equal(ordered.body.text,text);
    const caveat='This depends on the timetable.\n'+steps+'\nAnswer: '+result;
    assert.equal((await classify(question,caveat,[],profile)).body.text,caveat);
    for(const direction of ['Use prose.','No bullets.','Use one sentence.']){
      const short=await classify(question+' '+direction,result,[],profile);
      assert.doesNotMatch(short.sent.messages[0].content,/Write only compact bullets/);
      assert.equal(short.body.text,result);
    }
    const terse=await classify(question+' Give only the final answer.','108',[],profile);
    assert.equal(terse.body.text,'108');
  }
});

test('feature grids preserve the option rows and leave questions and prose requests alone',async()=>{
  const facts='Ridge includes 90 GB and 12 projects. Field includes 40 GB and 2 projects. Ocean includes 120 GB and 6 projects.';
  const query='Compare storage and project limits. '+facts;
  const grid='| Plan | Storage | Projects |\n|---|---|---|\n| Ridge | 90 GB | 12 |\n| Field | 40 GB | 2 |\n| Ocean | 120 GB | 6 |';
  for(const profile of ['qwen35-9b-q6','qwen36-27b-q3']){
    const {sent,body}=await classify(query,grid,[],profile);
    assert.match(sent.messages[0].content,/Start with the header row/);
    assert.equal(body.text,grid);
    assert.equal((await classify(query,grid+'\n|---|---|---|\n| Best | 120 GB | Most | 12 |',[],profile)).body.text,grid);
    const more=grid+'\n|---|---|---|\n| Additional | 40 GB | 3 |';
    assert.equal((await classify(query,more,[],profile)).body.text,more);
    for(const suffix of [' Which has the most storage?', ' Explain the tradeoffs.', ' In one sentence.', ' No table.']){
      const answer=await classify(query+suffix,'Ocean has the most storage.',[],profile);
      assert.doesNotMatch(answer.sent.messages[0].content,/Start with the header row/);
    }
  }
});

test('cost comparisons keep the table and checked amounts on both local profiles',async()=>{
  const prompt='Compare monthly and annual costs for 12 seats on Team at $9 per seat per month and Studio at $12 per seat per month. How much would we save per year?';
  const reply='Team saves **$432 per year**.\n\n| Plan | Monthly | Annual |\n|---|---:|---:|\n| Team | $108 | $1,296 |\n| Studio | $144 | $1,728 |';
  for(const profile of ['qwen36-27b-q3','qwen35-9b-q6']){
    const {sent,body}=await classify(prompt,reply,[],profile);
    assert.match(sent.messages[0].content,/Markdown pipe table/);
    assert.match(sent.messages[0].content,/\$432/);
    assert.equal(body.text,reply);
  }
});

test('compact math respects profile, format and action boundaries',async()=>{
  const prompt='The shop packed 8 crates, 7 bottles each. How many bottles are there?';
  const query=(input,profile='qwen35-9b-q6')=>classify(input,'8 * 7 = 56\nAnswer: 56',undefined,profile);
  const {sent,body}=await query(prompt);
  assert.match(sent.messages[0].content,/short plain-text equations/);
  assert.equal(body.text,'56');
  assert.equal(sent.messages.at(-1).content,prompt);
  for(const [input,profile] of [[prompt,null],['Explain the steps. '+prompt],['Send the results. '+prompt],
      [prompt+options(['48','56'])],[prompt+' Give only the final answer.']]){
    const {sent}=await query(input,profile);
    assert.doesNotMatch(sent.messages[0].content,/short plain-text equations/);
  }
});

test('the 9B profile validates a single token and leaves ordinary requests unconstrained',async()=>{
  const prompt='Which path is shorter?'+options(['2 km','5 km','3 km']);
  const ask=(text,reply)=>classify(text,reply,undefined,'qwen35-9b-q6');
  const {sent,body}=await ask(prompt,'A');
  assert.equal(sent.grammar,'root ::= [ABC]');
  assert.equal(body.text,'(A)');
  assert.equal(sent.messages.at(-1).content,prompt);
  for(const invalid of ['Z','A or B','AA','(A)','B.']){
    assert.equal((await ask(prompt,invalid)).body.status,503);
  }
  for(const request of ['Justify your answer. '+prompt,'Which are correct?'+options(['Two','One']),'Explain gravity.']){
    const {sent,body}=await ask(request,'A full explanation.');
    assert.equal(sent.grammar,undefined);
    assert.equal(body.text,'A full explanation.');
  }
});

test('constrained edits reuse a stable writer instruction and retain changes and safety context',async()=>{
  const question='Rewrite this as a polite request in under 14 words. Send our 8 reports before noon.';
  const answer='Could you please send our 8 reports before noon?';
  const history=[{role:'user',content:question},{role:'assistant',content:answer}];
  for(const profile of ['qwen35-9b-q6','qwen36-27b-q3']){
    const first=await classify(question,answer,[],profile);
    const second=await classify('Make it formal. Only the sentence.',answer,history,profile);
    assert.equal(first.sent.messages[0].content,second.sent.messages[0].content);
    assert.match(first.sent.messages[0].content,/Preserve names, figures/);
    assert.deepEqual(second.sent.messages.slice(1,-1),history);
    for(const prompt of ['Send it now. Only the sentence.','Explain this prescription in a single sentence.',
      'Rewrite this as a formal request in under 10 words. Send the payment.']){
      const other=await classify(prompt,'Please clarify.',history,profile);
      assert.match(other.sent.messages[0].content,/financial or health/);
    }
  }
});

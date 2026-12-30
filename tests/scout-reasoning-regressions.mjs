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

async function classify(prompt,content,history){
  let sent;
  const handler=localReasoning(20555,'fixture',async(_url,request)=>{
    sent=JSON.parse(request.body);
    return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content}}]})};
  });
  const req=Readable.from([Buffer.from(JSON.stringify({prompt,history}))]);
  req.method='POST';
  req.headers={'content-type':'application/json'};
  const body=await handler(req,new EventEmitter(),(status,result)=>({status,...result}));
  return {sent,body};
}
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

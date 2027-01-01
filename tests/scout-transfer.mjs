import test from 'node:test';
import assert from 'node:assert/strict';
import tools from '../src/features/scout/scout-utilities.js';
import {meetingCalculation} from '../server/meetings/meeting-ask.mjs';
import sample from '../tools/scout-lab/transfer/sample.cjs';
import held from '../tools/scout-lab/transfer/holdout.cjs';

function check(input,expected){
  assert.equal(tools.answerTurn(input),expected,input);
  assert.equal(meetingCalculation(input),expected,input);
}
test('mirror distances and signs follow explicit real and virtual image positions',()=>{
  const virtual='A real object is 18 cm in front of a convex mirror. Its virtual image is 6 cm behind it. Find the focal length.';
  check(virtual,'-9 cm');
  check(virtual+'\nChoices:\n(A) -9/2 cm\n(B) -18/2 cm\n(C) 9 cm','(B)');
  check(virtual+'\nChoices:\n(A) -9 cm\n(B) -18/2 cm',undefined);
  check(virtual+'\nChoices:\n(A) -9 mm\n(B) -9 cm',undefined);
  check(virtual.replace('virtual','real'),undefined);
  check(virtual.replace('convex','converging'),undefined);
  check(virtual.replace('6 cm','18 cm'),undefined);
  check(virtual.replace('6 cm','60 mm'),undefined);
  check(virtual.replace('6 cm','60 mm').replace('length.','length in mm.'),'-90 mm');
  check(virtual.replace('behind','near'),undefined);
  check(virtual.replace('mirror','lens'),undefined);
  check(virtual+' Use Cartesian coordinates.',undefined);
  check('An object stands 12 m in front of a mirror. Its image appears 6 m in front of it. What is the focal length? Number only.','4');
  check('A diverging mirror produces an image 8 mm behind it. The object is 24 mm in front of it. Calculate its focal length.','-12 mm');
});
test('list questions support negative values and do not merge unrelated quantities',()=>{
  check('Scores: −8, 4, 0, and 5. What is the difference between the highest and lowest?','13');
  check('Find the median of these numbers: 10, 1, 4, and -8.','2.5');
  check('Here are the values: 2.7, 2.3, 1.3. What is the range?','1.4');
  check('Maximum: -6, -3, -1.','-1');
  check('Minimum: 2, 6, 1, 0.','0');
  check('Scores: 1,200, 4, 5. What is the range?',undefined);
  check('Counts: 4, 8, 6. What is the range? Then send the results.',undefined);
});
test('the subset is included in unsent units, and other requests are left to reasoning',()=>{
  const request='101 packages in total, 14 not delivered yet, and 5 of those are flagged. How many packages were delivered?';
  check(request,'87');
  check(request.replace('5 of','15 of'),undefined);
  check(request.replace('delivered?','returned?'),undefined);
  check(request.replace('those','others'),undefined);
  check(request.replace('101 packages','9 packages'),undefined);
});
test('casual and multiline array queries remain data-only even with a formatting suffix',()=>{
  check('In JavaScript, what value does this return? [-9,3,5].filter(v=>v<4).length','2');
  const q='What does this JS snippet return?\n[10,15,20].map(v=>v+1).at(-1)';
  check(q+' Answer only the number.','21');
  check(q+'; callServer() Answer only the number.',undefined);
  check(q.replace('v+1','f(v)')+' Answer only the number.',undefined);
});
test('diagnostic and held-out families are reproducible, unique and disjoint',()=>{
  for(const seed of [0,1,47,263,2**32-1]){
    const first=sample.sample(seed),second=held.holdout(seed);
    assert.deepEqual(second,held.holdout(seed));
    assert.equal(new Set([...first,...second].map(row=>row.input)).size,48);
    assert.deepEqual([...new Set(first.map(t=>t.group))].sort(),[...new Set(second.map(t=>t.group))].sort());
    for(const r of [...first,...second])assert(r.target.trim());
  }
});
test('passive bylines preserve names, roles and conflicting assignments',()=>{
  const first='A note was written by Léa. The note was revised by Alex. ';
  check(first+'Who wrote the note?','Léa');
  check(first+'Who revised the note?','Alex');
  check(first+'Who approved the note?',undefined);
  check(first+'Jules wrote the note. Who wrote the note?',undefined);
  check(first+'The note was written by Leo. Who authored the note?',undefined);
  check('The article was written by Lee. Who wrote the report?',undefined);
});
test('strict dual gate uses relative gains and preserves any individual losses',async()=>{
  const {compare}=await import('../tools/scout-lab/transfer/compare.cjs');
  function pair(pass,after){return {before:{pass},after:{pass:after}};}
  const correct=pair(true,true),wrong=pair(false,false),win=pair(false,true);
  const repeat=(n,what)=>Array.from({length:n},()=>what);
  assert.equal(compare([correct,win]).status,'above target');
  assert.equal(compare([correct]).status,'perfect baseline');
  assert.equal(compare([win]).accuracyGain,null);
  assert.equal(compare([correct]).errorReduction,null);
  assert.equal(compare([...repeat(10,correct),win]).status,'ceiling');
  assert.equal(compare([correct,...repeat(9,wrong),win]).status,'below target');
  assert.equal(compare([correct,win,win,pair(true,false)]).status,'gain with regression');
});

test('literal Python range endpoints use exclusive stops without executing source',()=>{
  const loop=(args,variable='n')=>'What is the final number printed by the following Python code?\nfor '+variable+' in range('+args+'):\n    print('+variable+')';
  check(loop('12, -18, -3'),'-15');
  check(loop('8'),'7');
  check(loop('-9, 2, 3').replace('final','first'),'-9');
  check(loop('1, 33, 6')+'\nOptions:\n(A) 33\n(B) 31\n(C) 32','(B)');
  for(const input of [loop('10, 0'),loop('10, 10, -1'),loop('0, 5, 0'),loop('abc'),loop('2, 9, -4'),
    loop('4','False'),loop('1, 7, 2','print'),loop('7')+'; send()',loop('8').replace('print(n)','print(2*n)')])
    check(input,undefined);
});
test('uniform speed scales by compatible times without inventing a distance conversion',()=>{
  const question='A train travels 12 miles in 30 minutes. At the same speed, how far will the train travel in 2 hours?';
  check(question,'48 miles');
  check(question.replace('hours?','hours in miles?'),'48');
  check(question.replace('hours?','hours in meters?'),undefined);
  check(question.replace('the train travel','the bus travel'),undefined);
  check(question.replace('same','new'),undefined);
  check(question.replace('30 minutes','0 minutes'),undefined);
  check('A pulse travels through glass in 2 seconds. At the same speed, how far does it go in 4 seconds?',undefined);
  check('A wave covers 250 meters in water in 4 milliseconds. At the same speed, how far does it move in 8 microseconds, in meters?','0.5');
});

test('explicit filtering requires disjoint exclusions and matching units',()=>{
  const q='The export contains 100 records. 18 were invalid. Of the valid records, 5 were discarded. Of the rest, 3 were duplicates to remove. How many records remain?';
  check(q,'74');
  check(q.replace('5 were','85 were'),undefined);
  check(q.replace('Of the rest, ',''),undefined);
  check(q.replace('the rest','the valid records'),undefined);
  check(q.replace('valid records','valid samples'),undefined);
  check(q.replace('duplicates to remove','duplicate groups'),undefined);
  check(q.replace('records remain','files remain'),undefined);
});
test('inventory movements count incoming and outgoing stock in sequence',()=>{
  const q='Wir haben 25 Bücher. 12 Bücher werden verkauft und 4 kommen hinzu, dann 2 werden verschickt. Wie viele Bücher sind noch da?';
  check(q,'15');
  check(q.replace('12 Bücher','12 Hefte'),undefined);
  check(q.replace('12 Bücher','35 Bücher'),undefined);
  check(q.replace('4 kommen hinzu','4 fehlen vielleicht'),undefined);
  check('Im Regal stehen 18 Pakete. 3 gehen weg, 7 kommen zurück. Wie viele sind jetzt übrig? Nur die Zahl.','22');
});
test('signed cash transfers reconcile opening and closing balances in integer cents',()=>{
  const open='The starting balance was $17.50. The closing balance was $15.25. ';
  const deposit=open+'We had no inflows other than a single deposit. There was a $6.75 withdrawal. What was the deposit amount?';
  check(deposit,'4.5');
  check(open+'I recorded no outflows besides one withdrawal. There was one $12 deposit. How much was the withdrawal?','14.25');
  check(deposit.replace('no inflows','several inflows'),undefined);
  check(deposit.replace('withdrawal','deposit'),undefined);
  check(deposit.replace('$6.75','$2.00'),undefined);
  check(deposit.replace('deposit amount','withdrawal amount'),undefined);
  check(deposit.replace('$17.50','€17.50'),undefined);
});
test('signed ranges and scaled time intervals agree with independent enumeration',()=>{
  for(let delta=1;delta<=9;delta++){
    for(const sign of [-1,1])for(let steps=1;steps<=24;steps++){
      const values=[],stride=delta*sign,bound=steps*sign,initial=-3*sign;
      for(let n=initial;sign*n<steps;n+=stride)values.push(n);
      const q='Find the last value printed by this Python snippet:\nfor j in range('+[initial,bound,stride].join(', ')+'):\n  print(j)';
      check(q,String(values.at(-1)));
      check('sum(range('+[initial,bound,stride].join(', ')+'))',String(values.reduce((a,b)=>a+b,0)));
    }
    for(let n=1;n<=32;n++){
      const question='A cyclist covers '+(delta*n)+' kilometers in '+(n*60)+' minutes. At a constant pace, how far would it go in '+(n+2)+' hours?';
      check(question,(delta*(n+2))+' kilometers');
    }
  }
});


test('new workplace questions balance shuffled positions and separate replay prompts',async()=>{
  const {cases}=await import('../tools/scout-lab/transfer/workplace.cjs');
  const {generate}=await import('../tools/scout-lab/transfer/repairs.cjs');
  for(const seed of [5,3742,2**32-1]){
    const tasks=cases(seed),repairs=generate(seed);
    assert.deepEqual(tasks,cases(seed));
    assert.equal(new Set([...tasks,...repairs].map(r=>r.id)).size,116);
    for(const letter of 'ABCD')assert.equal(tasks.filter(r=>r.target==='('+letter+')').length,4);
    for(const {input,target} of repairs)check(input,target);
  }
});

test('transfer round balances 300 fresh turns per category and keeps prior ids out',async()=>{
  const {round}=await import('../tools/scout-lab/transfer/round.cjs');
  const prior=new Set(round(823,[],2).rows.map(r=>r.id));
  const {groups,rows}=round(823,prior);
  assert.equal(groups.length,12);
  assert.equal(rows.length,3600);
  assert.equal(new Set(rows.map(r=>r.id)).size,3600);
  assert(rows.every((r,i)=>r.i===i&&!prior.has(r.id)&&r.target.length));
  for(let i=0;i<rows.length;i+=groups.length)
    assert.deepEqual(new Set(rows.slice(i,i+groups.length).map(r=>r.group)),new Set(groups));
});

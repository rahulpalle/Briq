const {test}=require('node:test');
const assert=require('node:assert/strict');
const {hash}=require('./scout-exam100.cjs');
const {grade,utilityCoverage}=require('./scout-audit100.cjs');
const subject=Object.keys(require('./scout-exam100-sources.json'))[0];
const input='Which result?',target='(B)';
const inputs=[{subject,index:12,input,target}];
const attempt=mode=>({name:'audit100',i:0,question:hash(input),answer:hash(target),mode,elapsed:300,statuses:[200],pass:true});
const check=rows=>grade(inputs,rows,s=>s);
test('partial diagnostics exclude lone turns, retain failed attempts and count mismatched answers',()=>{
  const text=attempt('text'),voice=attempt('voice');
  const partial=check([text]);
  assert.equal(partial.complete,false);
  assert.equal(partial.unpaired,1);
  assert.equal(partial.totals.both,0);
  const failed=check([text,{...voice,statuses:[503],pass:false}]);
  assert(failed.complete);
  assert.equal(failed.totals.text,1);
  assert.equal(failed.totals.voice,0);
  assert.equal(failed.totals.both,0);
  assert.equal(failed.totals.errors,1);
  assert.deepEqual(failed.subjects[subject].misses,[12]);
  assert.equal(check([text,{...voice,pass:false,answer:hash('(A)')}]).totals.disagree,1);
  assert.equal(check([voice,text]).totals.both,1);
});
test('regrading rejects duplicate, corrupted, out-of-range and mislabeled rows',()=>{
  const text=attempt('text');
  assert.throws(()=>check([text,text]));
  for(const override of [{i:5},{i:-1},{mode:'bot'},{pass:false},{statuses:[500]},
    {question:hash('no')},{answer:hash('(A)')},{elapsed:-1},{name:'elsewhere'}])
    assert.throws(()=>check([{...text,...override}]));
});
test('standalone tool deferrals stay separate from wrong guesses and correct answers',()=>{
  const rows=['a','b','c'].map(input=>({subject,input,target:'right'}));
  const seen=[];
  const result=utilityCoverage(rows,(...args)=>{
    seen.push(args);
    return {a:'right',b:'wrong'}[args[0]];
  });
  assert.deepEqual(seen,[['a'],['b'],['c']]);
  assert.deepEqual(result.totals,{total:3,correct:1,wrong:1,deferred:1});
  assert.deepEqual(result.subjects[subject],result.totals);
});

test('refinement keeps the same three questions per subject and scores overlapping questions once',()=>{
  const {selection,compare}=require('./scout-refine.cjs');
  const subjects=Object.keys(require('./scout-exam100-sources.json'));
  const all=Array.from({length:10000},(_,i)=>({subject:subjects[i%100],index:Math.floor(i/100),input:'Q'+i,target:'A'}));
  const items=selection(all);
  const records=(questions,name)=>questions.flatMap(({input},i)=>['text','voice'].map(mode=>({
    name,mode,i,question:hash(input),elapsed:42,statuses:[],pass:true,answer:hash('a')
  })));
  const before=records(all.slice(0,3300),'audit100'),after=records(items,'refine');
  const score=compare(all,before,after);
  assert.equal(score.unique.totals.both,882);
  assert.equal(score.focus.totals.both,600);
  assert.equal(score.focusedAfter.totals.both,198);
  assert.deepEqual(score.focusedBefore,score.focusedAfter);
  assert.equal(score.after.totals.both,300);
  assert.deepEqual(score.before,score.after);
  assert.throws(()=>compare(all,before,after.slice(1)));
  assert.throws(()=>compare(all,before,[...after,after[0]]));
  assert.throws(()=>compare(all,before,[...after.slice(1),{...after[0],question:hash('wrong')}]));
});

test('word recognition compares identical clip IDs and counts every lost capture',()=>{
  const {words}=require('../tools/scout-lab/refinement.cjs');
  const labels=['yes','no','up','down','left','right','on','off','go','stop'];
  const rows=labels.flatMap(label=>Array.from({length:label==='stop'?242:24},(_,i)=>
    ({label,id:label+i,heard:true,actual:label,correct:true})));
  const json=items=>items.map(r=>JSON.stringify(r)).join('\n');
  const initial=json(rows);
  const missed={...rows[0],heard:false,actual:'',correct:false};
  const after=json([missed,...rows.slice(1)]);
  assert.deepEqual(words(initial,after).total,{total:458,before:458,after:457,gains:0,losses:1});
  assert.throws(()=>words(initial,json(rows.slice(1))));
  assert.throws(()=>words(initial,json(rows.slice().reverse())));
  assert.throws(()=>words(initial,json([{...missed,correct:true},...rows.slice(1)])));
});
test('balanced audit compares exact question sets and records packet differences separately from accuracy',()=>{
  const {select,score}=require('./scout-balanced.cjs');
  const {fromEarlier}=require('../tools/scout-lab/balanced.cjs');
  const subjects=Object.keys(require('./scout-exam100-sources.json'));
  const all=Array.from({length:10000},(_,i)=>({subject:subjects[i%100],index:Math.floor(i/100),input:'Q'+i,target:'A'}));
  const first=select(all,'repeat'),second=select(all,'crosscheck');
  assert.equal(new Set([...first,...second]).size,600);
  const attempts=first.flatMap(({input},i)=>['text','voice'].map(mode=>({
    name:'repeat',mode,i,question:hash(input),elapsed:10,statuses:i===0?[]:[200],
    requests:i===0?[]:[hash(i===1?mode:input)],pass:true,answer:hash('a')
  })));
  const result=score(first,attempts,'repeat');
  assert.deepEqual(result.requestCheck,{same:298,none:1,different:[subjects[1]+'/0']});
  assert.equal(result.totals.both,300);
  assert.equal(fromEarlier(first,all,attempts,'repeat').totals.both,300);
  assert.throws(()=>score(first,attempts.slice(0,-1),'repeat'));
  assert.throws(()=>score(second,attempts,'repeat'));
  assert.throws(()=>score(first,[...attempts,attempts[1]],'repeat'));
  assert.throws(()=>score(first,[{...attempts[0],requests:undefined},...attempts.slice(1)],'repeat'));
  assert.throws(()=>score(first,[{...attempts[0],requests:['bad']},...attempts.slice(1)],'repeat'));
});

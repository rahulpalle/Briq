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

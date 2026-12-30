// Read-only snapshot of an interrupted or live run. Only completed records
// participate. Never replace the full, exact-match acceptance check.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {sets,kind,validate}=require('./choice-audit.cjs');
const {validate:check}=require('../../tests/scout-rematch.cjs');
const {normalize}=require('../../tests/scout-public.cjs');
const {subjects}=require('../../docs/scout-helm-matched.json');
const modes=['text','voice'];
function progress(key,items,rows){
  const large=key==='rematch';
  // Validate the complete small suites with their original source hashes.
  if(!large)validate(key,items,rows);
  const stats=()=>({right:0,wrong:0,other:0,matchingPrefix:0,blank:0,error:0,attempted:0});
  const totals={text:stats(),voice:stats()},bySubject=new Map(),pairs=new Map();
  for(const r of rows){
    assert.equal(r.name,key);
    assert(modes.includes(r.mode)&&Number.isInteger(r.i)&&r.i>=0&&r.i<items.length);
    const item=items[r.i];
    if(large)check(r,item);
    const name=large?subjects[r.i%subjects.length].subject:item.subject;
    if(!bySubject.has(name))bySubject.set(name,{text:stats(),voice:stats()});
    if(!pairs.has(r.i))pairs.set(r.i,{});
    const pair=pairs.get(r.i);
    assert(!pair[r.mode],'Duplicate attempt');
    pair[r.mode]=r;
    const result=kind(r);
    for(const t of [totals[r.mode],bySubject.get(name)[r.mode]]){
      t.attempted++;
      t[result]++;
      if(result==='other' && /^[A-Z]$/.test(r.leadingLabel) &&
         normalize('('+r.leadingLabel+')')===normalize(item.target))t.matchingPrefix++;
    }
  }
  const paired=[...pairs.values()].filter(p=>p.text&&p.voice);
  const complete=modes.every(m=>totals[m].attempted===items.length);
  for(const t of Object.values(totals)){
    t.misses=t.attempted-t.right;
    t.maximum=items.length-t.misses;
  }
  return {planned:items.length,complete,perfect:complete&&modes.every(m=>!totals[m].misses),
    paired:paired.length,different:paired.filter(p=>p.text.answer!==p.voice.answer).length,
    totals,subjects:Object.fromEntries(bySubject)};
}
async function snapshot(dir){
  const exams={};
  for(const [key,items] of Object.entries(await sets())){
    const lines=fs.readFileSync(path.join(dir,key+'.jsonl'),'utf8').split('\n');
    const unfinished=lines.pop();
    exams[key]=progress(key,items,lines.map(JSON.parse));
    if(unfinished)throw Error('Incomplete record in '+key+'. Retry after the writer finishes.');
  }
  return {asOf:new Date().toISOString(),exams};
}
module.exports={progress,snapshot};
if(require.main===module)snapshot(process.env.SCOUT_EXAM_DIR)
  .then(r=>console.log(JSON.stringify(r,null,2))).catch(e=>{console.error(e);process.exitCode=1;});

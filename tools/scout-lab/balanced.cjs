// Regenerate the local chart from completed browser attempts. It deliberately
// does not pool rounds or count final transcripts as separate questions.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {samples,grade}=require('../../tests/scout-audit100.cjs');
const {normalize}=require('../../tests/scout-public.cjs');
const {select,score}=require('../../tests/scout-balanced.cjs');
const {selection}=require('../../tests/scout-refine.cjs');
const {hash}=require('../../tests/scout-exam100.cjs');

function records(filename,live=false){
  const rows=fs.readFileSync(filename,'utf8').split('\n');
  const last=rows.pop();
  if(!live)assert.equal(last,'');
  return rows.map(s=>JSON.parse(s));
}

function fromEarlier(items,full,attempts,name){
  const index=new Map(items.map((q,i)=>[q,i]));
  const rows=[];
  for(const row of attempts){
    assert.equal(row.name,name);
    assert(full[row.i]);
    const i=index.get(full[row.i]);
    if(i!==undefined)rows.push({...row,i,name:'audit100'});
  }
  const result=grade(items,rows,normalize);
  assert(result.complete && !result.unpaired);
  return result;
}

function result(){
  const base=process.env.SCOUT_AUDIT_BASE,root=process.env.SCOUT_EXAM_DIR,prior=process.env.SCOUT_PRIOR_DIR;
  const firstPass=process.env.SCOUT_FIRST_PASS_DIR;
  assert(base && root && prior && firstPass && new Set([base,root,prior,firstPass].map(p=>path.resolve(p))).size===4);
  const all=samples(base),repeat=select(all,'repeat'),crosscheck=select(all,'crosscheck');
  assert.equal(new Set([...repeat,...crosscheck]).size,600);
  const original={
    repeat:records(path.join(prior,'refine.jsonl')),
    crosscheck:records(path.join(base,'audit100.jsonl'),true)
  };
  const versions={
    repeat:fromEarlier(repeat,selection(all),original.repeat,'refine'),
    crosscheck:fromEarlier(crosscheck,all,original.crosscheck,'audit100')
  };
  assert.deepEqual(versions.repeat,require('../../docs/scout-refinement-results.json').after);
  const report={model:require('../../docs/scout-refinement-results.json').model};
  for(const [key,items] of Object.entries({repeat,crosscheck})){
    const attempts=records(path.join(root,key+'.jsonl'));
    const after=score(items,attempts,key);
    const first=score(items,records(path.join(firstPass,key+'.jsonl')),key);
    assert(after.requestCheck);
    const before=versions[key];
    const changes={};
    // A pair can be right in one mode only. Compare each mode's own
    // attempts rather than treating the union of misses as two failures.
    const index=rows=>new Map(rows.map(r=>[r.mode+r.question,r.pass]));
    const past=index(original[key]),now=index(attempts);
    for(const mode of ['text','voice','both']){
      const recovered=[],lost=[];
      const modes=mode==='both'?['text','voice']:[mode];
      for(const q of items){
        const id=q.subject+'/'+q.index,digest=hash(q.input);
        const correct=rows=>modes.every(m=>rows.get(m+digest)===true);
        const previous=correct(past),current=correct(now);
        if(!previous && current)recovered.push(id);
        if(previous && !current)lost.push(id);
      }
      assert.equal(recovered.length-lost.length,after.totals[mode]-before.totals[mode]);
      changes[mode]={recovered,lost};
    }
    report[key]={before,first,after,changes};
  }
  const followup=process.env.SCOUT_FOLLOWUP_DIR;
  if(followup){
    const read=file=>JSON.parse(fs.readFileSync(path.join(followup,file),'utf8'));
    const language=read('transfer.json'),math=read('extra-math.json');
    const rows=records(path.join(followup,'quotes','dialogue.jsonl'));
    const questions=all.filter(q=>q.subject==='bb-play_dialog_same_or_different');
    const initial=score(questions,records(path.join(followup,'speaker','dialogue.jsonl')),'dialogue');
    const dialogue=score(questions,rows,'dialogue');
    for(const k of Object.keys(dialogue.subjects))if(!dialogue.subjects[k].pairs)delete dialogue.subjects[k];
    const panel=questions.filter(q=>q.index>=50 && q.index<70);
    const matched=fromEarlier(panel,questions,rows,'dialogue').totals;
    assert.equal(matched.pairs,20);
    assert.equal(language.before.totals.pairs,80);
    assert.equal(language.after.totals.pairs,80);
    assert.equal(math.results.length,math.changed+math.extra);
    assert.equal(new Set(math.results.map(q=>q.question)).size,math.results.length);
    assert(math.results.every(q=>q.text && q.voice));
    const outputs=math.results.filter(q=>q.subject);
    assert.equal(outputs.length,math.changed);
    for(const q of outputs)assert.equal(q.question,hash(all.find(r=>r.subject===q.subject && r.index===q.index).input));
    report.followup={language,initialDialogue:initial.totals,dialogue,matched,math};
  }
  return report;
}
function write(report){
  const template=fs.readFileSync(path.join(__dirname,'balanced.html'),'utf8');
  assert.equal(template.split('__RUNS__').length,2);
  const data=JSON.stringify(report).replaceAll('<','\\u003c');
  fs.writeFileSync('docs/scout-balanced.html',template.replace('__RUNS__',()=>data));
  fs.writeFileSync('docs/scout-balanced-results.json',JSON.stringify(report)+'\n');
}
module.exports={fromEarlier,write};
if(require.main===module){
  const report=result();
  if(process.argv[2]==='--write')write(report);
  else console.log(JSON.stringify(report,null,2));
}

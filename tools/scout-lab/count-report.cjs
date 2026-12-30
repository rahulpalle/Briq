// Report the local application's output separately from the raw model trial.
// Only read completed logs. The browser never receives the grading targets.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const {cases,compare}=require('./model-trial.cjs');
const {generate}=require('../../tests/scout-count-transfer.cjs');
const {summarize}=require('./workplace-report.cjs');
const hash=s=>createHash('sha256').update(s).digest('hex');
function rows(file){
  const lines=fs.readFileSync(file,'utf8').split('\n');
  assert.equal(lines.pop(),'','Partial line');
  return lines.map(JSON.parse);
}
function exact(items,results){
  const targets=new Map(items.map(q=>[hash(q.input),q]));
  assert.equal(targets.size,items.length);
  const scores={};
  for(const row of results){
    const task=targets.get(row.input);
    assert(task && task.group===row.group,'Unknown, duplicate or misclassified item');
    targets.delete(row.input);
    const group=scores[row.group]??={count:0,text:0,voice:0};
    group.count++;
    for(const mode of ['text','voice']){
      const correct=!row[mode+'Error'] && row[mode].reply===hash(task.target);
      assert.equal(correct,row[mode].pass);
      group[mode]+=Number(correct);
    }
  }
  assert.equal(targets.size,0,'Missing attempts');
  return scores;
}
async function report(previous,dir){
  const json=file=>JSON.parse(fs.readFileSync(file,'utf8'));
  const peer=await require('../../tests/scout-rematch.cjs').load(process.env.SCOUT_PEER_BASE);
  const original=require('../../tests/scout-audit100.cjs').samples(process.env.SCOUT_AUDIT_BASE);
  const source=json(path.join(previous,'manifest.json'));
  const app=path.join(dir,'app');
  assert.deepEqual(source,json(path.join(app,'manifest.json')));
  const items=cases(source.seed,peer);
  assert.equal(hash(JSON.stringify(items)),source.hash);
  assert.equal(items.length,source.count);
  const trial=root=>rows(path.join(root,'qwen35-9b-q6','trial.jsonl'));
  const before=trial(previous),after=trial(app);
  // This keeps the model validator's unmatched counts where a calculator
  // now handles a turn. No such result can qualify a model for promotion.
  const {results}=compare(items,before,after);
  const manifest=json(path.join(dir,'manifest.json'));
  const fresh=generate(manifest.seed);
  assert.equal(hash(JSON.stringify(fresh)),manifest.hash);
  const stem=q=>q.input.toLowerCase().split(/\n(?:choices|options):/i)[0].replace(/\s+/g,'');
  const training=['train','check','dev'].flatMap(name=>rows(path.join(process.env.WORK,'sets',name+'.jsonl')));
  const seen=new Set([...peer,...original,...items,...training].map(stem));
  for(const q of fresh){
    assert(!seen.has(stem(q)),'Overlapping question');
    seen.add(stem(q));
  }
  const file='src/features/scout/scout-utilities.js';
  const git=(...args)=>execFileSync('git',args,{encoding:'utf8'});
  assert.equal(git('hash-object',file).trim(),fs.readFileSync(path.join(app,'utility.hash'),'utf8').trim());
  const load=source=>vm.runInNewContext(source+'\nscoutUtilities').answer;
  const prior=load(git('show','a09ed26:'+file)),current=load(fs.readFileSync(file,'utf8'));
  const archive=[...original,...peer];
  const archiveChanges=archive.filter(q=>prior(q.input)!==current(q.input)).length;
  const handled=items.filter(q=>prior(q.input)!==current(q.input));
  for(const r of after){
    const answer=current(items[r.i].input);
    if(answer===undefined)assert(r.requests.length>0 || r.error);
    else{
      assert.equal(r.requests.length,0);
      assert.equal(r.answer,hash(require('../../tests/scout-public.cjs').normalize(answer)));
    }
  }
  const workflow=rows(path.join(dir,'workflows.jsonl'));
  const seed=workflow[0].seed;
  return {scope:'Local application, final transcripts, no provider',results,
    archiveQuestions:archive.length,archiveChanges,
    handledReplay:exact(handled,rows(path.join(dir,'replay.jsonl'))),
    freshSeed:manifest.seed,fresh:exact(fresh,rows(path.join(dir,'sample.jsonl'))),
    workflows:summarize(workflow,require('../../tests/scout-workplace.cjs').generate(seed),seed)};
}
module.exports={exact,report};
if(require.main===module)report(...process.argv.slice(2))
  .then(out=>console.log(JSON.stringify(out,null,2))).catch(e=>{console.error(e);process.exitCode=1});

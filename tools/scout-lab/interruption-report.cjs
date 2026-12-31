// Verify the full browser logs, independent controls and prior routing.
// Previous answers are never presented as results from a new model run.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const assert=require('node:assert/strict');
const {generate,hash,stem}=require('../../tests/scout-interruption-transfer.cjs');
const workplace=require('../../tests/scout-workplace.cjs');
const {summarize}=require('./workplace-report.cjs');
const rematch=require('../../tests/scout-rematch.cjs');
const {cases,compare}=require('./model-trial.cjs');
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'}).trimEnd();
const read=(...parts)=>fs.readFileSync(path.join(...parts),'utf8');
const json=(...parts)=>JSON.parse(read(...parts));
const rows=(...parts)=>{
  const lines=read(...parts).split('\n');
  assert.equal(lines.pop(),'','Partial record');
  return lines.map(JSON.parse);
};
const baseline='3011dba';
const modes=['text','voice'];
const files=['scout-agent','assistant'].map(name=>'src/features/scout/'+name+'.js');
function verify(root,stage,items,seed,prior){
  assert.deepEqual(json(root,stage,'manifest.json'),{seed,...(prior===undefined?{}:{prior}),hash:hash(JSON.stringify(items))});
  const targets=new Map(items.map(q=>[hash(q.input),q]));
  const log=new Map();
  for(const row of rows(root,stage,'controls.jsonl')){
    const q=targets.get(row.input),key=row.mode+row.input;
    assert(q&&q.group===row.group&&modes.includes(row.mode)&&(!q.callOnly||row.mode==='voice'));
    assert(!log.has(key)&&typeof row.actual==='string');
    assert.equal(row.pass,row.actual===q.expected);
    log.set(key,row);
  }
  assert.equal(log.size,240);
  return log;
}
function score(before,after,held){
  const scores={};
  for(const mode of modes){
    const groups={};
    for(const [key,row] of after){
      if(row.mode!==mode)continue;
      const old=before.get(key);
      const g=groups[row.group]??={count:0,before:0,after:0,gained:0,lost:0,priorOutcomes:{},heldOut:0};
      g.count++;
      g.before+=+old.pass;g.after+=+row.pass;
      g.gained+=+(!old.pass&&row.pass);g.lost+=+(old.pass&&!row.pass);
      g.priorOutcomes[old.actual]=(g.priorOutcomes[old.actual]||0)+1;
    }
    for(const row of held.values())if(row.mode===mode)groups[row.group].heldOut+=+row.pass;
    const total={};
    for(const field of ['count','before','after','gained','lost','heldOut'])
      total[field]=Object.values(groups).reduce((n,g)=>n+g[field],0);
    assert.equal(total.count,mode==='text'?100:140);
    scores[mode]={total,groups};
  }
  return scores;
}
function classify(source){
  const cut=(s,a,b)=>{
    assert(s.indexOf(a)>=0 && s.indexOf(b,s.indexOf(a))>s.indexOf(a));
    return s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
  };
  const edit=cut(read('src/features/scout/scout-drafts.js'),'function scoutMessageEdit(','function scoutDraftPane(');
  const commands=cut(source,'function scoutReviewCommand(','function scoutReviewInChat(');
  return vm.runInNewContext(edit+commands+'\ntext=>JSON.stringify([scoutReviewCommand(text),scoutApprovalIntent(text)])');
}
async function report(root,prior){
  assert.equal(read(root,'source.hash').trim(),git('hash-object',...files));
  const {paired,workflow,writing}=json(root,'seeds.json');
  const fresh=json(root,'holdout','manifest.json').seed;
  const first=generate(paired),second=generate(fresh,first.map(q=>q.input));
  const scores=score(verify(root,'before',first,paired),verify(root,'after',first,paired),verify(root,'holdout',second,fresh,paired));
  const priorControls={};
  const old=new Set();
  const suite=read('tests/scout-control-benchmark.cjs');
  const declarations=suite.slice(suite.indexOf('const cases=[]'),suite.indexOf('const results=cases.map'));
  for(const [name,count] of Object.entries({base:51,exam:38,conversation:63,interruptions:172})){
    const cases=vm.runInNewContext(declarations+'\ncases',{process:{argv:['--'+name]}});
    for(const c of cases)old.add(stem(c.text));
    for(const stage of ['before','after'])assert.deepEqual(json(root,stage,name+'.json'),{passed:count,total:count,failures:[]});
    priorControls[name]=count;
  }
  const peer=await rematch.load(process.env.SCOUT_PEER_BASE);
  const archive=peer.concat(require('../../tests/scout-audit100.cjs').samples(process.env.SCOUT_AUDIT_BASE));
  assert.equal(archive.length,11700);
  const manifest=json(prior,'manifest.json'),sample=cases(manifest.seed,peer);
  assert.equal(hash(JSON.stringify(sample)),manifest.hash);
  const previous=[
    [[44204478,221204236],require('../../tests/scout-count-transfer.cjs').generate],
    [[348351007,3622175962],require('../../tests/scout-array-ratio-transfer.cjs').generate],
    [[2605609469,592326175],require('../../tests/scout-metric-format.cjs').generate],
    [[2678298887,2982778727,50314286,4164603913,175417783,2616792839],workplace.generate],
    [[2274299917,2205536633],workplace.releases],
    [[258724995],require('../../tests/scout-cash-transfer.cjs').fixtures]
  ];
  const seeds=[manifest.seed,paired,fresh,workflow,writing,...previous.flatMap(([seeds])=>seeds)];
  assert.equal(new Set(seeds).size,seeds.length);
  const earlier=previous.flatMap(([seeds,make])=>seeds.flatMap(make));
  const training=['train','check','dev'].flatMap(k=>rows(process.env.WORK,'sets',k+'.jsonl'));
  const normalize=q=>stem(q.input.split(/\n(?:choices|options):/i)[0]);
  for(const q of [...archive,...sample,...training,...earlier])old.add(normalize(q));
  const tasks=workplace.generate(workflow),notes=workplace.releases(writing);
  for(const q of [...first,...second,...tasks,...notes]){
    assert(!old.has(normalize(q)),'Repeated input');
    old.add(normalize(q));
  }
  const before=classify(git('show',baseline+':'+files[0])),after=classify(read(files[0]));
  const original=rows(process.env.SCOUT_EXAM_DIR,'rematch.jsonl');
  rematch.score(peer,original);
  const replay=rows(prior,'qwen35-9b-q6','trial.jsonl');
  compare(sample,replay,replay);
  function audit(items,log){
    const changed=new Set();
    items.forEach(({input},i)=>{if(before(input)!==after(input))changed.add(i);});
    const stats={count:items.length,changed:changed.size};
    if(log)for(const mode of modes){
      const attempts=log.filter(r=>r.mode===mode);
      assert.equal(attempts.length,items.length);
      const correct=attempts.filter(r=>r.pass).length;
      stats[mode]={correct,missed:items.length-correct,
        changedCorrect:attempts.filter(r=>r.pass&&changed.has(r.i)).length,
        changedMissed:attempts.filter(r=>!r.pass&&changed.has(r.i)).length};
    }
    return stats;
  }
  return {baseline,paired,fresh,scores,priorControls,
    workflows:summarize(rows(root,'workflows.jsonl'),tasks,workflow),
    releases:summarize(rows(root,'writing.jsonl'),notes,writing),
    reviewAndApprovalIntentOnly:{archive:audit(archive),earlier:audit(earlier),assessment:audit(peer,original),application:audit(sample,replay)}};
}
module.exports={report};
if(require.main===module)report(...process.argv.slice(2)).then(out=>{
  console.log(JSON.stringify(out,null,2));
  if(!out.workflows.perfect||!out.releases.perfect||Object.values(out.reviewAndApprovalIntentOnly).some(v=>v.changed)||
     Object.values(out.scores).some(({total:t})=>t.lost||t.count!==t.after||t.heldOut!==t.count))process.exitCode=1;
}).catch(e=>{console.error(e);process.exitCode=1;});

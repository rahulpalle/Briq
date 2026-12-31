// Offline only. Compare every browser turn, including empty and failed turns.
// Recheck the old calculator routing without inventing new model scores.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const arrays=require('../../tests/scout-array-ratio-transfer.cjs');
const counts=require('../../tests/scout-count-transfer.cjs');
const {exact}=require('./count-report.cjs');
const workplace=require('../../tests/scout-workplace.cjs');
const {summarize}=require('./workplace-report.cjs');
const {cases,compare}=require('./model-trial.cjs');
const rematch=require('../../tests/scout-rematch.cjs');
const hash=s=>createHash('sha256').update(s).digest('hex');
const read=(...parts)=>fs.readFileSync(path.join(...parts),'utf8');
const json=(...parts)=>JSON.parse(read(...parts));
function rows(...parts){
  const lines=read(...parts).split('\n');
  assert.equal(lines.pop(),'','Incomplete log');
  return lines.map(JSON.parse);
}
const modes=['text','voice'];
const git=(...args)=>execFileSync('git',args,{encoding:'utf8'});
function compareBrowser(items,before,after){
  const prior=exact(items,before),current=exact(items,after);
  const previous=new Map(before.map(row=>[row.input,row]));
  const totals={};
  for(const mode of modes){
    const s=totals[mode]={count:items.length,before:0,after:0,gained:0,lost:0,failedBefore:0,failedAfter:0};
    for(const row of after){
      const old=previous.get(row.input);
      const a=old[mode].pass,b=row[mode].pass;
      s.before+=+a;s.after+=+b;s.gained+=+(!a&&b);s.lost+=+(a&&!b);
      s.failedBefore+=+Boolean(old[mode+'Error']||!old[mode].reply);
      s.failedAfter+=+Boolean(row[mode+'Error']||!row[mode].reply);
    }
  }
  return {totals,prior,current,disagreements:after.filter(r=>r.text.reply!==r.voice.reply).length};
}
async function report(root,prior,suite='array-ratio'){
  const metrics=require('../../tests/scout-metric-format.cjs');
  const suites={
    'array-ratio':['6dc6b90',arrays],
    'metric-format':['e3a9bc7',metrics],
    branches:['d491af9',require('../../tests/scout-branch-transfer.cjs')]
  };
  assert(Object.hasOwn(suites,suite));
  const [baseline,{generate}]=suites[suite],extended=suite!=='array-ratio';
  const {seed,workflow,writing}=json(root,'seeds.json');
  const fresh=generate(seed),work=workplace.generate(workflow);
  for(const stage of ['before','after'])
    assert.deepEqual(json(root,stage,'manifest.json'),{seed,hash:hash(JSON.stringify(fresh))});
  const browser=compareBrowser(fresh,rows(root,'before','sample.jsonl'),rows(root,'after','sample.jsonl'));
  const holdout=json(root,'holdout','manifest.json');
  const unseen=generate(holdout.seed);
  assert.equal(hash(JSON.stringify(unseen)),holdout.hash);
  const unseenResults=exact(unseen,rows(root,'holdout','sample.jsonl'));
  const workflows=summarize(rows(root,'workflows.jsonl'),work,workflow);
  const notes=extended?workplace.releases(writing):[];
  const releases=extended?summarize(rows(root,'writing.jsonl'),notes,writing):undefined;
  const peer=await rematch.load(process.env.SCOUT_PEER_BASE);
  const archive=peer.concat(require('../../tests/scout-audit100.cjs').samples(process.env.SCOUT_AUDIT_BASE));
  assert.equal(archive.length,11700);
  const manifest=json(prior,'manifest.json'),sample=cases(manifest.seed,peer);
  assert.equal(hash(JSON.stringify(sample)),manifest.hash);
  const training=['train','check','dev'].flatMap(k=>rows(process.env.WORK,'sets',k+'.jsonl'));
  const countSeeds=[44204478,221204236],arraySeeds=extended?[348351007,3622175962]:[];
  const tasks=[2678298887,2982778727,50314286,4164603913];
  const metricSeeds=[],writingSeeds=[2274299917],controlSeeds=[],controls=[];
  if(extended){
    assert(Number.isInteger(writing)&&writing>=0&&writing<2**32);
    tasks.push(175417783);
  }
  if(suite==='branches'){
    metricSeeds.push(2605609469,592326175);
    tasks.push(2616792839,1017153235);
    writingSeeds.push(2205536633,1154745616);
    controlSeeds.push(3850518682,3539409299);
    const interruptions=require('../../tests/scout-interruption-transfer.cjs');
    for(const priorSeed of controlSeeds)controls.push(...interruptions.generate(priorSeed,controls.map(q=>q.input)));
  }
  const seeds=[...countSeeds,...arraySeeds,...metricSeeds,...tasks,...writingSeeds,...controlSeeds,
    manifest.seed,seed,workflow,holdout.seed,258724995];
  if(extended)seeds.push(writing);
  assert.equal(new Set(seeds).size,seeds.length,'Repeated seed');
  const priorDraws=[...countSeeds.flatMap(counts.generate),...arraySeeds.flatMap(arrays.generate),...metricSeeds.flatMap(metrics.generate)];
  const stem=q=>q.input.toLowerCase().split(/\n(?:choices|options):/i)[0]
    .replace(/[.?] (?:just the answer|reply with the result|number only|return (?:only the number|the percentage)|dollar amount only)\b.*$/,'')
    .replace(/\s+/g,'');
  const extra=[...writingSeeds.flatMap(workplace.releases),...require('../../tests/scout-cash-transfer.cjs').fixtures(258724995),...controls];
  const seen=new Set([...archive,...sample,...training,...priorDraws,...tasks.flatMap(workplace.generate),...extra].map(stem));
  for(const q of [...fresh,...work,...unseen,...notes]){
    assert(!seen.has(stem(q)),'Overlapping prompt');
    seen.add(stem(q));
  }
  const file='src/features/scout/scout-utilities.js';
  const source=read(root,'source.hash').trim();
  assert.equal(source,git('hash-object',file).trim());
  const load=code=>vm.runInNewContext(code+'\nscoutUtilities').answer;
  const before=load(git('show',baseline+':'+file)),after=load(read(file));
  const changed=q=>before(q.input)!==after(q.input);
  const original=rows(process.env.SCOUT_EXAM_DIR,'rematch.jsonl');
  rematch.score(peer,original);
  const records=rows(prior,'qwen35-9b-q6','trial.jsonl');
  compare(sample,records,records); // validates IDs, answer hashes, grades and completeness
  const audit=(items,attempts)=>{
    const differences=new Set();
    items.forEach((q,i)=>{if(changed(q))differences.add(i);});
    const out={};
    for(const mode of modes){
      const turns=attempts.filter(r=>r.mode===mode);
      assert.equal(turns.length,items.length);
      const changedRows=turns.filter(r=>differences.has(r.i));
      out[mode]={previousCorrect:turns.filter(r=>r.pass).length,previousMissed:turns.filter(r=>!r.pass).length,
        changedCorrect:changedRows.filter(r=>r.pass).length,changedMissed:changedRows.filter(r=>!r.pass).length};
    }
    return out;
  };
  return {source,seed,suite,baseline,scope:'Offline browser, no language model, Call starts with the final transcript',
    browser,holdout:{seed:holdout.seed,groups:unseenResults},workflows,releases,
    priorCalculatorOnly:{questions:archive.length,changed:archive.filter(changed).length,
      earlierDraws:{count:priorDraws.length,changed:priorDraws.filter(changed).length},
      assessment:audit(peer,original),earlierSample:audit(sample,records)}};
}
module.exports={compareBrowser,report};
if(require.main===module)report(...process.argv.slice(2)).then(out=>{
  console.log(JSON.stringify(out,null,2));
  if(!out.workflows.perfect||out.releases?.perfect===false||out.priorCalculatorOnly.changed||out.priorCalculatorOnly.earlierDraws.changed||out.browser.disagreements||
    Object.values(out.holdout.groups).some(r=>r.text!==r.count||r.voice!==r.count)||
    Object.values(out.priorCalculatorOnly.earlierSample).some(r=>r.changedCorrect||r.changedMissed)||
    Object.values(out.browser.totals).some(r=>r.lost||r.after!==r.count))process.exitCode=1;
}).catch(e=>{console.error(e);process.exitCode=1;});

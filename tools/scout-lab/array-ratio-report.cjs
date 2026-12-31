// Offline only. Compare every browser turn, including empty and failed turns.
// Recheck the old calculator routing without inventing new model scores.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {createHash}=require('node:crypto');
const assert=require('node:assert/strict');
const {generate}=require('../../tests/scout-array-ratio-transfer.cjs');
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
async function report(root,prior){
  const {seed,workflow}=json(root,'seeds.json');
  const fresh=generate(seed),work=workplace.generate(workflow);
  for(const stage of ['before','after'])
    assert.deepEqual(json(root,stage,'manifest.json'),{seed,hash:hash(JSON.stringify(fresh))});
  const browser=compareBrowser(fresh,rows(root,'before','sample.jsonl'),rows(root,'after','sample.jsonl'));
  const holdout=json(root,'holdout','manifest.json');
  const unseen=generate(holdout.seed);
  assert.equal(hash(JSON.stringify(unseen)),holdout.hash);
  const unseenResults=exact(unseen,rows(root,'holdout','sample.jsonl'));
  const workflows=summarize(rows(root,'workflows.jsonl'),work,workflow);
  const peer=await rematch.load(process.env.SCOUT_PEER_BASE);
  const archive=peer.concat(require('../../tests/scout-audit100.cjs').samples(process.env.SCOUT_AUDIT_BASE));
  assert.equal(archive.length,11700);
  const manifest=json(prior,'manifest.json'),sample=cases(manifest.seed,peer);
  assert.equal(hash(JSON.stringify(sample)),manifest.hash);
  const training=['train','check','dev'].flatMap(k=>rows(process.env.WORK,'sets',k+'.jsonl'));
  const stem=q=>q.input.toLowerCase().split(/\n(?:choices|options):/i)[0].replace(/\s+/g,'');
  const seen=new Set([...archive,...sample,...training,
    ...[44204478,221204236].flatMap(require('../../tests/scout-count-transfer.cjs').generate),
    ...[2678298887,2982778727,50314286,4164603913].flatMap(workplace.generate)].map(stem));
  for(const q of [...fresh,...work,...unseen]){
    assert(!seen.has(stem(q)),'Overlapping prompt');
    seen.add(stem(q));
  }
  const file='src/features/scout/scout-utilities.js';
  const source=read(root,'source.hash').trim();
  assert.equal(source,git('hash-object',file).trim());
  const load=code=>vm.runInNewContext(code+'\nscoutUtilities').answer;
  const before=load(git('show','6dc6b90:'+file)),after=load(read(file));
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
  return {source,seed,scope:'Offline browser, no language model, Call starts with the final transcript',
    browser,holdout:{seed:holdout.seed,groups:unseenResults},workflows,
    priorCalculatorOnly:{questions:archive.length,changed:archive.filter(changed).length,
      assessment:audit(peer,original),earlierSample:audit(sample,records)}};
}
module.exports={compareBrowser,report};
if(require.main===module)report(...process.argv.slice(2)).then(out=>{
  console.log(JSON.stringify(out,null,2));
  if(!out.workflows.perfect||out.priorCalculatorOnly.changed||out.browser.disagreements||
    Object.values(out.holdout.groups).some(r=>r.text!==r.count||r.voice!==r.count)||
    Object.values(out.priorCalculatorOnly.earlierSample).some(r=>r.changedCorrect||r.changedMissed)||
    Object.values(out.browser.totals).some(r=>r.lost||r.after!==r.count))process.exitCode=1;
}).catch(e=>{console.error(e);process.exitCode=1;});

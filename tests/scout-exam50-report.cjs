// Recompute aggregates from individual rows. No silent drops, retries or missing denominators.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const assert=require('node:assert/strict'),make=require('./scout-exam50-cases.cjs');
const root=process.env.SCOUT_EXAM_DIR;
if(!root||process.env.SCOUT_MIX_SEED)throw Error('Set SCOUT_EXAM_DIR and leave the default mix seed.');
const {names:publicNames,first,questions}=require('./scout-exam50-public.cjs');
const {normalize}=require('./scout-public.cjs');
const workNames=make(0).map(v=>v.name);
const names=[...publicNames,...workNames],modes=['text','voice'];
const partial=process.argv.includes('--partial');
assert.equal(new Set(names).size,50);
const records=new Map(names.map(n=>[n,new Map()]));
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const digest=s=>hash(JSON.stringify(s));
const readLines=file=>{
  if(!fs.existsSync(file))return [];
  const text=fs.readFileSync(file,'utf8');
  if(!partial&&text&&!text.endsWith('\n'))throw Error('Truncated '+file);
  return text.split('\n').slice(0,-1).filter(Boolean).map(s=>JSON.parse(s));
};
function record(r){
  assert(modes.includes(r.mode));
  assert(Number.isInteger(r.elapsed)&&r.elapsed>=0);
  assert.equal(typeof r.pass,'boolean');
  assert.match(r.question,/^[0-9a-f]{64}$/);
  const bucket=records.get(r.name);
  const pair=bucket.get(r.i)||{};
  assert(!pair[r.mode],'Duplicate result '+r.name+' '+r.i);
  if(pair.question)assert.equal(r.question,pair.question,'Different inputs between modes');
  pair.question=r.question;
  pair[r.mode]=r;
  bucket.set(r.i,pair);
}
const utilities=require('node:vm').runInNewContext(
  fs.readFileSync(path.join(__dirname,'../src/features/scout/scout-utilities.js'),'utf8')+'\nscoutUtilities');
const baseline={};
async function verifyPublic(){
  for(const name of publicNames){
    const rows=readLines(path.join(root,name+'.jsonl'));
    if(!rows.length)continue;
    const start=first(name),items=await questions(name);
    // Same public questions as the scored rows. An abstention earns zero.
    const seen=new Set(),toolsOnly=baseline[name]={total:0,attempted:0,correct:0};
    for(const r of rows){
      assert.equal(name,r.name);assert(Number.isInteger(r.i)&&r.i>=start&&r.i<start+200);
      const {input,target}=items[r.i];
      if(!seen.has(r.i)){
        seen.add(r.i);
        const answer=utilities.answer(input);
        toolsOnly.total++;
        if(answer!==undefined){
          toolsOnly.attempted++;
          if(normalize(answer)===normalize(target))toolsOnly.correct++;
        }
      }
      assert.equal(r.question,hash(input),'Wrong public input '+name+' '+r.i);
      assert.match(r.answer,/^[0-9a-f]{64}$/);
      assert(target!==undefined&&normalize(target).length>0);
      if(r.statuses.some(s=>s!==200))assert.equal(r.error,'reason-http');
      assert.equal(r.pass,!r.error&&r.answer===hash(normalize(target)),'Wrong grade '+name+' '+r.i);
      record(r);
    }
  }
}
function report(){
  for(let i=0;i<200;i++){
    const expected=make(i);
    assert.deepEqual(expected.map(x=>x.name),workNames);
    for(const mode of modes){
      const file=path.join(root,'workspace',mode+'-'+i+'.json');
      if(!fs.existsSync(file))continue;
      const rows=JSON.parse(fs.readFileSync(file));
      assert.equal(rows.length,36);
      for(const [j,r] of rows.entries()){
        assert.equal(r.i,i);assert.equal(r.mode,mode);assert.equal(r.name,expected[j].name);
        assert.equal(r.question,digest(expected[j].prompt));
        assert.equal(r.pass,r.issues.length===0);
        assert.equal(r.expected,expected[j].expected.length);
        if(r.pass)assert.equal(r.expected,r.added);
        record(r);
      }
    }
  }
  const summary=pairs=>{
    const done=pairs.filter(p=>p.text&&p.voice);
    const row={};
    for(const m of modes){
      const trials=pairs.map(v=>v[m]).filter(Boolean);
      const sorted=trials.map(v=>v.elapsed).sort((a,b)=>a-b);
      const pct=p=>sorted[Math.ceil(p*sorted.length)-1]??null;
      const passed=trials.filter(v=>v.pass).length;
      const errors=trials.filter(v=>v.error).length;
      row[m]={trials:trials.length,passed,errors,otherMisses:trials.length-passed-errors,
        modelRequests:trials.reduce((a,v)=>a+(v.statuses?.length||0),0),
        p50Ms:pct(.5),p95Ms:pct(.95)};
    }
    row.paired={total:done.length,bothPass:done.filter(p=>p.text.pass&&p.voice.pass).length,
      bothMiss:done.filter(p=>!p.text.pass&&!p.voice.pass).length,
      textOnlyPass:done.filter(p=>p.text.pass&&!p.voice.pass).length,
      voiceOnlyPass:done.filter(p=>!p.text.pass&&p.voice.pass).length};
    return row;
  };
  const issues={text:{},voice:{}},keys=new Set();
  const suites=names.map(name=>{
    const pairs=[...records.get(name).values()];
    for(const p of pairs){
      assert(!keys.has(p.question),'Duplicate question '+name);keys.add(p.question);
    }
    const s={name,...summary(pairs)};
    if(publicNames.includes(name)){
      s.differentAnswers=pairs.filter(p=>p.text&&p.voice&&p.text.answer!==p.voice.answer).length;
    }
    for(const mode of modes){
      s[mode].misses=pairs.map(v=>v[mode]).filter(v=>v&&!v.pass).map(v=>v.i).sort((a,b)=>a-b);
      s[mode].errorIds=pairs.map(v=>v[mode]).filter(v=>v?.error).map(v=>v.i).sort((a,b)=>a-b);
      for(const pair of pairs)for(const issue of pair[mode]?.issues||[])issues[mode][issue]=(issues[mode][issue]||0)+1;
    }
    return s;
  });
  const complete=suites.every(s=>s.paired.total===200);
  if(!partial)assert(complete,'Incomplete run. Use --partial to inspect progress.');
  const group=selection=>summary(selection.flatMap(n=>[...records.get(n).values()]));
  const spoken=readLines(path.join(root,'spoken-scores.jsonl'));
  assert.equal(new Set(spoken.map(r=>r.i)).size,spoken.length);
  for(const r of spoken){
    assert(Number.isInteger(r.i)&&r.i>=0&&r.i<200);
    for(const field of ['segmented','textPass','voicePass'])assert.equal(typeof r[field],'boolean');
    assert(!r.voicePass||r.segmented);
  }
  if(!partial&&spoken.length)assert.equal(spoken.length,200,'Incomplete supplemental audio run');
  const replay=path.join(root,'replay.json');
  const result={complete,distinctInputs:keys.size,scope:'Local Qwen plus Scout utilities for public tests, built-in Scout for workspace tests. Voice uses transcripts. Audio is separate.',
    public:group(publicNames),workspace:group(workNames),combined:group(names),issues,
    publicUtilitiesOnly:baseline,
    supplementalAudio:{diagnostic:fs.existsSync(replay)?JSON.parse(fs.readFileSync(replay)).summary:undefined,total:spoken.length,segmented:spoken.filter(v=>v.segmented).length,text:spoken.filter(v=>v.textPass).length,voice:spoken.filter(v=>v.voicePass).length,
      textMisses:spoken.filter(v=>!v.textPass).map(v=>v.i),
      voiceMisses:spoken.filter(v=>!v.voicePass).map(v=>v.i)},suites};
  console.log(JSON.stringify(result,null,2));
  if(!partial&&result.combined.paired.bothPass!==10000)process.exitCode=1;
}
verifyPublic().then(report).catch(error=>{console.error(error);process.exitCode=2;});

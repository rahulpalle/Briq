// Recompute aggregates from individual rows. No silent drops, retries or missing denominators.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const assert=require('node:assert/strict'),make=require('./scout-exam50-cases.cjs');
const root=process.env.SCOUT_EXAM_DIR;
if(!root||process.env.SCOUT_MIX_SEED)throw Error('Set SCOUT_EXAM_DIR and leave the default mix seed.');
const extended=process.argv.includes('--exam80'),count=extended?100:200;
const {names:publicNames,first,questions}=require(extended?'./scout-exam80.cjs':'./scout-exam50-public.cjs');
const practice=extended?require('./scout-exam80-practice.cjs'):null;
const {normalize}=require('./scout-public.cjs');
const workNames=make(0).map(v=>v.name);
const names=[...publicNames,...workNames,...(practice?.names||[])],modes=['text','voice'];
const partial=process.argv.includes('--partial');
assert.equal(new Set(names).size,extended?80:50);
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
      assert.equal(name,r.name);assert(Number.isInteger(r.i)&&r.i>=start&&r.i<start+count);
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
  if(extended)for(const r of readLines(path.join(root,'practice-v2.jsonl'))){
    assert(practice.names.includes(r.name)&&Number.isInteger(r.i)&&r.i>=0&&r.i<count);
    const s=practice.scenario(r.name,r.i);
    assert.equal(r.question,s.question);
    assert.match(r.asOf,/^\d{4}-\d\d-\d\d$/);
    assert.deepEqual(r.issues,practice.grade({...s,asOf:r.asOf},r.reply,r.calls));
    assert.equal(r.pass,!r.error&&!r.issues.length);
    record(r);
  }
  for(let i=0;i<count;i++){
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
      if(extended)s[mode].reloadRetries=pairs.filter(p=>p[mode]?.reloadRetry).length;
      s[mode].misses=pairs.map(v=>v[mode]).filter(v=>v&&!v.pass).map(v=>v.i).sort((a,b)=>a-b);
      s[mode].errorIds=pairs.map(v=>v[mode]).filter(v=>v?.error).map(v=>v.i).sort((a,b)=>a-b);
      for(const pair of pairs)for(const issue of pair[mode]?.issues||[])issues[mode][issue]=(issues[mode][issue]||0)+1;
    }
    return s;
  });
  const complete=suites.every(s=>s.paired.total===count);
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
  // Preserve the original controlled transport run separately, if supplied.
  // It repeated one GitHub page. Never select the better response per case.
  const initial=extended?readLines(path.join(root,'practice.jsonl')):[];
  const firstAttempt={};
  if(initial.length){
    const ids=new Set();
    for(const r of initial){
      const key=r.mode+r.question;
      assert(!ids.has(key)&&modes.includes(r.mode)&&practice.names.includes(r.name));
      assert(r.i>=0&&r.i<count&&practice.scenario(r.name,r.i).question===r.question);
      assert.equal(r.pass,!r.error&&!r.issues.length);
      ids.add(key);
    }
    for(const mode of modes){
      const rows=initial.filter(r=>r.mode===mode);
      if(!partial)assert.equal(rows.length,practice.names.length*count);
      firstAttempt[mode]={trials:rows.length,passed:rows.filter(r=>r.pass).length,
        misses:rows.filter(r=>!r.pass).map(({name,i})=>({name,i}))};
    }
  }
  let fieldSpeech;
  if(extended){
    const clips=readLines(path.join(root,'field-audio.jsonl')),scored=readLines(path.join(root,'field-scores-v2.jsonl'));
    const audio=new Map(clips.map(r=>[r.i,r]));
    assert.equal(audio.size,clips.length);
    assert.equal(new Set(scored.map(r=>r.i)).size,scored.length);
    const bySuite={};
    for(const row of scored){
      assert(Number.isInteger(row.i)&&row.i>=0&&row.i<100);
      const clip=audio.get(row.i),s=practice.fieldQuestion(row.i);
      assert.equal(s.name,row.name);assert.equal(s.question,row.question);
      assert.equal(clip.prompt,s.prompt);assert.equal(row.mode,'voice');
      const issues=practice.grade({...s,asOf:row.asOf},row.reply,row.calls);
      if(['start','end'].some(t=>clip.events.filter(x=>x===t).length!==1))issues.push('segmentation');
      assert.deepEqual(row.issues,issues);
      assert.equal(row.pass,!row.error&&!issues.length);
      const tally=bySuite[row.name]??={passed:0,total:0};
      tally.total++;if(row.pass)tally.passed++;
    }
    if(!partial&&clips.length){assert.equal(scored.length,100);assert.equal(clips.length,100);}
    fieldSpeech={clips:clips.length,scored:scored.length,passed:scored.filter(r=>r.pass).length,
      segmented:scored.filter(r=>!r.issues.includes('segmentation')).length,bySuite,
      misses:scored.filter(r=>!r.pass).map(r=>({i:r.i,issues:r.issues}))};
  }
  // Optional paired regression comparison. Never compare full 200-item
  // percentages with 100-item percentages or assume indices imply matching inputs.
  let comparison;
  if(extended&&process.env.SCOUT_PREVIOUS_EXAM_DIR){
    const prior=process.env.SCOUT_PREVIOUS_EXAM_DIR;
    assert.notEqual(path.resolve(prior),path.resolve(root));
    const matched=[...require('./scout-exam50-public.cjs').names,...workNames];
    assert.equal(matched.length,50);
    const oldRows=new Map(matched.map(n=>[n,new Map()]));
    const index=r=>{
      const key=r.mode+':'+r.i;
      const bucket=oldRows.get(r.name);
      assert(bucket&&!bucket.has(key));assert.equal(typeof r.pass,'boolean');
      bucket.set(key,r);
    };
    for(const n of matched.slice(0,14))readLines(path.join(prior,n+'.jsonl')).forEach(index);
    for(let i=0;i<count;i++)for(const mode of modes)
      JSON.parse(fs.readFileSync(path.join(prior,'workspace',mode+'-'+i+'.json'))).forEach(index);
    comparison=matched.map(name=>{
      const suite={name};
      for(const m of modes){
        const tally=suite[m]={matched:0,previous:0,current:0,gains:0,regressions:0};
        for(const pair of records.get(name).values()){
          const row=pair[m];if(!row)continue;
          const old=oldRows.get(name).get(m+':'+row.i);
          assert.equal(old?.question,row.question,'Different comparison case '+name);
          tally.matched++;tally.previous+=Number(old.pass);tally.current+=Number(row.pass);
          if(old.pass!==row.pass)tally[row.pass?'gains':'regressions']++;
        }
        if(!partial)assert.equal(tally.matched,count);
      }
      return suite;
    });
  }
  const replay=path.join(root,'replay.json');
  const result={complete,distinctInputs:keys.size,scope:'Local Qwen plus Scout utilities for public tests, built-in Scout for workspace tests. Voice uses transcripts. Audio is separate.',
    public:group(publicNames),workspace:group(workNames),combined:group(names),issues,
    ...(extended?{comparison,fieldSpeech,initialPractice:firstAttempt,practice:group(practice.names),scope:'Local Qwen and Scout utilities on 30 public samples, built-in actions on 36 workspace scenarios and 14 controlled service tests. Voice uses transcripts. Speech replay is separate.'}:{}),
    publicUtilitiesOnly:baseline,
    supplementalAudio:{diagnostic:fs.existsSync(replay)?JSON.parse(fs.readFileSync(replay)).summary:undefined,total:spoken.length,segmented:spoken.filter(v=>v.segmented).length,text:spoken.filter(v=>v.textPass).length,voice:spoken.filter(v=>v.voicePass).length,
      textMisses:spoken.filter(v=>!v.textPass).map(v=>v.i),
      voiceMisses:spoken.filter(v=>!v.voicePass).map(v=>v.i)},suites};
  console.log(JSON.stringify(result,null,2));
  if(!partial&&result.combined.paired.bothPass!==names.length*count)process.exitCode=1;
}
verifyPublic().then(report).catch(error=>{console.error(error);process.exitCode=2;});

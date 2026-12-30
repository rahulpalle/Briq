// Reconstruct scores from independent targets, reject partial or duplicated runs,
// and pair old/new trials by mode, index and input hash before computing changes.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {questions,first,hash}=require('./scout-exam80.cjs');
const {normalize}=require('./scout-public.cjs');
const {inputs}=require('./scout-reliability.cjs');
const {grade,fieldQuestion}=require('./scout-exam80-practice.cjs');
const root=process.env.SCOUT_EXAM_DIR,previous=process.env.SCOUT_PREVIOUS_EXAM_DIR;
const modes=['text','voice'];
const families=['gsm8k','date_understanding','object_counting','multistep_arithmetic_two','word_sorting','boolean_expressions','cruxeval'];
function rows(name,n,key=r=>r.i,dir=root){
  const records=fs.readFileSync(path.join(dir,name+'.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(records.length,n,name+' incomplete');
  const map=new Map(records.map(r=>[key(r),r]));
  assert.equal(map.size,n,name+' duplicated');
  return map;
}
function paired(trials){
  const result={cases:trials.length};
  for(const mode of modes){
    const list=trials.map(t=>t[mode]);
    const times=list.map(r=>r.elapsed??r.ms).sort((a,b)=>a-b);
    assert(times.every(t=>Number.isFinite(t)&&t>=0));
    result[mode]={passed:list.filter(r=>r.pass).length,
      medianMs:times[Math.ceil(times.length*.5)-1],p95Ms:times[Math.ceil(times.length*.95)-1],
      misses:list.filter(r=>!r.pass).map(r=>r.i),errors:list.filter(r=>r.error).map(r=>r.i)};
  }
  result.both=trials.filter(t=>t.text.pass&&t.voice.pass).length;
  result.differentAnswers=trials.filter(t=>t.text.answer!==t.voice.answer).length;
  return result;
}
async function exam(){
  const groups={};
  for(const name of families){
    const start=first(name),items=(await questions(name)).slice(start,start+100);
    assert.equal(new Set(items.map(x=>x.input)).size,100);
    function verify(dir){
      const records=rows(name,200,r=>r.mode+r.i,dir);
      return items.map(({input,target},j)=>Object.fromEntries(modes.map(mode=>{
        const r=records.get(mode+(start+j));
        assert.equal(r.name,name);
        assert.equal(r.question,hash(input));
        const pass=!r.error && r.statuses.every(s=>s===200) && r.answer===hash(normalize(target));
        assert.equal(pass,r.pass);
        return [mode,r];
      })));
    }
    const before=verify(previous),after=verify(root);
    const changes={};
    for(const mode of modes){
      const flips=expected=>after.flatMap((t,j)=>t[mode].pass===expected&&before[j][mode].pass!==expected?[t[mode].i]:[]);
      changes[mode]={recovered:flips(true),regressed:flips(false)};
    }
    groups[name]={before:paired(before),after:paired(after),changes};
  }
  // Compare the Python result with the unmodified reference, preserving case
  // and internal whitespace in strings. This is a separate repeat, not a retry.
  const literal=rows('literal/cruxeval',200,r=>r.mode+r.i);
  const code=await questions('cruxeval');
  groups.cruxeval.strict=paired(code.slice(0,100).map(({input,target},i)=>Object.fromEntries(modes.map(mode=>{
    const r=literal.get(mode+i);
    assert.equal(r.question,hash(input));
    assert.match(r.literalAnswer,/^[a-f0-9]{64}$/);
    return [mode,{...r,answer:r.literalAnswer,pass:!r.error && r.statuses.every(s=>s===200) && r.literalAnswer===hash(target.trim())}];
  }))));
  return groups;
}
function controls(){
  const results=rows('reliability',2*inputs.length,r=>[r.group,r.i,r.mode].join('/'));
  const groups={};
  for(const {i,group,prompt,target} of inputs){
    (groups[group]??=[]).push(Object.fromEntries(modes.map(mode=>{
      const r=results.get([group,i,mode].join('/'));
      assert.equal(r.prompt,prompt);assert.equal(r.target,target);
      assert.equal(r.pass,r.answer?.trim()===target);
      return [mode,r];
    })));
  }
  return Object.fromEntries(Object.entries(groups).map(([k,list])=>[k,paired(list)]));
}
function capture(file,holdout){
  const r=JSON.parse(fs.readFileSync(path.join(root,file+'.json'),'utf8'));
  assert.equal(r.holdout,holdout);
  const summary={};
  for(const key of ['listening','playback']){
    const {_silence_:quiet,...speech}=r.rows[key];
    const sum=field=>Object.values(speech).reduce((n,g)=>n+g[field],0);
    assert.equal(sum('total'),holdout?2586:1896);
    assert.equal(quiet.total,holdout?200:208);
    summary[key]={speech:{passed:sum('passed'),total:sum('total')},stop:speech.stop,quiet};
  }
  return summary;
}
function audio(){
  const commands=rows('words',458,r=>r.id);
  const byWord={};
  for(const r of commands.values()){
    const s=byWord[r.label]??={total:0,heard:0,correct:0,falseStop:0};
    s.total++;if(r.heard)s.heard++;
    if(r.actual===r.label)s.correct++;
    else if(r.actual==='stop')s.falseStop++;
  }
  assert.equal(byWord.stop.total,242);
  assert.equal(Object.keys(byWord).length,10);
  const recordings=rows('field-audio',100),business=rows('replay/field-scores-v2',100);
  const field={total:100,passed:0,clarified:[],suggestedRetry:[],misses:[],callsOnMiss:0};
  for(let i=0;i<100;i++){
    const s=fieldQuestion(i),clip=recordings.get(i),r=business.get(i);
    assert.equal(s.question,r.question);
    assert.equal(s.prompt,clip.prompt);assert.equal(r.mode,'voice');
    const valid=['start','end'].every(t=>clip.events.filter(e=>e===t).length===1);
    const pass=valid&&!r.error&&!grade({...s,asOf:r.asOf},r.reply,r.calls).length;
    assert.equal(pass,r.pass);
    if(pass)field.passed++;
    else{
      field.misses.push(i);field.callsOnMiss+=r.calls.length;
      if(r.reply.includes('Did you mean'))field.clarified.push(i);
      if(r.reply.includes('Try saying'))field.suggestedRetry.push(i);
    }
  }
  const math=rows('spoken-scores',200),clips=rows('audio',200);
  const arithmetic={total:200,text:0,voice:0,misses:[]};
  for(let i=0;i<200;i++){
    const r=math.get(i),clip=clips.get(i);
    assert.equal(r.segmented,['start','end'].every(t=>clip.events.filter(e=>e===t).length===1));
    if(r.textPass)arithmetic.text++;
    if(r.voicePass)arithmetic.voice++;else arithmetic.misses.push(i);
  }
  return {byWord,field,arithmetic};
}
async function report(){
  assert(root && previous && path.resolve(root)!==path.resolve(previous));
  const data={public:await exam(),controlled:controls(),capture:{
    development:{before:capture('pre-dev',false),after:capture('development',false)},
    evaluation:{before:capture('pre-audio',true),after:capture('audio-held',true)}
  },audio:audio()};
  console.log(JSON.stringify(data,null,2));
}
report().catch(e=>{console.error(e);process.exitCode=1;});

// Assemble a standalone chart from local results. No model calls.
const {readFileSync,writeFileSync}=require('node:fs');
const path=require('node:path'),assert=require('node:assert/strict');
const {load,score,validate}=require('../../tests/scout-rematch.cjs');
const {profile}=require('../scout-local.mjs');
const read=file=>readFileSync(file,'utf8');
const json=file=>JSON.parse(read(file));
const lines=file=>read(file).trim().split('\n').map(s=>JSON.parse(s));
function audioResults(dir){
  const file=name=>path.join(dir,name);
  const out=[];
  for(const [key,name] of [['interruptions','Interruption handling'],['conversation','Conversation routing'],['exam','Voice controls']]){
    const {passed,total,failures}=json(file(key+'.txt'));
    assert.equal(passed+failures.length,total);
    assert.equal(total,{interruptions:172,conversation:63,exam:38}[key]);
    out.push({name,passed,total});
  }
  for(const [key,label] of [['clean','Clean'],['noisy','With room noise']]){
    const {holdout,room,rows}=json(file(key+'.json'));
    assert(holdout && room===(key==='noisy'));
    const group=rows.playback;
    const speech=Object.entries(group).filter(([k])=>k!=='_silence_');
    const sum=k=>speech.reduce((n,[,r])=>n+r[k],0);
    assert.equal(sum('total'),2586);
    assert.equal(group.stop.total,242);
    assert.equal(group._silence_.total,200);
    out.push({name:label+' · Speech captured during playback',passed:sum('passed'),total:sum('total')},
      {name:label+' · “Stop” captured',passed:group.stop.passed,total:group.stop.total},
      {name:label+' · Background ignored',passed:group._silence_.passed,total:group._silence_.total});
  }
  const words=lines(file('words.jsonl'));
  assert.equal(words.length,458);
  assert.equal(new Set(words.map(r=>r.id)).size,458);
  for(const r of words)assert.equal(r.correct,r.label===r.actual);
  const stop=words.filter(r=>r.label==='stop');
  assert.equal(stop.length,242);
  for(const [name,arr] of [['Exact word recognition · 10 commands',words],['“Stop” transcribed correctly',stop]])
    out.push({name,passed:arr.filter(r=>r.correct).length,total:arr.length});
  return out;
}
async function reasoningResults(dir,base,only){
  const {questions,first}=require('../../tests/scout-exam80.cjs');
  const prior=require('../../docs/scout-reliability-results.json').public;
  const summaries=[];
  for(const [name,{after}] of Object.entries(prior)){
    if(only && name!==only)continue;
    const tests=await questions(name);
    const old=new Map(lines(path.join(base,name+'.jsonl')).map(r=>[r.mode+r.i,r]));
    const rows=lines(path.join(dir,name+'.jsonl'));
    const start=first(name);
    assert.equal(old.size,200);
    assert.equal(rows.length,200);
    const seen=new Set();
    const entry={name,total:100};
    for(const r of rows){
      const key=r.mode+r.i;
      assert(!seen.has(key)&&old.has(key));
      seen.add(key);
      assert.equal(r.name,name);
      assert(Number.isInteger(r.i)&&r.i>=start&&r.i<start+100);
      assert.equal(old.get(key).question,r.question);
      validate(r,tests[r.i]);
    }
    for(const mode of ['text','voice']){
      const turns=rows.filter(r=>r.mode===mode);
      entry[mode]={before:after[mode].passed,correct:turns.filter(r=>r.pass).length,
        errors:turns.filter(r=>r.error).length,misses:turns.filter(r=>!r.pass).map(r=>r.i).sort((a,b)=>a-b)};
    }
    summaries.push(entry);
  }
  return summaries;
}
async function main(){
  const {SCOUT_EXAM_DIR:root,SCOUT_PEER_BASE:base,SCOUT_AUDIO_RESULTS:voice}=process.env;
  assert(root && base && voice);
  const report=score(await load(base),lines(path.join(root,'rematch.jsonl')));
  report.profile=profile;
  report.audio=audioResults(voice);
  if(process.env.SCOUT_FOCUSED){
    report.repair=json(process.env.SCOUT_FOCUSED);
    const {indices,perMode,after,before,fullTablesWithMatchingChoice}=report.repair;
    assert.equal(new Set(indices).size,perMode);
    for(const m of ['text','voice']){
      const earlier=indices.filter(i=>report.subjects[i%17][m].bits[Math.floor(i/17)]==='1');
      assert.equal(earlier.length,before[m].correct);
      assert(after[m].correct+after[m].errors+fullTablesWithMatchingChoice[m]<=perMode);
    }
  }
  if(process.env.SCOUT_RETEST_DIR){
    const extra=process.env.SCOUT_RETEST_DIR;
    const subjects=json(path.join(extra,'subjects.json'));
    for(const kind of ['text','voice']){
      assert.equal(subjects.uniqueQuestions.perMode,230);
      assert.equal(subjects.breadth.perMode,190);
      const counts=Object.values(subjects.subjects);
      assert.equal(counts.length,21);
      assert.equal(counts.reduce((sum,r)=>sum+r[kind],0),subjects.uniqueQuestions[kind]);
    }
    const {uniqueQuestions,breadth,subjects:earlier}=require('../../docs/scout-subject-results.json').finalReplay;
    report.retest={reasoning:await reasoningResults(path.join(extra,'reliable'),base),subjects,prior:{uniqueQuestions,breadth,subjects:earlier}};
    if(process.env.SCOUT_PYTHON_REPLAY){
      const [replay]=await reasoningResults(process.env.SCOUT_PYTHON_REPLAY,base,'cruxeval');
      const first=report.retest.reasoning.find(r=>r.name==='cruxeval');
      for(const m of ['text','voice'])replay[m].before=first[m].correct;
      report.retest.pythonReplay=replay;
    }
    if(process.env.SCOUT_MATH_REPLAY){
      const dir=process.env.SCOUT_MATH_REPLAY;
      const [replay]=await reasoningResults(dir,base,'gsm8k');
      const first=report.retest.reasoning.find(r=>r.name==='gsm8k');
      const small=json(path.join(dir,'public.json'));
      assert.equal(small.start,180);
      assert.equal(small.model,'local');
      assert(small.localReasoning);
      for(const m of ['text','voice']){
        const rows=small.rows.filter(r=>r.mode===m&&r.name==='gsm8k');
        assert.equal(rows.length,1);
        const [r]=rows;
        assert.equal(r.total,20);
        assert.equal(r.passed,20-new Set(r.misses).size);
        assert(r.misses.every(i=>Number.isInteger(i)&&i>=180&&i<200));
        replay[m].before=first[m].correct;
        replay[m].smallerSample={total:20,before:subjects.subjects.gsm8k[m],correct:r.passed,misses:r.misses};
      }
      report.retest.mathReplay=replay;
    }
  }
  report.goals={
    above80Both:report.rank.text.over80&&report.rank.voice.over80,
    clearTopFiveBoth:report.rank.text.clearTopFive&&report.rank.voice.clearTopFive,
    allMatchedCorrect:report.pairs.both===report.count,
    allAudioCorrect:report.audio.every(r=>r.passed===r.total),
    allRepairCorrect:report.repair?['text','voice'].every(m=>report.repair.after[m].correct===report.repair.perMode):null,
    allMathReplayCorrect:report.retest?.mathReplay?['text','voice'].every(m=>
      report.retest.mathReplay[m].correct===100&&report.retest.mathReplay[m].smallerSample.correct===20):null,
    allRetestsCorrect:report.retest?report.retest.subjects.pass &&
      ['text','voice'].every(m=>report.retest.pythonReplay?.[m].correct===100)&&report.retest.reasoning.every(
      r=>r.text.correct===r.total&&r.voice.correct===r.total):null
  };
  if(process.argv[2]==='--check' && !Object.values(report.goals).every(v=>v===true))process.exitCode=1;
  const template=read(path.join(__dirname,'rematch.html'));
  const data=JSON.stringify(report).replaceAll('<','\\u003c');
  assert.equal(template.split('__DATA__').length,2);
  if(process.argv[2]==='--write'){
    writeFileSync('docs/scout-rematch.json',JSON.stringify(report,null,2)+'\n');
    writeFileSync('docs/scout-rematch.html',template.replace('__DATA__',()=>data));
  }
  console.log(JSON.stringify({rank:report.rank,pairs:report.pairs,goals:report.goals}));
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={audioResults,reasoningResults};

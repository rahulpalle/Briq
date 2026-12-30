// Independent diagnostic. The qualifying exam, its old results and its
// prerequisite remain unchanged. Each block exercises every subject once.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {hash,examples}=require('./scout-exam100.cjs');
const spec=require('./scout-exam100-sources.json');
const root=process.env.SCOUT_EXAM_DIR;
const name='audit100';
const modes=['text','voice'];

function samples(directory){
  const tasks=Object.keys(spec);
  assert.equal(tasks.length,100);
  const seen=new Set(),inputs=[];
  for(const subject of tasks){
    const raw=fs.readFileSync(path.join(directory,'next',subject+'.json'));
    assert.equal(hash(raw),spec[subject].sha256,'Source changed '+subject);
    const selected=examples(subject,JSON.parse(raw));
    assert.equal(selected.length,100);
    assert.equal(hash(JSON.stringify(selected)),spec[subject].selection);
    selected.forEach(({input,target},i)=>{
      assert(!seen.has(input));seen.add(input);
      // Rotate the first subject and the first mode between rounds.
      const j=(tasks.indexOf(subject)+i)%tasks.length;
      inputs[i*tasks.length+j]={subject,index:i,input,target};
    });
  }
  assert.equal(seen.size,10000);
  return inputs;
}

function grade(inputs,records,normalize){
  const stats=()=>({pairs:0,text:0,voice:0,both:0,disagree:0,errors:0,misses:[]});
  const totals=stats(),subjects=Object.fromEntries(Object.keys(spec).map(s=>[s,stats()]));
  const matched=new Map(),durations={text:[],voice:[]};
  for(const record of records){
    const {i,mode,pass,statuses,answer,error,elapsed}=record;
    assert(record.name===name && modes.includes(mode) && Number.isInteger(i) && i>=0 && i<inputs.length);
    assert(Array.isArray(statuses)&&Number.isFinite(elapsed)&&elapsed>=0);
    assert.equal(record.question,hash(inputs[i].input));
    assert.match(answer,/^[0-9a-f]{64}$/);
    const failed=!!error || statuses.some(code=>code!==200);
    assert.equal(pass,!failed && answer===hash(normalize(inputs[i].target)));
    const pair=matched.get(i)||{};
    assert(!pair[mode],'Duplicate attempt');
    pair[mode]={pass,answer,failed,elapsed};
    matched.set(i,pair);
  }
  for(const [i,{text,voice}] of matched){
    if(!text || !voice)continue;
    const {subject,index}=inputs[i];
    durations.text.push(text.elapsed);durations.voice.push(voice.elapsed);
    for(const s of [subjects[subject],totals]){
      s.pairs++;
      s.text+=Number(text.pass);s.voice+=Number(voice.pass);
      s.both+=Number(text.pass&&voice.pass);
      s.disagree+=Number(text.answer!==voice.answer);
      s.errors+=Number(text.failed)+Number(voice.failed);
      if(s!==totals && (!text.pass||!voice.pass))s.misses.push(index);
    }
  }
  delete totals.misses;
  for(const s of Object.values(subjects))s.misses.sort((a,b)=>a-b);
  const latency={};
  for(const mode of modes){
    const sorted=durations[mode].sort((a,b)=>a-b);
    const at=p=>sorted[Math.ceil(sorted.length*p)-1]??null;
    latency[mode]={median:at(.5),p95:at(.95)};
  }
  return {diagnostic:true,complete:totals.pairs===inputs.length,plannedPairs:inputs.length,
    recorded:records.length,unpaired:records.length-2*totals.pairs,totals,latency,subjects};
}

// Coverage of the standalone utilities. A deferral means the model would
// have to answer. Never substitute these results for a paired browser turn.
function utilityCoverage(inputs,answer){
  const stats=()=>({total:0,correct:0,wrong:0,deferred:0});
  const totals=stats(),subjects={};
  for(const {input,target,subject} of inputs){
    const value=answer(input);
    const outcome=value===undefined?'deferred':value===target?'correct':'wrong';
    const counts=subjects[subject]??=stats();
    for(const s of [totals,counts]){
      s.total++;
      s[outcome]++;
    }
  }
  return {scope:'Standalone utilities only',totals,subjects};
}

async function main(){
  assert(root && !process.env.SCOUT_EXAM_PREFLIGHT && !process.env.SCOUT_PILOT && !process.env.SCOUT_MIX_SEED);
  const report=process.argv[2]==='--report';
  const utilities=process.argv[2]==='--utilities';
  assert.equal(process.argv.length,report||utilities?3:2);
  const inputs=samples(root);
  if(utilities){
    const file=path.join(__dirname,'../src/features/scout/scout-utilities.js');
    const tools=require('node:vm').runInNewContext(fs.readFileSync(file,'utf8')+'\nscoutUtilities');
    return console.log(JSON.stringify(utilityCoverage(inputs,tools.answer),null,2));
  }
  const {normalize}=require('./scout-public.cjs');
  const file=path.join(root,name+'.jsonl');
  function verify(){
    const raw=fs.existsSync(file)?fs.readFileSync(file,'utf8'):'';
    assert(!raw || raw.endsWith('\n'),'Truncated record, inspect before resuming');
    return grade(inputs,raw.trim().split('\n').filter(Boolean).map(JSON.parse),normalize);
  }
  if(report)return console.log(JSON.stringify(verify(),null,2));
  assert(process.env.SCOUT_LOCAL_REASONING_KEY&&process.env.SCOUT_LOCAL_REASONING_PORT);
  const {suite}=require('./scout-exam50-public.cjs');
  if(!verify().complete)await suite(name,{start:0,count:inputs.length,source:async()=>inputs});
  const score=verify();
  assert(score.complete);
  fs.writeFileSync(path.join(root,'diagnostic-results.json'),JSON.stringify(score,null,2)+'\n');
  console.log('Diagnostic complete',score.totals);
}
module.exports={samples,grade,utilityCoverage};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=2;});

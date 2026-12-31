const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {generate,quotas,hash}=require('./cases.cjs');
const {cases}=require('./workspace.cjs');
const {models}=require('./pilot.cjs');
const read=file=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null;
const lines=file=>fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)):[];
function index(rows){
  const map=new Map();
  for(const r of rows){
    assert(!map.has(r.id)&&/^[a-f0-9]{64}$/.test(r.id),'Missing or duplicate question ID');
    assert(typeof r.pass==='boolean'&&(!r.pass||(!r.error&&!r.blank&&!r.issues?.length)),'Invalid outcome');
    map.set(r.id,r);
  }
  return map;
}
function score(rows){
  const times=rows.map(r=>r.elapsed).filter(Number.isFinite).sort((a,b)=>a-b);
  const q=n=>times.length?Math.round(100*times[Math.ceil(times.length*n)-1])/100:null;
  return {passed:rows.filter(r=>r.pass).length,n:rows.length,blank:rows.filter(r=>r.blank).length,
    errors:rows.filter(r=>r.error).length,median:q(.5),p95:q(.95)};
}
function compare(before,after){
  const a=index(before),b=index(after);
  assert.equal(a.size,b.size,'Different sample sizes');
  let gained=0,lost=0;
  for(const [id,row] of a){
    const r=b.get(id);
    assert(r && row.category===r.category && row.subject===r.subject,'Nonmatching cases');
    if(row.pass&&!r.pass)lost++;
    if(!row.pass&&r.pass)gained++;
  }
  return {gained,lost};
}
function pilot(dir,includeLocal=true){
  const sample=read(path.join(dir,'pilot.json'));
  if(!sample)return null;
  const rows=sample.rows,inputs=new Map(rows.map(r=>[r.id,r]));
  assert.equal(inputs.size,rows.length);
  const all=fs.readdirSync(dir).filter(f=>/^(gateway|scout|candidate|remaining|run-\d+)\.jsonl$/.test(f))
    .flatMap(f=>lines(path.join(dir,f)));
  const byModel={};
  const labels=[...(includeLocal?['chat','call-transcript']:[]),...models,'scout-chat','scout-call','scout-meeting'];
  for(const row of all){
    assert(labels.includes(row.model) && inputs.has(row.id) && row.subject===inputs.get(row.id).subject);
    if(!row.error&&models.includes(row.model))assert.equal(row.model,row.actual,'Unexpected provider model');
    if(!row.error&&row.provider)assert.equal(row.provider,row.actual,'Unexpected Scout candidate model');
  }
  for(const label of labels){
    const entries=all.filter(r=>r.model===label),map=index(entries);
    const subjects=Object.fromEntries([...new Set(rows.map(r=>r.subject))].map(subject=>[subject,score(entries.filter(r=>r.subject===subject))]));
    byModel[label]={...score(entries),subjects,complete:map.size===rows.length,
      cost:entries.length&&entries.every(r=>Number.isFinite(r.costUSD))?entries.reduce((n,r)=>n+r.costUSD,0):null};
  }
  const matched=labels.every(label=>byModel[label].complete);
  const comparisons=[];
  if(matched){
    for(const model of labels.slice(-3))for(const rival of models){
      const these=all.filter(r=>r.model===model),other=all.filter(r=>r.model===rival);
      const {gained,lost}=compare(other,these);
      comparisons.push({model,rival,gained,lost,tied:rows.length-gained-lost});
    }
  }
  return {matched,byModel,comparisons,expected:rows.length,manifest:hash(rows),
    misses:all.filter(r=>!r.pass).map(({id,subject,model,error})=>({id,subject,model,error:error||'wrong or format'}))};
}
function workplacePilot(dir,transfer){
  const root=path.join(dir,'p3'),manifest=read(path.join(root,'pilot.json'));
  if(!manifest)return;
  const ids=new Set(manifest.rows.map(r=>r.id));
  assert.equal(ids.size,manifest.rows.length);
  const rows=fs.readdirSync(root).filter(f=>/^run-\d+\.jsonl$/.test(f)).flatMap(f=>lines(path.join(root,f)));
  for(const r of rows){
    assert(ids.has(r.id)&&models.includes(r.model)&&manifest.rows.find(q=>q.id===r.id).subject===r.subject);
    if(!r.error)assert.equal(r.actual,r.model);
  }
  for(const row of manifest.rows){
    const matches=transfer.filter(t=>t.id===row.original);
    assert.equal(matches.length,3);
    for(const r of matches)rows.push({...r,model:r.mode,id:row.id,subject:row.subject});
  }
  const byModel={};
  for(const model of ['chat','call-transcript','meeting calculator',...models]){
    const selected=rows.filter(r=>r.model===model);
    index(selected);
    byModel[model]={...score(selected),complete:selected.length===manifest.rows.length};
  }
  return {byModel,expected:ids.size,matched:Object.values(byModel).every(r=>r.complete),
    misses:rows.filter(r=>!r.pass).map(({id,model,subject,error})=>({id,model,subject,error:error||'incorrect or format'}))};
}
// A model can take the portable prompts directly. Browser, speech and access
// fixtures have no equivalent raw completion, so they never enter this table.
function portableComparison(dir,seed,current){
  const root=path.join(dir,'full-text'),manifest=read(path.join(root,'pilot.json'));
  if(!manifest)return null;
  assert.equal(manifest.seed,seed,'Portable tasks must have the same seed');
  const tasks=generate(seed).filter(t=>t.kind==='question');
  const raw=new Map(manifest.rows.map(r=>[r.original,r]));
  assert.equal(tasks.length,5250);
  assert.equal(raw.size,tasks.length);
  assert.equal(raw.size,manifest.rows.length);
  const byId=new Map();
  for(const task of tasks){
    const record=raw.get(task.id);
    assert(record && record.subject===task.category && record.input===task.input &&
      record.target===task.expected && record.family===task.name &&
      record.id===require('node:crypto').createHash('sha256').update(task.input).digest('hex'));
    byId.set(record.id,record);
  }
  assert.equal(byId.size,tasks.length);
  const results=fs.readdirSync(root).filter(f=>/^run-\d+\.jsonl$/.test(f)).flatMap(f=>lines(path.join(root,f)));
  for(const r of results){
    assert(models.includes(r.model) && byId.get(r.id)?.subject===r.subject);
    if(!r.error)assert.equal(r.model,r.actual);
  }
  const local=current.filter(r=>raw.has(r.id)).map(r=>({...r,subject:r.category}));
  const summary=rows=>{
    index(rows);
    const subjects=Object.fromEntries([...new Set(tasks.map(t=>t.category))]
      .map(name=>[name,score(rows.filter(r=>r.subject===name))]));
    return {...score(rows),subjects};
  };
  const byModel=Object.fromEntries(models.map(model=>[model,summary(results.filter(r=>r.model===model))]));
  return {local:summary(local),expected:tasks.length,byModel,
    matched:local.length===tasks.length && models.every(m=>byModel[m].n===tasks.length)};
}
function speechSummary(rows){
  index(rows);
  const eligible=rows.filter(r=>typeof r.recognized==='boolean');
  return {asrRows:rows.length,words:eligible.length,correct:eligible.filter(r=>r.recognized).length,
    stops:eligible.filter(r=>r.name==='stop'&&r.recognized).length,stopCount:eligible.filter(r=>r.name==='stop').length,
    falseStops:rows.filter(r=>r.falseStop).length,nonStops:rows.filter(r=>r.name!=='stop').length,
    errors:rows.filter(r=>r.asrError).length};
}
function heldOut(dir,prefix='held'){
  const before=lines(path.join(dir,prefix+'-base.jsonl')),after=lines(path.join(dir,prefix+'-adapter.jsonl'));
  if(before.length!==100||after.length!==100)return null;
  let gained=0,lost=0;
  for(const [i,r] of after.entries()){
    const b=before[i];
    assert(b.index===i && r.index===i && b.seed===r.seed && b.group===r.group);
    assert(typeof r.passed==='boolean' && typeof b.passed==='boolean');
    if(r.passed&&!b.passed)gained++;
    if(b.passed&&!r.passed)lost++;
  }
  return {before:before.filter(r=>r.passed).length,after:after.filter(r=>r.passed).length,
    gained,lost,eligible:lost===0&&gained>0};
}
function build(dir,seed,version,voice){
  const base=lines(path.join(dir,'b0.jsonl')),current=lines(path.join(dir,version+'.jsonl'));
  const mic=lines(path.join(dir,voice+'.jsonl'));
  const inputs=generate(seed);
  const manifest=new Map(inputs.map(r=>[r.id,r.category]));
  for(const r of [...current,...base])assert.equal(manifest.get(r.id),r.category);
  index(current);index(base);index(mic);
  const work=cases(seed),paired=[],raw=[];
  for(const {i,items} of work){
    const modes=['text','voice'].map(mode=>read(path.join(dir,'work',mode+'-'+i+'.json')));
    if(modes.some(m=>!m))continue;
    modes.forEach((a,n)=>{
      assert.equal(a.length,items.length);
      a.forEach((r,j)=>{
        assert.equal(r.id,hash(items[j].prompt));
        assert.equal(r.category,items[j].category);
        assert.equal(r.mode,n?'call-transcript':'chat');
      });
      raw.push(...a);
    });
    modes[0].forEach((a,j)=>{
      const b=modes[1][j];
      paired.push({...a,mode:'paired workspace',pass:a.pass&&b.pass,
        elapsed:Math.max(a.elapsed,b.elapsed),issues:[...a.issues,...b.issues],mismatch:a.pass!==b.pass});
    });
  }
  for(const r of mic)assert(r.category==='voice'&&r.mode==='capture');
  const all=[...current,...mic,...paired];
  const outcomes=all.map(({id,category,name,pass,mode,issues})=>({id,category,name,pass,mode,issues}));
  index(all);
  const categories=Object.entries(quotas).map(([category,quota])=>{
    const selected=all.filter(r=>r.category===category);
    assert(selected.length<=quota && selected.every(r=>!r.pass||!r.issues?.length));
    return {category,quota,...score(selected),modes:[...new Set(selected.map(r=>r.mode))]};
  });
  assert.equal(categories.reduce((n,r)=>n+r.n,0),all.length);
  const complete=categories.every(r=>r.n===r.quota);
  const sample=lines(path.join(dir,'transfer.jsonl'));
  if(sample.length){
    const known=new Set(['chat','call-transcript','meeting calculator']);
    for(const r of sample)assert(known.has(r.mode)&&!manifest.has(r.id),'Overlapping or invalid transfer sample');
    if(sample.length>=300){
      assert.equal(sample.length,300);
      const paths=[...known].map(mode=>sample.filter(r=>r.mode===mode));
      compare(paths[0],paths[1]);compare(paths[0],paths[2]);
    }
  }
  const first=read(path.join(dir,'p1','pilot.json')),second=read(path.join(dir,'p2','pilot.json'));
  if(first && second){
    const used=new Set(first.rows.map(r=>r.id));
    assert(!second.rows.some(r=>used.has(r.id)),'Overlapping public pilot and follow-up');
  }
  const groups=(list,keys)=>keys.map(mode=>{const s=list.filter(r=>r.mode===mode);index(s);return {mode,...score(s)};});
  const training=read(path.join(dir,'trained.json')),original=read(path.join(dir,'base.json'));
  const development=training&&original?{before:original.filter(r=>r.passed).length,after:training.filter(r=>r.passed).length,
    total:training.length,gained:training.filter((r,i)=>r.passed&&!original[i].passed).length,lost:original.filter((r,i)=>r.passed&&!training[i].passed).length}:null;
  const asr=lines(path.join(dir,'audio-base.jsonl'));
  const decoded=lines(path.join(dir,voice==='capture'?'decoded.jsonl':voice+'-decoded.jsonl'));
  const rejected=lines(path.join(dir,'rejected-audio.jsonl'));
  const clips=index(mic);
  for(const row of [...asr,...decoded,...rejected])if(clips.size){
    const clip=clips.get(row.id);
    assert(clip && row.name===clip.name,'Audio selection changed');
  }
  for(const row of decoded)assert.equal(row.pass,clips.get(row.id)?.pass,'Transcription input does not match capture');
  const recognition=row=>({...row,pass:row.recognized,issues:[]});
  const pairedWords=asr.length===1000&&decoded.length===1000?
    compare(asr.filter(r=>typeof r.recognized==='boolean').map(recognition),decoded.filter(r=>typeof r.recognized==='boolean').map(recognition)):null;
  const p3=workplacePilot(dir,sample);
  const outcome=read(path.join(dir,'evidence.json'));
  return {seed,version,voice,at:new Date().toISOString(),complete,total:all.length,expected:10000,
    manifest:hash(all.map(r=>[r.id,r.category])),categories,development,
    components:{...score(current),baseline:score(base),...(base.length&&base.length===current.length?compare(base,current):{})},
    workspace:groups(raw,['chat','call-transcript']),mismatches:paired.filter(r=>r.mismatch).length,
    transfer:groups(sample,['chat','call-transcript','meeting calculator']),
    speech:{captured:score(mic),...speechSummary(asr),after:speechSummary(decoded),pairedWords,rejected:speechSummary(rejected)},
    workplacePilot:p3,portable:portableComparison(dir,seed,current),evidence:outcome,
    pilot:pilot(path.join(dir,'p1')),holdout:pilot(path.join(dir,'p2'),false),adapter:heldOut(dir),second:heldOut(dir,'second'),
    third:heldOut(dir,'third'),misses:all.filter(r=>!r.pass).map(({id,category,name,mode,issues})=>({id,category,name,mode,issues})),
    // A small public QA pilot does not cover twelve categories, and the
    // component checks have no raw model counterpart.
    competitiveClaim:false,outcomes};
}
function report(dir,seed,version,voice){
  const data=build(dir,seed,version,voice);
  const json=JSON.stringify(data,(key,value)=>key==='outcomes'?undefined:value);
  if(data.complete){
    const out=path.join(dir,version+'-'+voice+'-checks.jsonl');
    const text=data.outcomes.map(r=>JSON.stringify(r)+'\n').join('');
    if(!fs.existsSync(out))fs.writeFileSync(out,text,{flag:'wx',mode:0o600});
    else assert.equal(fs.readFileSync(out,'utf8')===text,true,'Use a fresh version label. A scored outcome changed.');
  }
  const html=fs.readFileSync(path.join(__dirname,'dashboard.html'),'utf8').replace('/*DATA*/null',()=>json.replaceAll('<','\\u003c'));
  for(const [file,value] of [['report.json',json],['index.html',html]]){
    fs.writeFileSync(path.join(dir,file+'.tmp'),value,{mode:0o600});
    fs.renameSync(path.join(dir,file+'.tmp'),path.join(dir,file));
  }
  console.log(data.total,'cases accounted for, complete:',data.complete,'misses:',data.misses.length);
  return data.complete;
}
module.exports={build,score,index,compare,pilot,report};
if(require.main===module){
  const [, ,dir,seed,version='v1',voice='capture']=process.argv;
  if(!report(dir,Number(seed),version,voice))process.exitCode=2;
}

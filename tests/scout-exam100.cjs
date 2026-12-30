// Prepare new questions without sending them to Scout. The scoring path first
// regrades the original raw records, rather than trusting a "passed" flag.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const {spawnSync}=require('node:child_process');
const hash=data=>createHash('sha256').update(data).digest('hex');

function examples(name,data){
  const mmlu=name.startsWith('mmlu-');
  const source=mmlu?data:data.examples;
  const prefix=mmlu?'':(data.task_prefix||data.description||'').trim();
  const seen=new Set(), items=[];
  for(const row of source){
    let options,correct,question;
    if(mmlu){
      if(row.split!=='test')continue;
      question=row.input.text;
      options=row.references.map(ref=>ref.output.text);
      correct=row.references.map((r,i)=>r.tags.includes('correct')?i:-1).filter(i=>i>=0);
    }else{
      if(typeof row.input!=='string'||!row.target_scores)continue;
      const scores=row.target_scores;
      if(!Object.values(scores).every(s=>s===0||s===1))continue;
      options=Object.keys(scores);
      correct=options.map((key,i)=>scores[key]===1?i:-1).filter(i=>i>=0);
      question=[prefix,((data.example_input_prefix||'')+row.input+(data.example_output_prefix||'')).trim()].filter(Boolean).join('\n');
    }
    if(!question.trim()||options.length<2||options.length>20||correct.length!==1)continue;
    const clean=options.map(v=>v.replace(/\s+/g,' ').trim());
    if(clean.some(v=>!v)||new Set(clean).size!==clean.length)continue;
    // The order of numeric keys in a JSON map can reveal position. Assign a
    // stable independent order without looking at correctness.
    const order=clean.map((v,i)=>({i,v,rank:hash(question+'\0'+v)})).sort((a,b)=>a.rank.localeCompare(b.rank));
    const label=i=>'('+String.fromCharCode(65+i)+')';
    const input=question+'\nOptions:\n'+order.map(({v},i)=>label(i)+' '+v).join('\n');
    if(input.length>3900||seen.has(input))continue;
    seen.add(input);
    items.push({input,target:label(order.findIndex(o=>o.i===correct[0]))});
    if(items.length===100)break;
  }
  return items;
}

function originalPass(dir){
  if(!dir)throw Error('Set SCOUT_GATE_DIR to the raw 80-suite record directory.');
  const grade=spawnSync(process.execPath,[path.join(__dirname,'scout-exam50-report.cjs'),'--exam80'],{
    encoding:'utf8',env:{...process.env,SCOUT_EXAM_DIR:dir},maxBuffer:4*1024*1024});
  if(grade.error||![0,1].includes(grade.status))throw grade.error||Error(grade.stderr||'Original grading failed');
  const result=JSON.parse(grade.stdout);
  assert.equal(result.complete,true);
  assert.equal(result.suites.length,80);
  assert.equal(result.distinctInputs,8000);
  const failed=result.suites.filter(s=>s.paired.bothPass!==100);
  if(grade.status===1||failed.length){
    console.error('Original exam has '+failed.length+' incomplete or failing suites. '+result.combined.paired.bothPass+'/8000 passed both ways. No new trials started.');
    return false;
  }
  return true;
}

async function main(){
  const preflight=process.argv[2]==='--preflight';
  if(process.argv.length!==(preflight?3:2))throw Error('Expected --preflight or no arguments.');
  if(!preflight&&!originalPass(process.env.SCOUT_GATE_DIR)){process.exitCode=1;return;}
  const dir=process.env.SCOUT_EXAM_DIR;
  if(!dir||process.env.SCOUT_EXAM_PREFLIGHT||process.env.SCOUT_PILOT||process.env.SCOUT_MIX_SEED)throw Error('Use a fresh SCOUT_EXAM_DIR and default settings.');
  if(process.env.SCOUT_GATE_DIR)assert.notEqual(path.resolve(dir),path.resolve(process.env.SCOUT_GATE_DIR));
  const spec=require('./scout-exam100-sources.json');
  assert.equal(Object.keys(spec).length,100);
  const tasks=new Map(), seen=new Set(),cache=path.join(dir,'next');
  fs.mkdirSync(cache,{recursive:true});
  for(const [name,entry] of Object.entries(spec)){
    assert(/^(bb|mmlu)-[a-z0-9_]+$/.test(name));
    assert(entry.url.startsWith('https://raw.githubusercontent.com/google/BIG-bench/')||
      entry.url.startsWith('https://storage.googleapis.com/crfm-helm-public/mmlu/benchmark_output/'));
    const file=path.join(cache,name+'.json');
    let raw;
    if(fs.existsSync(file)) raw=fs.readFileSync(file);
    else {
      const response=await fetch(entry.url,{redirect:'error',signal:AbortSignal.timeout(45000)});
      if(!response.ok)throw Error(name+' HTTP '+response.status);
      raw=Buffer.from(await response.arrayBuffer());
      if(raw[0]===31&&raw[1]===139)raw=require('node:zlib').gunzipSync(raw);
    }
    assert.equal(hash(raw),entry.sha256,'Dataset changed for '+name);
    if(!fs.existsSync(file))fs.writeFileSync(file,raw);
    const rows=examples(name,JSON.parse(raw));
    assert.equal(rows.length,100,name);
    assert.equal(hash(JSON.stringify(rows)),entry.selection,'Selection changed for '+name);
    for(const row of rows){
      assert(!seen.has(row.input),'Repeated prompt in '+name);
      seen.add(row.input);
    }
    tasks.set(name,rows);
  }
  console.log(tasks.size+' suites, '+seen.size+' distinct prompts validated. No inference in preparation.');
  if(preflight)return;
  if(!process.env.SCOUT_LOCAL_REASONING_KEY||!process.env.SCOUT_LOCAL_REASONING_PORT)throw Error('Start the loopback model first.');
  const {suite}=require('./scout-exam50-public.cjs');
  const {normalize}=require('./scout-public.cjs');
  const results=[];
  for(const [name,items] of tasks){
    await suite(name,{count:100,start:0,source:async()=>items});
    const raw=fs.readFileSync(path.join(dir,name+'.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    const score={name,text:0,voice:0,errors:0},ids=new Set();
    for(const r of raw){
      assert(r.name===name&&['text','voice'].includes(r.mode)&&Number.isInteger(r.i)&&r.i>=0&&r.i<100);
      assert(!ids.has(r.mode+r.i));ids.add(r.mode+r.i);
      assert.equal(r.question,hash(items[r.i].input));
      const error=Boolean(r.error)||r.statuses.some(s=>s!==200);
      score.errors+=Number(error);
      const pass=!error&&hash(normalize(items[r.i].target))===r.answer;
      assert.equal(pass,r.pass);
      score[r.mode]+=Number(pass);
    }
    assert.equal(ids.size,200);
    results.push(score);
  }
  fs.writeFileSync(path.join(dir,'scores100.json'),JSON.stringify(results,null,2)+'\n');
  if(results.some(s=>s.text!==100||s.voice!==100))process.exitCode=1;
}
module.exports={examples,hash};
if(require.main===module)main().catch(error=>{console.error(error);process.exitCode=2;});

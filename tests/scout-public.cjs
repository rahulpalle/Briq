// Exact answer checks. Questions go to the application, targets stay in this process.
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const bench=require('./scout-benchmark-model.cjs');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const cache=process.env.SCOUT_BENCH_DATA||path.join(require('node:os').tmpdir(),'bq-public');
const hashes={
  boolean_expressions:'ea6c754ec005e2d3f2d085d349a740f593b5764f32ea4638ffed4cfc0061b12a',
  multistep_arithmetic_two:'c9d5a6433c9b78256422a15c78463949c8bec8d85607aa28b52d7234ad4a8595',
  word_sorting:'2a6132d2c99f00d0d2eb1113ac6b4a918bd969d863c48749210d969713db8d43',
  object_counting:'8acef14dbbdd40d2326ef7755750b6b5fe919fef06276af1bab3f1c297f022ff',
  date_understanding:'0148d4ac5fca05b2f82373e5fef7208e15363b9c6079493034d77b3dab496bf5',
  gsm8k:'3730d312f6e3440559ace48831e51066acaca737f6eabec99bccb9e4b3c39d14'
};
async function load(name){
  const gsm=name==='gsm8k',file=path.join(cache,name+(gsm?'.jsonl':'.json'));
  const url='https://raw.githubusercontent.com/'+(gsm?'openai/grade-school-math/master/grade_school_math/data/test.jsonl':
    'suzgunmirac/BIG-Bench-Hard/main/bbh/'+name+'.json');
  const raw=fs.existsSync(file)?fs.readFileSync(file):Buffer.from(await (await fetch(url)).arrayBuffer());
  if(crypto.createHash('sha256').update(raw).digest('hex')!==hashes[name])throw Error('Unexpected dataset version: '+name);
  if(!fs.existsSync(file)){fs.mkdirSync(cache,{recursive:true});fs.writeFileSync(file,raw);}
  return gsm?raw.toString().trim().split('\n').map(line=>{
    const {question,answer}=JSON.parse(line);
    return {input:question,target:answer.split('#### ').at(-1).replaceAll(',','')};
  }):JSON.parse(raw).examples;
}
const normalize=value=>String(value).trim().replace(/\s+/g,' ').toLowerCase();
async function assess(open){
  if(bench.model!=='local'&&!process.argv.includes('--allow-provider'))throw Error('Use --allow-provider for paid calls');
  const flag=name=>process.argv.find(v=>v.startsWith('--'+name+'='))?.split('=')[1];
  const start=Number(flag('start')??(process.argv.includes('--holdout')?50:0));
  const workers=Number(flag('workers')||1),count=Number(flag('count')??50);
  if(!Number.isInteger(count)||count<1||count>100)throw Error('Invalid sample size');
  if(!Number.isInteger(start)||start<0||!Number.isInteger(workers)||workers<1||workers>6||
     (workers>1 && bench.model!=='local'))throw Error('Invalid sample or worker count');
  const names=flag('tasks')?.split(',')||Object.keys(hashes);
  if(new Set(names).size!==names.length || !names.every(name=>Object.hasOwn(hashes,name)))throw Error('Unknown dataset');
  const data=await Promise.all(names.map(async name=>[name,await load(name)]));
  if(data.some(([,items])=>start+count>items.length))throw Error('Not enough questions at that offset');
  const rows=[];
  if(!open){
    const source=fs.readFileSync(path.join(__dirname,'../src/features/scout/scout-utilities.js'),'utf8');
    const utilities=require('node:vm').runInNewContext(source+'\nscoutUtilities');
    for(const [name,items] of data){
      const misses=[];
      let answered=0;
      for(let i=start;i<start+count;i++){
        const {input,target}=items[i];
        const result=utilities.answer(input);
        if(result!==undefined)answered++;
        if(normalize(result)!==normalize(target))misses.push(i);
      }
      rows.push({name,mode:'utilities only',total:count,passed:count-misses.length,answered,misses});
    }
    console.log(JSON.stringify({start,rows},null,2));
    return;
  }
  for(const voice of [false,true]){
    for(const [name,items] of data){
      const row={mode:voice?'voice':'text',name,total:count,passed:0,misses:[],times:[],calls:0};
      let next=start;
      await Promise.all(Array.from({length:Math.min(workers,count)},async()=>{
        await open(async p=>{
          while(next<start+count){
            const i=next++;
            const {input,target}=items[i];
            bench.reset();
            const t=Date.now(),reply=await turn(p,input,voice);
            row.times.push(Date.now()-t);
            row.calls+=bench.measurement().providerCalls;
            if(normalize(reply)===normalize(target))row.passed++;
            else row.misses.push(i);
          }
        });
      }));
      row.misses.sort((a,b)=>a-b);
      row.times.sort((a,b)=>a-b);
      row.p50ms=row.times[Math.ceil(count*.5)-1];row.p95ms=row.times[Math.ceil(count*.95)-1];delete row.times;
      rows.push(row);
      console.error(row.mode,name,row.passed+'/'+row.total);
    }
  }
  console.log(JSON.stringify({model:bench.model,localReasoning:!!process.env.SCOUT_LOCAL_REASONING_PORT,start,rows},null,2));
}
module.exports={load,normalize};
if(require.main===module)(process.argv.includes('--utilities')?assess():browserTest(assess)).catch(e=>{console.error(e);process.exitCode=1;});

// Validate the trained update against unmodified Q6 using identical prompts
// and an identical single-letter grammar. No test split is read by this file.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {hash}=require('../../tests/scout-exam100.cjs');
const {SCOUT_LOCAL_REASONING_PORT:port,SCOUT_LOCAL_REASONING_KEY:key,SCOUT_CHOICE_ACTIVE}=process.env;
async function answer(input,adapted){
  const res=await fetch('http://127.0.0.1:'+port+'/v1/chat/completions',{
    method:'POST',signal:AbortSignal.timeout(75000),redirect:'error',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
    body:JSON.stringify({messages:[
      {role:'system',content:'Choose the single best answer. Return only its letter.'},
      {role:'user',content:input.trim()}],
      grammar:'root ::= [ABCD]',temperature:0,max_tokens:12,stream:false,
      ...(adapted?{lora:[{id:0,scale:1}]}:{})})
  });
  assert.equal(res.status,200);
  const data=await res.json();
  const response=data.choices[0];
  assert.equal(response.finish_reason,'stop');
  assert.match(response.message.content,/^[A-D]$/);
  return response.message.content.charCodeAt(0)-65;
}
async function main(){
  assert(port && key && SCOUT_CHOICE_ACTIVE==='1');
  const dir=process.argv[2];
  const manifest=JSON.parse(fs.readFileSync(path.join(dir,'manifest.json')));
  const report={};
  for(const split of ['check','dev']){
    const raw=fs.readFileSync(path.join(dir,split+'.jsonl'));
    assert.equal(hash(raw),manifest.splits[split].sha256);
    const rows=raw.toString().trim().split('\n').map(JSON.parse);
    const stats=report[split]={count:rows.length,base:0,candidate:0,gained:0,lost:0,changed:0};
    for(let i=0;i<rows.length;i+=4){
      const batch=rows.slice(i,i+4);
      const predict=choice=>Promise.all(batch.map(r=>answer(r.input,choice)));
      const first=await predict(false),second=await predict(true);
      for(const [j,r] of batch.entries()){
        const prior=first[j]===r.y,after=second[j]===r.y;
        stats.base+=Number(prior);
        stats.candidate+=Number(after);
        stats.gained+=Number(!prior && after);
        stats.lost+=Number(prior && !after);
        stats.changed+=Number(first[j]!==second[j]);
      }
      if(i%20===0)console.log(new Date().toISOString(),split,i+batch.length);
    }
    console.log(split,JSON.stringify(stats));
  }
  report.keep=Object.values(report).every(r=>r.candidate>r.base);
  console.log(JSON.stringify(report));
}
main().catch(e=>{console.error(e);process.exitCode=1});

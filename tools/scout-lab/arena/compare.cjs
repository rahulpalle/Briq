const assert=require('node:assert/strict'),fs=require('node:fs');
const {quotas}=require('./cases.cjs');
const {index,score,compare}=require('./report.cjs');

function check(before,after){
  for(const rows of [before,after]){
    assert.equal(index(rows).size,10000,'Both input files must contain all 10,000 cases.');
    for(const [k,n] of Object.entries(quotas))assert.equal(rows.filter(r=>r.category===k).length,n);
  }
  const ref=index(before);
  for(const r of after){
    const previous=ref.get(r.id);
    assert(previous && r.mode===previous.mode && r.name===previous.name && r.category===previous.category,
      'The fixtures, task type or execution path changed. Run a matched comparison.');
  }
  const changes=Object.keys(quotas).map(category=>{
    const a=before.filter(r=>r.category===category),b=after.filter(r=>r.category===category);
    return {category,before:score(a).passed,after:score(b).passed,total:a.length,...compare(a,b)};
  });
  const lost=after.filter(r=>!r.pass&&ref.get(r.id).pass).map(r=>r.id);
  return {changes,lost,passed:after.every(r=>r.pass)};
}
if(require.main===module){
  const read=f=>fs.readFileSync(f,'utf8').trim().split('\n').map(l=>JSON.parse(l));
  const result=check(read(process.argv[2]),read(process.argv[3]));
  console.log(JSON.stringify(result,null,2));
  if(!result.passed)process.exitCode=1;
}
module.exports={check};

// Read-only validation of the archived workplace results. An unfinished run
// can never look like a perfect smaller suite.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {generate,releases}=require('../../tests/scout-workplace.cjs');
function summarize(rows,items,seed){
  assert.equal(rows.length,2*items.length);
  const tasks=new Map(items.map(r=>[r.id,r.group]));
  assert.equal(tasks.size,items.length);
  const totals={},seen=new Set();
  for(const {id,channel,group,pass,persisted,seed:used} of rows){
    assert(['text','voice'].includes(channel));
    assert(tasks.has(id)&&tasks.get(id)===group);
    assert.equal(typeof pass,'boolean');
    assert.equal(typeof persisted,'boolean');
    assert(!pass||persisted);
    assert.equal(used,seed);
    assert(!seen.has(channel+id),'Duplicate attempt');
    seen.add(channel+id);
    const stat=totals[group]??={count:0,text:0,voice:0};
    if(channel==='text')stat.count++;
    stat[channel]+=Number(pass);
  }
  return {seed,totals,perfect:rows.every(r=>r.pass)};
}
function report(dir){
  const read=name=>fs.readFileSync(path.join(dir,name),'utf8');
  const {tasks,peers}=JSON.parse(read('wb.json'));
  assert.equal(tasks.length,10);
  assert.equal(Object.keys(peers).length,24);
  const out={peers};
  for(const name of ['baseline','after','fresh','writing']){
    const lines=read(name+'.jsonl').split('\n');
    assert.equal(lines.pop(),'');
    const rows=lines.map(JSON.parse);
    const seed=rows[0].seed;
    const random=name==='fresh'||name==='writing';
    if(random)assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
    else assert.equal(seed,null);
    const cases=name==='fresh'?generate(seed):name==='writing'?releases(seed):tasks;
    out[name]=summarize(rows,cases,seed);
  }
  return out;
}
module.exports={summarize,report};
if(require.main===module){
  const result=report(process.argv[2]);
  console.log(JSON.stringify(result,null,2));
  if(!['after','fresh','writing'].every(key=>result[key].perfect))process.exitCode=1;
}

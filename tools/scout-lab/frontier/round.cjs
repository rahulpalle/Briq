// Run a new diagnostic locally. No outside services, training, activation or publishing.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomInt}=require('node:crypto');
const {generate,areas,digest}=require('./bank.cjs'),{variation}=require('./challenge.cjs');
const {index,count}=require('./report.cjs');
const modes=['chat','call-transcript','meeting'];
function fresh(previous,draw=()=>randomInt(2**32)){
  const seen=new Set(previous.flatMap(({rows})=>rows.map(r=>{
    assert.equal(digest(r.input),r.id);
    return r.id;
  })));
  const batches=[];
  for(const build of [generate,variation]){
    let bank;
    for(let attempt=0;attempt<512;attempt++){
      const seed=draw(),rows=build(seed);
      if(rows.some(t=>seen.has(t.id))||new Set(rows.map(t=>t.id)).size!==rows.length)continue;
      rows.forEach(t=>seen.add(t.id));
      bank={seed,rows};break;
    }
    assert(bank,'No disjoint set available. Add new question families.');
    batches.push(bank);
  }
  return batches;
}
function summarize(rows,attempts){
  const outcomes=index(attempts,rows,modes);
  const results=modes.map(mode=>{
    const status=rows.map(r=>outcomes.get(r.id+'/'+mode)||'missing');
    return {mode,...count(status)};
  });
  const misses=rows.flatMap((r,j)=>{
    const routes=modes.filter(mode=>outcomes.get(r.id+'/'+mode)!=='pass');
    return routes.length?[{item:j+1,id:r.id,skill:areas[r.i][1],routes}]:[];
  });
  return {scope:'Synthetic skill checks only',results,misses,passed:!misses.length};
}
async function main(dir,earlier){
  assert(dir&&process.env.SCOUT_LOCAL_PROFILE,'Start through tools/scout-local.mjs with a new output directory');
  const batches=fresh(earlier.map(file=>JSON.parse(fs.readFileSync(file))));
  fs.mkdirSync(dir,{mode:0o700});
  const save=(name,data)=>fs.writeFileSync(path.join(dir,name),JSON.stringify(data,null,2)+'\n',{flag:'wx',mode:0o600});
  const rows=batches.flatMap(t=>t.rows);
  save('prompts.json',{seeds:batches.map(t=>t.seed),rows});
  const file=path.join(dir,'attempts.jsonl');
  await require('./run.cjs').run(path.join(dir,'prompts.json'),file);
  const stats=summarize(rows,fs.readFileSync(file,'utf8').trim().split('\n').map(s=>JSON.parse(s)));
  save('summary.json',stats);console.table(stats.results);
  if(!stats.passed)process.exitCode=2;
}
if(require.main===module)main(process.argv[2],process.argv.slice(3)).catch(e=>{console.error(e.message);process.exitCode=1});
module.exports={fresh,summarize};

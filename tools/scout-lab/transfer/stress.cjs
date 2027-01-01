// Count a prompt with the same input and fixture only once, across all seeds.
// These checks exercise application logic; they never call an inference server.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomInt}=require('node:crypto');
const {run}=require('../arena/local.cjs');
const {generate}=require('../arena/cases.cjs');

async function stress(dir,rounds=16,replay){
  assert(Number.isInteger(rounds)&&rounds>=1&&rounds<=100);
  fs.mkdirSync(dir,{mode:0o700});
  const seeds=replay?JSON.parse(fs.readFileSync(replay,'utf8')):Array.from({length:rounds},()=>randomInt(2**32));
  assert(Array.isArray(seeds)&&seeds.length===rounds&&new Set(seeds).size===rounds);
  assert(seeds.every(seed=>Number.isInteger(seed)&&seed>=0&&seed<2**32));
  const save=(name,content)=>fs.writeFileSync(path.join(dir,name+'.json'),JSON.stringify(content,null,2),{flag:'wx',mode:0o600});
  save('seeds',seeds);
  const seen=new Map(),categories={},skills={},errors=[];
  let attempts=0,passed=0;
  for(const seed of seeds){
    const dest=path.join(dir,seed+'.jsonl');
    await run(dest,seed);
    const rows=fs.readFileSync(dest,'utf8').trim().split('\n').map(JSON.parse);
    const bank=generate(seed);
    assert.equal(rows.length,bank.length);
    for(const [i,row] of rows.entries()){
      const item=bank[i];
      assert.equal(item.id,row.id);
      attempts++;
      if(seen.has(row.id)){
        assert.deepEqual(seen.get(row.id),[item.expected,row.pass],'Conflicting duplicate');
        continue;
      }
      seen.set(row.id,[item.expected,row.pass]);
      for(const stat of [categories[row.category]??={n:0,pass:0},skills[row.name]??={n:0,pass:0}]){
        stat.n++;
        if(row.pass)stat.pass++;
      }
      if(row.pass)passed++;
      else errors.push({seed,i,id:row.id,issues:row.issues});
    }
    console.log('Unique',seen.size,'Passed',passed);
  }
  save('summary',{attempts,unique:seen.size,passed,failures:errors.length,categories,skills,errors});
}
if(require.main===module)stress(process.argv[2],Number(process.argv[3]||16),process.argv[4]).catch(e=>{console.error(e);process.exitCode=1});
module.exports={stress};

// Build a replay set from error flags only. No generated answers in model inputs.
const {generate}=require('./bank.cjs');
const assert=require('node:assert/strict'),path=require('node:path'),fs=require('node:fs');
function failed(read){
  const seen=new Set(),rows=[];
  for(const [bank,log] of [['dev','recheck'],['blind','blind'],['transfer','transfer']]){
    const {seed,rows:original}=JSON.parse(read(bank+'.json'));
    assert.deepEqual(original,generate(seed));
    const attempts=read(log+'.jsonl').trim().split('\n').map(s=>JSON.parse(s));
    assert.equal(attempts.length,57);
    for(const {i,id,pass} of attempts){
      assert.equal(original[i].id,id);
      if(!pass&&!seen.has(id)){rows.push(original[i]);seen.add(id);}
    }
  }
  return rows;
}
if(require.main===module){
  const root=process.argv[2];
  const rows=failed(name=>fs.readFileSync(path.join(root,name),'utf8'));
  fs.writeFileSync(path.join(root,'replay.json'),JSON.stringify({rows}),{flag:'wx',mode:0o600});
  console.log(rows.length);
}
module.exports={failed};

// One model lifetime. Run each bank independently with clean browser storage.
// Keep original failures, including a recognizer returning an empty string.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {run}=require('../frontier/run.cjs');
const {generate}=require('../frontier/bank.cjs');
const {variation}=require('../frontier/challenge.cjs');

async function main(root,banks){
  const seen=new Set();
  for(const name of banks){
    assert(/^[a-z]+$/.test(name));
    const bank=path.join(root,name+'.json'),{rows,seed}=JSON.parse(fs.readFileSync(bank));
    if(name==='fresh'||name==='reworded'){
      assert.deepEqual(rows,(name==='fresh'?generate:variation)(seed));
      for(const {id} of rows){assert(!seen.has(id));seen.add(id);}
    }
    console.log('Starting',name,rows.length);
    process.env.SCOUT_REVIEW_FILE=path.join(root,name+'-review.jsonl');
    const log=path.join(root,name+'.jsonl');
    await run(bank,log);
    const results=fs.readFileSync(log,'utf8').trim().split('\n').map(JSON.parse);
    assert.equal(results.length,rows.length*3);
    for(const mode of ['chat','call-transcript','meeting']){
      const matched=results.filter(r=>r.mode===mode);
      assert.equal(matched.length,rows.length);
      console.log(name,mode,matched.filter(r=>r.pass).length,'of',rows.length);
    }
  }
}
main(process.argv[2],process.argv.slice(3)).catch(e=>{console.error(e);process.exitCode=1;});

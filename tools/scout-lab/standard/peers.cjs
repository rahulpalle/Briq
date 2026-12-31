// Only generated, non-sensitive prompts go to external providers. No retries or tools.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {models}=require('../arena/pilot.cjs');
const {generate,digest,grade}=require('../frontier/bank.cjs');
async function run(root,limit,floor){
  assert(limit<=.235 && floor>=1.01);
  const {seed,rows}=JSON.parse(fs.readFileSync(path.join(root,'fresh.json')));
  assert.deepEqual(rows,generate(seed));
  assert(rows.every(r=>Buffer.byteLength(r.input)<550));
  const client=await require('../frontier/gateway.cjs').gateway(limit,floor);
  const file=path.join(root,'peers.jsonl'),seen=new Set();
  let prior=0;
  if(fs.existsSync(file))for(const line of fs.readFileSync(file,'utf8').split('\n').filter(Boolean)){
    const r=JSON.parse(line);
    assert(rows[r.i]?.id===r.id&&models.includes(r.model)&&!seen.has(r.id+r.model));
    assert(Number.isFinite(r.cost)&&r.cost>=0);
    prior+=r.cost;
    seen.add(r.id+r.model);
  }
  assert(prior+limit<=.235);
  const fd=fs.openSync(file,'a',0o600);
  try{
    for(const {i,id,input,target} of rows)for(const model of models){
      if(seen.has(id+model))continue;
      if(!await client.availableDirect(model,input))return;
      const rec={i,id,mode:model,model,pass:false};
      try{
        const answer=await client.answer(rec,input);
        rec.answer=digest(answer||'');
        if(rec.finish!=='stop'||!answer?.trim())rec.error='incomplete';
        else rec.pass=grade(answer,target);
      }catch(e){
        rec.error=e.name==='TimeoutError'?'timeout':'request failed';
        return;
      }finally{
        fs.writeSync(fd,JSON.stringify(rec)+'\n');
        console.log(i,model,rec.error||rec.pass);
      }
    }
  }finally{fs.closeSync(fd);await client.summary();}
}
if(require.main===module)run(process.argv[2],+process.argv[3],+process.argv[4]).catch(e=>{console.error(e.name);process.exitCode=1});

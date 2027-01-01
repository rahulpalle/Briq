// One attempt per identical synthetic input per model. Only send regenerated
// prompts. Never send targets, app state, user data, or a custom prompt file.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {models}=require('../arena/pilot.cjs');
const {gateway}=require('./gateway.cjs');
const {digest,grade,generate}=require('./bank.cjs');
const {variation}=require('./challenge.cjs');
const {fresh}=require('./round.cjs');
function prepare(dir,previous){
  const [plain,alternate]=fresh(previous);
  const rows=[...alternate.rows,...plain.rows];
  fs.mkdirSync(dir,{mode:0o700});
  fs.writeFileSync(path.join(dir,'prompts.json'),JSON.stringify({seeds:[plain.seed,alternate.seed],rows}),{flag:'wx',mode:0o600});
}
async function compare(dir,limit,reserve,resume=false){
  assert(Number.isFinite(limit)&&limit>0&&Number.isFinite(reserve)&&reserve>=0);
  const {seeds,seed,rows}=JSON.parse(fs.readFileSync(path.join(dir,'prompts.json')));
  assert.deepEqual(rows,seeds?[...variation(seeds[1]),...generate(seeds[0])]:require('./depth.cjs').depth(seed));
  assert(rows.every(r=>Buffer.byteLength(r.input)<550));
  const file=path.join(dir,'peers.jsonl'),seen=new Set();
  if(resume){
    for(const line of fs.readFileSync(file,'utf8').trim().split('\n')){
      const rec=JSON.parse(line),key=rec.id+'/'+rec.model;
      assert(rows.some(row=>row.id===rec.id&&row.i===rec.i)&&models.includes(rec.model)&&!seen.has(key));
      seen.add(key);
    }
  }
  const fd=fs.openSync(file,resume?'a':'wx',0o600);
  const client=await gateway(limit,reserve);
  try{
    for(const {id,i,input,target} of rows)for(const model of models){
      if(seen.has(id+'/'+model))continue;
      if(!await client.availableDirect(model,input,true))return;
      const rec={id,i,model,mode:model,pass:false};
      try{
        const answer=await client.answer(rec,input);
        rec.answer=digest(answer||'');
        if(rec.finish!=='stop'||!answer?.trim())rec.error='incomplete';
        else rec.pass=grade(answer,target);
      }catch(error){
        rec.error=error.name==='TimeoutError'?'timeout':'request failed';
        process.exitCode=1;
        return;
      }finally{
        fs.writeSync(fd,JSON.stringify(rec)+'\n');
        console.log(i,model,rec.error||'recorded');
      }
    }
  }finally{fs.closeSync(fd);await client.summary();}
}
if(require.main===module){
  const [cmd,dir,...args]=process.argv.slice(2);
  if(cmd==='prepare')prepare(dir,args.map(name=>JSON.parse(fs.readFileSync(name))));
  else if(cmd==='compare'||cmd==='resume')compare(dir,+args[0],+args[1],cmd==='resume').catch(e=>{console.error(e.name);process.exitCode=1;});
  else throw Error('Specify prepare or compare.');
}
module.exports={prepare};

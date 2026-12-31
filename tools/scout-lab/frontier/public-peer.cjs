// Submit only the pinned public-history questions. Never forward keys or transcripts.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {models}=require('../arena/pilot.cjs'),{digest,grade}=require('./bank.cjs');
async function run(root,limit,floor){
  const bank=fs.readFileSync(path.join(root,'public.json'));
  assert.equal(digest(bank),'2bca8c66b5ac0eb8cab3abe82541d7db1640081e8c8880a1a092714abf8b9737');
  const client=await require('./gateway.cjs').gateway(limit,floor);
  const file=path.join(root,'public-peer.jsonl'),seen=new Set();
  const rows=JSON.parse(bank).rows.filter(r=>r.i===7);
  const modes=['chat','call','meeting',...models];
  // Resume missing pairs only. Failed or truncated attempts stay in the denominator.
  if(fs.existsSync(file))for(const line of fs.readFileSync(file,'utf8').split('\n').filter(Boolean)){
    const {mode,id}=JSON.parse(line);
    assert(rows.some(r=>r.id===id)&&!seen.has(mode+id));
    seen.add(mode+id);
  }
  const fd=fs.openSync(file,'a',0o600);
  try{
    for(const {i,input,id,target} of rows){
      assert(input.length<400 && digest(input)===id);
      for(const mode of modes){
        if(seen.has(mode+id))continue;
        if(!await client.available())return;
        const rec={mode,model:mode.includes('/')?mode:models[1],i,id,pass:false};
        try{
          const answer=await client.answer(rec,input);
          rec.answer=digest(answer||'');
          if(!['stop','end_turn'].includes(rec.finish)||!answer?.trim())rec.error='incomplete';
          else rec.pass=grade(answer,target);
        }catch(e){
          if(mode.includes('/')&&e.name==='TimeoutError'){
            rec.error='timeout';client.reserveTimeout(input);
          }else{rec.error='request failed';console.log(e.name);return;}
        }
        finally{fs.writeSync(fd,JSON.stringify(rec)+'\n');console.log(mode,rec.error||rec.pass);}
      }
    }
  }finally{fs.closeSync(fd);await client.summary();}
}
if(require.main===module)run(process.argv[2],Number(process.argv[3]),Number(process.argv[4])).catch(e=>{console.error(e.message);process.exitCode=1});

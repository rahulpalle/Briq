// Session retrieval only. Hide labels, assistant answers and IDs from the retriever.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const knowledge=require('../../../src/features/scout/scout-knowledge.js');
function inputs(r) {
  return r.haystack_sessions.map(session=>session.filter(t=>t.role==='user').map(t=>t.content).join(' '));
}
function run(dir,profile){
  assert(['before','after'].includes(profile));
  const data=fs.readFileSync(path.join(dir,'memory.json'));
  assert.equal(createHash('sha256').update(data).digest('hex'),'d6f21ea9d60a0d56f34a05b609c79c88a451d2ae03597821ea3d5a9678c3a442');
  const rows=JSON.parse(data);
  assert.equal(rows.length,500);
  const fd=fs.openSync(path.join(dir,'rank-'+profile+'.jsonl'),'wx',0o600);
  try {
    for(const [i,r] of rows.entries()){
      const docs=inputs(r),query=r.question;
      const indices=profile==='before'?
        knowledge.rank(docs.map((name,i)=>({name,i})),query,{contents:false}).map(t=>t.file.i):
        require('../../../src/features/scout/scout-evidence.js').rankSessions(docs,query).map(t=>t.index);
      assert.equal(indices.length,docs.length);
      assert.equal(new Set(indices).size,docs.length);
      assert(indices.every(j=>Number.isInteger(j)&&j>=0&&j<docs.length));
      fs.writeSync(fd,JSON.stringify({i,indices})+'\n');
      if((i+1)%50===0)console.log('Retrieved',i+1);
    }
  }finally{fs.closeSync(fd);}
}
module.exports={inputs};
if(require.main===module)run(...process.argv.slice(2));

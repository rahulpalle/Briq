// Read-only extractive summaries. Training never reads validation or test references.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const evidence=require('../../../src/features/scout/scout-evidence.js');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes={
  train:'55964a968e4b4c1c9da2434678f213f3b70c0c3d3cf609f5cd4ecd44cc8d2427',
  val:'fc7444e241bdbe6997c01720d07f1a58b7357284acb73f909766e5a4700db49f',
  test:'6bcd428211260ad2efae3af76cbaf6a7f5ae4bb5e1e59c45a4b8e89539cb9208'
};
function load(dir,split){
  const data=fs.readFileSync(path.join(dir,split+'.jsonl'));
  assert.equal(sha(data),hashes[split]);return data.toString().trim().split('\n').map(JSON.parse);
}
function label(row,answer){
  const terms=[...new Set(row.tokens)];
  let n=0;
  for(const word of terms)if(answer.has(word))n++;
  const precision=n/(terms.length+2),recall=n/(answer.size||1);
  return 2*precision*recall/(precision+recall||1);
}
function features(dir){
  const data=load(dir,'train');
  const fd=fs.openSync(path.join(dir,'features.jsonl'),'wx',0o600);
  let count=0;
  try{
    for(const meeting of data){
      const turns=meeting.meeting_transcripts.map(t=>({name:t.speaker,text:t.content}));
      const index=evidence.compile(turns);
      for(const t of [...meeting.general_query_list,...meeting.specific_query_list]){
        const x=evidence.vectors(index,t.query);
        const reference=new Set(evidence.compile([{text:t.answer}]).docs.flatMap(d=>d.tokens));
        const batch=[];
        const labels=index.docs.map(row=>label(row,reference));
        for(let i=0;i<labels.length;i++){
          // Keep difficult distractors, with a deterministic subsample of unrelated rows.
          if(labels[i]===0&&x[i][0]===0&&i%4!==0)continue;
          batch.push(JSON.stringify([...x[i].map(t=>+t.toFixed(6)),+labels[i].toFixed(7)]));
        }
        fs.writeSync(fd,batch.join('\n')+'\n');count++;
      }
    }
  }finally{fs.closeSync(fd);}
  console.log('Training meetings',data.length,'queries',count);
}
function predict(dir,split,variant){
  assert(['val','test'].includes(split));
  const data=load(dir,split);
  const model=variant==='baseline'?null:JSON.parse(fs.readFileSync(path.join(dir,'model.json')));
  const output=[];
  for(const [i,m] of data.entries()){
    const entries=m.meeting_transcripts.map(t=>({name:t.speaker,text:t.content}));
    const index=evidence.compile(entries);
    for(const [j,{query}] of [...m.general_query_list,...m.specific_query_list].entries()){
      const text=evidence.summarize(index,query,model);
      if(variant==='trained'&&split==='test')assert.equal(text,evidence.highlights(entries,query));
      output.push({i,j,text});
    }
  }
  fs.writeFileSync(path.join(dir,split+'-'+variant+'.jsonl'),output.map(r=>JSON.stringify(r)).join('\n')+'\n',{flag:'wx',mode:0o600});
  console.log(split,variant,output.length);
}
module.exports={load};
if(require.main===module){
  const [dir,split,variant]=process.argv.slice(2);
  if(split==='train')features(dir);
  else predict(dir,split,variant);
}

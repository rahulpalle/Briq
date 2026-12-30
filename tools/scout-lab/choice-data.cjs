// Build a disjoint local training corpus from MMLU validation + dev.
// No training inputs or labels come from the evaluated test sets.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {hash}=require('../../tests/scout-exam100.cjs');
const {format}=require('../../tests/scout-breadth.cjs');
const stem=q=>q.split(/\r?\nOptions:\s*\r?\n/i)[0].normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,'');
function make(records,blocked){
  const out={train:[],check:[],dev:[]},excluded=[];
  const seen=new Set(blocked.map(stem));
  for(const {name,subject,split,rows} of records){
    const ordered=rows.map(({row,row_idx})=>{
      assert.equal(row.subject,subject);
      assert.equal(row.choices.length,4);
      assert(Number.isInteger(row.answer)&&row.answer>=0&&row.answer<4);
      const {input}=format(name,row,row_idx);
      return {input,id:hash(input),subject,y:row.answer};
    }).sort((a,b)=>a.id.localeCompare(b.id));
    let i=0;
    for(const item of ordered){
      const key=stem(item.input);
      if(!key||seen.has(key)){excluded.push(item.id);continue;}
      seen.add(key);
      const group=split==='dev'?'dev':i++%5===0?'check':'train';
      out[group].push(item);
    }
  }
  return {out,excluded};
}
async function main(){
  const [valid,dev,output]=process.argv.slice(2);
  const {SCOUT_AUDIT_BASE,SCOUT_PEER_BASE}=process.env;
  const blocked=[...await require('../../tests/scout-rematch.cjs').load(SCOUT_PEER_BASE),
    ...require('../../tests/scout-audit100.cjs').samples(SCOUT_AUDIT_BASE)].map(r=>r.input);
  assert.equal(blocked.length,11700);
  const records=[],sources=[];
  for(const [split,dir] of [['dev',dev],['validation',valid]]){
    for(const {name,subject} of require('../../docs/scout-helm-matched.json').subjects){
      const body=fs.readFileSync(path.join(dir,subject+'.json'));
      const {rows,num_rows_total}=JSON.parse(body);
      assert.equal(rows.length,split==='dev'?5:num_rows_total);
      sources.push({split,subject,sha256:hash(body),count:rows.length});
      records.push({split,rows,name,subject});
    }
  }
  const {out,excluded}=make(records,blocked);
  const splits={};
  fs.mkdirSync(output,{mode:0o700});
  for(const [key,items] of Object.entries(out)){
    const data=items.map(row=>JSON.stringify(row)).join('\n')+'\n';
    splits[key]={count:items.length,sha256:hash(data)};
    fs.writeFileSync(path.join(output,key+'.jsonl'),data,{flag:'wx',mode:0o600});
  }
  const report={blocked:blocked.length,sources,splits,excluded};
  fs.writeFileSync(path.join(output,'manifest.json'),JSON.stringify(report,null,2),{flag:'wx'});
  console.log({splits,excluded:excluded.length});
}
module.exports={make,stem};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});

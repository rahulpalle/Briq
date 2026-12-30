// Fixed paired replay. The focused and broad views intentionally overlap.
// Use the original audit's parser and scoring rules without modifying its logs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {samples,grade}=require('./scout-audit100.cjs');
const {normalize}=require('./scout-public.cjs');
const focused=({subject})=>/^bb-(?:symbol_interpretation__|geometric_shapes$|penguins_in_a_table$)/.test(subject);
const broad=({index})=>index<3;

function selection(all){
  const items=[...all.filter(focused),...all.filter(q=>broad(q)&&!focused(q))];
  assert.equal(items.length,882);
  assert.equal(items.filter(focused).length,600);
  assert.equal(items.filter(broad).length,300);
  return items;
}
function compare(all,baseline,replay){
  // Full rounds completed across all six subjects at the time of selection.
  const matched=q=>focused(q) && q.index<33;
  const items=selection(all);
  function score(inputs,rows,name,filter){
    const subset=inputs.filter(filter);
    const positions=new Map(subset.map((q,i)=>[q,i]));
    const attempts=[];
    for(const row of rows){
      assert.equal(row.name,name);
      assert(Number.isInteger(row.i)&&inputs[row.i]);
      const i=positions.get(inputs[row.i]);
      if(i!==undefined)attempts.push({...row,i,name:'audit100'});
    }
    const result=grade(subset,attempts,normalize);
    assert(result.complete && result.unpaired===0,'Incomplete '+name);
    for(const [key,s] of Object.entries(result.subjects))if(!s.pairs)delete result.subjects[key];
    return result;
  }
  return {before:score(all,baseline,'audit100',broad),after:score(items,replay,'refine',broad),
    focusedBefore:score(all,baseline,'audit100',matched),focusedAfter:score(items,replay,'refine',matched),
    focus:score(items,replay,'refine',focused),unique:score(items,replay,'refine',()=>true)};
}
async function main(){
  const base=process.env.SCOUT_AUDIT_BASE,root=process.env.SCOUT_EXAM_DIR;
  assert(base&&root&&path.resolve(base)!==path.resolve(root));
  const all=samples(base),items=selection(all);
  const file=path.join(root,'refine.jsonl');
  if(process.argv[2]!=='--report'){
    assert(process.argv.length===2&&process.env.SCOUT_LOCAL_REASONING_KEY&&process.env.SCOUT_LOCAL_REASONING_PORT);
    fs.mkdirSync(root,{recursive:true});
    await require('./scout-exam50-public.cjs').suite('refine',{start:0,count:items.length,source:async()=>items});
    return;
  }
  function records(file,appending=false){
    const lines=fs.readFileSync(file,'utf8').split('\n');
    const last=lines.pop();
    if(!appending)assert.equal(last,'');
    return lines.map(JSON.parse);
  }
  console.log(JSON.stringify(compare(all,records(path.join(base,'audit100.jsonl'),true),records(file)),null,2));
}
module.exports={selection,compare};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=2;});

// Six full rounds of the pinned 100-subject audit. Keep the original
// three rounds separate from the cross-check. Never rewrite the source logs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {samples,grade}=require('./scout-audit100.cjs');
const {normalize}=require('./scout-public.cjs');
const ranges={repeat:[0,3],crosscheck:[40,43]};
function select(all,key){
  const [start,end]=ranges[key];
  const rows=all.filter(q=>q.index>=start && q.index<end);
  assert.equal(rows.length,300);
  assert.equal(new Set(rows.map(q=>q.subject)).size,100);
  return rows;
}
function score(items,attempts,key){
  const rows=attempts.map(row=>{
    assert.equal(row.name,key);
    return {...row,name:'audit100'};
  });
  const result=grade(items,rows,normalize);
  assert(result.complete && result.unpaired===0);
  if(rows.some(r=>r.requests!==undefined)){
    const requestCheck={same:0,none:0,different:[]};
    const byKey=new Map(rows.map(r=>[r.mode+r.i,r.requests]));
    for(const [i,q] of items.entries()){
      const [a,b]=['text','voice'].map(mode=>byKey.get(mode+i));
      for(const packets of [a,b])assert(Array.isArray(packets) && packets.every(h=>/^[a-f0-9]{64}$/.test(h)));
      if(a.join('.')!==b.join('.'))requestCheck.different.push(q.subject+'/'+q.index);
      else if(a.length)requestCheck.same++;
      else requestCheck.none++;
    }
    result.requestCheck=requestCheck;
  }
  return result;
}
async function run(){
  const base=process.env.SCOUT_AUDIT_BASE,root=process.env.SCOUT_EXAM_DIR;
  assert(base && root && path.resolve(base)!==path.resolve(root));
  const all=samples(base),report={};
  fs.mkdirSync(root,{recursive:true});
  if(['--dialogue','--dialogue-report'].includes(process.argv[2])){
    const items=all.filter(q=>q.subject==='bb-play_dialog_same_or_different');
    assert.equal(items.length,100);
    if(process.argv[2]==='--dialogue'){
      assert(process.env.SCOUT_LOCAL_REASONING_KEY && process.env.SCOUT_LOCAL_REASONING_PORT);
      await require('./scout-exam50-public.cjs').suite('dialogue',{start:0,count:items.length,source:async()=>items,compareRequests:true});
    }
    const rows=fs.readFileSync(path.join(root,'dialogue.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
    const result=score(items,rows,'dialogue');
    for(const k of Object.keys(result.subjects))if(!result.subjects[k].pairs)delete result.subjects[k];
    console.log(JSON.stringify(result));
    return;
  }
  if(['--language','--language-report'].includes(process.argv[2])){
    const topics=['bb-wino_x_german','bb-play_dialog_same_or_different','bb-presuppositions_as_nli','bb-snarks'];
    const items=all.filter(q=>topics.includes(q.subject) && q.index>=50 && q.index<70);
    assert.equal(items.length,80);
    const read=file=>fs.readFileSync(file,'utf8').split('\n').slice(0,-1).map(JSON.parse);
    const {fromEarlier}=require('../tools/scout-lab/balanced.cjs');
    const before=fromEarlier(items,all,read(path.join(base,'audit100.jsonl')),'audit100');
    if(process.argv[2]==='--language'){
      assert(process.env.SCOUT_LOCAL_REASONING_KEY && process.env.SCOUT_LOCAL_REASONING_PORT);
      await require('./scout-exam50-public.cjs').suite('transfer',{start:0,count:items.length,source:async()=>items,compareRequests:true});
    }
    const after=score(items,read(path.join(root,'transfer.jsonl')),'transfer');
    for(const r of [before,after])for(const k of Object.keys(r.subjects)){
      if(!r.subjects[k].pairs)delete r.subjects[k];
    }
    console.log(JSON.stringify({before,after}));
    return;
  }
  for(const key of Object.keys(ranges)){
    const items=select(all,key);
    if(process.argv[2]!=='--report'){
      assert(process.argv.length===2 && process.env.SCOUT_LOCAL_REASONING_KEY && process.env.SCOUT_LOCAL_REASONING_PORT);
      await require('./scout-exam50-public.cjs').suite(key,{start:0,count:items.length,source:async()=>items,compareRequests:true});
    }
    const lines=fs.readFileSync(path.join(root,key+'.jsonl'),'utf8').split('\n');
    assert.equal(lines.pop(),'');
    report[key]=score(items,lines.map(JSON.parse),key);
  }
  if(process.argv[2]==='--report')console.log(JSON.stringify({ranges,...report},null,2));
}
module.exports={select,score};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});

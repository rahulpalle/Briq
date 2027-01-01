// Score complete first-attempt records only, never substitute retries for misses.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {digest,grade}=require('../frontier/bank.cjs');
const modes=['chat','call-transcript','meeting'];

function read(folder,stem,profile,rows){
  const results=new Map();
  const readLines=suffix=>fs.readFileSync(path.join(folder,stem+suffix+'.jsonl'),'utf8').trim().split('\n').map(JSON.parse);
  const responses=new Map();
  for(const review of readLines('-review')){
    const key=review.id+'/'+review.mode;
    assert(!responses.has(key));
    responses.set(key,review.reply);
  }
  for(const record of readLines('')){
    const {id,mode,pass,error}=record,key=id+'/'+mode,item=rows[record.i];
    assert(item&&item.i===record.i&&item.id===id&&digest(item.input)===record.inputHash);
    assert.equal(record.profile,profile);
    assert(modes.includes(mode)&&!results.has(key));
    const answer=responses.get(key);
    assert.equal(record.answer,digest(answer||''));
    assert.equal(pass,!error&&grade(answer,item.target),'Grade changed after capture');
    results.set(key,record);
  }
  assert.equal(results.size,rows.length*modes.length,'Incomplete trial');
  assert.equal(responses.size,results.size,'Incomplete review');
  return results;
}
function compare(pairs){
  assert(pairs.length);
  const n=pairs.length;
  const sum=fn=>pairs.filter(fn).length;
  const base=sum(p=>p.before.pass),candidate=sum(p=>p.after.pass);
  const gained=sum(p=>!p.before.pass&&p.after.pass),lost=sum(p=>p.before.pass&&!p.after.pass);
  const delta=candidate-base;
  return {n,base,candidate,gained,lost,baseErrors:n-base,candidateErrors:n-candidate,
    baseFailures:sum(p=>p.before.error),candidateFailures:sum(p=>p.after.error),
    accuracyGain:base?100*delta/base:null,errorReduction:n!==base?100*delta/(n-base):null,
    status:lost?(delta>0?'gain with regression':'regressed'):base===n?'perfect baseline':!base?'undefined gain':
      10*delta>base && 10*delta>n-base?'above target':11*base>=10*n?'ceiling':'below target'};
}
function table(folder,baseline='9b'){
  const {rows}=JSON.parse(fs.readFileSync(path.join(folder,'trial.json')));
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  const old=read(folder,baseline,'qwen35-9b-q6',rows);
  const current=read(folder,'27b','qwen36-27b-q3',rows);
  return rows.flatMap(item=>modes.map(mode=>{
    const key=item.id+'/'+mode;
    return {group:item.group,mode,item,before:old.get(key),after:current.get(key)};
  }));
}
function summary(pairs){
  return ['all',...new Set(pairs.map(r=>r.group))].flatMap(group=>
    ['all',...modes].map(mode=>({group,mode,...compare(pairs.filter(p=>
      (group==='all'||p.group===group)&&(mode==='all'||p.mode===mode)))})));
}
function exportReport(folder,destination){
  const diagnostic=table(folder,'9b-fixed'),fresh=table(path.join(folder,'holdout'));
  const before=fs.existsSync(path.join(folder,'9b.jsonl'))?table(folder):undefined;
  const sets={
    replay:diagnostic.filter(r=>r.item.archived!==undefined),
    diagnostic:diagnostic.filter(r=>r.item.archived===undefined),
    holdout:fresh
  };
  if(fs.existsSync(path.join(folder,'workplace','trial.json'))){
    const final=table(path.join(folder,'workplace'));
    sets.workplace=final.filter(r=>r.group!=='replay');
    sets.postRepairReplay=final.filter(r=>r.group==='replay');
  }
  if(before)sets.preFixToFixed9B=before.map((p,i)=>({...p,after:diagnostic[i].before})).filter(r=>r.item.archived===undefined);
  const results=Object.entries(sets).flatMap(([set,pairs])=>pairs.length?summary(pairs).map(row=>({set,...row})):[]);
  const fields=Object.keys(results[0]);
  const csv=[fields.join(','),...results.map(row=>fields.map(k=>row[k]??'').join(','))].join('\n')+'\n';
  fs.writeFileSync(path.join(destination,'27b-comparison.csv'),csv,{mode:0o600});
  const detailed=['set,group,mode,index,inputHash,baselineCorrect,candidateCorrect,baselineError,candidateError,baselineMs,candidateMs'];
  for(const [set,pairs] of Object.entries(sets)){
    for(const {group,mode,item,before,after} of pairs){
      detailed.push([set,group,mode,item.i,item.id,before.pass,after.pass,before.error,after.error,before.elapsed,after.elapsed].join(','));
    }
  }
  fs.writeFileSync(path.join(destination,'27b-attempts.csv'),detailed.join('\n')+'\n',{mode:0o600});
  return results;
}
module.exports={compare,summary,table,exportReport};
if(require.main===module)console.table(exportReport(...process.argv.slice(2)).filter(row=>row.group==='all'&&row.mode==='all'));

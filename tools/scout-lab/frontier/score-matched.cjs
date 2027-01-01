// Compare the same prompt hashes only. Count missing and incomplete outputs
// explicitly. A bank may span multiple partially funded runs.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const {models}=require('../arena/pilot.cjs');
const {areas,digest}=require('./bank.cjs');
const {index,count}=require('./report.cjs');
const modes=['chat','call-transcript','meeting'];
function score(banks){
  const asked=[],seen=new Set(),scout=[],peers=[];
  for(const {rows,attempts,competitors} of banks){
    const ids=new Set(rows.map(r=>r.id));
    for(const row of rows){
      assert(!seen.has(row.id)&&row.id===digest(row.input)&&areas[row.i]);
      seen.add(row.id);
      asked.push(row);
    }
    for(const result of [...attempts,...competitors])assert(ids.has(result.id),'Unmatched input');
    scout.push(...attempts);
    peers.push(...competitors);
  }
  const results=new Map([...index(scout,asked,modes),...index(peers,asked,models)]);
  const agents=[...modes,...models];
  const status=(row,mode)=>results.get(row.id+'/'+mode)||'missing';
  const matched=asked.filter(row=>agents.every(mode=>status(row,mode)!=='missing'));
  const complete=matched.filter(row=>agents.every(mode=>['pass','miss'].includes(status(row,mode))));
  const aggregate=rows=>Object.fromEntries(agents.map(mode=>[mode,count(rows.map(r=>status(r,mode)))]));
  return {
    scope:'Generated questions. Scout uses the local application. Competitors use direct text APIs.',
    unique:asked.length,matched:matched.length,complete:complete.length,
    firstAttempts:aggregate(matched),allCompleted:aggregate(complete),
    categories:areas.map(([,skill],i)=>{
      const rows=matched.filter(r=>r.i===i);
      return {skill,questions:rows.length,results:aggregate(rows)};
    })
  };
}
function read(dir){
  const load=name=>fs.readFileSync(path.join(dir,name),'utf8');
  const lines=name=>load(name).split('\n').filter(Boolean).map(JSON.parse);
  return {rows:JSON.parse(load('prompts.json')).rows,attempts:lines('attempts.jsonl'),competitors:lines('peers.jsonl')};
}
if(require.main===module){
  const dirs=process.argv.slice(2);
  assert(dirs.length);
  console.log(JSON.stringify(score(dirs.map(read)),null,2));
}
module.exports={score,read};

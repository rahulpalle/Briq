// Matched, paired browser evaluation. The published reference never supplies
// a prompt, a downstream hint or an answer to Scout. Keep old attempts intact.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {createHash}=require('node:crypto');
const peer=require('../docs/scout-helm-matched.json');
const {normalize}=require('./scout-public.cjs');
const hash=x=>createHash('sha256').update(x).digest('hex');
const modes=['text','voice'];
function rows(file){
  const lines=fs.readFileSync(file,'utf8').split('\n');
  assert.equal(lines.pop(),'','Unfinished log');
  return lines.map(x=>JSON.parse(x));
}
function validate(row,q){
  assert(modes.includes(row.mode));
  assert.equal(row.question,hash(q.input));
  assert(/^[a-f0-9]{64}$/.test(row.answer));
  assert.equal(row.pass,!row.error && row.answer===hash(normalize(q.target)));
  assert(row.statuses.every(s=>s===200)||!!row.error);
  assert(Number.isFinite(row.elapsed)&&row.elapsed>=0);
}
async function load(base){
  const {questions,first}=require('./scout-exam80.cjs');
  const groups=[];
  for(const {name,correct} of peer.subjects){
    assert.equal(first(name),0);
    const items=(await questions(name)).slice(0,100);
    assert.equal(items.length,100);
    const seen=new Set();
    for(const r of rows(path.join(base,name+'.jsonl'))){
      assert.equal(r.name,name);
      assert(Number.isInteger(r.i)&&r.i>=0 && r.i<100);
      validate(r,items[r.i]);
      assert.equal(Number(correct[r.mode][r.i]),Number(r.pass));
      seen.add(r.mode+r.i);
    }
    assert.equal(seen.size,200);
    groups.push(items);
  }
  // Interleave subjects. No outcome or label is used to order the requests.
  const flat=Array.from({length:100},(_,i)=>groups.map(g=>g[i])).flat();
  assert.equal(flat.length,1700);
  assert.equal(new Set(flat.map(q=>q.input)).size,1700);
  return flat;
}
function comparison(total,reference){
  const peers=Object.keys(reference.providers).map(id=>reference.totals[id]).sort((a,b)=>b-a);
  assert.equal(peers.length,10);
  const above80=Math.floor(reference.count*0.8)+1;
  const topFive=peers[4]+1;
  return {rank:1+peers.filter(v=>v>total).length,ties:peers.filter(v=>v===total).length,
    above80,topFive,needFor80:Math.max(0,above80-total),needForFifth:Math.max(0,topFive-total),
    clearTopFive:total>=topFive,over80:total>=above80,perfect:total===reference.count};
}
function score(questions,attempts){
  assert.equal(attempts.length,3400);
  const byId=new Map();
  for(const r of attempts){
    assert.equal(r.name,'rematch');
    assert(Number.isInteger(r.i) && r.i>=0 && r.i<questions.length);
    validate(r,questions[r.i]);
    assert(Array.isArray(r.requests) && r.requests.every(h=>/^[a-f0-9]{64}$/.test(h)));
    assert(!byId.has(r.mode+r.i),'Duplicate outcome');
    byId.set(r.mode+r.i,r);
  }
  const subjects=peer.subjects.map(({name,subject,scores,correct},s)=>{
    const section={name,subject,before:scores};
    for(const mode of modes){
      const answers=Array.from({length:100},(_,i)=>byId.get(mode+(i*peer.subjects.length+s)));
      const bits=answers.map(x=>Number(x.pass)).join('');
      const changed=wasRight=>answers.reduce((a,r,i)=>{
        if((correct[mode][i]==='1')===wasRight && r.pass!==wasRight)a.push(i);
        return a;
      },[]);
      section[mode]={correct:answers.filter(r=>r.pass).length,bits,gained:changed(false),lost:changed(true),
        errors:answers.filter(r=>r.error).length};
    }
    return section;
  });
  const rank={},timings={};
  for(const mode of modes){
    const turns=attempts.filter(r=>r.mode===mode);
    const times=turns.map(r=>r.elapsed).sort((a,b)=>a-b);
    timings[mode]={medianMs:times[849],p95Ms:times[1614]};
    const correct=turns.filter(r=>r.pass).length,errors=turns.filter(r=>r.error).length;
    rank[mode]={correct,errors,...comparison(correct,peer)};
  }
  const pairs={both:0,either:0,differentAnswers:0,differentRequests:0,noRequests:0};
  for(let i=0;i<questions.length;i++){
    const [t,v]=modes.map(m=>byId.get(m+i));
    if(t.pass&&v.pass)pairs.both++;
    if(t.pass||v.pass)pairs.either++;
    if(t.answer!==v.answer)pairs.differentAnswers++;
    if(t.requests.join()!==v.requests.join())pairs.differentRequests++;
    if(!t.requests.length&&!v.requests.length)pairs.noRequests++;
  }
  const competitors=Object.entries(peer.providers).map(([id,p])=>({id,name:p.label,correct:peer.totals[id]}));
  return {count:questions.length,reference:peer.release,competitors,rank,timings,pairs,subjects};
}
async function main(){
  const base=process.env.SCOUT_PEER_BASE,root=process.env.SCOUT_EXAM_DIR;
  assert(base && root && path.resolve(base)!==path.resolve(root));
  const [cmd]=process.argv.slice(2);
  assert(['--preflight','--run','--report','--check'].includes(cmd));
  const questions=await load(base);
  if(cmd==='--preflight')return console.log('Verified all 1,700 paired reference prompts and targets');
  const dest=path.join(root,'rematch.jsonl');
  if(cmd==='--run'){
    assert(process.env.SCOUT_LOCAL_REASONING_PORT && process.env.SCOUT_LOCAL_REASONING_KEY);
    assert(!fs.existsSync(dest),'Use an empty directory for each new evaluation');
    await require('./scout-exam50-public.cjs').suite('rematch',{count:questions.length,start:0,
      source:async()=>questions,compareRequests:true});
  }
  const report=score(questions,rows(dest));
  console.log(JSON.stringify(report,null,2));
  if(cmd==='--check' && (!report.rank.text.perfect||!report.rank.voice.perfect))process.exitCode=1;
}
module.exports={comparison,load,score,validate};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=2});

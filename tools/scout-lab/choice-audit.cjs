// Run both browser paths with no answer reuse. Validate all three sets before
// making the report. The original exact graders and question order are fixed.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {hash}=require('../../tests/scout-exam100.cjs');
const {normalize}=require('../../tests/scout-public.cjs');
const matched=require('../../tests/scout-rematch.cjs');
const balanced=require('../../tests/scout-balanced.cjs');
const {samples}=require('../../tests/scout-audit100.cjs');
const previous=require('../../docs/scout-rematch.json');
const previousSmall=require('../../docs/scout-balanced-results.json');
const {SCOUT_AUDIT_BASE,SCOUT_PEER_BASE,SCOUT_EXAM_DIR,SCOUT_PREVIOUS_MATCH,SCOUT_PREVIOUS_BALANCED}=process.env;
const modes=['text','voice'];
const labels=new Map(Array.from('abcdefghijklmnopqrstuvwxyz',c=>[hash('('+c+')'),c.toUpperCase()]));
function kind(row){
  if(row.answer===hash(''))return 'blank';
  if(row.error||row.statuses.some(code=>code!==200))return 'error';
  if(row.pass)return 'right';
  return labels.has(row.answer)?'wrong':'other';
}
function read(file){
  const lines=fs.readFileSync(file,'utf8').split('\n');
  assert.equal(lines.pop(),'','Truncated file '+file);
  return lines.map(JSON.parse);
}
function validate(key,items,rows){
  assert(rows.every(r=>Array.isArray(r.statuses)&&r.statuses.every(Number.isSafeInteger)));
  return key==='rematch'?matched.score(items,rows):balanced.score(items,rows,key);
}
async function sets(){
  const all=samples(SCOUT_AUDIT_BASE);
  const repeat=balanced.select(all,'repeat'),crosscheck=balanced.select(all,'crosscheck');
  const rematch=await matched.load(SCOUT_PEER_BASE);
  assert.equal(new Set([...repeat,...crosscheck,...rematch].map(q=>hash(q.input))).size,2300);
  return {repeat,crosscheck,rematch};
}
function summary(key,items,before,rows,privateReview=false){
  const large=key==='rematch';
  const base=validate(key,items,before);
  const score=validate(key,items,rows);
  const earlier=large?previous:previousSmall[key].after;
  const count=items.length;
  const subjects={};
  const pairIndex=records=>new Map(records.map(r=>[r.mode+r.i,r]));
  const last=pairIndex(before),now=pairIndex(rows);
  const totals={};
  for(const mode of modes){
    const total=totals[mode]={original:large?previous.subjects.reduce((s,r)=>s+r.before[mode],0):earlier.totals[mode],
      prior:0,right:0,wrong:0,blank:0,other:0,error:0,matchingPrefix:0,failedRequests:0,gains:0,losses:0,full:0};
    for(const [i,item] of items.entries()){
      const r=now.get(mode+i),old=last.get(mode+i);
      const subject=large?previous.subjects[i%17].subject:item.subject;
      const index=large?Math.floor(i/17):item.index;
      const entry=subjects[subject]??={};
      const m=entry[mode]??={prior:0,right:0,items:[]};
      m.prior+=Number(old.pass);
      m.right+=Number(r.pass);
      total.prior+=Number(old.pass);
      total[kind(r)]++;
      const matchingPrefix=kind(r)==='other' && !!r.leadingLabel && normalize('('+r.leadingLabel+')')===normalize(item.target);
      if(matchingPrefix)total.matchingPrefix++;
      total.failedRequests+=r.statuses.filter(code=>code!==200).length;
      if(r.pass&&!old.pass)total.gains++;
      if(!r.pass&&old.pass)total.losses++;
      // No reference labels, source passages, or private model text in the report.
      const issue={index:index+1,result:kind(r),prior:kind(old),...(matchingPrefix?{matchingPrefix:true}:{}),...(r.error?{error:r.error}:{})};
      // Private, post-grade review. Do not export a question bank to the app
      // or to source control. Only missed items carry selected letter pairs.
      if(privateReview && !r.pass){
        const choice=labels.get(r.answer);
        const actual=choice?'('+choice+')':kind(r)==='other'&&r.leadingLabel?'Starts with ('+r.leadingLabel+')':null;
        issue.review={actual,expected:item.target};
      }
      m.items.push(issue);
    }
    assert.equal(total.right+total.wrong+total.blank+total.error+total.other,count);
    assert.equal(total.right-total.prior,total.gains-total.losses);
    assert.equal(total.right,large?score.rank[mode].correct:score.totals[mode]);
    assert.equal(total.prior,large?base.rank[mode].correct:base.totals[mode]);
    if(large)assert.equal(total.prior,previous.rank[mode].correct);
    for(const row of Object.values(subjects)){
      assert.equal(row[mode].items.length,large?100:3);
      if(row[mode].right===row[mode].items.length)total.full++;
    }
    if(large)total.rank=score.rank[mode].rank;
  }
  const differences=items.filter((_,i)=>now.get('text'+i).answer!==now.get('voice'+i).answer).length;
  const latency=large?score.timings:score.latency;
  const target=large?1650:key==='crosscheck'?271:286;
  return {count,target,totals,subjects,differences,latency};
}
function passes(row){
  return row.scoreMet && row.allSubjectsPerfect && row.completeReplies;
}
function goals(report){
  const goals=[];
  for(const [key,{count,target,totals}] of Object.entries(report.exams)){
    for(const mode of modes){
      const t=totals[mode];
      const threshold=key==='rematch'?1650:key==='repeat'?286:271;
      assert.equal(target,threshold);
      assert.equal(count,key==='rematch'?1700:300);
      goals.push({key,mode,correct:t.right,required:target,gap:Math.max(0,target-t.right),
        scoreMet:t.right>=target,allSubjectsPerfect:t.right===count,remaining:count-t.right,
        completeReplies:t.blank===0&&t.error===0&&t.failedRequests===0});
    }
  }
  assert.equal(goals.length,6);
  return goals;
}
async function main(){
  const [action,directory]=process.argv.slice(2);
  assert(['check','run','report','gate','review'].includes(action));
  if(action==='review')assert.equal(path.resolve(directory),path.resolve(SCOUT_EXAM_DIR));
  const inputs=await sets();
  const refs=[SCOUT_AUDIT_BASE,SCOUT_PEER_BASE,SCOUT_PREVIOUS_MATCH,SCOUT_PREVIOUS_BALANCED];
  assert(!refs.map(p=>path.resolve(p)).includes(path.resolve(SCOUT_EXAM_DIR)));
  const report={exams:{},peers:previous.competitors};
  const priors={};
  for(const [key,items] of Object.entries(inputs)){
    const ref=key==='rematch'?SCOUT_PREVIOUS_MATCH:SCOUT_PREVIOUS_BALANCED;
    priors[key]=read(path.join(ref,key+'.jsonl'));
    validate(key,items,priors[key]);
    if(['check','run'].includes(action))assert(!fs.existsSync(path.join(SCOUT_EXAM_DIR,key+'.jsonl')),'Use a new directory');
  }
  if(action==='check')return console.log('Validated 2,300 unique prompts and 4,600 earlier turns.');
  const metadata=path.join(SCOUT_EXAM_DIR,'choice-run.json');
  if(action==='run'){
    assert(process.env.SCOUT_LOCAL_PROFILE==='qwen35-9b-q6');
    fs.writeFileSync(metadata,JSON.stringify({
      model:process.env.SCOUT_LOCAL_PROFILE,
      adapter:process.env.SCOUT_CHOICE_ACTIVE==='1'?process.env.SCOUT_CHOICE_SHA256:null,
      started:new Date().toISOString()
    })+'\n',{flag:'wx'});
  }
  for(const [key,items] of Object.entries(inputs)){
    if(action==='run'){
      assert(process.env.SCOUT_LOCAL_REASONING_PORT && process.env.SCOUT_LOCAL_REASONING_KEY);
      await require('../../tests/scout-exam50-public.cjs').suite(key,
        {start:0,count:items.length,source:async()=>items,compareRequests:true,requireReply:true});
    }
    const rows=read(path.join(SCOUT_EXAM_DIR,key+'.jsonl'));
    report.exams[key]=summary(key,items,priors[key],rows,action==='review');
    console.log(key,report.exams[key].totals);
  }
  report.goals=goals(report);
  if(action==='gate'){
    console.table(report.goals);
    if(!report.goals.every(passes))process.exitCode=1;
  }
  if(action==='report'||action==='review'){
    report.run=JSON.parse(fs.readFileSync(metadata));
    report.trials=JSON.parse(fs.readFileSync(process.env.SCOUT_CHOICE_TRIALS,'utf8'));
    for(const {head,transfer} of report.trials){
      if(transfer){
        assert(head.eligible_for_trial);
        assert.equal(transfer.keep,['check','dev'].every(k=>transfer[k].candidate>transfer[k].base));
        for(const k of ['check','dev'])assert.equal(transfer[k].count,head.splits[k].base.count);
      }
    }
    if(report.run.adapter)assert(report.trials.some(t=>t.digest===report.run.adapter && t.transfer?.keep));
    report.head=report.trials[0].head;
    const json=JSON.stringify(report).replaceAll('<','\\u003c');
    const template=fs.readFileSync(path.join(__dirname,'choice-audit.html'),'utf8');
    if(action==='report')fs.writeFileSync(path.join(directory,'scout-choice-audit.json'),json+'\n');
    fs.writeFileSync(path.join(directory,'scout-choice-audit.html'),template.replace('__RESULTS__',()=>json));
  }
}
module.exports={summary,kind,validate,sets,goals,passes};
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});

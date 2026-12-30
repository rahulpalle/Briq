const assert=require('node:assert/strict');
const {randomInt}=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {readFileSync}=require('node:fs');
const {runInNewContext}=require('node:vm');
const {turn,browserTest}=require('./scout-assessment-browser.cjs');
const {samples}=require('./scout-audit100.cjs');
const {load,validate}=require('./scout-rematch.cjs');
const {normalize}=require('./scout-public.cjs');
function fixtures(seed){
  let state=seed;
  const draw=n=>((state=(Math.imul(state,1664525)+1013904223)>>>0)>>>8)%n;
  const items=[];
  const add=(input,value)=>{
    const amount=Math.abs(value).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});
    items.push({input,target:(value<0?'-$':'$')+amount});
  };
  for(let i=0;i<50;i++){
    const years=1+draw(29),rate=1+draw(15),coupon=draw(13),face=500+10*i;
    const r=rate/100;
    // Closed-form annuity vs the application's individual cash-flow sum.
    const factor=(1+r)**(-years);
    add('Price a '+years+'-year bond (face value $'+face+'), paying '+coupon+'% annual coupons, with a yield of '+rate+'%?',
      face*(coupon/100*(1-factor)/r+factor));
    const cost=3000+10*i,flows=Array.from({length:2+draw(7)},()=>draw(2100)-400);
    const pv=flows.reduceRight((acc,x)=>(acc+x)/(1+r),0);
    add('Compute NPV at '+rate+'% for initial cost of $'+cost+' and year-end cash flows of '+
      flows.map(x=>x<0?'-$'+(-x):'$'+x).join(', '),pv-cost);
  }
  assert.equal(new Set(items.map(x=>x.input)).size,100);
  return items;
}
async function affected(){
  const file='src/features/scout/scout-utilities.js';
  const read=source=>runInNewContext(source+'\nscoutUtilities').answer;
  const before=read(execFileSync('git',['show','735da0c:'+file],{encoding:'utf8'}));
  const now=read(readFileSync(file,'utf8'));
  const items=await load(process.env.SCOUT_PEER_BASE);
  const logs=readFileSync(process.env.SCOUT_EXAM_DIR+'/rematch.jsonl','utf8').split('\n').slice(0,-1).map(JSON.parse);
  const result=[];
  for(const [set,list] of [['matched',items],['audit',samples(process.env.SCOUT_AUDIT_BASE)]]){
    for(const [i,row] of list.entries()){
      const reply=now(row.input);
      if(before(row.input)===reply)continue;
      const prior=set==='matched'?logs.filter(r=>r.i===i):[];
      for(const r of prior)validate(r,row);
      console.log(set,i,prior.map(r=>[r.mode,r.pass]),normalize(reply)===normalize(row.target));
      result.push({...row,set,i});
    }
  }
  return result;
}
async function run(){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT && require('./scout-benchmark-model.cjs').model==='local');
  const seed=Number(process.env.SCOUT_TRANSFER_SEED??randomInt(2**32));
  const changed=await affected();
  if(process.argv.includes('--inspect'))return;
  const suites={changed,random:fixtures(seed)};
  console.log({seed});
  await browserTest(async open=>{
    for(const [group,items] of Object.entries(suites)){
      const score={group,n:items.length,text:0,voice:0,agreement:0};
      assert(items.length>0);
      for(let i=0;i<items.length;i+=20)await open(async p=>{
        for(const row of items.slice(i,i+20)){
          const replies=[];
          for(const key of ['text','voice']){
            const answer=await turn(p,row.input,key==='voice',{requireReply:true});
            replies.push(answer);
            const correct=group==='changed'?answer && normalize(answer)===normalize(row.target):
              answer?.startsWith(row.target+' ');
            if(correct)score[key]++;else console.log('miss',group,key,row.i??items.indexOf(row));
          }
          if(replies[0] && replies[0]===replies[1])score.agreement++;
        }
      });
      console.log(score);
      if(score.text!==score.n||score.voice!==score.n||score.agreement!==score.n)process.exitCode=1;
    }
  });
}
module.exports={fixtures};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});

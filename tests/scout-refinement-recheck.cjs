// Development replay only. Include all eight questions whose direct outputs
// changed in the second pass. Keep the original benchmark and losses intact.
const assert=require('node:assert/strict');
const {samples}=require('./scout-audit100.cjs');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const {normalize}=require('./scout-public.cjs');
const {hash}=require('./scout-exam100.cjs');
const ids={'mmlu-abstract_algebra':[0,1,8,35,54,71],'bb-penguins_in_a_table':[78,81]};
function generated(){
  const rows=[];
  for(let i=1;i<=32;i++){
    const n=i*i;
    const values=[2*n,3*n,(i%2?6:5)*n];
    rows.push({input:'Calculate the degree of Q('+values.map(v=>'√'+v).join(', ')+') over Q.',target:i%2?'4':'8'});
    // Adding a new point through one overlapping transposition
    // extends a single cycle by one.
    const size=4+Math.floor((i-1)/4);
    const pair=[1+(i%size),size+1];
    const cycle=Array.from({length:size},(_,k)=>k+1);
    const notation='('+cycle.join(', ')+')('+pair.join(', ')+')';
    const question=i%4<2?'What is the order of ':'Find the order of the permutation ';
    rows.push({input:question+notation+' in S_'+(size+1)+'?',target:String(size+1)});
    rows.push({input:'name, age\nMai, '+(20+i)+'\nLou, '+(60-i)+'\nDee, 36.5\nWho is the yougest?',target:i<=16?'Mai':i>=24?'Lou':'Dee'});
  }
  return rows;
}
async function run(){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT && require('./scout-benchmark-model.cjs').model==='local');
  const changed=samples(process.env.SCOUT_AUDIT_BASE).filter(({subject,index})=>ids[subject]?.includes(index));
  assert.equal(changed.length,8);
  const extra=generated();
  assert.equal(new Set(extra.map(r=>r.input)).size,extra.length);
  const run={changed:[],generated:{pairs:extra.length,text:0,voice:0,both:0}};
  const all=changed.concat(extra);
  await browserTest(async open=>{
    for(let i=0;i<all.length;i+=16)await open(async page=>{
      for(const {subject,index,input,target} of all.slice(i,i+16)){
        const result={};
        for(const mode of ['text','voice']){
          const reply=await turn(page,input,mode==='voice');
          result[mode]=normalize(reply)===normalize(target);
          if(!result[mode])console.error(subject||'generated',index??hash(input),mode);
        }
        if(subject)run.changed.push({subject,index,question:hash(input),...result});
        else {
          for(const mode of ['text','voice'])run.generated[mode]+=Number(result[mode]);
          run.generated.both+=Number(result.text&&result.voice);
        }
      }
    });
  });
  console.log(JSON.stringify(run,null,2));
  assert(run.changed.every(r=>r.text&&r.voice) && run.generated.both===extra.length);
}
module.exports={generated,ids};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});

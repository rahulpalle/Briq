// Separate offline follow-up. Derive changed prompts from the previous
// utility implementation, independently of outcomes in the public exam.
const fs=require('node:fs'),assert=require('node:assert/strict'),vm=require('node:vm');
const {samples}=require('./scout-audit100.cjs');
const {hash}=require('./scout-exam100.cjs');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const {normalize}=require('./scout-public.cjs');
function cases(){
  const out=[];
  for(let i=1;i<=16;i++){
    const m=i-8,n=i+1;
    out.push({input:'If 4m + 3n = '+(4*m+3*n)+' and 5n - m = '+(5*n-m)+', find m + 2n?',target:String(m+2*n)});
    const a=2**(1+i%5),b=3**(1+Math.floor(i/5));
    out.push({input:'A number is divisible by '+b+' and '+a+'. Which must be a factor of it?\nOptions:\n(A) '+(a*b*(i%2?1:5))+'\n(B) '+(a*b*(i%2?5:1)),target:i%2?'(A)':'(B)'});
    const base=100*i+(i%2?17:81);
    out.push({input:'Round the number '+base+'.74. Sam rounds to the nearest ten, Lee to the nearest hundred, and Jo to the nearest whole number. Who gets the highest result?\nOptions:\n(A) Lee\n(B) Jo\n(C) Sam',target:i%2?'(C)':'(A)'});
  }
  assert.equal(new Set(out.map(q=>q.input)).size,out.length);
  return out;
}
async function run(){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT && require('./scout-benchmark-model.cjs').model==='local');
  const util=file=>vm.runInNewContext(fs.readFileSync(file,'utf8')+'\nscoutUtilities').answer;
  const old=util(process.env.SCOUT_PREVIOUS_UTILITIES),current=util('src/features/scout/scout-utilities.js');
  const changed=samples(process.env.SCOUT_AUDIT_BASE).filter(q=>old(q.input)!==current(q.input));
  assert(changed.length>0);
  const extra=cases(),items=[...changed,...extra],results=[];
  await browserTest(async open=>{
    for(let i=0;i<items.length;i+=16)await open(async page=>{
      for(const {input,target,subject,index} of items.slice(i,i+16)){
        const row={subject,index,question:hash(input)};
        for(const mode of ['text','voice']){
          const answer=await turn(page,input,mode==='voice');
          row[mode]=normalize(answer)===normalize(target);
        }
        results.push(row);
      }
    });
  });
  console.log(JSON.stringify({changed:changed.length,extra:extra.length,results}));
  assert(results.every(r=>r.text && r.voice));
}
module.exports={cases};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});

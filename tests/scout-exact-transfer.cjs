// Fresh bounded math problems. Build references from linear functions and
// squares, independently of Scout's inequality and multiplicity checks.
const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
function fixtures(seed){
  const next=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8)%n;
  const rows=[];
  const add=(question,answers,reason)=>{
    const correct=answers[0];
    for(let i=answers.length-1;i;i--){
      const j=next(i+1);
      [answers[i],answers[j]]=[answers[j],answers[i]];
    }
    const label=i=>'('+String.fromCharCode(65+i)+')';
    rows.push({input:question+'\nOptions:\n'+answers.map((x,i)=>label(i)+' '+x).join('\n'),
      target:label(answers.indexOf(correct)),reason});
  };
  for(let i=0;i<80;i++){
    const a=i-40,b=a+(i%2?1:-1)*(1+next(9)),slope=next(23)-11,c=next(121)-60;
    const f=x=>slope*x+c;
    const max=i%4<2,sign=max===(b>a)?'≤':'≥',explain=i%8>=4;
    const question='Suppose f is a differentiable function on (-60, 60), f('+a+') = '+f(a)+
      ' and f′(x) '+sign+' '+slope+' for all x. Find the '+(max?'maximum':'minimum')+
      ' possible value of f('+b+')?'+(explain?' Explain your answer.':'');
    add(question,[f(b),f(b)-2,f(b)+1,f(b)+4],explain?{n:f(b),slope}:null);
  }
  for(let i=2;i<22;i++){
    const square=i*i;
    add('Which of these integers is powerful?',[square,23*square,29*square,31*square]);
  }
  assert.equal(new Set(rows.map(x=>x.input)).size,100);
  return rows;
}
function matches({target,reason},answer){
  if(!reason)return answer===target;
  return answer?.startsWith(target+' By the mean value theorem, ') &&
    answer.endsWith(' = '+reason.n+'. A constant slope of '+reason.slope+' attains this bound.');
}
async function run(){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT && require('./scout-benchmark-model.cjs').model==='local');
  const seed=Number(process.env.SCOUT_TRANSFER_SEED??require('node:crypto').randomInt(2**32));
  const rows=fixtures(seed);
  const tally={seed,text:0,voice:0,paired:0,explanations:0};
  console.log({seed});
  await browserTest(async open=>{
    for(let i=0;i<rows.length;i+=20)await open(async page=>{
      for(const row of rows.slice(i,i+20)){
        const a=await turn(page,row.input,false,{requireReply:true});
        const b=await turn(page,row.input,true,{requireReply:true});
        if(matches(row,a))tally.text++;
        if(matches(row,b))tally.voice++;
        if(a===b && matches(row,a)){
          tally.paired++;
          if(row.reason)tally.explanations++;
        }else console.error(row,a,b);
      }
      console.log(tally);
    });
  });
  assert.equal(tally.paired,100);
}
module.exports={fixtures,matches};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});

// Original diagnostic questions. An area name describes a skill to probe,
// never a result on the third-party suite. No answers enter the provider input.
const {createHash,randomInt}=require('node:crypto');
const fs=require('node:fs'),assert=require('node:assert/strict');
const digest=x=>createHash('sha256').update(x).digest('hex');
const areas=[
 ['HLE-Diamond','quantified reasoning','https://artificialanalysis.ai/evaluations/hle-diamond','Gated dataset access'],
 ['ARC-AGI-3','inducing a rule','https://arcprize.org/arc-agi/3','Interactive environment required'],
 ['FrontierMath Tier 4','counting arrangements','https://epoch.ai/benchmarks/frontiermath-tier-4-v2','Evaluator access required'],
 ['FrontierScience','physics','https://openai.com/index/frontierscience/','Public sample'],
 ['BrowseComp','connecting evidence','https://openai.com/index/browsecomp/','Search and grading required'],
 ['SWE-Bench Pro','diagnosing a defect','https://scale.com/blog/swe-bench-pro','Repository containers required'],
 ['Terminal-Bench 4.1','data transformation','https://artificialanalysis.ai/evaluations/terminalbench-4-1','Isolated terminal required'],
 ['AA-Omniscience','unsupported claims','https://artificialanalysis.ai/evaluations/omniscience','Independent evaluation'],
 ['GDPval','professional writing','https://openai.com/index/gdpval/','Public sample'],
 ['AA-Briefcase','project reconciliation','https://artificialanalysis.ai/evaluations/aa-briefcase','Private projects'],
 ['AutomationBench-AA','policy and approval','https://artificialanalysis.ai/evaluations/automationbench-aa','Private workflows'],
 ['AA-AnalystAgent','invoice analysis','https://artificialanalysis.ai/evaluations/aa-analyst-agent','Private questions'],
 ['WorkArena++','queue triage','https://github.com/ServiceNow/WorkArena','ServiceNow instance required'],
 ['τ-Bench 2.0','service policy','https://github.com/sierra-research/tau2-bench','Public scenario sample'],
 ['LongMemEval','corrected preference','https://github.com/xiaowu0162/longmemeval','Public sample'],
 ['τ-Voice','spoken correction','https://sierra.ai/resources/research/tau-3-bench','Full duplex simulator required'],
 ['τ-i18n','multilingual service','https://sierra.ai/uk/blog/tau-i18n','Multilingual simulator required'],
 ['QMSum','meeting decision','https://aclanthology.org/2021.naacl-main.472/','Public sample'],
 ['CreativeTrace','attribution','https://deepmind.google/research/publications/275202/','Labeled deliberations required']
];
function generate(seed,cycles=1){
  assert(Number.isSafeInteger(seed)&&seed>=0&&seed<2**32);
  assert(Number.isSafeInteger(cycles)&&cycles>=1&&cycles<=500);
  let state=seed;
  const draw=n=>((state=(Math.imul(1664525,state)+1013904223)>>>0)>>>8)%n;
  const out=[];
  for(let j=0;j<cycles;j++){
    const a=21+draw(35),b=3+draw(6),c=2+draw(9),d=2+draw(16);
    const names=['Aria','Cora','David','Lucy','Marco','Neil','Omar','Peter','Sam','Tom','Zoe'];
    const take=()=>names.splice(draw(names.length),1)[0],x=take(),y=take(),z=take();
    const tag=String(100+draw(900));
    const items=[
      ['All '+a+' certified inspectors are engineers. Some engineers are writers. Does this imply that at least one certified inspector writes? Answer yes or no.','no'],
      ['If '+a+' becomes '+(2*a+b)+' and '+(a+2)+' becomes '+(2*a+b+4)+', what does '+(a+d+2)+' become under the same linear rule?',2*(a+d+2)+b],
      ['How many ways can we choose two different reviewers from '+a+' people if order does not matter?',a*(a-1)/2],
      ['A '+b+' kilogram cart starts at rest. A net force of '+(a*b)+' newtons acts for '+c+' seconds. What is its speed in meters per second?',a*c],
      [x+' owns report '+tag+'. '+y+' owns the manual. The index says report '+tag+' supersedes the manual. Who owns the current source?',x],
      ['A loop adds the integers from '+b+' up to but excluding '+(b+c)+'. The last integer was mistakenly included. By how much is the sum too high?',b+c],
      ['A log has '+a+' entries. Remove '+b+' debug lines then collapse '+c+' remaining identical lines into one. How many lines remain?',a-b-c+1],
      ['The minutes list '+x+' as a guest and '+y+' as chair. Who was the treasurer? If it is not stated reply unknown.','unknown'],
      ['Rewrite this in active voice without changing the meaning. The proposal was approved by '+x+'.',x+' approved the proposal'],
      ['The draft budget was '+a+' thousand dollars. Finance approved '+(a+c)+' thousand. After spending '+b+' thousand, how many thousand remain?',a+c-b],
      ['Approval is required for expenses above '+a+' dollars. An invoice for '+(a+c)+' dollars has no approval. May it be paid now? Answer yes or no.','no'],
      ['An invoice covers '+b+' units at '+a+' dollars each. A single credit of '+c+' dollars applies to the entire invoice. What is the net amount in dollars?',a*b-c],
      [x+' has an urgent closed ticket. '+y+' has an open normal ticket. '+z+' has an urgent open ticket. Whose open request comes first by priority?',z],
      ['Only items returned within '+a+' days qualify. The purchase was '+(a+d)+' days ago. Is a return allowed? Answer yes or no.','no'],
      ['I originally chose seat '+a+'. I changed it to seat '+(a+d)+'. I also asked about seat '+b+'. What is my confirmed seat number?',a+d],
      ['I need '+a+' tickets. Sorry, make that '+b+' tickets for each of '+c+' groups. How many tickets do I need in total?',b*c],
      ['Necesito '+a+' entradas. Cancela '+b+'. ¿Cuántas entradas quedan?',a-b],
      [x+' proposed a delay of '+b+' days. '+y+' suggested '+c+' weeks. The team agreed on '+d+' days. How many days did the team approve?',d],
      [x+' first suggested a trial. '+y+' argued for the trial and '+z+' approved it. Who originally proposed it?',x]
    ];
    assert.equal(items.length,areas.length);
    for(const [i,[question,expected]] of items.entries()){
      const input=question+(i===8?' Give only the revised sentence.':i===16?' Responde solo con el número.':' Give only the answer without units or explanation.');
      out.push({i,seed,j,input,target:String(expected),id:digest(input)});
    }
  }
  assert.equal(new Set(out.map(t=>t.id)).size,out.length,'Repeated input. Use a fresh seed.');
  return out;
}
function grade(raw,expected){
  if(typeof raw!=='string'||!raw.trim())return false;
  const clean=t=>t.normalize('NFKC').trim().toLowerCase().replace(/[.!?]$/,'').replace(/\s+/g,' ');
  const answer=clean(raw),target=clean(expected);
  if(/^-?\d+$/.test(target))return /^-?\d+(?:\.0+)?$/.test(answer)&&Number(answer)===Number(target);
  return answer===target;
}
module.exports={areas,generate,grade,digest};
if(require.main===module){
  const [, ,dest,raw,previous]=process.argv,seed=raw?Number(raw):randomInt(2**32);
  const rows=generate(seed);
  for(const file of (previous||'').split(',').filter(Boolean)){
    const seen=new Set(JSON.parse(fs.readFileSync(file)).rows.map(r=>r.id));
    assert(rows.every(r=>!seen.has(r.id)),'Overlap with earlier run');
  }
  fs.writeFileSync(dest,JSON.stringify({seed,rows}),{mode:0o600,flag:'wx'});
  console.log(seed,rows.length);
}

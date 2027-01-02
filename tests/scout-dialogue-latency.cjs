// Run under tools/scout-local.mjs with a numeric seed. Separate browser and
// room conversations, same questions in every mode, no remote providers.
// The content checks flag candidates for review. Read explanations as well.
const {join}=require('node:path');
const {randomInt}=require('node:crypto');
const assert=require('node:assert/strict');
function cases(seed,extended=false){
  let s=seed;
  function draw(n){s=(Math.imul(s,1664525)+1013904223)>>>0;return (s>>>8)%n;}
  const seats=11+draw(30),price=6+draw(15),more=seats+7;
  const cost=seats*price*12,total=more*price*12;
  const rate=5+5*draw(5),base=100+20*draw(25),inc=base*(100+rate)/100;
  const mins=5+draw(35),hours=2+draw(8);
  const step=2+draw(3),start=3+draw(7),end=start+step*(4+draw(6));
  const range=(from,to,by)=>{let n=0;for(let i=from;by>0?i<to:i>to;i+=by)n+=i;return n;};
  const x=3+draw(9),a=2+draw(5),b=4+draw(12),y=x*a+b;
  const n=6+draw(12),list=[n-4,n+6,n-2,n+2,n-2];
  const k=10+draw(7),p=50+draw(30),qty=k*5;
  const topics=[
    ['planning','medium',[
      ['What is the annual cost of '+seats+' seats at $'+price+' per seat per month? Answer only.',cost],
      ['What if we use '+more+' seats instead? Answer only.',total],
      ['Explain that in one sentence.',[more,price,12,total]]]],
    ['language','easy',[
      ['Rewrite in active voice. Return only the sentence. The '+qty+' orders were shipped by Lina.','Lina shipped the '+qty+' orders.'],
      ['Make it future tense. Only the sentence.','Lina will ship the '+qty+' orders.']]],
    ['python','hard',[
      ['What does Python print? Reply with only the output.\nprint(sum(range('+start+', '+end+', '+step+')))',range(start,end,step)],
      ['Explain why in one sentence, including the last number added.',[end-step,'/exclu|stop|before|less than|up to|not includ|does not include/']],
      ['Now reverse the bounds and negate the step. Return only the new sum.',range(end,start,-step)]]],
    ['science','medium',[
      ['Why does a metal spoon feel colder than wood at the same room temperature? One short sentence.',['/heat|thermal/','/quick|fast|conduct|rapid|better|more/']],
      ['Which material is actually colder in that situation? One word.','/^(neither|none|same|equal)\\.?$/']]],
    ['percentages','easy',[
      ['Increase '+base+' by '+rate+'%. Answer only.',inc],
      ['Show how you got that in one short sentence.',[base,rate,inc]],
      ['Instead decrease the original amount by '+rate+'%. Number only.',base*(100-rate)/100]]],
    ['meeting notes','medium',[
      ['From these notes, return only the owner of QA. Noor leads design. Evan owns QA. Priya owns shipping.','Evan'],
      ['Correction: Jo now owns QA. Who owns it now? Only the name.','Jo'],
      ['Who still owns design? Only the name.','Noor']]],
    ['algebra','medium',[
      ['Solve for x: '+a+'x + '+b+' = '+y+'. Return only the number.',x],
      ['Show the steps and verify by substitution. Keep it brief.',[x,a,b,y,'/substitut|check|verif|confirm|correct|✓/']]]],
    ['logic','hard',[
      ['All violets here are plants. Some plants here are fragrant. Must any violets here be fragrant? Answer yes or no only.','/^no\\.?$/'],
      ['Give a counterexample in one sentence.',['/violet/','/fragra|scent|smell/','/not|no |none|without|unscented|lack|only/']]]],
    ['time','easy',[
      ['Convert '+hours+' hours and '+mins+' minutes to minutes. Return only the number.',hours*60+mins],
      ['How many seconds is that? Number only.',(hours*60+mins)*60],
      ['Explain both conversions briefly.',[60,hours,mins,hours*60+mins,(hours*60+mins)*60]]]],
    ['data','medium',[
      ['What is the average of '+list.join(', ')+'? Answer only.',n],
      ['And the median of those same numbers? Answer only.',n-2],
      ['Why are they different? One sentence.',[n-2,n,'/middle|sorted|order/']]]],
    ['business','hard',[
      ['A store sells '+qty+' units at $'+p+' each. Each unit costs $'+(p-k)+' to make. Fixed costs are $'+(2*k*k)+'. What is net profit? Number only.',3*k*k],
      ['How many units would break even? Number only.',2*k],
      ['Explain that break-even point in one sentence.',[2*k,2*k*k,k]]]],
    ['structured output','easy',[
      ['Return only JSON with keys city and count. The count is '+n+' and the city is Lima.',{city:'Lima',count:n}],
      ['Keep the same JSON but increment count by two. Return JSON only.',{city:'Lima',count:n+2}]]]
  ];
  // Optional transfer set for model-dependent explanations. Do not turn
  // these into exact-answer rules. Read the entire dialogue when grading.
  if(extended){
    const wait=2+draw(5),limit=20+draw(15);
    const extra=[
      ['writing','easy',[
        ['Rewrite this as a polite request in under 15 words. Send the '+limit+' invoices by Friday.',['/friday/',limit,'/please|could|would/'],'initial'],
        ['Move it to Tuesday and keep the same count. Just give the revised request.',['/tuesday/',limit,'/invoice/'],'follow-up'],
        ['Explain in one sentence what you changed from the first request.',['/tuesday/','/friday/'],'explanation']]],
      ['debugging','medium',[
        ['In Python, what does this print? Output only.\na = ['+limit+']\nb = a\nb.append('+wait+')\nprint(len(a))',2,'initial'],
        ['Explain why that happens in one short sentence.',['/same|alias|reference|share/','/list|object/'],'explanation'],
        ['Explain further. Give the exact replacement for the second line that would keep the original list unchanged and say why. Two sentences at most.',['/copy|\\[:\\]|list\\(a\\)/','/independent|separate|new|copy/'],'explanation']]],
      ['reasoning','hard',[
        ['A screening tool flagged '+limit+' apps. Only '+wait+' of those were actually faulty. Can we tell how many faulty apps were missed? Answer yes or no only.','/^no\\.?$/','initial'],
        ['Explain why in a single sentence.',['/not flagged|unflagged|miss|false negative|total|other|outside|never flagged|didn.t flag/'],'explanation'],
        ['Now we know there were '+(wait+7)+' faulty apps in total, including those already found. How many faulty apps did the tool miss? Number only.',7,'follow-up'],
        ['Walk me through that last calculation in plain English using the numbers. Two sentences at most.',[wait+7,wait,7],'explanation']]]
    ];
    return extra.map(([category,difficulty,rows])=>({category,difficulty,rows}));
  }
  return topics.map(([category,difficulty,rows])=>({category,difficulty,rows}));
}
function matches(actual,expected){
  if(!actual)return false;
  const plain=actual.trim().replace(/\*\*/g,'').replace(/(?<=\d),(?=\d{3}\b)/g,'');
  if(Array.isArray(expected))return expected.every(e=>typeof e==='number'
    ?(plain.match(/\d+(?:\.\d+)?/g)||[]).some(v=>Number(v)===e)
    :new RegExp(e.slice(1,-1),'i').test(plain));
  if(typeof expected==='number')return /^\$?-?\d+(?:\.\d+)?(?: minutes| seconds)?\.?$/.test(plain)&&
    Number(plain.replace(/^\$/,'').replace(/\.$/,'').replace(/ (minutes|seconds)$/,''))===expected;
  if(typeof expected==='object'){
    try{assert.deepStrictEqual(JSON.parse(actual),expected);return true;}catch{return false;}
  }
  if(expected.startsWith('/'))return new RegExp(expected.slice(1,-1),'i').test(plain);
  return plain.replace(/\.$/,'')===expected.replace(/\.$/,'');
}
async function run(){
  const {SCOUT_LOCAL_REASONING_PORT:port,SCOUT_LOCAL_REASONING_KEY:key,SCOUT_LOCAL_PROFILE:profile}=process.env;
  assert(port&&key&&profile&&!process.argv.some(arg=>arg.startsWith('--model=')));
  const root=process.cwd();
  const {browserTest,turn}=require(join(root,'tests/scout-assessment-browser.cjs'));
  const {localReasoning}=await import(join(root,'server/scout/local-reasoning.mjs'));
  const {meetingCalculation}=await import(join(root,'server/meetings/meeting-ask.mjs'));
  const {localMeetingAnswer}=await import(join(root,'server/meetings/scout-room.mjs'));
  const native=global.fetch;let calls;
  global.fetch=async(url,options)=>{
    if(String(url)!=='http://127.0.0.1:'+port+'/v1/chat/completions')return native(url,options);
    const sample={};calls.push(sample);
    const r=await native(url,options);
    const read=r.json.bind(r);
    r.json=async()=>{const raw=await read();sample.input=raw.usage?.prompt_tokens;sample.output=raw.usage?.completion_tokens;
      sample.cached=raw.usage?.prompt_tokens_details?.cached_tokens;return raw;};
    return r;
  };
  const room=localMeetingAnswer(localReasoning(port,key));
  const seed=Number(process.argv[2]||randomInt(2**31));
  const modes=['chat','voice','meeting'];
  const log=obj=>console.log(JSON.stringify(obj));
  log({profile,seed});
  await browserTest(async open=>open(async page=>{
    assert.equal(await page.evaluate(()=>resolvedAssistantModel()),'local');
    const selected=process.argv.slice(3).filter(v=>v!=='--transfer');
    const tasks=cases(seed,process.argv.includes('--transfer'));
    assert(tasks.length&&selected.every(c=>tasks.some(t=>t.category===c)),'Unknown category');
    for(const [index,{category,difficulty,rows}] of tasks.entries()){
      if(selected.length&&!selected.includes(category))continue;
      for(let j=0;j<3;j++){
        const mode=modes[(index+j)%3],history=[];
        for(const [turnIndex,[prompt,expected,kind]] of rows.entries()){
          let text,error;calls=[];
          const start=performance.now();
          try{
            if(mode==='meeting'){
              text=meetingCalculation(prompt,history)??await room({question:prompt,history,signal:AbortSignal.timeout(80000)});
              if(text)history.push({role:'user',content:prompt},{role:'assistant',content:text});
            }else text=await turn(page,prompt,mode==='voice',{followUp:turnIndex>0,requireReply:true});
          }catch(e){error=e.message.slice(0,160);}
          const ms=Math.round(performance.now()-start),ok=!error&&matches(text,expected);
          const type=kind||(!turnIndex?'initial':Array.isArray(expected)?'explanation':'follow-up');
          log({category,difficulty,mode,turnIndex,type,prompt,expected,text,ms,calls,error,ok});
          if(!ok)process.exitCode=1;
        }
      }
    }
  }));
}
module.exports={cases,matches};
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=1;});

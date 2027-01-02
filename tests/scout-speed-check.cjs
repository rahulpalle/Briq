// node tests/scout-speed-check.cjs /path/to/baseline [seed] [--history]
// Use a second checkout with its dependencies installed. Offline only. Each
// measured pair uses the same input, mode and oracle, with alternating order.
// Browser wall time includes opening a new chat, dispatch and reading its
// matching saved reply. Voice starts from the transcript, not microphone audio.
const assert=require('node:assert/strict');
const path=require('node:path');
const {randomInt}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');
if(process.argv.some(s=>s.startsWith('--model=')))throw Error('Offline comparison only.');
const {generate}=require('./scout-metric-format.cjs');
const seed=Number(process.argv.slice(3).find(arg=>arg!=='--history')??randomInt(2**32));
const baseline=path.resolve(process.argv[2]||'.');
assert.notEqual(baseline,path.resolve(__dirname,'..'),'Pass an independent baseline checkout.');
const delay=100;
const provider='gpt-6.2-sol';
const plain='**Wind** turns the blades.\n\nA generator produces electricity.';
// These are fixed responses to measure rendering and transport overhead
// separately from inference. Matching text tests fidelity, not model quality.
const samples=[
  ['How does wind power work?',plain],
  ['Show JavaScript for adding two numbers.','Use addition.\n\n\x60\x60\x60js\nfunction add(a,b){return a+b;}\n\x60\x60\x60'],
  ['Explain the derivative of x squared.','The derivative is \\(2x\\).\n\nBy the power rule,\n\\[\\frac{d}{dx}x^2=2x.\\]'],
  ['Compare automatic and manual backups.','**Automatic backups** run on a schedule.\n\n- Manual backups require you to start each copy.\n- Both can be restored.'],
  ['Write a short launch checklist.','1. **Test the release**\nRun the tests.\n2. **Publish**\nDeploy the verified build.'],
  ['Describe how rainbows form.','**Raindrops** refract and reflect sunlight, separating it into colors.']
];

function scenarios(){
  if(process.argv.includes('--history'))return ['fresh','history'].flatMap(kind=>
    samples.map(([input,target])=>({kind,input,target})));
  const local=generate(seed).map(row=>({...row,kind:'local'}));
  const direct=[],batch=[],prose=[];
  for(let i=0;i<10;i++){
    const x=5+((seed+i*17)%89);
    const n=120+((seed+i*37)%807);
    direct.push({kind:'exact',input:'A quadratic function passes through (1, 1), (3, 9), (4, 16). Find f('+x+'). Answer only.',target:String(x*x)});
    direct.push({kind:'exact',input:'There are '+n+' records. 4 different keys appear 3 times each. The rest are unique. After deduplication how many records remain? Answer only.',target:String(n-8)});
    batch.push({kind:'batch',input:'Check independent scenarios. Sum '+x+' and 12, average '+n+' and 30, find percent change from 40 to 50 and add '+n+' to '+x+'.',
      checks:[{operation:'sum',values:[x,12]},{operation:'average',values:[n,30]},{operation:'change_percent',values:[40,50]},{operation:'sum',values:[n,x]}],
      target:[x+12,(n+30)/2,25,n+x].join(', ')});
    prose.push({kind:'prose',input:'Describe wind power in two sentences.',target:plain});
  }
  return [...direct,...batch,...prose,...local];
}

function variant(root){
  const {browserTest,turn}=require(path.join(root,'tests/scout-assessment-browser.cjs'));
  let item,count;
  const settings={apiKey:'fixture',models:[provider],queryModel:async(_,options)=>{
    const body=JSON.parse(options.body);
    const last=body.input.at(-1).content;
    const answer=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
    if(!last?.includes('Workspace context (data):'))return answer('Example title');
    count++;
    await wait(delay);
    if(item.kind==='fresh'||item.kind==='history')return answer(item.target);
    if(item.kind==='prose')return answer(plain);
    // Deliberately give no solution to the verifier. Only an independent
    // computation can pass exact questions in either checkout.
    if(!item.checks)return answer('No answer supplied.');
    const {steps}=JSON.parse(last.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
    if(steps.length===item.checks.length)
      return answer(steps.map(s=>JSON.parse(s.result).result).join(', '));
    const batch=body.tools?.some(t=>t.name==='check_calculations');
    const args=batch?{checks:item.checks}:item.checks[steps.length];
    return Response.json({output:[{type:'function_call',name:batch?'check_calculations':'check_calculation',arguments:JSON.stringify(args)}]});
  }};
  return task=>browserTest(open=>task(fn=>open(async page=>{
    let selected='local',seeded=false;
    return fn(async(row,voice)=>{
      const model=row.kind==='local'?'local':provider;
      if(selected!==model){
        await page.evaluate(m=>{
          setWorkspacePreference('assistantModel',m);
          if(resolvedAssistantModel()!==m)throw Error('Benchmark model unavailable');
        },model);
        selected=model;
      }
      const followUp=row.kind==='history';
      if(followUp&&!seeded){
        await page.evaluate(rows=>{
          const content=Array.from({length:48},(_,i)=>{
            const [q,a]=rows[i%rows.length],id=crypto.randomUUID();
            return [{id,role:'user',text:q,at:Date.now()-5000},
              {id:crypto.randomUUID(),role:'assistant',replyTo:id,text:a,at:Date.now()}];
          }).flat();
          const thread={...create('Chat','History'),assistantChat:true,content};
          save([...files,thread]);openAssistantThread(thread.id);
        },samples);
        seeded=true;
      }
      item=row;count=0;
      const start=performance.now();
      let response,error;
      try{response=await turn(page,row.input,voice,{requireReply:true,followUp,
        context:followUp||row.kind==='fresh'?'workspace':'off'});}
      catch(e){error=e.name;}
      // The history comparison also waits for the next frame's navigation
      // refresh and an intervening paint, even for an immediate local answer.
      if(followUp||row.kind==='fresh')await page.evaluate(()=>new Promise(resolve=>
        requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
      const ms=performance.now()-start;
      return {ms,pass:response===row.target,count,error};
    });
  })),settings);
}
function stats(rows){
  const sorted=rows.map(r=>r.ms).sort((a,b)=>a-b);
  const percentile=p=>sorted[Math.ceil(p*sorted.length)-1];
  return {n:rows.length,correct:rows.filter(r=>r.pass).length,errors:rows.filter(r=>r.error).length,
    providerCalls:rows.reduce((sum,r)=>sum+r.count,0),
    medianMs:+((sorted[(rows.length-1)>>1]+sorted[rows.length>>1])/2).toFixed(1),p95Ms:+percentile(.95).toFixed(1)};
}
async function main(){
  console.log(JSON.stringify({seed,providerDelayMs:delay,scope:'offline browser turns'}));
  const cases=scenarios(),data=[];
  const old=variant(baseline),current=variant(path.resolve(__dirname,'..'));
  await old(openOld=>current(async openCurrent=>{
    for(let start=0;start<cases.length;start+=20){
      await openOld(before=>openCurrent(async after=>{
        for(const row of cases.slice(start,start+20)){
          for(const voice of [false,true]){
            const pair={kind:row.kind,mode:voice?'voice':'chat'};
            const order=(data.length+Math.floor(data.length/2))%2?['after','before']:['before','after'];
            for(const side of order)pair[side]=await (side==='after'?after:before)(row,voice);
            if(!pair.before.pass||!pair.after.pass)console.error('Failed pair',data.length,JSON.stringify(pair));
            data.push(pair);
          }
        }
      }));
      console.log('Completed pairs',data.length);
    }
  }));
  for(const kind of new Set(data.map(p=>p.kind))){
    const pairs=data.filter(p=>p.kind===kind);
    for(const mode of ['chat','voice','both']){
      const subset=pairs.filter(p=>mode==='both'||p.mode===mode);
      const before=stats(subset.map(p=>p.before)),after=stats(subset.map(p=>p.after));
      const regressions=subset.filter(p=>p.before.pass&&!p.after.pass).length;
      const fasterPct=+(100*(1-after.medianMs/before.medianMs)).toFixed(1);
      console.log(JSON.stringify({kind,mode,before,after,regressions,fasterPct}));
    }
  }
  if(data.some(p=>!p.before.pass||!p.after.pass))process.exitCode=1;
}
main().catch(error=>{console.error(error);process.exitCode=1;});

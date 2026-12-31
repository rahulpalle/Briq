// Public multiple-choice comparison. Only the question goes to each provider.
const fs=require('node:fs'), path=require('node:path'), assert=require('node:assert/strict');
const {createHash}=require('node:crypto');
const hash=x=>createHash('sha256').update(x).digest('hex');
const subjects=['professional_accounting','formal_logic','mmlu-physics','mmlu-computer_science',
  'marketing','public_relations','econometrics','high_school_statistics'];
const models=['openai/gpt-6.3-astra','anthropic/claude-opus-5.6','google/gemini-4-neon','spacexai/grok-4.7'];
async function prepare(dir,seed,count,exclude){
  const seen=new Set(exclude?JSON.parse(fs.readFileSync(path.join(exclude,'pilot.json'))).rows.map(r=>r.id):[]);
  const {questions}=require('../../../tests/scout-exam80.cjs');
  assert(Number.isSafeInteger(count)&&count>0&&count<=80&&seed);
  const groups=await Promise.all(subjects.map(async subject=>{
    const source=await questions(subject);
    return source.slice(0,100).filter(q=>!seen.has(hash(q.input)) && q.input.length<=500 && /^\([A-D]\)$/.test(q.target))
      .sort((a,b)=>hash(seed+a.input).localeCompare(hash(seed+b.input))).map(q=>({subject,...q}));
  }));
  assert(groups.every(g=>g.length>=count));
  const rows=Array.from({length:count},(_,i)=>groups.map(g=>g[i])).flat()
    .map(({subject,input,target})=>({subject,input,target,id:hash(input)}));
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  fs.writeFileSync(path.join(dir,'pilot.json'),JSON.stringify({seed,rows}),{flag:'wx',mode:0o600});
  console.log(rows.length,hash(JSON.stringify(rows)));
}
function openGrade(text,row){
  if(typeof text!=='string'||!text.trim())return false;
  const clean=s=>s.trim().replace(/ Fahrenheit$/,' °F').replace(/(?<=\d),(?=\d{3}(?:\D|$))/g,'');
  if(row.subject==='writing'){
    if(row.family==='release notes'){
      const points=row.target.split('\n').filter(l=>l.startsWith('- ')).map(l=>l.split(' — ').at(-1).replace(/^- /,''));
      return points.every(p=>text.toLowerCase().includes(p.toLowerCase()));
    }
    return text.trim()===row.target;
  }
  if(row.subject==='business'){
    const expected=clean(row.target).match(/-?\d+(?:\.\d+)?/g);
    const actual=clean(text).match(/-?\d+(?:\.\d+)?/g);
    return actual?.length===1&&Number(actual[0])===Number(expected[0])&&
      (!row.target.includes('%')||text.includes('%'))&&/^[\d\s%$.,\-]+(?:units?)?$/i.test(clean(text));
  }
  return clean(text)===clean(row.target);
}
function bank(dir,seed,count){
  const candidates=count===Infinity?require('./cases.cjs').generate(seed).filter(r=>r.kind==='question'):
    require('./transfer.cjs').sample(seed);
  const ordered=[...new Set(candidates.map(r=>r.category))].map(subject=>{
    const pool=candidates.filter(r=>r.category===subject);
    const first=new Set([...new Set(pool.map(r=>r.name))].map(name=>pool.find(r=>r.name===name)));
    return [...first,...pool.filter(r=>!first.has(r))];
  });
  assert(count===Infinity || (Number.isInteger(count)&&count>=1&&count<=16));
  const selected=Array.from({length:count===Infinity?Math.max(...ordered.map(g=>g.length)):count},
    (_,i)=>ordered.map(group=>group[i]).filter(Boolean)).flat();
  const rows=selected.map(r=>({
    kind:'open',subject:r.category,family:r.name,input:r.input,target:r.expected,id:hash(r.input),original:r.id
  }));
  assert.equal(new Set(rows.map(r=>r.id)).size,rows.length);
  fs.mkdirSync(dir,{mode:0o700,recursive:true});
  fs.writeFileSync(path.join(dir,'pilot.json'),JSON.stringify({seed,rows}),{flag:'wx',mode:0o600});
}
function grade(text,target){
  return typeof text==='string' && text.trim().match(/^(?:\(([A-D])\)|([A-D]))\.?$/i)?.slice(1).join('').toUpperCase()===target[1];
}
function writer(dir,name){
  const fd=fs.openSync(path.join(dir,name+'.jsonl'),'wx',0o600);
  return (row,model,text,elapsed,meta={})=>{
    const item={id:row.id,model,subject:row.subject,pass:!meta.error&&(row.kind==='open'?openGrade(text,row):grade(text,row.target)),
      answer:hash(String(text??'')),blank:!text?.trim(),elapsed,...meta};
    fs.writeSync(fd,JSON.stringify(item)+'\n');
    console.log(model,row.subject,item.pass?'ok':meta.error||'miss',elapsed);
  };
}
async function scout(dir,rows){
  assert(process.env.SCOUT_LOCAL_REASONING_PORT && process.env.SCOUT_LOCAL_REASONING_KEY,'Use tools/scout-local.mjs');
  const {browserTest,turn}=require('../../../tests/scout-assessment-browser.cjs');
  const record=writer(dir,'scout');
  await browserTest(async open=>{
    for(const mode of ['chat','call-transcript'])for(let i=0;i<rows.length;i+=12)await open(async p=>{
      for(const row of rows.slice(i,i+12)){
        const t=Date.now();
        try{
          const answer=await turn(p,row.input,mode!=='chat',{requireReply:true});
          record(row,mode,answer,Date.now()-t,{profile:process.env.SCOUT_LOCAL_PROFILE});
        }catch{record(row,mode,null,Date.now()-t,{error:'turn failed'});}
      }
    });
  });
}
// Reserve estimated token spend before *each* request. No billing changes,
// retries, fallback models, custom endpoints, or unbounded calls.
async function live(dir,rows,cap,floor){
  const token=process.env.AI_GATEWAY_API_KEY||process.env.VERCEL_OIDC_TOKEN;
  assert(token && cap>0 && Number.isFinite(cap) && floor>=0 && Number.isFinite(floor));
  const url='https://ai-gateway.vercel.sh/v1/';
  const get=async (route,body)=>{
    const r=await fetch(url+route,{method:body?'POST':'GET',signal:AbortSignal.timeout(90000),redirect:'error',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body&&JSON.stringify(body)});
    const data=await r.json();
    if(!r.ok)throw Object.assign(Error('Gateway '+r.status),{status:r.status,code:String(data.error?.code||data.error?.type||'unknown').replace(/[^\w-]/g,'').slice(0,64)});
    return data;
  };
  const catalog=(await get('models')).data,prices=models.map(id=>{
    const item=catalog.find(m=>m.id===id && m.type==='language');
    assert(item && [item.pricing.input,item.pricing.output].every(n=>Number.isFinite(+n)&&+n>0),'No price for '+id);
    return item.pricing;
  });
  const files=fs.readdirSync(dir).filter(f=>/^(gateway|remaining|run-\d+)\.jsonl$/.test(f));
  const first=files.flatMap(f=>fs.readFileSync(path.join(dir,f),'utf8').split('\n').filter(Boolean).map(l=>JSON.parse(l)));
  const done=new Set();
  for(const r of first){
    const key=r.id+'/'+r.model;
    assert(!done.has(key)&&models.includes(r.model)&&rows.some(row=>row.id===r.id));
    assert(Number.isFinite(r.reservedUSD)&&r.reservedUSD>0,'Missing or invalid reservation');
    assert(r.costUSD==null || (Number.isFinite(r.costUSD)&&r.costUSD>=0),'Invalid cost');
    done.add(key);
  }
  const record=writer(dir,'run-'+Date.now());
  const max=768,system=rows[0].kind==='open'?
    'Return only the final value or requested document, without introductory prose or code fences. Use ISO dates. Preserve units on conversions (°F for Fahrenheit) and distance (km). Give only the number when the question specifies the unit. For business results include currency or percent as appropriate. Numbered lists use 1. and bullets use a hyphen. For release notes preserve commit descriptions.':
    'Choose the best answer. Reply only with its letter in parentheses, e.g. (B).';
  let reserved=first.reduce((s,r)=>s+Math.max(r.reservedUSD,r.costUSD||0),0);
  const blocked=new Set();
  for(const row of rows){
    assert.equal(hash(row.input),row.id);
    const allowance=i=>Buffer.byteLength(row.input+system)+(models[i].startsWith('spacexai/')?4096:1024);
    const estimates=prices.map((p,i)=>allowance(i)*p.input+max*p.output);
    const round=estimates.reduce((n,v,i)=>n+(done.has(row.id+'/'+models[i])?0:v),0);
    if(reserved+round>cap || blocked.size===models.length)break;
    for(const [i,model] of models.entries()){
      if(blocked.has(model)||done.has(row.id+'/'+model))continue;
      const balance=Number((await get('credits')).balance);
      // Some providers also bill hidden reasoning beyond the visible text limit.
      const headroom=model.startsWith('spacexai/')?0.42:0.20;
      if(!Number.isFinite(balance)||balance-estimates[i]<floor+headroom || reserved+estimates[i]+headroom>cap)return;
      reserved+=estimates[i];
      const t=Date.now();
      try{
        const data=await get('chat/completions',{model,max_tokens:max,messages:[{role:'system',content:system},{role:'user',content:row.input}]});
        const c=data.choices?.[0],usage=data.usage,actual=data.model;
        const error=c?.finish_reason!=='stop'?'incomplete':typeof c?.message?.content!=='string'?'no text':undefined;
        record(row,model,c?.message?.content||'',Date.now()-t,{actual,error,input:usage?.prompt_tokens,output:usage?.completion_tokens,
          reservedUSD:estimates[i],costUSD:usage?.cost??null});
        if(actual!==model || !usage || !Number.isFinite(usage.cost) || usage.cost<0)return;
        reserved+=Math.max(0,usage.cost-estimates[i]);
        if(usage.cost>estimates[i]+headroom)return;
      }catch(e){
        record(row,model,'',Date.now()-t,{error:'Gateway '+(e.status||'unavailable')+' '+(e.code||''),reservedUSD:estimates[i]});
        if(e.name==='TimeoutError')continue;
        if(!e.status||e.status===401)return;
        blocked.add(model);
      }
    }
  }
  console.log('Reserved USD',reserved);
}
module.exports={grade,models,prepare,scout,openGrade,bank};
if(require.main===module)(async()=>{
  const [cmd,dir,a,b]=process.argv.slice(2);
  if(cmd==='bank')return bank(dir,Number(a),b==='all'?Infinity:Number(b));
  if(cmd==='prepare')return prepare(dir,a,Number(b),process.argv[6]);
  const {rows}=JSON.parse(fs.readFileSync(path.join(dir,'pilot.json')));
  if(cmd==='scout')return scout(dir,rows);
  if(cmd==='live')return live(dir,rows,Number(a),Number(b));
  throw Error('Choose prepare, bank, scout or live');
})().catch(e=>{console.error(e.message);process.exitCode=1;});

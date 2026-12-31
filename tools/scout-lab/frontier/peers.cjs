// Independent no-tool trial. Only send task bytes reproducible from the public generator.
// Require a fresh output file. Preserve partial results, never retry a missing response.
const {generate,digest,grade}=require('./bank.cjs'),fs=require('node:fs'),assert=require('node:assert/strict');
const {models}=require('../arena/pilot.cjs');
async function run(bank,out,limit,reserve){
  const token=process.env.AI_GATEWAY_API_KEY||process.env.VERCEL_OIDC_TOKEN;
  assert(token&&Number.isFinite(limit)&&limit>0&&Number.isFinite(reserve)&&reserve>=0);
  const {rows,seed}=JSON.parse(fs.readFileSync(bank));
  assert.deepEqual(rows,generate(seed));
  const request=async(name,params)=>{
    const response=await fetch('https://ai-gateway.vercel.sh/v1/'+name,{method:params?'POST':'GET',
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},redirect:'error',signal:AbortSignal.timeout(45000),
      body:params&&JSON.stringify(params)});
    if(!response.ok)throw Error('HTTP '+response.status);
    return response.json();
  };
  const balance=async()=>{const v=Number((await request('credits')).balance);assert(Number.isFinite(v));return v;};
  const initial=await balance(),floor=Math.max(reserve,initial-limit);
  const catalog=(await request('models')).data;
  const pricing=models.map(id=>catalog.find(m=>m.id===id&&m.type==='language')?.pricing);
  assert(pricing.every(p=>[p?.input,p?.output].every(n=>Number.isFinite(+n)&&+n>0)));
  const fd=fs.openSync(out,'wx',0o600);
  let spent=0;
  try{
    // Start with a short-answer pair. More expensive models use the same questions
    // only if the whole earlier pair has completed and there is enough headroom.
    for(const group of [[0,1],[2],[3]])for(const {id,i,input,target} of rows)for(const k of group){
      const model=models[k],p=pricing[k],max_tokens=384;
      const estimate=(Buffer.byteLength(input)+600)*Number(p.input)+max_tokens*Number(p.output);
      const headroom=k===3?0.48:0.28;
      if(spent+headroom+estimate>limit || await balance()<floor+headroom+estimate)return;
      const start=Date.now();
      let result={id,i,model,pass:false};
      try{
        const res=await request('chat/completions',{model,max_tokens,messages:[{role:'user',content:input}]});
        const choice=res.choices?.[0],answer=choice?.message?.content,cost=res.usage?.cost;
        if(res.model!==model||!Number.isFinite(cost)||cost<0)throw Error('Unverified usage or model');
        spent+=cost;
        const complete=choice?.finish_reason==='stop'&&typeof answer==='string'&&answer.trim().length>0;
        result={...result,pass:!!complete&&grade(answer,target),answer:digest(String(answer||'')),cost,
          error:complete?undefined:'incomplete'};
        if(cost>estimate+headroom)return;
      }catch(e){result.error=e.name==='TimeoutError'?'timeout':'request failed';return;}
      finally{
        result.elapsed=Date.now()-start;fs.writeSync(fd,JSON.stringify(result)+'\n');
        console.log(model,i,result.error??result.pass,spent.toFixed(5));
      }
    }
  }finally{fs.closeSync(fd);console.log('Opening',initial,'Reported',spent,'Latest',await balance());}
}
if(require.main===module)run(process.argv[2],process.argv[3],Number(process.argv[4]),Number(process.argv[5])).catch(e=>{console.error(e.message);process.exitCode=1});

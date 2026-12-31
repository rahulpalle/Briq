// Paired direct-model scoring on public questions only. Never resubmit a recorded pair.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {gateway}=require('../frontier/gateway.cjs');
const {models}=require('../arena/pilot.cjs');
const {digest}=require('../frontier/bank.cjs');
function alternate(root){
  const banks=['first','holdout'].map(phase=>{
    const data=JSON.parse(fs.readFileSync(path.join(root,phase+'.json')));
    assert.equal(data.phase,phase);
    assert(data.rows.every(t=>t.input===t.prefix+t.question&&t.id===digest(t.input)&&Buffer.byteLength(t.input)<=1000));
    return data.rows.map(t=>({phase,id:t.id,input:t.input,i:t.i}));
  });
  assert.equal(banks[0].length,banks[1].length);
  const queue=[];
  for(let i=0;i<banks[0].length;i+=6)for(const bank of banks)queue.push(...bank.slice(i,i+6));
  assert.equal(new Set(queue.map(t=>t.id)).size,queue.length);
  return queue;
}
async function run(root,budget,reserve){
  assert(Number.isFinite(budget)&&budget>0&&Number.isFinite(reserve)&&reserve>=0);
  const queue=alternate(root),file=path.join(root,'direct.jsonl');
  const token=process.env.AI_GATEWAY_API_KEY||process.env.VERCEL_OIDC_TOKEN;
  assert(token);
  async function get(route){
    const r=await fetch('https://ai-gateway.vercel.sh/v1/'+route,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(20000)});
    assert(r.ok);return r.json();
  }
  const balance=async()=>{const n=Number((await get('credits')).balance);assert(Number.isFinite(n));return n;};
  const catalog=(await get('models')).data;
  const bounds=models.map(model=>{
    const p=catalog.find(t=>t.id===model).pricing;
    assert(+p.input>0&&+p.output>0);
    // Reserve for input framing, the response and separately billed reasoning.
    // A provider exceeded the original three-cent allowance on a prior request.
    const margin=model.startsWith('spacexai/') ? .09 : .03;
    return Math.max(margin,2048*Number(p.input)+1024*Number(p.output)+.01);
  });
  const pair=bounds.reduce((a,b)=>a+b,0);
  const before=await balance();
  const lines=fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse):[];
  const already=lines.length/(models.length+1);
  assert(Number.isInteger(already),'Do not automatically retry a partially billed batch');
  let previous=0;
  for(const q of queue.slice(0,already)){
    const replies=lines.filter(r=>r.source===q.id);
    assert(lines.filter(r=>r.start===q.id).length===1);
    assert.deepEqual(replies.map(r=>r.model).sort(),[...models].sort());
    for(const r of replies){assert(Number.isFinite(r.cost));previous+=r.cost;}
  }
  const limit=Math.min(budget-previous,before-reserve);
  assert(limit>=pair,'Insufficient credit for a complete matched question');
  const client=await gateway(limit,reserve,{timeout:180000,extended:true});
  const fd=fs.openSync(file,already?'a':'wx',0o600);
  let spent=0,done=0;
  try{
    console.log('Opening',before,'Cap',limit,'Reserved per question',pair);
    for(const item of queue.slice(already)){
      const remaining=Math.min(limit-spent,(await balance())-reserve);
      if(remaining<pair)break;
      fs.writeSync(fd,JSON.stringify({start:item.id,phase:item.phase,reserved:pair})+'\n');
      const recs=await Promise.all(models.map(async(model,i)=>{
        const rec={max_tokens:1024,effort:'low',mode:model,model,source:item.id,i:item.i,phase:item.phase};
        try{
          rec.reply=await client.answer(rec,item.input)||'';
          if(!rec.reply.trim()||rec.finish!=='stop')rec.error='incomplete';
        }catch{
          rec.error='request failed';
          rec.cost=bounds[i];rec.estimated=true;
        }
        fs.writeSync(fd,JSON.stringify(rec)+'\n');
        return rec;
      }));
      spent+=recs.reduce((a,r)=>a+r.cost,0);
      console.log(++done,item.phase,'accounted',spent.toFixed(6));
      if(recs.some((r,i)=>r.estimated||r.cost>bounds[i]))break;
    }
  }finally{
    fs.closeSync(fd);
    const summary={before,limit,already,previous,done,spent,after:await balance()};
    fs.writeFileSync(path.join(root,'direct-cost-'+already+'.json'),JSON.stringify(summary),{flag:'wx',mode:0o600});
    console.log(summary);
  }
}
module.exports={alternate};
if(require.main===module)run(process.argv[2],Number(process.argv[3]),Number(process.argv[4])).catch(e=>{console.error(e.name,e.code||'stopped');process.exitCode=1});

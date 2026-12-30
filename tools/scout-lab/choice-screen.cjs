// Independent screen before the full browser trials. The two handlers see
// the same development prompts. No partial or first-pass text is persisted.
const {Readable}=require('node:stream'),{EventEmitter}=require('node:events');
const {readFileSync}=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {hash}=require('../../tests/scout-exam100.cjs');
const {SCOUT_LOCAL_REASONING_PORT:port,SCOUT_LOCAL_REASONING_KEY:key}=process.env;
async function screen(directory,input){
  const {localReasoning}=require(path.resolve(directory,'server/scout/local-reasoning.mjs'));
  const req=Readable.from([Buffer.from(JSON.stringify({prompt:input}))]);
  req.method='POST';req.headers={'content-type':'application/json'};
  let generated=0,probabilities=0,calculated=false,second=false;
  const handler=localReasoning(port,key,async(url,opts)=>{
    const packet=JSON.parse(opts.body);
    const res=await fetch(url,opts);
    if(!res.ok)return res;
    const data=await res.json();
    if(data.choices?.[0]?.logprobs?.content?.[0]?.top_logprobs?.length)probabilities++;
    generated++;
    if(packet.max_tokens===96){
      if(generated===1)calculated=true;
      else second=true;
    }
    return {ok:true,json:async()=>data};
  });
  const response=await handler(req,new EventEmitter(),(status,r)=>({status,text:r.text}));
  return {...response,generated,probabilities,calculated,second};
}
async function main(){
  const [base,data]=process.argv.slice(2);
  assert(key&&port&&process.env.SCOUT_LOCAL_PROFILE==='qwen35-9b-q6');
  const records=readFileSync(path.resolve(data,'dev.jsonl'));
  const manifest=JSON.parse(readFileSync(path.resolve(data,'manifest.json')));
  assert.equal(hash(records),manifest.splits.dev.sha256);
  const items=records.toString().trim().split('\n').map(JSON.parse);
  const rows=[];
  let i=0;
  await Promise.all(Array.from({length:4},async()=>{
    while(i<items.length){
      const {id,input,y}=items[i++];
      const reference=await screen(base,input);
      const current=await screen(process.cwd(),input);
      const expected='('+String.fromCharCode(65+y)+')';
      rows.push({id,prior:reference.text===expected,current:current.text===expected,error:reference.status!==200||current.status!==200,
        second:current.second,calculated:current.calculated,probabilities:current.probabilities});
      if(rows.length%10===0)console.log(new Date().toISOString(),rows.length);
    }
  }));
  const stats={};
  for(const [name,subset] of Object.entries({all:rows,computed:rows.filter(r=>r.calculated),close:rows.filter(r=>r.second)})){
    const count=key=>subset.filter(r=>r[key]).length;
    stats[name]={total:subset.length,prior:count('prior'),current:count('current'),errors:count('error'),scores:count('probabilities')};
  }
  assert.equal(rows.length,items.length);
  console.log(JSON.stringify(stats));
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});

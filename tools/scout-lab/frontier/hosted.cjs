// Bring-up for Scout's hosted routes, with agent permissions disabled and
// identical questions across text paths. Only submit synthetic test data.
const fs=require('node:fs'),assert=require('node:assert/strict'),path=require('node:path');
const {ask}=require('../arena/candidate.cjs');
const {generate,grade,digest}=require('./bank.cjs');
const model='anthropic/claude-opus-5.6';
async function run(root,limit,reserve,base=false){
  const token=process.env.AI_GATEWAY_API_KEY||process.env.VERCEL_OIDC_TOKEN;
  assert(token && Number.isFinite(reserve) && reserve>=0 && Number.isFinite(limit) && limit>0);
  const load=file=>JSON.parse(fs.readFileSync(path.join(root,file)));
  const {rows,seed}=load('blind.json');
  const speech=fs.readFileSync(path.join(root,base?'spoken-base.json':'spoken.json'));
  if(base)assert.equal(digest(speech),'67a1ea79cd5a9eaac8844ac3ba86ddf98554d904de9eafc5f672438a513daf1d');
  const spoken=JSON.parse(speech);
  assert.deepEqual(rows,generate(seed));assert.equal(spoken.seed,seed);
  const url='https://ai-gateway.vercel.sh/v1/';
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const get=async name=>{
    const res=await fetch(url+name,{redirect:'error',headers,signal:AbortSignal.timeout(15000)});
    assert(res.ok);return res.json();
  };
  const balance=async()=>{const n=Number((await get('credits')).balance); assert(Number.isFinite(n));return n;};
  const before=await balance(),floor=Math.max(reserve,before-limit);
  const rate=(await get('models')).data.find(m=>m.id===model).pricing;
  assert(+rate.input>0&&+rate.input<=.000004&&+rate.output>0&&+rate.output<=.000020);
  const fd=fs.openSync(path.join(root,base?'hosted-base.jsonl':'hosted.jsonl'),'wx',0o600);
  let used=0;
  try{
    for(const modes of base?[['audio']]:[['chat','call','meeting'],['audio']])for(const {input,id,i,target} of rows)for(const mode of modes){
      const sample=spoken.rows[i];
      assert(sample.source===id && sample.id===digest(sample.input)&&sample.input.length<=500);
      const prompt=mode==='audio'?sample.input:input;
      if(used+.21>limit || await balance()<floor+.21)return;
      let called=false,complete=false,reported=false;
      const start=Date.now(),r={i,id,mode,model,pass:false,...(base?{inputHash:sample.id}:{})};
      try{
        const response=prompt && await ask(prompt,mode==='audio'?'call':mode,async(endpoint,opts)=>{
          assert.equal(endpoint,'https://api.anthropic.com/v1/messages');
          const body=JSON.parse(opts.body);
          assert(!called&&body.model==='claude-opus-5-6'&&body.messages.length===1);
          called=true;
          delete body.tools;delete body.tool_choice;
          body.model=model;body.max_tokens=384;
          const json=JSON.stringify(body);
          assert(Buffer.byteLength(json)<18000);
          const res=await fetch(url+'messages',{method:'POST',body:json,headers,redirect:'error',signal:opts.signal});
          const data=await res.clone().json();
          assert(res.ok&&data.model===model);
          const {input_tokens:a,output_tokens:b}=data.usage;
          assert(Number.isSafeInteger(a)&&a>0&&Number.isSafeInteger(b)&&b>=0);
          r.estimatedUSD=a*rate.input+b*rate.output;
          used+=r.estimatedUSD;
          reported=true;
          complete=data.stop_reason==='end_turn';
          return res;
        });
        r.answer=digest(String(response||''));
        if(!reported||!complete||!response)r.error='incomplete';
        else r.pass=grade(response,target);
      }catch{r.error='request failed';}
      r.elapsed=Date.now()-start;
      fs.writeSync(fd,JSON.stringify(r)+'\n');console.log(i,mode,r.error||r.pass,used.toFixed(4));
      if(!reported || r.estimatedUSD>.15)return;
    }
  }finally{fs.closeSync(fd);console.log('Opening',before,'Estimated',used,'Latest',await balance());}
}
if(require.main===module)run(process.argv[2],Number(process.argv[3]),Number(process.argv[4]),process.argv[5]==='--base').catch(e=>{console.error(e.message);process.exitCode=1});

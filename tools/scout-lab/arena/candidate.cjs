// Compare an opt-in hosted Scout configuration through the real server handlers.
// Uses a new handler per turn. No personal connection, workspace, actions or account data.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {EventEmitter}=require('node:events'),{createHash}=require('node:crypto');
const {grade}=require('./pilot.cjs');
const model='claude-opus-5-6',provider='anthropic/claude-opus-5.6';
async function ask(question,mode,queryModel){
  const {sharedMeetingAnswer}=await import('../../../server/meetings/scout-room.mjs');
  const {createScoutHandler}=await import('../../../server/scout/scout-server.mjs');
  const config={anthropicKey:'benchmark-transport',models:[model],queryModel};
  const handle=createScoutHandler(config);
  if(mode==='meeting'){
    return sharedMeetingAnswer(handle,[model],config)({question,entries:[],history:[],signal:AbortSignal.timeout(55000),spoken:true});
  }
  const body={model,voiceCall:mode==='call',context:'',messages:[{role:'user',content:question}],
    suiteAgent:false,allowRead:false,allowFileEdit:false,allowActions:false,connectedApps:[]};
  let result;
  await handle({method:'POST',headers:{'content-type':'application/json'},body},new EventEmitter(),'/api/assistant',
    (status,data)=>{if(status===200)result=data.text;});
  return result;
}
async function run(dir,floor,limit){
  assert(Number.isFinite(floor)&&floor>=0 && Number.isInteger(limit)&&limit>0);
  const key=process.env.AI_GATEWAY_API_KEY||process.env.VERCEL_OIDC_TOKEN;
  assert(key);
  const gateway='https://ai-gateway.vercel.sh/v1/';
  const headers={Authorization:'Bearer '+key,'Content-Type':'application/json'};
  async function read(endpoint){
    const response=await fetch(gateway+endpoint,{headers,redirect:'error',signal:AbortSignal.timeout(15000)});
    assert(response.ok);
    return response.json();
  }
  const item=(await read('models')).data.find(m=>m.id===provider);
  assert(item && +item.pricing.input>0 && +item.pricing.input<=0.000004 && +item.pricing.output>0 && +item.pricing.output<=0.000020);
  const rows=JSON.parse(fs.readFileSync(path.join(dir,'pilot.json'))).rows.slice(0,limit);
  const file=path.join(dir,'candidate.jsonl');
  const done=new Set(fs.existsSync(file)?fs.readFileSync(file,'utf8').split('\n').filter(Boolean).map(line=>{
    const r=JSON.parse(line);return r.model+r.id;
  }):[]);
  for(const row of rows)for(const mode of ['chat','call','meeting']){
    const label='scout-'+mode;
    if(done.has(label+row.id))continue;
    assert.equal(createHash('sha256').update(row.input).digest('hex'),row.id);
    let meta={},calls=0;
    const balance=Number((await read('credits')).balance);
    if(!Number.isFinite(balance)||balance<floor+0.25)return;
    const t=Date.now();
    const response=await ask(row.input,mode,async(url,opts)=>{
      assert.equal(url,'https://api.anthropic.com/v1/messages');
      const body=JSON.parse(opts.body);
      assert.equal(body.model,model);
      assert(body.messages.length===1 && ++calls===1);
      // Match the other no-tool runs. Never forward a Scout tool definition.
      delete body.tools;
      delete body.tool_choice;
      body.max_tokens=768;
      body.model=provider;
      body.system+='\nChoose the best answer. Reply only with its letter in parentheses, e.g. (B).';
      const json=JSON.stringify(body);
      assert(Buffer.byteLength(json)<18000);
      const res=await fetch(gateway+'messages',{method:'POST',headers,body:json,redirect:'error',signal:opts.signal});
      const data=await res.clone().json();
      meta={status:res.status,actual:data.model,input:data.usage?.input_tokens,output:data.usage?.output_tokens,stop:data.stop_reason};
      return res;
    });
    const error=meta.status!==200?'transport':meta.stop!=='end_turn'?'incomplete':!response?'no reply':undefined;
    const record={model:label,provider,id:row.id,subject:row.subject,pass:!error&&grade(response,row.target),
      elapsed:Date.now()-t,blank:!response,error,...meta};
    fs.appendFileSync(file,JSON.stringify(record)+'\n',{mode:0o600});
    console.log(mode,row.subject,record.pass,meta.status,meta.actual,meta.input,meta.output,error||'');
    if(!meta.status||meta.status!==200||!meta.actual||!meta.input||!meta.output)return;
  }
}
module.exports={ask};
if(require.main===module)run(process.argv[2],Number(process.argv[3]),Number(process.argv[4])).catch(e=>{console.error(e.message);process.exitCode=1;});

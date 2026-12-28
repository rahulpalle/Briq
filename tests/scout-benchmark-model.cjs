// Browser benchmarks run offline by default. A provider requires explicit CLI selection.
const arg=process.argv.find(a=>a.startsWith('--model='))
const model=arg?arg.slice(8):'local'
if(!/^[a-zA-Z0-9._-]+$/.test(model))throw Error('Choose a valid model ID.')
const routed=model==='auto'?(process.env.SYNCHRONOUS_MODELS||'').split(',').map(s=>s.trim()).filter(Boolean):[model]
if(!routed.length || routed.some(m=>!/^[a-zA-Z0-9._-]+$/.test(m)||m==='auto'||(m==='local'&&model!=='local')))
 throw Error('Supply the exact available model IDs in SYNCHRONOUS_MODELS for Auto.')
const settings={apiKey:'',geminiKey:'',anthropicKey:'',models:[]}
if(model!=='local')for(const id of routed){
 const key=id.startsWith('claude-')?'anthropicKey':id.startsWith('gemini-')?'geminiKey':'apiKey'
 const env={apiKey:'OPENAI_API_KEY',anthropicKey:'ANTHROPIC_API_KEY',geminiKey:'GEMINI_API_KEY'}[key]
 if(!process.env[env])throw Error('Missing '+env+'. Refusing to substitute another model.')
 settings[key]=process.env[env];settings.models.push(id)
}

const usage=[];
let calls=0;
const rates=JSON.parse(process.env.SCOUT_TOKEN_RATES||'{}');
settings.assistantUsage={read:async()=>usage.slice(),record:async(account,row)=>usage.push(row)};
settings.queryModel=async(url,opts)=>{
  if(model==='local')throw Error('No provider allowed');
  calls++;
  return fetch(url,opts);
};
function reset(){calls=0;usage.length=0;}
function measurement(){
  return {providerCalls:calls,usage:usage.map(({model,input,cached,output,reasoning,measured})=>({model,input,cached,output,reasoning,measured}))};
}
function aggregate(results){
  const totals=results.flatMap(r=>r.usage||[]).reduce((acc,row)=>{
    const v=acc[row.model]??={input:0,output:0,cached:0,reasoning:0,measured:0,requests:0}
    for(const metric of ['input','output','cached','reasoning','measured'])v[metric]+=row[metric]||0
    v.requests++
    return acc
  },Object.create(null))
  // User-supplied USD per million tokens. Missing usage must never look free.
  for(const [id,row] of Object.entries(totals)){
    const rate=rates?.[id];
    row.estimatedTokenUSD=rate && row.requests===row.measured &&
      [rate.input,rate.cached,rate.output].every(v=>Number.isFinite(v)&&v>=0)
        ? ((row.input-row.cached)*rate.input+row.cached*rate.cached+row.output*rate.output)/1e6 : null;
  }
  return totals;
}
async function select(page){
  await page.evaluate(async m=>{
    await loadAssistantModels();
    setWorkspacePreference('assistantContext','workspace');
    setWorkspacePreference('assistantModel',m==='auto'?':auto':m);
    if(m==='auto'?resolvedAssistantModel()==='local':resolvedAssistantModel()!==m)throw Error('Selected model unavailable');
  },model);
}
module.exports={model,settings,reset,measurement,aggregate,select};

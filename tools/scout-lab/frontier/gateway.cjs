const assert=require('node:assert/strict');
const {ask}=require('../arena/candidate.cjs'),{models}=require('../arena/pilot.cjs');

async function gateway(limit,floor,{timeout=65000,extended=false}={}){
  const token=process.env.AI_GATEWAY_API_KEY||process.env.VERCEL_OIDC_TOKEN;
  assert(token&&Number.isFinite(limit)&&limit>0&&Number.isFinite(floor)&&floor>=0);
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  const get=async(route,body)=>fetch('https://ai-gateway.vercel.sh/v1/'+route,{
    method:body?'POST':'GET',redirect:'error',headers,body:body&&JSON.stringify(body),signal:AbortSignal.timeout(timeout)
  });
  const balance=async()=>{
    const res=await get('credits');assert(res.ok);
    const n=Number((await res.json()).balance);assert(Number.isFinite(n));return n;
  };
  const initial=await balance(),catalog=(await (await get('models')).json()).data;
  const price=id=>{
    const p=catalog.find(x=>x.id===id).pricing;
    assert(+p.input>0&&+p.input<=0.000012&&+p.output>0&&+p.output<=0.000060);
    return p;
  };
  let used=0;
  const reserve=Math.max(floor,initial-limit);
  async function available(){
    return used+.14<=limit && (await balance())>=reserve+.14;
  }
  // For short, single direct requests only. The catalog checks above cap
  // a 2,000-token prompt plus 384 completion tokens below five cents.
  async function availableDirect(model,input,byRate=false){
    const rate=price(model);
    assert(models.includes(model)&&Buffer.byteLength(input)<550);
    // For matched sets, reserve the same token bounds using this model's
    // actual catalog rates, rounded up with a buffer to the next cent.
    const hold=byRate&&!extended?Math.ceil((2000*rate.input+384*rate.output+.001)*100)/100:.05;
    return used+hold<=limit && (await balance())>=reserve+hold;
  }
  async function answer(record,input){
    const {mode,model}=record;
    const hosted=!mode.includes('/'),rate=price(model);
    assert(model===(hosted?models[1]:mode)&&models.includes(model));
    let output='',cost,calls=0;
    if(hosted)output=await ask(input,mode,async(endpoint,opts)=>{
      const body=JSON.parse(opts.body);
      assert(endpoint==='https://api.anthropic.com/v1/messages'&&body.messages.length===1&&++calls===1);
      body.model=model;body.max_tokens=384;delete body.tools;delete body.tool_choice;
      assert(Buffer.byteLength(JSON.stringify(body))<18000 && +rate.input<=.000004);
      const res=await get('messages',body),data=await res.clone().json();
      record.status=res.status;record.finish=data.stop_reason;
      assert(res.ok&&data.model===model);
      cost=data.usage.input_tokens*rate.input+data.usage.output_tokens*rate.output;
      return res;
    });
    else{
      assert(Buffer.byteLength(input)<2000);
      const settings=extended?{max_tokens:1024,reasoning_effort:'low'}:{max_tokens:384};
      const res=await get('chat/completions',{model,...settings,messages:[{role:'user',content:input}]});
      const data=await res.json();assert(res.ok&&data.model===model);
      record.finish=data.choices[0]?.finish_reason;cost=data.usage.cost;output=data.choices[0]?.message?.content;
    }
    assert(Number.isFinite(cost)&&cost>=0);
    record.cost=cost;used+=cost;
    assert(cost<.14);
    return output;
  }
  function reserveTimeout(input){
    // Only for direct short public prompts. Hold back 384 output tokens plus
    // at least 2,000 input tokens at the previously checked maximum rates.
    assert(Buffer.byteLength(input)<550);
    used+=.05;
  }
  return {available,availableDirect,answer,reserveTimeout,summary: async()=>console.log('Opening',initial,'Estimated',used,'Latest',await balance())};
}
module.exports={gateway};

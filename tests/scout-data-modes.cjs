// Real app, encrypted connection store and hosted-model protocol. Both
// outside APIs are replaced at the network boundary.
const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const key='fixture-readonly',workspace={context:'workspace'};
let reads=0;
const calls=[];
const settings={apiKey:'fixture',models:['gpt-5-mini'],
  agentFetch:async value=>{
    const url=new URL(value);
    if(url.hostname==='www.ecb.europa.eu')return new Response("<Cube time='2025-01-07'><Cube currency='USD' rate='1.12'/></Cube>");
    assert.equal(url.hostname,'graph.facebook.com');
    if(!url.pathname.endsWith('/media'))return Response.json({id:'123456',username:'studio'});
    if(url.searchParams.get('limit')==='1')return Response.json({data:[]});
    reads++;
    return Response.json({data:[{id:'post',caption:'New launch',like_count:73,timestamp:new Date(Date.now()-30000).toISOString()}]});
  },
  queryModel:async(url,init)=>{
    const p=JSON.parse(init.body);
    calls.push({offered:p.tools?.some(t=>t.name==='read_app')||false,material:init.body});
    const answer=text=>Response.json({output:[{content:[{type:'output_text',text}]}]});
    if(!calls.at(-1).offered)return answer('No app offered.');
    if(init.body.includes('Tool result read_app'))return answer(init.body.includes('New launch')?'Found the launch.':'Missing post.');
    return Response.json({output:[{type:'function_call',name:'read_app',arguments:JSON.stringify({app:'app1',topic:'posts',period:'last_7_days',find:''})}]});
  }};
browserTest(open=>open(async page=>{
  await page.evaluate(async key=>{
    await agentAutomation.request('connect',{type:'instagram',name:'Studio',values:{key,id:'123456'}},currentMessagesWorkspace());
  },key);
  for(const voice of [false,true]){
    await page.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    assert.match(await turn(page,'Show my Instagram posts',voice,workspace),/73 likes/);
    assert.match(await turn(page,'What about yesterday?',!voice,{...workspace,followUp:true}),/yesterday.*\s+0 posts/);
    assert.match(await turn(page,'Convert 100 EUR to USD',voice,workspace),/112 USD/);
    await page.evaluate(()=>setWorkspacePreference('assistantModel','gpt-5-mini'));
    const before=reads;
    assert.match(await turn(page,'Analyze my Instagram posts and suggest a launch strategy',voice,workspace),/Found the launch/);
    assert.equal(reads,before+1);
    assert.equal(calls.at(-1).offered,true);
    await turn(page,'Summarize my Instagram posts',voice);
    await turn(page,'Explain gross margin',voice,workspace);
    assert.equal(reads,before+1);
    assert.equal(calls.at(-1).offered,false);
    assert(!JSON.stringify(calls).includes(key));
    console.log('PASS',voice?'voice':'text','read, cross-mode time correction, exchange rate, model tool use and scope isolation');
  }
}),settings).catch(e=>{console.error(e);process.exitCode=1;});

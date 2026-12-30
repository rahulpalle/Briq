const test=require('node:test'),vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
function setup(){
  const apps=['instagram','facebook','airtable','api','alphavantage'].map(type=>({type,id:type,kind:'data',name:'Team '+type,service:type}));
  const calls=[];
  const data={instagram:{matchingPosts:10},facebook:{matchingPosts:2},airtable:{count:1,records:[{title:'Blue'}]},
    api:{data:{count:93,apiKey:'PRIVATE'}},alphavantage:{symbol:'XYZ',price:12,asOf:'2026-10-10',stale:true}};
  const mocks={URL,agentConnect:{supported:()=>true,load:async()=>({apps})},currentMessagesWorkspace:()=>'',setAssistantProgress(){},
    scoutCheckReading:r=>r.signal.throwIfAborted(),agentAutomation:{request:async(action,args)=>{
      assert.equal(action,'scout-read');calls.push(args);
      if(args.kind==='treasury')return {asOf:'2026-12-25',rates:{'10YEAR':4.25,'2YEAR':4.1},url:'https://home.treasury.gov/'};
      return data[args.id];
    }}};
  const {ask,types}=vm.runInNewContext(fs.readFileSync('src/features/scout/scout-connectors.js','utf8')+
    '\n;({ask:scoutReferenceAnswer,types:scoutNamedApps})',mocks);
  const request={thread:{},signal:new AbortController().signal};
  return {apps,calls,types,request,ask:(text,last)=>ask(text,request,{mode:'workspace'},'local',last)};
}
test('source requests respect quoting, exclusions, and topic boundaries',async()=>{
  const {types,ask,calls}=setup();
  for(const prompt of ['Without Instagram posts','Don’t use Facebook','Write "read my GitHub issues"','Summarize this\nread HubSpot','See https://instagram.com/example'])
    assert.equal(types(prompt).length,0,prompt);
  for(const prompt of ['What is the price of tea?', 'What is Instagram?', 'Write a Facebook post', 'Send a summary of my Instagram posts'])
    assert.equal(await ask(prompt),undefined,prompt);
  assert.equal(calls.length,0);
});
test('time follow-up uses the current grant only, no stale connection or new side effect',async()=>{
  const {apps,request,ask,calls}=setup();
  assert.match(await ask('Check my Instagram feed for the last 30 days'),/10 posts/);
  const last={referenceQuery:request.referenceQuery};
  assert.match(await ask('What about yesterday?',last),/yesterday/);
  assert.deepEqual(calls.map(c=>c.period),['last_30_days','yesterday']);
  apps.splice(0,1);
  assert.match(await ask('And today?',last),/Connect Instagram/);
  assert.equal(calls.length,2);
});
test('multiple accounts require disambiguation and API samples omit secret fields',async()=>{
  const {apps,calls,ask}=setup();
  apps.push({...apps[0],name:'Brand'});
  assert.match(await ask('Read my Instagram posts'),/Which Instagram/);
  assert.equal(calls.length,0);
  assert.match(await ask('Show me Airtable records'),/Blue/);
  const response=await ask('Read my custom API data');
  assert.match(response,/93/);
  assert.doesNotMatch(response,/PRIVATE/);
});
test('yield and stock lookups never substitute a different term, date or ticker',async()=>{
  const {ask}=setup();
  const reply=await ask('What is the ten year US Treasury yield?');
  assert.match(reply,/4\.25%/);
  assert.doesNotMatch(reply,/4\.10%/);
  assert.match(await ask('What is the 7-year Treasury yield?'),/wasn’t reported/);
  assert.match(await ask('Check the stock price of XYZ'),/more than four days old/);
  assert.match(await ask('Check the stock price of ABC'),/couldn’t verify/);
});
test('ambiguous spoken payment names do not silently open a financial account',async()=>{
  const {ask,calls,request}=setup();
  request.submission={voice:{}};
  assert.match(await ask('Review my strike revenue yesterday.'),/Did you mean Stripe/);
  const last={role:'assistant',referenceClarification:request.referenceClarification};
  assert.equal(await ask('Yes',last),undefined);
  assert.equal(await ask('Yes, Stripe.',{...last,referenceClarification:{...last.referenceClarification,workspace:'other'}}),undefined);
  assert.equal(calls.length,0);
  request.submission={};
  assert.match(await ask('Yes, Stripe.',last),/Connect Stripe/);
  assert.equal(calls.length,0);
});

// One ambiguous service name, followed by a correction across either surface.
// Keep these separate from the first-attempt speech and account scores.
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const assert=require('node:assert/strict');
let reads=0;
const settings={agentFetch:async url=>{
  assert.equal(new URL(url).hostname,'api.stripe.com');
  reads++;
  return Response.json({data:[{paid:true,status:'succeeded',currency:'usd',
    amount:20000,amount_refunded:300,created:Math.floor(Date.now()/1000)-600}]});
}};
browserTest(async open=>open(async page=>{
  await page.evaluate(()=>agentAutomation.request('connect',{type:'stripe',
    name:'Test',values:{key:'rk_test_fixture000000'}},currentMessagesWorkspace()));
  async function ask(phrase){
    const before=reads;
    const reply=await turn(page,phrase,true,{context:'workspace'});
    assert.match(reply,/Did you mean Stripe/);
    assert.equal(reads,before);
  }
  for(const voice of [true,false]){
    for(const start of ['Review my','Give me our','Summerize recent','List the latest',
      'Tell me about the latest','Give me my recent','Review the recent','Summarize all']){
      await ask(start+' strike revenue.');
      const before=reads;
      const reply=await turn(page,'Yes, Stripe.',voice,{context:'workspace',followUp:true});
      assert.match(reply,/Net USD 197/);
      assert.equal(reads,before+1);
    }
    for(const [answer,context] of [['Yes.','workspace'],['No.','workspace'],['Yes, Stripe.','off']]){
      await ask('Review my strike revenue.');
      const before=reads;
      await turn(page,answer,voice,{context,followUp:true});
      assert.equal(reads,before);
    }
  }
  const before=reads;
  for(const [phrase,topic] of [['Review the HubSpot team line.','HubSpot pipeline'],
      ['Recent Instagram posts.','Instagram posts'],['Review my Stripe summary.','Stripe revenue']]){
    const hint=await turn(page,phrase,true,{context:'workspace'});
    assert(hint.includes('Try saying') && hint.includes(topic),hint);
  }
  assert.equal(reads,before);
  console.log('PASS safe retry hints for garbled voice commands');
  console.log('PASS 16 explicit corrections and 6 non-authorizing replies');
}),settings).catch(e=>{console.error(e);process.exitCode=1;});

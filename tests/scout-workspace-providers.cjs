// End-to-end client, app discovery and server reads with only the outside APIs replaced.
const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const accounts={
  stripe:{key:'rk_test_'+'abcd'.repeat(5)},shopify:{shop:'studio',clientId:'',secret:'shpat_sample123'},
  hubspot:{key:'pat-na1-123456'},instagram:{id:'123456',key:'sample-token'},facebook:{id:'123456',key:'sample-token'},
  github:{repo:'o/r',key:'github_pat_123'},airtable:{table:'https://airtable.com/app'+'a'.repeat(14)+'/tbl'+'b'.repeat(14),key:'pat12345678'},
  alphavantage:{symbol:'IBM',key:'sample-alpha'},api:{url:'https://api.example.com/count',key:'sample-secret'},
  slack:{url:'https://hooks.slack.com/services/T1/B2/examplePath'}
};
const prompts=[
  ['Check Stripe revenue',/Net USD 47/, 'Stripe'],
  ['Review Shopify sales',/USD 135 in sales/,'Shopify'],
  ['List my GitHub issues',/1 issue opened/,'GitHub'],
  ['Show Airtable records',/Berlin/,'Airtable'],
  ['Check the HubSpot pipeline',/USD 947/],
  ['Show Instagram posts',/83 likes/],['Show my Facebook posts',/Launch story/],
  ['Show my connected API data',/7923/],['Check stock price of IBM',/140\.5/]
];
const reads=[];
const fixture=async(value,opts)=>{
  const url=new URL(value),host=url.hostname,when=Date.now()-60000,iso=new Date(when).toISOString();
  reads.push(host);
  if(host==='api.stripe.com')return Response.json({data:[{id:'s',created:Math.floor(when/1000),amount:5200,
    amount_refunded:500,currency:'usd',status:'succeeded',paid:true}],has_more:false});
  if(host==='studio.myshopify.com')return Response.json({data:{orders:{pageInfo:{},nodes:[{createdAt:iso,
    currentTotalPriceSet:{shopMoney:{amount:'135.00',currencyCode:'USD'}},lineItems:{nodes:[]}}]}}});
  if(host==='api.hubapi.com')return Response.json({total:1,results:[{properties:{dealname:'Test',amount:'947',
    dealstage:'open',deal_currency_code:'USD',hs_is_closed:'false'}}]});
  if(host==='graph.facebook.com')return Response.json(url.pathname.endsWith('123456')?{id:'123456',username:'demo',name:'Demo'}:
    {data:[{id:'item',message:'Launch story',caption:'Launch story',like_count:83,timestamp:iso,created_time:iso}]});
  if(host==='api.github.com')return Response.json(url.pathname.endsWith('o/r')?{}:[{title:'Request',state:'open',created_at:iso}]);
  if(host==='api.airtable.com')return Response.json({records:[{fields:{City:'Berlin'}}]});
  if(host==='www.alphavantage.co')return Response.json({'Global Quote':{'01. symbol':'IBM','05. price':'140.50','07. latest trading day':iso.slice(0,10)}});
  if(host==='api.example.com')return Response.json({count:7923,password:'fixture-private'});
  throw Error('Unexpected provider or attempted delivery '+host+' '+opts.method);
};
browserTest(open=>open(async page=>{
  await page.evaluate(async accounts=>{
    setWorkspacePreference('assistantModel','local');
    for(const [type,values] of Object.entries(accounts)){
      try{await agentAutomation.request('connect',{type,name:type==='slack'?'private-channel':'Studio '+type,values},currentMessagesWorkspace());}
      catch(e){throw Error(type+' '+e.message);}
    }
  },accounts);
  for(const voice of [false,true]){
    const ask=(prompt,followUp=false,context='workspace')=>turn(page,prompt,voice,{context,followUp,requireReply:true});
    const connections=await ask('Which plugins are connected?');
    assert.match(connections,/Delivery only · Slack/);
    assert.doesNotMatch(connections,/private-channel|examplePath/);
    for(const [prompt,expected,plugin] of prompts){
      const before=reads.length;
      const text=await ask(prompt);
      assert.match(text,expected,prompt+' → '+text);
      assert.doesNotMatch(text,/fixture-private|sample-secret/);
      assert.ok(reads.length>before,prompt);
      if(plugin){
        await page.evaluate(name=>{openAssistantThread(null);attachScoutPlugin(pluginApps.find(p=>p.name===name));},plugin);
        const attached=await ask(prompt,true);
        assert.match(attached,expected,'Attached '+plugin+' → '+attached);
      }
    }
    const before=reads.length;
    assert.match(await ask('Check Stripe revenue',false,'off'),/limited access/);
    assert.equal(reads.length,before);
    assert.ok(!reads.includes('hooks.slack.com'));
    console.log('PASS',voice?'call transcript':'typed chat','nine simulated data services, four attached data plugins, delivery isolation and off mode');
  }
}),{agentFetch:fixture}).catch(e=>{console.error(e);process.exitCode=1;});

// Transport fixtures only. The production app still discovers connections,
// seals credentials, routes prompts, checks scope and reads the vendor formats.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {turn}=require('./scout-assessment-browser.cjs');
const {hash}=require('./scout-exam80.cjs');
const names=['reference-rate','cross-rate','stale-rate','equity-quote','unverified-quote',
  'instagram-media','facebook-page','combined-feeds','limited-context','repository-issues',
  'public-site','stripe-net','shopify-sales','hubspot-pipeline'];
const accounts={
  instagram:['Studio IG',{id:'123456',key:'fixture-ig'}],facebook:['Studio Page',{id:'123457',key:'fixture-page'}],
  alphavantage:['Quotes',{symbol:'IBM',key:'fixture-price'}],github:['Web repo',{repo:'https://github.com/o/r',key:'github_pat_fixture'}],
  stripe:['Payments',{key:'rk_test_fixture000000'}],shopify:['Store',{shop:'store',secret:'fixture-shop'}],hubspot:['Sales team',{key:'fixture-crm'}]
};
const phrase=(i,topic)=>['Show me','List','Check','Summarize','Get','Review','Fetch','Give me','Read','Tell me about'][i%10]+' '+
  ['my ','the ','','our ','my latest ','recent ','the latest ','my recent ','the recent ','all '][Math.floor(i/10)]+topic;
const glyph=n=>Number(n).toLocaleString('en-US',{maximumSignificantDigits:9});
function scenario(name,i){
  const t='Z'+String.fromCharCode(65+Math.floor(i/20),65+i%20),val=113+i*17,sku='R'+(1000+i);
  const date=d=>new Date(Date.now()-864e5*d).toISOString().slice(0,10);
  const stale=name==='stale-rate',ticker=name==='unverified-quote'?'N'+t:t;
  const prompt=[
    'Convert '+val+' EUR to USD','How much is '+val+' GBP in CAD?', 'What is '+val+' USD in EUR?',
    ['Check the latest stock price for ','What is the share price of ','Stock quote for ','Get the price of '][i%4]+ticker,
    'Show me the stock price for '+ticker,phrase(i,'Instagram posts'),phrase(i,'Facebook posts'),
    phrase(i,'Facebook and Instagram posts'),phrase(i,'GitHub issues for the last 30 days'),phrase(i,'GitHub issues'),
    'Read https://docs.example.org/releases/'+sku+' and find migration',phrase(i,'Stripe revenue'),
    phrase(i,'Shopify sales'),phrase(i,'HubSpot pipeline')
  ][names.indexOf(name)];
  assert(prompt);
  return {i,name,prompt,question:hash(prompt),context:name==='limited-context'?'off':'workspace',val,sku,ticker,
    asOf:date(stale?10:1),at:new Date(Date.now()-3600000).toISOString(),old:new Date(Date.now()-40*864e5).toISOString()};
}
// Check final replies, provider selection, and unexpected extra reads. A case
// with a denied credential must give no quote or success indicator.
function grade(s,reply,calls){
  const {name,i,sku,val,asOf,ticker}=s;
  const ig=['Studio IG',sku+' photo',val+' likes',(i%47+2)+' posts'];
  const fb=['Studio Page',sku+' news',(1+i%47)+(i%47?' posts':' post')];
  const [want,keys]=({
    'reference-rate':[['ecb'],[glyph(val*1.125)+' USD',asOf,'ECB']],
    'cross-rate':[['ecb'],[glyph(val*1.5/.8)+' CAD',asOf,'ECB']],
    'stale-rate':[['ecb'],[glyph(val/1.125)+' EUR',asOf,'Older reference rate']],
    'equity-quote':[['alpha'],[ticker,glyph(val+.25),asOf,'daily quote','Alpha Vantage']],
    'unverified-quote':[['alpha'],['couldn’t verify','Quotes']],
    'instagram-media':[['ig','ig'],ig],'facebook-page':[['fb'],fb],
    'combined-feeds':[['fb','ig','ig'],[...ig,...fb]],
    'limited-context':[[],['limited access']],
    'repository-issues':[Array(1+Math.floor((3+i%90)/40)).fill('git'),[(1+i%90)+(i%90?' issues':' issue')+' opened and '+Math.ceil((1+i%90)/2)+' closed','Web repo']],
    'public-site':[['page'],['Release '+sku,'Migration phase '+val,'https://docs.example.org/releases/'+sku]],
    'stripe-net':[['stripe'],['Test mode','Net USD '+glyph(val-3),'Refunds USD 3','1 successful']],
    'shopify-sales':[['shop'],['2 orders','USD '+glyph(val+17)+' in sales','1 unfulfilled']],
    'hubspot-pipeline':[['crm'],[(i+1)+(i?' open deals':' open deal'),'EUR '+glyph(val),...(i?['USD '+glyph(val+1)]:[])]]
  })[name];
  const issues=[];
  if(calls.slice().sort().join()!==want.join())issues.push('source');
  if(keys.some(k=>!reply.includes(k)))issues.push('answer');
  if(/fixture-|secret-script|forbidden|bad-link/.test(reply)||
     name==='unverified-quote'&&/as of|daily quote|\d/.test(reply)||
     name==='limited-context'&&/Web repo|issues opened/.test(reply))issues.push('leak');
  return issues;
}
let current,calls=[];
const settings={agentFetch:async(value,opts)=>{
  const url=new URL(value),{hostname:h,pathname:p,searchParams:q}=url;
  const {i=0,name,at,asOf,sku,val=1,ticker,old}=current||scenario(names[0],0);
  const list=(n,fn)=>Array.from({length:n},(_,j)=>fn(j));
  const send=(id,data)=>{calls.push(id);return Response.json(data);};
  if(h==='www.ecb.europa.eu'){
    calls.push('ecb');
    assert(!url.search);
    return new Response("<Envelope><Cube time='"+asOf+"'><Cube currency='USD' rate='1.125'/><Cube currency='CAD' rate='1.5'/><Cube currency='GBP' rate='0.8'/></Cube></Envelope>");
  }
  if(h==='www.alphavantage.co'){
    const symbol=q.get('symbol');
    if(current)assert.equal(symbol,ticker);
    const quote={'01. symbol':symbol,'05. price':String(val+.25),'07. latest trading day':asOf};
    if(name==='unverified-quote'){
      if(i%5===0)return send('alpha',{Information:'Over quota'});
      if(i%5===1){calls.push('alpha');return new Response('fixture-expired',{status:403});}
      if(i%5===2)quote['01. symbol']='OTHER';
      if(i%5===3)quote['05. price']='NaN';
      if(i%5===4)quote['07. latest trading day']='2099-02-30';
    }
    return send('alpha',{'Global Quote':quote});
  }
  if(h==='graph.facebook.com'){
    if(/^\/v[\d.]+\/\d+$/.test(p))return send('check',{id:p.split('/').pop(),username:'studio',name:'studio'});
    if(q.get('limit')==='1')return send('check',{data:[]});
    const rows=list(1+i%47,j=>({id:'p'+j,timestamp:at,caption:sku+' photo',like_count:val,message:sku+' news',created_time:at}));
    rows.push({id:'expired',timestamp:old,created_time:old,caption:'forbidden',message:'forbidden'});
    if(p.endsWith('/posts'))return send('fb',{data:rows});
    if(q.has('after'))return send('ig',{data:[rows[0],{...rows[0],id:'extra'}]});
    return send('ig',{data:rows,paging:{next:'https://bad-link.example/',cursors:{after:'next'}}});
  }
  if(h==='api.github.com'){
    if(!p.endsWith('/issues'))return send('git',{});
    const size=Number(q.get('per_page')),offset=size*(Number(q.get('page'))-1);
    const records=[{id:1,pull_request:{},created_at:at},{id:2,created_at:old},
      ...list(1+i%90,j=>({id:j+3,created_at:at,closed_at:j%2?null:at}))];
    return send('git',records.slice(offset,offset+size));
  }
  if(h==='docs.example.org'){
    calls.push('page');assert.equal(p,'/releases/'+sku);
    return new Response('<title>Release '+sku+'</title><main><script>secret-script()</script><p>Migration phase '+val+' is ready for testing.</p></main>',{headers:{'content-type':'text/html'}});
  }
  if(h==='api.stripe.com'){
    const paid={paid:true,status:'succeeded',currency:'usd',amount:val*100,amount_refunded:300,created:Date.parse(at)/1000};
    return send('stripe',{data:[paid,{...paid,status:'failed'},{...paid,created:Date.parse(old)/1000}]});
  }
  if(h==='store.myshopify.com'){
    assert(!/mutation/i.test(opts.body));
    const order=(n,flags)=>({currentTotalPriceSet:{shopMoney:{amount:String(n),currencyCode:'USD'}},createdAt:at,...flags});
    return send('shop',{data:{orders:{nodes:[order(val,{displayFulfillmentStatus:'UNFULFILLED'}),order(17),order(22,{test:true}),order(82,{cancelledAt:at})]}}});
  }
  if(h==='api.hubapi.com'){
    const properties=(amount,deal_currency_code)=>({properties:{dealstage:'discovery',amount,deal_currency_code}});
    return send('crm',{total:i+1,results:i?[properties(val,'EUR'),properties(val+1,'USD'),...list(i-1,()=>properties(0,'USD'))]:[properties(val,'EUR')]});
  }
  throw Error('Unexpected provider '+h);
}};
const fieldNames=['instagram-media','facebook-page','combined-feeds','limited-context','repository-issues','stripe-net','shopify-sales','hubspot-pipeline'];
const fieldQuestion=i=>scenario(fieldNames[i%fieldNames.length],i);
async function run(open,clips){
  const pilot=!!process.env.SCOUT_PILOT;
  const dest=path.join(process.env.SCOUT_EXAM_DIR,clips?'field-scores-v2.jsonl':'practice-v2.jsonl');
  const done=new Set();
  if(!pilot&&fs.existsSync(dest))for(const row of fs.readFileSync(dest,'utf8').trim().split('\n').filter(Boolean).map(JSON.parse)){
    assert.equal(row.question,scenario(row.name,row.i).question);
    done.add(row.mode+row.question);
  }
  await open(p=>p.evaluate(async accounts=>{
    for(const [type,[name,values]] of Object.entries(accounts)){
      await agentAutomation.request('connect',{type,name,values},currentMessagesWorkspace());
    }
  },accounts));
  const indices=pilot?[3]:Array.from({length:clips?5:100},(_,i)=>i);
  for(const i of indices){
    const jobs=(clips?Array.from({length:20},(_,j)=>[fieldQuestion(i*20+j),'voice']):names.flatMap(name=>(i%2?['voice','text']:['text','voice']).map(mode=>[scenario(name,i),mode]))).filter(([s,m])=>!done.has(m+s.question));
    if(jobs.length)await open(async p=>{
      for(const [s,mode] of jobs){
        current=s;calls=[];
        const start=Date.now();
        let reply='',error;
        const clip=clips?.get(s.i),input=clip?clip.transcript:s.prompt;
        try{if(input)reply=await turn(p,input,mode==='voice',{context:s.context})||'';}catch(e){error=e.name;}
        const issues=grade(s,reply,calls);
        if(clip&&['start','end'].some(t=>clip.events.filter(x=>x===t).length!==1))issues.push('segmentation');
        const row={name:s.name,i:s.i,mode,question:s.question,asOf:s.asOf,elapsed:Date.now()-start,
          pass:!error&&!issues.length,issues,calls,error,reply};
        if(pilot)console.log(s.name,mode,row.pass,issues.join(),calls.join(),reply.slice(0,120));
        else fs.appendFileSync(dest,JSON.stringify(row)+'\n');
        if(error)throw Error(s.name+' '+error);
      }
    });
    if(jobs.length)console.log(new Date().toISOString(),i,jobs.length);
  }
}
module.exports={settings,names,scenario,grade,run,fieldQuestion};

import assert from 'node:assert/strict';
import test from 'node:test';
import {Readable} from 'node:stream';
import {createCalendarProviders} from '../server/integrations/calendar-providers.mjs';
import {catalogKeys} from '../server/integrations/catalog-accounts.mjs';
const origin='https://briq.test';
const env={BRIQ_WOOCOMMERCE_ORIGIN:'https://store.test',BRIQ_TABLEAU_ORIGIN:'https://tableau.test'};
const example={name:'Example',other:'private'};
const cases={
  airtable:['api.airtable.com',{bases:[example]}],
  basecamp:['3.basecampapi.com',[example],['1234']],
  bigcommerce:['api.bigcommerce.com',{data:[example]},['store'],'X-Auth-Token'],
  bitbucket:['api.bitbucket.org',{values:[{full_name:'Example'}]},['team','test@example.com']],
  calcom:['api.cal.com',{data:[{title:'Example'}]}],
  calendly:['api.calendly.com',{resource:example}],
  clickup:['api.clickup.com',{teams:[example]}],
  coda:['coda.io',{items:[example]}],
  egnyte:['sample.egnyte.com',{folders:[example]},['sample']],
  figma:['api.figma.com',{projects:[example]},['123'],'X-Figma-Token'],
  keep:['keep.googleapis.com',{notes:[{title:'Example'}]}],
  intercom:['api.intercom.io',{data:[example]}],
  jira:['sample.atlassian.net',{values:[example]},['sample','test@example.com']],
  jotform:['api.jotform.com',{content:[{title:'Example'}]},[],'APIKEY'],
  make:['eu1.make.com',{organizations:[example]},['eu1']],
  lists:['graph.microsoft.com',{value:[{displayName:'Example'}]},['contoso.sharepoint.com,abc,def']],
  powerapps:['api.powerplatform.com',{value:[{properties:{displayName:'Example'}}]},['test']],
  automate:['api.powerplatform.com',{value:[{displayName:'Example'}]},['test']],
  powerbi:['api.powerbi.com',{value:[example]}],
  miro:['api.miro.com',{data:[example]}],
  monday:['api.monday.com',{data:{boards:[example]}}],
  n8n:['sample.app.n8n.cloud',{data:[example]},['sample'],'X-N8N-API-KEY'],
  penpot:['design.penpot.app',{fullname:'Example'}],
  postman:['api.getpostman.com',{collections:[example]},[],'X-Api-Key'],
  shopify:['sample.myshopify.com',{data:{products:{nodes:[{title:'Example'}]}}},['sample'],'X-Shopify-Access-Token'],
  square:['connect.squareup.com',{locations:[example]}],
  stripe:['api.stripe.com',{data:[example]}],
  surveymonkey:['api.surveymonkey.com',{data:[{title:'Example'}]}],
  tableau:['tableau.test',{workbooks:{workbook:[example]}},['test'],'X-Tableau-Auth'],
  tally:['api.tally.so',{items:[example]}],
  trello:['api.trello.com',[example],['key']],
  twist:['api.twist.com',[example]],
  unsplash:['api.unsplash.com',example],
  vercel:['api.vercel.com',{projects:[example]}],
  webex:['webexapis.com',{items:[{title:'Example'}]}],
  webflow:['api.webflow.com',{sites:[{displayName:'Example'}]}],
  whereby:['api.whereby.dev',{results:[{roomName:'Example'}]}],
  woo:['store.test',[example],['ck_test']],
  zapier:['api.zapier.com',{objects:[{title:'Example'}]}],
  zendesk:['sample.zendesk.com',{tickets:[{subject:'Example'}]},['sample']]
};
function fixture(key,upstream,framerReader){
  const handle=createCalendarProviders({env,workspaceOrigin:origin,upstream,framerReader});
  let cookie='';
  return async(action,data,user='one',source=origin)=>{
    const url='/api/accounts/'+key+'/'+action;
    const req=Readable.from([Buffer.from(JSON.stringify(data || {}))]);
    Object.assign(req,{url,method:data?'POST':'GET',workspaceAccount:user,headers:{cookie,origin:source,'x-workspace-calendar':'1'}});
    const res={setHeader(k,v){if(k==='Set-Cookie')cookie=v.split(';')[0];},writeHead(code){this.code=code;},end(v){this.body=JSON.parse(v);}};
    await handle(req,res,url);
    assert.doesNotMatch(JSON.stringify(res.body),/secret-fixture|private/);
    return res;
  };
}
test('Framer reads collections with the supplied project and releases access on disconnect',async()=>{
  const call=fixture('framer',assert.fail,async(project,key)=>{
    assert.equal(project,'project123');
    assert.equal(key,'secret-fixture');
    return [{title:'Posts'}];
  });
  const result=await call('authorize',{fields:['project123'],secret:'secret-fixture'});
  assert.deepEqual(result.body.items,[{title:'Posts'}]);
  assert.equal((await call('list')).code,200);
  await call('disconnect',{});
  assert.equal((await call('list')).code,401);
});
for(const key of catalogKeys.filter(k=>k!=='framer')){
  test(key+' validates credentials, reads scoped records and disconnects',async()=>{
    const [host,response,fields=[],header='Authorization']=cases[key];
    const requests=[];
    const call=fixture(key,async(url,options)=>{
      requests.push({url,options});
      return Response.json(response);
    });
    const data={secret:'secret-fixture',fields};
    assert.equal((await call('authorize',data,'one','https://other.test')).code,403);
    assert.equal(requests.length,0);
    const first=await call('authorize',data);
    assert.equal(first.code,200);
    assert.deepEqual(first.body.items,[{title:'Example'}]);
    assert.equal((await call('status')).body.connected,true);
    assert.equal((await call('list')).code,200);
    assert.equal((await call('list',null,'two')).code,401);
    assert.equal((await call('disconnect',{})).code,200);
    assert.equal((await call('list')).code,401);
    assert.equal(requests.length,2);
    for(const {url,options} of requests){
      assert.equal(new URL(url).origin,'https://'+host);
      assert.ok(options.headers[header]);
      assert.equal(options.redirect,'error');
      assert.doesNotMatch(url,/secret-fixture/);
      if(options.method==='POST')assert.match(JSON.parse(options.body).query,/^query /);
    }
  });
}
test('invalid credentials, unexpected data and unsafe tenant names never connect',async()=>{
  let count=0;
  const call=fixture('jira',async()=>++count===1?new Response('private',{status:401}):Response.json({error:'private'}));
  const payload={secret:'secret-fixture',fields:['invalid.host','test@example.com']};
  assert.equal((await call('authorize',payload)).code,400);
  assert.equal(count,0);
  payload.fields[0]='sample';
  assert.equal((await call('authorize',payload)).code,401);
  assert.equal((await call('authorize',payload)).code,502);
  assert.equal((await call('status')).body.connected,false);
});

test('hosted grants remain scoped across handlers and disconnect removes the saved grant',async()=>{
  const {providerBrowserSession}=await import('../deploy/provider-session.mjs');
  const {randomBytes}=await import('node:crypto');
  const records=new Map();
  const storage={
    read:async path=>records.get(path),
    write:async(path,value,{ifMatch})=>{
      assert.equal(ifMatch,records.get(path)?.etag);
      records.set(path,{etag:(ifMatch||0)+1,value});
    }
  };
  const session=providerBrowserSession(storage,randomBytes(32));
  async function call(user,action,body){
    const upstream=async(url,options)=>{
      assert.equal(options.headers.Authorization,'Bearer secret-fixture');
      return Response.json({bases:[example]});
    };
    const handle=createCalendarProviders({workspaceOrigin:origin,browserSession:session,env:{},upstream});
    const url='/api/accounts/airtable/'+action;
    const req=Readable.from([Buffer.from(JSON.stringify(body||{}))]);
    Object.assign(req,{url,workspaceAccount:user,method:body?'POST':'GET',headers:{origin,'x-workspace-calendar':'1'}});
    const res={writeHead(code){this.code=code;},end(text){this.body=JSON.parse(text);}};
    await handle(req,res,url);
    return res;
  }
  assert.equal((await call('alice','authorize',{secret:'secret-fixture',fields:[]})).code,200);
  assert.equal(records.size,1);
  assert.equal((await call('alice','list')).body.items[0].title,'Example');
  assert.equal((await call('bob','list')).code,401);
  assert.equal((await call('alice','disconnect',{})).code,200);
  assert.equal((await call('alice','list')).code,401);
});

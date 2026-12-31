// A provider chooses the destination and method. The browser supplies credentials
// and (where needed) an account identifier, never a request URL or query.
const basic=(user,password)=>'Basic '+Buffer.from(user+':'+password).toString('base64');
const gql=query=>({query});
const name=r=>r.name;
const label=r=>r.title;
const display=r=>r.displayName || r.properties?.displayName || r.name;
const token='Access token';
const auth=(key,value)=>({[key]:value});
const identifier=/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;
const tenant=/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const api=(title,credential,fields,route,options={})=>({title,credential,fields,route,...options});
const cloud='https://api.powerplatform.com/';
const catalog={
  keep:api('Google Keep','Google Workspace Keep access token',[],()=>['https://keep.googleapis.com/v1/notes','notes',r=>r.title || r.name]),
  airtable:api('Airtable','Personal access token',[],()=>['https://api.airtable.com/v0/meta/bases','bases',name]),
  basecamp:api('Basecamp',token,['Account number'],a=>['https://3.basecampapi.com/'+a+'/projects.json','',name]),
  bigcommerce:api('BigCommerce',token,['Store hash'],a=>['https://api.bigcommerce.com/stores/'+a+'/v3/catalog/products','data',name],{header:'X-Auth-Token'}),
  bitbucket:api('Bitbucket','API token',['Workspace slug','Atlassian email'],a=>['https://api.bitbucket.org/2.0/repositories/'+a,'values',r=>r.full_name],{basic:true}),
  calcom:api('Cal.com','API key',[],()=>['https://api.cal.com/v2/event-types','data',label],{headers:{'cal-api-version':'2026-06-12'}}),
  calendly:api('Calendly','Personal access token',[],()=>['https://api.calendly.com/users/me','resource',name],{single:true}),
  clickup:api('ClickUp','Personal API token',[],()=>['https://api.clickup.com/api/v2/team','teams',name],{header:'Authorization'}),
  coda:api('Coda','API token',[],()=>['https://coda.io/apis/v1/docs','items',name]),
  egnyte:api('Egnyte',token,['Egnyte subdomain'],a=>['https://'+a+'.egnyte.com/pubapi/v1/fs/Shared','folders',name],{tenant:true}),
  framer:api('Framer','Project API key',['Framer project ID'],null),
  figma:api('Figma','Personal access token',['Team ID'],a=>['https://api.figma.com/v1/teams/'+a+'/projects','projects',name],{header:'X-Figma-Token'}),
  intercom:api('Intercom',token,[],()=>['https://api.intercom.io/tags','data',name]),
  jira:api('Jira','Unscoped Jira Cloud API token',['Atlassian subdomain','Atlassian email'],a=>['https://'+a+'.atlassian.net/rest/api/3/project/search','values',name],{tenant:true,basic:true}),
  jotform:api('Jotform','API key',[],()=>['https://api.jotform.com/user/forms','content',label],{header:'APIKEY'}),
  make:api('Make','API token',['Zone (eu1, eu2, us1 or us2)'],a=>['https://'+a+'.make.com/api/v2/organizations','organizations',name],{pattern:/^(eu|us)[12]$/,prefix:'Token '}),
  lists:api('Microsoft Lists','Microsoft Graph access token',['SharePoint site ID'],a=>['https://graph.microsoft.com/v1.0/sites/'+a+'/lists','value',display],{pattern:/^[a-zA-Z0-9][a-zA-Z0-9.,_-]{0,250}$/}),
  powerapps:api('Microsoft Power Apps','Power Platform admin access token',['Environment ID'],a=>[cloud+'powerapps/environments/'+a+'/apps?api-version=2024-10-01','value',display]),
  automate:api('Microsoft Power Automate','Power Platform access token',['Environment ID'],a=>[cloud+'powerautomate/environments/'+a+'/cloudFlows?api-version=2024-10-01','value',display]),
  powerbi:api('Microsoft Power BI','Power BI access token',[],()=>['https://api.powerbi.com/v1.0/myorg/reports','value',name]),
  miro:api('Miro',token,[],()=>['https://api.miro.com/v2/boards','data',name]),
  monday:api('Monday.com','API token',[],()=>['https://api.monday.com/v2','data.boards',name,gql('query { boards(limit: 50) { id name } }')],{header:'Authorization'}),
  n8n:api('n8n','API key',['n8n Cloud workspace subdomain'],a=>['https://'+a+'.app.n8n.cloud/api/v1/workflows','data',name],{tenant:true,header:'X-N8N-API-KEY'}),
  penpot:api('Penpot','Personal access token',[],()=>['https://design.penpot.app/api/rpc/command/get-profile','',r=>r.fullname || r.email],{single:true,prefix:'Token '}),
  postman:api('Postman','API key',[],()=>['https://api.getpostman.com/collections','collections',name],{header:'X-Api-Key'}),
  shopify:api('Shopify','Admin API access token',['myshopify.com store subdomain'],a=>['https://'+a+'.myshopify.com/admin/api/2026-07/graphql.json','data.products.nodes',label,gql('query { products(first: 50) { nodes { title } } }')],{tenant:true,header:'X-Shopify-Access-Token'}),
  square:api('Square','Production access token',[],()=>['https://connect.squareup.com/v2/locations','locations',name]),
  stripe:api('Stripe','Restricted key with Products read permission',[],()=>['https://api.stripe.com/v1/products','data',name]),
  surveymonkey:api('SurveyMonkey',token,[],()=>['https://api.surveymonkey.com/v3/surveys','data',label]),
  tableau:api('Tableau','REST session token',['Site LUID'],(a,origin)=>[origin+'/api/3.22/sites/'+a+'/workbooks','workbooks.workbook',name],{origin:'BRIQ_TABLEAU_ORIGIN',header:'X-Tableau-Auth'}),
  tally:api('Tally','API key',[],()=>['https://api.tally.so/forms','items',name]),
  trello:api('Trello','User token',['API key'],()=>['https://api.trello.com/1/members/me/boards?fields=name','',name],{pattern:/^[a-zA-Z0-9]+$/}),
  twist:api('Twist',token,[],()=>['https://api.twist.com/api/v3/workspaces/get','',name]),
  unsplash:api('Unsplash','User OAuth access token',[],()=>['https://api.unsplash.com/me','',r=>r.name || r.username],{single:true}),
  vercel:api('Vercel',token,[],()=>['https://api.vercel.com/v9/projects','projects',name]),
  webex:api('Webex',token,[],()=>['https://webexapis.com/v1/rooms','items',label]),
  webflow:api('Webflow','Site or OAuth token',[],()=>['https://api.webflow.com/v2/sites','sites',display]),
  whereby:api('Whereby','Embedded API key',[],()=>['https://api.whereby.dev/v1/meetings','results',r=>r.roomName || r.roomUrl || r.meetingId]),
  woo:api('WooCommerce','Read-only consumer secret',['Consumer key'],(a,origin)=>[origin+'/wp-json/wc/v3/products','',name],{origin:'BRIQ_WOOCOMMERCE_ORIGIN'}),
  zapier:api('Zapier','Workflow API OAuth access token',[],()=>['https://api.zapier.com/v1/zaps','objects',label]),
  zendesk:api('Zendesk','OAuth access token',['Zendesk subdomain'],a=>['https://'+a+'.zendesk.com/api/v2/tickets.json','tickets',r=>r.subject || String(r.id)],{tenant:true})
};
export const catalogKeys=Object.keys(catalog);
export const isCatalogAccount=key=>Object.hasOwn(catalog,key);
function configuredOrigin(def,env){
  if(!def.origin)return '';
  const origin=env[def.origin];
  try {if(new URL(origin).origin===origin && origin.startsWith('https://'))return origin;}catch{}
  return null;
}
export function catalogStatus(key,env,entry,now){
  const def=catalog[key],origin=configuredOrigin(def,env);
  return {configured:origin!==null,connected:Boolean(entry?.expires>now && entry.origin===origin),
    credential:def.credential,fields:def.fields,site:origin,setup:origin===null?def.origin:undefined};
}

async function inputGrant(req,def,origin){
  const chunks=[];
  let size=0;
  for await(const chunk of req){
    size+=chunk.length;
    if(size>12288)throw Error();
    chunks.push(chunk);
  }
  const {secret,fields}=JSON.parse(Buffer.concat(chunks).toString());
  if(typeof secret!=='string'||!/^[!-~]{1,8192}$/.test(secret)||!Array.isArray(fields)||fields.length!==def.fields.length)throw Error();
  if(fields.some(v=>typeof v!=='string'))throw Error();
  if(fields.length && !(def.pattern || (def.tenant?tenant:identifier)).test(fields[0]))throw Error();
  if(def.basic && !/^[^\s:@]+@[^\s:@]{1,200}$/.test(fields[1]))throw Error();
  if(def===catalog.trello && !/^[a-zA-Z0-9_-]+$/.test(secret))throw Error();
  return {secret,fields,origin,expires:Date.now()+8*3600000};
}

async function readFramer(project,secret){
  const {withConnection}=await import('framer-api');
  return withConnection(project,async client=>(await client.getCollections()).slice(0,100).map(({name})=>({title:name})),secret);
}
export async function catalogRequest(key,action,req,env,load,store,forget,upstream,json,framer=readFramer){
  const def=catalog[key],origin=configuredOrigin(def,env);
  const connecting=action==='authorize' && req.method==='POST';
  if(!connecting && !(action==='list' && req.method==='GET'))return json(404,{error:'Unknown connection action.'});
  if(origin===null)return json(503,{error:'Configure '+def.origin+' on the server.'});
  let entry=load(key);
  if(connecting){
    try{entry=await inputGrant(req,def,origin);}catch{return json(400,{error:'Check the credential and account fields.'});}
  }
  if(!entry || entry.expires<=Date.now() || entry.origin!==origin)return json(401,{error:'Reconnect this account.'});
  const {secret,fields:[account,email]}=entry;
  if(key==='framer'){
    let items;
    try{items=await framer(account,secret);}
    catch{return json(502,{error:'Could not read Framer. Check project access and the Framer SDK on Node 22 or newer.'});}
    if(connecting)store(key,entry);
    return json(200,{items,preview:true});
  }
  const [url,path,project,body]=def.route(account,origin);
  let credentials=auth(def.header || 'Authorization',def.header?secret:(def.prefix || 'Bearer ')+secret);
  if(def.basic)credentials=auth('Authorization',basic(email,secret));
  if(key==='woo')credentials=auth('Authorization',basic(account,secret));
  if(key==='trello')credentials=auth('Authorization','OAuth oauth_consumer_key="'+account+'", oauth_token="'+secret+'"');
  const headers={Accept:'application/json','User-Agent':'Briq (https://briq.sh)',...def.headers,...credentials};
  if(body)headers['Content-Type']='application/json';
  let items;
  try{
    const response=await upstream(url,{method:body?'POST':'GET',headers,body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(15000)});
    if(response.status===401 || response.status===403){
      if(!connecting && response.status===401)forget(key);
      return json(response.status,{error:'Access denied. Check this account and its read permissions.'});
    }
    if(response.status===429)return json(429,{error:'Rate limited. Try again later.'});
    if(!response.ok)throw Error();
    const chunks=[];
    let size=0;
    for await(const chunk of response.body){
      size+=chunk.length;
      if(size>8388608)throw Error();
      chunks.push(chunk);
    }
    const payload=JSON.parse(Buffer.concat(chunks).toString());
    if(payload.errors?.length || payload.error)throw Error();
    const value=path?path.split('.').reduce((obj,k)=>obj?.[k],payload):payload;
    const rows=def.single?[value]:key==='keep' && Object.keys(payload).length===0?[]:value;
    if(!Array.isArray(rows))throw Error();
    items=rows.slice(0,100).map(row=>{
      const title=project(row);
      if(typeof title!=='string' || !title.trim())throw Error();
      return {title:title.slice(0,512)};
    });
  }catch{return json(502,{error:'Could not read '+def.title+'. Check the account, token and provider availability.'});}
  if(connecting)store(key,entry);
  return json(200,{items,preview:true});
}

import {createHash} from 'node:crypto';
import shared from '../../src/features/agents/agent-events.js';
import {publicRequest} from './agent-web.mjs';
const {localClock}=shared;

// Outside apps a user connects for their agents. Data apps are read-only and
// destinations only receive messages. Credentials never reach the model or browser.
const fail=(message,status=400)=>{throw Object.assign(Error(message),{status});};
const need=(ok,message)=>{if(!ok)fail(message);};
const token=(value,label)=>{need(/^[\x21-\x7e]{8,1000}$/.test(value),'Enter a valid '+label+'.');return value;};
const field=(key,label,extra={})=>({key,label,...extra});
const secretField=(key,label,placeholder)=>field(key,label,{secret:true,placeholder});
const httpsUrl=(value,allowed,message)=>{
  let url;
  try{url=new URL(value);}catch{fail(message);}
  need(url.protocol==='https:' && !url.username && !url.password && !url.port && value.length<=2000 && (!allowed || allowed(url)),message);
  url.hash='';
  return url.href;
};

async function call(env,label,url,{method,headers={},json,form,raw,limit=6*1024*1024}={}){
  let response;
  try{
    response=await publicRequest(url,{method:method || (json || form?'POST':'GET'),follow:false,limit,fetchPage:env.fetchPage,signal:env.signal,
      headers:{accept:'application/json',...(json?{'content-type':'application/json'}:form?{'content-type':'application/x-www-form-urlencoded'}:{}),...headers},
      body:json?JSON.stringify(json):form?new URLSearchParams(form).toString():undefined});
  }catch(error){fail(error.status===400?error.message:label+': '+error.message.toLowerCase(),error.status===400?400:502);}
  if(response.status===401 || response.status===403)fail(label+' denied access. Check the credentials and their permissions.',422);
  if(response.status===404 || response.status===410)fail(label+' could not find that. Check the connection details.',422);
  if(response.status===429)fail(label+' is limiting requests. Try again later.',429);
  if(!response.ok)fail(label+' returned an error (HTTP '+response.status+').',502);
  if(response.truncated)fail(label+' returned too much data.',422);
  if(raw)return response.text;
  try{return JSON.parse(response.text);}catch{fail(label+' returned an unreadable response.',502);}
}
const bearer=key=>({authorization:'Bearer '+key});

// ---------- Reporting windows ----------
function startOfDay(day,zone){
  const guess=Date.parse(day+'T00:00:00Z');
  let at=guess;
  for(let i=0;i<3;i++){
    const shown=Date.parse(localClock(zone,at).stamp+':00Z');
    at+=guess-shown;
  }
  return at;
}
export const periods=['today','yesterday','last_24_hours','last_7_days','last_30_days','this_month'];
export function periodRange(period,zone='UTC',now=Date.now()){
  const day=86400000,today=localClock(zone,now).day;
  const shift=back=>new Date(Date.parse(today+'T00:00:00Z')-back*day).toISOString().slice(0,10);
  const span=({today:[startOfDay(today,zone),now,day],yesterday:[startOfDay(shift(1),zone),startOfDay(today,zone),day],
    last_24_hours:[now-day,now,day],last_7_days:[now-7*day,now,7*day],last_30_days:[now-30*day,now,30*day],
    this_month:[startOfDay(today.slice(0,8)+'01',zone),now,null]})[period] || [now-7*day,now,7*day];
  const [from,to,length]=span;
  let previous;
  if(length)previous={from:from-length,to:to-length};
  else{
    const prior=new Date(Date.parse(today.slice(0,8)+'01T00:00:00Z')-day).toISOString().slice(0,8)+'01';
    const start=startOfDay(prior,zone);
    previous={from:start,to:Math.min(from,start+(to-from))};
  }
  return {period:periods.includes(period)?period:'last_7_days',from,to,previous};
}
const iso=at=>new Date(at).toISOString();
const within=(at,range)=>at>=range.from && at<range.to;
const round=value=>Math.round(value*100)/100;
const addTo=(map,key,value)=>{map[key]=round((map[key] || 0)+value);return map;};
const compare=(rows,range,at,summarize)=>({period:range.period,from:iso(range.from),to:iso(range.to),
  current:summarize(rows.filter(row=>within(at(row),range))),
  previousPeriod:summarize(rows.filter(row=>within(at(row),range.previous)))});

// ---------- Data apps ----------
const zeroDecimal=new Set(['bif','clp','djf','gnf','jpy','kmf','krw','mga','pyg','rwf','ugx','vnd','vuv','xaf','xof','xpf']);
const threeDecimal=new Set(['bhd','jod','kwd','omr','tnd']);
const stripeAmount=(value,currency)=>(Number(value) || 0)/(zeroDecimal.has(currency)?1:threeDecimal.has(currency)?1000:100);
async function stripeList(c,env,path,params={}){
  const rows=[];let after='',more=false;
  for(let page=0;page<10;page++){
    const data=await call(env,'Stripe','https://api.stripe.com/v1/'+path+'?'+new URLSearchParams({...params,limit:'100',...(after?{starting_after:after}:{})}),{headers:bearer(c.key)});
    const batch=data.data || [];
    rows.push(...batch);more=Boolean(data.has_more);
    if(!more || !batch.length)break;
    after=batch.at(-1).id;
  }
  return {rows,more};
}
const shopifyTokens=new Map();
async function shopifyToken(c,env){
  if(!c.clientId)return c.secret;
  const id=createHash('sha256').update(JSON.stringify([c.shop,c.clientId,c.secret])).digest('hex');
  const cached=shopifyTokens.get(id);
  if(cached?.until>Date.now())return cached.token;
  const data=await call(env,'Shopify','https://'+c.shop+'/admin/oauth/access_token',{form:{grant_type:'client_credentials',client_id:c.clientId,client_secret:c.secret}});
  if(!data.access_token)fail('Shopify did not accept these credentials.',422);
  if(shopifyTokens.size>500)shopifyTokens.clear();
  shopifyTokens.set(id,{token:data.access_token,until:Date.now()+Math.max(60,(Number(data.expires_in) || 3600)-300)*1000});
  return data.access_token;
}
async function shopify(c,env,query,variables={}){
  const data=await call(env,'Shopify','https://'+c.shop+'/admin/api/2026-10/graphql.json',{headers:{'x-shopify-access-token':await shopifyToken(c,env)},json:{query,variables}});
  if(data.errors?.length){
    const code=data.errors[0]?.extensions?.code;
    if(code==='THROTTLED')fail('Shopify is limiting requests. Try again later.',429);
    fail(code==='ACCESS_DENIED'?'Shopify denied access. Give the app the read_orders, read_customers and read_products scopes.':'Shopify could not complete this request.',422);
  }
  return data.data || {};
}
const hubspot=(c,env,object,json)=>call(env,'HubSpot','https://api.hubapi.com/crm/objects/2026-09/'+object+'/search',{headers:bearer(c.key),
  json:{limit:100,sorts:[{propertyName:'createdate',direction:'DESCENDING'}],...json}});
const created=(range,property='createdate')=>({filterGroups:[{filters:[{propertyName:property,operator:'BETWEEN',value:String(range.from),highValue:String(range.to)}]}]});
const github=(c,env,path)=>call(env,'GitHub','https://api.github.com/repos/'+c.repo+path,{headers:{...bearer(c.key),accept:'application/vnd.github+json','x-github-api-version':'2022-11-28'}});
// Each GitHub record is large, so lists arrive in smaller pages.
async function githubPages(c,env,path,done){
  const rows=[],seen=new Set();
  let overlap=false;
  for(let page=1;page<=4;page++){
    const batch=await github(c,env,path+'&per_page=40&page='+page);
    need(Array.isArray(batch)&&batch.length<=40,'GitHub returned an invalid page.');
    const prior=rows.length;
    for(const item of batch){
      const id=item.id??item.number;
      if(id==null && (page!==1||batch.length===40))fail('GitHub did not identify the records in this page.');
      if(id!=null&&seen.has(id)){overlap=true;continue;}
      if(id!=null)seen.add(id);
      rows.push(item);
    }
    if(batch.length<40 || done?.(batch.at(-1)) || rows.length===prior)
      return {rows,more:overlap?{note:'Some GitHub pages overlapped. Each record was counted once. Results may be incomplete.'}:{}};
  }
  return {rows,more:{note:'Only the '+rows.length+' most recently updated records were checked, so counts are a lower bound.'}};
}
function customHeaders(c){
  if(!c.key)return {};
  return c.header?{[c.header]:c.key}:bearer(c.key);
}
const headerName=value=>{
  const name=value.toLowerCase();
  if(name)need(/^[a-z][a-z0-9-]{1,60}$/.test(name) && !/^(host|cookie|connection|content-.*|transfer-encoding|accept.*|proxy-.*|te|upgrade|expect|user-agent)$/.test(name),'Enter a valid header name, such as X-Api-Key.');
  return name;
};
const headerValue=(value,name)=>{if(!value)return '';need(/^[\x20-\x7e]{4,1000}$/.test(value),'Enter a valid key.');return name?value:token(value,'key');};

// Fixed provider hosts only. Project a small allowlist of fields rather than
// returning access tokens, paging URLs or vendor error bodies to the model.
function metaFeed(instagram){
  const name=instagram?'Instagram':'Facebook Pages';
  const get=(c,env,path,params)=>call(env,name,'https://graph.facebook.com/v25.0/'+c.id+path+'?'+new URLSearchParams(params),{headers:bearer(c.key)});
  return {name,about:instagram?'Recent posts and available interactions on a professional account.':'Recent posts published by a Facebook Page.',
    docs:instagram?'https://developers.facebook.com/docs/instagram-platform/instagram-api-with-facebook-login/':'https://developers.facebook.com/docs/pages-api/',
    help:instagram?'Use an Instagram Business or Creator account linked to a Page. Enter its Instagram user ID and a Meta token with instagram_basic and pages_read_engagement access.':'Use the numeric Page ID and its Page access token with pages_read_engagement permission. Personal profiles are unsupported.',
    fields:[field('id',instagram?'Instagram user ID':'Page ID'),secretField('key','Meta access token','')],
    clean:v=>{need(/^[1-9]\d{3,24}$/.test(v.id),'Enter a numeric ID.');return {id:v.id,key:token(v.key,'access token')};},
    detail:c=>c.title,
    topics:{posts:'published posts in the period, optionally filter text with find'},
    async check(c,env){
      const result=await get(c,env,'',{fields:instagram?'id,username':'id,name'});
      need(result?.id===c.id && (instagram?result.username:result.name),'Check the account ID and token.');
      c.title=String(instagram?'@'+result.username:result.name).slice(0,100);
      const feed=await get(c,env,instagram?'/media':'/posts',{fields:'id',limit:'1'});
      need(Array.isArray(feed?.data),'Check read permissions for posts.');
    },
    async read(c,env,topic,range,find){
      const posts=[],seen=new Set();
      let cursor,partial=false;
      for(let page=0;page<4;page++){
        const data=await get(c,env,instagram?'/media':'/posts',{
          fields:instagram?'id,caption,timestamp,permalink,media_type,like_count,comments_count':'id,message,created_time,permalink_url',
          limit:'50',...(cursor?{after:cursor}:{}),...(!instagram?{since:Math.floor(range.from/1000),until:Math.ceil(range.to/1000)}:{})});
        need(Array.isArray(data?.data),name+' could not read these posts.');
        for(const item of data.data){
          const at=Date.parse(instagram?item?.timestamp:item?.created_time);
          if(!item?.id || !Number.isFinite(at)){partial=true;continue;}
          if(seen.has(item.id)||!within(at,range))continue;
          seen.add(item.id);
          const text=String((instagram?item.caption:item.message)||'');
          if(find&&!text.toLowerCase().includes(find))continue;
          const link=String((instagram?item.permalink:item.permalink_url)||'');
          const row={published:iso(at),text:text.slice(0,400)};
          if(/^https:\/\/(?:www\.)?(?:facebook|instagram)\.com\//i.test(link))row.url=link.split(/[?#]/)[0];
          if(instagram){
            if(Number.isSafeInteger(item.like_count))row.likes=item.like_count;
            if(Number.isSafeInteger(item.comments_count))row.comments=item.comments_count;
          }
          posts.push(row);
        }
        if(!data.paging?.next)break;
        const next=data.paging?.cursors?.after;
        if(typeof next!=='string'||!next||next===cursor||next.length>2048||page===3){partial=true;break;}
        cursor=next;
      }
      return {account:c.title,from:iso(range.from),to:iso(range.to),matchingPosts:posts.length,partial,
        posts:posts.sort((a,b)=>b.published.localeCompare(a.published)).slice(0,12),
        ...(posts.length>12?{sample:'Only the 12 most recent matching posts are shown.'}:{})};
    }};
}

const symbol=value=>{
  const clean=String(value||'').trim().toUpperCase();
  need(/^[A-Z][A-Z0-9.-]{0,14}$/.test(clean),'Choose one ticker symbol.');
  return clean;
};
function marketDate(value,env){
  const at=Date.parse(value+'T00:00:00Z'),now=env.now?.()??Date.now();
  need(/^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(at)&&iso(at).slice(0,10)===value&&at<=now,'The data source did not return a valid trading date.');
  return {asOf:value,stale:now-at>4*86400000};
}
const alphaQuote=async(c,env,requested)=>{
  const ticker=symbol(requested||c.symbol);
  const result=await call(env,'Alpha Vantage','https://www.alphavantage.co/query?'+new URLSearchParams({function:'GLOBAL_QUOTE',symbol:ticker,apikey:c.key}));
  const q=result?.['Global Quote'];
  need(q?.['01. symbol']===ticker,'There is no verified quote for this ticker. Check the symbol, key and provider quota.');
  const price=Number(q['05. price']);
  need(price>0&&Number.isFinite(price),'There is no verified price for this ticker.');
  return {symbol:ticker,price,...marketDate(q['07. latest trading day'],env),
    source:'Alpha Vantage',frequency:'Daily quote, not a live trading price',url:'https://www.alphavantage.co/documentation/#latestprice'};
};

// A public daily reference feed. The user's amount never leaves the device.
export async function referenceRate(from,to,env={}){
  need(/^[A-Z]{3}$/.test(from)&&/^[A-Z]{3}$/.test(to)&&from!==to,'Choose two currency codes.');
  const url='https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml';
  const xml=await call(env,'European Central Bank',url,{raw:true,limit:100000});
  const date=marketDate(xml.match(/\btime=['"](\d{4}-\d\d-\d\d)['"]/)?.[1],env);
  const rates=new Map([['EUR',1]]);
  for(const [,key,val] of xml.matchAll(/\bcurrency=['"]([A-Z]{3})['"]\s+rate=['"]([\d.]+)['"]/g)){
    if(Number(val)>0&&Number.isFinite(Number(val)))rates.set(key,Number(val));
  }
  need(rates.has(from)&&rates.has(to),'The ECB does not have a reference rate for this pair.');
  return {from,to,rate:rates.get(to)/rates.get(from),...date,source:'European Central Bank',url};
}


// The Treasury reports par yields by business date. Keep each curve on
// one date, including around weekends at the turn of a month or year.
export async function treasuryCurve(env={}){
  const now=new Date(env.now?.()??Date.now());
  for(let back=0;back<2;back++){
    const month=new Date(Date.UTC(now.getUTCFullYear(),now.getUTCMonth()-back,1)).toISOString().slice(0,7);
    const url='https://home.treasury.gov/resource-center/data-chart-center/interest-rates/pages/xml?data=daily_treasury_yield_curve&field_tdr_date_value_month='+month.replace('-','');
    const xml=await call(env,'US Treasury',url,{raw:true,limit:200000});
    need(/<feed\b/.test(xml)&&/<\/feed>/.test(xml),'The Treasury feed was incomplete.');
    const rows=[];
    for(const [,entry] of xml.matchAll(/<m:properties>([\s\S]*?)<\/m:properties>/g)){
      const day=entry.match(/<d:NEW_DATE\b[^>]*>(\d{4}-\d\d-\d\d)T/)?.[1];
      if(!day?.startsWith(month+'-'))continue;
      const date=marketDate(day,env),rates={};
      for(const [,term,value] of entry.matchAll(/<d:BC_(\d+(?:MONTH|YEAR))\b[^>]*>(-?\d+(?:\.\d+)?)<\/d:BC_\1>/g)){
        if(Number.isFinite(+value))rates[term]=+value;
      }
      rows.push({...date,rates,url});
    }
    if(rows.length){
      const latest=rows.sort((a,b)=>b.asOf.localeCompare(a.asOf))[0];
      need(Object.keys(latest.rates).length,'No yields on the latest date.');
      return latest;
    }
  }
  fail('No recent Treasury observations.');
}

const dataApps={
  instagram:metaFeed(true),
  facebook:metaFeed(false),
  alphavantage:{name:'Alpha Vantage',about:'Dated stock quotes from your market data account.',
    docs:'https://www.alphavantage.co/documentation/#latestprice',
    fields:[field('symbol','Default ticker',{placeholder:'IBM'}),secretField('key','API key','')],
    help:'Use your Alpha Vantage API key and a ticker to verify access. Each lookup uses the provider quota.',
    clean:v=>({symbol:symbol(v.symbol),key:token(v.key,'API key')}),detail:c=>c.symbol,
    topics:{quote:'dated daily price. Use find for a single ticker symbol or leave blank for the default. No real-time guarantee.'},
    check:(c,env)=>alphaQuote(c,env),read:(c,env,topic,range,find)=>alphaQuote(c,env,find)},
  stripe:{name:'Stripe',about:'Revenue, payments, new customers and subscriptions.',
    help:'In the Stripe Dashboard, open Developers → API keys and create a restricted key. Give it read access to Charges, Customers, Subscriptions and Balance.',
    docs:'https://dashboard.stripe.com/apikeys/create',
    fields:[secretField('key','Restricted API key','rk_live_…')],
    clean:v=>{need(!/^sk_/.test(v.key),'Use a restricted key with read-only access. It starts with rk_.');need(/^rk_(live|test)_\w{10,300}$/.test(v.key),'Enter a restricted Stripe key. It starts with rk_.');return {key:v.key};},
    check:async(c,env)=>{
      for(const path of ['charges','customers','subscriptions']){
        try{return await call(env,'Stripe','https://api.stripe.com/v1/'+path+'?limit=1',{headers:bearer(c.key)});}
        catch(error){if(path==='subscriptions' || error.status!==422)throw error;}
      }
    },
    topics:{revenue:'successful payments, refunds and net revenue',customers:'new customers',subscriptions:'active subscriptions and monthly recurring revenue',balance:'available and pending balance',recent_payments:'the latest 15 payments'},
    async read(c,env,topic,range){
      const params={'created[gte]':String(Math.floor(range.previous.from/1000)),'created[lt]':String(Math.ceil(range.to/1000))};
      const at=row=>row.created*1000,mode=c.key.startsWith('rk_test')?{testMode:true}:{};
      const partial=more=>more?{note:'Only the latest 1,000 records were counted, so totals are a lower bound.'}:{};
      const payments=rows=>{
        const paid=rows.filter(row=>row.paid && row.status==='succeeded');
        const gross={},refunds={},net={};
        for(const row of paid){
          const code=row.currency.toUpperCase(),amount=stripeAmount(row.amount_captured ?? row.amount,row.currency),back=stripeAmount(row.amount_refunded,row.currency);
          addTo(gross,code,amount);addTo(refunds,code,back);addTo(net,code,amount-back);
        }
        return {payments:paid.length,failedPayments:rows.filter(row=>row.status==='failed').length,gross,refunds,net};
      };
      if(topic==='revenue'){const {rows,more}=await stripeList(c,env,'charges',params);return {...mode,...compare(rows,range,at,payments),...partial(more)};}
      if(topic==='customers'){const {rows,more}=await stripeList(c,env,'customers',params);
        return {...mode,...compare(rows,range,at,list=>({newCustomers:list.length})),latest:rows.slice(0,10).map(row=>({name:row.name || row.email,created:iso(at(row))})),...partial(more)};}
      if(topic==='subscriptions'){
        const {rows,more}=await stripeList(c,env,'subscriptions',{status:'active'});
        const mrr={},perMonth={day:365/12,week:52/12,month:1,year:1/12};
        for(const row of rows)for(const item of row.items?.data || []){
          const price=item.price,every=price?.recurring;
          if(!price || price.unit_amount==null || !every)continue;
          addTo(mrr,price.currency.toUpperCase(),stripeAmount(price.unit_amount,price.currency)*(item.quantity || 1)*(perMonth[every.interval] || 0)/(every.interval_count || 1));
        }
        return {...mode,activeSubscriptions:rows.length,monthlyRecurringRevenue:mrr,caveat:'List prices before discounts and usage charges.',...partial(more)};
      }
      if(topic==='balance'){
        const data=await call(env,'Stripe','https://api.stripe.com/v1/balance',{headers:bearer(c.key)});
        const sums=list=>(list || []).reduce((map,row)=>addTo(map,row.currency.toUpperCase(),stripeAmount(row.amount,row.currency)),{});
        return {...mode,available:sums(data.available),pending:sums(data.pending)};
      }
      const data=await call(env,'Stripe','https://api.stripe.com/v1/charges?limit=15',{headers:bearer(c.key)});
      return {...mode,payments:(data.data || []).map(row=>({at:iso(at(row)),amount:stripeAmount(row.amount,row.currency),currency:row.currency.toUpperCase(),
        status:row.status,refunded:row.refunded || undefined,customer:row.billing_details?.name || row.receipt_email || undefined}))};
    }},
  shopify:{name:'Shopify',about:'Sales, orders, customers and top products.',
    help:'Create an app in the Shopify Dev Dashboard with the read_orders, read_customers and read_products scopes and install it on your store. For an older app made in Shopify admin, leave Client ID empty and enter its access token.',
    docs:'https://dev.shopify.com/dashboard',
    fields:[field('shop','Store address',{placeholder:'yourstore.myshopify.com'}),field('clientId','Client ID',{optional:true}),secretField('secret','Client secret or access token','')],
    clean:v=>{
      let shop=v.shop.toLowerCase().replace(/^https?:\/\//,'').replace(/\/.*$/,'');
      if(!shop.includes('.'))shop+='.myshopify.com';
      need(/^[a-z0-9][a-z0-9-]{0,80}\.myshopify\.com$/.test(shop),'Enter the store’s myshopify.com address.');
      need(!v.clientId || /^[\w-]{8,200}$/.test(v.clientId),'Enter a valid Client ID.');
      return {shop,clientId:v.clientId,secret:token(v.secret,'secret')};
    },
    detail:c=>c.shop,
    check:(c,env)=>shopify(c,env,'{orders(first:1){nodes{id}}}'),
    topics:{sales:'order count, revenue and average order value',top_products:'best-selling products',customers:'new customers',recent_orders:'the latest 15 orders'},
    async read(c,env,topic,range){
      const query=r=>"created_at:>='"+iso(Math.floor(r.from/1000)*1000)+"' created_at:<'"+iso(r.to)+"'";
      const money=order=>order.currentTotalPriceSet?.shopMoney || {amount:0,currencyCode:''};
      const orders=async(r,extra='')=>{
        const rows=[];let after=null,more=false;
        for(let page=0;page<(extra?10:6);page++){
          const data=(await shopify(c,env,'query($q:String,$after:String){orders(first:'+(extra?50:100)+',after:$after,query:$q,sortKey:CREATED_AT,reverse:true){pageInfo{hasNextPage endCursor}nodes{name createdAt cancelledAt test displayFinancialStatus displayFulfillmentStatus currentTotalPriceSet{shopMoney{amount currencyCode}}'+extra+'}}}',{q:query(r),after})).orders;
          rows.push(...(data?.nodes || []).filter(order=>!order.test && !order.cancelledAt));
          more=Boolean(data?.pageInfo?.hasNextPage);after=data?.pageInfo?.endCursor;
          if(!more)break;
        }
        return {rows,more};
      };
      const partial=more=>more?{note:'There were more orders than Briq could count, so totals are a lower bound.'}:{};
      if(topic==='sales'){
        const {rows,more}=await orders({from:range.previous.from,to:range.to});
        return {...compare(rows,range,row=>Date.parse(row.createdAt),list=>{
          const revenue={};for(const row of list)addTo(revenue,money(row).currencyCode,Number(money(row).amount));
          const [only]=Object.keys(revenue);
          return {orders:list.length,revenue,...(Object.keys(revenue).length===1?{averageOrderValue:round(revenue[only]/list.length)}:{}),
            unfulfilled:list.filter(row=>row.displayFulfillmentStatus==='UNFULFILLED').length};
        }),...partial(more)};
      }
      if(topic==='top_products'){
        const {rows,more}=await orders(range,' lineItems(first:5){nodes{title quantity}}');
        const counts={};for(const row of rows)for(const line of row.lineItems?.nodes || [])addTo(counts,line.title,line.quantity);
        return {period:range.period,products:Object.entries(counts).sort((a,b)=>b[1]-a[1]).slice(0,10).map(([title,units])=>({title,units})),...partial(more)};
      }
      if(topic==='customers'){
        const count=async r=>(await shopify(c,env,'query($q:String){customersCount(query:$q){count}}',{q:query(r)})).customersCount?.count ?? 0;
        return {period:range.period,newCustomers:await count(range),previousPeriod:await count(range.previous)};
      }
      const data=await shopify(c,env,'{orders(first:15,sortKey:CREATED_AT,reverse:true){nodes{name createdAt displayFinancialStatus displayFulfillmentStatus currentTotalPriceSet{shopMoney{amount currencyCode}}}}}');
      return {orders:(data.orders?.nodes || []).map(row=>({order:row.name,at:row.createdAt,total:Number(money(row).amount),currency:money(row).currencyCode,payment:row.displayFinancialStatus,fulfillment:row.displayFulfillmentStatus}))};
    }},
  hubspot:{name:'HubSpot',about:'Pipeline, new deals, contacts and tickets.',
    help:'In HubSpot, open Development → Keys → Service keys and create a key with read access to deals, contacts and tickets.',
    docs:'https://developers.hubspot.com/docs/apps/developer-platform/build-apps/authentication/account-service-keys',
    fields:[secretField('key','Service key','pat-na1-…')],
    clean:v=>({key:token(v.key,'HubSpot key')}),
    check:async(c,env)=>{
      for(const object of ['deals','contacts','tickets']){
        try{return await hubspot(c,env,object,{limit:1});}catch(error){if(object==='tickets' || error.status!==422)throw error;}
      }
    },
    topics:{pipeline:'open deals by stage',new_deals:'deals created in the period',closed_deals:'deals with a close date in the period',contacts:'new contacts',tickets:'new support tickets'},
    async read(c,env,topic,range){
      const dealProps=['dealname','amount','dealstage','closedate','createdate','deal_currency_code','hs_is_closed','hs_is_closed_won'];
      const all=async(filter)=>{
        const rows=[];let after,total=0;
        for(let page=0;page<5;page++){
          const data=await hubspot(c,env,'deals',{...filter,limit:200,properties:dealProps,...(after?{after}:{})});
          total=data.total || 0;rows.push(...(data.results || []).map(row=>row.properties || {}));
          after=data.paging?.next?.after;if(!after)break;
        }
        return {rows,total,more:after?{note:'Totals cover the first '+rows.length+' of '+total+' deals.'}:{}};
      };
      const value=rows=>rows.reduce((map,row)=>Number(row.amount)?addTo(map,row.deal_currency_code || 'account currency',Number(row.amount)):map,{});
      const brief=rows=>rows.slice(0,20).map(row=>({deal:row.dealname,amount:row.amount?Number(row.amount):undefined,stage:row.dealstage,closeDate:row.closedate?.slice(0,10)}));
      if(topic==='pipeline'){
        const {rows,total,more}=await all({filterGroups:[{filters:[{propertyName:'hs_is_closed',operator:'EQ',value:'false'}]}]});
        const stages={};for(const row of rows)(stages[row.dealstage || 'unknown'] ||= []).push(row);
        return {openDeals:total,value:value(rows),stages:Object.entries(stages).map(([stage,list])=>({stage,deals:list.length,value:value(list)})),latest:brief(rows),...more};
      }
      if(topic==='new_deals'){
        const {rows,total,more}=await all(created(range));
        const before=await hubspot(c,env,'deals',{...created(range.previous),limit:1});
        return {period:range.period,newDeals:total,previousPeriod:before.total || 0,value:value(rows),latest:brief(rows),...more};
      }
      if(topic==='closed_deals'){
        const {rows,total,more}=await all(created(range,'closedate'));
        const won=rows.filter(row=>row.hs_is_closed_won==='true'),lost=rows.filter(row=>row.hs_is_closed==='true' && row.hs_is_closed_won!=='true'),open=rows.filter(row=>row.hs_is_closed!=='true');
        return {period:range.period,deals:total,won:{deals:won.length,value:value(won)},lost:{deals:lost.length,value:value(lost)},stillOpen:{deals:open.length,value:value(open)},latest:brief(won.length?won:rows),...more};
      }
      const now=await hubspot(c,env,topic,{...created(range),limit:15}),before=await hubspot(c,env,topic,{...created(range.previous),limit:1});
      return {period:range.period,count:now.total || 0,previousPeriod:before.total || 0,latest:(now.results || []).map(({properties:p={}})=>topic==='contacts'?
        {name:[p.firstname,p.lastname].filter(Boolean).join(' '),email:p.email}:{subject:p.subject,priority:p.hs_ticket_priority,stage:p.hs_pipeline_stage})};
    }},
  github:{name:'GitHub',about:'Pull requests, issues, commits and releases in one repository.',
    help:'Create a fine-grained personal access token for this repository with read access to Contents, Issues and Pull requests.',
    docs:'https://github.com/settings/personal-access-tokens/new',
    fields:[field('repo','Repository',{placeholder:'owner/name'}),secretField('key','Access token','github_pat_…')],
    clean:v=>{const repo=v.repo.replace(/^https:\/\/github\.com\//,'').replace(/(\.git)?\/?$/,'');
      need(/^[\w-]{1,60}\/[\w.-]{1,100}$/.test(repo) && !/\/\.{1,2}$/.test(repo),'Enter the repository as owner/name.');return {repo,key:token(v.key,'GitHub token')};},
    detail:c=>c.repo,
    check:(c,env)=>github(c,env,''),
    topics:{pull_requests:'open, merged and updated pull requests',issues:'issues',commits:'commits',releases:'recent releases'},
    async read(c,env,topic,range){
      const base={repository:c.repo,period:range.period};
      if(topic==='pull_requests'){
        const {rows,more}=await githubPages(c,env,'/pulls?state=all&sort=updated&direction=desc',row=>Date.parse(row.updated_at)<range.from);
        const waiting=rows.some(row=>row.state!=='open')?await github(c,env,'/pulls?state=open&sort=updated&direction=desc&per_page=40'):rows;
        const line=row=>({number:row.number,title:row.title,author:row.user?.login,url:row.html_url,...(row.draft?{draft:true}:{})});
        const merged=rows.filter(row=>within(Date.parse(row.merged_at),range)),opened=rows.filter(row=>within(Date.parse(row.created_at),range)),open=waiting.filter(row=>row.state==='open');
        return {...base,opened:opened.length,merged:merged.length,openNow:open.length,...(open.length>=40?{openNowIsLowerBound:true}:{}),
          mergedList:merged.slice(0,12).map(line),openList:open.slice(0,12).map(line),...more};
      }
      if(topic==='issues'){
        const found=await githubPages(c,env,'/issues?state=all&sort=updated&since='+encodeURIComponent(iso(range.from))),rows=found.rows.filter(row=>!row.pull_request);
        const opened=rows.filter(row=>within(Date.parse(row.created_at),range)),closed=rows.filter(row=>within(Date.parse(row.closed_at),range));
        return {...base,opened:opened.length,closed:closed.length,updated:rows.slice(0,20).map(row=>({number:row.number,title:row.title,state:row.state,labels:(row.labels || []).map(label=>label.name).join(', ') || undefined,url:row.html_url})),...found.more};
      }
      if(topic==='commits'){
        const rows=await github(c,env,'/commits?'+new URLSearchParams({since:iso(range.from),until:iso(range.to),per_page:'100'}));
        return {...base,commits:rows.length,...(rows.length===100?{note:'At least 100 commits.'}:{}),latest:rows.slice(0,25).map(row=>({message:String(row.commit?.message || '').split('\n')[0].slice(0,200),author:row.author?.login || row.commit?.author?.name}))};
      }
      const rows=await github(c,env,'/releases?per_page=5');
      return {repository:c.repo,releases:rows.map(row=>({name:row.name || row.tag_name,at:row.published_at,notes:String(row.body || '').slice(0,1200),url:row.html_url}))};
    }},
  airtable:{name:'Airtable',about:'Records in one table.',
    help:'Create a personal access token with the data.records:read scope for your base. Then open the table and copy its address. Briq reads up to 100 records.',
    docs:'https://airtable.com/create/tokens',
    fields:[field('table','Table address',{placeholder:'https://airtable.com/app…/tbl…'}),secretField('key','Access token','pat…')],
    clean:v=>{const m=/^https:\/\/airtable\.com\/(app\w{14})\/(tbl\w{14})(?:\/(viw\w{14}))?/.exec(v.table);
      need(m,'Paste the address of an Airtable table.');return {base:m[1],table:m[2],view:m[3] || '',key:token(v.key,'Airtable token')};},
    check:(c,env)=>call(env,'Airtable','https://api.airtable.com/v0/'+c.base+'/'+c.table+'?maxRecords=1',{headers:bearer(c.key)}),
    topics:{records:'the first 100 records in the table or view'},
    async read(c,env,topic,range,find){
      const data=await call(env,'Airtable','https://api.airtable.com/v0/'+c.base+'/'+c.table+'?'+new URLSearchParams({maxRecords:'100',...(c.view?{view:c.view}:{})}),{headers:bearer(c.key)});
      let rows=(data.records || []).map(row=>Object.fromEntries(Object.entries(row.fields || {}).map(([k,v])=>[k,Array.isArray(v)?v.map(x=>typeof x==='object'?x?.filename || x?.name || '':x).filter(Boolean).join(', ').slice(0,500):typeof v==='object' && v?v.text || v.name || '':typeof v==='string'?v.slice(0,800):v])));
      if(find)rows=rows.filter(row=>JSON.stringify(Object.values(row)).toLowerCase().includes(find));
      return {count:rows.length,records:rows};
    }},
  api:{name:'Custom API',about:'Any JSON, CSV or text endpoint, such as an internal stats API.',
    help:'Briq fetches this exact https address with a GET request. The key is sent as a bearer token unless you name another header.',
    fields:[field('url','Address',{placeholder:'https://api.example.com/stats'}),{...secretField('key','Key (optional)',''),optional:true},field('header','Header name (optional)',{optional:true,placeholder:'Authorization'})],
    clean:v=>{const header=headerName(v.header);return {url:httpsUrl(v.url,null,'Enter a public https address.'),header,key:headerValue(v.key,header)};},
    detail:c=>new URL(c.url).hostname,
    check:(c,env)=>call(env,'The API',c.url,{headers:{accept:'application/json, text/csv, text/plain',...customHeaders(c)},raw:true,limit:2*1024*1024}),
    topics:{data:'the endpoint response'},
    async read(c,env){
      let text=await this.check(c,env);
      if(c.key.length>=8)text=text.replaceAll(c.key,'[hidden]');
      try{return {data:JSON.parse(text)};}catch{return {data:text};}
    }}
};

// ---------- Destinations ----------
const markdownLink=/\[([^\[\]\n]{1,200})\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g;
const bold=/(^|[^*\w])\*\*([^*\n]+?)\*\*(?!\*)/g;
const heading=/^#{1,6}[ \t]+(.+?)[ \t#]*$/gm;
// Fits the model's Markdown to what each destination can show.
export function formatFor(target,body){
  const text=body.trim(),style=target.kind==='app'?target.type:target.kind;
  if(['discord','teams','webhook'].includes(style))return text;
  const links=text.replace(markdownLink,(all,label,url)=>label===url || url.replace(/^https?:\/\/(www\.)?/,'').replace(/\/$/,'')===label.replace(/\/$/,'')?url:label+': '+url);
  if(style==='slack' || style==='room')return links.replace(bold,'$1*$2*').replace(heading,(all,title)=>'*'+title.replace(/\*/g,'')+'*');
  return links.replace(bold,'$1$2').replace(heading,'$1');
}
const post=(env,label,url,json,headers)=>call(env,label,url,{json,headers,raw:true});
const phone=/^\+[1-9]\d{7,14}$/;
const twilioBase=c=>'https://api.twilio.com/2010-04-01/Accounts/'+c.sid;
const twilioAuth=c=>({authorization:'Basic '+Buffer.from(c.sid+':'+c.key).toString('base64')});
const telegram=(c,env,method,json)=>call(env,'Telegram','https://api.telegram.org/bot'+c.key+'/'+method,{json});
const webhookField=placeholder=>[secretField('url','Webhook address',placeholder)];

const destinations={
  slack:{name:'Slack',about:'Post to a channel.',limit:12000,
    help:'Create or open a Slack app, turn on Incoming Webhooks, add one to a channel and copy its address.',docs:'https://api.slack.com/messaging/webhooks',
    fields:webhookField('https://hooks.slack.com/services/…'),
    clean:v=>({url:httpsUrl(v.url,u=>u.hostname==='hooks.slack.com' && /^\/services\/[\w/]+$/.test(u.pathname),'Enter a Slack incoming webhook address that starts with https://hooks.slack.com/services/.')}),
    send:(c,env,m)=>post(env,'Slack',c.url,{text:m.body.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(bold,'$1*$2*'),unfurl_links:false,unfurl_media:false})},
  discord:{name:'Discord',about:'Post to a channel.',limit:2000,
    help:'In Discord, open the channel’s settings, choose Integrations → Webhooks and copy the webhook address.',
    fields:webhookField('https://discord.com/api/webhooks/…'),
    clean:v=>({url:httpsUrl(v.url,u=>/^(?:(?:ptb|canary)\.)?discord(?:app)?\.com$/.test(u.hostname) && /^\/api\/webhooks\/\d+\/[\w-]+$/.test(u.pathname),'Enter a Discord webhook address that starts with https://discord.com/api/webhooks/.')}),
    send:(c,env,m)=>post(env,'Discord',c.url,{content:m.body,allowed_mentions:{parse:[]}})},
  teams:{name:'Microsoft Teams',about:'Post to a channel or chat.',limit:12000,
    help:'In Teams, create a workflow from the template that sends webhook alerts to a channel or chat, and copy its address.',
    docs:'https://support.microsoft.com/en-us/workflows/send-messages-in-teams-using-incoming-webhooks',
    fields:webhookField('https://…environment.api.powerplatform.com/…'),
    clean:v=>({url:httpsUrl(v.url,u=>/\.(environment\.api\.powerplatform\.com|logic\.azure\.com)$/.test(u.hostname) && u.pathname.includes('/workflows/'),'Enter a Teams workflow webhook address.')}),
    send:(c,env,m)=>post(env,'Microsoft Teams',c.url,{type:'message',attachments:[{contentType:'application/vnd.microsoft.card.adaptive',contentUrl:null,
      content:{$schema:'http://adaptivecards.io/schemas/adaptive-card.json',type:'AdaptiveCard',version:'1.4',body:[{type:'TextBlock',text:m.body.replace(/\n+/g,'\n\n'),wrap:true}]}}]})},
  telegram:{name:'Telegram',about:'Message a group or a person through your bot.',limit:4000,
    help:'Create a bot with @BotFather and add it to your group. Leave Chat ID empty to use the most recent chat that messaged the bot.',docs:'https://t.me/BotFather',
    fields:[secretField('key','Bot token','123456:ABC…'),field('chat','Chat ID (optional)',{optional:true,placeholder:'-1001234567890'})],
    clean:v=>{need(/^\d{5,15}:[\w-]{20,80}$/.test(v.key),'Enter a valid Telegram bot token.');need(!v.chat || /^(-?\d{1,20}|@\w{4,40})$/.test(v.chat),'Enter a numeric chat ID or an @channel name.');return {key:v.key,chat:v.chat};},
    detail:c=>c.title || c.chat,
    check:async(c,env)=>{
      let chat;
      if(c.chat)chat=(await telegram(c,env,'getChat',{chat_id:c.chat})).result;
      else{
        const updates=(await telegram(c,env,'getUpdates',{limit:100})).result || [];
        chat=updates.map(u=>(u.message || u.channel_post || u.my_chat_member)?.chat).filter(Boolean).at(-1);
        need(chat,'No chat has messaged this bot yet. Send it a message, or add it to a group and mention it, then try again.');
      }
      need(chat?.id,'Telegram could not find that chat.');
      c.chat=String(chat.id);c.title=String(chat.title || [chat.first_name,chat.last_name].filter(Boolean).join(' ') || chat.username || chat.id).slice(0,80);
    },
    send:(c,env,m)=>telegram(c,env,'sendMessage',{chat_id:c.chat,text:m.body,link_preview_options:{is_disabled:true}})},
  sms:{name:'Text message',about:'Send texts through your Twilio account. Each person gets their own copy.',limit:1500,
    help:'Use your Twilio Account SID, auth token and a Twilio number or Messaging Service. Only add people who agreed to get these texts. Twilio charges for each one.',docs:'https://console.twilio.com/',
    fields:[field('sid','Account SID',{placeholder:'AC…'}),secretField('key','Auth token',''),field('from','Send from',{placeholder:'+15551234567 or MG…'}),field('to','Send to',{placeholder:'+15557654321, +15550001111'})],
    clean:v=>{
      need(/^AC[a-f0-9]{32}$/i.test(v.sid),'Enter a Twilio Account SID. It starts with AC.');
      const tidy=n=>n.replace(/[\s().-]/g,''),from=tidy(v.from),to=[...new Set(v.to.split(/[,;]/).map(tidy).filter(Boolean))];
      need(phone.test(from) || /^MG[a-f0-9]{32}$/i.test(from),'Enter the sending number with its country code, like +15551234567.');
      need(to.length && to.length<=10 && to.every(n=>phone.test(n)),'Enter up to 10 phone numbers with country codes, separated by commas.');
      return {sid:v.sid,key:token(v.key,'auth token'),from,to};
    },
    detail:c=>c.to.join(', '),
    check:(c,env)=>call(env,'Twilio',twilioBase(c)+'.json',{headers:twilioAuth(c)}),
    send:async(c,env,m)=>{
      let sent=0;
      for(const to of c.to){
        try{await call(env,'Twilio',twilioBase(c)+'/Messages.json',{headers:twilioAuth(c),form:{To:to,Body:m.body,[c.from.startsWith('MG')?'MessagingServiceSid':'From']:c.from},raw:true});sent++;}
        catch(error){if(sent)fail('Sent '+sent+' of '+c.to.length+' texts. '+error.message,502);throw error;}
      }
    }},
  webhook:{name:'Webhook',about:'Send results to Zapier, Make, n8n or your own service.',limit:12000,
    help:'Briq posts JSON with subject, text, automation and sentAt to this https address.',
    fields:[secretField('url','Webhook address','https://hooks.zapier.com/…'),{...secretField('key','Key (optional)',''),optional:true},field('header','Header name (optional)',{optional:true,placeholder:'Authorization'})],
    clean:v=>dataApps.api.clean(v),
    detail:c=>new URL(c.url).hostname,
    send:(c,env,m)=>post(env,'The webhook',c.url,{subject:m.subject,text:m.body,automation:m.automation || '',sentAt:iso(Date.now())},customHeaders(c))}
};

const apps={...dataApps,...destinations};
export const appKind=type=>Object.hasOwn(dataApps,type)?'data':Object.hasOwn(destinations,type)?'destination':null;
export const appName=type=>apps[type]?.name || 'App';
export const appTopics=type=>dataApps[type]?.topics || {};
export const appLimit=type=>destinations[type]?.limit || 4000;
export const appCatalog=()=>Object.entries(apps).map(([type,app])=>({type,kind:appKind(type),name:app.name,about:app.about,help:app.help,docs:app.docs || '',fields:app.fields}));

export async function prepareApp(type,values,env={}){
  if(!appKind(type))fail('Choose an app to connect.');
  const app=apps[type],input={};
  for(const item of app.fields){
    const value=typeof values?.[item.key]==='string'?values[item.key].trim():'';
    if(value.length>2000 || !value && !item.optional)fail('Fill in “'+item.label+'”.');
    input[item.key]=value;
  }
  const config=app.clean(input);
  try{await app.check?.(config,env);}catch(error){fail(error.message,error.status===429?429:400);}
  return {config,detail:app.detail?.(config) || ''};
}
export async function readApp(type,config,env,{topic,period,find}){
  const app=dataApps[type];
  if(!app)fail('This app cannot be read.');
  const chosen=Object.hasOwn(app.topics,topic)?topic:Object.keys(app.topics)[0];
  const result=await app.read(config,env,chosen,periodRange(period,env.timeZone,env.now?.() ?? Date.now()),typeof find==='string'?find.trim().toLowerCase():'');
  return {app:app.name,topic:chosen,...result};
}
export async function verifyApp(type,config,env={}){
  try{await dataApps[type]?.check?.({...config},env);}catch(error){fail(error.message,error.status===429?429:422);}
}
export const clip=(text,limit)=>text.length<=limit?text:text.slice(0,limit-1).trimEnd()+'…';
export async function sendToApp(type,config,env,message){
  const app=destinations[type];
  if(!app)fail('Messages cannot be sent to this app.');
  await app.send(config,env,{...message,body:clip(message.body,app.limit)});
}

import {treasuryDashboard} from './dashboard.mjs';
import {publicCue,researchRequest,researchPrompt,citedVisual} from './web-research.mjs';
import {publicRequest,pageText} from '../agents/agent-web.mjs';
import feeds from '../../src/features/data/query-data.js';
import {places} from './conversation-visual.mjs';
import {chartFormat,inlineChart,quantity} from './visual-values.mjs';
import {excluded} from './visual-director.mjs';
import {roomIntent} from './scout-room.mjs';

const cities=Object.keys(places).filter(k=>!['Mexico','Brazil','India','Canada','France','Germany','Japan'].includes(k));
const cityNames=Object.fromEntries(cities.map(name=>[name,name]));
const countries={'United States':'USA',USA:'USA',US:'USA','United Kingdom':'GBR',UK:'GBR',India:'IND',Canada:'CAN',China:'CHN',Mexico:'MEX',Brazil:'BRA',Germany:'DEU',Japan:'JPN',France:'FRA',Spain:'ESP',Italy:'ITA',Australia:'AUS','South Korea':'KOR',Singapore:'SGP',Indonesia:'IDN',Nigeria:'NGA',World:'WLD'};
const coins={Bitcoin:'BTC',BTC:'BTC',Ether:'ETH',Ethereum:'ETH',ETH:'ETH',Solana:'SOL',SOL:'SOL'};
const currencies={USD:'USD',dollars:'USD',EUR:'EUR',euros:'EUR',GBP:'GBP',pounds:'GBP',JPY:'JPY',yen:'JPY',INR:'INR',rupees:'INR',CAD:'CAD',CNY:'CNY',AUD:'AUD',CHF:'CHF',MXN:'MXN',BRL:'BRL'};
function codes(text,options){
  const values=[];
  for(const [word] of text.matchAll(new RegExp('\\b('+Object.keys(options).join('|')+')\\b','gi'))){
    if(word==='us')continue;
    const code=options[Object.keys(options).find(k=>k.toLowerCase()===word.toLowerCase())];
    if(!values.includes(code))values.push(code);
  }
  return values.slice(0,5);
}
const safeLink=value=>{
  try{
    const url=new URL(value);
    if(url.protocol==='https:'&&!url.username&&!url.password&&url.href.length<=1800)return url.href;
  }catch{}
};
const linkIn=s=>safeLink(s.match(/https:\/\/[^\s<>"']+/i)?.[0].replace(/[),.!]+$/,''));
const keepLocal=/\b(?:internally|workspace|file|inbox|our company|our sales|my|staff|payroll|employee|off the record|proprietary|api key|token|salary|account)\b/i;
const queryCue=/\b(?:show|look up|find|pull|read|chart|graph|check|plot|give|search|compare|what|how|see|latest|current|right now|today|forecast|research|visuali[sz]e|bring up|live|fetch|get|track|monitor|update)\b/i;

// Resolve known feeds locally. A broader search requires a directed
// question or clear public search wording. Never auto-fetch shared URLs.
export function sourceRequest(text,previous,entries=[],addressed=false,connected=false){
  const q=text.replace(/[’‘]/g,"'").trim();
  if(!q||q.length>500||/[|;]|:\s+(?!https:)/.test(q)||excluded.test(q)||keepLocal.test(q)||/[\n@]|\b(?:delete|post|publish|summarize the meeting|upload)\b/i.test(q))return;
  // Keep private navigation on the existing review path, including searches with a contact name.
  if(roomIntent(q)?.kind==='navigate'||/\b(?:search|filter|find|look up|check)\s+(?:in\s+)?(?:the\s+)?(?:crm|contacts?|e-?mail|slack|teams|jira|notion|calendar|drive|dropbox|hubspot|messages?|docs|notes|projects|files)\b/i.test(q))return;
  if(previous&&/^(?:please )?(?:refresh|update|check again|refresh (?:that|this|it|the data)|pull (?:that|it) again)[.!?]*$/i.test(q))return addressed?previous:undefined;
  const follow=previous&&/^(?:how about|what about|and |instead |now (?:for|in))\b/i.test(q);
  // A topic can also name a live feed. Use the supplied observations unless
  // the speaker explicitly requested public research.
  if(inlineChart(q)&&!publicCue.test(q.split(chartFormat,1)[0]))return;
  const research=researchRequest(q,previous,{addressed,connected});
  if(!addressed&&!/^(?:(?:please|hey|okay|so)[, ]+)*(?:what|how|can we|could we|let's|show|compare|check|look up|pull up|is it|do we know|give us|what's)\b/i.test(q))return research;
  // Resolve a reference only to an unambiguous public entity. Never append
  // meeting text to a query. A second speaker can supply the intent.
  const reference=/\b(?:there|those (?:places|countries|cities)|their|it|that (?:place|city|country)|these (?:countries|places)|in both)\b/i.test(q);
  function entities(options){
    const names=codes(q,options);
    if(names.length||!reference)return names;
    for(const entry of entries.slice(-6).reverse()){
      if(keepLocal.test(entry.text)||excluded.test(entry.text)||/https?:|@/.test(entry.text))continue;
      const earlier=codes(entry.text,options);
      if(earlier.length)return earlier.length===1||/\b(?:those|both|these|their)\b/i.test(q)?earlier:[];
    }
    return [];
  }
  if(addressed&&/\b(?:us |u\.s\. )?treasury (?:yield|yields|curve|rates|dashboard|spread)|\byield curve\b/i.test(q)&&
    !/\b(?:last|historical|history|previous|forecast|compare|vs|since|over|other|foreign|global|uk|european|japan|20\d\d)\b/i.test(q))
    return {kind:'treasury',title:'US Treasury curve',interval:900000};
  if(research?.style==='dashboard')return research;
  const weather=/\b(?:weather|temperature|(?:weather )?forecast|rain(?:fall)?|degrees outside)\b/i.test(q)||follow&&previous.kind==='weather';
  const comparison=/\b(?:and|vs\.?|versus|compared (?:to|with))\b/i.test(q);
  const city=weather&&!comparison&&!/\b(?:yesterday|history|historical|last year|next month|previous|20\d\d)\b/i.test(q)?entities(cityNames)[0]:null;
  if(weather&&city&&!/\b(?:sales|revenue|earnings|budget|market|cash flow|business)\b/i.test(q)&&(queryCue.test(q)||follow||/\?$/.test(q)))return {kind:'weather',city,
    fahrenheit:/fahrenheit|°f\b/i.test(q)||!!(follow&&previous.fahrenheit&&!/celsius/i.test(q)),
    rain:/\brain(?:fall)?\b/i.test(q)||!!(follow&&previous.rain),title:city+' forecast',interval:900000};
  const money=codes(q,currencies);
  if(money.length>=2&&(/\b(?:exchange|rates?|to|versus|vs|against|currency|currencies)\b/i.test(q))&&!/\d/.test(q)){
    return {kind:'fx',base:money[0],quotes:money.slice(1),title:'Exchange rates · 1 '+money[0],interval:900000};
  }
  const symbols=entities(coins);
  if(symbols.length&&(!comparison||symbols.length>=2)&&(follow&&previous.kind==='spot'||/\b(?:price|prices|trading at|worth|quote|spot|going for|right now)\b/i.test(q))&&!/\b(?:historical|past|yesterday|last|history|forecast|week|month|year|trend)\b/i.test(q))
    return {kind:'spot',symbols,quote:money[0]||'USD',title:'Spot prices · '+(money[0]||'USD'),interval:60000};
  const nations=entities(countries);
  const indicator=/\b(?:population|how many people live)\b/i.test(q)?'SP.POP.TOTL':/\bgdp\b/i.test(q)?'NY.GDP.MKTP.CD':follow&&previous.kind==='world'?previous.indicator:null;
  if(nations.length&&(!comparison||nations.length>=2)&&indicator&&!/\b(?:per capita|density|growth|forecast|ratio|real gdp|ppp|percent|20\d\d)\b/i.test(q))
    return {kind:'world',nations,indicator,title:indicator==='SP.POP.TOTL'?'Population':'GDP · current USD'};
  if(!addressed||!queryCue.test(q))return research;
  if(/\b(?:data|numbers|csv|json|chart|graph|figures|table|plot|stats|visualize)\b/i.test(q)){
    const url=linkIn(q)||(/\b(?:that|this|the|shared) (?:link|url|page|site|csv|feed|dataset)\b/i.test(q)&&entries.slice(-20).reverse().map(e=>linkIn(e.text)).find(Boolean));
    if(url&&!new URL(url).search)return {kind:'feed',url,title:new URL(url).hostname,table:/\btable\b/i.test(q)};
  }
  return research;
}

// Parse both orders of a compound request before the private file picker.
// Never append the transcript or a selected file to a public deck search.
export function publicSlideRequest(text,connected){
  const q=text.trim().replace(/^(?:(?:can|could|would|will) you |please |hey scout[, ]+)+/i,'');
  if(q.length>480||/\b(?:my|our|your|we|meeting|discussion|transcript|documents?|docs?|spreadsheets?|sheets?|workbooks?|workspace|folders?|files?|projects?|brief|private|internal|secret|confidential|notes?|send|email|upload|draft|do not|don't|never)\b|https?:|@/i.test(q))return;
  const target='(?:slide deck|slides|deck|presentation)';
  const after=new RegExp('^(.+?) (?:and (?:then )?|then |as )(?:make |turn (?:this|it|that|the results|those numbers) into |present |create |build |prepare |put (?:this|it|that) in )?(?:a |an )?'+target+'(?: for everyone)?[.!?]*$','i').exec(q);
  if(after)return sourceRequest(after[1],null,[],true,connected);
  const before=new RegExp('^(?:prepare|make|create|present|build|give us|generate|show us|put together) (?:a |an )?'+target+' (?:of|about|on|for|comparing) (.{4,300})$','i').exec(q);
  if(before&&/\b(?:web|public|current|today|news|online|latest|earnings|stock|benchmarks|research|market cap|treasury|financial results|annual reports?|filings?)\b/i.test(before[1]))
    return sourceRequest('Search the web for '+before[1],null,[],true,connected);
}

const headers={'User-Agent':'BriqMeetingPreview/1.0 (+https://briq.sh)','Accept':'application/json,text/csv,text/html;q=0.8'};
const source=(url,name,date)=>({url,name,date});
const figures=(title,rows)=>({kind:'canvas',style:'kpi',columns:['Label','Value','Unit'],title,rows});
const plot=(title,rows,name,style='bar',unit='')=>({kind:'data',title,style,panels:[{name,unit,rows}]});
function assertNumbers(rows){
  if(!rows?.length||rows.some(([label,n])=>typeof label!=='string'||!label||!Number.isFinite(n)))throw Error('Incomplete response');
  return rows;
}
function fromFeed(text,type,plan){
  let matrix;
  if(/json/i.test(type)||text.trim().startsWith('['))matrix=feeds.jsonRecordMatrix(JSON.parse(text));
  else if(/html/i.test(type)){
    const table=text.split(/<table\b[^>]*>/i,2)[1]?.split(/<\/table>/i,1)[0];
    if(!table)throw Error('No table');
    matrix=table.split(/<tr\b[^>]*>/i).slice(1,102).map(row=>row.split(/<t[dh]\b[^>]*>/i).slice(1,9).map(c=>pageText(c.split(/<\/t[dh]>/i,1)[0])));
  }else matrix=feeds.parseCSV(text.replace(/^\uFEFF/,''),type.includes('tab-separated')?'\t':',');
  const [fields,...records]=matrix;
  if(!fields||fields.length<2||records.length<2||records.length>10000)throw Error('Missing fields');
  const sample=records.slice(-30);
  const panels=[];
  for(let i=1;i<Math.min(fields.length,8);i++){
    const nums=sample.map(row=>quantity(String(row[i]).replace(/,/g,'').trim()));
    if(nums.some(n=>!n||n[1]!==nums[0][1]))continue;
    const rows=sample.map((r,j)=>[String(r[0]??'').slice(0,60),nums[j][0]]);
    if(rows.some(([label])=>!label))continue;
    panels.push({name:String(fields[i]).slice(0,55),unit:nums[0][1],rows});
    if(panels.length===3)break;
  }
  if(!panels.length)throw Error('No numeric series');
  return {kind:'data',style:plan.table?'table':'bar',title:plan.title,panels};
}

// A follow-up must transform the cited snapshot, never unrelated figures
// from the transcript. Reapply the same choice after a successful refresh.
export function sourceFormat(view,plan,style){
  if(!view?.sources||!style)return;
  const {panels,rows,columns,...meta}=view;
  if(['table','line','bar'].includes(style)){
    if(panels)return {...view,style};
    if(['heat','scatter','candles'].includes(view.style)){
      if(style!=='table')return;
      return {...meta,kind:'data',style,panels:columns.slice(1).map((name,i)=>({name,unit:'',rows:rows.map(r=>[r[0],r[i+1]])}))};
    }
    if(!rows?.length||!rows.every(r=>r[2]===rows[0][2]&&Number.isFinite(r[1])))return;
    if(plan.kind==='fx'&&style!=='table')return; // different quote currencies
    return {...meta,...plot(view.title,rows.map(([key,n])=>[key,n]),view.title,style,rows[0][2])};
  }
  if(!['pie','donut'].includes(style))return;
  if(['pie','donut'].includes(view.style))return {...view,style};
  if(panels?.length!==1)return;
  if(!['feed','search'].includes(plan.kind)&&!(plan.kind==='world'&&plan.nations.length>1&&!plan.nations.includes('WLD')))return;
  const series=panels[0];
  if(plan.kind==='search'&&(view.style==='line'||new Set(view.attribution.map(row=>row[1])).size>1))return;
  const total=series.rows.reduce((sum,[,n])=>sum+n,0);
  if(!Number.isFinite(total)||total<=0||series.rows.some(([,n])=>n<0)||
     (series.unit==='%'&&Math.abs(total-100)>.001))return;
  return {...meta,...figures(view.title,series.rows.map(([label,n])=>[label,n,series.unit])),style};
}

export async function fetchVisual(plan,{signal,fetchPage,search}){
  const read=async url=>{
    signal.throwIfAborted();
    const response=await publicRequest(url,{headers,signal,fetchPage,limit:512*1024,timeout:5200,follow:false});
    if(!response.ok||response.truncated)throw Object.assign(Error('Unavailable'),{status:response.status});
    return response;
  };
  const json=async url=>{
    // A single retry for a transient failure on a known public endpoint.
    // No retries for arbitrary links, rate limits or paid model searches.
    try{return JSON.parse((await read(url)).text);}
    catch(error){
      if(signal.aborted||(error.status&&error.status<500))throw error;
      return JSON.parse((await read(url)).text);
    }
  };
  const {title,kind}=plan;
  let view,sources=[];
  if(kind==='treasury')return treasuryDashboard({signal,fetchPage});
  if(kind==='weather'){
    const [lat,lon]=places[plan.city],field=plan.rain?'precipitation_sum':'temperature_2m_max';
    const url='https://api.open-meteo.com/v1/forecast?latitude='+lat+'&longitude='+lon+'&daily='+field+'&timezone=auto&forecast_days=5'+(plan.fahrenheit?'&temperature_unit=fahrenheit':'');
    const {daily,daily_units:units}=await json(url);
    const rows=assertNumbers(daily.time.map((day,i)=>[day.slice(5).replace('-','/'),daily[field][i]]));
    view=plot(title,rows,(plan.rain?'Rain':'Daily high')+' ('+units[field]+')','line');
    sources=[source(url,'Open-Meteo',daily.time[0])];
  }else if(kind==='fx'){
    const url='https://api.frankfurter.dev/v2/rates?base='+plan.base+'&quotes='+plan.quotes.join(',');
    const rates=await json(url);
    const selected=plan.quotes.map(code=>rates.find(r=>r.base===plan.base&&r.quote===code));
    view=figures(title,assertNumbers(selected.map(r=>[r.quote,r.rate,''])));
    sources=[source(url,'Frankfurter',Array.from(new Set(selected.map(r=>r.date))).join(' / '))];
  }else if(kind==='spot'){
    const prices=await Promise.all(plan.symbols.map(async symbol=>{
      const url='https://api.coinbase.com/v2/prices/'+symbol+'-'+plan.quote+'/spot';
      const {data}=await json(url);
      if(data.base!==symbol||data.currency!==plan.quote||!(+data.amount>0))throw Error('Invalid quote');
      return {row:[symbol,Number(data.amount),plan.quote==='USD'?'$':''],source:source(url,'Coinbase · '+symbol)};
    }));
    view=figures(title,assertNumbers(prices.map(p=>p.row)));sources=prices.map(p=>p.source);
  }else if(kind==='world'){
    const url='https://api.worldbank.org/v2/country/'+plan.nations.join(';')+'/indicator/'+plan.indicator+'?format=json&mrnev='+(plan.nations.length===1?6:1);
    const [,values]=await json(url);
    if(!Array.isArray(values)||plan.nations.some(n=>!values.some(v=>v.countryiso3code===n)))throw Error('Incomplete coverage');
    if(plan.nations.length===1){
      view=plot(title,assertNumbers(values.map(v=>[v.date,v.value]).reverse()),values[0].country.value,'line');
    }else view=plot(title,assertNumbers(values.map(v=>[v.country.value+' '+v.date,v.value])),'Latest observations','table');
    sources=[source(url,'World Bank',values.map(v=>v.date).sort().at(-1))];
  }else if(kind==='feed'){
    const response=await read(plan.url);
    view=fromFeed(response.text,response.headers.get('content-type')||'',plan);
    sources=[source(plan.url,title)];
  }else if(kind==='search'){
    if(search){
      const result=await search(researchPrompt(plan),signal,plan.subject);
      signal.throwIfAborted();
      const snapshot=citedVisual(plan,result);
      if(!snapshot)throw Error('No cited answer');
      return {...(sourceFormat(snapshot,plan,plan.style)||snapshot),checkedAt:Date.now()};
    }
    const items=[];
    if(plan.style==='dashboard'||plan.fresh||/\b(?:latest|current|now|today|live|prices?|news|earnings)\b/i.test(plan.subject))throw Error('Live search unavailable');
    const {pages}=await json('https://en.wikipedia.org/w/rest.php/v1/search/page?q='+encodeURIComponent(plan.subject)+'&limit=3');
    // An exact topic match wins over similarly named people, works or places.
    const exact=pages.find(p=>p.title.toLowerCase()===plan.subject.toLowerCase());
    for(const page of exact?[exact]:pages){
      const text=pageText(page.excerpt||page.description||'');
      if(!text)continue;
      items.push(['Wikipedia',page.title,text.slice(0,300)]);
      sources.push(source('https://en.wikipedia.org/wiki/'+encodeURIComponent(page.key),page.title));
    }
    if(!items.length)throw Error('No cited answer');
    view={kind:'timeline',style:'list',title,items};
  }
  if(!view||!sources.length)throw Error('No data');
  return {...view,sources,checkedAt:Date.now()};
}

import {dashboardSubject,dashboardPrompt,dashboardView} from './dashboard.mjs';
import {quantity} from './visual-values.mjs';
import {meetingCalculation} from './meeting-ask.mjs';

// Only a public subject is sent to Scout Chat. Never synthesize a free-text
// search from a transcript, private browser state or an earlier model answer.
const sensitive=/\b(?:our|my|your|us here|me here|we|they|you|i|myself|internal|private|team discussion|meeting|transcript|shared notes|what (?:we|they|i) (?:said|discussed)|this call|workspace|intranet|connected (?:apps?|api)|spreadsheets?|sheets?|documents?|workbooks?|folders?|our crm|gmail|onedrive|one drive|google drive|passwd|key|client list|access code|pin code|credentials?|bearer|cookie|token|address|phone number|bank account|personal|ssh|ssn|draft|send|invite|attachment|tasks?|remind|slides?|inbox|write|save|upload|export|edit|delete|forward|publish)\b|[@<>={}\\]|https?:|www\.|(?:\d[ -]?){7}/i;
const negative=/\b(?:not|never|without|stop|don't|dont|can't|avoid|cancel|shouldn't|didn't|no need)\b/i;
export const publicCue=/\b(?:look (?:it )?up|search (?:the )?(?:web|internet|online)|search for|online|on the (?:web|internet)|from the (?:web|internet)|using (?:the )?web|web (?:search|results)|public (?:data|sources|statistics|records)|fact[- ]check|research)\b/i;
const recent=/\b(?:latest|newest|current(?:ly)?|live|today(?:'s)?|now|recent|(?:past|last) (?:(?:\d+|\w+) )?(?:days?|weeks?|months?|years?)|yesterday|news|this (?:week|month|year)|ytd|year to date|real[- ]time|up[- ]to[- ]date)\b/i;
const fact=/\b(?:prices?|stocks?|shares?|returns?|market cap|earnings|gdp|inflation|temperature|forecast|weather|population|rate|statistics|stats|rankings?|scores?|standings|traffic|sales|revenue|production|emissions|funding|exports?|imports?|unemployment|election|results|box office|gross|users|visitors|downloads)\b/i;
const visual=/\b(?:heat ?map|scatter|candlesticks?|chart|graph|plot|visuali[sz]e|diagram|trend|timeline|bar chart|line chart|compare|side by side|table|breakdown|dashboard|map out)\b/i;
const lead=/^(?:(?:hey|okay|ok|so|please|now|and|well|actually)[, ]+|(?:could|would|can|will) (?:you|we|someone|anyone) (?:please )?|let's )+/i;
const action=/^(?:find|search|look up|give|show|pull|fetch|check|track|research|compare|chart|graph|plot|visuali[sz]e|what|which|why|when|how|who|where|does|did|is|are|explain|map|bring|build|make|draw|create|tell|see|put|fact[- ]check)\b/i;
const format=/\b(doughnut|donut|pie|table|bar|line|timeline|scatter|heat ?map|candlesticks?|ohlc)\b/i;
const layout={
  scatter:'Scatter plot. Header: Label | name of x measure with unit | name of y measure with unit. Each row needs a pair of values for the same observation.',
  heat:'Heatmap. Header: Label | column 1 | column 2 | etc. Use 2 to 8 named columns and one consistent unit.',
  candles:'Candlestick chart. Header: Period | Open | High | Low | Close. Use complete periods in chronological order, one currency.'
};
export function researchRequest(question,previous,{addressed,connected}){
  const q=question.replace(lead,'').replace(/[?.!]+$/,'').trim();
  if(!q||q.length>360||sensitive.test(q)||negative.test(q)||/["“”]|[\r\n;|]/.test(q))return;
  if(addressed&&previous?.kind==='search'&&/^(?:make|turn|change|switch|convert|show|expand)\s+(?:that|this|it|the results|these results|those numbers)(?:\s+(?:to|as|into))? (?:a |an )?(?:full |financial |live )?dashboard$/i.test(q)){
    return {...previous,style:'dashboard',continuation:true};
  }
  const explicit=publicCue.test(q);
  if(!explicit&&meetingCalculation(q)!==undefined)return;
  const dashboard=dashboardSubject(q);
  const company=/\b(?:public companies|stock|ticker|nasdaq|nyse|annual reports?|filings?|market cap|earnings|share prices?|financial (?:data|dashboard|results|performance|overview)|publicly traded)\b/i.test(q)||
    /\b[A-Z]{2,6}\b/.test(q.replace(/\b(?:KPI|FY|Q[1-4]|USD|EUR|YTD|ARR|EBITDA|EPS|GDP|CRM|ROI)\b/g,''));
  if(!addressed&&/\b(?:because|since|said|told|asked|discussed|customer|colleague|project|mentioned|client|recalled|agreed|decided)\b/i.test(q))return;
  const follow=previous?.kind==='search'&&q.match(/^(?:how about|what about|also include|add|compare (?:that|it) (?:to|with)|now (?:include|for|in)|include|do the same for|instead (?:use|for)) (.{2,96})$/i);
  if(follow&&!/^(?:the |a |an )?(?:bar|line|doughnut|donut|ring|table|pie|graph|chart|columns?|timeline|visual|same|it|that|these|those|this)\b/i.test(follow[1])){
    if(!addressed&&!explicit)return;
    const base=previous.base||previous.subject;
    const subject=base+'. '+q;
    return {kind:'search',subject,base,title:follow[1][0].toUpperCase()+follow[1].slice(1,70),style:previous.style,fresh:previous.fresh||recent.test(q),continuation:true};
  }
  // In ambient mode require an unmistakable public lookup request. Ordinary
  // conversation, even a mention of the news, is never a search instruction.
  if(!addressed&&(!connected||!explicit||!action.test(q)||/^(?:did|does|who|when|why|where|are|is|how)\b/i.test(q)))return;
  if(!action.test(q)&&!explicit&&!recent.test(q))return;
  const fresh=recent.test(q);
  const factual=fact.test(q);
  // Definition questions belong in chat unless the speaker asks for a lookup or live figures.
  if(!explicit&&!fresh&&!factual&&/^what (?:is|was) (?:an?|the meaning of|the definition of)\b/i.test(q))return;
  const namedComparison=/\b(?:vs\.?|versus|compared (?:to|with)|and|between|from \d{4}|over (?:the )?(?:past|last))\b/i.test(q);
  const referencingLocal=/\b(?:this|that|those|these|here|what we|what i|just said|last quarter|discussed|numbers we|the figures|the numbers|the dashboard)\b/i.test(q.replace(/\bthis (?:week|month|year)\b/gi,''));
  const meetingData=/\b(?:q[1-4]|quarter|assigned|discuss|agenda|decision|recap|brainstorm|availability|free|button|landing page|status update|weekdays?|chart type|mockup|workstream|todo|board|to do|expenses?|budget|agenda|costs?|orders|churn|project|proposal|figures|split|split up|options?|metrics|colleagues?|team|kanban|gantt|equation|reminders?)\b|[:$%]/i;
  const general=connected&&!meetingData.test(q)&&(
    /^(?:what (?:is|are|was|were)|who (?:is|was|invented|discovered)|how (?:far|big|large|tall|high|deep|fast|old|many|much)|where (?:was|is|are)|when (?:did|was|is)|which \w+ (?:has|had|is)|tell (?:us|me) about)\b/i.test(q)&&q.split(/\s+/).length>=5||
    /\b(?:chart|graph|plot|timeline|visualization|visualise|visualize|table|compare)\b.+\b(?:of|for|by|in|since|between|across|worldwide|top|versus|vs\.?)\s+\S+/i.test(q)&&!/\b(?:sales|customers?|revenue|growth|leads?|data|numbers|profit|profits)\b/i.test(q)||
    /^(?:search|look up|research)\s+\w+/i.test(q));
  if(!explicit&&!(addressed&&dashboard&&company&&!referencingLocal)&&(referencingLocal||!(general||(fresh&&(factual||visual.test(q)||action.test(q)))||
    connected&&!meetingData.test(q)&&(
    (visual.test(q)&&namedComparison&&!/[:$%]|\b(?:plan|option|vendor|proposal|task)s?\b/i.test(q))||
    (factual&&/^(?:what|which|how|when|who|where|why|is|does|did)\b/i.test(q)&&q.split(/\s+/).length>=4)))))return;
  const subject=q.replace(/^(?:(?:please|show us|show me|show|find|give us|pull up|look up|search|check|research|get|fetch|the|on|public|web|online|internet|for|about|from|using|data on|results for|overview of|and)\s+)+/i,'')
    .replace(/\s+(?:and (?:then )?(?:build|make|create|show|display|draw|plot)(?: (?:me|us))?|as|in) (?:a |an |the )?(?:(?:bar|line|pie|doughnut|donut) (?:chart|graph)|scatter plot|heat ?map|table|timeline)$/i,'')
    .replace(/\s+(?:online|on the (?:web|internet)|from the web)$/i,'').trim();
  if(subject.length<3||/^(?:this|that|it|these|those|them|what we|what they)\b/i.test(subject)||/^(?:the )?(?:web|website|internet|chart|results|latest|numbers|data)$/i.test(subject))return;
  let style=q.match(format)?.[1]?.toLowerCase();
  if(dashboard&&!/^(?:heat ?map|scatter|candlestick|ohlc)/.test(style||''))style='dashboard';
  if(style?.startsWith('heat'))style='heat';
  if(style==='ohlc'||style?.startsWith('candle'))style='candles';
  const title=subject.replace(/\s+(?:(?:and (?:then )?(?:build|make|create|show|display)|as|in) (?:a |an |the )?(?:financial |live )?dashboard)$/i,'').replace(/^(?:(?:build|create|make|show|prepare|give us) )?(?:a |an |the )?(?:financial |live )?(?:dashboard|scorecard) (?:for|of|comparing|on) /i,'').replace(/^(?:compare|plot|graph|chart|visualize|a (?:table|graph|chart|heat ?map|scatter plot) (?:of|comparing)|a (?:bar|line|pie|donut|doughnut) chart (?:of|comparing))\s+/i,'')||subject;
  return {kind:'search',subject,title:title[0].toUpperCase()+title.slice(1,70),style:style==='doughnut'?'donut':style,fresh};
}

export function researchPrompt(plan){
  if(plan.style==='dashboard')return plan.subject+'\n'+dashboardPrompt;
  if(Object.hasOwn(layout,plan.style))return plan.subject+'\nSearch public sources for this visualization. '+layout[plan.style]+
    ' Give a pipe-delimited header followed by up to twelve rows, each with a short label and numeric cells only. '+
    'Cite every row at the end of its own line. No Markdown table separator. Never estimate, interpolate or fill missing values.';
  return plan.subject+'\nUse live public web search. Prepare a visual for this question. '+
    'Return just the data. The client draws the chart. No commentary, headings, drawn bars or legends. Use reliable sources and the correct dates. Give up to 12 comparable observations in chronological order for a trend. '+
    'One observation per line: label | number | unit | observation date or period. For time series put the period in the label. Use a consistent unit, decimal point, no thousands separators, no table header. '+
    'If comparison is inappropriate, give up to five concise lines: topic | finding. Cite each individual line immediately on that line. Never estimate missing figures. Omit unverified claims.';
}
function clean(text){
  return text.replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)|https?:\/\/\S+|cite[^]*|【[^】]+】|\[\d+(?:,\s*\d+)*\]/gi,'')
    .replace(/\(\s*\)/g,'').replace(/[*_\x60]/g,'').replace(/^\s*(?:[-•] |\d+[.)] )/,'').replace(/\s+/g,' ').trim();
}
function parseNumber(raw){
  if(!/^(?:[$£€]\s*)?[+−-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?[kmb%]?$/i.test(raw))return;
  const normalized=raw.replace(/[\s,]/g,'').replace('−','-');
  const value=quantity(normalized);
  if(value)return value;
  const match=normalized.match(/^([$£€]?)([+-]?\d+(?:\.\d+)?)(%?)$/);
  if(match&&!(match[1]&&match[3])&&Number.isSafeInteger(+match[2]))return [+match[2],match[1]||match[3]];
}
function citationUrl(value){
  try{
    const url=new URL(value);
    if(url.protocol==='https:'&&!url.username&&!url.password&&url.href.length<=1800)return url.href;
  }catch{}
}
const temporal=/^(?:\d{4}(?:[-/]\d{1,2}){0,2}|Q[1-4](?: \d{4})?|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*(?: \d{4})?)$/i;
const unitAliases={usd:'$',eur:'€',gbp:'£',percent:'%',percentage:'%',none:'',count:'','-':''};
function measure(value){
  const key=value.toLowerCase();
  return Object.hasOwn(unitAliases,key)?unitAliases[key]:value;
}

// Work with original offsets, not indexOf(label). Similar labels, Markdown
// citation markers and repeated observations must not borrow one another's source.
export function citedVisual(plan,result){
  const text=result?.text;
  if(!text||!Array.isArray(result.citations))return;
  const sources=[],observations=[];
  const dashboard=plan.style==='dashboard';
  let omitted=false;
  const matrix=Object.hasOwn(layout,plan.style);
  const columns=matrix?clean(text.trim().split('\n')[0]).replace(/^\||\|$/g,'').split('|').map(s=>s.trim()):null;
  if(matrix){
    if(columns.some(s=>!s||s.length>48)||columns.length<3||columns.length>9)return;
    if(plan.style==='scatter'&&columns.length!==3)return;
    if(plan.style==='candles'&&columns.slice(1).join(' ').toLowerCase()!=='open high low close')return;
  }
  for(const m of text.matchAll(/[^\r\n]+/g)){
    const refs=result.citations.filter(c=>Number.isInteger(c.after)&&c.after>m.index&&c.after<=m.index+m[0].length&&citationUrl(c.url));
    if(!refs.length){
      if(dashboard&&m[0].includes('|'))omitted=true;
      continue;
    }
    // Remove provider-designated inline source markers after matching
    // the original offsets. Some providers place these inside parentheses.
    let content=m[0],end=m.index+content.length;
    for(const ref of refs.slice().sort((a,b)=>b.after-a.after)){
      if(!Number.isInteger(ref.before)||ref.before<m.index||ref.before>=ref.after||ref.after>end)continue;
      content=content.slice(0,ref.before-m.index)+content.slice(ref.after-m.index);
      end=ref.before;
    }
    const line=clean(content).replace(/^\||\|$/g,'').trim();
    if(!line||line.length>600)continue;
    const cells=line.split('|').map(c=>c.trim());
    const metric=dashboard?cells.shift():'';
    const [label,value='',detail='',period='']=cells;
    if(dashboard&&(cells.length!==4||!metric||metric.length>48||!label||!detail||!/\b(?:19|20)\d\d\b|\bFY ?\d{4}\b/i.test(period)||
      !/^[+−-]?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?%?$/.test(value))){
      omitted=true;continue;
    }
    let points;
    if(matrix){
      if(cells.length!==columns.length||label.length>55||cells.every((value,i)=>value===columns[i]))continue;
      points=cells.slice(1).map(x=>parseNumber(x)?.[0]);
      if(!points.every(Number.isFinite)||cells.slice(1).some(x=>/[$£€%a-z]/i.test(x)))continue;
      if(plan.style==='candles'&&(points[1]<Math.max(...points)||points[2]>Math.min(...points)))continue;
    }
    const amount=parseNumber(value);
    const type=dashboard&&/^count$/i.test(detail)?detail:measure(detail);
    const unit=amount?.[1]||type;
    if(amount?.[1]&&cells.length>=4&&type&&type!==amount[1]){omitted=true;continue;}
    const numeric=amount&&cells.length<=4&&label.length<=64&&unit.length<=38&&period.length<=42;
    if(dashboard&&(!numeric||!unit)){omitted=true;continue;}
    if(!label)continue;
    const links=[];
    for(const ref of refs.slice(0,3)){
      const url=citationUrl(ref.url);
      let index=sources.findIndex(s=>s.url===url);
      if(index===-1){
        if(sources.length>=(dashboard?32:12)){omitted=true;continue;}
        index=sources.push({name:new URL(url).hostname.replace(/^www\./,''),url})-1;
      }
      links.push(index+1);
    }
    if(!links.length)continue;
    const date=matrix?'':period||((amount?.[1]&&measure(detail)!==amount[1])?detail:'');
    observations.push({metric,points,prose:cells.length===1,label:numeric?label:label.slice(0,64),value:numeric?amount[0]:undefined,unit,date,links,
      legacy:cells.length===3&&!!amount?.[1]&&!!date,text:cells.length===1?line:cells.slice(1).filter(Boolean).join(' · ')});
    if(observations.length===(dashboard?32:12)){
      if(dashboard&&text.slice(m.index+m[0].length).includes('|'))omitted=true;
      break;
    }
  }
  if(!observations.length)return;
  if(dashboard)return dashboardView(plan,observations,sources,omitted);
  const {title,style}=plan;
  // A provider can append a cited chart legend. Exclude free prose only when
  // the requested plot has a complete comparable series. Keep every structured
  // row in the check so malformed or mixed-unit results still fall back to a list.
  const rows=observations.filter(f=>!f.prose);
  const comparable=rows.length>1&&rows.every(f=>f.value!==undefined&&f.unit===rows[0].unit);
  const plot=comparable&&(rows.length===observations.length||['bar','line','pie','donut'].includes(style));
  const facts=plot?rows:observations;
  const proof={sources,attribution:facts.map(({label,date,links})=>[label,date,links.join(', ')])};
  if(matrix){
    if(facts.length<2)return;
    return {...proof,kind:'canvas',title,style,columns,rows:facts.map(f=>[f.label,...f.points])};
  }
  if(!plot||style==='timeline'){
    return {...proof,kind:'timeline',style:'list',title,items:facts.map(f=>['Web',f.text===f.label?'Finding':f.label,f.text])};
  }
  const unit=facts[0].unit,symbol=['£','$','€','%'].includes(unit)?unit:'';
  const dates=new Set(facts.map(f=>f.date));
  const dated=facts.map(f=>[f.label+(dates.size>1&&f.date!==f.label&&f.date?' · '+f.date:''),f.value]);
  const trend=facts.every(f=>temporal.test(f.label));
  const commonDate=dates.size===1&&!trend?facts[0].date:'';
  const name=[symbol?'':unit,commonDate].filter(Boolean).join(' · ')||'Values';
  if(!style&&facts.every(f=>f.legacy))return {...proof,kind:'canvas',style:'values',title,
    columns:['Label','Value','Unit'],rows:facts.map(f=>[f.label+' · '+f.date,f.value,symbol])};
  return {...proof,kind:'data',title,style:['bar','line','table'].includes(style)?style:trend?'line':'bar',
    panels:[{name,unit:symbol,rows:dated}]};
}

import {treasuryCurve} from '../agents/agent-apps.mjs';

// One reporting date for the entire curve, including derived spreads.
// Keep percentages and basis points on different axes.
export async function treasuryDashboard({signal,fetchPage}){
  const {rates,asOf,url,stale}=await treasuryCurve({signal,fetchPage});
  const terms=Object.keys(rates).filter(k=>/^\d+(?:MONTH|YEAR)$/.test(k));
  const months=t=>parseInt(t)*(t.endsWith('YEAR')?12:1);
  const label=t=>t.replace('MONTH','m').replace('YEAR','y');
  const rows=terms.sort((a,b)=>months(a)-months(b)).map(t=>[label(t),rates[t]]);
  if(rows.length<2)throw Error('Incomplete yield curve');
  const spreads=[['10YEAR','2YEAR'],['10YEAR','3MONTH'],['30YEAR','5YEAR']]
    .filter(pair=>pair.every(k=>Number.isFinite(rates[k])))
    .map(([a,b])=>[label(a)+' − '+label(b),+(100*(rates[a]-rates[b])).toFixed(4)]);
  const panels=[{name:'Par yield',unit:'%',rows,style:'line'}];
  if(spreads.length)panels.push({name:'Term spread',unit:'bp',rows:spreads,style:'bar'});
  return {title:'US Treasury curve',kind:'data',style:'dashboard',panels,
    sources:[{name:'US Treasury',date:asOf,url}],checkedAt:Date.now(),
    notice:stale?'Older observation · '+asOf:'Daily close · '+asOf,
    attribution:panels.flatMap(p=>p.rows.map(([k])=>[p.name+' · '+k,asOf,'1']))};
}

const fiscal=/\b(?:market cap(?:italization)?|p\/e|earnings|ebitda|net (?:income|profit)|eps|operating margin|gross margin|stock price|share price|cash flow|dividend yield|profit margin|revenue|returns?|assets?|liabilities|debt)\b/gi;
export function dashboardSubject(q){
  const fields=new Set(q.toLowerCase().match(fiscal));
  return /\b(?:dashboards?|scorecard|multiple metrics|financial (?:data|overview|results|metrics|performance|comparison)|key (?:ratios|metrics)|kpis)\b/i.test(q)||fields.size>1;
}
export const dashboardPrompt='Search authoritative public sources for the requested dashboard. Prefer primary filings for company results. '+
  'Use up to six distinct metrics, up to 32 lines total. Each line MUST be: metric | company or category | number | unit | as-of date or fiscal period. '+
  'For one company over time use the period as category. Cite each observation at the end of its line. Use short labels and one consistent scale per metric, plain decimal numbers without commas or multipliers, units like USD million, %, USD, x. Include the date or fiscal year. '+
  'No header, estimates, uncited values or guessed figures. Distinguish trailing from quarterly values. If a measure cannot be sourced omit it.';

// No arithmetic across currencies, unlike scales, fiscal years or valuation ratios.
// Flatten provenance in the same order as the panels, including after regrouping.
export function dashboardView(plan,facts,sources,omitted){
  const groups=new Map(),seen=new Map();
  for(const f of facts){
    const key=f.metric.toLowerCase()+'\n'+f.unit.toLowerCase();
    const id=key+'\n'+f.label.toLowerCase()+'\n'+f.date.toLowerCase();
    if(seen.has(id)){
      const old=seen.get(id);
      if(old.value!==f.value)old.conflict=omitted=true;
      else old.links=[...new Set([...old.links,...f.links])];
      continue;
    }
    seen.set(id,f);
    if(!groups.has(key))groups.set(key,[]);
    groups.get(key).push(f);
  }
  const panels=[],attribution=[];
  for(const list of groups.values()){
    const entries=list.filter(f=>!f.conflict);
    if(!entries.length)continue;
    const {unit,metric}=entries[0];
    const dates=new Set(entries.map(f=>f.date));
    const common=dates.size===1;
    const trend=entries.length>1&&entries.every(f=>/^(?:\d{4}(-\d\d){0,2}|FY ?\d{4})$/i.test(f.label));
    if(trend)entries.sort((a,b)=>a.label.localeCompare(b.label,undefined,{numeric:true}));
    const rows=entries.map(f=>{
      attribution.push([metric+' · '+f.label,f.date,f.links.join(', ')]);
      return [common||f.label===f.date?f.label:f.label+' · '+f.date,f.value];
    });
    panels.push({name:metric,unit,period:common?entries[0].date:'',rows,style:trend?'line':'bar'});
  }
  if(!panels.length)return;
  return {kind:'data',title:plan.title,style:'dashboard',panels,attribution,sources,
    notice:omitted?'Partial results · check periods and sources':'Reported values · check periods and sources'};
}

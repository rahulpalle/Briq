// Only public room entries and explicitly addressed public turns are inputs.
// No file lookup, model call, or access to speaker histories on this path.
import {digits,inlineChart,spokenSeries,spokenValues} from './visual-values.mjs';
import {visualPhrase,spokenInput,suggestedFormat} from './conversation-visual.mjs';
import {boardRequest,boardView} from './visual-board.mjs';
import {processView} from './process-visual.mjs';
import {stageInsight} from './scout-stage.mjs';

const months='January February March April May June July August September October November December'.split(' ');
const period=/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|q[1-4])\b/gi;
const number=/^\s*(?:(?:was|were|is|at|to|of|:|=)\s*)?([$€£]?)([+-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?)(%|[kmb]\b| thousand\b| million\b)?(?=\s|[,;.!?]|$)/i;
const pretty=s=>s.charAt(0).toUpperCase()+s.slice(1);
const metrics=/\b(sales|revenue|orders|expenses|costs?|signups|users|profit|visits|conversions|leads|tickets|customers|downloads|growth|churn|budget|spend)\b/gi;
function series(text){
  // Normalize both "April $10k" and "$10k in April".
  text=text.replace(new RegExp('([$€£]?[+-]?[0-9,.]+(?:%|[kmb])?) (?:in|for) '+period.source,'gi'),'$2 $1')
    .replace(/(\b\w+) (sales|orders|revenue) (?:were|was|are|is) /gi,'$2 $1 ');
  const result=[];
  for(const part of text.split(/[;\n]|(?<=\d)\s+(?:and\s+)?(?=[a-z]+:)/i)){
    const prefix=part.match(/^\s*([\w -]{1,36}):\s*/);
    const name=part.match(metrics)?.at(-1)||prefix?.[1]||'Values';
    const body=prefix&&!prefix[1].match(period)&&!number.test(part.slice(prefix[0].length))?part.slice(prefix[0].length):part;
    const points=[];
    const matches=Array.from(body.matchAll(period));
    const pairs=matches.length?matches:Array.from(body.matchAll(/(?:^|,\s*|\band\s+)([a-z][\w -]{0,26}?)\s*(?=[:=]|\s+[$€£+-]?\d)/gi));
    for(const m of pairs){
      const value=number.exec(body.slice(m.index+m[0].length));
      if(!value)continue;
      const [,currency,raw,suffix='']=value;
      const unit=currency||(suffix==='%'?'%':'');
      const mult=({k:1e3,thousand:1e3,m:1e6,million:1e6,b:1e9})[suffix.trim().toLowerCase()]||1;
      const n=Number(raw.replaceAll(',',''))*mult;
      if(!Number.isFinite(n)||Math.abs(n)>1e12)continue;
      const label=matches.length?months.find(x=>x.toLowerCase().startsWith(m[1].toLowerCase()))||m[1].toUpperCase():pretty(m[1].trim());
      points.push({label,n,unit});
    }
    if(!points.length||points.some(p=>p.unit!==points[0].unit))continue;
    result.push({name:pretty(name.toLowerCase()),unit:points[0].unit,rows:points.map(p=>[p.label,p.n])});
  }
  return result;
}
function facts(entries){
  const groups=new Map();
  let flow;
  for(const {text} of entries){
    if(typeof text!=='string')continue;
    const steps=text.replace(/^(?:workflow|flow|process|steps):\s*/i,'').split(/\s*(?:->|→|=>|\bthen\b)\s*/i);
    if(steps.length>=3&&steps.length<=16&&steps.every(x=>x&&x.length<=72))flow=steps;
    for(const item of series(text)){
      const id=item.name+item.unit;
      let group=groups.get(id);
      if(!group&&item.rows.length<2&&!text.match(metrics)&&item.name==='Values')continue;
      if(!group)group={...item,values:new Map()};
      for(const [label,n] of item.rows)group.values.set(label,n);
      groups.delete(id);groups.set(id,group);
    }
  }
  return {flow,groups:[...groups.values()].reverse().map(({name,unit,values})=>({name,unit,rows:[...values].slice(-100)})).filter(x=>x.rows.length>=2)};
}
export function suggestion(entries,summary){
  const {flow,groups}=facts(entries.slice(-6));
  if(flow)return 'Show workflow';
  if(groups.length)return 'Show '+groups[0].name.toLowerCase()+' chart';
  if(summary.tasks.length+summary.decisions.length>=3)return 'Show meeting timeline';
}
export function visualEntries(entries){
  return entries.filter(e=>typeof e.text==='string'&&!e.scout&&!e.scoutPrompt&&!e.draft&&e.type!=='caption-interim'&&
    !/\b(?:private(?:ly)?|confidential|secret|password|off the record|do not share|don't share|don’t share|keep this between us)\b/i.test(e.text));
}

export function visualRequest(text,previous,entries=[]){
  if(!text||text.length>4000)return;
  text=text.replace(/[‘’]/g,"'");
  // Only an explicit diagram request can describe actions such as sending email.
  const flow=text.match(/^(?:(?:can|would|could) you |please )*(?:show|map|draw|diagram|build|visuali[sz]e|make|outline|sketch|design|chart|create|walk us through)\b[^:]{0,100}?\b(?:workflow|process map|process diagram|process|flow ?chart|decision tree|approval flow)\b(?:\s*(?::|—|[-–] )\s*([\s\S]+))?[.?! ]*$/i);
  if(flow&&!/\b(?:private|secret|my|password|confidential|do not|don't|never|off the record)\b/i.test(text)){
    return {kind:'flow',style:'flow',names:[],prompt:text,at:Date.now(),inline:flow[1]?{text:flow[1],at:Date.now()}:null};
  }
  if(/\b(private(?:ly)?|my|workspace|home|file|sheet|spreadsheet|crm|inbox|email|slides?|deck|presentation|draft|send|save|don’t|don't|do not|never|just me|only me|confidential|no need to|without showing)\b/i.test(text))return;
  if(/\b(?:message|document|doc|note|folder|appointment|event|reminder|mail|call|microphone|camera|recording)\b/i.test(text.split(/:\s/)[0]))return;
  if(/\b(?:not to|shouldn't|won't|can't|cannot|no need to|avoid|without showing|stop|cancel|nevermind|never mind|off the record)\b/i.test(text))return;
  if(previous?.style==='mock'&&!previous.raw&&/\b(?:headline|heading|title|hero text|subheading|button|tagline|call to action|cta)(?: text| label)? (?:to|should (?:say|be|read)|says?|is|reads?)\b/i.test(text)){
    return {...previous,corrections:[...(previous.corrections||[]).slice(-19),{text,at:Date.now()}],revisionTurn:true};
  }
  if(previous&&/^(?:(?:please|can you|could you) )?(?:actually|correction|make that|sorry|change|adjust|revise|update|correct)\b/i.test(text)&&
      /\d/.test(digits(text))&&!/\b(?:task|event|appointment|reminder|note|message|call|meeting|schedule|invite|file|chart|graph|table)\b/i.test(text)&&
      (previous.kind==='data'||['pie','donut','kpi','calendar','gantt','candles','scatter','heat'].includes(previous.style))){
    const correction={text:text.replace(/^(?:please|can you|could you) /i,''),at:Date.now()};
    return {...previous,corrections:[...(previous.corrections||[]).slice(-19),correction],revisionTurn:true};
  }
  let q=visualPhrase(text,previous);
  if(q==='show conversation visual'){
    const format=suggestedFormat(visualEntries(entries));
    if(format==='discussion highlights')return {kind:'highlights',style:'list',names:[],prompt:text,at:Date.now()};
    q='show '+format;
  }
  if(/\b(?:do not|not to|shouldn't|won't|can't|don't|cannot|no need to|don't want|avoid|without showing|stop|cancel|nevermind|never mind)\b/i.test(q))return;
  const switchTo=q.match(/^switch that to a (bar|line|table|pie|donut|doughnut)\b/i)?.[1]?.toLowerCase();
  if(switchTo&&previous?.kind==='canvas'&&['pie','donut','kpi'].includes(previous.style)){
    if(['bar','line','table'].includes(switchTo))return {...previous,display:switchTo,revisionTurn:true};
    return {...previous,style:switchTo==='pie'?'pie':'donut',display:null,revisionTurn:true};
  }
  const supplied=inlineChart(q);
  const board=boardRequest(q,previous);
  if(board){
    if(board.style==='math'&&!/^[0-9x.^+*/() -]+$/i.test(board.raw||'')&&!/\w+\(/.test(board.raw||''))board.raw=null;
    if(switchTo&&previous?.kind==='data')return {...board,prompt:text,names:previous.names,source:previous,revisionTurn:true};
    if(supplied&&['pie','donut'].includes(board.style))return {...board,raw:null,names:[],prompt:text,supplied};
    return {...board,prompt:text};
  }
  if(previous?.kind==='canvas')previous=null;
  if(!/^(?:show|display|pull up|bring up|put up|plot|graph|chart|draw|compare|visuali[sz]e|switch|change|turn|make|create|build|give|open|update|add|map|refresh|highlight|break down)\b/i.test(q))return;
  if(/^(?:show|open) (?:everyone |the room )?(?:the )?dashboard$/i.test(q))return;
  // Do not claim ordinary workspace or call commands that mention a metric.
  if(/\b(message|document|doc|note|folder|appointment|event|reminder|mail|call|microphone|camera|recording|screen)\b/i.test(q))return;
  if(/^(?:create|make|build|open|add|update)\b/i.test(q)&&!previous&&!/\b(chart|plot|dashboard|visual|diagram|flowchart|timeline|graph|table|comparison)\b/i.test(q))return;
  const inlineFlow=q.match(/(?:workflow|process|diagram|flowchart)\s*:\s*(.+)/i)?.[1];
  const hasData=!!supplied||series(q).some(x=>x.rows.length>=2);
  const follow=previous&&/\b(it|that|this|compare|instead|switch|refresh|highlight|add|update|as a)\b/i.test(q)&&!/^show (?:us )?(?:a |the )?dashboard of this quarter/i.test(q);
  if(/^(?:add|update|change|turn|refresh|highlight)\b/i.test(q)&&(!follow||/\b(?:task|event|note|message|folder|document|calendar|reminder|camera|microphone)\b/i.test(q)))return;
  let kind;
  if(/\b(flowchart|diagram|workflow|process|flow)\b/i.test(q))kind='flow';
  else if(/\b(timeline|milestones?|roadmap)\b/i.test(q))kind='timeline';
  else if(/\b(dashboard|overview|visuals?|charts?|graph|plot|compare|comparison|table|visuali[sz]e|trend|breakdown)\b/i.test(q)||hasData||q.match(metrics))kind='data';
  else if(follow)kind=previous.kind;
  if(!kind)return;
  if(follow&&kind==='data'&&previous.kind!=='data'&&!q.match(metrics)&&!hasData)return;
  if(!hasData&&!follow&&/^(?:create|make|build) (?:a |an )?(?:chart|graph)\b/i.test(q)&&!q.match(metrics))return;
  const meeting=!q.match(metrics)&&/\b(meeting|decisions?|tasks?|next steps|action items?|discussion|recap|actions)\b/i.test(q);
  if(kind==='data'&&!meeting&&!follow&&!hasData&&!q.match(metrics)&&!/(?:dashboard|visual|chart|graph|table|plot)/i.test(q))return;
  const style=/\bline\b/i.test(q)?'line':/\btable\b/i.test(q)?'table':/\bbar\b/i.test(q)?'bar':follow?previous.style:'bar';
  if(kind==='data'&&supplied)return {kind,style,names:[],prompt:text,at:Date.now(),supplied};
  if(kind==='data'&&follow&&previous.supplied&&!meeting&&!q.match(metrics))
    return {...previous,style,focus:q.match(/^highlight (.+)$/i)?.[1],revisionTurn:true};
  const names=q.match(metrics)?.map(s=>s.toLowerCase())||[];
  if(follow&&!meeting&&(!names.length||/^(?:add|compare)\b/i.test(q)))names.unshift(...previous.names);
  const inline=inlineFlow||(hasData?q:null);
  return {kind,style,prompt:follow?previous.prompt:text,at:follow?previous.at:Date.now(),revisionTurn:!!switchTo||!!(follow&&previous.kind===kind),corrections:follow?previous.corrections:undefined,meeting:meeting||!!(follow&&previous.meeting&&!names.length),names:[...new Set(names)],
    all:/\b(dashboard|overview|compare|comparison)\b/i.test(q)||!!(follow&&previous.all),
    quarter:/\b(?:last|previous|prior) quarter\b/i.test(q)||!!(follow&&previous.quarter),
    currentQuarter:/\b(?:this|current) quarter\b/i.test(q)||!!(follow&&previous.currentQuarter),
    focus:q.match(/^highlight (.+)$/i)?.[1],inline:inline?{text:inline,at:Date.now()}:follow?previous.inline:null,
    scope:meeting?(/decisions?/i.test(q)?'decisions':'')+(/action|task|next steps/i.test(q)?'actions':''):follow?previous.scope:''};
}
export function projectVisual(spec,entries,summary){
  entries=visualEntries(entries);
  const {kind,style,focus}=spec;
  if(spec.awaitData){
    const result=projectVisual({...spec,awaitData:false},entries,summary);
    if(result)return result;
    return {kind:'canvas',style:spec.style,title:spec.title,columns:[],rows:[],example:spec.awaitData,question:spec.awaitData};
  }
  if(kind==='highlights'){
    const recent=entries.slice(-6);
    return recent.length?{kind:'timeline',title:'Recent discussion',items:recent.map(e=>['Shared',e.name,e.text.slice(0,300)])}:null;
  }
  const source=kind==='data'?spokenSeries([...entries,...(spec.corrections||[])].sort((a,b)=>a.at-b.at)):entries;
  const {flow,groups}=facts(spec.inline?[...source,spec.inline].sort((a,b)=>a.at-b.at):source);
  if(kind==='canvas'){
    if(spec.display){
      const original=projectVisual({...spec,display:null},entries,summary);
      if(!original?.rows?.length)return original;
      if(!original.rows.every(row=>row[2]===original.rows[0][2])){
        return {...original,style:'values',title:'Key metrics'};
      }
      const panel={name:original.title,unit:original.rows[0][2],rows:original.rows.map(([k,n])=>[k,n])};
      return {kind:'data',style:spec.display,title:original.title,panels:[panel]};
    }
    if(spec.source){
      const src=projectVisual(spec.source,entries,summary);
      if(src?.panels?.length===1)return boardView(spec,entries,src.panels,summary,facts);
    }
    if(!spec.raw&&['pie','donut','kpi'].includes(style)){
      const values=spokenValues(spec,entries);
      if(values===null)return {...boardView(spec,[],[],summary,facts),question:'Which figures should I use for the split?'};
      if(values.length)return boardView({...spec,values},[],[],summary,facts);
    }else if(!spec.raw&&style!=='board'){
      const inferred=spokenInput(spec,entries);
      if(inferred){
        const view=boardView({...spec,raw:inferred,at:Infinity},entries,groups,summary,facts);
        if(view.rows.length)return view;
      }
    }
    const board=boardView(spec,entries,groups,summary,facts);
    if(!board.rows.length&&spec.interpreted){
      const answer=boardView({...spec,raw:spec.interpreted,at:Infinity},entries,groups,summary,facts);
      if(answer.rows.length)return {...answer,interpreted:true};
    }
    return board;
  }
  if(kind==='flow')return processView(entries,spec.inline?.text)||(flow&&{kind,title:'Process flow',steps:flow});
  const items=[];
  for(const e of entries){
    const value=e.name+' · '+(e.text.length>320?e.text.slice(0,319)+'…':e.text);
    const decision=summary.decisions.includes(value),task=summary.tasks.includes(value);
    if(decision||task||/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b\d{4}-\d\d-\d\d\b/i.test(e.text))
      items.push([decision?'Decision':task?'Action':'Milestone',e.name,e.text.slice(0,320)]);
  }
  if(kind==='timeline')return items.length?{kind,title:'Meeting timeline',items:items.slice(-30)}:null;
  let panels=groups.filter(g=>!spec.names.length||spec.names.includes(g.name.toLowerCase()));
  if(spec.style==='table'&&spec.meeting){
    const selected=items.filter(([type])=>type!=='Milestone'&&(!spec.scope||spec.scope.includes(type.toLowerCase())));
    return selected.length?{kind:'timeline',title:'Meeting notes',items:selected.slice(-30)}:null;
  }
  // A direct bar or table request should work with the same spoken
  // categories as a pie chart. Keep unlike units in separate table cells.
  if(spec.supplied||(!panels.length&&!spec.meeting&&!spec.quarter&&!spec.currentQuarter&&!spec.inline)){
    const categories=spec.names.length===1&&['budget','spend','cost','costs','expenses'].includes(spec.names[0]);
    const rows=spokenValues({...spec,style:categories?'categories':'figures',names:categories?[]:spec.names},entries);
    if(rows?.length>=2){
      const title=spec.supplied?.title||(categories?pretty(spec.names[0]):'Key figures');
      const unit=rows[0][2];
      if(rows.some(r=>r[2]!==unit))return {kind:'canvas',style:'values',title,columns:['Label','Value','Unit'],rows};
      return {kind,style,focus,title,panels:[{name:title,unit,rows:rows.map(([k,n])=>[k,n])}]};
    }
  }
  if(spec.meeting||(!panels.length&&!spec.names.length&&!spec.quarter)){
    panels=[];
    for(const [name,list] of [['Decisions',summary.decisions],['Actions',summary.tasks]]){
      if(spec.scope&&!spec.scope.includes(name.toLowerCase()))continue;
      const counts=new Map();
      for(const row of list){const speaker=row.split(' · ')[0];counts.set(speaker,1+(counts.get(speaker)||0));}
      if(counts.size)panels.push({name,unit:'',rows:[...counts]});
    }
  }
  if(spec.names.some(name=>!panels.some(p=>p.name.toLowerCase()===name)))return;
  if(spec.currentQuarter&&!spec.quarter){
    const index=Math.floor(new Date().getMonth()/3);
    panels=panels.map(g=>({...g,rows:g.rows.filter(([label])=>label==='Q'+(index+1)||Math.floor(months.indexOf(label)/3)===index)}));
    if(panels.some(g=>!g.rows.length))return;
  }
  if(spec.quarter){
    const count=panels.length;
    panels=panels.flatMap(g=>{
      const periods=g.rows.filter(([label])=>/^Q[1-4]$/.test(label)).sort();
      if(periods.length>=2&&+periods.at(-1)[0][1]-periods.at(-2)[0][1]===1)return [{...g,rows:periods.slice(-2)}];
      const quarters=[[],[],[],[]];
      for(const [label,value] of g.rows){
        const i=months.indexOf(label);
        if(i>=0)quarters[Math.floor(i/3)].push(value);
      }
      const last=quarters.findLastIndex(a=>a.length);
      if(last<1||quarters[last].length!==3||quarters[last-1].length!==3||g.unit==='%')return [];
      return [{...g,rows:[last-1,last].map(i=>['Q'+(i+1),quarters[i].reduce((a,b)=>a+b,0)])}];
    });
    if(count!==panels.length)return;
  }
  if(spec.names.length)panels.sort((a,b)=>spec.names.indexOf(a.name.toLowerCase())-spec.names.indexOf(b.name.toLowerCase()));
  panels=panels.slice(0,spec.all||spec.names.length>1?4:1);
  if(!panels.length)return;
  return {kind,style,focus,title:spec.quarter?'Quarter comparison':panels.length>1?'Meeting dashboard':panels[0].name,panels};
}

// Reuse the reviewed stage's exact-label arithmetic without giving a viewer
// permission to change that stage or picking a metric on their behalf.
export function visualInsight(view,question){
  if(view?.kind==='canvas'&&view.rows.length){
    if(view.style==='calendar'&&view.shared&&/\b(?:overlap|common (?:time|window)|when can we (?:all )?meet)\b/i.test(question))
      return {text:view.shared.length?'Shared availability from the hours mentioned: '+view.shared.map(([d,a,b])=>d+' '+a+' to '+b).join(', ')+'.':'There’s no shared time in the hours mentioned.'};
    if(['pie','donut','kpi'].includes(view.style)&&/\b(?:highest|lowest|largest|biggest|smallest|most|least)\b/i.test(question)&&new Set(view.rows.map(r=>r[2])).size===1){
      const low=/\b(?:lowest|smallest|least)\b/i.test(question);
      const n=(low?Math.min:Math.max)(...view.rows.map(r=>r[1]));
      const labels=view.rows.filter(r=>r[1]===n).map(r=>r[0]),unit=view.rows[0][2];
      return {text:labels.join(' and ')+(labels.length>1?' tie for':' has')+' the '+(low?'smallest':'largest')+' value at '+(unit==='%'?n+'%':unit+n.toLocaleString('en-US'))+'.'};
    }
  }
  if(!view?.panels)return;
  const named=view.panels.filter(p=>(' '+question.toLowerCase().replace(/[?!.,]/g,' ')+' ').includes(' '+p.name.toLowerCase()+' '));
  // Prefer the most specific label, for example Revenue growth over Revenue.
  const panels=named.length?named.filter(p=>!named.some(other=>other!==p&&
    other.name.toLowerCase()!==p.name.toLowerCase()&&other.name.toLowerCase().includes(p.name.toLowerCase()))):view.panels;
  if(panels.length!==1)return;
  const panel=panels[0];
  if((panel.unit==='%'||view.sources)&&/\btotal\b/i.test(question))return {text:'These observations may not be additive. Compare a single measure instead.'};
  const answer=stageInsight({kind:'dashboard',metric:panel.name,rows:panel.rows,title:view.title,index:null},question);
  if(answer)return {text:answer.text+(view.sources?' '+[panel.unit,panel.period||view.sources[0].date].filter(Boolean).join(' · '):'')};
}

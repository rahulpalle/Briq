import {commonWindows} from './visual-schedules.mjs';
// Public meeting data only. Each format includes an example for empty rooms.
const formats={
  pie:[/\bpie(?: chart)?\b|break down .* by/i,'Breakdown','Marketing 40, Product 35, Operations 25'],
  donut:[/\b(donut|doughnut)\b/i,'Share','Marketing 40, Product 35, Operations 25'],
  heat:[/\bheat ?map/i,'Heatmap','Design 3 7 5; Build 8 4 2'],
  scatter:[/\bscatter/i,'Scatter plot','A 2 5; B 4 9'],
  candles:[/\b(candlestick|ohlc|candle chart)/i,'Open · High · Low · Close','Mon 10 15 8 12; Tue 12 14 9 10'],
  gantt:[/\bgantt|map out .*launch/i,'Project timeline','Plan 2027-01-02 2027-01-05; Launch 2027-01-06 2027-01-08'],
  board:[/\bwhite ?board|^sketch .*system/i,'Whiteboard',''],
  mind:[/\bmind ?map|brainstorm/i,'Mind map','Launch > Product > Beta; Launch > Growth > Ads'],
  org:[/\borg(?:anization(?:al)?)? chart/i,'Organization','Maya > Alex; Maya > Sam'],
  kpi:[/\bkpis?\b|revenue.*expenses.*profit/i,'Key metrics','Revenue $50k, Expenses $32k, Profit $18k'],
  map:[/\b(?:world map|interactive map|map of|geographic map|customer map|where .*located|locations on a map)/i,'Locations','London 51.5 -0.12; Boston 42.36 -71.06'],
  compare:[/\bcomparison cards?|^compare .*proposals?/i,'Comparison','Alpha | $50 | Fast; Beta | $40 | Flexible'],
  calendar:[/\bavailability|calendar view/i,'Availability','Maya Mon 09:00-11:00; Lee Mon 10:00-12:00'],
  kanban:[/\bkanban|work by status|task board/i,'Task board','To do | Plan; In progress | Design; Done | Research'],
  site:[/\bwebsite|web ?page|^pull up https:/i,'Website','https://example.com'],
  image:[/\b(image|photo|picture)\b/i,'Image','https://example.com/photo.png'],
  mock:[/\bmock-?up|wireframe|design could look/i,'Design preview','Product launch | Meet the team | Get started'],
  math:[/\bequation|(?:graph|plot) (?:y\s*=|f\(x\)|.*\bx\b)/i,'Function graph','y = sin(x)']
};
export const examples=Object.fromEntries(['pie','kpi','heat','scatter','candles','gantt','mind','org','compare','calendar','kanban','mock'].map(k=>[k,formats[k][2]]));
export function boardRequest(q,prev){
  if(!/^(show|display|pull up|bring up|put up|plot|graph|draw|compare|visuali[sz]e|switch|turn|make|create|build|give|open|map|break down|sketch|organize|refresh)\b/i.test(q))return;
  if(/^refresh\b/i.test(q)&&prev?.kind==='canvas')return prev;
  if(/\b(?:message|document|doc|note|folder|appointment|event|reminder|mail|call|microphone|camera|recording|screen)\b/i.test(q.split(/:\s/)[0]))return;
  const style=Object.keys(formats).find(k=>formats[k][0].test(q.split(/:\s/)[0]));
  if(!style)return;
  let raw=q.match(/:\s+(.+)/s)?.[1];
  if(style==='math')raw=raw||q.split(/(?:y|f\(x\))\s*=/i)[1]||q.replace(/^(graph|plot)\s+/i,'');
  if(['image','site'].includes(style))raw=q.match(/https:\/\/\S+/i)?.[0];
  if(!raw&&['pie','donut'].includes(style)&&['pie','donut'].includes(prev?.style))raw=prev.raw;
  const names=q.split(/:\s/)[0].toLowerCase().match(/\b(?:sales|revenue|orders|expenses|profit|spending|spend|budget|customers|users|costs)\b/g)||[];
  return {kind:'canvas',style,names,raw:raw?.trim().slice(0,1800),at:Date.now(),strokes:[],moves:[]};
}
// Recursive descent, restricted to pure arithmetic. Never evaluate participant code.
function equation(source){
  const text=source.toLowerCase().replace(/^y\s*=/,'').replace(/\s/g,'').replace(/π/g,'pi').replace(/(\d|\))(?=x|\(|pi)/g,'$1*');
  if(!text||text.length>96)return [];
  const tokens=text.match(/\d+\.?\d*|\.\d+|[a-z]+|./g);
  let i=0;
  function parse(min=0){
    const t=tokens[i++];
    let f;
    if(t==='('){f=parse();if(tokens[i++]!==')')throw Error();}
    else if(t==='-'){const a=parse(3);f=x=>-a(x);}
    else if(t==='x')f=x=>x;
    else if(t==='pi')f=()=>Math.PI;
    else if(Number.isFinite(Number(t)))f=()=>Number(t);
    else if(['sin','cos','tan','abs','sqrt','exp','log'].includes(t)&&tokens[i]==='('){const a=parse(4);f=x=>Math[t](a(x));}
    else throw Error();
    while(i<tokens.length){
      const op=tokens[i],p=({'+':1,'-':1,'*':2,'/':2,'^':3})[op];
      if(!p||p<min)break;
      i++;const a=f,b=parse(p+(op==='^'?0:1));
      f=x=>op==='+'?a(x)+b(x):op==='-'?a(x)-b(x):op==='*'?a(x)*b(x):op==='/'?a(x)/b(x):a(x)**b(x);
    }
    return f;
  }
  try{
    const f=parse();
    if(i!==tokens.length)return [];
    return Array.from({length:201},(_,j)=>{const x=(j-100)/10;return [x,f(x)];}).filter(([,y])=>Number.isFinite(y));
  }catch{return [];}
}
export const statuses=['To do','In progress','Done'];
export function boardView(spec,entries,groups,summary,facts){
  const {style,raw,at}=spec,[pattern,title,example]=formats[style];
  const tagged=entries.filter(e=>typeof e.text==='string'&&/:\s/.test(e.text)&&pattern.test(e.text.split(':')[0])).at(-1);
  const input=tagged&&(!raw||tagged.at>at)?tagged.text.replace(/^.*?:\s+/,''):raw||'';
  const parts=input.split(/[;\n]/).map(s=>s.trim()).filter(Boolean).slice(0,40);
  let rows=[],columns=[],label=title;
  const split=sep=>parts.map(s=>s.split(sep).map(x=>x.trim().slice(0,100))).filter(r=>r.every(Boolean));
  if(style==='math'){
    columns=['x','y'];rows=equation(input);if(rows.length)label='y = '+input.replace(/^y\s*=/i,'').trim();
  }else if(style==='board'){
    columns=['Stroke','Points'];rows=spec.strokes.map(({points},i)=>[i+1,JSON.stringify(points)]);
  }else if(style==='site'||style==='image'){
    columns=['URL'];
    try{const url=new URL(input);if(url.protocol==='https:'&&!url.username&&!url.password)rows=[[url.href]];}catch{}
  }else if(style==='pie'||style==='donut'||style==='kpi'){
    const chosen=tagged&&(!raw||tagged.at>at)?tagged.at:at;
    if(input){
      const base=facts([{text:input}]).groups[0];
      groups=base?facts([{text:input},...entries.filter(e=>e.at>chosen)]).groups.filter(g=>g.name===base.name&&g.unit===base.unit):[];
    }else if(spec.names.length){
      groups=groups.filter(g=>spec.names.includes(g.name.toLowerCase()));
    }
    columns=['Label','Value','Unit'];
    if(style==='kpi'&&!input&&groups.length>1)rows=groups.slice(0,6).map(g=>[g.name,g.rows.at(-1)[1],g.unit]);
    else if(groups.length)rows=groups[0].rows.map(([k,v])=>[k,v,groups[0].unit]);
    if(!input&&style==='kpi'&&spec.names.length>1&&groups.length<spec.names.length){
      const latest=entries.map(e=>facts([e]).groups[0]).reverse().find(g=>g&&spec.names.every(n=>g.rows.some(([key])=>key.toLowerCase()===n)));
      rows=latest?latest.rows.filter(([key])=>spec.names.includes(key.toLowerCase())).map(([key,n])=>[key,n,latest.unit]):[];
    }
    if(spec.values)rows=spec.values;
    if(style!=='kpi'&&rows[0]?.[2]==='%'){
      const total=rows.reduce((sum,row)=>sum+row[1],0);
      if(Math.abs(total-100)>0.001)return {kind:'canvas',style,title:label,columns,rows:[],example,
        question:'These shares total '+Number(total.toFixed(3))+'%. '+(total<100?'What accounts for the remaining '+Number((100-total).toFixed(3))+'%?':'Which percentages should I correct?')};
    }
    if(style!=='kpi'&&(rows.some(r=>r[1]<0)||!rows.some(r=>r[1]>0)))rows=[];
  }else if(style==='mind'||style==='org'){
    columns=['Parent','Child'];const parents=new Map();
    for(const path of split(/->|>|→/))for(let i=1;i<path.length;i++){
      const child=path[i];let parent=path[i-1];
      while(parent&&parent!==child)parent=parents.get(parent);
      if(!parent&&parents.size<60)parents.set(child,path[i-1]);
    }
    rows=[...parents].map(([b,a])=>[a,b]);
  }else if(style==='compare'||style==='mock'){
    rows=split(/\|/).filter(r=>r.length>=2).map(r=>r.slice(0,8));
    columns=Array.from({length:Math.max(1,...rows.map(r=>r.length))},(_,i)=>i?'Detail '+i:'Name');
  }else if(style==='kanban'){
    columns=['Status','Task'];
    rows=split(/\|/).filter(r=>r.length===2&&statuses.some(s=>s.toLowerCase()===r[0].toLowerCase()));
    if(!input)rows=(summary.tasks||[]).slice(0,30).map(t=>['To do',String(t)]);
    rows=[...new Map(rows.map(row=>[row[1],row])).values()];
    const moves=new Map(spec.moves);
    rows=rows.map(([s,t])=>[moves.get(t)||statuses.find(k=>k.toLowerCase()===s.toLowerCase()),t]);
  }else if(style==='calendar'){
    columns=['Person','Day','From','To'];
    for(const part of parts){
      const m=part.match(/^(.+?)\s+(\w+|\d{4}-\d\d-\d\d)\s+([01]\d:\d\d|2[0-3]:\d\d)\s*[-–]\s*([01]\d:\d\d|2[0-3]:\d\d)$/);
      if(m&&m[3]<m[4]&&!/:[6-9]/.test(part))rows.push(m.slice(1));
    }
  }else if(style==='gantt'){
    columns=['Phase','Start','End'];
    for(const part of parts){
      const m=part.match(/^(.+?)\s+(\d{4}-\d\d-\d\d)\s+(?:to\s+)?(\d{4}-\d\d-\d\d)$/);
      if(m&&Date.parse(m[2])<=Date.parse(m[3])&&m.slice(2).every(d=>new Date(d).toISOString().startsWith(d)))rows.push(m.slice(1));
    }
  }else{
    columns=({map:['Place','Latitude','Longitude'],scatter:['Label','X','Y'],candles:['Period','Open','High','Low','Close'],heat:['Label']})[style];
    for(const part of parts){
      const m=part.match(/^(.+?)\s+([-+.\d ,]+)$/);
      if(!m)continue;
      const a=m[2].trim().split(/[\s,]+/).map(Number);
      if(!a.every(Number.isFinite)||a.some(n=>Math.abs(n)>1e12))continue;
      if(style==='heat'&&!rows.length&&a.length<=16)columns=['Label',...a.map((_,i)=>String(i+1))];
      if(a.length!==columns.length-1)continue;
      if(style==='map'&&(Math.abs(a[0])>90||Math.abs(a[1])>180))continue;
      if(style==='candles'&&(a[1]<Math.max(...a)||a[2]>Math.min(...a)))continue;
      rows.push([m[1],...a]);
    }
  }
  const view={kind:'canvas',style,title:label,columns,rows,example:rows.length?'':example};
  if(style==='calendar'&&new Set(rows.map(row=>row[0])).size>1)view.shared=commonWindows(rows);
  return view;
}

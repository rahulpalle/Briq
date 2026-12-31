// Convert English captions to values before splitting at clause boundaries.
// Preserve currency, sign, decimal places and scale even across ASR variants.
const units='zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const tens='zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const scales={hundred:100,thousand:1e3,million:1e6,billion:1e9};
const small=[...units,...tens.slice(2)].join('|');
const wordNumber=new RegExp('\\b(?:'+small+')(?:[ -](?:hundred|thousand|million|billion|'+small+'))*\\b','gi');
const fraction=new RegExp('\\bpoint ((?:(?:'+units.slice(0,10).join('|')+')\\b[ -]?)+)','gi');
export function digits(text){
  return text.replace(/[’‘]/g,"'").replace(/(\d),(?=\d{3}\b)/g,'$1')
    .replace(fraction,(_,s)=>'point '+s.trim().toLowerCase().split(/[ -]/).map(w=>units.indexOf(w)).join(''))
    .replace(/\b(hundred|thousand) and (?=(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|\w+ty)\b)/gi,'$1 ')
    .replace(wordNumber,raw=>{
      let n=0,total=0;
      for(const w of raw.toLowerCase().split(/[ -]/)){
        if(units.includes(w))n+=units.indexOf(w);
        else if(tens.includes(w))n+=tens.indexOf(w)*10;
        else if(w==='hundred')n*=100;
        else{total+=n*scales[w];n=0;}
      }
      return String(total+n);
    })
    .replace(/(\d) point (\d+)/gi,'$1.$2')
    .replace(/\b(?:minus|negative) (?=\d)/gi,'-')
    .replace(/(\d)\s*(?:percent|per cent)\b/gi,'$1%')
    .replace(/(\d)\s*(thousand|million|billion|k|m|b)\b/gi,(_,n,m)=>n+({thousand:'k',million:'m',billion:'b'}[m.toLowerCase()]||m))
    .replace(/([$€£])\s+(?=-?\d)/g,'$1')
    .replace(/(?<![$€£\d.])(-?\d+(?:\.\d+)?[kmb]?)\s+(?:us )?(dollars?|euros?|pounds?)\b/gi,(_,n,u)=>({d:'$',e:'€',p:'£'}[u[0].toLowerCase()]+n));
}
const amountSource='([$€£]?)([+-]?\\d+(?:\\.\\d+)?)([kmb%]?)(?![\\w%])';
const amount=new RegExp('^'+amountSource+'$','i');
export function quantity(raw){
  const m=raw.match(amount);
  if(!m||m[1]&&m[3]==='%')return;
  const n=Number(m[2])*({k:1e3,m:1e6,b:1e9}[m[3].toLowerCase()]||1);
  if(Number.isFinite(n)&&Math.abs(n)<=1e12)return [n,m[1]||(m[3]==='%'?'%':'')];
}
export const metric=/\b(sales|revenue|orders|expenses|costs?|signups|users|profit|visits|conversions|leads|tickets|customers|downloads|growth|churn|budget|spend)\b/i;
export const period=/\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|q[1-4])\b/i;
export const value=new RegExp(amountSource,'i');
const tentative=/\b(?:maybe|forecast|if|might|not|could|would|hypothetical|example|suppose|instead of)\b/i;
const correct=/^(?:actually|sorry|no[, ]|correction|make that|i meant|change|update|revise|adjust|correct|move|instead)\b/i;
export const clean=s=>s.trim().replace(/^(?:(?:actually|instead|correction|sorry|no|and|but|then|our|the|we|for|on|in|so|also|now|it's|it was|make that|i think)[, :]+)+/i,'').replace(/[,.!;? ]+$/,'');
const title=s=>s.charAt(0).toUpperCase()+s.slice(1);
function clauses(text){
  return digits(text).replace(/\b(?:change|update|revise|adjust|correct|move|make) ([a-z ]{1,30}?) (?:to |be )?(?=[$€£]?-?\d)/gi,'$1 is ')
    .split(/(?:[,;]|\.(?=\s)|\s+(?:and|while|but|then)\s+)\s*/i).map(clean).filter(Boolean);
}

// Carry a metric only within a recent sequence. Do not turn calendar dates
// or figures from hypothetical questions into observed data.
export function spokenSeries(entries){
  let last,previous;
  const out=[];
  for(const e of entries){
    if(tentative.test(e.text)||/\?\s*$/.test(e.text))continue;
    const next=[];
    for(const part of clauses(e.text)){
      const m=part.match(metric)?.[1],p=part.match(period)?.[1];
      if(m)last=m;
      if(!p&&previous&&correct.test(e.text)){
        const n=part.replace(/^(?:that was|it should be|that's|i meant|it is)\s+/i,'');
        if(quantity(n)){
          const [,unit]=quantity(n);
          next.push(previous.label+(unit?n:previous.unit==='%'?n+'%':previous.unit+n));
        }
        continue;
      }
      if(!p||!last||part.match(new RegExp(period.source,'gi')).length!==1)continue;
      const rest=part.replace(period,'');
      const values=rest.match(new RegExp(value.source,'gi'));
      if(values?.length!==1||!m&&!/^(?:was|is|at|came|reached|it|we|hit|went|rose|climbed|fell|dropped|grew|got|totaled|actually|[$€£\d+-])/i.test(rest.trim()))continue;
      const parsed=quantity(values[0]);
      if(!parsed)continue;
      previous={label:last+': '+p+' ',unit:parsed[1]};
      next.push(previous.label+values[0]);
    }
    if(!next.length||!last||e.text.includes(':'))out.push(e);
    if(next.length)out.push({...e,text:next.join('; ')});
    if(!next.length&&!metric.test(e.text)&&e.text.length>35){previous=null;last=null;}
  }
  return out;
}

const link=/\s+(?:is|was|were|are|gets?|got|receives?|takes?|accounts? for|comes? in at|came (?:in )?at|came to|totaled|reached|made up|costs?|spent|at|has|had|hit|grew to|rose to|went to|should be|actually is|earned|brings in|represents|makes up|will (?:get|take|be)|stands at|sits at|landed at|went up to|ended up at)\s+(?:about |around |roughly )?/i;
function namedValue(part){
  const match=part.match(value);
  if(!match)return;
  const before=part.slice(0,match.index).trim(),after=part.slice(match.index+match[0].length).trim();
  const [n,unit]=quantity(match[0])||[];
  if(n===undefined||value.test(after))return;
  const reversed=after.match(/^(?:of (?:the |our )?(?:budget|spending) )?(?:will go to|goes to|went (?:to|towards?|into)|for|on|to|into|towards?|is (?:for )?|allocated to|belongs to)\s*(.+)$/i);
  const label=clean(reversed?reversed[1]:(' '+before+' ').replace(link,' ').trim());
  if(!label||label.length>40||/^(?:show|give|can|plot|graph|chart|draw|make|put|visualize|see|switch|turn|create|build|spent|allocate|budgeted|invested)\b/i.test(label)||
      /\d|\b(?:i|we|it|they|maybe|if|not|left|other|remaining|about|will|was|were|has|had|that|this|today|tomorrow)\b/i.test(label)||period.test(label))return;
  if(!reversed&&after&&!/^(?:in total|total|of (?:the |our )?(?:budget|spend|total|costs)|this (?:month|week|quarter|year)|so far|each|per (?:month|year))$/i.test(after))return;
  return [title(label),n,unit];
}

// Keep typed values instead of serializing mixed-unit observations through
// the single-unit time-series parser.
export function spokenValues(spec,entries){
  const kpi=spec.style==='kpi';
  let numbers=new Map();
  const prompt=(spec.prompt||'').replace(/^.*?\b(?:chart|graph|breakdown|split|kpis?|metrics|figures|numbers|dashboard)\b\s*(?:with |where |showing |for |of )?/i,'');
  const source=[...entries,{text:prompt,at:spec.at},...(spec.corrections||[])].sort((a,b)=>a.at-b.at);
  let last;
  const topics=[numbers];
  let gap=0;
  for(const e of source){
    gap++;
    if(tentative.test(e.text)||period.test(e.text)||/\b(?:monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i.test(e.text))continue;
    for(const part of clauses(e.text.slice(0,1500))){
      let row=namedValue(part);
      if(!row&&last&&correct.test(e.text)){
        const fixed=quantity(part);
        if(fixed)row=[last[0],fixed[0],fixed[1]||last[2]];
      }
      if(!row)continue;
      const key=row[0].toLowerCase();
      // Separate changes of subject. A different discussion between two
      // clusters of figures shouldn't turn both clusters into one chart.
      if((gap>2||/\b(?:moving on|switching gears|next topic|new budget)\b/i.test(e.text))&&numbers.size&&!numbers.has(key)&&!correct.test(e.text)){
        numbers=new Map();topics.push(numbers);
      }
      gap=0;
      // A speaker can correct an earlier breakdown after discussing other
      // figures. Update its own group without merging unrelated percentages.
      const revising=correct.test(e.text);
      const target=revising?topics.findLast(topic=>topic.has(key))||numbers:numbers;
      const old=target.get(key);
      if(old&&!row[2]&&revising)row[2]=old[2];
      target.set(key,row);last=row;
    }
  }
  const groups=topics.map(topic=>[...topic.values()]);
  const indicators=row=>metric.test(row[0])||/\b(?:margin|mrr|arr|ctr|roi|engagement|retention|rate|nps|traffic|pipeline|subscribers|views|payments|balance|cash)\b/i.test(row[0]);
  if(spec.style==='categories'){
    return groups.findLast(g=>g.length>=2&&!g.every(indicators))||[];
  }
  if(spec.style==='figures'&&!spec.names.length)return groups.at(-1).slice(-12);
  if(kpi||spec.style==='figures'){
    const latest=groups.findLast(g=>g.some(indicators))||groups.at(-1);
    if(!spec.names.length){
      const known=latest.filter(indicators);
      return (known.length>=2?known:latest).slice(-12);
    }
    const all=groups.flat().reverse();
    const selected=spec.names.map(name=>all.find(r=>r[0].toLowerCase()===name)||all.find(r=>r[0].toLowerCase().split(' ').includes(name)));
    return selected.every(Boolean)?selected:[];
  }
  const rows=groups.findLast(g=>g.length>=2&&!g.every(indicators))||groups.at(-1);
  const buckets=new Map();
  for(const row of rows){
    const unit=row[2];
    if(!buckets.has(unit))buckets.set(unit,[]);
    buckets.get(unit).push(row);
  }
  const candidates=[...buckets.values()].filter(a=>a.length>=2);
  if(/percent|proportion|share/i.test(spec.prompt||'')&&buckets.has('%'))return buckets.get('%');
  if(candidates.length===1)return candidates[0];
  if(candidates.length>1)return null;
  return [];
}

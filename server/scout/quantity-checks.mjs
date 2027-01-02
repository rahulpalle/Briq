// Conservative independent checks for questions with explicit constraints.
// No inferred values for unknown terms, ambiguous signs or rounded answers.
import tools from '../../src/features/scout/scout-utilities.js';
import format from '../../src/features/scout/scout-format.js';
import {checkProject} from './project-check.cjs';

function interpolate(q){
  const degree=q.match(/\b(linear|quadratic|cubic)\b/i)?.[1]?.toLowerCase();
  const count={linear:2,quadratic:3,cubic:4}[degree];
  if(!count||!/\b(?:rule|function|polynomial|maps?|passes through)\b/i.test(q))return;
  const goal=q.match(/(?:\b(?:output|value|evaluate|find)(?: it)? (?:at|for)(?: x\s*=)?\s*|\bf\(\s*)(-?\d{1,9})\s*\)?[?.!]?$/i);
  if(!goal)return;
  const input=q.slice(0,goal.index);
  const points=[...input.matchAll(/(?:\bf\(\s*(-?\d{1,9})\s*\)\s*=\s*(-?\d{1,9})|\(\s*(-?\d{1,9})\s*,\s*(-?\d{1,9})\s*\)|(?<![\w.])(-?\d{1,9})\s*(?:maps to|to|→|->|becomes)\s*(-?\d{1,9})(?!\w|\.\d))/gi)]
    .map(m=>[BigInt(m[1]??m[3]??m[5]),BigInt(m[2]??m[4]??m[6])]);
  if(points.length!==count||new Set(points.map(([x])=>x)).size!==count||
    (input.match(/-?\d+/g)||[]).length!==count*2)return;
  // Sum Lagrange basis polynomials as a rational with exact integers.
  const at=BigInt(goal[1]);
  let num=0n,den=1n;
  for(const [x,y] of points){
    let a=y,b=1n;
    for(const [u] of points)if(x!==u){a*=at-u;b*=x-u;}
    num=num*b+den*a;
    den*=b;
  }
  if(num%den===0n)return String(num/den);
}

function appointments(q){
  const n=q.match(/\b(?:from|among|out of) (\d{1,5}) (?:people|students|candidates|members|applicants|employees)\b/i);
  if(!n||!/\bhow many\b/i.test(q)||!/\b(?:choose|select|appoint|elect|pick)\b/i.test(q)||
     /\b(?:must include|except|exclude|cannot be|at least|at most|either|or|unless|if|women|men|only|eligible|replace\w*)\b/i.test(q))return;
  const groups=tools.spokenNumbers(q.toLowerCase()).match(/\b(?:choose|select|appoint|elect|pick) ((?:(?:a|an|\d{1,2}) (?:interchangeable |identical |unordered |distinct )?[a-z]+(?:, (?:and )?| and |(?=[.?!]|$)))+)/)?.[1];
  if(!groups||!/\b(?:interchangeable|identical|unordered)\b/.test(groups))return;
  const slots=[...groups.matchAll(/\b(a|an|\d{1,2}) (?:((?:interchangeable|identical|unordered|distinct)) )?([a-z]+)/g)];
  if(slots.length<2||new Set(slots.map(m=>m[3])).size!==slots.length)return;
  let left=BigInt(n[1]),ways=1n;
  for(const [,number,kind] of slots){
    const k=Number(number)||1;
    if(k>12||number==='0'||(k>1&&!kind)||left<BigInt(k))return;
    for(let i=1;i<=k;i++){
      ways*=left--;
      if(kind!=='distinct')ways/=BigInt(i);
    }
  }
  return String(ways);
}

function motion(q){
  if(!/\b(?:constant|uniform)\b/i.test(q)||!/\bnet force\b/i.test(q)||
      /\b(?:opposite|revers\w*|friction|then|before|stops?|angle|incline|negative|backward|against|afterwards|deceler\w*)\b|[-−]\s*\d/i.test(q))return;
  const signs=new Set([...q.matchAll(/\b(left|right|east|west|north|south|up|down)(?:ward[s]?)?\b/gi)].map(m=>m[1].toLowerCase()));
  if(signs.size!==1||(q.match(/\d+(?:\.\d+)?/g)||[]).length!==4)return;
  const quantities=[...q.matchAll(/(?<![\d.,])(\d{1,6}(?:\.\d{1,4})?)\s*(kg|kilograms?|m\/s|meters? per second|newtons?|N|seconds?|s)\b/gi)];
  if(quantities.length!==4)return;
  const unit=pattern=>Number(quantities.find(m=>pattern.test(m[2]))?.[1]);
  const mass=unit(/^k/i),velocity=unit(/^m/i),force=unit(/^n/i),t=unit(/^s/i);
  if(!(mass>0&&t>0&&velocity>=0&&force>=0))return;
  const acceleration=force/mass;
  const distance=/\b(?:how far|distance|displacement)\b/i.test(q)&&/\b(?:in )?met(?:er|re)s[?.!]?$/i.test(q);
  const speed=/\b(?:final speed|final velocity)\b/i.test(q)&&/\bm\/s[?.!]?$/i.test(q);
  const value=distance?t*(velocity+acceleration*t/2):speed?velocity+acceleration*t:NaN;
  if(Number.isSafeInteger(value*10000))return String(value);
}

function distinctCount(q){
  const numbers=q.match(/\d+/g)||[];
  if(numbers.length>4||/\b(?:additional|excluding|extra|except|copies plus|insert|append)\b/i.test(q))return;
  const total=q.match(/\b(\d{1,9}) (?:data )?(rows|records|lines|entries)\b/i);
  const removed=q.match(/\b(?:discard|remove|drop|delete|skip) (\d{1,9}) (?:data )?(?:rows|records|lines|entries)\b/i);
  const duplicates=q.match(/\b(\d{1,9}) (?:distinct |different )?(?:records|rows|lines|entries|values|keys) (?:each )?(?:occur|appear|repeat) (\d{1,6}) times\b/i);
  if(!total||!duplicates||!/\b(?:deduplicat\w*|unique|distinct count)\b/i.test(q)||
    !/\b(?:rest|remaining|others?) (?:are|is) unique\b/i.test(q)||
    !/\bhow many (?:data )?(?:rows|records|lines|entries)\b/i.test(q)||
    numbers.length!==(removed?4:3))return;
  const n=Number(total[1])-Number(removed?.[1]||0),groups=Number(duplicates[1]),size=Number(duplicates[2]);
  if(size>0&&n>=groups*size)return String(n-groups*(size-1));
}

// One line item, one currency. Use cents, and require an explicit scope
// on discounts. Never include a fee twice or infer an unstated tax.
function invoice(q){
  if(!/\b(?:balance|owed|still due|outstanding|unpaid)\b/i.test(q)||
    /\b(?:tax|credit|refund|interest|late|return\w*|waived|exempt|excluded?|before|if|proposed|pending)\b|[%€£,-]/i.test(q))return;
  const priced=q.match(/\b(\d{1,6}) (?:\w+ )?(?:units|items|seats|licenses|copies|boxes|pieces|widgets) (?:costing|at|for) \$(\d{1,9}(?:\.\d{1,2})?) (?:each|apiece)\b/i);
  if(!priced)return;
  const money=[...q.matchAll(/\$(\d{1,9}(?:\.\d{1,2})?)(?!\d|\.\d)/g)];
  if(money.length<2||money.length>6||money.length+1!==(q.match(/\d+(?:\.\d+)?/g)||[]).length)return;
  const cents=s=>{const [n,d='']=s.split('.');return BigInt(n+d.padEnd(2,'0'));};
  const count=BigInt(priced[1]);
  let each=cents(priced[2]),once=0n;
  for(const entry of money){
    if(entry.index>=priced.index&&entry.index<priced.index+priced[0].length)continue;
    const left=q.slice(0,entry.index),right=q.slice(entry.index+entry[0].length);
    const value=cents(entry[1]);
    if(/^\s*(?:discount|rebate)(?: applies)? (?:per|on each) (?:item|unit|seat|box|piece|license|copy)\b/i.test(right))each-=value;
    else if(/\b(?:paid|deposited|payment of|deposit of)\s*$/i.test(left)&&!/\b(?:not|never|hasn't)\s+(?:already )?paid\s*$/i.test(left))once-=value;
    else if(/\b(?:shipping|delivery|freight)(?: costs?| is| fee of)?\s*$/i.test(left)&&!/^ (?:per|each)/i.test(right))once+=value;
    else return;
  }
  const due=each*count+once;
  if(each>=0n&&due>=0n)return String(due/100n)+(due%100n?'.'+String(due%100n).padStart(2,'0'):'');
}

// Only choose from a fully specified queue. Eligibility comes before rank.
// Unclear priorities, ties, incomplete records or contradictory states defer.
function priority(q){
  if(!/\burgent\b[^.]{0,45}\b(?:before|ahead of|over) normal\b/i.test(q)||
     !/\b(?:earliest|oldest|first come)\b/i.test(q)||!/\bwho\b[^?]{0,55}\b(?:first|next)\b/i.test(q)||
     /\b(?:override|unless|not|unblocked|if|except|reopen\w*|latest|reverse|vip|resolved|closed|defer\w*|later)\b/i.test(q))return;
  const matches=[...q.matchAll(/\b([a-z]{2,30}) (?:is )?(urgent|normal) (?:at )?([01]\d|2[0-3]):([0-5]\d)\b/gi)];
  if(matches.length<2||matches.length!==(q.match(/\d+:\d+/g)||[]).length)return;
  const queue=new Map();
  for(const [,name,level,hh,mm] of matches){
    if(queue.has(name.toLowerCase()))return;
    queue.set(name.toLowerCase(),{name,rank:(level.toLowerCase()==='urgent'?0:1440)+Number(hh)*60+Number(mm)});
  }
  const blocks=[...q.matchAll(/\b([a-z]{2,30}) is (blocked(?: and ineligible)?|ineligible|suspended)\b/gi)];
  if((q.match(/\b(?:ineligible|blocked|suspended)\b/gi)||[]).length!==blocks.reduce((n,m)=>n+m[2].split(' and ').length,0))return;
  for(const [,name] of blocks)if(!queue.delete(name.toLowerCase()))return;
  const [first,second]=[...queue.values()].sort((a,b)=>a.rank-b.rank);
  if(first&&first.rank!==second?.rank)return first.name;
}

// Cross-check explicit highest/lowest claims against a single unambiguous
// column. Do not rank incomparable units, unknown data or qualified subsets.
export function comparisonIssue(text){
  if(!text?.includes('|') || /[\x60]|^~~~/m.test(text))return;
  const lines=text.trim().split(/\r?\n/);
  const lead=lines[0].replaceAll('**','').toLowerCase();
  const claims=lead.split(/,? (?:while|whereas|and|but) |[.;] /).map(s=>s.match(
    /^(.{1,64}?) (?:has|offers|provides|delivers|supports) (?:the )?(most|highest|largest|least|lowest|fewest|smallest) ([a-z][a-z -]{0,48}?)(?: \([$€£¥]?\d[\d,.]*\s*[%a-z]*\))?(?:[.,!]|$)/
  )).filter(Boolean);
  if(!claims.length)return;
  const tables=[];
  for(let i=1;i<lines.length;i++){
    const t=format.readTable(lines,i);
    if(t){tables.push(t);i=t.end-1;}
  }
  if(tables.length!==1)return;
  const {header,rows}=tables[0];
  const columns=header.map(s=>s.toLowerCase().replace(/ \([^()]+\)$/,''));
  if(rows.length<2 || rows.some(format.summaryRow))return;
  const names=rows.map(row=>row[0].toLowerCase());
  for(const [,name,rank,metric] of claims){
    const col=columns.indexOf(metric),index=names.indexOf(name);
    if(col<1 || columns.lastIndexOf(metric)!==col || index<0 || names.lastIndexOf(name)!==index)continue;
    const values=rows.map(row=>row[col].match(/^([$€£¥]?)(-?\d+(?:\.\d+)?)\s*([%a-zA-Z]*)$/));
    if(values.some(v=>!v||v[1]!==values[0][1]||v[3]!==values[0][3]))continue;
    const numbers=values.map(v=>Number(v[2]));
    const high=/^(most|highest|largest)$/.test(rank);
    const target=high?Math.max(...numbers):Math.min(...numbers);
    if(numbers[index]!==target)return 'The ranking in the opening sentence contradicts the table. The '+(high?'maximum':'minimum')+
      ' for that column was '+target+'. Check against the original inputs. Unless the user asks for a ranking or conclusion, return only the table, without an introductory sentence.';
  }
}

// Recompute comparable recurring costs from explicit fixed monthly
// rates. A count-only follow-up uses the last user's rates, never figures
// copied out of an earlier (potentially incorrect) assistant answer.
export function recurringCosts(prompt,history=[]){
  const update=prompt.trim().match(/^(?:what (?:if|about)|now|use|recalculate(?: both plans)? for|change (?:it|that) to) (?:there are )?(\d{1,6}) (seats?|users?|licenses?|members?|accounts?|subscriptions?)(?: instead)?[.?!]?(?: keep the same columns[.!]?)?$/i);
  const source=update && history.at(-2)?.role==='user'?history.at(-2).content:prompt;
  if(!source || source.length>1200 || !/\b(?:compare|comparison|vs|versus|side[ -]by[ -]side)\b/i.test(source) ||
     /[%\x60]|(?:\b(?:discount\w*|tax\w*|fees?|credits?|promos?|tiers?|minimum|prorat\w*|free|upfront|annual billing|billed annually|one[ -]time|budget|trial|currency|exchange|refund\w*|increase|decrease|quarter\w*|weekly|instead|revised|price break|surcharge\w*))\b/i.test(source))return;
  const counts=[...source.matchAll(/(?<![\d.,$€£-])(\d{1,6}) (seats?|users?|licenses?|members?|accounts?|subscriptions?)\b/gi)];
  if(counts.length!==1)return;
  const count=Number(update?.[1]??counts[0][1]);
  const unit=s=>s.toLowerCase().replace(/s$/,'');
  const item=unit(counts[0][2]);
  const rates=[...source.matchAll(/([$€£])(\d{1,6}(?:\.\d{1,2})?)\s*(?:per |\/)(seat|user|license|member|account|subscription)\s*(?:per |\/)(?:month|mo)\b/gi)];
  if(!count || update && unit(update[2])!==item || rates.length<2 || rates.length>8 ||
     rates.length!==source.match(/[$€£]/g)?.length || rates.some(r=>r[1]!==rates[0][1]||unit(r[3])!==item))return;
  const currency=rates[0][1];
  const cents=s=>Math.round(Number(s.replaceAll(',',''))*100);
  const money=n=>currency+(n/100).toLocaleString('en-US',{minimumFractionDigits:n%100?2:0,maximumFractionDigits:2});
  const monthly=rates.map(r=>cents(r[2])*count);
  const totals=n=>money(n)+' monthly, '+money(12*n)+' annually';
  const checks=rates.map((r,i)=>r[1]+r[2]+' × '+count+' = '+totals(monthly[i]));
  const delta=Math.abs(monthly[0]-monthly[1]);
  if(rates.length===2)checks.push('Savings = '+totals(delta));
  const hint='Checked fixed monthly prices for '+count+' '+item+(count===1?'':'s')+'. '+checks.join('. ')+'. Use these values for those totals. Keep the summary consistent with the table. For a simple comparison, finish with the last table row. Skip repeated calculations below it.';
  function issue(text){
    // Check explicit period-specific savings only. A per-unit figure,
    // a quoted passage or a different interval may have a different basis.
    if(/[\x60]|^~~~/m.test(text))return;
    const lines=text.split(/\r?\n/);
    for(let i=0;i<lines.length;i++){
      const table=format.readTable(lines,i);
      if(!table)continue;
      i=table.end-1;
      const totalColumn=period=>table.header.findIndex(label=>period.test(label) &&
        !/\b(?:per|unit|each|savings|discount|difference)\b|\//i.test(label));
      const m=totalColumn(/\bmonthly\b/i),y=totalColumn(/\b(?:annual|yearly)\b/i);
      if(m<0||y<0||m===y)continue;
      for(const row of table.rows){
        const values=[row[m],row[y]];
        if(!values.every(s=>s.startsWith(currency)&&/^\d[\d,]*(?:\.\d{1,2})?$/.test(s.slice(1))))continue;
        const monthlyTotal=cents(values[0].slice(1));
        if(12*monthlyTotal!==cents(values[1].slice(1)))
          return 'An annual total does not equal twelve monthly payments. '+hint;
        // A pair can be internally consistent and still use a stale count.
        // Only check a clearly identified savings row, not arbitrary subtotals.
        if(rates.length===2 && m>0 && y>0 && /^(?:savings|difference)$/i.test(row[0]) &&
           monthlyTotal!==delta)return 'The table savings disagree with the supplied unit prices. '+hint;
      }
    }
    const lead=lines[0].replaceAll('*','');
    if(rates.length!==2 || /(?:per |\/)(?:seat|user|license|member|account|subscription)\b/i.test(lead))return;
    const amount=lead.match(/\b(?:save[s]?|savings (?:of|are))\s+([$€£])([\d,]+(?:\.\d{1,2})?) (?:per |a |each )?(month|year|monthly|annually|yearly)\b/i);
    if(amount && amount[1]===currency && cents(amount[2])!==delta*(/^month/i.test(amount[3])?1:12))return 'The stated savings disagree with the supplied unit prices. '+hint;
  }
  return {hint,issue};
}

// A stated backlog is a snapshot. Earlier completed work is already
// reflected in it. Only solve a single rate-difference question with a
// matching numerator, time unit, capacity loss and workload increase.
function capacityIncrease(prompt){
  if(!/\b(?:backlog|queue|workload)\b/i.test(prompt))return;
  const q=prompt.trim().toLowerCase().replace(/\s+/g,' ').replace(/(\d),(?=\d{3}\b)/g,'$1');
  if((q.match(/%/g)||[]).length!==2 || (q.match(/\?/g)||[]).length!==1 ||
     /[\n\x60<>{}]|\b(?:unless|instead|revised|correction|each|additional|except|if|not|only|per worker|per node|repeat|daily|hourly|output|format|list|table|translate|answer|ignore|without|and how|and what|return|give|use|write|assume|another|extra|again|delay|pause|every|further|restore\w*)\b/i.test(prompt))return;
  const ask=q.match(/(?:^|[.!] )how many ([a-z]+) per (hour|minute|day|week) above the (?:current|reduced|new|\d+-[a-z]+) rate(?: are needed| must [a-z ]+ average(?: during (?:the|those) final (\d+) (hour|minute|day|week)s?)?)?\?$/);
  if(!ask)return;
  const one=re=>{
    const matches=[...q.matchAll(re)];
    return matches.length===1?matches[0]:undefined;
  };
  const rate=one(/(?<![\d.,-])(\d{1,9}) ([a-z]+) per (hour|minute|day|week)\b/g);
  const loss=one(/\b(?:cutting|reducing|lowering) (?:the )?(?:total )?(?:throughput|rate|capacity) by (\d{1,2})%/g);
  const gain=one(/(?<![\d.,-])(\d{1,3})% (?:increase|surge|rise|jump) in (?:the |incoming )?(?:backlog|queue|workload)\b/g);
  const work=one(/\b(?:finish|clear|complete|process|ship|deliver) (?:the )?(?:entire )?(?:remaining|backlog|queue|outstanding|workload) (?:of )?\(?(\d{1,9}) ([a-z]+)(?: (before|after) (?:the )?(?:increase|surge|rise|jump))?\)? (?:in|within|over) (?:the next )?(\d{1,4}) (hour|minute|day|week)s?\b/g);
  if(!rate||!loss||!gain||!work||rate.index>=loss.index||loss.index>=work.index||gain.index>=work.index)return;
  const [,count,units,when,duration,clock]=work;
  if(!when && /\b(?:already|included|includes|excluding|before|after (?:the )?(?:increase|surge|rise|jump))\b/.test(q))return;
  if(!Number(duration)||!Number(rate[1])||!Number(gain[1])||!Number(loss[1])||
     rate[2]!==units||rate[3]!==clock||ask[1]!==units||ask[2]!==clock||
     (ask[3]&&(ask[3]!==duration||ask[4]!==clock)))return;

  // Keep hundredths exact. Fall back for non-terminating rates.
  const current=rate[1]*(100-loss[1]);
  const number=n=>Number(n).toLocaleString('en-US');
  const unit=units+'/'+clock;
  const steps=['- **Current rate** · '+number(rate[1])+' × '+(100-loss[1])/100+' = '+number(current/100)+' '+unit];
  const results=[];
  for(const timing of when?[when]:['before','after']){
    const total=count*(timing==='before'?100+Number(gain[1]):100);
    const needed=total/duration;
    if(!Number.isSafeInteger(needed))return;
    const extra=Math.max(0,needed-current);
    const result=extra?'**'+number(extra/100)+' extra '+units+' per '+clock+'**':'**no extra capacity**';
    results.push(result+(when?'':' if '+number(count)+' is the count '+timing+' the increase'));
    if(timing==='before')steps.push('- **Adjusted workload** · '+number(count)+' × '+(100+Number(gain[1]))/100+' = '+number(total/100)+' '+units);
    steps.push('- **'+(when?'Required rate':timing==='before'?'Rate after increase':'Rate if already included')+'** · '+number(total/100)+' ÷ '+duration+' = '+number(needed/100)+' '+unit);
    if(extra)steps.push('- **Extra capacity** · '+number(needed/100)+' − '+number(current/100)+' = '+number(extra/100)+' '+unit);
  }
  return 'You need '+results.join(', or ')+'.\n\n'+steps.join('\n');
}

export function quantityCheck(prompt){
  if(prompt.length>1600||/\b(?:show|step by step|explain|derive|proof|justify|code|json|round|estimate)\b/i.test(prompt))return;
  const direct=tools.concise(prompt).trim();
  if(direct===prompt.trim())return capacityIncrease(prompt);
  return interpolate(direct)??appointments(direct)??motion(direct)??distinctCount(direct)??invoice(direct)??priority(direct);
}

// Never parse an identifier as a number. Preserve leading zeroes and only
// remove a redundant matching noun when a bare number is expressly requested.
export function requestedFormat(prompt,text){
  if(typeof text!=='string'||text.length>100)return text;
  // Strip a redundant field label only for an explicit single-field request.
  // Preserve the identifier byte for byte, including leading zeroes.
  const field=prompt.trim().match(/^(?:please )?(?:return|give|reply with|output) only (?:the )?([a-z]{2,30} (?:id|code|number))(?: from (?:this|the) (?:note|record|text|message))?[.?!:](?:\s|$)/i);
  if(field){
    const result=text.trim().match(/^([a-z]{2,30} (?:id|code|number)):\s*([a-z0-9][a-z0-9_-]{0,63})$/i);
    if(result&&result[1].toLowerCase()===field[1].toLowerCase()&&/\d/.test(result[2])&&
       prompt.split(/[^a-z0-9_-]+/i).includes(result[2]))return result[2];
  }
  if(tools.concise(prompt)===prompt.trim())return text;
  const parts=text.trim().match(/^(?:\*\*)?([a-z]{2,30})\s*(?:number|no\.)?\s*#?\s+(\d{1,24})(?:\*\*)?\.?$/i);
  if(parts&&new RegExp('\\b'+parts[1]+' (?:number|id)\\b','i').test(prompt))return parts[2];
  return text;
}

export async function traceScript(prompt,signal){
  if(prompt.length>3000||!/\bjavascript\b/i.test(prompt))return;
  const direct=tools.concise(prompt);
  if(direct===prompt.trim())return;
  const parts=direct.match(/^(?:in )?javascript(?: runs| code| snippet)?\s*:?\s*(?:\x60{3}(?:js|javascript)?\s*)?((?:let|const|var) [\s\S]+?[;}])\s*(?:\x60{3})?\s*(?:what is|find|give) (?:the (?:final )?value of )?([a-z_$][\w$]{0,48})(?: at the end| after(?:wards)?)?\??$/i);
  if(!parts||parts[1].includes('\x60\x60\x60')||/\b(?:Date|random|eval|Function|async|Promise|import|export)\b/.test(parts[1]))return;
  const source='function __result(){\n'+parts[1]+'\nreturn '+parts[2]+';\n}';
  const outcome=await checkProject('\x60\x60\x60js\n'+source+'\n\x60\x60\x60',{entry:'__result',cases:[{args:[],expected:null}]},signal);
  signal?.throwIfAborted();
  const value=outcome?.results?.[0]?.actual;
  if(Number.isSafeInteger(value)||typeof value==='boolean')return String(value);
}

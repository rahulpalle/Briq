import {quantityCheck,requestedFormat,traceScript,recurringCosts,comparisonIssue} from './quantity-checks.mjs';
import {reviewIssue} from './scout-checks.mjs';
import {contract,checkProject} from './project-check.cjs';
import utilities from '../../src/features/scout/scout-utilities.js';

const guidance={
  syntax:'Check syntax and include the complete code block.',
  json:'Return one valid JSON value without a fence, preamble or trailing text.',
  arithmetic:'Recompute using the original numbers, including signs and decimals. Lead with the numeric result.',
  measurement:'Reconcile dated amounts against the sources. Verify units and magnitude, and keep the same reporting date. If sources conflict, say so.',
  source:'Use the exact document name and ensure each quotation is present verbatim.',
  tests:'Trace each supplied example against the implementation. Return the complete JavaScript in fenced js blocks. For modules use js followed by the filename in each fence, named exports and relative named imports on their own lines. No dynamic imports or external packages.'
};
// Bounded, ephemeral feedback. No text, numbers, prompts or model output are
// stored. Only a successful recheck of the same invariant can promote a hint.
export function correctionMemory(){
  const scopes=new Map(),rooms=new WeakMap();
  let roomId=0;
  return function feedback(scope,model,prompt){
    if(scope&&typeof scope==='object'){
      if(!rooms.has(scope))rooms.set(scope,++roomId);
      scope=rooms.get(scope);
    }
    const key=JSON.stringify([scope,model,utilities.taskKind(prompt)]);
    const prev=scope&&scopes.get(key);
    return {
      hint:prev?.until>Date.now()?guidance[prev.code]:'',
      confirm(code,report){
        if(!scope||!Object.hasOwn(guidance,code)||report.error||!report.passed.includes(code))return;
        scopes.delete(key);
        scopes.set(key,{code,until:Date.now()+3600000});
        if(scopes.size>256)scopes.delete(scopes.keys().next().value);
      }
    };
  };
}

const decimal=/^-?\d{1,16}(?:\.\d{1,10})?$/;
const scale=10000000000n;
function fixed(number){
  const [whole,part='']=number.split('.');
  return BigInt(whole+part.padEnd(10,'0'));
}
function resultOf(prompt){
  const input=prompt.trim().replace(/[?.]$/,'').replace(/^(?:what is|compute|calculate|evaluate)\s+/i,'').replace(/^the /i,'').replaceAll('−','-');
  const list=input.match(/^(sum|total|average|mean) of (.+)$/i);
  if(list){
    if(/\d,\d{3}\b/.test(list[2]))return;
    const nums=list[2].split(/,\s*(?:and )?|\s+and\s+/i);
    if(nums.length<2||nums.length>40||!nums.every(n=>decimal.test(n.trim())))return;
    const total=nums.reduce((s,n)=>s+fixed(n.trim()),0n);
    return [total,/^(average|mean)$/i.test(list[1])?BigInt(nums.length):1n];
  }
  const equation=input.match(/^(-?[\d.]+)\s*(% of|[+\-*/×÷])\s*(-?[\d.]+)$/i);
  if(!equation||!decimal.test(equation[1])||!decimal.test(equation[3]))return;
  const a=fixed(equation[1]),b=fixed(equation[3]),op=equation[2];
  if(op==='+')return [a+b,1n];
  if(op==='-')return [a-b,1n];
  if(op==='/'||op==='÷')return b===0n?undefined:[a*scale,b];
  return [a*b,op.startsWith('%')?100n*scale:scale];
}
function normalizeSources(context){
  let data;
  try{data=typeof context==='string'?JSON.parse(context):context;}catch{return [];}
  const items=[...(Array.isArray(data?.sources)?data.sources:[]),...(Array.isArray(data?.attachments)?data.attachments:[])];
  if(data?.page?.name)items.push(data.page);
  if(data?.text)items.push({name:typeof data.page==='string'?data.page:'Workspace',text:data.text});
  return items.filter(row=>typeof row?.name==='string'&&typeof row.text==='string').slice(0,30)
    .map(({name,text})=>({name,text:text.slice(0,60000)}));
}

// Compare only explicit, same-date measurements with the same metric and
// unit. A URL alone never proves the truth of a claim or its publication date.
const months='january february march april may june july august september october november december'.split(' ');
function dated(line){
  const iso=line.match(/\b((?:19|20)\d\d-\d{2}-\d{2})\b/);
  const named=!iso&&line.match(/\b(?:([a-z]{3,9}) (\d{1,2}),? |(\d{1,2}) ([a-z]{3,9}) )((?:19|20)\d\d)\b/i);
  if(!iso&&!named)return;
  let date=iso?.[1];
  if(named){
    const month=(named[1]||named[4]).toLowerCase();
    const index=months.findIndex(m=>m===month||m.slice(0,3)===month);
    if(index<0)return;
    date=[named[5],String(index+1).padStart(2,'0'),(named[2]||named[3]).padStart(2,'0')].join('-');
  }
  if(!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)return;
  return {date,normalized:line.replace((iso||named)[0],date)};
}
export function evidenceReport(rows,onMeasurement){
  const readings=new Map(),dates=new Set(),sources=new Set();
  let conflict=false,agreement=false;
  for(const {name,text} of rows.slice(0,40)){
    sources.add(name);
    for(const line of text.slice(0,60000).split('\n')){
      const stamp=dated(line);
      if(!stamp)continue;
      const {date,normalized}=stamp;
      dates.add(date);
      const entry=normalized.trim().match(/^((?:19|20)\d\d-\d\d-\d\d)[:, ]+\s*([\w][\w -]{0,60}?)\s*[:=]\s*([$€£]?)\s*(-?(?:\d{1,3}(?:,\d{3}){1,5}|\d{1,16})(?:\.\d{1,10})?)\s*(?:(thousand|million|billion)\b)?\s*(%|[a-z]{1,15})?\.?$/i);
      if(!entry)continue;
      const key=[date,entry[2].trim().replace(/\s+/g,' ').toLowerCase(),entry[3],entry[6]||''].join('|');
      const multiplier={thousand:1000n,million:1000000n,billion:1000000000n}[entry[5]?.toLowerCase()]||1n;
      const value=fixed(entry[4].replaceAll(',',''))*multiplier;
      onMeasurement?.(key,value,name);
      const prev=readings.get(key);
      if(prev&&prev.name!==name){
        if(prev.value!==value)conflict=true;
        else agreement=true;
      }else readings.set(key,{name,value});
    }
  }
  return {sources:sources.size,dates:[...dates].sort(),agreement,conflict};
}

// A dated claim can be compared only with the identical observation in
// two separate sources. Ambiguous or disputed values never become a key.
function reconcileFigures(sources,answer){
  if(sources.length<2||!/\d{4}/.test(answer)||answer.includes('\x60\x60\x60'))return;
  const expected=new Map();
  evidenceReport(sources.map(row=>({name:row.domain||row.name,text:row.text})),(key,value,name)=>{
    let observation=expected.get(key);
    if(!observation)expected.set(key,observation={value,origins:new Set(),conflict:false});
    if(value!==observation.value)observation.conflict=true;
    observation.origins.add(name);
  });
  let matches=0,mismatch=false;
  evidenceReport([{name:'draft',text:answer}],(key,value)=>{
    const observation=expected.get(key);
    if(!observation||observation.conflict||observation.origins.size<2)return;
    if(observation.value===value)matches++;
    else mismatch=true;
  });
  if(mismatch||matches)return {mismatch,matches};
}

// Reuse only pages actually read by the guarded provider tool. A search
// snippet, a proposed URL, or a repeated read is not an independent source.
export function includePage(plan,page){
  if(!plan||!page?.url||page.error||plan.sources.length>=30)return;
  let link;
  try{link=new URL(page.url);}catch{return;}
  if(!/^https?:$/.test(link.protocol)||link.username||link.password)return;
  const parts=[page.text,...(page.paragraphs||page.matches||[]).map(x=>x.text)];
  const text=parts.filter(s=>typeof s==='string').join('\n').slice(0,12000);
  if(!text)return;
  plan.sources.push({name:page.title||link.href,domain:link.hostname.replace(/^www\./,''),text});
  const snapshots=plan.sources.map(row=>({name:row.domain||row.name,text:row.text}));
  plan.report=evidenceReport(snapshots);
  if(plan.report.conflict)return 'The pages contain inconsistent values for the same metric, date and unit. Report the disagreement and cite both pages.';
}

export function citationReport(answer){
  const rows=[];
  for(const cite of answer.webCitations.slice(0,40)){
    try{
      const url=new URL(cite.url);
      if(!/^https?:$/.test(url.protocol)||url.username||url.password)continue;
      const end=cite.before??cite.after;
      const line=Number.isInteger(end)?answer.text.slice(0,end).trimEnd().split('\n').at(-1):'';
      rows.push({name:url.hostname.replace(/^www\./,''),text:line||''});
    }catch{}
  }
  const report=evidenceReport(rows);
  const n=report.sources;
  const label=n+' cited domain'+(n===1?'':'s')+(report.conflict?' · conflicting figures':report.agreement?' · matching figures':
    report.dates.length?' · '+report.dates.length+' distinct date'+(report.dates.length>1?'s':''):' · dates unconfirmed');
  return {...report,label};
}

// A bare calculation or an explicit request for just the number can use the
// exact fixed-point result. Never round a fraction to fit the verifier.
export function exactCalculation(prompt,plan){
  if(!plan?.expected)return;
  if(utilities.concise(prompt)===prompt.trim() && !/^\s*(?:[-−\d]|(?:sum|total|average|mean) of )/i.test(prompt))return;
  const [numerator,denominator]=plan.expected;
  if(!denominator||numerator%denominator!==0n)return;
  const scaled=numerator/denominator;
  const digits=String(scaled<0n?-scaled:scaled).padStart(11,'0');
  const fraction=digits.slice(-10).replace(/0+$/,'');
  const value=(scaled<0n?'-':'')+digits.slice(0,-10)+(fraction?'.'+fraction:'');
  if(decimal.test(value))return value;
}

export function planChecks(prompt,context,history=[]){
  const expected=resultOf(utilities.concise(prompt));
  const quantity=utilities.exactRequest(prompt)??quantityCheck(prompt);
  // Only enforce machine-readable output for a direct instruction.
  const json=prompt.split(/(?:\r?\n|[.!?]\s+)/).some(part=>{
    const line=part.trim().replace(/^please\s+/i,'');
    if(/^(?:valid )?json only(?=\s*(?:[.!?:]|$))/i.test(line))return true;
    const instruction=line.match(/^(only\s+)?(?:return|reply|respond|output|give me|answer)\s+/i);
    if(!instruction)return false;
    const format=line.slice(instruction[0].length).replace(/^(?:(?:this|it|the (?:answer|result))\s+)?(?:(?:with|in|as)\s+)?/i,'');
    return /^(?:only (?:valid )?json|(?:valid )?json only)\b/i.test(format) ||
      !!instruction[1] && /^(?:valid )?json\b/i.test(format);
  });
  const spec=contract(prompt);
  const sources=normalizeSources(context);
  const report=sources.length>1?evidenceReport(sources):undefined;
  const reasoning=[];
  // A bare request for an explanation can omit the actual premise. Use
  // only the immediately preceding exchange and never quote it as a rule.
  if(/^(?:please )?(?:why(?: is that)?|explain(?: (?:why|that|your answer))?)(?: (?:briefly|in (?:at most )?(?:a single|one|1|two|2) (?:short )?sentences?))?[.?!]?$/i.test(prompt.trim())){
    const prior=history.at(-2),reply=history.at(-1);
    if(prior?.role==='user'&&reply?.role==='assistant'&&/^(yes|no)[.!]?$/i.test(reply.content.trim())&&
       /^(?:all|every|each|if)\b/i.test(prior.content.trim())&&
       /\b(?:necessarily|must|imply|follow|conclude)\b/i.test(prior.content)&&
       !/\b(?:iff|if and only if)\b/i.test(prior.content)){
      reasoning.push('Recheck the direction of the implication. If the conclusion does not follow, give one concrete counterexample allowed by the premise. Otherwise state the decisive link. Avoid restating the conclusion.');
      if(/\b(?:one|a single|1) (?:short )?sentence\b/i.test(prompt)){
        reasoning.push('For a one-sentence counterexample, give just the example directly. Make the exception explicit. Skip introductions and do not repeat the rule.');
      }
    }
  }
  if(/\bcounter[- ]?example\b/i.test(prompt)){
    reasoning.push('Give a concrete situation satisfying ALL premises while making the exact proposed conclusion false. To disprove existence show zero qualifying cases, not just one exception. To disprove universality one exception suffices.');
  }
  const task=utilities.taskKind(prompt);
  if(task==='knowledge'){
    reasoning.push('Check the exact entity, place, date and role requested. Separate the original work from its publication, translation or later attribution. Prefer a primary source when available. If you cannot substantiate a specific detail, identify the uncertainty rather than inventing a name, citation or date.');
  }
  if(/\b(?:some|at least one)\b/i.test(prompt)&&/\b(?:imply|follow|conclude|must|necessarily)\b/i.test(prompt)){
    reasoning.push('Test whether the conclusion must hold. A claim about some members cannot establish a claim about all members. Check for a counterexample involving an additional person outside the original group. Do not reverse a one-way implication.');
  }
  if(/\b(?:uncommitted|encumbered|obligated|outstanding commitments?)\b/i.test(prompt)){
    reasoning.push('Reconcile a ledger. Start from the authorized budget after revisions. For uncommitted funds subtract every paid expense and each separate outstanding commitment, even if unpaid. Do not double-count payments against the same obligation.');
  }
  if(/\b(?:backlog|remain(?:s|ing)?|left over|still pending|on hand|balance)\b/i.test(prompt) &&
     /\d/.test(prompt) && /\b(?:per|rate|hours?|minutes?|days?|before|after|earlier)\b/i.test(prompt)){
    reasoning.push('Use any stated remaining quantity as a snapshot at its stated time. Earlier activity is already reflected in it. Apply only later changes.');
    if(/\b(?:per (?:hour|minute|day|week)|throughput|rate)\b/i.test(prompt) &&
       /\b(?:finish|clear|complete|process|ship(?:ped)?|deliver)\b/i.test(prompt)){
      reasoning.push('When a remaining workload is given, omit all past periods of work. Required rate = adjusted remaining count / remaining time. If the count is AFTER a change, use the count as given. Compare with the current rate.');
    }
  }
  const costs=!json&&!spec&&!sources.length?recurringCosts(prompt,history):undefined;
  if(!costs && !json && !spec && /\b(?:compare|comparison|versus|vs)\b/i.test(prompt) && /\d/.test(prompt)){
    reasoning.push('For a side-by-side feature comparison with no requested conclusion, use just the table. Skip unsolicited rankings and duplicate lists. When asked for a conclusion, check the relevant column across all rows and include the exact value. Respect the requested format.');
  }
  const hint=[costs?.hint,...reasoning,json&&guidance.json,spec&&/\b(?:js|javascript)\b/i.test(prompt)&&guidance.tests,
    report?.conflict&&'Supplied sources include conflicting same-date figures. Disclose the discrepancy and cite both sources. Do not pick a number without evidence.',
    task==='research'&&'Compare independent sources when available, separate publication and event dates, flag disagreements and state what is unconfirmed.'].filter(Boolean).join(' ');
  const compareAmounts=!/\b(?:suppose|estimate|projected|hypothetical|scenario|forecast|assume|sample|example|simulate|what if|adjusted|increase|decrease|change to|replace)\b/i.test(prompt);
  return {expected,json,spec,sources,report,hint,quantity,reasoning,compareAmounts,costs};
}

export async function checkedResult(prompt,plan,activity,signal){
  if(plan.json)return;
  const numeric=plan.quantity;
  const result=numeric??await traceScript(prompt,signal);
  if(result!==undefined){
    activity('check',{label:numeric!==undefined?'Checking the calculation':'Checking the code'});
    activity('checked',{label:numeric!==undefined?'Applied the stated constraints':'Ran JavaScript in isolation'});
  }
  return result;
}

export {requestedFormat};
// A single envelope is unambiguous. Never guess where the requested
// value begins inside prose or alter the contents of a JSON string.
export function jsonValue(text){
  if(typeof text!=='string')return text;
  const fence=text.trim().match(/^(\x60{3}|~~~)(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n\1$/i);
  return fence?fence[2]:text;
}
export async function verifyAnswer(text,plan,{activity=()=>{},signal}={}){
  const passed=[];
  if(!plan.json && (typeof text!=='string'||!text.trim()||text.length>60000))return {passed};
  const {expected,json,spec,sources,report}=plan;
  const emit=(label,failed=false)=>activity('checked',{label,failed});
  const success=(code,label)=>{passed.push(code);emit(label);};
  const failure=(code,error,label)=>{emit(label,true);return {passed,code,error};};
  const start=label=>activity('check',{label});
  if(json){
    start('Checking JSON');
    try{if(typeof text!=='string')throw Error();JSON.parse(text);}
    catch{return failure('json',guidance.json,'Invalid JSON');}
    success('json','Parsed the JSON response');
    return {passed};
  }
  const facts=new Set();
  const cite=sources.length&&text.includes('[Source:');
  const issue=plan.costs?.issue(text)||comparisonIssue(text)||reviewIssue(text,cite?JSON.stringify({sources}):undefined,facts);
  if(issue){
    const kind=issue.includes('syntax')?'syntax':/source|quot/i.test(issue)?'source':'arithmetic';
    start('Reviewing the answer');
    return failure(kind,issue,{source:'Source check failed',syntax:'Code syntax check failed',arithmetic:'Calculation check failed'}[kind]);
  }
  if(cite&&/\[Source: [^\]\n]+\]/.test(text)&&!text.includes('\x60\x60\x60')){
    start('Checking source references');
    success('source','Matched named references to supplied text');
  }
  const claims=plan.compareAmounts&&reconcileFigures(sources,text);
  if(claims){
    start('Checking figures against the sources');
    if(claims.mismatch)return failure('measurement',guidance.measurement,'A figure conflicts with the supplied evidence');
    success('measurement','Matched '+claims.matches+' dated figure'+(claims.matches===1?'':'s')+' to multiple sources');
  }
  if(report?.conflict){
    start('Comparing dated figures');
    emit('Sources disagree on a same-date figure',true);
  }else if(report?.agreement&&!claims){
    start('Comparing dated figures');
    emit('Found matching same-date figures');
  }
  if(expected&&expected[0]%expected[1]===0n){
    const line=text.replace(/\*\*/g,'').replaceAll('−','-').trim().split('\n')[0];
    const number=line.match(/^(?:(?:the )?(?:answer|result|sum|mean|average|total)(?: is|:)\s*)?(-?\d{1,16}(?:\.\d{1,10})?)(?:[.!]?|[.!] [A-Za-z].*)$/i)?.[1];
    if(number){
      start('Recomputing the result');
      if(fixed(number)*expected[1]!==expected[0])return failure('arithmetic',guidance.arithmetic,'Calculation check failed');
      success('arithmetic','Recomputed the result');
    }
  }
  if(facts.has('arithmetic')&&!passed.includes('arithmetic')){
    start('Checking equations');
    success('arithmetic','Checked explicit arithmetic');
  }
  if(facts.has('syntax')){
    start('Checking syntax');
    success('syntax','Checked block syntax');
  }
  if(spec&&/^\x60{3}(?:js|javascript)\b/im.test(text)){
    start('Running the supplied examples');
    const result=await checkProject(text,spec,signal);
    signal?.throwIfAborted();
    if(!result||result.error){
      emit('Examples could not be run',true);
      return {passed,unavailable:true};
    }
    else if(result.passed!==spec.cases.length){
      const index=result.results.findIndex(row=>!row.pass);
      return failure('tests','Example '+(index+1)+' failed. '+guidance.tests,'Example '+(index+1)+' failed');
    }else success('tests','Passed '+result.passed+' supplied example'+(result.passed===1?'':'s'));
  }
  return {passed};
}

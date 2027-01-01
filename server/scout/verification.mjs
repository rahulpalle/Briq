import {quantityCheck,requestedFormat,traceScript} from './quantity-checks.mjs';
import {reviewIssue} from './scout-checks.mjs';
import {contract,checkProject} from './project-check.cjs';
import utilities from '../../src/features/scout/scout-utilities.js';

const guidance={
  syntax:'Check syntax and include the complete code block.',
  json:'Return one valid JSON value without a fence, preamble or trailing text.',
  arithmetic:'Recompute using the original numbers, including signs and decimals. Lead with the numeric result.',
  source:'Use the exact document name and ensure each quotation is present verbatim.',
  tests:'Trace each supplied example against the implementation. Return the complete corrected JavaScript in fenced js blocks.'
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
export function evidenceReport(rows){
  const readings=new Map(),dates=new Set(),sources=new Set();
  let conflict=false,agreement=false;
  for(const {name,text} of rows.slice(0,40)){
    sources.add(name);
    for(const line of text.slice(0,60000).split('\n')){
      const date=line.match(/\b(20\d\d-\d\d-\d\d)\b/)?.[1];
      if(!date||!Number.isFinite(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)continue;
      dates.add(date);
      const entry=line.trim().match(/^(20\d\d-\d\d-\d\d)[:, ]+\s*([\w][\w -]{0,60}?)\s*[:=]\s*([$€£]?)\s*(-?\d{1,16}(?:\.\d{1,10})?)\s*(%|[a-z]{1,15})?\.?$/i);
      if(!entry)continue;
      const key=[date,entry[2].trim().toLowerCase(),entry[3],entry[5]||''].join('|');
      const prev=readings.get(key),value=fixed(entry[4]);
      if(prev&&prev.name!==name){
        if(prev.value!==value)conflict=true;
        else agreement=true;
      }else readings.set(key,{name,value});
    }
  }
  return {sources:sources.size,dates:[...dates].sort(),agreement,conflict};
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

export function planChecks(prompt,context){
  const expected=resultOf(utilities.concise(prompt));
  const quantity=quantityCheck(prompt);
  const json=/^(?:return|respond with|output|give me) (?:only (?:valid )?json|(?:valid )?json only)\b/im.test(prompt);
  const spec=contract(prompt);
  const sources=normalizeSources(context);
  const report=sources.length>1?evidenceReport(sources):undefined;
  const reasoning=[];
  if(/\b(?:some|at least one)\b/i.test(prompt)&&/\b(?:imply|follow|conclude|must|necessarily)\b/i.test(prompt)){
    reasoning.push('Test whether the conclusion must hold. A claim about some members cannot establish a claim about all members. Check for a counterexample involving an additional person outside the original group. Do not reverse a one-way implication.');
  }
  if(/\b(?:uncommitted|encumbered|obligated|outstanding commitments?)\b/i.test(prompt)){
    reasoning.push('Reconcile a ledger. Start from the authorized budget after revisions. For uncommitted funds subtract every paid expense and each separate outstanding commitment, even if unpaid. Do not double-count payments against the same obligation.');
  }
  const hint=[...reasoning,json&&guidance.json,spec&&/\b(?:js|javascript)\b/i.test(prompt)&&guidance.tests,
    report?.conflict&&'Supplied sources include conflicting same-date figures. Disclose the discrepancy and cite both sources. Do not pick a number without evidence.',
    utilities.taskKind(prompt)==='research'&&'Compare independent sources when available, separate publication and event dates, flag disagreements and state what is unconfirmed.'].filter(Boolean).join(' ');
  return {expected,json,spec,sources,report,hint,quantity,reasoning};
}

export async function checkedResult(prompt,plan,activity,signal){
  const numeric=plan.quantity;
  const result=numeric??await traceScript(prompt,signal);
  if(result!==undefined){
    activity('check',{label:numeric!==undefined?'Checking the calculation':'Checking the code'});
    activity('checked',{label:numeric!==undefined?'Applied the stated constraints':'Ran JavaScript in isolation'});
  }
  return result;
}

export {requestedFormat};
export async function verifyAnswer(text,plan,{activity=()=>{},signal}={}){
  const passed=[];
  if(typeof text!=='string'||!text.trim()||text.length>60000)return {passed};
  const {expected,json,spec,sources,report}=plan;
  const emit=(label,failed=false)=>activity('checked',{label,failed});
  const success=(code,label)=>{passed.push(code);emit(label);};
  const failure=(code,error,label)=>{emit(label,true);return {passed,code,error};};
  const start=label=>activity('check',{label});
  if(json){
    start('Checking JSON');
    try{JSON.parse(text);}
    catch{return failure('json',guidance.json,'Invalid JSON');}
    success('json','Parsed the JSON response');
    return {passed};
  }
  const facts=new Set();
  const cite=sources.length&&text.includes('[Source:');
  const issue=reviewIssue(text,cite?JSON.stringify({sources}):undefined,facts);
  if(issue){
    const kind=issue.includes('syntax')?'syntax':/source|quot/i.test(issue)?'source':'arithmetic';
    start('Reviewing the answer');
    return failure(kind,issue,{source:'Source check failed',syntax:'Code syntax check failed',arithmetic:'Calculation check failed'}[kind]);
  }
  if(cite&&/\[Source: [^\]\n]+\]/.test(text)&&!text.includes('\x60\x60\x60')){
    start('Checking source references');
    success('source','Matched named references to supplied text');
  }
  if(report?.conflict){
    start('Comparing dated figures');
    emit('Sources disagree on a same-date figure',true);
  }else if(report?.agreement){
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

import {Script} from 'node:vm';

export function specialists(prompt){
  const roles=[
    [/\b(?:capital budgeting|cash[ -]?flows?|debt|margin|NPV|bond|discount rate|profit|balance sheet|accounting|depreciation|finance)\b/i,'Finance','Reconcile the sign and timing of cash flows, distinguish profit from cash, check units and rates and identify missing assumptions.'],
    [/\b(?:analysis|forecast|financial|revenue|budget|compare|scenarios?|simulat\w*)\b/i,'Analyst','Reconcile figures and units, compute scenarios and flag assumptions.'],
    [/\b(?:test|debug|code|implementation|bug|software|javascript|python|typescript|sql|refactor|function|algorithm)\b/i,'Developer','Trace the defect and propose a focused patch and regression cases. Never imply code was run.'],
    [/\b(?:business|strategy|product launch|pricing|customers?|competitors?|market entry|go-to-market|retention)\b/i,'Business','Identify the target customer, decision, constraints and tradeoffs. Tie each recommendation to a measurable result and a test.'],
    [/\b(?:slides?|presentation|deck|layout)\b/i,'Designer','Plan the slide structure, legibility, labels and visual hierarchy.'],
    [/\b(?:meeting|schedule|deadlines?|tasks?|workflow|operations)\b/i,'Operations','Check dependencies, owners, dates, unresolved approvals and conflicts.'],
    [/\b(?:email|write|draft|report|brief|summary|rewrite|copyedit|memo|proposal|release notes)\b/i,'Writer','Prepare a clear draft for the audience. Preserve names, figures and open issues.']
  ];
  const selected=roles.filter(([pattern])=>pattern.test(prompt)).slice(0,2).map(([,name,goal])=>({name,goal}));
  return [{name:'Research',goal:'Find source passages for the requested facts and identify contradictions. Never invent a source. Cite a verbatim excerpt as [Source: exact name] “exact excerpt”.'},...selected];
}
// Ordinary conversation has no research bundle. Keep source collection and
// mandatory citation syntax confined to the dedicated research workflow.
export function specialistChecks(prompt){
  return specialists(prompt).filter(role=>role.name!=='Research').map(role=>role.goal);
}
function checkEquation(line){
  if(line.length>128)return;
  const match=line.replaceAll('−','-').match(/^(?:(?:final (?:answer|result)|answer|result|sum|difference|product|quotient|total|remaining|net change)\s*:\s*)?(-?\d{1,16}(?:\.\d{1,12})?)\s*([+\-*/×÷])\s*(-?\d{1,16}(?:\.\d{1,12})?)\s*=\s*(-?\d{1,16}(?:\.\d{1,12})?)\.?$/i);
  if(!match)return;
  // Use the same decimal scale for both sides so rounding a floating
  // point result cannot turn an incorrect equality into a verified one.
  const scale=10n**12n;
  const fixed=s=>{
    const [whole,part='']=s.split('.');
    return BigInt(whole+part.padEnd(12,'0'));
  };
  const [,left,op,right,result]=match;
  const a=fixed(left),b=fixed(right),c=fixed(result);
  const valid=op==='+'?a+b===c:op==='-'?a-b===c:
    op==='*' || op==='×'?a*b===c*scale:b!==0n && a*scale===c*b;
  return {valid,result,division:op==='/' || op==='÷',zero:b===0n};
}

export function exactFinalEquation(line){
  const checked=checkEquation(line);
  if(checked?.valid)return checked.result;
}

// These checks establish narrow facts. Never run generated code or follow
// citations. Ignore unsupported notation instead of penalizing a valid draft.
export function reviewIssue(text,context){
  if(typeof text!=='string' || text.length>60000)return;
  const blocks=text.split(/^\x60\x60\x60[^\S\n]*/m);
  for(let i=1;i+1<blocks.length;i+=2){
    const block=blocks[i];
    const kind=block.split('\n',1)[0].trim().toLowerCase();
    const source=block.slice(block.indexOf('\n')+1);
    try{
      if(kind==='json')JSON.parse(source);
      if(['js','javascript'].includes(kind) && !/\b(import|export|await|return|yield)\b|\.\.\./.test(source))
        new Script(source);
    }catch{return 'A complete code block failed syntax checking. Check the requested language and syntax.';}
  }
  const prose=blocks.filter((_,i)=>i%2===0).join('\n');
  for(const raw of prose.split(/\r?\n/)){
    const checked=checkEquation(raw.trim());
    if(checked && !checked.valid && (!checked.division || checked.zero))
      return 'An explicit arithmetic equality failed an independent decimal check. Verify the operands and result.';
  }
  if(!context || !prose.includes('[Source:'))return;
  let data;
  try{data=JSON.parse(context);}catch{return;}
  const sources=Array.isArray(data?.sources)?data.sources.slice(0,30):[];
  if(data?.text)sources.push({name:data.page||'Workspace',text:data.text});
  const normalize=s=>String(s??'').trim().replace(/\s+/g,' ');
  for(const [,name,quote] of prose.matchAll(/\[Source: *([^\]\n]{1,200})\](?:[ \t]*[“"]([^”"\n]{1,1200})[”"])?/g)){
    if(!sources.some(item=>item?.name===name.trim() && (!quote || normalize(item.text).includes(normalize(quote)))))
      return 'One source name or quoted passage is absent from the supplied snapshot. Use an exact source and quotation or identify the missing evidence.';
  }
}

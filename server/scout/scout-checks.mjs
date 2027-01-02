import {Script} from 'node:vm';

// Keep the same presentation when the user moves between a chat, a call
// and a shared meeting, or asks a follow-up about an earlier calculation.
export const comparisonLayout='Honor the requested format first. When comparing multiple attributes, start with the **key difference** in one short sentence. Include the exact amount and period if asked how much. Do not repeat each option in prose. Then give one compact Markdown pipe table. Use a header, a --- separator row and one row per option. Keep units and dates consistent. Mark missing values as unknown. Check totals against the inputs. End after the table unless sources, caveats or more explanation are needed. For one simple difference use prose. For unrelated facts use bullets. Always provide a table when requested and possible.';

export const wordProblemLayout='For word problems without a requested format or a comparison, in any subject, including screenshots and follow-ups, lead with a sentence giving the **result with units** and any assumption that changes it. When there are multiple operations, leave a blank line and use compact bullets, one per operation. Each bullet starts with a short **descriptive label** followed by · and an inline calculation with units. Explain non-obvious choices briefly. Keep the math left aligned. Skip boxes, dividers, extra headings and repeated conclusions. For a single operation keep it brief. Respect requests for just the answer or another format.';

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
// Keep the same evidence checks when the caller needs a very short answer.
export function evidenceChecks(prompt){
  const checks=[];
  if(/\b(?:blocked|ineligible|disqualified|unavailable|on hold|excluded|suspended)\b/i.test(prompt) &&
     /\b(?:order|priority|first|next|queue|eligible|earliest|last)\b/i.test(prompt))
    checks.push('Apply the stated eligibility rules before ranking. Remove excluded entries, then order only the eligible candidates by the requested rule.');
  if(/\b(?:whose|authored|author|credited|credit|originated|originally|attributed|invented)\b/i.test(prompt))
    checks.push('Separate the original author from the person who submitted, edited, approved or relayed the work. Match the requested role and version to the evidence. An attribution following “by” can name the creator.');
  return checks;
}

export function specialistChecks(prompt){
  const checks=[...evidenceChecks(prompt),...specialists(prompt).filter(role=>role.name!=='Research').map(role=>role.goal)];
  if(/\b(?:inventory|fifo|lifo|weighted average|receivables?|cost of goods|payables?)\b/i.test(prompt))
    checks.push('Separate units, unit costs and totals. Reconcile opening quantities, changes and closing quantities using the requested convention.');
  if(/\b(?:implication|propositions?|truth tables?|entailment|necessary|sufficient|inconsistent|contradiction)\b/i.test(prompt))
    checks.push('Check implication direction, negations and quantifiers. Test a possible counterexample before concluding.');
  if(/\b(?:which|what|choose|select|identify|determine)\b/i.test(prompt) && /\n\s*\(?A[.)]\s[\s\S]*\n\s*\(?B[.)]\s/i.test(prompt))
    checks.push('Independently work out what would satisfy the question, including any exception. Check all alternatives and verify the selected label matches the answer. Preserve the requested reply format.');
  return checks;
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
export function reviewIssue(text,context,passed){
  if(typeof text!=='string' || text.length>60000)return;
  const blocks=text.split(/^\x60\x60\x60[^\S\n]*/m);
  for(let i=1;i+1<blocks.length;i+=2){
    const block=blocks[i];
    const kind=block.split('\n',1)[0].trim().toLowerCase();
    const source=block.slice(block.indexOf('\n')+1);
    try{
      if(kind==='json'){JSON.parse(source);passed?.add('syntax');}
      if(['js','javascript'].includes(kind) && !/\b(import|export|await|yield)\b|\.\.\./.test(source) &&
        (!/\breturn\b/.test(source)||/^\s*(?:async )?function\s+\w+\s*\(/.test(source))){
        new Script(source);
        passed?.add('syntax');
      }
    }catch{return 'A complete code block failed syntax checking. Check the requested language and syntax.';}
  }
  const prose=blocks.filter((_,i)=>i%2===0).join('\n');
  for(const raw of prose.split(/\r?\n/)){
    const percent=raw.trim().match(/^(-?\d{1,12}(?:\.\d{1,6})?)%\s+of\s+(-?\d{1,12}(?:\.\d{1,6})?)\s*=\s*(-?\d{1,12}(?:\.\d{1,6})?)\.?$/i);
    if(percent){
      const scaled=n=>{const [a,b='']=n.split('.');return BigInt(a+b.padEnd(6,'0'));};
      if(scaled(percent[1])*scaled(percent[2])!==scaled(percent[3])*100000000n)
        return 'An explicit percentage calculation failed. Recheck the percentage and its base.';
    }
    const checked=checkEquation(raw.trim());
    if(checked && !checked.valid && (!checked.division || checked.zero))
      return 'An explicit arithmetic equality failed an independent decimal check. Verify the operands and result.';
    if(checked?.valid||percent)passed?.add('arithmetic');
  }
  if(!context || !prose.includes('[Source:'))return;
  let data;
  try{data=JSON.parse(context);}catch{return;}
  const sources=Array.isArray(data?.sources)?data.sources.slice(0,30):[];
  if(data?.text)sources.push({name:data.page||'Workspace',text:data.text});
  const normalize=s=>String(s??'').trim().replace(/\s+/g,' ');
  for(const token of prose.matchAll(/\[Source:/g)){
    const tail=prose.slice(token.index,token.index+1500);
    const match=tail.match(/^\[Source: *([^\]\n]{1,200})\]/);
    if(!match)return 'Complete the source name in square brackets.';
    const name=match[1].trim(),after=tail.slice(match[0].length).trimStart();
    let quote;
    if(/^["“]/.test(after)){
      const end=after.indexOf(after[0]==='“'?'”':'"',1);
      if(end<1||end>1201||!normalize(after.slice(1,end)))
        return 'Use a complete, nonempty quotation from the named source.';
      quote=normalize(after.slice(1,end));
    }
    if(!sources.some(item=>item?.name===name && (!quote || normalize(item.text).includes(quote))))
      return 'One source name or quoted passage is absent from the supplied snapshot. Use an exact source and quotation or identify the missing evidence.';
  }
}

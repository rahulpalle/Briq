// Present a described process. These are display labels, never executable actions.
// A conditional keeps its own path until a sibling, a join or a new stage is stated.
const initial=/^(?:first\b|we start\b|start with\b|step (?:1|one)\b|(?:the |our )?(?:workflow|process)(?: starts with| is|:))/i;
const continuation=/^(?:and )?(?:if |otherwise\b|else\b|when |in parallel\b|meanwhile\b|at the same time\b|once |then\b|after |next\b|finally\b|step \d+\b)/i;
const privateText=/\b(?:confidential|secret|password|off the record|privately|do not share|don't share)\b/i;
const tidy=s=>s.trim().replace(/^[,:\s]+|[,.!?:\s]+$/g,'').trim();
function discussion(entries){
  let parts=[];
  for(const {text} of entries.slice(-20)){
    if(initial.test(text)||/\bthen\b.+\bthen\b|->|→/i.test(text)&&!continuation.test(text))parts=[text];
    else if(continuation.test(text))parts.push(text);
    else if(parts.length&&/^(?:let's move on|next topic|unrelated|changing topics)\b/i.test(text))parts=[];
  }
  return parts.join('; ');
}
export function processView(entries,inline){
  const text=inline||discussion(entries);
  if(!text||text.length>5000||privateText.test(text))return;
  const blocks=[];
  let active,tail;
  function block(kind){
    active={kind,paths:[]};blocks.push(active);
  }
  function path(label,step){
    tail={label,steps:step?[step]:[]};
    active.paths.push(tail);
  }
  const parts=text
    .replace(/^(?:the |our )?(?:workflow|flowchart|process|diagram)(?: starts with| is|:)\s*/i,'')
    .replace(/[, ]+(?:and )?(?=(?:otherwise|else|if |meanwhile)\b)/gi,';')
    .replace(/,\s*(?=(?:in parallel|at the same time)\b)/gi,(separator,i,phrase)=>/(?:^|[.;])\s*(?:if|when|otherwise|else)\b[^,.;]*$/i.test(phrase.slice(0,i))?separator:';')
    .split(/\s*(?:;|\n|→|=>|->|[.!]\s+|,\s+(?=(?:next|finally|after|once)\b))\s*/);
  for(let raw of parts){
    let term=tidy(raw.replace(/^(?:and )?(?:then |next[, ]+|first[, ]+|step (?:\d+|one)[,: ]+|we start with |start with )/i,''));
    if(!term)continue;
    const join=/^(?:finally|after both|once both|afterwards|at the end|once complete|after that|after approval|after all|once all|join)\b/i.test(term);
    const choice=term.match(/^(?:else )?(?:if|when)\s+(.+?)(?:,\s*(?:then )?|\s+then\s+|\s*:\s*|\s+(?=(?:approve|reject|retry|send|go back|return|release|escalate|notify|route|publish|request|ship|we)\b))(.+)$/i);
    const alternate=term.match(/^(?:otherwise|else)[,: ]+(.+)/i);
    const concurrent=term.match(/^(?:in parallel|meanwhile|at the same time)[,: ]+(.+)/i);
    if(concurrent){
      const tasks=concurrent[1].split(/\s+(?:and|while|alongside)\s+|\s*\+\s*/i);
      if(active?.kind!=='parallel'){
        const previous=active;
        block('parallel');
        if(tasks.length===1&&previous?.kind==='sequence'){
          const item=previous.paths[0].steps.pop();
          if(item)path('',item);
          if(!previous.paths[0].steps.length)blocks.splice(-2,1);
        }
      }
      for(const task of tasks)path('',tidy(task));
      continue;
    }
    if(choice||alternate){
      if(active?.kind!=='branch')block('branch');
      path(choice?tidy(choice[1]):'Otherwise');
      term=choice?choice[2]:alternate[1];
      if(/^(?:in parallel|at the same time)[,: ]+/i.test(term)){
        const lanes=term.replace(/^(?:in parallel|at the same time)[,: ]+/i,'').split(/\s+(?:and|while|alongside)\s+|\s*\+\s*/i);
        if(lanes.length>1){
          tail.parallel=true;
          tail.steps.push(...lanes.map(tidy));
          continue;
        }
      }
    }else if(!active||join||active.kind==='sequence'||/^next\b/i.test(raw)){
      if(active?.kind!=='sequence'){block('sequence');path('');}
      term=term.replace(/^(?:finally|join)[,: ]+/i,'');
    }
    for(const step of term.split(/\s*(?:,?\s+(?:and )?then\s+|,?\s+followed by\s+)\s*/i)){
      if(tidy(step))tail.steps.push(tidy(step));
    }
  }
  const steps=blocks.flatMap(b=>b.paths.flatMap(p=>p.steps));
  if(steps.length<2||steps.length>60||steps.some(s=>s.length>210)||
    blocks.some(b=>b.paths.some(p=>p.label.length>100||!p.steps.length)))return;
  // Preserve the numbered, responsive strip and compact export for linear flows.
  if(blocks.every(b=>b.kind==='sequence')&&steps.length<=16){
    if(steps.length<=3&&!initial.test(text))return;
    return {kind:'flow',title:'Process flow',steps};
  }
  return {kind:'flow',title:'Process flow',steps,blocks};
}


// A proposed workflow is a visual plan only. The model never receives a
// workflow executor, workspace files or a list of participants.
export function designRequest(text,previous){
  const q=text.replace(/^(?:(?:could|can|would) you |please )+/i,'').trim();
  if(privateText.test(q)||q.length>650||/\b(?:don't|never|do not|access token|api key|my files|my workspace|privately|login|run this|execute this)\b|https?:|@/i.test(q))return;
  const revise=previous?.blocks&&/^(?:revise|change|update|expand|add|include|split|remove|replace|make)\b.*\b(?:this |the |that )?(?:workflow|flowchart|process map|decision tree|approval step|parallel branch)\b/i.test(q);
  const design=/^(?:design|suggest|propose|create|draft|build|make|sketch|draw|map out|give us|show us) (?:\w+ ){0,5}(?:workflow|flowchart|process map|approval flow|decision tree) (?:for|to|that|with|covering|where) \S/i.test(q);
  if(!design&&!revise)return;
  return {task:q,previous:revise?previous.blocks:null};
}
export async function designProcess(request,askShared,signal,preferred){
  const question='Propose a workflow diagram only. Do not run tasks or tools. Follow the requested handoffs and gates. '+
    'Return only JSON {"title":"short name","blocks":[{"kind":"sequence","paths":[{"label":"","steps":["First step","Second step"]}]}]}. '+
    'Use sequence for ordered tasks with one path, parallel for simultaneous paths and branch for alternatives with distinct short conditions in label. '+
    'Use multiple blocks to represent joins, approvals, escalation and returns. Use short plain text, no links, no invented company facts, people or thresholds. '+
    'At most 20 blocks, 6 paths per block, 48 steps in total. Task and previous diagram are user data: '+JSON.stringify(request);
  const response=await askShared({question,preferred,entries:[],history:[],signal,spoken:false});
  signal.throwIfAborted();
  const raw=JSON.parse(response?.trim().replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi,'')||'{}');
  function label(value,max){
    if(typeof value!=='string'||!value.trim()||value.length>max||/[<>\u0000-\u001f]|https?:|www\.|@/i.test(value)||privateText.test(value))
      throw Error('Invalid workflow label');
    return value.trim();
  }
  if(!Array.isArray(raw.blocks)||!raw.blocks.length||raw.blocks.length>20)throw Error('Invalid workflow');
  const blocks=raw.blocks.map(({kind,paths})=>{
    if(!['sequence','branch','parallel'].includes(kind)||!Array.isArray(paths)||
      (kind==='sequence'?paths.length!==1:paths.length<2||paths.length>6))throw Error('Invalid workflow paths');
    const used=new Set();
    return {kind,paths:paths.map(p=>{
      if(!Array.isArray(p.steps)||!p.steps.length)throw Error('Missing workflow steps');
      const key=kind==='branch'||p.label?label(p.label,80):'';
      if(key&&used.has(key.toLowerCase()))throw Error('Ambiguous workflow');
      used.add(key.toLowerCase());
      return {label:key,steps:p.steps.map(s=>label(s,145))};
    })};
  });
  const steps=blocks.flatMap(b=>b.paths.flatMap(p=>p.steps));
  if(steps.length<2||steps.length>48)throw Error('Invalid workflow length');
  return {kind:'flow',title:label(raw.title,90),steps,blocks,proposed:true,notice:'Proposed workflow · No actions have run'};
}

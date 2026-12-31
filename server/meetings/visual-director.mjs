import {visualRequest,projectVisual} from './live-visual.mjs';
import {suggestedFormat,places} from './conversation-visual.mjs';
import {digits,period,metric} from './visual-values.mjs';
import {hasSlot,phaseRange} from './visual-schedules.mjs';

// No model, outbound requests, workspace actions or speech in this path.
// A quiet suggestion requires much less evidence than changing the room.
export const excluded=/\b(?:do not|don['’]t|never|not to|no need to|shouldn['’]t|avoid|stop|no more|privat\w*|personal|password|secret|confidential|off the record|without sharing|keep this|just me|only me|my (?:files?|calendar|inbox)|email|send|invite|recording|cancel)\b/i;
const uncertain=/\b(?:if|maybe|suppose|hypothetical|might|would have|instead of|not|didn't|wasn't|aren't|weren't|for example)\b/i;
const tail=/[.!?]+$/;
export function conversationalCue(text,active){
  const q=text.trim().replace(tail,'').replace(/[’‘]/g,"'").replace(/^(?:(?:hey|please|now|okay|ok|so|actually|um|well)[ ,]+)+/i,'');
  if(!q||q.length>450||excluded.test(q)||/https?:|@|["“”]|\b(?:he|she|someone|they|you) (?:said|asked)\b/i.test(q))return;
  if(active&&/^(?:what about|maybe|let's (?:try|use)|how about|try|use|in|as|instead|just|a|an|switch|make|change|turn|put|show|convert|can we|could we)\b/i.test(q)){
    const format=q.match(/\b(bar|pie|line|table|donut|doughnut|ring|column)s?\b(?: (?:graph|chart|view|format))?(?: instead| please| for us| now)?$/i)?.[1];
    if(format&&q.length<90&&!metric.test(q))return 'switch that to a '+({ring:'donut',column:'bar'}[format.toLowerCase()]||format.toLowerCase());
  }
  if(/^(?:it|this|that|those numbers|these figures|the data) (?:would|might|could) (?:be|look|make) (?:much |a lot )?(?:clearer|easier|better|more sense) (?:visually|(?:as|in|on|with) (?:a |an )?(?:graph|chart|visual|picture))$/i.test(q)||
    /^(?:can|could|should) (?:we|someone|anyone|you) (?:see|show|visualize|pull up|put up|bring up|display|map out|graph|plot) (?:that|this|those|it|the numbers|the figures|what we just (?:heard|discussed))(?: visually| for us| for everyone| on screen)?$/i.test(q)||
    /^(?:let's|we (?:need|could use)|i'd like) (?:see |have |get )?(?:a |some )?(?:picture|visual|graph|chart|visualization)(?: of (?:this|that|it))?$/i.test(q))return 'visualize that';
  // Continue a visible conversation without treating a passing mention of
  // a chart or a request to a named colleague as a display command.
  if(!/^(?:(?:could|can|would|will) (?:we|you|someone|anyone) |let's |we (?:need|should) )?(?:see|visuali[sz]e|display|show|graph|draw|chart|plot|make|put|bring|pull|lay|compare|sketch|give|build|throw|map|organize|walk|switch|turn|change|break down)\b/i.test(q))return;
  if(!/\b(?:graph|diagram|visual\w*|chart|table|heat ?map|timeline|dashboard|kanban|scatter|comparison|kpis?|side by side|availability|map|sketch|plot|trend|breakdown|how .* (?:split|divided|breaks down)|busiest|who reports|what we just|numbers|in progress|mockup|schedule|headline figures|over time|what.s left|who.s free|what we discussed|when everyone|screen|visually)\b/i.test(q))return;
  return q.replace(/^(?:can|could|would|will) (?:anyone|someone) |^we should /i,'');
}

// A short agreement can arrive while a different speaker's cue is debouncing.
export const acknowledgement=/^(?:oh[, ]+)?(?:uh huh|mhm|mm hmm|yes|yep|yeah|ok(?:ay)?|right|great|exactly|sure|thanks|thank you|sounds good|makes sense|got it)[.! ,]*$/i;
const placeName=new RegExp('\\b(?:'+Object.keys(places).join('|')+')\\b','i');
function topic(text){
  if(uncertain.test(text)||/\?\s*$/.test(text)||excluded.test(text)||/https?:|@|^[\s"“>]/i.test(text))return;
  const t=digits(text);
  if(hasSlot(text))return 'availability';
  if(/\bthen\b.+\bthen\b/i.test(text))return 'process diagram';
  if(/\b(?:agreed|decided|approved|settled on|confirmed)\b/i.test(text))return 'meeting timeline';
  if(/\b(?:the equation is|y equals|y\s*=)\s*.*\bx\b/i.test(text))return 'equation';
  if(phaseRange(text))return 'Gantt chart';
  if(/\b(?:reports? to|manages|works for|supervises)\b/i.test(text))return 'org chart';
  if(/\b(?:is (?:done|pending|in progress|finished|underway)|working on|completed|shipped)\b/i.test(text))return 'kanban';
  if(placeName.test(text)&&/\b(?:offices?|customers?|team|clients?|locations?|the others|the rest|another one)\b.*\bin\b/i.test(text))return 'world map';
  if(/\b(?:headline|tagline|hero text|button|cta|call to action|heading|subheading)(?: text| label)? (?:should (?:say|be|read)|is|to|reads?|says?)\b/i.test(text))return 'mockup';
  if(/\b(?:option|plan|proposal|vendor)\b.+\b(?:takes|offers|costs|includes|is priced)\b/i.test(text)||/\bcosts? .+ and (?:takes|includes|offers)\b/i.test(text))return 'comparison cards';
  if(/\b(?:ideas?|brainstorm|could include|includes|should include)\b/i.test(text))return 'mind map';
  if(!/\d/.test(t))return;
  if(/\b(?:opened|closed)\b.*\b(?:low|high)\b/i.test(t))return 'candlesticks';
  if(period.test(t))return 'line chart';
  if(/\b(?:churn|conversion rate|margin|retention|growth)\b/i.test(t))return 'KPIs';
  if(/%|\b(?:allocated|spent|spend|goes to|budgeted)\b/i.test(t))return 'pie chart';
  return suggestedFormat([{text}]);
}

export function automaticVisual(entries,summary){
  if(!entries.length)return;
  const recent=entries.slice(-12);
  const latest=recent.at(-1);
  const kind=topic(latest.text);
  if(!kind||kind==='discussion highlights')return;
  let gap=0,matching=0;
  const selected=[];
  for(const entry of recent.reverse()){
    if(latest.at-entry.at>120000)break;
    const type=topic(entry.text);
    if(type!==kind){
      if(type&&type!=='discussion highlights'||++gap>1)break;
      continue;
    }
    selected.unshift(entry);matching++;gap=0;
  }
  // Require a coherent pair or several explicit clauses. A solitary number,
  // link, or offhand mention must never activate the tile.
  if(matching<2&&!['process diagram','equation'].includes(kind)&&!/[,;] |\band\b|\.\s/i.test(latest.text))return;
  const spec=visualRequest('show '+kind,null,selected);
  if(!spec||spec.raw||['image','site','board'].includes(spec.style))return;
  const view=projectVisual(spec,selected,summary);
  if(!view||view.example||view.question)return;
  if(view.kind==='flow'){
    if(view.steps.length<3)return;
  }else if(view.kind==='timeline'){
    if(view.items.length<2)return;
  }else if(kind==='mockup'){
    if(view.rows[0]?.length<2)return;
  }else if(view.panels){
    if(!view.panels.every(p=>p.rows.length>=2&&metric.test(p.name)))return;
  }else if(!view.rows||view.rows.length<2)return;
  return {spec:{...spec,automatic:true,since:selected[0].at},view:{...view,automatic:true}};
}

// Pure routing and model-output validation. No account or model calls.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInThisContext}=require('node:vm');
const modules=['scout-inline','scout-live-workflows','scout-visuals'];
const visuals=runInThisContext('(()=>{'+modules.map(n=>readFileSync(require.resolve('../src/features/scout/'+n+'.js'),'utf8')).join('\n')+';return scoutVisuals})()');
const subjects=['moon phases','a city transit plan','binary search','photosynthesis','supply and demand','Spanish past tense','a soccer formation',
  'the water cycle','the history of printing','how a piano works','a product rollout','a sales funnel','sorting algorithms','heart anatomy','a polynomial',
  'a recipe for sourdough','my sample itinerary','traffic flow','seasons','fractions','optics','a chemical equation','how a fan works','a color wheel'];
let checks=0;
for(const topic of subjects){
  for(const verb of ['Can you visually explain','Walk me through','Teach me','let me see how','Help me understand','Illustrate','please draw a diagram of','Show me why','Break down','I need a visual of','Demonstrate','Map out']){
    const q=verb+' '+topic;
    assert(visuals.requested(q),q);checks++;
  }
}
for(const q of ['muéstrame cómo crecen las plantas','Explícame la gravedad','Erkläre Licht','Explique-moi la pluie','説明して','解释一下水循环','اشرح الحركة','समझाओ','설명해','Show physics in four screens','graph velocity against time','simulate the orbit','Show me a worked example','Plot y = x²']){
  assert(visuals.requested(q),q);checks++;
}
for(const q of ['Now change the angle','what if the distance doubles','use a different color','give me another example','and make it simpler','What about the Moon?','now add a graph','simpler please','can you change it to one screen','do the same for biology']){
  assert(visuals.requested(q,true),q);checks++;
}
for(const q of ['Close all screens','Open my email','Send that to my partner','Show me a graph of this spreadsheet','Explain my tasks',
  'What is the time','Hey Scout, open Calendar in split screen','Show me my inbox','Create a new document','edit the file','Show me the latest stock prices',
  'Show me a chart of these prices','Do not show a diagram','Just tell me without opening a screen','Explain it, chat only','no screens please',
  'Go back to messages','Show my upcoming meetings','Move Calendar to the left','Generate an image of a house','Turn that list into a chart',
  'Make a packing checklist','Open home','Create a dashboard for energy consumption','Search the web for launch news','Remove the graph',
  'Play a video','share a visual of the report','Thank you','Stop','OK','Show me this deck as a PDF']){
  assert(!visuals.requested(q,true),q);checks++;
}
const prepare=(rows,q='Explain visually')=>visuals.prepare(q,'Shown.\n\n```scout-views\n'+JSON.stringify(rows)+'\n```');
const card={type:'text',name:'Principle',title:'Summary',text:'A portable answer'};
for(const kind of ['flow','steps','compare','timeline','equations','bar','diagram','plot','text']){
  const template={...card,type:kind,rows:[['January',10],['February',20]],points:[[1,0],[2,9]],shapes:[['text',100,70,'A']]};
  for(let n=1;n<=4;n++){
    const output=prepare(Array(6).fill(template),'Explain in '+n+' panels');
    assert.equal(output.panels.length,n);
    assert.equal(output.panels[0].type,kind);
    assert(!output.text.includes('scout-views'));
    checks++;
  }
}
for(const item of [{type:'plot',points:[[1,2],[1,3]]},{type:'plot',points:[[2,2],[1,2]]},
  {type:'bar',rows:[['A','abc']]},{type:'diagram',shapes:[['html',1,2,'x']]},{type:'diagram',shapes:[['arrow',1,2,'<img>',2]]},
  {type:'diagram',shapes:[['circle',-1,0,2]]},{type:'diagram',shapes:Array(81).fill(['circle',1,1,1])},
  {type:'fall',height:-2},{type:'fall',height:30,gravity:0},{type:'fall',height:2,time:4},
  {type:'fall',height:'1<script>'},{type:'text',text:{}},{type:'steps',rows:[null]},{type:'iframe'},null]){
  const out=prepare([item]);assert.equal(out.text,'Shown.');assert.equal(out.panels[0].type,'text');checks++;
}
for(const gravity of [1.62,3.71,9.8,12,24.79])for(const height of [1,10,31.2,44.1,98,250,1400])for(const count of [1,2,3,4]){
  const out=prepare([{type:'fall',height,gravity}],'Show it on '+count+' screens');
  assert.equal(out.panels.length,count);
  const {h,g,duration}=out.panels[0].fall;
  assert(Math.abs(h-g*duration**2/2)<1e-8);checks++;
}
console.log('PASS',checks,'routing, layout, validation and simulation checks');

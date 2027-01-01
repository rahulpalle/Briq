// Pure routing and model-output validation. No account or model calls.
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {runInThisContext}=require('node:vm');
const modules=['scout-inline','scout-live-workflows','scout-canvas-math','scout-film','scout-canvas','scout-visuals'];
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

let connected=0;
for(const n of [2,3,4,12,60,120,240]){
  for(let lines=1;lines<=6;lines++){
    const columns=['Year',...Array.from({length:lines},(_,i)=>'Line '+i)];
    const rows=Array.from({length:n},(_,i)=>[2000+i,...Array.from({length:lines},(_,j)=>100*i-j)]);
    const output=prepare([{type:'series',columns,rows},{type:'values',source:1}]);
    const panels=visuals.restore(JSON.parse(JSON.stringify(visuals.plan(output.panels))));
    assert.deepEqual(panels,output.panels);
    const [plot,values]=visuals.link(panels);
    let index=-1;
    const stop=values.listen(i=>{index=i;});
    for(const [i,[x]] of rows.entries()){
      assert(plot.select(x));
      assert.equal(index,i);
      assert.equal(values.x,x);connected++;
    }
    stop();
    plot.select(2000);
    assert.equal(index,n-1);
    assert(!values.select(-100));
  }
}
for(const p of [
  {type:'model',vertices:[[0,2,4]],edges:[[0,1]]},
  {type:'map',vertices:[[-91,0]]},{type:'map',vertices:[[0,181]]},
  {type:'model',vertices:Array(97).fill([0,1,2])},{type:'model',vertices:[[3,5,'blob:']]},
  {type:'values',source:2},{type:'media',file:'https://example.test'},
  {type:'series',columns:['X','X'],rows:[[1,2],[2,3]]},
  {type:'series',columns:['Year','Total'],rows:[[2,2],[1,3]]},
  {type:'series',columns:['Year','Total'],rows:[[1,1],[2,null]]},
  {type:'laws',fall:{h:1,g:1}},{type:'text',text:[]}
]){
  assert(!visuals.restore({panels:[p]}));
  assert.equal(prepare([p]).panels[0].type,'text');
}
for(const order of [['fall','laws','worked','curve'],['worked'],['fall','curve']]){
  const cards=visuals.restore({order,height:19.6,time:1});
  assert.deepEqual(cards.map(p=>p.type),order);
  assert.deepEqual(visuals.restore(visuals.plan(cards)),cards);
}
assert(!visuals.restore({order:['fall'],height:'<script>'}));
assert(!visuals.restore({order:['worked','worked'],height:1}));
assert(!visuals.restore({panels:Array(5).fill(card)}));
assert(!visuals.fromSheet([['x','y'],[1,''],[2,'3']],'Sample'));
assert(!visuals.fromSheet([['x','y'],[1,'2'],[2,'=2+2']],'Sample'));
for(const q of ['Show an interactive chart of this sheet','Draw a 3D model of a pyramid','Map the route from Paris to London',
  'Give me an interactive comparison from my spreadsheet','Can you plot the cost against volume?','Show me a globe of the ports']){
  assert(visuals.requested(q),q);
}
for(const q of ['Upload a model of the project','Send the graph to my boss','Create a chart in a file','Update this sheet and make an interactive chart of this sheet']){
  assert(!visuals.requested(q,true),q);
}
const unlabeled=prepare([{type:'plot',points:[[0,7],[1,5]]},{type:'plot',points:[[0,9],[1,3]]}]);
const [first,other]=visuals.link(unlabeled.panels);
let chosen;
other.listen(i=>{chosen=i;});
first.select(0);
assert.equal(chosen,1);
console.log('PASS',connected,'linked selections, serialization, malformed plans and visual routing');

const activities=[
  {type:'practice',cards:[{question:'2 × 4?',answer:'8',options:['8','16']},{question:'Start',answer:'Inicio'}]},
  {type:'matrix',headings:['Region','Count'],rows:[['West',50],['North',0]]},
  {type:'forecast',basis:'Illustrative',period:'Week',unit:'visits',initial:0,periods:4,scenarios:[{name:'Trial',growth:10,net:5}]}
];
let activitiesChecked=0;
for(const q of ['Quiz me on','Give me flashcards about','Help me study','prepare a study guide on',
   'Give me practice problems on','Create a decision matrix for','Give me a research matrix for',
   'Show me a scenario comparison for','Build a searchable table about','Make me a quiz on','Test me on',
   'I need a literature review on','Drill me on','Build an interactive forecast of','Show a risk matrix for']){
  for(const topic of [...subjects,'my notes','these slides','my PDF','this spreadsheet','my calendar']){
    const prompt=q+' '+topic;
    assert(visuals.requested(prompt),prompt);
    activitiesChecked++;
  }
}
for(const q of ['Give me a forecast, chat only','Create a new document with a study plan','Send flashcards to Ann',
  'Save those flashcards','Create a new sheet with a research matrix','Edit my forecast','Open my forecast file',
  'Add a task to review the study guide','Open calendar and my study guide','Email the forecast to Sam and attach the file']){
  assert(!visuals.requested(q),q);activitiesChecked++;
}
for(const c of activities){
  const p=prepare([c]);
  assert.equal(p.panels[0].type,c.type);
  assert.deepEqual(visuals.restore(visuals.plan(p.panels)),p.panels);
  if(c.type==='practice')assert(!p.text.includes('Inicio'));
}
for(const bad of [
  {...activities[0],cards:[]},{...activities[0],cards:[{question:'x',answer:'y',options:['a','b']}]},
  {...activities[0],cards:[{question:'x',answer:'y',options:['y','Y']}]},
  {...activities[0],cards:[{question:'x',answer:{}}]},
  {...activities[1],rows:[['x',{}]]},{...activities[1],rows:[['x']]},{...activities[1],headings:['Cost','cost']},
  {...activities[2],initial:null},{...activities[2],periods:0},{...activities[2],periods:121},
  {...activities[2],periods:1.5},{...activities[2],basis:''},
  {...activities[2],scenarios:[{name:'Bad',growth:-101,net:0}]},
  {...activities[2],scenarios:[{name:'Bad',growth:1000,net:1e12}]},
  {...activities[2],scenarios:[{name:'Bad',growth:'0',net:1}]}
]){
  assert(!visuals.restore({panels:[bad]}));activitiesChecked++;
}
console.log('PASS',activitiesChecked,'activity routing, source material, protected action paths and invalid panels');
let samples=0;
for(const initial of [-30,0,5,5000])for(const net of [-6,0,13])for(const growth of [-100,-13,0,3,10])for(const periods of [1,2,12,60,120]){
  const plan={initial,scenarios:[{name:'Sample',growth,net}],periods};
  const rows=visuals.project(plan);
  assert.equal(rows.length,periods+1);
  for(const [i,actual] of rows){
    const rate=1+growth/100,factor=rate**i;
    const expected=initial*factor+net*(growth?(factor-1)/(rate-1):i);
    assert(Math.abs(actual-expected)<1e-9*Math.max(1,Math.abs(expected)));
    samples++;
  }
}
console.log('PASS',samples,'projection values against closed-form solutions including losses and net flows');
const link=visuals.wholeSheet('Forecast the next 6 periods from this spreadsheet.');
assert.deepEqual(link,{kind:'trend',horizon:6});
assert(!visuals.wholeSheet('Make flashcards from this sheet and send them'));
for(const n of [4,5,28,80,200,240]){
  const actual=Array.from({length:n},(_,i)=>[i,2*i+3,700-i]);
  const matrix=[['Session','A','B'],...actual];
  const before=JSON.stringify(matrix);
  const output=visuals.fromSheet(matrix,'Trial',link);
  assert.equal(output.panels[0].observed,n);
  assert.equal(output.panels[0].rows.length,n+6);
  assert.deepEqual(output.panels[1].rows[0],[n,2*n+3,700-n]);
  assert(output.panels[2].rows.every(r=>r.at(-1)===0));
  assert.equal(JSON.stringify(matrix),before);
  assert.deepEqual(visuals.restore(visuals.plan(output.panels)),output.panels);
  matrix.at(-1)[1]+=7;
  assert.equal(visuals.fromSheet(matrix,'Trial',link).panels[2].rows[0][3],7);
  matrix[2][0]=1.01;
  assert(!visuals.fromSheet(matrix,'Trial',link).panels);
}
console.log('PASS linear fits through 240 observations, held-out error, replay and uneven-spacing refusal');

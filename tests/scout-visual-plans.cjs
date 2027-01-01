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

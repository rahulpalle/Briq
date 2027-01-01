const {readFileSync}=require('node:fs');
const assert=require('node:assert/strict');
const {runInThisContext}=require('node:vm');
const {math,canvas,v}=runInThisContext('(()=>{'+['inline','live-workflows','canvas-math','film','canvas','visuals','media']
  .map(n=>readFileSync(require.resolve('../src/features/scout/scout-'+n+'.js'),'utf8')).join('\n')+
  ';return {math:scoutCanvasMath,canvas:scoutCanvas,v:scoutVisuals}})()');
for(const expression of ['globalThis','location','constructor','1.foo','sin.__proto__','x[1]','x++','alert(1)','(2))','({})','x => x',
  'fetch(2)','1;3','Math.exp(1)','1e999','sqrt()','a+','if(x,1)','abs(1,2)','a+'.repeat(200)+'1','('.repeat(80)+'a'+')'.repeat(80)])
  assert.throws(()=>math.compile(expression,['x','a']),expression);
assert.equal(math.compile('-2^2+2^3^2').at({}),508);
assert.equal(math.compile('if(eq(a,0),0,1/a)',['a']).at({a:0}),0);
assert(Number.isNaN(math.compile('sqrt(-1)').at({})));
assert.equal(math.compile('2*x^3+4*x^2-5',['x']).derivative({}),'6x^2 + 8x');
assert.equal(math.compile('sin(x)',['x']).derivative({}),undefined);
const calc=math.compile('if(eq(rate,0),amount/n,amount*rate/(1-(1+rate)^(-n)))',['amount','rate','n']);
let samples=0;
for(let n=1;n<=60;n++)for(let j=0;j<=50;j++)for(const amount of [100,500,1000,10000]){
  const rate=j/1000;
  const v=calc.at({n,amount,rate});let remaining=amount;
  for(let t=0;t<n;t++)remaining=remaining*(1+rate)-v;
  assert(Math.abs(remaining)<1e-6);samples++;
}
console.log('PASS',samples,'formula evaluations against amortization, polynomial derivatives, precedence and rejection of unsafe expressions');
const known=[{type:'canvas',name:'Rates',inputs:[{id:'y',label:'Value',value:2,min:1,max:8}],outputs:[{label:'Double',expr:'y*2'}]},
 {type:'prototype',pages:[{label:'Home',title:'Home',body:'Sample',actions:[['Self',1]]}]},
 {type:'lab',entry:'add',source:'function add(a,b){return a+b;}',tests:[{args:[1,2],expected:3}]},
 {type:'film',scenes:[{title:'Take',caption:'Intro',seconds:2}]}];
for(let n=1;n<=4;n++)for(let i=0;i<4;i++){
  const pages=Array.from({length:n},(_,k)=>known[(i+k)%4]);
  const result=v.prepare('Make a canvas',JSON.stringify(pages));
  assert.equal(result.panels.length,n);assert.deepEqual(v.restore(v.plan(result.panels)),result.panels);
}
for(const bad of [{...known[0],outputs:[{label:'Bad',expr:'y.foo'}]},
  {...known[0],scene:[['image','https://example.test']]},{...known[0],inputs:[{...known[0].inputs[0],id:'__proto__'}]},
  {type:'prototype',pages:[{...known[1].pages[0],actions:[['Bad',2]]}]},{...known[2],entry:'open()'},
  {type:'film',scenes:Array(10).fill({...known[3].scenes[0],seconds:30})},{type:'evidence',claims:[{claim:'Yes',finding:'No',sources:[0]}]}])
  assert(!v.restore({panels:[bad]}));
const group={...known[0],group:'a'};
const states=canvas.sessions([group,group,{...group,inputs:[{...group.inputs[0],value:7}]},{...group,group:'b'}]);
assert.equal(states[0].model,states[1].model);assert.notEqual(states[0].model,states[2].model);assert.notEqual(states[0].model,states[3].model);
console.log('PASS 16 mixed-pane layouts, invalid specs, saved plan round trips and linked control isolation');
for(const q of ['a calculator','an interactive canvas','a prototype','a design mockup','a landing page','a video editor','a code lab','an evidence map','a video with narration','a data explorer','a seasonal forecast','a storyboard','an interactive dashboard','an adjustable budget']){
  for(const verb of ['Can you build','I need','Show me','Imagine','Give me','Could you make'])assert(v.requested(verb+' '+q),verb+' '+q);
}
for(const q of ['Email a prototype to Mae and send it','Schedule a video editor review','Delete the code lab','Open my calculator file','Edit this spreadsheet','Save a prototype as a PDF','Do not show a calculator','Set cell A2 to calculator'])assert(!v.requested(q),q);
for(const q of ['Make a 60 second video about geology','Make a 2 minute video of mountains','Create a video with subtitles','Make a 2 minute narrated clip about bridges'])assert(v.requested(q),q);
console.log('PASS 88 phrases, eight non-display and action paths');
for(let period=2;period<=36;period++){
  const n=period*4+1,h=22;
  const data=t=>t*7+100+(t%period)*13;
  const matrix=[['Week','Data'],...Array.from({length:n},(_,i)=>[i,data(i)])];
  const req=v.wholeSheet('Forecast the next 22 periods with a '+period+' period cycle from this spreadsheet');
  assert.equal(req.kind,'seasonal');
  const result=v.fromSheet(matrix,'Weekly',req);
  assert.equal(result.panels[0].observed,n);assert.equal(result.panels[1].rows.length,h);
  for(let i=0;i<h;i++)assert.equal(result.panels[1].rows[i][2],data(n+i));
  assert(Math.abs(result.panels[2].rows[0][1])<1e-8);
  matrix.at(-1)[1]+=100;
  const changed=v.fromSheet(matrix,'Weekly',req);
  assert(Math.abs(changed.panels[2].rows[0][1]-100/period)<.00001);
  assert(changed.panels[1].rows[0][3]<changed.panels[1].rows[0][4]);
  matrix.at(-1)[0]+=3;
  assert(!v.fromSheet(matrix,'Weekly',req).panels);
}
console.log('PASS 35 seasonalities with exact projections, held-out error, widening prediction ranges and uneven axis refusal');

const surfaces=[...known,
  {type:'board',lanes:['To do','Done'],items:[{title:'Design',lane:1}]},
  {type:'app',initial:{state:0,heading:'Counter',buttons:['Increment']},source:'function update(n){return {state:n+1,heading:String(n+1)}}'},
  {type:'evidence',claims:[{claim:'Sample',finding:'Check',sources:[1]}]},
  {type:'explorer',columns:['Name','Count']}];
let combos=0;
for(let count=1;count<=4;count++)for(let k=0;k<surfaces.length**count;k++){
  const input=Array.from({length:count},(_,i)=>surfaces[Math.floor(k/surfaces.length**i)%surfaces.length]);
  const spec=v.restore({panels:input});
  assert.deepEqual(spec.map(p=>p.type),input.map(p=>p.type));
  assert.equal(canvas.sessions(spec).length,count);
  assert.equal(v.link(spec).length,count);
  assert.deepEqual(v.restore(JSON.parse(JSON.stringify(v.plan(spec)))),spec);
  combos++;
}
console.log('PASS',combos,'ordered combinations of eight panel types at 1–4 panes, state initialization, links, persistence and restore');
{
  const a={id:'length',label:'Length',min:1,max:50,value:8},b={id:'height',label:'Height',min:1,max:20,value:10};
  const mesh={type:'canvas',group:'room',inputs:[a,b],space:{points:[[0,0,0],['length',0,0],[0,'height',1]],radius:30,edges:[[0,1]],faces:[[0,1,2]]}};
  const panels=v.restore({panels:[mesh,{...mesh,inputs:[b,a]},{...mesh,inputs:[a,{...b,value:5}]}]});
  const models=canvas.sessions(panels).map(s=>s.model);
  models[0].values[1]=13;models[1].values[1]=4;
  assert.deepEqual(models.map(m=>[...m.values]),[[4,13],[13,4],[4,5]]);
  assert.deepEqual(JSON.parse(JSON.stringify(models[0].values)),[4,13]);
  for(const bad of [{radius:0},{radius:-1},{edges:[[1,12]]},{faces:[[1,2,2]]},{points:[[0,1,2],['location',1,0]]}])
    assert(!v.restore({panels:[{...mesh,space:{...mesh.space,...bad}}]}));
  for(const bad of [{lanes:['To do','TO DO']},{items:[{title:'Lost',lane:4}]},{items:[{title:'',lane:1}]}])
    assert(!v.restore({panels:[{type:'board',lanes:['One','Two'],...bad}]}));
  for(const q of ['Create a production board','Make an interactive itinerary','Show unit economics','Build a scenario planner','Make a what-if analysis','Build a capacity planner','Open a blank kanban board'])assert(v.requested(q),q);
  for(const q of ['Email this planning board to Meg','Delete this production board','Do not show a planning board','Archive an interactive itinerary'])assert(!v.requested(q),q);
  for(const q of ['Open a blank kanban board','Open a capacity planner','Make me a budget calculator'])assert(v.restore({panels:[canvas.local(q)]}),q);
  console.log('PASS editable plans, general work routing, partial linked inputs, 3D geometry and invalid payload rejection');
}

// An older call saved every expression as assistant text, in addition to the plan.
{
  const spec={type:'canvas',name:'Revenue',title:'Workshop',inputs:[{id:'qty',label:'Tickets',min:0,max:300,value:140}],
    outputs:[{label:'Sales',expr:'qty*35',unit:'USD'},{label:'Remaining',expr:'qty*27-1200',unit:'USD'}]};
  const lead='Ticket sales cover the costs.';
  const result=v.prepare('Show a calculator',lead+'\n\n\x60\x60\x60scout-views\n'+JSON.stringify([spec])+'\n\x60\x60\x60');
  const saved=v.restore(v.plan(result.panels));
  const legacy='\n\nRevenue · Workshop\nTickets = 140\nSales = qty*35\nRemaining = qty*27-1200';
  assert.equal(result.text,lead);
  assert.equal(v.transcript(lead+legacy,saved),lead);
  assert.equal(v.transcript('Here is an interactive example.'+legacy,saved),'Sales $4,900 · Remaining $2,580');
  assert.equal(v.transcript(lead+'\n\nThe formula is qty*35.',saved),lead+'\n\nThe formula is qty*35.');
  assert.equal(saved[0].outputs[0].expr,'qty*35');
  const matrix=v.prepare('Show my data',JSON.stringify([{type:'matrix',name:'Data',title:'Records',headings:['X','Y'],
    rows:Array.from({length:100},(_,i)=>[i,i+5])}]));
  assert(matrix.text.length<100);
  assert.equal(v.restore(v.plan(matrix.panels))[0].rows.length,100);
  console.log('PASS concise replies, legacy formula cleanup, preserved explanations and complete saved rows');
}

{
  const inputs=[{id:'count',label:'Seats',min:0,max:200,value:86},{id:'cost',label:'Fee',unit:'EUR',min:0,max:50,value:10}];
  const view={type:'canvas',name:'Break-even',title:'Class fees',inputs,outputs:[
    {label:'Seats needed',expr:'if(gt(cost,10),ceil(500/(cost-10)),0)'},
    {label:'Net',expr:'count*(cost-10)-500',unit:'EUR'}],
    plot:{xLabel:'Seats sold',min:0,max:200,yUnit:'EUR',curves:[{label:'Fees',expr:'cost*x'}]}};
  const [restored]=v.restore({panels:[view]});
  assert.equal(restored.plot.xInput,'count');
  assert.equal(restored.outputs[0].targetFor,'count');
  assert.deepEqual(canvas.totals(restored),[{label:'Net',value:'−€500'}]);
  restored.inputs[1].value=20;
  assert.deepEqual(canvas.totals(restored),[{label:'Seats needed',value:'50'},{label:'Net',value:'€360'}]);
  const spec={...view,plot:{...view.plot,xLabel:'Personas',xInput:'count'},
    outputs:[{label:'Objetivo',expr:'10',targetFor:'count'},{label:'Total',expr:'cost*count',unit:'EUR'}]};
  const [linked]=v.restore({panels:[spec]});
  assert.equal(linked.plot.xInput,'count');assert.equal(linked.outputs[0].targetFor,'count');
  assert.deepEqual(v.restore(v.plan([linked])),[linked]);
  assert.equal(v.restore({panels:[{...spec,plot:{...spec.plot,xInput:'missing'}}]})[0].plot.xInput,undefined);
  const diagram={type:'film',title:'Balance',scenes:[{title:'Inputs',caption:'Incoming energy',seconds:4,
    shapes:[['circle',120,110,60],['arrow',200,110,300,110],['text',120,110,'Light']]}]};
  const valid=v.restore({panels:[diagram]});
  assert.deepEqual(v.restore(v.plan(valid))[0].scenes,diagram.scenes);
  diagram.scenes[0].shapes=[['image','https://example.test']];
  assert(!v.restore({panels:[diagram]})[0].scenes[0].shapes);
  console.log('PASS saved thresholds, impossible contribution, multilingual labels, explicit axis, validated film drawings');
}
{
  const base={type:'canvas',name:'Budget',title:'Event spending',group:'event'};
  const inputs=[
    {id:'ticketPrice',label:'Price',unit:'USD',min:1,max:8000,value:40},
    {id:'qty',label:'Tickets',value:100,min:1,max:500},
    {id:'fee',label:'Fees',unit:'%',value:10,min:0,max:100},
    {id:'plan',label:'Plan',options:['Basic','Premium'],value:0}
  ];
  const specs=[{...base,inputs,outputs:[{id:'gross',label:'Revenue',unit:'USD',expr:'ticketPrice*qty'},
    {label:'Net',expr:'gross*(1-fee/100)-plan*200',unit:'USD'}]},
    {...base,name:'Inventory',inputs:[inputs[1],inputs[0]],outputs:[{label:'Unsold',expr:'500-qty'}]}];
  const panels=v.restore({panels:specs}),states=canvas.sessions(panels);
  const visible=panels.map((p,i)=>({p,...states[i]}));
  const history={},run=s=>canvas.adjust(s,visible,history);
  let paints=0;
  states[0].model.paint.add(()=>paints++);
  const values=()=>Array.from(states[0].model.values);
  assert.equal(run('What is the net now?'),'Net $3,600.');
  assert.equal(run('What would the net be if I set price to $50 and plan to premium?'),'Net would be $4,300 (currently $3,600).');
  assert.equal(run('How much would net be if price was $50 and tickets were 140?'),'Net would be $6,300 (currently $3,600).');
  assert.deepEqual(values(),[40,100,10,0]);
  assert.equal(paints,0);
  assert.equal(run('Please double the tickets, then raise ticket price by 10 percent and tell me the net'),'Net $7,920.');
  assert.deepEqual(values(),[44,200,10,0]);
  assert.deepEqual(Array.from(states[1].model.values),[200,44]);
  assert.equal(paints,1);
  for(const rest of ['set ticket price to 0','set plan to unknown','divide tickets by 0','set price to €100',
    'set fees to $5','increase planned sales by 10','close mail','send to Helen','set price to $4,00']){
    assert.notEqual(run('Halve tickets and '+rest),'',rest);
    assert.deepEqual(values(),[44,200,10,0]);
  }
  assert.equal(run("Don't double tickets"),undefined);
  assert.equal(run('Double tickets and tell me an unknown metric'),undefined);
  assert.equal(paints,1);
  assert.equal(run('Undo the last canvas change'),'');
  assert.deepEqual(values(),[40,100,10,0]);
  assert.equal(run('Set Price to $1,200, tickets to 10, and plan to Premium, then tell me net'),'Net $10,600.');
  assert.equal(run('Raise fees by 10% then lower fees by 2 percentage points'),'');
  assert.equal(values()[2],9);
  states[0].model.values[2]=8;
  assert.match(run('Undo the last canvas edit'),/no matching/);
  assert.equal(values()[2],8);
  const other={...panels[0],name:'Alternative',group:'other'};
  visible.push({p:other,...canvas.sessions([other])[0]});
  assert.match(run('Set price to $60'),/Which pane/);
  assert.match(run('What is net?'),/Which pane/);
  assert.equal(run('In the Alternative pane, set price to $60 and tell me the net'),'Net $5,400.');
  assert.equal(values()[0],1200);
  assert.equal(run('In Budget, tell me the net'),'Net $10,840.');
  assert.equal(run('On the alternative panel what is the net?'),'Net $5,400.');
  console.log('PASS atomic edits, linked controls, comparisons, current answers, unit validation, scoped selection and guarded undo');

  visible.pop();
  const preview=s=>canvas.adjust(s,visible,history,true);
  assert.equal(run('Tell me net, revenue and unsold'),'Net $10,840. Revenue $12,000. Unsold 490.');
  assert.equal(run('Set price to $15 and tell me net and an unknown output'),undefined);
  assert.equal(values()[0],1200);
  const interrupted=preview('Set price to $100');
  assert(interrupted.apply(.5));
  states[0].model.values[0]=80;
  assert.equal(interrupted.apply(1),false);
  assert.equal(values()[0],80);
  assert.equal(preview('Set price to $50 and send the invoice'),undefined);
  const demo=preview('Set price to $100');
  assert(demo.apply(1));assert(demo.restore());
  assert.equal(values()[0],80);
}
{
  const sections=v.prepare('Walk me thru this in two screens','Screen 1: Plan\nPick a date.\n\nScreen 2: Review\nCheck capacity.');
  assert.deepEqual(sections.panels.map(p=>p.title),['Plan','Review']);
  const prompt='Two linked panels. Revenue and break-even for 140 tickets at $35, $1,200 fixed costs and $8 per attendee.';
  const model=v.localPlan(prompt);
  const {panels}=v.prepare(prompt,JSON.stringify(model));
  const states=canvas.sessions(panels);
  const visible=panels.map((p,i)=>({p,...states[i]}));
  const request='Now use 120 tickets at $40 each. Update both workshop views and tell me the new net profit, margin and break-even ticket count. Keep it on screen only.';
  assert.equal(canvas.adjust(request,visible,{}),'Net profit $2,640. Margin 55%. Tickets needed 38.');
  for(const suffix of [' Send a report',' Save this',' Export the results',' Compare tax',' Do not make a chart',' Search the web']){
    assert.equal(v.localPlan(prompt+suffix),undefined);
  }
}
{
  let trials=0;
  for(let n=1;n<=4;n++)for(let k=1;k<=30;k++){
    const specs=Array.from({length:n},(_,i)=>({type:'canvas',name:'Plan '+i,group:'shared',
      inputs:[{id:'qty',label:'Quantity',value:1,min:0,max:100,step:1}],
      outputs:[{label:'Total '+i,expr:'qty*'+(i+1)}]}));
    const panels=v.restore({panels:specs}),states=canvas.sessions(panels);
    const visible=panels.map((p,i)=>({p,...states[i]})),history={};
    const plan=canvas.adjust('set quantity to '+(k*3),visible,history,true);
    assert.equal(plan.readings.length,n);
    assert.equal(history.last,undefined);
    for(const fraction of [0,.1,.3,.55,.78,1]){
      assert(plan.apply(fraction));
      assert(visible.every(c=>c.model.values[0]===Math.round(1+fraction*(k*3-1))));
    }
    assert.equal(canvas.adjust('Undo last canvas change',visible,history),'');
    assert(visible.every(c=>c.model.values[0]===1));
    trials++;
  }
  console.log('PASS',trials,'synchronized changes on 1–4 screens, user override, atomic undo and reversible demonstrations');
}

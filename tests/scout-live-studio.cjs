const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
const width={id:'width',label:'Width',min:10,max:60,value:20,unit:'cm'};
const height={id:'height',label:'Height',min:5,max:45,value:24,unit:'cm'};
const depth={id:'depth',label:'Depth',min:5,max:40,value:18,unit:'cm'};
const parts=[-1,1].flatMap(z=>[-1,1].flatMap(y=>[-1,1].map(x=>[x+'*width/2',y+'*height/2',z+'*depth/2'])));
const model={type:'canvas',name:'Packaging',title:'Adjustable carton',group:'carton',inputs:[width,height,depth],
  space:{radius:27,points:parts,faces:[[0,1,3,2],[4,5,7,6],[0,1,5,4],[2,3,7,6],[0,2,6,4],[1,3,7,5]],edges:parts.flatMap((_,i)=>[1,2,4].filter(k=>!(i&k)).map(k=>[i,i+k]))}};
const metrics={type:'canvas',name:'Materials',title:'Dimensions and stock',group:'carton',inputs:[depth,width,height],
  outputs:[{label:'Capacity',expr:'width*height*depth/1000',unit:'L'},
  {label:'Surface area',expr:'2*(width*height+height*depth+width*depth)/10000',unit:'m²'}],
  note:'Interior dimensions. Stock estimate excludes tabs, seams and waste.'};
const board={type:'board',name:'Plan',title:'Sample production',lanes:['Next','In progress','Ready'],
  items:[{title:'Order samples',detail:'Two recycled stocks'},{title:'Fit check',lane:2,detail:'Test with the insert'},{title:'Dimensions',lane:3,detail:'Measure the product'}]};
const cost={type:'canvas',name:'Costs',title:'Batch cost · illustrative',group:'carton',inputs:[width,height,depth,
  {id:'units',label:'Units',min:50,max:1000,value:250,step:10}],outputs:[{label:'Material cost',expr:'2*(width*height+height*depth+width*depth)*units/10000*3',unit:'USD'}],
  plot:{min:0,max:1000,xLabel:'Units',xInput:'units',yUnit:'USD',curves:[{label:'Stock',expr:'2*(width*height+height*depth+width*depth)*x/10000*3'}]}};
let calls=0;
const settings={queryModel:async(_,opts)=>{
  calls++;
  assert(JSON.parse(opts.body).instructions.includes('"type":"board"'));
  const text='Change the carton dimensions to compare capacity and material cost.\n\n\x60\x60\x60scout-views\n'+JSON.stringify([board,model,metrics,cost])+'\n\x60\x60\x60';
  return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
}};
test(async({page,call,type,pane,wait,shot})=>{
  page.setDefaultTimeout(25000);
  await page.setViewportSize({width:1490,height:1040});
  const ask=async q=>{console.log(q);await type(q);await wait();};
  const visible=async (...wanted)=>{
    await page.waitForFunction(names=>JSON.stringify([...document.querySelectorAll('#scout-voice iframe[data-scout-view]:not([hidden])')]
      .sort((a,b)=>a.dataset.slot-b.dataset.slot).map(f=>f.dataset.scoutView))===JSON.stringify(names),wanted.map(n=>typeof n==='number'?'Visual '+n:n));
  };
  const plan=pane('Visual 1'),shape=pane('Visual 2'),results=pane('Visual 3');
  await ask('Make an interactive planning board and adjustable 3D packaging model with costs in four screens');
  await visible(1,2,3,4);
  const edges=shape.locator('.spatial svg path');
  await edges.first().waitFor();assert.equal(await edges.count(),12);
  const before=await edges.first().getAttribute('d');
  await ask('Rotate the model left');
  assert.notEqual(await edges.first().getAttribute('d'),before);
  await ask('Double the width');
  await results.getByText('17.28',{exact:true}).waitFor();
  const number=()=>shape.getByLabel('Width',{exact:true}).inputValue();
  assert.equal(await number(),'40');
  await ask('Halve the width');
  assert.equal(await number(),'20');
  const tall=()=>shape.getByLabel('Height',{exact:true}).inputValue();
+  await ask('Double the width and halve the height');
  assert.deepEqual([await number(),await tall()],['40','12']);
  await ask('Set width to 42 cm and height to 300 cm');
  assert.deepEqual([await number(),await tall()],['40','12']);
  await ask('Set width to 20 cm and height to 24 cm and tell me the capacity');
  await call.getByText('Capacity 8.64 L.',{exact:true}).waitFor();
  assert.deepEqual([await number(),await tall()],['20','24']);
  await ask('What would the capacity be if we double the width and raise height by 25 percent?');
  await call.getByText('Capacity would be 21.6 L (currently 8.64 L).',{exact:true}).waitFor();
  assert.deepEqual([await number(),await tall()],['20','24']);
  await ask('What is the surface area now?');
  await call.getByText('Surface area 0.2544 m².',{exact:true}).waitFor();
  await results.getByLabel('Width',{exact:true}).fill('36');
  await results.getByLabel('Width',{exact:true}).press('Tab');
  assert.equal(await number(),'36');
  await plan.getByLabel('Add card to Next').click();
  await plan.getByLabel('Card title').fill('Review proof');
  await plan.getByLabel('Card details').fill('Confirm print placement');
  await plan.getByRole('button',{name:'Save',exact:true}).click();
  await ask('Move fit check to ready');
  assert.equal(await plan.getByLabel('Move Fit check').inputValue(),'2');
  await plan.getByText('Undo',{exact:true}).click();
  assert.equal(await plan.getByLabel('Move Fit check').inputValue(),'1');
  const event=page.waitForEvent('download');
  await plan.getByText('Download CSV').click();
  assert.match(require('node:fs').readFileSync(await (await event).path(),'utf8'),/"Review proof","Confirm print placement"/);
  await page.mouse.move(1,1);
  for(const theme of ['dark','light']){
    await page.evaluate(t=>synchronousTheme.set(t),theme);
    await page.waitForTimeout(900);
    await shot('studio-'+theme);
  }
  await ask('Save this canvas as carton');
  await ask('Double the depth');
  await ask('Get rid of the bottom right screen');await visible(1,2,3);
  await ask('Dismiss the top right');await visible(1,3);
  await ask('Keep only Materials');await visible(3);
  await ask('Clear all the screens');await visible();
  await ask('Restore previous layout');await visible(3);
  await ask('Add Calendar');await visible(3,'Calendar');
  await ask('Close everything except Materials');await visible(3);
  await ask('Reopen saved canvas carton');await visible(1,2,3,4);
  await plan.getByLabel('Edit Review proof').waitFor();
  assert.equal(await number(),'36');
  assert.equal(await shape.getByLabel('Depth',{exact:true}).inputValue(),'18');
  await ask('Close Costs and the first screen');await visible(2,3);
  await ask('Close both screens');await visible();
  await ask('Open a capacity planner');
  await plan.locator('.canvas-metrics').getByText('Available time').waitFor();
  await ask('Double the team size');
  await plan.locator('.canvas-metrics').getByText('320',{exact:true}).waitFor();
  await ask('Open a budget planner');
  await plan.locator('.canvas-metrics').getByText('Remaining budget').waitFor();
  await ask('Open a blank kanban board');
  await plan.getByLabel('Add card to To do').waitFor();
  await ask('Add a card called review samples to to do');
  await plan.getByLabel('Edit Review samples').waitFor();
  await ask('Add a budget planner');await visible(1,2);
  await shape.locator('.canvas-metrics').getByText('Remaining budget').waitFor();
  await plan.getByLabel('Edit Review samples').waitFor();
  await ask('Add a capacity planner');await visible(1,2,3);
  await ask('Add Calendar in split screen');await visible(1,2,3,'Calendar');
  await ask('Close all screens except the board and Budget');await visible(1,2);
  await ask('Get rid of both screens');await visible();
  await ask('Bring back the previous layout');await visible(1,2);
  await plan.getByLabel('Edit Review samples').waitFor();
  assert.equal(calls,1);
  console.log('PASS linked 3D, formulas, board moves, undo, download, named restoration, mixed layouts, closing and offline tools');
},null,settings).catch(e=>{console.error(e);process.exitCode=1;});

const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
const requests=[],spoke=[];
let reply,finished,stream=true;
const settings={queryModel:async(_,opts)=>{
  const body=JSON.parse(opts.body);
  const input=body.input.at(-1).content;
  const prompt=input.split('User request:\n').at(-1);
  requests.push({prompt,input,stream:body.stream,visual:body.instructions.includes('scout-views')});
  console.log('Request',prompt,body.stream,requests.at(-1).visual);
  const output=[{type:'message',content:[{type:'output_text',text:reply}]}];
  if(!stream || !body.stream)return Response.json({output});
  const split=reply.indexOf('[{');
  const send=(c,v)=>c.enqueue(new TextEncoder().encode('data: '+JSON.stringify(v)+'\n\n'));
  return new Response(new ReadableStream({start(c){
    send(c,{type:'response.output_text.delta',delta:reply.slice(0,split)});
    setTimeout(()=>{
      send(c,{type:'response.output_text.delta',delta:reply.slice(split)});
      finished=true;
      send(c,{type:'response.completed',response:{output}});
      c.close();
    },1400);
  }}),{headers:{'content-type':'text/event-stream'}});
}};
const panels=[
  {type:'series',name:'Bookings',title:'Sample · monthly bookings',columns:['Month','Online','Retail','Partners'],unit:'units',
    rows:[[1,18,20,9],[2,32,25,19],[3,28,30,25],[4,48,37,27],[5,56,41,33],[6,65,52,40]]},
  {type:'values',source:1,name:'Details',title:'Selected month'},
  {type:'model',name:'Geometry',title:'Square pyramid',vertices:[[-1,-1,-1,'A'],[1,-1,-1,'B'],[1,-1,1,'C'],[-1,-1,1,'D'],[0,1,0,'Apex']],edges:[[0,1],[1,2],[2,3],[3,0],[4,0],[4,1],[4,2],[4,3]]},
  {type:'map',name:'Route',title:'Sample waypoints',vertices:[[40.71,-74.01,'New York'],[51.51,-0.13,'London'],[48.85,2.35,'Paris']],edges:[[0,1],[1,2]]}
];
const body=(speech,panels)=>speech+'\n\n\x60\x60\x60scout-views\n'+JSON.stringify(panels)+'\n\x60\x60\x60';
test(async({page,call,type,pane,wait,shot})=>{
  const view=i=>pane('Visual '+i),visible=()=>call.locator('iframe[data-scout-view]:visible').evaluateAll(fs=>fs.map(f=>f.dataset.scoutView));
  await page.setViewportSize({width:1440,height:990});
  await page.route('**/api/scout-voice',route=>{
    const data=route.request().postDataJSON();
    if(data.speak)spoke.push({text:data.speak,early:!finished});
    return route.fallback();
  });
  const lead='These sample channels grow at different rates.';
  reply=body(lead,panels);
  await type('Show me an interactive comparison with a 3D model and globe in four panels');
  await view(4).locator('.waypoints').waitFor();
  await view(4).locator('[data-coastlines=ready]').waitFor({timeout:5000});
  await wait();
  console.log('Speech',spoke);
  assert(requests[0].visual && requests[0].stream);
  assert.deepEqual(spoke.filter(s=>s.text===lead),[{text:lead,early:true}]);
  assert(spoke.every(s=>!s.text.includes('scout-views')));
  await type('Repeat that');
  await page.waitForTimeout(600);
  assert.equal(spoke.filter(s=>s.text===lead).length,1);
  assert.equal(requests.length,1);
  console.log('PASS repeat uses the buffered voice answer without another synthesis or model turn');
  assert.equal(await view(1).locator('.series-key span').count(),3);
  assert.equal(await view(2).locator('.reading').innerText(),'Month · 4');
  await view(1).getByRole('slider').press('End');
  assert.equal(await view(2).locator('.reading').innerText(),'Month · 6');
  await view(2).getByRole('slider').press('Home');
  assert.equal(await view(1).getByRole('slider').getAttribute('aria-valuenow'),'0');
  const shape=view(3).locator('.spatial svg path').first();
  const before=await shape.getAttribute('d');
  await view(3).getByRole('button',{name:'Rotate left'}).click();
  assert.notEqual(await shape.getAttribute('d'),before);
  await view(3).getByRole('button',{name:'Reset view'}).click();
  assert.equal(await shape.getAttribute('d'),before);
  await view(4).getByRole('button',{name:'Paris'}).click();
  assert.equal(await view(4).locator('.spatial svg text').filter({hasText:'Paris'}).getAttribute('x'),'320');
  await type('Rotate the model right');
  assert.notEqual(await shape.getAttribute('d'),before);
  await type('Reset the model');
  assert.equal(await shape.getAttribute('d'),before);
  await type('Center the globe on New York');
  assert.equal(await view(4).locator('.spatial svg text').filter({hasText:'New York'}).getAttribute('x'),'320');
  await type('Highlight 5 on the chart');
  await view(2).locator('.reading').filter({hasText:'Month · 5'}).waitFor({timeout:4000});
  assert.equal(requests.length,1);
  for(const theme of ['dark','light']){
    await page.evaluate(t=>synchronousTheme.set(t),theme);
    await page.waitForTimeout(650);
    const geometry=await call.locator('iframe[data-scout-view]:visible').evaluateAll(fs=>fs.map(f=>{
      const b=f.contentDocument.querySelector('.scout-visual');
      return [b.scrollWidth-b.clientWidth,b.scrollHeight-b.clientHeight];
    }));
    assert(geometry.length===4 && geometry.every(([w,h])=>w<=1 && h<=1),JSON.stringify(geometry));
    await shot('connected-'+theme);
  }
  console.log('PASS streamed speech once, two-way selection, voice, rotation, globe, both themes');
  stream=false;
  await type('Remove the Route view');
  await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.liveCount==='3');
  await type('Bring back Route');
  await view(4).locator('.waypoints').waitFor({state:'visible',timeout:5000});
  reply=body('Here is the simulation.',[{type:'fall',height:44.1}]);
  await type('Now explain free fall in four panels');
  await view(4).locator('[data-height]').waitFor();
  await wait();
  assert(requests.at(-1).input.includes('visibleVisuals') && /5,56,41,33/.test(requests.at(-1).input));
  await type('Pause at 2 seconds');
  assert.equal(Number(await view(4).locator('[data-height]').innerText()),24.5);
  await type('Bring back the previous visual');
  await view(4).locator('.waypoints').waitFor({timeout:5000});
  await type('Close all views');
  await page.waitForFunction(()=>!document.querySelector('#scout-voice iframe[data-scout-view]:not([hidden])'));
  await type('Reopen the last lesson');
  await view(4).locator('[data-height]').waitFor({timeout:20000});
  assert.equal(requests.length,2);
  assert.equal((await visible()).length,4);
  assert.equal(await page.evaluate(()=>assistantConversation().content.filter(m=>m.visualPlan).length),2);
  console.log('PASS restored named pane, persisted validated plans, previous result, time and selection context');
  await type('Create an orange illustration of a mountain sunrise');
  const image=view(1).locator('img.call-media');
  await image.waitFor({timeout:8000});
  await image.evaluate(n=>n.decode());
  assert.equal(await image.evaluate(n=>n.naturalWidth),1280);
  assert.equal((await visible()).length,1);
  await wait();
  await type('Make a 1 second green video of mountains');
  await view(1).locator('video.call-media').waitFor({timeout:15000});
  await wait();
  assert.equal(await view(1).locator('video').evaluate(n=>n.controls && !n.autoplay && n.src.startsWith('blob:')),true);
  assert.equal(requests.length,2);
  console.log('PASS generated image and video in a live pane without navigation or remote assets');
},null,settings).catch(e=>{console.error(e);process.exitCode=1});

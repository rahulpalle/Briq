const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
const prompts=[];
let answer;
const settings={queryModel:async(_,opts)=>{
  const body=JSON.parse(opts.body);
  const question=body.input.at(-1).content.split('User request:\n').at(-1);
  prompts.push({question,visual:body.instructions.includes('scout-views'),tools:body.tools?.map(t=>t.name)});
  console.log('Request',question,prompts.at(-1).visual);
  return Response.json({output:[{type:'message',content:[{type:'output_text',text:answer}]}]});
}};
test(async({page,call,type,pane,wait,shot})=>{
  await page.setViewportSize({width:1440,height:990});
  const view=i=>pane('Visual '+i);
  const visible=()=>call.locator('iframe[data-scout-view]:visible').evaluateAll(fs=>fs.map(f=>f.dataset.scoutView));
  let utterance;
  const spoken=[];
  await page.route('**/api/scout-voice',route=>{
    const payload=route.request().postDataJSON();
    if(payload.audio)return route.fulfill({json:{text:utterance}});
    if(payload.speak)spoken.push(payload.speak);
    return route.fallback();
  });
  const send=async(prompt,panels,count=panels.length,speech='Here’s how it works.',microphone=false)=>{
    answer=typeof panels==='string'?panels:speech+'\n\n```scout-views\n'+JSON.stringify(panels)+'\n```';
    if(microphone){
      await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.state==='Listening');
      utterance=prompt;
      await page.evaluate(()=>{clip('start');clip('end');});
    }else await type(prompt);
    await wait();
    await page.waitForFunction(n=>{
      const reply=assistantConversation()?.content.at(-1);
      const panes=[...document.querySelectorAll('#scout-voice iframe[data-scout-view^="Visual "]:not([hidden])')];
      return reply?.role==='assistant' && panes.length===n && panes.every(f=>f.contentDocument.querySelector('.scout-visual')?.dataset.reply===reply.id);
    },count,{timeout:14200});
    assert.equal(prompts.at(-1).visual,true);
    assert(!prompts.at(-1).tools?.includes('write_file'));
    assert(!/scout-views/.test(await page.evaluate(()=>assistantConversation().content.at(-1).text)));
    await page.waitForTimeout(550);
  };
  const capture=async(name,n)=>{
    for(const theme of ['dark','light']){
      await page.evaluate(t=>synchronousTheme.set(t),theme);
      await page.waitForFunction(t=>[...document.querySelectorAll('#scout-voice iframe[data-scout-view]:not([hidden])')].every(f=>f.contentDocument.documentElement.dataset.theme===t),theme);
      await page.waitForTimeout(400);
      const geometry=await call.locator('iframe[data-scout-view^="Visual "]:visible').evaluateAll(frames=>frames.map(f=>{
        const body=f.contentDocument.querySelector('.scout-visual');
        return [body.clientWidth,body.scrollWidth,body.clientHeight,body.scrollHeight];
      }));
      assert.equal(geometry.length,n);
      assert(geometry.every(([w,sw,h,sh])=>w>0 && h>0 && sw<=w+1 && sh<=h+1),JSON.stringify(geometry));
      await shot(name+'-'+theme);
    }
  };
  const fall=[{type:'fall',height:44.1,time:2,gravity:9.8}];
  await send('Show me how free fall works from 44.1 meters with a graph, equations and a worked example',fall,4,
    'After two seconds, the ball has fallen 19.6 meters. It’s still 24.5 meters above the ground.');
  await page.waitForTimeout(700);
  await capture('lesson',4);
  assert.equal(await view(4).locator('[data-height]').innerText(),'24.5');
  const timelineControl=view(1).getByRole('slider');
  assert.equal(Number(await timelineControl.getAttribute('max')),3);
  await timelineControl.fill('1');
  assert.equal(await view(4).locator('[data-height]').innerText(),'39.2');
  assert.equal(await view(3).getByRole('slider').getAttribute('aria-valuenow'),'1');
  await view(1).getByRole('button',{name:'Restart simulation'}).click();
  assert.equal(await view(4).locator('[data-height]').innerText(),'44.1');
  await view(1).getByRole('button',{name:'Play simulation'}).click();
  await page.waitForTimeout(260);
  await view(1).getByRole('button',{name:'Pause simulation'}).click();
  assert(Number(await view(4).locator('[data-height]').innerText())<44.1);
  await view(3).getByRole('slider').press('End');
  assert.equal(await view(4).locator('[data-height]').innerText(),'0');
  console.log('PASS linked simulation in both themes');
  await view(3).getByTitle('Expand file to fullscreen',{exact:true}).click();
  assert.deepEqual(await visible(),['Visual 3']);
  await view(3).getByTitle('Restore file layout',{exact:true}).click();
  assert.equal((await visible()).length,4);
  await type('Remove Equations');
  await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.liveCount==='3');
  assert.deepEqual(await visible(),['Visual 1','Visual 3','Visual 4']);
  await send('What if we used a 78.4 meter drop instead? Show it in two screens.',[{...fall[0],height:78.4}],2);
  assert.match(await view(1).locator('[data-reading]').textContent(),/58.8 m/);
  await send('Explain it with just one screen',fall,1);
  const water={type:'diagram',name:'Water cycle',title:'A closed loop',shapes:[
    ['box',10,164,155,66],['box',246,22,155,66],['box',472,164,155,66],
    ['arrow',115,150,225,62],['arrow',420,62,530,150],['arrow',450,197,185,197],
    ['text',88,197,'Evaporation'],['text',323,55,'Condensation'],['text',550,197,'Precipitation'],['text',317,173,'Collection']]};
  const flow={type:'flow',name:'Process',title:'How water moves',rows:[['Heat','Sunlight warms the surface.'],['Rise','Water evaporates and rises.'],['Cool','Water condenses into droplets.'],['Fall','Larger droplets fall as rain.']]};
  const steps={type:'steps',name:'Try it',title:'A simple experiment',rows:[['Fill','Pour cold water into a glass.'],['Observe','Watch the outside for droplets.'],['Explain','Water vapor in the air cooled against the glass.']]};
  await send('Walk me through the water cycle visually', [water,flow,steps],3,'Watch how water evaporates, forms clouds and returns as rain.');
  assert.equal(await view(1).locator('.sketch line').count(),3);
  await capture('water-cycle',3);
  const plot={type:'plot',name:'Parabola',title:'Graph of y = x²',x:'x',y:'y',points:[...Array.from({length:61},(_,i)=>[(i-30)/10,(i-30)**2/100])]};
  const eq={type:'equations',name:'Equation',title:'Squaring',rows:[['Quadratic','y = x²'],['At −2','(−2) × (−2) = 4']]};
  await send('Now teach me about quadratics in two panels',[plot,eq],2,'The graph is symmetric. Both negative two and positive two give you four.');
  await capture('quadratic',2);
  await view(1).getByRole('slider').press('Home');
  assert.equal(await view(1).getByRole('slider').getAttribute('aria-valuenow'),'0');
  const timeline={type:'timeline',name:'Timeline',title:'A product launch',rows:[['Monday','Collect feedback'],['Tuesday','Review the prototype'],['Friday','Publish the release notes']]};
  await send('Map out a hypothetical product launch visually in a single view',[timeline],1,'Start by collecting feedback on Monday and leave time for revisions before Friday.');
  await capture('timeline',1);
  const motion={type:'diagram',name:'Delivery',title:'Packet moving between nodes',duration:4,
    shapes:[['line',100,130,540,130],['box',28,101,120,58],['box',492,101,120,58],
      ['text',88,130,'Client'],['text',552,130,'Server'],['circle',165,130,12]],
    motions:[{shape:5,offsets:[[0,0],[155,0],[310,0]]}]};
  await send('Animate how a packet travels from the client to a server',[motion],1,'The packet travels along the link.',true);
  assert.equal(Number(await view(1).getByRole('slider').getAttribute('max')),4);
  await view(1).getByRole('slider').fill('2');
  assert.equal(await view(1).locator('.sketch circle').getAttribute('transform'),'translate(155 0)');
  await shot('motion');
  console.log('PASS simulated microphone transcript and general-purpose animated diagram');
  await page.evaluate(()=>synchronousTheme.set('dark'));
  const bars={type:'bar',name:'Net change',title:'Example units sold',rows:[['March',-3],['April',6],['May',12]]};
  const compare={type:'compare',name:'Channels',title:'Trade-offs',rows:[['Retail','Physical presence, higher overhead'],['Online','Wider reach, shipping costs']]};
  const detail={type:'text',name:'Context',title:'Illustration',text:'## Spring sales\nThese numbers are hypothetical.\n\n- Inventory changed in March.\n- Sales rose in May.'};
  await send('Show me a visual breakdown of a sample retail launch using 4 panels',[bars,compare,timeline,detail]);
  assert.equal(await view(1).locator('.bar').count(),3);
  await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.state==='Listening');
  await shot('retail');
  await call.locator('.voice-options').click();
  await call.getByRole('button',{name:'Manage views'}).click();
  await call.getByRole('button',{name:'Remove Channels',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.liveCount==='3',null,{timeout:5000});
  assert.equal((await visible()).length,3);
  await type('Add Calendar in split screen');
  await pane('Calendar').locator('body.scout-pane').waitFor();
  await send('Explícame con un diagrama cómo se forma la lluvia',[{...water,name:'Ciclo del agua'}]);
  assert((await visible()).includes('Calendar'));
  assert.equal(await view(1).locator('.pane-name').first().textContent(),'Ciclo del agua');
  await send('Help me understand supply and demand','## Demand\nDemand can rise as prices fall.\n\n## Supply\nSupply can rise as prices rise.',2);
  assert((await visible()).includes('Calendar'));
  await send('Show me a diagram of a tree','Trees have branches.\n\n```scout-views\n{broken',1);
  assert.equal(await view(1).locator('.scout-visual').innerText(),'Trees have branches.');
  await type('Close all views');
  await call.locator('iframe[data-scout-view]:visible').first().waitFor({state:'detached'});
  await send('Can you illustrate how this works?', [water,flow,steps,detail]);
  await call.locator('.voice-options').click();
  await call.locator('#voice-views').getByRole('button',{name:'Miniplayer',exact:true}).click();
  await page.waitForTimeout(500);
  const before=await call.boundingBox();
  await shot('mini-4');
  assert.equal((await visible()).length,4);
  await send('Can you make it simpler?', [flow]);
  const after=await call.boundingBox();
  assert.equal(after.width,before.width);assert.equal(after.height,before.height);
  await shot('mini-1');
  await call.locator('.voice-options').click();
  await call.locator('#voice-views').getByRole('button',{name:'Window',exact:true}).click();
  await type('Show Docs, Charts, Sheets and Notes');
  await page.waitForFunction(()=>document.querySelectorAll('#scout-voice iframe[data-scout-view]:not([hidden])').length===4);
  const appNames=await visible();
  assert.equal(appNames.length,4);
  answer='This is a parabola.\n\n```scout-views\n'+JSON.stringify([plot,eq])+'\n```';
  await type('Teach me the shape of a quadratic');
  await page.waitForFunction(()=>assistantConversation().content.at(-1).text.startsWith('This is a parabola.'));
  await wait();
  assert.deepEqual(await visible(),appNames);
  await call.locator('.voice-options').click();
  await call.getByRole('button',{name:'Manage views'}).click();
  await call.getByRole('button',{name:'Replace a view with Parabola'}).click();
  await call.getByRole('button',{name:'Replace Docs'}).click();
  await view(1).getByRole('slider').waitFor();
  assert.equal((await visible()).length,4);
  assert(spoken.length>3 && spoken.every(s=>!s.includes('scout-views')));
  console.log('PASS full app grid retained and deferred graph restored from Manage views');
  console.log('PASS 1–4 panels, subjects, changing content and removing by name, expansion, app coexistence, fallback and miniplayer');
},null,settings).catch(e=>{console.error(e);process.exitCode=1});

const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
const controls=[{id:'qty',label:'Tickets',min:20,max:300,value:140,step:5},{id:'price',label:'Price',unit:'$',min:5,max:75,value:35}];
const demand={type:'canvas',name:'Revenue',title:'Workshop ticket sales · illustrative',inputs:controls,group:'event',
  outputs:[{label:'Ticket sales',id:'sales',expr:'qty*price',unit:'USD'},{label:'After costs',expr:'sales-1200-qty*8',unit:'USD'}],
  plot:{min:0,max:300,xLabel:'Tickets sold',curves:[{label:'Revenue',expr:'price*x'},{label:'Costs',expr:'1200+x*8'}]}};
const margin={type:'canvas',name:'Break-even',title:'Cost coverage',inputs:controls,group:'event',
  outputs:[{label:'Tickets needed',expr:'if(gt(price,8),ceil(1200/(price-8)),0)'},{label:'Margin',expr:'(1-(1200+qty*8)/(qty*price))*100',unit:'%'}],
  note:'Illustration with $1,200 fixed costs and $8 per attendee.'};
const site={type:'prototype',name:'Preview',title:'Event page',pages:[
  {label:'Overview',title:'Field Notes',body:'A hands-on workshop in observational drawing.',items:[['Location','Juniper Studio'],['Materials','Supplies included']],actions:[['View sessions',2]]},
  {label:'Sessions',title:'Studio sessions',body:'Choose a morning or an afternoon session.',actions:[['Return',1]]}]};
const lab={type:'lab',name:'Code',title:'Check the ticket model',entry:'net',source:'function net(tickets, price) {\n  const costs = 1200 + tickets * 8;\n  return tickets * price - costs;\n}',
  tests:[{args:[140,35],expected:2580},{args:[100,20],expected:0}]};
const film={type:'film',name:'Video',title:'Light and shadow',scenes:[{title:'Locate the highlight',caption:'Look for the brightest spot on the sphere, facing the light source.',seconds:3,illustration:'light'},
  {title:'Draw the cast shadow',caption:'Shade the ground on the side opposite the light. Start darkest where the sphere touches the ground.',seconds:2,illustration:'shadow'}]};
const motion={type:'canvas',name:'Motion',title:'A swinging pendulum',inputs:[{id:'time',label:'Time',value:2,min:0,max:10,step:.1}],
  outputs:[{id:'angle',label:'Angle',expr:'0.7*cos(2*time)',unit:'radians'}],
  scene:[['line',180,25,460,25,0],['line',320,25,'320+180*sin(angle)','25+180*cos(angle)',0],
    ['dot','320+180*sin(angle)','25+180*cos(angle)',21,1]]};
let panels=[],requests=[];
const settings={queryModel:async(_,opts)=>{
  const body=JSON.parse(opts.body);
  requests.push(body.input.at(-1).content);
  assert(body.instructions.includes('"type":"canvas"'));
  const text='Here is an interactive example.\n\n\x60\x60\x60scout-views\n'+JSON.stringify(panels)+'\n\x60\x60\x60';
  return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
}};
test(async({page,call,type,pane,wait,shot,proof})=>{
  page.setDefaultTimeout(18000);
  const view=i=>pane('Visual '+i);
  const first=view(1),second=view(2),third=view(3),fourth=view(4);
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:1490,height:1040});
  const ask=async(text,next)=>{
    panels=next;
    console.log(text);
    await type(text);
    await page.waitForFunction(count=>[...document.querySelectorAll('#scout-voice iframe[data-scout-view]:not([hidden])')].filter(f=>f.contentDocument.querySelector('.canvas-body')).length===count,next.length);
    await wait();
  };
  const layouts=async count=>{
    if(process.env.SCOUT_FAST)return;
    for(const mode of ['Fullscreen','Window','Miniplayer','Fullscreen']){
      if(await call.getAttribute('data-view')!==mode){
        await call.locator('.voice-options').click();
        await call.locator('#voice-views').getByRole('button',{name:mode,exact:true}).click();
        await page.waitForFunction(mode=>document.querySelector('#scout-voice').dataset.view===mode,mode);
        if(mode==='Fullscreen'){await page.waitForTimeout(400);continue;}
      }
      await page.waitForTimeout(360);
      for(const theme of ['light','dark']){
        await page.evaluate(t=>synchronousTheme.set(t),theme);
        await page.waitForTimeout(225);
        if(mode==='Miniplayer'){
          const {width,height}=await call.boundingBox();assert.deepEqual([width,height],[360,228]);
          assert(!await call.locator('.voice-glow').isVisible());
        }else{
          const clearance=await call.evaluate(d=>{
            const b=d.querySelector('.voice-glow').getBoundingClientRect();
            return b.top-b.height*.12-d.querySelector('.scout-live').getBoundingClientRect().bottom;
          });
          assert(clearance>=10,JSON.stringify({theme,mode,count,clearance}));
        }
        const stats=await call.locator('iframe[data-scout-view]:visible').evaluateAll(frames=>frames.map(f=>{
          const d=f.contentDocument,h=d.querySelector('.pane-head'),b=d.querySelector('.scout-visual');
          return [d.documentElement.dataset.theme,!!b,Math.round(h.getBoundingClientRect().width-f.contentWindow.innerWidth),
            b.scrollWidth-b.clientWidth,Math.round(b.getBoundingClientRect().height),b.scrollHeight-b.clientHeight];
        }));
        assert.equal(stats.length,count);
        const fit=stats.every(([t,vis,w,o,h,vertical])=>t===theme && vis && Math.abs(w)<=1 && o<=1 && h>0 && vertical<=1);
        if(!fit)await shot('debug-layout');
        assert(fit,JSON.stringify({mode,stats}));
        await shot('canvas-'+count+'-'+mode.toLowerCase()+'-'+theme);
      }
    }
    console.log('PASS',count,'panes in both themes, three modes, full strip width, no horizontal or vertical overflow');
  };
  if(!process.env.SCOUT_MEDIA_ONLY){
    await ask('Build an interactive calculator for a workshop in one screen',[demand]);
    await first.getByText('2,580').waitFor();
    const graph=first.getByRole('slider',{name:'Tickets sold',exact:true});
    await graph.press('Home');
    assert.equal(await graph.getAttribute('aria-valuetext'),'Tickets sold 0, Revenue 0 USD, Costs 1,200 USD');
    await graph.press('End');
    assert.match(await graph.getAttribute('aria-valuetext'),/Revenue 10,500/);
    await graph.press('Tab');
    await first.getByLabel('Tickets',{exact:true}).evaluate(el=>el.blur());
    assert.equal(await first.locator('.plot-value').textContent(),'$4,900');
    await layouts(1);
    await ask('Compare costs with two linked calculators in two screens',[demand,margin]);
    await second.getByText('45',{exact:true}).waitFor();
    assert.equal(await second.locator('.canvas-goal span').innerText(),'95 above break-even');
    await second.locator('.scenario-list button').first().click();
    assert.equal(await second.getByLabel('Price',{exact:true}).inputValue(),'25');
    assert.equal(await first.locator('.plot-value').textContent(),'$3,500');
    await first.getByLabel('Adjust linked inputs').click();
    await first.getByLabel('Price',{exact:true}).fill('8');
    await first.getByLabel('Price',{exact:true}).press('Tab');
    await second.getByText('No break-even at this price').waitFor();
    assert(!await second.locator('.goal-track').isVisible());
    await first.getByLabel('Reset',{exact:true}).click();
    await first.getByLabel('Adjust linked inputs').click();
    assert.equal(await second.getByLabel('Price',{exact:true}).inputValue(),'35');
    await type('Set price to 48');
    await second.getByText('30',{exact:true}).waitFor();
    await first.getByText('4,400',{exact:true}).waitFor();
    await second.getByLabel('Price',{exact:true}).fill('28');
    await second.getByLabel('Price',{exact:true}).press('Tab');
    await first.getByText('1,600',{exact:true}).waitFor();
    await type('What if we reduce the price by 25 percent?');
    await second.getByText('93',{exact:true}).waitFor();
    await first.getByText('620',{exact:true}).waitFor();
    await type('Set price to $28');
    await first.getByText('1,600',{exact:true}).waitFor();
    await type('Set price to $40 and tickets to 120 and tell me the margin');
    await call.getByText('Margin 55%.',{exact:true}).waitFor();
    await first.getByText('2,640',{exact:true}).waitFor();
    await type('Undo the last canvas change');
    await first.getByText('1,600',{exact:true}).waitFor();
    assert.equal(requests.length,2);
    assert.equal(await call.locator('.voice-caption').textContent(),'Tickets needed 60 · Margin 40.82%');
    assert.equal(await first.locator('.plot-value').textContent(),'$3,920');
    await second.locator('body').evaluate(n=>n.ownerDocument.activeElement?.blur());
    console.log('PASS live calculator caption, price comparisons, threshold unavailable, linked reset and accurate point label');
    await page.mouse.move(1,1);
    await layouts(2);
    console.log('PASS shared sliders, local command and editing update siblings without extra model calls');
    await ask('Prototype the event website beside the calculators in three screens',[demand,margin,site]);
    assert(requests.at(-1).replaceAll('\\','').includes('"price":28'));
    assert(requests.at(-1).replaceAll('\\','').includes('"display":"40.82%"'));
    await third.getByRole('button',{name:'View sessions',exact:true}).click();
    await third.getByText('Studio sessions').waitFor();
    await third.getByText('Edit copy').click();
    await third.getByLabel('Heading').fill('Drawing sessions');
    await third.getByText('Done',{exact:true}).click();
    await third.getByText('Drawing sessions').waitFor();
    await third.getByText('Return',{exact:true}).click();
    await layouts(3);
    await ask('Add a code lab to the example in four screens',[demand,margin,site,lab]);
    await fourth.getByText('Run tests').click();
    await fourth.getByText('2 of 2 passed').waitFor();
    await layouts(4);
    if(proof && !process.env.SCOUT_FAST){
      await page.emulateMedia({reducedMotion:'no-preference'});
      const original=await page.evaluateHandle(()=>AnalyserNode.prototype.getFloatTimeDomainData);
      await page.evaluate(()=>{AnalyserNode.prototype.getFloatTimeDomainData=data=>data.fill(.25);});
      for(const theme of ['dark','light']){
        await page.evaluate(t=>synchronousTheme.set(t),theme);
        await page.waitForTimeout(400);
        await page.waitForFunction(()=>{
          const glow=document.querySelector('#scout-voice .voice-glow');
          const peak=glow.children[1].getBoundingClientRect();
          return peak.height>glow.getBoundingClientRect().height*1.22 &&
            peak.top>document.querySelector('#scout-voice .scout-live').getBoundingClientRect().bottom+10;
        });
        await shot('peak-four-'+theme);
      }
      await page.evaluate(original=>{AnalyserNode.prototype.getFloatTimeDomainData=original;},original);
      await original.dispose();
      await page.evaluate(()=>synchronousTheme.set('dark'));
      await page.emulateMedia({reducedMotion:'reduce'});
    }
    const switchMode=async mode=>{
      await call.locator('.voice-options').click();
      await call.locator('#voice-views').getByRole('button',{name:mode,exact:true}).click();
      await page.locator('#scout-voice[data-view="'+mode+'"]').waitFor();
      await page.waitForTimeout(350);
    };
    const cards=page.locator('#assistant-thread .scout-canvas-receipt');
    const review=page.locator('dialog.scout-canvas-review[open]');
    await switchMode('Miniplayer');
    await cards.last().waitFor();
    assert.equal(await cards.count(),4);
    const replies=await page.evaluate(()=>assistantConversation().content.filter(m=>m.visualPlan).map(m=>m.text));
    assert.equal(replies.length,4);
    for(const body of [...replies,await page.locator('#assistant-thread').innerText()]){
      assert.doesNotMatch(body,/qty\*price|ceil\(|if\(gt|example tests\. Run|scout-views|Tickets =/);
    }
    for(const theme of ['light','dark']){
      await page.evaluate(t=>synchronousTheme.set(t),theme);
      await page.waitForTimeout(240);
      await shot('chat-'+theme);
    }
    await cards.last().click();
    await page.locator('#scout-voice[data-view="Window"]').waitFor();
    await fourth.getByText('2 of 2 passed').waitFor();
    await switchMode('Miniplayer');
    await cards.nth(1).click();
    const saved=i=>review.locator('iframe').nth(i).contentFrame();
    await saved(0).getByText('2,580').waitFor();
    await saved(1).getByLabel('Price',{exact:true}).fill('48');
    await saved(1).getByLabel('Price',{exact:true}).press('Tab');
    await saved(0).getByText('4,400',{exact:true}).waitFor();
    await shot('reopened');
    await saved(0).getByLabel('Expand file to fullscreen').click();
    assert.equal(await review.locator('iframe:visible').count(),1);
    await page.keyboard.press('Escape');
    assert.equal(await review.locator('iframe:visible').count(),2);
    await review.getByLabel('Close canvas').click();
    await review.waitFor({state:'detached'});
    await switchMode('Fullscreen');
    await first.getByText('2,580').waitFor();
    assert.equal(requests.length,4);
    console.log('PASS concise chat and saved answers, live reopening, isolated review, linked controls and expansion without a model turn');

    const editor=fourth.getByLabel('JavaScript source');
    await editor.fill('function net(){return typeof document === "undefined" && typeof fetch === "undefined" ? 0 : 1}');
    await type('Run the tests');
    await fourth.getByText('1 of 2 passed').waitFor();
    assert(await fourth.getByText(/Expected 2580/).count());
    console.log('PASS navigable prototype, copy edit, isolated JS, failing and passing tests');
    await ask('Simulate a pendulum using an interactive canvas',[motion]);
    await first.getByText('Play',{exact:true}).click();
    await page.waitForTimeout(410);
    await first.getByText('Pause',{exact:true}).click();
    assert(Number(await first.getByLabel('Time',{exact:true}).inputValue())>2);
    await first.getByLabel('Time',{exact:true}).fill('3');
    await first.getByLabel('Time',{exact:true}).press('Tab');
    await first.getByLabel('Time slider').evaluate(n=>n.blur());
    await first.getByText('38.5°').waitFor();
    assert.match(await call.locator('.voice-caption').textContent(),/0.6721 radians/);
    await page.mouse.move(0,0);
    await shot('motion');
    await type('Plot y = 2x^3 - 4*x from -3 to 3');
    await first.locator('summary').click();
    await first.getByText('Derivative · 6x^2 − 4').waitFor();
    const formula=first.getByLabel('f formula');
    await formula.fill('sin(x)+x');await formula.press('Tab');
    await formula.fill('window.open()');await formula.press('Tab');
    await first.getByText(/Check the formula/).waitFor();
    assert.equal(await formula.inputValue(),'sin(x)+x');
    await type('Open a CSV explorer');
    await first.getByLabel('Local CSV').setInputFiles({name:'example.csv',mimeType:'text/csv',
      buffer:Buffer.from('Group,Value\n'+Array.from({length:100000},(_,i)=>(i%2?'Morning':'Evening')+',2').join('\n'))});
    await first.getByText(/100,000 records/).waitFor();
    await first.getByLabel('Calculate').selectOption({label:'Sum'});
    await first.locator('strong').first().filter({hasText:'100,000'}).waitFor();
    assert.equal(requests.length,5);
    await shot('explorer');
    console.log('PASS animated controls, symbolic polynomial derivative, invalid formula rejection, 100,000 local rows');
  }
  await ask('Build a narrated video storyboard on sketching',[film]);
  await first.locator('.canvas-film').waitFor();
  await first.getByLabel('Preview scene').press('End');
  await page.mouse.move(0,0);
  await first.getByLabel('Preview scene').evaluate(el=>el.blur());
  for(const theme of ['light','dark']){
    await page.evaluate(t=>synchronousTheme.set(t),theme);await page.waitForTimeout(200);
    await shot('light-study-'+theme);
  }
  await first.getByRole('button',{name:/Draw the cast shadow/}).click();
  assert.equal(await first.getByLabel('Scene heading').inputValue(),'Draw the cast shadow');
  await page.mouse.move(0,0);await shot('shadow');
  await first.getByLabel('Scene',{exact:true}).selectOption('0');
  await first.getByLabel('Subtitle',{exact:true}).fill('Find a highlight in your sketch.');
  await first.getByText(/Narrate ·/).click();
  await first.getByText('Render video').click();
  await first.getByText(/Ready · 720p · Narrated/).waitFor();
  const media=first.locator('.canvas-film video');
  await media.evaluate(async n=>{await n.play();n.pause();});
  assert.equal(await media.evaluate(n=>n.videoWidth),1280);
  await first.getByRole('button',{name:/Draw the cast shadow/}).click();
  assert(!await media.isVisible());
  await first.getByText('Watch export').click();
  assert(await media.isVisible());
  const [d]=await Promise.all([page.waitForEvent('download'),first.getByText('Download',{exact:true}).click()]);
  await first.getByLabel('Scene',{exact:true}).selectOption('1');
  await first.locator('input[type=file]').setInputFiles(await d.path());
  await first.getByText(/Muted local clip/).waitFor();
  await first.getByLabel('Clip start in seconds').fill('0.2');
  await first.getByLabel('Clip start in seconds').press('Tab');
  await first.getByText(/Narrate ·/).click();
  await first.getByText('Render video').click();
  await first.getByText(/Ready · 720p · Silent/).waitFor();
  await media.evaluate(async n=>{await n.play();n.pause();});
  await shot('movie');
  const diagram={type:'film',name:'Storyboard',title:'Water cycle',scenes:[{
    title:'From the ocean to the clouds',caption:'Water evaporates, cools and condenses into cloud droplets.',seconds:3,
    shapes:[['box',14,80,146,82],['text',87,121,'Ocean'],['arrow',166,121,239,121],['text',201,94,'Heat'],
      ['box',246,80,146,82],['text',319,121,'Water vapor'],['arrow',399,121,472,121],['text',435,94,'Cooling'],
      ['box',479,80,146,82],['text',552,121,'Droplets']]}]};
  await ask('Make a video storyboard for a science class about the water cycle',[diagram]);
  await first.getByLabel('Scene heading').evaluate(n=>n.value);
  await page.waitForFunction(()=>document.querySelector('#scout-voice iframe[data-scout-view="Visual 1"]').contentDocument
    .querySelector('[aria-label="Scene heading"]')?.value==='From the ocean to the clouds');
  await shot('diagram');
  await first.getByRole('button',{name:'Add scene'}).click();
  await first.getByRole('button',{name:'Move earlier'}).click();
  await first.getByRole('button',{name:'Remove'}).click();
  assert.equal(await first.getByLabel('Scene heading').inputValue(),'From the ocean to the clouds');
  console.log('PASS editable storyboard, generated diagram, illustration selection and export preview toggle');
  if(!process.env.SCOUT_MEDIA_ONLY){
    await call.locator('.end-voice').click();
    await call.waitFor({state:'hidden'});
    await page.locator('.scout-canvas-receipt').filter({hasText:'Check the ticket model'}).last().click();
    const saved=page.locator('.scout-canvas-review[open]');
    const code=saved.locator('iframe').nth(3).contentFrame();
    await code.getByLabel('JavaScript source').press('Control+Enter');
    await code.getByText('2 of 2 passed').waitFor();
    await page.setViewportSize({width:390,height:820});
    await page.waitForTimeout(300);
    assert(await saved.evaluate(d=>d.scrollWidth<=d.clientWidth+1 &&
      [...d.querySelectorAll('iframe')].every(f=>{
        const a=f.contentDocument.querySelector('.scout-visual');return a && a.scrollWidth<=a.clientWidth+1;
      })));
    await saved.getByLabel('Close canvas').click();
    assert(!await call.isVisible());
    console.log('PASS saved four-view canvas after hangup, keyboard code run and narrow-screen review');
  }
  console.log('PASS 720p output, fixture narration, playback, download, local clip import, trim and silent re-render');
},null,settings).catch(e=>{console.error(e);process.exitCode=1});

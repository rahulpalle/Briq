// BRIEFING=1 node tests/meeting-scout-stage.cjs
// TREASURY_LIVE=1 also checks the US Treasury public feed.
const assert=require('node:assert/strict');
module.exports=()=>{
  const requests=[];
  const provider={apiKey:'test-model',models:['gpt-5-mini','gpt-5.4'],async queryModel(url,init){
    const body=JSON.parse(init.body);
    requests.push(body);
    if(!body.tools?.some(t=>t.type==='web_search')){
      const proposal={title:'Supplier onboarding',blocks:[
        {kind:'sequence',paths:[{steps:['Receive application','Validate business details']}]},
        {kind:'parallel',paths:[{label:'Purchasing',steps:['Check contract terms']},{label:'Finance',steps:['Check tax forms']}]},
        {kind:'branch',paths:[{label:'Both approved',steps:['Activate supplier']},{label:'Needs review',steps:['Return to owner','Repeat review']}]}
      ]};
      return Response.json({output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(proposal)}]}]});
    }
    const points=[
      'Revenue | Northwind | 280 | USD million | FY 2025',
      'Gross margin | Northwind | 42 | % | FY 2025',
      'Revenue | Contoso | 245 | USD million | FY 2025',
      'Gross margin | Contoso | 35 | % | FY 2025',
      'Operating income | Northwind | 32 | USD million | FY 2025',
      'Operating income | Contoso | 24 | USD million | FY 2025',
      'Revenue growth | Northwind | 11 | % | FY 2025',
      'Revenue growth | Contoso | -3 | % | FY 2025'
    ];
    const text=points.join('\n');
    const annotations=points.map((ln,i)=>({type:'url_citation',end_index:points.slice(0,i+1).join('\n').length,
      url:ln.includes('Northwind')?'https://example.org/northwind':'https://example.com/contoso'}));
    return Response.json({output:[{type:'message',content:[{type:'output_text',text,annotations}]}]});
  }};
  async function check({h,g,ask,chat,state,click,download,shot,errors,base,join,say,heard}){
    const card=p=>p.locator('.rv-card'),editor=h.locator('.ms-stage-editor'),stage=p=>p.locator('.ms-stage');
    const review=()=>click(h.locator('.ms-control'),'Review content');
    const present=()=>click(editor,'Present to everyone');
    const stop=async()=>{await click(stage(h),'Stop presenting');await stage(g).waitFor({state:'hidden'});};
    const capture=async(p,name)=>{
      if(!process.env.SHOTS)return;
      await p.locator('.ms-toast').waitFor({state:'hidden',timeout:25000});
      await p.evaluate(()=>Promise.all(document.getAnimations().filter(a=>a.effect.getTiming().iterations===1).map(a=>a.finished.catch(()=>{}))));
      for(const theme of ['light','dark']){
        await p.evaluate(t=>{document.documentElement.dataset.theme=t;document.documentElement.style.colorScheme=t;},theme);
        await p.evaluate(()=>document.fonts.ready);
        await shot(p,name+'-'+theme);
      }
    };
    await chat(h,'The internal test name is Delta.');
    await ask(g,'Search the web for Northwind and Contoso financial results and build a dashboard');
    await card(h).locator('.rv-panel').nth(3).waitFor();
    await card(g).locator('.rv-panel').nth(3).waitFor();
    assert.equal(requests.length,1);
    assert.doesNotMatch(requests[0].input,/Delta/);
    assert.match(requests[0].input,/company or category/);
    assert.equal((await state(g)).visual.panels.length,4);
    await capture(g,'tile');
    await click(card(h),'Expand');
    await capture(h,'dashboard');
    const csv=await download(g,card(g),'Download');
    assert.match(csv,/https:\/\/example.org\/northwind/);assert.match(csv,/Operating income/);
    await click(card(h),'Make slides');
    assert.match(await editor.getByLabel('Content',{exact:true}).inputValue(),/Sources/);
    await present();
    await stage(g).locator('h3').filter({hasText:'Revenue'}).waitFor();
    await capture(g,'web-slides');
    await ask(h,'Jump to the gross margin slide');
    await stage(g).locator('h3').filter({hasText:'Gross margin'}).waitFor();
    await ask(h,'last slide');
    await stage(g).locator('h3').filter({hasText:'Sources'}).waitFor();
    await stop();
    console.log('PASS dashboard, citations, CSV and turning a public visual into a deck');

    await ask(h,'Search online for a dashboard of Northwind financial results and turn it into slides');
    await review();await editor.waitFor();
    assert.equal(await editor.getByLabel('Source').inputValue(),'visual');
    await click(editor,'Cancel');
    assert.equal(requests.length,2);
    if(process.env.TREASURY_LIVE){
      await ask(h,'Show us the US Treasury yield curve and spreads');
      await card(g).getByText('Par yield').waitFor();
      await click(card(g),'Expand');await capture(g,'treasury');
      await click(card(g),'Restore');
      console.log('PASS live US Treasury yield curve and spreads');
    }
    await click(card(h),'Close for all');
    await chat(g,'First log the request then check the budget.');
    await chat(h,'In parallel, Legal reviews terms and Finance checks cost.');
    await chat(g,'If approved, release the order then notify Ops. Otherwise return to intake.');
    await chat(h,'Finally record the decision.');
    await ask(g,'Map our workflow');
    await card(h).locator('.rv-process [data-route=branch]').waitFor();
    await click(card(h),'Expand');
    await capture(h,'workflow');
    const processCsv=await download(h,card(h),'Download');
    assert.match(processCsv,/Otherwise/);assert.match(processCsv,/Parallel/);
    await click(card(h),'Close for all');
    console.log('PASS multiple speakers, parallel review, branches and workflow CSV');

    await ask(g,'Design a workflow for supplier onboarding with parallel reviews and escalation');
    await card(h).getByText('Proposed workflow · No actions have run').waitFor();
    await click(card(h),'Expand');await capture(h,'proposal');
    assert.doesNotMatch(JSON.stringify(requests[2]),/Delta|Contoso|Northwind/);
    await click(card(h),'Close for all');
    const workspace=h.frames().find(f=>f.url()===base+'/meetings');
    await workspace.evaluate(()=>{
      const sheet=create('Sheet','Launch forecast',{worksheets:[
        {name:'Overview',rows:[['Internal memo'],['not-approved']]},
        {name:'Hidden',hidden:true,rows:[['internal-only']]},
        {name:'Regions',rows:[['Private','Region','Revenue','Costs','Profit'],['never-share','North','340','160','=C2-D2'],
          ['never-share','South','230','110','=C3-D3'],['never-share','East','500','220','=C4-D4'],['never-share','West','280','134','=C5-D5']]}
      ]});
      const doc=create('Doc','Launch brief','# Rollout plan\nStart with two pilot teams. Review adoption and support tickets at the end of each week.\n\n# Success criteria\nMeasure activation, response time and completion across the pilots.');
      const slides=create('Slide','Product review',[['Launch','Start with pilots','cover','',{speakerNotes:'private-only'}],
        ['Feedback','Gather team input','columns','Read comments'],['Ship','Publish changes']]);
      if(!save([...files,sheet,doc,slides]))throw Error('Could not seed workspace.');
    });
    await ask(g,'Show us the Launch forecast sheet');
    await g.locator('.ms-toast').filter({hasText:/Only the host/}).waitFor();
    await ask(h,'Show everyone the Launch forecast spreadsheet');
    await review();
    await editor.getByLabel('Worksheet').waitFor();
    assert.doesNotMatch(await editor.getByLabel('Worksheet').innerText(),/Hidden/);
    await editor.getByLabel('Worksheet').selectOption({label:'Regions'});
    await editor.getByLabel('Range').fill('B1:E5');
    assert.equal((await state(g)).stage,null);
    await capture(h,'range');
    await present();
    await stage(g).getByText('180',{exact:true}).waitFor();
    assert.doesNotMatch(JSON.stringify((await state(g)).stage),/never-share|internal-only|not-approved|C2-D2/);
    await ask(h,'highlight row 3');
    await stage(g).locator('tr[aria-current]').getByText('South').waitFor();
    await capture(g,'sheet');
    await ask(g,'What is in cell D3?');
    await g.locator('#messages').getByText('D3 · 120',{exact:true}).waitFor();
    assert.match(await download(g,stage(g),'Download CSV'),/North/);
    await click(stage(h),'Save to Artifacts');
    await stage(h).getByText('Saved to Artifacts').waitFor();
    const late=await join('Noah');
    await late.setViewportSize({width:390,height:844});await late.click('#close-panel');
    await stage(late).getByText('180',{exact:true}).waitFor();
    assert.ok(await stage(late).evaluate(el=>el.scrollWidth<=el.clientWidth));
    await capture(late,'phone');
    await stop();
    console.log('PASS reviewed worksheet range, tab filtering, formula values, cell Q&A, late join, mobile and save');

    await ask(h,'Please present the Launch brief document');
    await review();await editor.getByLabel('Content',{exact:true}).evaluate(el=>el.focus());
    await h.waitForFunction(()=>document.querySelector('.ms-stage-editor textarea')?.value.includes('Rollout plan'));
    await present();
    await stage(g).getByText('Rollout plan',{exact:true}).waitFor();
    await capture(g,'document');await ask(h,'Next page');
    await stage(g).getByText('Success criteria',{exact:true}).waitFor();
    await click(stage(h),'Save to Artifacts');await stage(h).getByText('Saved to Artifacts').waitFor();
    await stop();
    await ask(h,'Turn the Launch brief doc into slides');
    await review();
    await editor.getByText(/Several files match/).waitFor();
    const chooseWorkspace=async name=>{
      assert.equal(await editor.getByLabel('Source').inputValue(),'manual');
      const original=await editor.locator('option').filter({hasText:name+' · Workspace'}).getAttribute('value');
      await editor.getByLabel('Source').selectOption(original);
    };
    await chooseWorkspace('Launch brief');
    await h.waitForFunction(()=>document.querySelector('.ms-stage-editor textarea')?.value.includes('Success criteria'));
    assert.equal(await editor.getByLabel('Format').inputValue(),'slides');
    await click(editor,'Cancel');
    await ask(h,'Turn the Launch forecast sheet into slides');
    await review();
    await editor.getByText(/Several files match/).waitFor();
    await chooseWorkspace('Launch forecast');
    await editor.getByLabel('Worksheet').selectOption({label:'Regions'});
    await editor.getByLabel('Range').fill('B1:E5');
    assert.equal(await editor.getByLabel('Format').inputValue(),'slides');
    const fromRange=await editor.getByLabel('Content',{exact:true}).inputValue();
    assert.match(fromRange,/North/);assert.doesNotMatch(fromRange,/never-share/);
    await click(editor,'Cancel');
    await ask(h,'Walk us through the Product review deck');
    await review();
    const openingSlide=editor.getByLabel('Slide text',{exact:true});
    await openingSlide.waitFor({state:'visible'});
    assert.match(await openingSlide.inputValue(),/Start with pilots/);
    await present();
    await stage(g).getByText('Start with pilots',{exact:true}).waitFor();
    assert.doesNotMatch(JSON.stringify(await state(g)),/private-only/);
    await capture(g,'deck');
    await click(stage(h),'Play slides');
    await stage(g).getByText('Feedback',{exact:true}).waitFor({timeout:16500});
    await click(stage(h),'Pause slides');
    await ask(h,'Go to the Ship slide');
    await stage(g).getByText('Publish changes',{exact:true}).waitFor();
    await stop();
    assert.equal(requests.length,3);
    if(!await h.evaluate(()=>state().audio))await h.click('#audio');
    await h.waitForFunction(()=>state().audio&&roomScout.sharing());
    await say(h,'Hey Scout, could you make a slide deck on the latest financial results for Northwind and Contoso?');
    await review();
    assert.equal(await editor.getByLabel('Source').inputValue(),'visual');
    assert.equal((await state(g)).stage,null);
    assert.equal(requests.length,4);
    assert.doesNotMatch(JSON.stringify(requests[3]),/Delta|Launch forecast|never-share|private-only/);
    await click(editor,'Cancel');
    console.log('PASS spoken research request to a private, source-backed slide preview');
    assert.deepEqual(errors,[]);
    console.log('PASS private document review, page navigation, deck playback, pause, notes exclusion and title jump');
  }
  return {provider,check};
};

// WEB_RESEARCH=1 node tests/meeting-scout-stage.cjs
// Use the real Chat provider/session and room paths. No paid requests or real credentials.
const assert=require('node:assert/strict');
module.exports=()=>{
  const calls=[];
  const pending=Promise.withResolvers(),started=Promise.withResolvers();
  let publish;
  const provider={apiKey:'sample-shared-key',models:['gpt-5-mini','gpt-5.4'],async queryModel(url,init){
    const body=JSON.parse(init.body);
    if(body.tools?.[0]?.name==='check_connection')return Response.json({output:[{type:'function_call',name:'check_connection'}]});
    assert.deepEqual(body.tools,[{type:'web_search'}]);
    calls.push({model:body.model,query:body.input});
    const lines=/heatmap/i.test(body.input)?['Region | 2022 | 2023 | 2024','East | 22 | 48 | 59','West | 32 | 51 | 41','North | 26 | 35 | 42']:
      /solar|by year/i.test(body.input)?['2022 | 115 | MW | 2022','2023 | 168 | MW | 2023','2024 | 214 | MW | 2024']:
      /volcano/i.test(body.input)?['New Zealand | New field measurements published.','Iceland | Monitoring report updated.']:
      ['North | 35 | MW | 2025','East | 49 | MW | 2025','West | 41 | MW | 2025'];
    const annotations=lines.map((_,i)=>({type:'url_citation',url:'https://example.org/fixture',end_index:lines.slice(0,i+1).join('\n').length}));
    const response={output:[{type:'web_search_call'},{type:'message',content:[{type:'output_text',text:lines.join('\n'),annotations}]}]};
    if(calls.length===1){
      assert.equal(body.stream,true);
      return new Response(new ReadableStream({start(controller){
        publish=event=>controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\n\n'));
        started.resolve();
        pending.promise.then(()=>{
          publish({type:'response.completed',response});
          controller.close();
        });
      }}),{headers:{'Content-Type':'text/event-stream'}});
    }
    return Response.json(response);
  }};
  async function check({h,g,ask,chat,state,click,download,shot,errors}){
    const card=p=>p.locator('.rv-card');
    const both=async(selector,count)=>Promise.all([h,g].map(async p=>{
      await card(p).locator(selector).first().waitFor();
      if(count)assert.equal(await card(p).locator(selector).count(),count);
    }));
    async function capture(name){
      for(const theme of ['light','dark']){
        await h.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;},theme);
        await h.evaluate(()=>document.fonts.ready);
        await shot(h,name+'-'+theme);
      }
    }
    if(process.env.SHOTS)await h.locator('.ms-arrival').waitFor({state:'hidden',timeout:25000});
    await chat(h,'Let’s start with the Fjord project.');
    await ask(g,'show a bar chart of pilot signups. North 42, South 58.');
    await both('.rv-graph[data-style="bar"] button',2);
    for(const p of [h,g]){
      const {visual}=await state(p);
      assert.equal(visual.title,'Pilot signups');
      assert.deepEqual(visual.panels[0].rows,[['North',42],['South',58]]);
      assert.equal(await card(p).locator('.scout-worklog').count(),0);
    }
    assert.equal(calls.length,0);
    await capture('pilot-signups');
    console.log('PASS supplied figures rendered for both peers without a web request');
    await ask(g,'Search the web for wind capacity by region');
    try{
      for(const [p,theme] of [[h,'light'],[g,'dark']]){
        await p.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;},theme);
        const tracker=card(p).locator('.st-live');
        await tracker.locator('summary').getByText('Searching the web',{exact:true}).waitFor();
        await tracker.locator('summary').click();
        await tracker.locator('.st-topic').click();
        await tracker.locator('.st-list .st-query').waitFor();
        assert.match(await tracker.innerText(),/wind capacity by region/i);
        assert.doesNotMatch(await tracker.innerText(),/Confidential|Fjord|Host|Maya|sample-shared-key/);
        assert.equal(await tracker.locator('a').count(),0);
        const chat=p.locator('#room-scout-work');
        await chat.locator('.st-live').waitFor();
        assert.ok(await chat.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      }
      await Promise.race([started.promise,require('node:timers/promises').setTimeout(8000,null,{ref:false})
        .then(()=>assert.fail('No shared web provider request'))]);
      for(const action of [{type:'search',query:'installed capacity 2025 by region'},{type:'open_page',url:'https://example.org/unverified'}]){
        publish({type:'response.output_item.done',item:{type:'web_search_call',status:'completed',action}});
      }
      for(const [p,theme] of [[h,'light'],[g,'dark']]){
        const tracker=card(p).locator('.st-live');
        await tracker.locator('.st-list').getByText('1 page opened').waitFor();
        assert.match(await tracker.innerText(),/installed capacity 2025 by region/);
        assert.doesNotMatch(JSON.stringify(await state(p)),/unverified/);
        assert.equal(await tracker.locator('a').count(),0);
        if(process.env.SCOUT_PROOF)await card(p).screenshot({path:process.env.SCOUT_PROOF+'/meeting-live-'+theme+'.png',animations:'disabled'});
      }
    }finally{pending.resolve();}
    await both('.rv-graph[data-style="bar"] button',3);
    for(const [p,theme] of [[h,'light'],[g,'dark']]){
      const result=card(p).locator('.scout-worklog details');
      await result.locator('summary').filter({hasText:'Worked for'}).waitFor();
      assert.equal(await result.locator('summary .st-count').count(),0);
      assert.equal(await result.getAttribute('open'),null);
      await result.locator('summary').click();
      assert.equal(await result.locator('.st-source').first().getAttribute('href'),'https://example.org/fixture');
      if(process.env.SCOUT_PROOF)await card(p).screenshot({path:process.env.SCOUT_PROOF+'/meeting-result-'+theme+'.png',animations:'disabled'});
      await result.locator('summary').click();
      assert.equal(await p.locator('#room-scout-work .st-live').count(),0);
    }
    console.log('PASS live meeting search, source deduplication and collapsible history on host and guest');
    assert.equal(calls[0].model,'gpt-5.4');
    assert.doesNotMatch(calls[0].query,/Confidential|Fjord|Host|Maya/);
    const before=await state(g);
    assert.equal(before.visual.id,(await state(h)).visual.id);
    await capture('comparison');
    const csv=await download(g,card(g),'Download');
    assert.match(csv,/https:\/\/example.org\/fixture/);assert.match(csv,/North/);
    await chat(h,'Could we see that as a table?');
    await both('.rv-graph[data-style="table"] button',3);
    assert.equal(calls.length,1);
    await capture('table');
    await ask(g,'What about solar power by year?');
    await both('.rv-graph[data-style="line"] button',3);
    assert.equal((await state(g)).visual.id,before.visual.id);
    assert.match(calls[1].query,/wind capacity.*solar power/);
    await capture('trend');
    await chat(g,'Can we look up volcano monitoring reports online?');
    await both('.rv-list li',2);
    await capture('findings');
    assert.equal(calls.length,3);
    console.log('PASS shared room web turns, picker, sources, CSV, changing formats, follow-up, both themes');

    const connect=async(p,method)=>p.evaluate(async method=>{
      const res=await fetch('/api/assistant/connection',{method,headers:{'Content-Type':'application/json'},
        body:JSON.stringify({key:'local-fixture-personal',model:'sample-model'})});
      return res.status;
    },method);
    assert.equal(await connect(g,'POST'),200);
    // A guest cannot bind their own session or replace the host's selection.
    const bind=p=>p.evaluate(async()=>{const id=(await request('materials')).participant.id;
      return (await fetch('/api/assistant/meeting-web/'+room,{method:'POST',headers:{'Content-Type':'application/json','X-Participant':session.id,
        Authorization:'Bearer '+session.token},body:JSON.stringify({op:'search-model',enabled:true,id})})).status;
    });
    assert.equal(await bind(g),403);assert.equal(await bind(h),403);
    assert.equal(await connect(h,'POST'),200);
    await ask(h,'Use my chat model for meeting web searches');
    await h.getByText('Meeting web searches now use your Chat model.',{exact:false}).first().waitFor();
    await ask(g,'Search the web for wind capacity by region');
    await both('.rv-graph[data-style="bar"] button',3);
    assert.equal(calls[3].model,'sample-model');
    const shared=JSON.stringify(await state(g));
    assert.doesNotMatch(shared,/local-fixture-personal|sample-model|sync_ai|sample-shared-key/);
    assert.equal(await connect(h,'DELETE'),200);
    await ask(g,'Refresh that');
    await both('.rv-sources [role=status]');
    await card(g).locator('.scout-worklog summary').click();
    await card(g).getByText(/Web search · Unsuccessful/).waitFor();
    assert.equal(await card(g).locator('.st-source').count(),0);
    assert.equal(calls.length,4);
    await ask(h,'Stop sharing my chat model');
    await card(h).waitFor({state:'hidden'});
    await ask(g,'Look up solar power online');
    await both('.rv-graph[data-style="line"] button',3);
    assert.equal(calls[4].model,'gpt-5.4');
    await ask(g,'Search online for a heatmap of installed capacity by region');
    await both('.rb-heat span',9);
    await capture('heatmap');
    await ask(h,'Keep this updated');
    await g.getByText(/once a minute for five minutes/).first().waitFor();
    await ask(h,'Stop live updates');
    await h.getByText(/Live updates stopped/).first().waitFor();
    await click(card(h),'Close for all');
    await card(g).waitFor({state:'hidden'});
    assert.deepEqual(errors,[]);
    console.log('PASS local personal model consent, guest denial, revocation, stale indicator, restored shared model');
  }
  return {provider,check};
};

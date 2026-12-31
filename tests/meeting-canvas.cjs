const assert=require('node:assert/strict');
module.exports=async({h,g,ask,capture,card,click,errors,download,chat,say})=>{
  const cases={
    kpi:'show KPIs: Revenue $50k, Expenses $32k, Profit $18k',
    pie:'show a pie chart: Design 35, Growth 40, Support 25',
    donut:'switch to a doughnut chart',
    heat:'show a heatmap: Design 5 6 9 3 4; Growth 9 6 5 8 5; Sales 2 5 7 6 9; Support 7 4 3 4 5',
    scatter:'show a scatter plot: A 2 4; B 3 6; C 4 8; D 6 7; E 5 3; F 8 10; G 9 8',
    candles:'show candlesticks: Mon 12 16 10 14; Tue 14 17 12 13; Wed 13 18 11 16; Thu 16 18 13 15; Fri 15 20 14 19',
    gantt:'show a Gantt chart: Design 2027-01-01 2027-01-09; Build 2027-01-07 2027-01-18; Test 2027-01-14 2027-01-22; Launch 2027-01-23 2027-01-25',
    map:'show a world map: Boston 42 -71; London 51 0; Tokyo 35 139; Rio -23 -43; Sydney -34 151',
    math:'graph y = sin(x) + cos(2*x)',
    mind:'show a mind map: Launch > Product > Beta; Launch > Product > Design; Launch > Growth > Ads; Launch > Growth > Press',
    org:'show an org chart: Maya > Lee; Maya > Sam; Maya > Alex',
    compare:'compare these proposals: Atlas | $35k | 6 weeks; Orbit | $42k | 4 weeks; Halo | $25k | 8 weeks',
    calendar:'show availability: Maya Mon 09:00-11:00; Lee Mon 10:00-13:00; Sam Mon 10:00-12:00',
    mock:'show a mockup: Orbit Studio | A shared space for your next big idea. | Get started',
    site:'show website https://example.org',
    image:'show image https://example.org/preview.png',
    kanban:'show a kanban: To do | Launch; In progress | Design; Done | Research',
    board:'open a whiteboard'
  };
  let loads=0;
  await h.route('https://example.org/**',async route=>{
    loads++;
    if(route.request().url().endsWith('.png'))return route.fulfill({path:require('node:path').join(__dirname,'../public/icons/apple-touch-icon.png'),contentType:'image/png'});
    return route.fulfill({contentType:'text/html',body:'<body style="font:14px system-ui;padding:12px"><h2>Example Domain</h2>Local meeting preview</body>'});
  });
  const spoken=process.env.SPOKEN_BOARDS;
  const turns=spoken?require('./meeting-conversation-fixtures.cjs'):Object.entries(cases);
  if(spoken){
    assert.deepEqual(turns.map(t=>t[0]).sort(),Object.keys(cases).sort());
    for(const p of [h,g]){
      if(!await p.evaluate(()=>state().audio))await p.click('#audio');
      await p.waitForFunction(()=>state().audio&&roomScout.sharing());
    }
  }
  for(const [k,q,first,second] of turns){
    console.log('Request',k);
    if(spoken){
      if(k==='site'||k==='image'){
        await chat(h,first);
        await g.waitForFunction(text=>document.querySelector('#messages').textContent.includes(text),first,{timeout:5000});
      }else await say(h,first);
      await say(g,second);
    }
    await ask(g,spoken?'Could we '+q+'?':q);
    const sel='.rb[data-kind='+k+']';
    await Promise.all([h,g].map(p=>p.locator(sel).waitFor({timeout:8000})));
    assert.doesNotMatch(await h.locator(sel).innerText(),/Share data after/);
    if(spoken){
      assert.equal(await h.locator(sel+'[role=status]').count(),0,await h.locator(sel).innerText());
      assert.equal(await card(g).getByRole('button',{name:'Download'}).count(),1,k);
    }
    if(k==='board'){
      const rect=await g.locator(sel+' svg').boundingBox();
      await g.mouse.move(rect.x+15,rect.y+rect.height*.65);await g.mouse.down();
      for(const [x,y] of [[.3,.4],[.45,.55],[.8,.18],[.72,.18],[.8,.18],[.8,.32]])await g.mouse.move(rect.x+x*rect.width,rect.y+y*rect.height,{steps:5});
      await g.mouse.up();await h.locator(sel+' polyline').waitFor({timeout:5000});
    }
    if(k==='site'||k==='image'){
      assert.equal(loads,k==='site'?0:1);
      await click(card(h),'Load from example.org');
      if(k==='site')await h.frameLocator('.rb iframe').getByText('Example Domain').waitFor({timeout:5000});
      else await h.locator('.rb img').evaluate(el=>el.decode());
      assert.equal(await g.locator('.rb-media').count(),0);
    }
    if(await h.locator('.rb svg').count())assert.ok((await h.locator('.rb svg').boundingBox()).height>70);
    await capture(k);
    if(k==='kanban'){
      await click(card(h),'Launch →');
      await g.locator('.rb-block').filter({hasText:'In progress'}).getByText('Launch →').waitFor({timeout:5000});
    }
    if(k==='board'){
      assert.match(await download(h,card(h),'Download'),/Points/);
      await click(card(g),'Undo mine');await h.locator(sel+' polyline').waitFor({state:'hidden',timeout:5000});
    }
  }
  assert.deepEqual(errors,[]);
};

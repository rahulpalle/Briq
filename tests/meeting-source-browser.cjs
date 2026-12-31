const assert=require('node:assert/strict');
module.exports=()=>({async check({h,g,ask,state,click,shot,errors,base,say}){
  const stage=p=>p.locator('.ms-stage'),editor=h.locator('.ms-stage-editor');
  const control=label=>editor.getByLabel(label,{exact:true});
  const body=control('Content');
  const shots=async(p,key)=>{
    for(const theme of ['light','dark']){
      await p.evaluate(theme=>{document.documentElement.dataset.theme=theme;document.documentElement.style.colorScheme=theme;},theme);
      await shot(p,key+'-'+theme);
    }
  };
  const review=async q=>{await ask(h,q);await click(h.locator('.ms-control'),'Review content');await editor.waitFor();};
  const stop=async()=>{await click(stage(h),'Stop presenting');await stage(g).waitFor({state:'hidden'});};
  let revoked=false,reads=0;
  const account={id:'internal-connection-123',name:'Operations',service:'Stripe',type:'stripe',at:5,kind:'data'};
  await h.context().route('**/api/collab?*',async r=>{
    const url=new URL(r.request().url()),action=url.searchParams.get('action');
    if(url.searchParams.get('space')!=='agents')return r.fallback();
    if(action==='connections')return r.fulfill({json:{apps:revoked?[]:[account,{kind:'destination',service:'Slack'}]}});
    if(action!=='scout-read')return r.fallback();
    const p=r.request().postDataJSON();
    reads++;
    assert.equal(p.id,account.id);assert.equal(p.topic,'revenue');assert.equal(p.period,'last_30_days');
    return r.fulfill({json:{current:{payments:161,net:{USD:48350},token:'hidden-token'},previousPeriod:{payments:123,net:{USD:36100}}}});
  });
  const status=Object.fromEntries(['drive','onedrive','onenote','notion','gmail','outlook'].map(k=>[k,{connected:true,email:'private@example.test'}]));
  let doc;
  await h.context().route('**/api/accounts/status',r=>r.fulfill({json:status}));
  await h.context().route('**/api/calendars/status',r=>r.fulfill({json:{google:{connected:true},microsoft:{connected:true}}}));
  await h.context().route(/\/api\/calendars\/(google|microsoft)\/events/,r=>r.fulfill({json:{events:[
    {title:'Design sprint',start:'2027-02-01T12:00Z',end:'2027-02-01T12:30Z'},
    {title:'Secret calendar title',private:true,start:'2027-02-01T12:30Z'}]}}));
  await h.context().route(/\/api\/(accounts\/(gmail|outlook|drive|onedrive)|notion|onenote)\//,r=>{
    const {pathname}=new URL(r.request().url()),[app,op]=pathname.split('/').slice(-2);
    if(r.request().method()!=='GET')errors.push('Unexpected provider write');
    if(op==='pages')return r.fulfill({json:{pages:[{id:'page',title:'Brief',kind:'page'}]}});
    if(op==='content'&&app==='notion')return r.fulfill({json:{content:'Launch plan\nPilot the new checkout with two teams. Review conversion and support tickets on Friday.',items:[]}});
    if(op==='content'&&app==='onenote')return r.fulfill({json:{html:'<p>Launch plan</p><script>hidden-token</script>'}});
    if(op==='content')return r.fulfill({body:doc,headers:{'X-Workspace-Extension':'docx'}});
    if(op==='list')return r.fulfill({json:{items:[{id:'remote',name:'Plan.docx'}]}});
    if(op==='message')return r.fulfill({json:{from:'Maya',subject:'Timing',body:'Launch plan'}});
    return r.fulfill({json:{unread:0}});
  });
  try{
    const query='Present our Stripe revenue dashboard for the last 30 days';
    await ask(g,query);
    await g.locator('.ms-toast').filter({hasText:/Only the host/}).waitFor();
    assert.equal(await g.locator('.ms-stage-editor').count(),0);
    await review(query);
    await h.waitForFunction(()=>document.querySelector('.ms-workspace')?.contentWindow?.meetingSourceSession);
    const w=h.frames().find(f=>f.url()===base+'/meetings');
    console.log('Host scope',await w.evaluate(()=>[assistantReadingMode(),agentConnect.supported(),meetingSources.session().list('document').length]));
    await control('Connected app').waitFor();
    await control('Connected app').locator('option').filter({hasText:'Operations'}).waitFor({state:'attached'});
    assert.equal(reads,0);
    await h.locator('.ms-toast').waitFor({state:'hidden',timeout:25000});
    await shots(h,'picker');
    await click(editor,'Load preview');
    await editor.getByText(/Snapshot at/).waitFor();
    assert.equal(await body.inputValue(),'Previous\t36100\nCurrent\t48350');
    assert.equal((await state(g)).stage,null);
    await shots(h,'preview');
    await h.setViewportSize({width:390,height:746});
    assert.ok(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'No clipped fields on small displays');
    await h.setViewportSize({width:1280,height:832});
    revoked=true;
    await click(editor,'Present to everyone');
    await editor.getByRole('alert').filter({hasText:/connection changed/}).waitFor();
    assert.equal((await state(g)).stage,null);
    await click(editor,'Cancel');
    revoked=false;
    await review(query);await click(editor,'Load preview');
    await editor.getByText(/Snapshot at/).waitFor();
    await click(editor,'Present to everyone');
    await stage(g).getByText('48,350',{exact:true}).first().waitFor();
    const projection=(await state(g)).stage;
    assert.equal(projection.metric,'Net · USD');
    assert.doesNotMatch(JSON.stringify(projection),/internal-connection|hidden-token|payments|private@/i);
    await g.locator('.ms-toast').waitFor({state:'hidden',timeout:25000});
    await shots(g,'revenue');await stop();
    console.log('PASS private preview, guest isolation, revoke before sharing and a scoped dashboard');
    doc=Buffer.from(await w.evaluate(async()=>Array.from(new Uint8Array(await wordPackage(create('Doc','Plan','Launch plan')).arrayBuffer()))));
    const served=await w.evaluate(async()=>{
      const src=meetingSourceSession(),signal=new AbortController().signal;
      const data=await src.discover(signal),out=[];
      for(const e of data.entries.filter(i=>!i.topics)){
        const params={term:'',start:'2027-02-01',end:'2027-02-03'};
        let page=await src.read(e.key,params,signal);
        if(page.choose)page=await src.read(page.items[0].key,params,signal);
        if(!/Launch plan|Design sprint/.test(JSON.stringify(page))||/Secret calendar title|hidden-token/.test(JSON.stringify(page)))
          throw Error(e.tag+' projection mismatch '+JSON.stringify(page));
        await page.verify(signal);
        out.push(e.tag);
      }
      return out;
    });
    assert.deepEqual(served.sort(),[...Object.keys(status),'google','microsoft'].sort());
    console.log('PASS all eight account readers with simulated endpoints');
    const office=await w.evaluate(async()=>{
      const signal=new AbortController().signal;
      const slide=powerpointPackage(create('Slide','Brief',[['Agenda','Check the plan','cover','',{speakerNotes:'private-only'}],['Owners','Maya']]));
      const sheet=excelPackage(create('Sheet','Budget',[['Team','Estimate'],['Design','4200']]));
      const csv=new Blob(['Account,Status\r\n"Acme, Inc",Active\r\n']);
      const drawing=new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><text>Approval</text><script>bad()</script><text display="none">secret</text></svg>']);
      const lib=await chartLibrary('workbook'),book=lib.utils.book_new();
      const rows=lib.utils.aoa_to_sheet([['Key','Internal'],['Safe','secret'],['secret','hidden']]);
      rows['!rows']=[{},{},{hidden:true}];rows['!cols']=[{},{hidden:true}];
      lib.utils.book_append_sheet(book,rows,'Visible');
      lib.utils.book_append_sheet(book,lib.utils.aoa_to_sheet([['Hidden'],['secret']]),'Hidden');
      lib.utils.book_set_sheet_visibility(book,1,1);
      const safe=new Blob([lib.write(book,{bookType:'xlsx',type:'array'})]);
      return [await meetingSources.office(slide,'Slide',signal),await meetingSources.office(sheet,'Sheet',signal),
        await meetingSources.office(csv,'Sheet',signal,'csv'),await meetingSources.office(drawing,'Drawing',signal,'svg'),
        await meetingSources.office(safe,'Sheet',signal,'xlsx')];
    });
    assert.match(JSON.stringify(office[0]),/Agenda/);assert.match(JSON.stringify(office[0]),/Owners/);
    assert.doesNotMatch(JSON.stringify(office[0]),/private-only/);
    assert.match(JSON.stringify(office[1]),/4200|4,200/);
    assert.equal(office[2].tables[0].cells[1][0],'Acme, Inc');
    assert.equal(office[3].text,'Approval');
    assert.match(JSON.stringify(office[4]),/Safe/);assert.doesNotMatch(JSON.stringify(office[4]),/secret|Internal|Hidden/);
    console.log('PASS real DOCX, PPTX, XLSX, CSV and SVG label parsing with hidden content excluded');
    await w.evaluate(()=>{
      const db=create('Database','Launch milestones'),project=create('Folder','Launch team');
      db.content.records=['Design','Marketing','Engineering'].map((name,i)=>({id:'r'+i,values:{name,status:['Done','In progress','To do'][i],date:'2027-02-0'+(i+1)}}));
      project.tasks=[{id:'t',title:'Review milestones',assignee:'Maya',status:'In progress',due:'2027-02-01'}];
      const sketch=create('Drawing','Launch sketch',[{points:[[120,225],[280,122],[450,202],[585,79]],width:5,color:'#76a7ff'}]);
      if(!save([...files,project,db,sketch]))throw Error('Seed data');
    });
    if(!await h.evaluate(()=>state().audio))await h.click('#audio');
    await h.waitForFunction(()=>state().audio&&roomScout.sharing());
    await say(h,'Hey Scout, chart our tasks by status.');
    await click(h.locator('.ms-control'),'Review content');
    await click(editor,'Load preview');
    await editor.getByText(/Snapshot at/).waitFor();
    assert.equal(await body.inputValue(),'In progress\t1');
    await click(editor,'Cancel');
    await review('Present our tasks as a table');
    await click(editor,'Load preview');
    await editor.getByText(/Snapshot at/).waitFor();
    assert.match(await body.inputValue(),/Review milestones/);
    await control('Search').fill('Different');
    assert.equal(await body.inputValue(),'');
    await click(editor,'Cancel');
    await review('Present the Launch milestones database');
    await h.waitForFunction(()=>document.querySelector('.ms-stage-editor textarea')?.value.includes('Engineering'));
    await control('Range').fill('A1:C3');assert.doesNotMatch(await body.inputValue(),/Engineering/);
    await click(editor,'Present to everyone');
    await stage(g).getByText('Marketing',{exact:true}).waitFor();
    assert.doesNotMatch(await stage(g).innerText(),/Engineering/);
    await shots(g,'database');await stop();
    await review('Present the Launch sketch drawing');
    await editor.locator('svg.ms-strokes').waitFor();
    await click(editor,'Present to everyone');await stage(g).locator('svg.ms-strokes').waitFor();
    await stop();
    await review('Present our Notion page as slides');
    await click(editor,'Load preview');await control('Select result').selectOption({label:'Brief'});
    await editor.getByText(/Snapshot at/).waitFor();
    assert.match(await body.inputValue(),/Launch plan/);
    await click(editor,'Present to everyone');
    await stage(g).getByText(/Pilot the new checkout/).waitFor();
    await shots(g,'slides');await stop();
    await review('Present our Google calendar');
    await click(editor,'Load preview');
    await editor.getByText(/Snapshot at/).waitFor();
    await w.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    await click(editor,'Present to everyone');
    await editor.getByRole('alert').filter({hasText:/access changed/}).waitFor();
    assert.equal((await state(g)).stage,null);
    await click(editor,'Cancel');
    console.log('PASS voice task chart, tasks, range-only database, drawing, connected slides and revoked workspace scope');
    assert.deepEqual(errors,[]);
  }catch(e){
    console.log('Browser errors',errors,'controls',await h.locator('.ms-stage-editor,.ms-toast').allInnerTexts());
    throw e;
  }
}});

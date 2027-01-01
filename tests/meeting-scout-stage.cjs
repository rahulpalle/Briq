// Run with node tests/meeting-scout-stage.cjs. Chrome profiles share only the
// local room server. Captions and media devices are simulated. Set
// STAGE_VOICE=1 on macOS to require local speech synthesis and playback.
const {chromium}=require('playwright');
const {randomUUID}=require('node:crypto');
const {mkdtemp,rm,readFile}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join:resolvePath}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
  const {createLocalMeeting,synthesize}=await import('../meeting-scout-local.mjs');
  const realVoice=process.env.STAGE_VOICE==='1';
  const dir=await mkdtemp(tmpdir()+'/scout-stage-');
  const errors=[],voice=[],pages=[];
  const research=process.env.SOURCE_PICKER?require('./meeting-source-browser.cjs')():process.env.BRIEFING?require('./meeting-briefing.cjs')():process.env.WEB_RESEARCH?require('./meeting-web-browser.cjs')():null;
  const server=createLocalMeeting({...research?.provider,voice:async(text,signal)=>{
    voice.push(text);
    if(!realVoice)return null;
    const bytes=await synthesize(text,signal);
    if(!signal.aborted)console.log('Local speech',bytes?.length||0,'bytes',text.slice(0,75));
    return bytes;
  },
    meetingArchiveDirectory:dir,collabDirectory:dir+'/collab'});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+server.address().port,key=randomUUID(),secret=randomUUID(),url=base+'/call.html#'+key;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--autoplay-policy=no-user-gesture-required']});
  async function join(name){
    const p=await browser.newPage({viewport:{width:1280,height:832},permissions:['microphone','camera']});
    pages.push(p);p.setDefaultTimeout(12000);
    p.on('pageerror',e=>errors.push(e.stack?.slice(0,300)||e.message));
    await p.context().route('**/*',r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base)return r.abort();
      // Exercise the workspace bootstrap (participant loaded after settings)
      // as well as the direct meeting host bootstrap used by guests.
      if(name==='Host'&&u.pathname==='/call.html')
        return readFile(resolvePath(__dirname,'../src/features/meetings/call.html'),'utf8').then(html=>
          r.fulfill({contentType:'text/html; charset=utf-8',body:html.replace('<head>','<head><meta name="briq-meeting-origin" content="'+base+'">')}));
      if(u.pathname.endsWith('/transcribe')&&r.request().method()==='GET')return r.fulfill({json:{available:false}});
      return r.continue();
    });
    await p.addInitScript(real=>{
      window.SpeechRecognition=window.MeetingCaptionEngine=class{
        start(){window.testRecognizer=this;this.onaudiostart?.();}
        abort(){if(window.testRecognizer===this)window.testRecognizer=null;}
      };
      window.narrations=[];window.spokenOnStage=[];
      new MutationObserver(()=>{
        if(document.querySelector('#ms-tile')?.dataset.state==='Speaking'){
          const title=document.querySelector('.ms-stage-content')?.innerText;
          if(title)spokenOnStage.push(title);
        }
      }).observe(document,{subtree:true,attributeFilter:['data-state']});
      speechSynthesis.speak=u=>{narrations.push(u.text);if(!real){u.onstart?.();u.onend?.();}};
    },realVoice);
    await p.goto(url+(name==='Host'?'~'+secret:''));
    await p.waitForFunction(()=>window.roomScout);
    if(name==='Host')await p.click('#access-public');else await p.fill('#name',name);
    await p.click('#join-submit');await p.locator('#stage').waitFor();await p.click('#chat-button');
    return p;
  }
  const chat=async(p,text)=>{await p.fill('#message',text);await p.press('#message','Enter');};
  const ask=(p,text)=>chat(p,'@Scout '+text);
  const say=(p,text)=>p.evaluate(text=>request('caption',{text,participant:roomScout.sharing(),utterance:crypto.randomUUID(),revision:1}),text);
  const click=(el,label)=>el.getByRole('button',{name:label,exact:true}).click();
  const stage=p=>p.locator('.ms-stage');
  const editor=p=>p.locator('.ms-stage-editor');
  const state=p=>p.evaluate(async()=>(await request('materials')).participant);
  const heard=(p,phrase)=>p.waitForFunction(({phrase,realVoice})=>realVoice?
    spokenOnStage.some(t=>t.includes(phrase))&&!narrations.some(t=>t.includes(phrase)):
    narrations.some(t=>t.includes(phrase)),{phrase,realVoice});
  const download=async(p,el,label)=>{
    const file=p.waitForEvent('download');await click(el,label);const saved=await file;
    if(label==='Download slides')assert.match(saved.suggestedFilename(),/\.pptx$/i);
    if(process.env.SHOTS&&label==='Download slides')await saved.saveAs(resolvePath(process.env.SHOTS,saved.suggestedFilename().startsWith('Operations update')?'manual.pptx':'meeting-test.pptx'));
    return readFile(await saved.path(),'utf8');
  };
  const shot=async(p,name)=>{if(process.env.SHOTS)await p.screenshot({path:process.env.SHOTS+'/'+name+'.png'});};
  try{
    if(realVoice)assert.ok((await synthesize('Ready to present.',undefined,true))?.length>44,'Local voice warm-up');
    const result=await fetch(base+'/api/meetings/'+key+'/reserve',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({secret})});
    assert.equal(result.status,200);
    const h=await join('Host'),g=await join('Maya');
    if(research)await h.evaluate(()=>localStorage.setItem('synchronous.assistantModel','gpt-5.4'));
    await ask(h,'join');await g.locator('#ms-tile').waitFor();
    if(process.env.SCOUT_FRAMES){
      // Use a local animated fixture as a display. Never request an OS picker.
      await h.bringToFront();
      await h.evaluate(()=>{
        window.displays=[];
        navigator.mediaDevices.getDisplayMedia=async opts=>{
          if(opts.audio!==false)throw Error('Audio should never be requested');
          const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
          const stream=canvas.captureStream(12);
          const start=performance.now();
          const timer=setInterval(()=>{
            ctx.fillStyle=performance.now()-start<1200?'red':'blue';
            ctx.fillRect(0,0,canvas.width,canvas.height);
            if(!stream.active)clearInterval(timer);
          },60);
          displays.push(stream);
          return stream;
        };
      });
      await ask(h,'compare changes on my screen');
      const dialog=h.getByRole('dialog',{name:'Compare two screen snapshots'});
      await dialog.waitFor();
      assert.equal(await h.evaluate(()=>displays.length),0);
      await click(dialog,'Cancel');
      await dialog.waitFor({state:'hidden'});
      assert.equal(await h.evaluate(()=>displays.length),0);
      await ask(h,'compare changes on my screen');
      await click(dialog,'Capture two images');
      const frame=h.frameLocator('.ms-preview iframe');
      await frame.getByLabel(/Remove attachment Meeting snapshot 2.jpg/).waitFor({timeout:25000});
      assert.equal(await frame.getByLabel(/Remove attachment Meeting snapshot/).count(),2);
      assert.equal(await h.evaluate(()=>displays.length===1&&!displays[0].active),true);
      const different=await frame.locator('#assistant-prompt').evaluate(()=>{
        const previews=[...assistantAttachments.values()].map(row=>row.image);
        return previews.length===2&&previews.every(Boolean)&&previews[0]!==previews[1];
      });
      assert.ok(different,'Private Scout must receive two distinct fixture images');
      assert.match(await frame.locator('#assistant-prompt').inputValue(),/Compare the first and second/);
      assert.equal(await g.locator('.ms-preview iframe').count(),0);
      assert.deepEqual(errors,[]);
      console.log('PASS explicit approval, separate frames, stopped capture and private unsent review');
      return;
    }
    if(research)return await research.check({h,g,ask,chat,state,click,download,shot,errors,base,join,say,heard});
    if(process.env.LIVE_VISUALS)return await require('./meeting-live-visuals.cjs')({h,g,join,chat,ask,say,shot,state,click,download,errors});
    await chat(h,'We decided to launch "Orchid", Friday.');
    await chat(g,'I will finish the design tomorrow.');
    await h.locator('#messages').getByText(/finish the design/).first().waitFor();
    await ask(h,'show meeting decisions and actions in a table');
    const report=h.locator('.ms-report').first();
    await report.locator('table').waitFor();
    assert.match(await report.innerText(),/Decision/);
    assert.match(await report.innerText(),/finish the design/);
    const csv=await download(h,report,'Download CSV');
    assert.match(csv,/""Orchid"", Friday/);assert.match(csv,/"Action","Maya"/);
    await ask(h,'chart the meeting decisions');
    await g.locator('.ms-report meter[aria-label=Host]').first().waitFor();
    assert.equal(await g.locator('.ms-report meter[aria-label=Maya]').count(),0);
    await ask(h,'show a table of action items');
    await g.locator('.ms-report table').nth(1).waitFor();
    const actions=await g.locator('.ms-report table').nth(1).innerText();
    assert.match(actions,/finish the design/);assert.doesNotMatch(actions,/Orchid/);
    await ask(h,'create a chart "Launch activity"');
    const card=h.locator('.ms-card[data-kind=chart]').first();
    await card.getByLabel('Edit draft').click();
    await card.getByLabel('Row 1 column 2').fill('17');
    await click(card,'Present');
    assert.match(await editor(h).getByLabel('Content',{exact:true}).inputValue(),/\t17/);
    await click(editor(h),'Present to everyone');
    await stage(g).getByText('17',{exact:true}).first().waitFor();
    await click(stage(h),'Stop presenting');await stage(g).waitFor({state:'hidden'});
    console.log('PASS decisions chart, action table, CSV contents and edited chart draft on guest stage');

    await h.waitForFunction(()=>document.querySelector('.ms-workspace')?.contentWindow?.meetingStageSources);
    const workspace=h.frames().find(f=>f.url()===base+'/meetings');
    const months=await workspace.evaluate(()=>{
      const year=new Date().getFullYear(),m=Math.floor(new Date().getMonth()/3)*3;
      const date=n=>year+'-'+String(n+1).padStart(2,'0')+'-02';
      const sheet=create('Sheet','Pipeline',[['Internal ID','Date','Sales'],['private-only',date(m),'$1,250.50'],
        ['B',date(m+1),'3600'],['C',date(m),'49.50'],['D',date(m+2),'2200'],['E',(year-1)+'-01-10','987654']]);
      const slides=create('Slide','Rollout plan',[['Launch','Start with pilots','cover','',{speakerNotes:'Private notes'}],
        ['Feedback','Gather team input','columns','Read comments',{background:'ECF4FE',color:'192344',accent:'247A61',font:'Georgia',speakerNotes:'For presenter eyes only'}],['Ship','Publish changes']]);
      if(!save([...files,sheet,slides]))throw Error('Could not seed workspace');
      return [m,m+1,m+2].map(i=>new Date(year,i,1).toLocaleString('en-US',{month:'long'}));
    });
    if(!await h.evaluate(()=>state().audio))await h.click('#audio');
    await h.waitForFunction(()=>state().audio&&roomScout.sharing());
    await say(h,"Hey Scout, show us a dashboard of this quarter's sales.");
    await click(h.locator('.ms-control'),'Review content');
    await click(editor(h),'Present to everyone');
    await editor(h).getByRole('alert').filter({hasText:/Choose a source/}).waitFor();
    assert.deepEqual(await h.evaluate(()=>{
      const errors=[];
      for(const row of [['2026-02-30','123'],['2025-03-01','100'],['2026-01-01','N/A']]){
        try{stageQuarter([row],0,1,new Date(2026,0,1));}catch(e){errors.push(e.message);}
      }
      return errors;
    }),['Use dates in YYYY-MM-DD format for the current quarter.','No sales rows for the current calendar quarter.',
      'Use a number for every value. Check missing rows and separators.']);
    await editor(h).getByLabel('Source').selectOption({label:'Sheet · Pipeline'});
    const body=editor(h).getByLabel('Content',{exact:true});
    assert.equal(await body.inputValue(),months.map((m,i)=>m+'\t'+[1300,3600,2200][i]).join('\n'));
    assert.equal((await state(g)).stage,null);
    await click(editor(h),'Present to everyone');
    for(const p of [h,g]){
      await stage(p).getByText('7,100',{exact:true}).waitFor();
      await heard(p,'7,100');
      assert.equal(await stage(p).locator('.ms-point').count(),3);
    }
    const snapshot=await state(g);
    assert.doesNotMatch(JSON.stringify(snapshot),/private-only|987654|Pipeline/);
    assert.equal(voice.filter(t=>t.includes('7,100')).length,1);
    assert.equal(await g.evaluate(v=>request('participant',{op:'stage',action:'stop',revision:v.stageRevision,id:v.id}).catch(e=>e.status),snapshot),403);
    assert.equal(await stage(g).getByRole('button',{name:'Stop presenting'}).count(),0);
    await click(stage(g),'Full screen');
    await g.waitForFunction(()=>document.fullscreenElement||document.querySelector('.ms-stage.ms-expanded'));
    await shot(g,'guest-dashboard');await click(stage(g),'Minimize');
    await stage(g).waitFor({state:'hidden'});assert.equal(await stage(h).isVisible(),true);
    await click(stage(h),'Line');
    await g.click('.ms-restore');await stage(g).locator('polyline').waitFor({state:'attached'});
    await stage(h).locator('.ms-point').nth(1).click();
    await stage(g).locator('.ms-point[aria-pressed=true]').filter({hasText:months[1]}).waitFor();
    await shot(h,'host-graph');
    await ask(g,'What is the total sales?');
    await g.locator('#messages').getByText(/Total Sales: 7,100/).waitFor();
    await ask(h,'highlight '+months[2]);
    await stage(g).locator('.ms-point[aria-pressed=true]').filter({hasText:months[2]}).waitFor();
    await ask(h,'Which month had the highest sales?');
    await stage(g).locator('.ms-point[aria-pressed=true]').filter({hasText:months[1]}).waitFor();
    await g.locator('#messages').getByText(/Highest Sales: 3,600/).waitFor();
    await ask(h,'switch to a table');
    await stage(g).locator('[data-view=table]').waitFor();
    await click(stage(h),'Line');await stage(g).locator('[data-view=line]').waitFor();
    assert.equal(await h.evaluate(v=>request('participant',{op:'stage',action:'stop',revision:v.stageRevision,id:v.id}).catch(e=>e.status),snapshot),403);
    await click(stage(h),'Edit');
    await body.fill('Missing,');
    await click(editor(h),'Update for everyone');
    await editor(h).getByRole('alert').filter({hasText:/number/}).waitFor();
    await stage(g).getByText('7,100',{exact:true}).waitFor();
    await body.fill(months[0]+'\t1300\n'+months[1]+'\t3600\n'+months[2]+'\t2500');
    await click(editor(h),'Update for everyone');
    await stage(g).getByText('7,400',{exact:true}).waitFor();
    const late=await join('Noah');await stage(late).getByText('7,400',{exact:true}).waitFor();
    assert.deepEqual((await state(late)).stage,(await state(g)).stage);
    await late.setViewportSize({width:390,height:844});await late.click('#close-panel');
    await shot(late,'mobile-graph');
    assert.ok(await stage(late).evaluate(el=>el.scrollWidth<=el.clientWidth));
    assert.match(await download(g,stage(g),'Download CSV'),new RegExp(months[2]+'",2500'));
    await click(stage(h),'Save to Artifacts');await stage(h).getByText('Saved to Artifacts').waitFor();
    assert.ok(await workspace.evaluate(()=>files.some(f=>f.scoutArtifact&&f.type==='Chart'&&validChartReport(f.content)&&f.content.rows[2]?.[1]==='2500')));
    console.log('PASS sales voice request, private review, narration, shared full screen, graph updates, Q&A, late join, CSV, artifact and permissions');

    await ask(h,'present slides to everyone');await click(h.locator('.ms-control'),'Review content');
    await editor(h).getByLabel('Source').selectOption({label:'Slide · Rollout plan'});
    await click(editor(h),'Present to everyone');
    for(const p of pages)await stage(p).getByText('Start with pilots').waitFor();
    await click(stage(h),'Next slide');
    for(const p of pages){
      const slide=stage(p).locator('.ms-slide[data-layout=columns]');
      await slide.getByText('Gather team input',{exact:true}).waitFor();
      await slide.getByText('Read comments',{exact:true}).waitFor();
      assert.equal(await slide.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(236, 244, 254)');
      assert.equal(await slide.locator('p').count(),2);
    }
    assert.doesNotMatch(JSON.stringify(await state(g)),/Private notes|For presenter eyes only/);
    for(const p of [h,g]){
      const box=await stage(p).boundingBox(),bar=await stage(p).locator('.ms-stage-bottom').boundingBox();
      assert(bar.y+bar.height<=box.y+box.height+1,'Slide controls must remain visible');
      const slide=await stage(p).locator('.ms-slide').boundingBox();
      assert(Math.abs(slide.width/slide.height-16/9)<0.01,'Widescreen proportions');
    }
    await shot(g,'two-columns');
    await say(h,'Hey Scout, next slide.');
    for(const p of pages){
      await stage(p).getByText('Publish changes').waitFor();
      await heard(p,'Slide 3 of 3');
    }
    await shot(g,'guest-slides');
    await ask(g,'previous slide');
    await g.locator('.ms-toast').filter({hasText:/Only the host/}).waitFor();
    await click(stage(h),'Previous slide');
    await stage(g).getByText(/Gather team input/).waitFor();
    // A direct guest link cannot load a signed-in workspace.
    const lookups=[];
    await g.route('**/meetings',route=>{lookups.push(route.request().url());return route.abort();});
    const deck=await download(g,stage(g),'Download slides');
    assert.deepEqual(lookups,[],'Slide download should only use the shared stage');
    assert.equal(deck.slice(0,2),'PK');
    for(const text of ['ppt/slides/slide3.xml','Start with pilots','Gather team input','Read comments','Publish changes'])assert.ok(deck.includes(text),text);
    assert.doesNotMatch(deck,/Private notes|For presenter eyes only/);
    for(const text of ['name="Left column"','name="Right column"','ECF4FE','192344','247A61','Georgia'])assert.ok(deck.includes(text),text);
    assert.equal(await stage(g).locator('.ms-slide-jump').count(),0);
    await click(stage(h),'Save to Artifacts');await stage(h).getByText('Saved to Artifacts').waitFor();
    assert.ok(await workspace.evaluate(()=>files.some(f=>f.scoutArtifact&&f.type==='Slide'&&f.content[2]?.[0]==='Ship')));
    assert.ok(await workspace.evaluate(()=>files.some(f=>f.scoutArtifact&&f.type==='Slide'&&f.content[1][2]==='columns'&&f.content[1][3]==='Read comments'&&f.content[1][4]?.background==='ECF4FE')));
    await click(stage(h),'Edit');
    const review=editor(h);
    await review.getByLabel('Right column').waitFor();
    await click(review,'Duplicate');
    await review.getByLabel('Slide heading').fill('Next review');
    await review.getByLabel('Right column').fill('Confirm timing');
    await review.getByLabel('Design').selectOption('Midnight');
    await click(review,'Move down');
    await click(review,'Delete slide');
    await click(review,'Undo');
    assert.equal(await review.getByLabel('Slide heading').inputValue(),'Next review');
    assert.equal(await stage(g).getByText('Next review').count(),0);
    await review.getByLabel('Text weight').selectOption('Bold');
    await click(review,'Apply design to all');
    await review.getByLabel('Current slide').selectOption('1');
    assert.equal(await review.getByLabel('Design').inputValue(),'Midnight');
    await click(review,'Undo');
    await click(review,'Redo');
    await click(review,'Undo');
    assert.equal(await review.getByLabel('Current slide').inputValue(),'3');
    assert.equal(await review.getByLabel('Text weight').inputValue(),'Bold');
    await shot(h,'private-editor');
    await click(review,'Update for everyone');
    for(const p of pages)await stage(p).getByText('Confirm timing',{exact:true}).waitFor();
    await stage(h).getByLabel('Go to slide').selectOption('0');
    await stage(g).getByText('Start with pilots').waitFor();
    await stage(h).getByRole('button',{name:'Next slide'}).focus();
    await h.keyboard.press('ArrowRight');
    await stage(g).getByText('Read comments').waitFor();
    await ask(h,'go to slide four');
    await stage(late).getByText('Confirm timing').waitFor();
    const changed=await download(g,stage(g),'Download slides');
    assert(changed.includes('ppt/slides/slide4.xml')&&changed.includes('Confirm timing')&&changed.includes('111F39'));
    assert.doesNotMatch(changed,/Private notes|For presenter eyes only/);
    await ask(h,'stop presenting');
    for(const p of pages)await stage(p).waitFor({state:'hidden'});
    await ask(h,'present slides to everyone');await click(h.locator('.ms-control'),'Review content');
    const blank=editor(h);
    await blank.getByLabel('Presentation title').fill('Operations update');
    await click(blank,'Edit individual slides');
    await blank.getByLabel('Slide heading').fill('Today');
    await click(blank,'Add slide');
    await blank.getByLabel('Slide heading').fill('Timeline');
    await blank.getByLabel('Layout',{exact:true}).selectOption('columns');
    await blank.getByLabel('Slide text').fill('Many details '.repeat(30));
    await blank.getByText(/Long text may wrap/).waitFor();
    await blank.getByLabel('Slide text').fill('Start Monday');
    await blank.getByLabel('Right column').fill('Finish Friday');
    await blank.getByLabel('Text alignment').selectOption('Right');
    await blank.getByLabel('Typeface').selectOption('Verdana');
    await click(blank,'Present to everyone');
    await stage(g).getByText('Today',{exact:true}).waitFor();
    await click(stage(h),'Next slide');
    for(const p of pages)await stage(p).getByText('Finish Friday').waitFor();
    const manual=await download(g,stage(g),'Download slides');
    assert.ok(manual.includes('Start Monday')&&manual.includes('Finish Friday')&&manual.includes('Verdana'));
    assert.ok(!manual.includes('Many details')&&!manual.includes('Confirm timing'));
    await ask(h,'stop presenting');
    for(const p of pages)await stage(p).waitFor({state:'hidden'});
    console.log('PASS created a new deck, checked text overflow guidance, formatting, starting slide and guest download');
    await ask(h,'present a chart of meeting decisions');await click(h.locator('.ms-control'),'Review content');
    await h.waitForFunction(()=>document.querySelector('.ms-stage-editor textarea')?.value==='Host\t1');
    await click(editor(h),'Present to everyone');
    await stage(late).getByRole('button',{name:'Host · 1'}).waitFor();
    await ask(h,'leave');
    for(const p of pages)await stage(p).waitFor({state:'hidden'});
    await h.evaluate(()=>request('end',{}));
    const archive=base+'/api/meetings/'+key+'/archive',headers={'x-meeting-archive':secret};
    const read=path=>fetch(archive+path,{headers});
    const {sessions}=await (await read('')).json();
    const path='/'+sessions[0].id;
    const {scoutArtifacts}=await (await read(path+'/summary')).json();
    const find=title=>scoutArtifacts.filter(item=>item.data.title===title&&item.state==='Presented');
    assert.equal(find('Operations update').length,1);
    assert.equal(find('Rollout plan').length,1);
    assert.match(JSON.stringify(find('Rollout plan')),/Confirm timing/);
    assert.doesNotMatch(JSON.stringify(scoutArtifacts),/Private notes|For presenter eyes only|private-only|\b987654\b/);
    const zip=Buffer.from(await (await read(path)).arrayBuffer());
    assert.ok(zip.includes('Finish Friday')&&zip.includes('Confirm timing'));
    console.log('PASS final shared versions in organizer archive and ZIP after stopping and leaving.');
    assert.deepEqual(errors,[]);
    console.log('PASS synchronized slides, voice and button navigation, slide narration, artifact, download and room cleanup');
  }catch(error){
    for(const p of pages)console.log(await p.evaluate(()=>[narrations,spokenOnStage.length,...['.ms-toast','.ms-control','.ms-stage-error','.ms-stage','#messages'].map(s=>document.querySelector(s)?.innerText.slice(-200))]).catch(()=>null));
    console.log(errors);throw error;
  }finally{await browser.close();server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});

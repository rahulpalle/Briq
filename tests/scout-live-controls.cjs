const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');

async function test(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const modelInputs=[];
  let resume,started;
  const pending=new Promise(done=>{resume=done;});
  const requested=new Promise(done=>{started=done;});
  const handler=createWorkspaceHandler({apiKey:'fixture',models:['fixture'],anthropicKey:'',geminiKey:'',
    queryModel:async(_,opts)=>{
      const input=JSON.parse(opts.body).input.at(-1).content;
      modelInputs.push(input);
      const prompt=input.split('User request:\n').at(-1);
      const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      const invoke=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
      const action=(operation,id='',value='')=>invoke('use_briq_control',{operation,id,value});
      if(prompt.startsWith('Use the visible controls')){
        if(!context.steps.length)return action('list');
        if(context.steps.length===1){
          const {controls}=JSON.parse(context.steps[0].result);
          const field=controls?.find(c=>c.pane==='Tasks' && c.label==='Show tasks');
          if(field)return action('choose',field.id,prompt.endsWith('Completed')?'Completed':'Active');
        }
      }
      if(prompt.startsWith('Prepare a project')){
        return invoke('run_workspace_actions',{continueTask:false,actions:[
          {action:'create_folder',name:'QA release'},
          {action:'add_task',folder:'QA release',title:'Share findings',assignee:'Sam',due:'2027-01-08'},
          {action:'schedule_event',title:'Review findings',start:'2027-01-08T10:00',end:'2027-01-08T10:30'}
        ]});
      }
      if(prompt==='Plan my day'){started();await pending;}
      return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Finished.'}]}]});
    }});
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const errors=[],writes=[];
  const base='http://127.0.0.1:'+server.address().port;
  let browser,page;
  try{
    browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
    page=await browser.newPage({viewport:{width:1440,height:900},colorScheme:'dark'});
    page.setDefaultTimeout(22000);
    page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message)});
    await page.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==base)return route.abort();
      if(url.pathname.startsWith('/api/accounts/')){
        if(req.method()==='POST')writes.push(url.pathname);
        return route.fulfill({json:{}});
      }
      if(url.pathname==='/api/scout-voice'){
        const wav=Buffer.alloc(9644);
        Buffer.from('52494646a40c000057415645666d74201000000001000100803e0000007d00000200100064617461800c0000','hex').copy(wav);
        wav.writeUInt32LE(wav.length-8,4);wav.writeUInt32LE(wav.length-44,40);
        return route.fulfill({json:{sound:wav.toString('base64')}});
      }
      return route.continue();
    });
    await page.addInitScript(()=>{
      window.scoutVoiceEnabled=true;
      window.AudioWorkletNode=class extends AudioWorkletNode{
        constructor(...args){super(...args);window.clip=type=>this.port.onmessage({data:{type,audio:new Int16Array(4000)}});}
      };
      navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream;
    });
    await page.goto(base+'/chat/new',{waitUntil:'domcontentloaded',timeout:45000});
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','fixture');
    });
    const call=page.locator('#scout-voice');
    const pane=name=>call.locator('iframe[data-scout-view="'+name+'"]').contentFrame();
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    await call.locator('.voice-full').click();
    await page.locator('#scout-voice[data-view=Fullscreen]').waitFor();
    const type=text=>call.evaluate((d,value)=>{
      const form=d.querySelector('footer form');form.querySelector('input').value=value;form.requestSubmit();
    },text);
    const approve=name=>call.getByRole('button',{name,exact:true}).click();
    const done=()=>call.locator('.voice-caption').filter({hasText:'Finished.'}).waitFor();
    const visible=()=>call.locator('iframe[data-scout-view]:visible').evaluateAll(fs=>fs.map(f=>f.dataset.scoutView).sort());
    const request=async value=>{
      await type('Use the visible controls to change the task filter to '+value);
      await call.locator('.voice-detail').filter({hasText:'CRM, Tasks, Bots'}).waitFor();
      await approve('Show controls');
      await call.locator('.voice-detail').filter({hasText:'In Tasks, choose'}).waitFor();
    };
    await type('Use the visible controls to tell me what is available');
    await done();
    assert.match(modelInputs.at(-1),/No call screen is selected yet/);
    assert.doesNotMatch(modelInputs.at(-1),/Open a workspace app or file first/);
    assert.deepEqual(await visible(),[]);
    assert.equal(await page.locator('[data-live-scout-tab]').count(),1);
    console.log('PASS first-turn control discovery from a blank chat without a workspace app');
    await type('Show CRM and Tasks and Bots');
    const filter=pane('Tasks').locator('.pane-location select');
    await filter.waitFor();
    await request('Completed');
    assert.equal(await filter.inputValue(),'Stream');
    await approve('Apply');
    await done();
    assert.equal(page.url(),base+'/call');
    const parent=base+'/chat/'+await page.evaluate(()=>assistantConversation().id);
    assert.match(new URL(parent).pathname,/^\/chat\/[0-9a-f-]+$/);
    assert.equal(await filter.inputValue(),'Completed');
    assert.match(modelInputs.at(-1).replaceAll('\\"','"'),/"dispatched":"Show tasks","verified":true/);
    assert.doesNotMatch(modelInputs.at(-1),/Run Research analyst/);
    console.log('PASS live control discovery, approval, native selection and read-back');
    await request('Active');
    await filter.evaluate(el=>{el.value='Queue';el.dispatchEvent(new Event('change',{bubbles:true}));});
    await approve('Apply');
    await call.locator('.voice-caption').filter({hasText:/changed|select a current/i}).waitFor();
    assert.notEqual(await filter.inputValue(),'Active');
    console.log('PASS changed control rejected after approval');
    await type('Show only bots');
    await type('Search bots for research');
    await call.locator('.voice-caption').filter({hasText:'Search applied in Bots'}).waitFor();
    await pane('Bots').locator('.scout-pointed.agents-open').waitFor();
    await type('Explain what that one does');
    await done();
    assert.match(modelInputs.at(-1),/selectedItem.*Research analyst/);
    await type('Plan my day');
    await Promise.race([requested,page.waitForTimeout(25000).then(()=>{throw Error('No agent request');})]);
    assert.deepEqual(await visible(),['Calendar','Tasks']);
    await call.locator('.voice-back').click();
    await call.locator('.voice-restore').waitFor();
    resume();
    await page.waitForFunction(()=>document.querySelector('.voice-caption').textContent==='Finished.');
    assert.equal(await call.getAttribute('data-view'),'Miniplayer');
    assert.equal(page.url(),parent);
    assert.deepEqual(await visible(),['Calendar','Tasks']);
    await call.locator('.voice-restore').click();
    await call.locator('.voice-full').click();
    await pane('Calendar').locator('.calendar-controls').waitFor();
    assert.deepEqual(await visible(),['Calendar','Tasks']);
    console.log('PASS selected record, automatic screen choices and background answer');
    const taskSearch=pane('Tasks').locator('input[placeholder="Search tasks"]');
    await taskSearch.evaluate(input=>{
      input.value='Unrelated previous search';input.dispatchEvent(new Event('input',{bubbles:true}));
    });
    await type('Prepare a project with tasks and a calendar event for the findings');
    await call.locator('.voice-caption').filter({hasText:'QA release'}).waitFor();
    await pane('Tasks').getByText('Share findings',{exact:true}).first().waitFor();
    await pane('Calendar').locator('.fc-list-event:visible').filter({hasText:'Review findings'}).waitFor();
    assert.equal(await filter.inputValue(),'All');
    assert.equal(await taskSearch.inputValue(),'');
    await type('Show tasks and calendar');
    assert.deepEqual(await visible(),['Calendar','Tasks']);
    assert.equal(await pane('Tasks').locator('.preview-task-row').filter({hasText:'Share findings'}).count(),1);
    assert.equal(await pane('Calendar').locator('.fc-list-event:visible').filter({hasText:'Review findings'}).count(),1);
    assert.equal(page.url(),parent);
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    await call.locator('.end-voice').click();
    console.log('PASS one saved project, task and calendar event via native tools');
  }catch(error){
    console.error(await page?.locator('iframe[data-scout-view]:visible').evaluateAll(fs=>fs.map(f=>
      [f.dataset.scoutView,f.contentDocument.location.pathname,f.contentDocument.querySelector('main')?.innerText.slice(0,165)])).catch(()=>null));
    console.error(await page?.locator('#scout-voice').innerText().then(t=>t.slice(-380)).catch(()=>null));
    throw error;
  }finally{resume();await browser?.close();server.close();}
}
test().catch(error=>{console.error(error);process.exitCode=1;});

const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdir}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  const calls=[],pending=[];
  let unavailable=0;
  const steps=['Check the monthly seat prices','Compare the team plans','Save the comparison and draft an email'];
  const tool=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  const plan=(remaining,mode)=>tool('work_plan',{title:'Team pricing review',mode,remaining,check:'Verify the price difference against the source figures.'});
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(_,opts)=>{
    const payload=JSON.parse(opts.body),input=payload.input.at(-1).content;
    if(!input.includes('Workspace context (data):'))return Response.json({output_text:'Team pricing review'});
    const context=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
    calls.push({input,context});
    if(unavailable>0 && context.steps.length){
      unavailable--;
      return Response.json({error:{message:'Temporarily unavailable'}},{status:503});
    }
    if(!context.steps.length)return plan(steps,'review');
    if(context.steps.length===1)return new Promise(resolve=>pending.push(()=>resolve(tool('check_calculation',{operation:'sum',values:[42,-39]}))));
    if(context.steps.length===2)return plan(context.plan.remaining.slice(1),'update');
    if(context.steps.length===3 && !input.includes('Mention the quarterly rate'))return new Promise(resolve=>pending.push(()=>resolve(tool('check_calculation',{operation:'sum',values:[9,0]}))));
    if(context.steps.length===3)return tool('check_calculation',{operation:'sum',values:[3,3,3]});
    if(context.steps.length===4)return plan(context.plan.remaining.slice(1),'update');
    if(context.steps.length===5)return tool('run_workspace_actions',{actions:[
      {action:'write_file',fileType:'Chart',name:'Price comparison',text:JSON.stringify([['Plan','Monthly price'],['Team',39],['Median',42]])},
      {action:'create_note',name:'Pricing brief',text:'Team pricing\n\nOur rate is $3 below the median per seat each month.\n\nQuarterly cost\n\nThat saves $9 per seat per quarter.'},
      {action:'draft_email',to:'product@example.test',subject:'Team plan pricing',body:'Our Team plan costs $39 per seat each month, $3 below the median. That saves $9 per seat per quarter.'}
    ],continueTask:true});
    if(context.steps.length===6)return plan([],'update');
    return Response.json({output:[{content:[{type:'output_text',text:'The Team plan costs **$3 less per seat** each month than the median. That saves $9 per seat per quarter.'}]}]});
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const page=await browser.newPage({viewport:{width:1250,height:940},deviceScaleFactor:1.5,reducedMotion:'reduce'});
    page.setDefaultTimeout(8000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',route=>route.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded'});
    await require('./delegate-scout.cjs')(page);
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','fixture');
    });
    const start=()=>page.evaluate(()=>{window.running=sendAssistantMessage('Audit pricing at $42 vs $39 per seat, save a pricing brief and comparison, and draft an email for product@example.test. Show the plan first.');});
    const card=page.locator('#assistant-thread .scout-run');
    const reply=page.locator('#assistant-thread .assistant-assistant').last();
    const click=name=>card.getByRole('button',{name,exact:true}).click();
    const shot=async (name,target=card)=>{
      if(!proof)return;
      await page.mouse.move(0,0);
      for(const theme of ['light','dark']){
        await page.evaluate(theme=>synchronousTheme.set(theme),theme);
        await target.screenshot({path:join(proof,name+'-'+theme+'.png'),animations:'disabled'});
      }
    };
    const waitForCall=async()=>{
      for(let i=0;i<120 && !pending.length;i++)await new Promise(resolve=>setTimeout(resolve,50));
      assert.ok(pending.length,'Missing inference, calls '+calls.length+' '+await page.locator('#assistant-thread').innerText());
    };
    try{
      await start();
      await card.getByText('Team pricing review').waitFor();
      await shot('agent-plan');
      assert.equal(calls.length,1);
      await click('Cancel');
      await page.evaluate(()=>window.running);
      assert.equal(calls.length,1);
      await start();
      await click('Edit plan');
      await card.locator('textarea').fill([steps[0],'Compare monthly costs',steps[2]].join('\n'));
      await shot('edit-plan');
      await click('Done');
      await click('Run plan');
      await waitForCall();
      assert.match(calls.at(-1).input,/Compare monthly costs/);
      assert.equal(calls.at(-1).context.plan.remaining[1],'Compare monthly costs');
      await click('Pause');
      pending.shift()();
      await card.getByText('Paused',{exact:true}).waitFor();
      assert.equal(await card.locator('.scout-run-spinner:visible').count(),0);
      const paused=calls.length;
      await shot('paused');
      assert.equal(calls.length,paused);
      await click('Resume');
      await waitForCall();
      await card.locator('.current').getByText('Compare monthly costs').waitFor();
      assert.doesNotMatch(await card.innerText(),/\b\d+ of \d+\b/i);
      assert.equal(await card.locator('li[aria-current=step]').count(),1);
      assert.equal(await card.locator('.scout-run-header > svg,progress').count(),0);
      assert.equal(await card.locator('.scout-run-spinner').count(),1);
      assert.equal(await card.locator('li:nth-child(2)[aria-current=step] .scout-run-indicator .scout-run-spinner').count(),1);
      assert.equal(await card.locator('.complete .scout-run-indicator svg').count(),1);
      assert.equal(await card.locator('li:last-child :is(summary,svg,.scout-run-spinner)').count(),0);
      assert.ok(await card.locator('li').evaluateAll(rows=>rows.every(li=>getComputedStyle(li).listStyleType==='none')));
      const more=card.locator('.complete details');
      await more.locator('summary').focus();
      await page.keyboard.press('Enter');
      assert.deepEqual(await more.locator('.scout-run-detail:visible').allTextContents(),['Checked the calculation']);
      await shot('detail');
      await page.keyboard.press('Enter');
      assert.equal(await more.locator('.scout-run-detail:visible').count(),0);
      assert.ok(await card.evaluate(c=>[c,c.querySelector('.scout-run-header')].every(el=>
        getComputedStyle(el).backgroundColor==='rgba(0, 0, 0, 0)')));
      assert.equal(await card.locator('.current .scout-run-label').evaluate(e=>getComputedStyle(e).animationName),'none');
      assert.equal(await page.locator('#assistant-thread .scout-chat-work').count(),0);
      const elapsed=card.locator('[data-scout-clock]');
      const first=await elapsed.innerText();
      await page.waitForFunction(first=>document.querySelector('.scout-run [data-scout-clock]')?.textContent!==first,first);
      assert.match(await elapsed.innerText(),/\d+s/);
      const live=await page.evaluate(()=>liveScoutRequests().find(row=>row.planned));
      assert.equal(live.stepCount,1);
      assert.equal(live.usage.requests,3);
      assert.equal(live.usage.measured,0);
      await shot('running');
      await page.setViewportSize({width:340,height:850});
      await shot('narrow',card);
      assert.ok(await card.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.setViewportSize({width:1250,height:940});
      await click('Collapse plan');
      assert.equal(await card.locator('li:visible').count(),0);
      assert.equal(await card.locator('.scout-run-spinner:visible').count(),1);
      assert.doesNotMatch(await card.innerText(),/\b\d+ of \d+\b/i);
      await click('Expand plan');
      await click('Steer');
      await page.locator('#assistant-prompt').fill('Mention the quarterly rate');
      await page.locator('#assistant-prompt').press('Enter');
      pending.shift()();
      await page.evaluate(()=>window.running);
      assert.ok(calls.some(row=>row.input.includes('Mention the quarterly rate')));
      assert.equal(await card.count(),0);
      await reply.getByRole('button',{name:'View changes'}).waitFor();
      assert.equal(await reply.locator('.scout-file-card').count(),3);
      assert.match(await reply.innerText(),/2 files saved · 1 draft/);
      await reply.locator('.grid-note-page').waitFor();
      const log=reply.locator('.scout-worklog > details');
      assert.match(await log.locator(':scope > summary').innerText(),/^Worked for /);
      assert.equal(await log.locator(':scope > summary svg:not(.st-up)').count(),0);
      assert.equal(await log.locator('li:visible').count(),0);
      await log.locator(':scope > summary').click();
      assert.deepEqual(await log.locator('.st-completed-steps li:visible .scout-run-label').allTextContents(),[steps[0],'Compare monthly costs',steps[2]]);
      assert.equal(await log.locator('.st-completed-steps .scout-run-indicator svg').count(),3);
      const firstStep=log.locator('.st-completed-steps li').first();
      await firstStep.locator('summary').click();
      assert.deepEqual(await firstStep.locator('.scout-run-detail:visible').allTextContents(),['Checked the calculation']);
      await log.locator(':scope > summary').click();
      assert.doesNotMatch(await reply.innerText(),/View receipt|Review email|Nothing sent/);
      await shot('completed',reply);
      await reply.getByRole('button',{name:'View changes'}).click();
      await shot('changes',reply);
      await page.setViewportSize({width:390,height:850});
      assert.ok(await reply.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.setViewportSize({width:1250,height:940});
      assert.equal(await page.evaluate(()=>files.filter(f=>f.name==='Pricing brief').length),1);
      await start();
      unavailable=2;
      await click('Run plan');
      await click('Retry step');
      await waitForCall();
      await click('Stop');
      pending.shift()();
      await page.evaluate(()=>window.running);
      assert.equal(await card.count(),0);
      assert.equal(await page.evaluate(()=>files.filter(f=>f.name==='Pricing brief').length),1);
      assert.deepEqual(errors,[]);
      console.log('PASS plan, edited execution, pause and resume, collapse, steer, receipt, cancel and stop');
      const ids=await page.evaluate(()=>{
        const notes=['Launch brief','Launch brief copy','Similar brief'].map((name,index)=>({
          ...create('Note',name,'Launch Friday.'+(index===2?' Final':'')),updated:Date.now()+index
        }));
        if(!save([...files,...notes]))throw Error('Fixture save failed');
        return notes.map(note=>note.id);
      });
      const scan=()=>page.evaluate(()=>sendAssistantMessage('Find duplicate files'));
      const choose=async()=>{
        await reply.locator('.scout-audit input').first().check();
        await reply.getByRole('button',{name:'Review 1 selected'}).click();
      };
      const states=()=>page.evaluate(ids=>ids.map(id=>!!files.find(f=>f.id===id).trash),ids);
      const review=page.locator('.scout-review');
      await scan();
      assert.equal(await reply.locator('.scout-audit input').count(),1);
      await choose();
      await shot('audit',reply);
      await shot('cleanup',review);
      await review.getByRole('button',{name:'Cancel'}).click();
      assert.deepEqual(await states(),[false,false,false]);
      await reply.getByRole('button',{name:'Review 1 selected'}).click();
      await review.getByRole('button',{name:'Move to Trash'}).click();
      await reply.getByRole('button',{name:'View changes'}).waitFor();
      assert.deepEqual(await states(),[false,true,false]);
      await reply.getByRole('button',{name:'Undo',exact:true}).click();
      await reply.getByText('Undone',{exact:true}).waitFor();
      assert.deepEqual(await states(),[false,false,false]);
      await scan();
      await choose();
      await page.evaluate(id=>save(files.map(f=>f.id===id?{...f,content:'A newer version',updated:Date.now()+50}:f)),ids[0]);
      await review.getByRole('button',{name:'Move to Trash'}).click();
      await reply.getByRole('alert').waitFor();
      assert.deepEqual(await states(),[false,false,false]);
      await page.evaluate(async()=>{
        const root=create('Folder','Fall');
        const notes=['Targets','Backup'].map(name=>({...create('Note',name,'Launch Friday.'),parent:root.id}));
        if(!save([...files,root,...notes]))throw Error('Could not prepare the folder');
        assistantProjects.set(assistantThreadId,root.id);
        await sendAssistantMessage('Find duplicate files in this folder');
      });
      assert.equal(await reply.locator('.scout-audit input').count(),1);
      assert.match(await reply.innerText(),/Fall \/ Targets/);
      assert.doesNotMatch(await reply.innerText(),/Launch brief/);
      assert.deepEqual(errors,[]);
      console.log('PASS local exact duplicate audit, explicit confirmation, undo, stale protection');
    }catch(error){
      console.log(errors,calls.map(c=>c.context.steps.length),await page.locator('#assistant-thread').innerText());
      throw error;
    }
  }finally{
    pending.forEach(release=>release());
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

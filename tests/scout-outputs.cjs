const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdir}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  const errors=[],requests=[];
  let text,actions,continueTask=false,firstReply;
  let finishStream;
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,options)=>{
    requests.push(JSON.parse(options.body));
    if(text==='stream'){
      assert.equal(requests.at(-1).stream,true);
      const body=new ReadableStream({async start(controller){
        const send=event=>controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\r\n\r\n'));
        send({type:'response.function_call_arguments.delta',delta:'private arguments'});
        if(requests.at(-1).tools.some(tool=>tool.name==='run_workspace_actions')){
          send({type:'response.output_item.added',item:{id:'progress',type:'message',role:'assistant',phase:'commentary'}});
          send({type:'response.output_text.delta',item_id:'progress',delta:'intermediate work'});
          send({type:'response.output_item.added',item:{id:'answer',type:'message',role:'assistant',phase:'final_answer'}});
        }
        send({type:'response.output_text.delta',item_id:'answer',delta:'First line'});
        await finishStream.promise;
        send({type:'response.completed',response:{status:'completed',output:[{content:[{type:'output_text',text:'First line and the ending.'}]}]}});
        controller.close();
      }});
      return new Response(body,{headers:{'content-type':'text/event-stream'}});
    }
    if(firstReply){
      const message=firstReply;
      firstReply=null;
      return Response.json({output:[{type:'message',content:[{type:'output_text',text:message}]}]});
    }
    if(actions){
      const args=JSON.stringify({actions,continueTask});
      actions=null;
      return Response.json({output:[{type:'function_call',name:'run_workspace_actions',arguments:args}]});
    }
    return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const page=await browser.newPage({viewport:{width:1320,height:1000},reducedMotion:'reduce',deviceScaleFactor:1.5});
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',r=>r.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded'});
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantContext','off');
      setWorkspacePreference('assistantModel','fixture');
    });
    const prompt=page.locator('#assistant-prompt');
    const send=async text=>{
      await prompt.fill(text);
      await prompt.press('Enter');
      await page.waitForFunction(()=>!assistantSubmitting.size && !assistantRequests.size && !$('assistant-prompt').value);
      assert.deepEqual(errors,[]);
    };
    const anchored=await page.evaluate(()=>{
      const host=document.createElement('div'),link=document.createElement('a');
      const table='| Item | Price |\n| --- | --- |\n| A | 12 |';
      scoutInline.append(host,table+'\n\n## Takeaway\nCheck the total.','table',[{after:table.length,link}]);
      return [link.previousElementSibling?.className,link.nextElementSibling?.textContent,host.querySelector('td:last-child').textContent];
    });
    assert.deepEqual(anchored,['scout-data','Takeaway','12']);
    const routing=await page.evaluate(()=>[
      'Create a presentation outline', 'Create a Doc without changing the original',
      'Write a short report on retention', 'Create a migration checklist', 'Draft a reply here',
      'How do I make a spreadsheet?', 'Write a function to parse totals', 'Summarize the attached PDF',
      'Create a doc called Brief, but do not save or change anything',
      'Create a chart file named Sales', 'Save the plan in a new Doc', 'Draft an email to ana@example.test',
      'Summarize the deal and send it to Alex', 'Schedule a meeting to discuss the plan',
      'Add milestones to the brief and write out the whole plan', 'Make a spreadsheet of costs',
      'Show a summary here then create a deck', 'Make a chart from the attached spreadsheet'
    ].map(scoutInline.intent));
    assert.deepEqual(routing,['answer',null,'answer','checklist','draft','answer','code','answer','answer',
      null,null,null,null,null,null,null,null,'chart']);
    assert.deepEqual(await page.evaluate(()=>[
      'Create a spreadsheet and show a chart in chat',
      'Create a note with a checklist and display it here',
      'Build a deck and include an executive summary in chat',
      'Create a spreadsheet and show a chart in chat, preview only'
    ].map(scoutInline.intent)),[null,null,null,'chart']);
    const projected=await page.evaluate(()=>scoutInline.growth('Show a chart of $1000 at 10% annual growth over 5 years. Round to 2 decimal places.','chart'));
    assert.equal((projected.match(/annual return/g)||[]).length,1);
    assert.match(projected,/\$1610\.51/);
    const draft='Prepare an unsent draft to ana@example.test titled “Launch” saying “All set!”';
    assert.deepEqual(await page.evaluate(prefix=>['Don’t send it.', 'Preview only.', 'Do not save.', 'In this chat.']
      .map(suffix=>scoutInline.intent(prefix+' '+suffix)),draft),[null,'draft','draft','draft']);
    const reply=page.locator('.assistant-assistant').last();
    const snapshot=()=>page.evaluate(()=>files.filter(f=>!f.assistantChat).map(f=>[f.id,f.updated]));
    const before=await snapshot();
    const ask=async (question,output)=>{
      text=output;
      await send(question);
      const request=requests.at(-1);
      assert.match(request.instructions,/Choose the output/);
      assert.match(request.instructions,/No file changes/);
      assert.ok(request.tools.some(t=>t.name==='inspect_suite'));
      assert.ok(!request.tools.some(t=>['run_workspace_actions','compose_workspace_file','connected_action','edit_workspace_file'].includes(t.name)));
    };
    text='stream';
    for(const [question,actions] of [['Summarize the topic',false],['What causes rainbows?',true]]){
      finishStream=Promise.withResolvers();
      const streaming=send(question);
      try{
        await page.locator('.scout-live-answer').waitFor();
        assert.equal(requests.at(-1).tools.some(tool=>tool.name==='run_workspace_actions'),actions);
        assert.equal(await page.locator('.scout-live-answer').innerText(),'First line');
        assert.equal(await page.evaluate(()=>assistantConversation().content.at(-1).role),'user');
      }finally{finishStream.resolve();}
      await streaming;
      assert.match(await reply.innerText(),/First line and the ending/);
      assert.equal(await page.locator('.scout-live-answer').count(),0);
    }
    await ask('Write the revised outline','## Revised outline\n1. Audience\n2. Launch timeline');
    await ask('Create a pilot brief','## Pilot brief\nEvaluate the new onboarding flow.');
    await ask('Write a short report on retention','## Retention\nRepeat visits increased.\n\n1. Compare weekly cohorts\n2. Check cancellations');
    assert.equal(await reply.locator('ol li').count(),2);
    assert.equal(await reply.locator('h4').innerText(),'Retention');
    await ask('Create a launch checklist','## Launch checklist\n- [x] Confirm the release date\n- [ ] Review the launch copy\n- [ ] Check the support rota');
    const checks=reply.getByRole('checkbox');
    await checks.nth(1).check();
    assert.ok(await checks.first().isChecked());
    assert.match(await checks.nth(2).getAttribute('type'),/checkbox/);
    if(proof)await reply.screenshot({path:join(proof,'checklist.png')});
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>window.copied=s}}));
    await ask('Draft a reply here','```draft\nThanks, I can make Friday.\n```');
    await reply.getByRole('button',{name:'Copy draft'}).click();
    assert.equal(await page.evaluate(()=>window.copied),'Thanks, I can make Friday.');
    await ask('Draft a message to Aadi Katyal in chat only','\x60\x60\x60draft\nHey Aadi, you up?\n\x60\x60\x60');
    const pane=reply.locator('.scout-draft-pane');
    const header=pane.locator('.scout-draft-header-actions');
    assert.equal(await header.textContent(),'');
    assert.ok(await header.evaluate(el=>['scoutCopy','scoutEdit'].every((key,i)=>
      el.querySelectorAll('button:not([hidden]) path')[i]?.getAttribute('d')===iconPaths[key])));
    assert.equal(await pane.locator('.scout-recipient-avatar').innerText(),'AK');
    assert.ok(await pane.locator('.scout-draft-row').evaluate(row=>row.lastElementChild.getBoundingClientRect().left-row.firstChild.getBoundingClientRect().right<14));
    await pane.getByRole('button',{name:'Edit',exact:true}).click();
    assert.equal(await header.textContent(),'');
    assert.equal(await header.getByRole('button',{name:'Cancel edit'}).count(),1);
    assert.equal(await header.getByRole('button',{name:'Done'}).count(),1);
    await pane.getByLabel('Message').fill('Can we meet Friday?');
    await pane.getByRole('button',{name:'Done'}).click();
    await pane.getByRole('button',{name:'Copy draft'}).click();
    assert.equal(await page.evaluate(()=>window.copied),'Can we meet Friday?');
    assert.match(await page.evaluate(()=>assistantConversation().content.at(-1).text),/meet Friday/);
    await ask('Summarize the project','## Plan\n- Owner\n  - *Ana*\n> Note\n### Decision\n[Brief](https://example.test/doc) [unsafe](javascript:alert) <img src=x>');
    assert.equal(await reply.locator('li li em').innerText(),'Ana');
    assert.equal(await reply.locator('blockquote').innerText(),'Note');
    assert.equal(await reply.locator('h5').innerText(),'Decision');
    assert.equal(await reply.locator('a').getAttribute('href'),'https://example.test/doc');
    assert.equal(await reply.locator('img').count(),0);
    await ask('Show me a code snippet','```html\n<img src=x onerror=alert(1)>\n| Column | Value |\n| --- | --- |\n| A | 1 |\n```');
    assert.equal(await reply.locator('img,table').count(),0);
    const codeCopy=reply.getByRole('button',{name:'Copy code'});
    assert.equal(await codeCopy.textContent(),'');
    assert.equal(await codeCopy.locator('svg').count(),1);
    await codeCopy.click();
    assert.match(await page.evaluate(()=>window.copied),/^<img src=x/);
    await ask('Summarize our weekly sales','## Weekly sales\n```chart\n| Week | Revenue |\n| --- | --- |\n| 1 | 32 |\n| 2 | 55 |\n```\nSales increased.');
    await reply.locator('.scout-plot-area polyline').waitFor();
    assert.deepEqual(await snapshot(),before);
    console.log('PASS inline drafts, checklist, code, lists and model-selected interactive plot without workspace changes');
    const data=[['Region','Sales'],['East',32],['West',24],['South',13],['North',26]];
    const file=(fileType,name,content)=>({action:'write_file',fileType,name,destination:'',text:JSON.stringify(content)});
    firstReply='Here is the chart.';
    const start=requests.length;
    actions=[file('Sheet','Weekly totals',data)];
    text='\x60\x60\x60chart\n| Week | Sales |\n| --- | --- |\n| 1 | 32 |\n| 2 | 24 |\n\x60\x60\x60';
    await send('Create a spreadsheet and show a chart in chat');
    assert.equal(requests.length-start,3);
    assert.match(JSON.stringify(requests.at(-2).input),/Missing file receipt/);
    assert.ok(requests.at(-2).tools.some(t=>t.name==='run_workspace_actions'));
    assert.ok(!requests.at(-1).tools.some(t=>t.name==='run_workspace_actions'));
    await reply.locator('.scout-plot-area polyline').waitFor();
    assert.equal(await reply.locator('.scout-file-card').count(),1);
    assert.equal((await snapshot()).length,before.length+1);
    const afterSave=await snapshot();
    text='Here is the chart.';
    await send('Create a spreadsheet and show a chart in chat');
    assert.match(await reply.innerText(),/No new file was saved/);
    assert.deepEqual(await snapshot(),afterSave);
    const summary='East led with 32 sales. North followed with 26.';
    await ask('Summarize this week in one sentence',summary);
    actions=[file('Doc','Weekly sales',summary)];
    await send('Save that as a Doc named Weekly sales');
    assert.ok(JSON.stringify(requests.at(-1).input).includes(summary));
    assert.ok(requests.at(-1).tools.some(t=>t.name==='run_workspace_actions'));
    await reply.locator('.grid-doc-page').filter({hasText:summary}).waitFor();
    actions=[file('Chart','Regional sales',data),file('Sheet','Sales data',data)];
    await send('Save a chart file named Regional sales and a spreadsheet named Sales data.');
    const cards=reply.locator('.scout-file-card');
    const viewer=page.locator('.scout-file-viewer');
    const checkPalette=async (container,selector)=>{
      const mismatches=await container.locator(selector).first().evaluate(content=>{
        const preview=content.closest('.scout-file-preview');
        const palette=getComputedStyle(document.body);
        const errors=[];
        function match(el,property,token){
          const value=getComputedStyle(el)[property];
          const expected=palette.getPropertyValue(token).trim();
          if(value!==expected)errors.push([el.className,property,value,expected]);
        }
        match(preview,'backgroundColor','--surface');
        match(content.closest('.grid-report-page') || content,'color','--text-soft');
        if(content.matches('.scout-worksheet')){
          match(content,'backgroundColor','--surface');
          const axis=content.querySelector('.scout-axis');
          match(axis,'color','--muted');
          match(axis,'backgroundColor','--hover');
          match(axis,'borderBottomColor','--line-strong');
        }
        if(content.matches('.mini-slide'))match(content,'backgroundColor','--surface');
        if(content.matches('.grid-doc-page')){
          const paper=preview.querySelector('.grid-paper');
          if(getComputedStyle(paper).backgroundColor!=='rgba(0, 0, 0, 0)')match(paper,'backgroundColor','--surface');
        }
        return errors;
      });
      assert.deepEqual(mismatches,[]);
    };
    const check=async (index,name,selector)=>{
      const card=cards.nth(index);
      await card.scrollIntoViewIfNeeded();
      await card.locator(selector).first().waitFor();
      assert.ok(await card.getByRole('button',{name:'Open '+name,exact:true}).isVisible());
      await card.getByRole('button',{name:'Preview '+name,exact:true}).click();
      await viewer.locator(selector).first().waitFor();
      const open=viewer.getByRole('button',{name:'Open in editor',exact:true});
      assert.ok(await open.locator('svg.outline-icon').isVisible());
      assert.equal(await open.textContent(),'');
      assert.equal(await open.getAttribute('title'),'Open in editor');
      for(const theme of ['dark','light']){
        await page.evaluate(t=>synchronousTheme.set(t),theme);
        await checkPalette(viewer,selector);
        await checkPalette(card,selector);
      }
      await viewer.getByRole('button',{name:'Close preview'}).click();
      assert.ok(await prompt.isVisible());
    };
    await check(0,'Regional sales','.grid-report-page img');
    await check(1,'Sales data','.scout-worksheet');
    assert.match(await cards.nth(1).innerText(),/East/);
    for(const theme of ['dark','light']){
      await page.evaluate(t=>synchronousTheme.set(t),theme);
      if(proof)await reply.screenshot({path:join(proof,'generated-'+theme+'.png')});
    }
    actions=[file('Doc','Launch plan','Launch plan\n\nCheck the support rota before Friday.'),
      file('Slide','Sales review',[['Regional highlights','East led with 32 sales.']]),
      file('Form','Feedback',['How was your experience?']),{action:'create_note',name:'Follow up',destination:'',text:'Check the rollout on Friday.'}];
    continueTask=true;
    text='## Launch checklist\n- [x] Confirm the release date\n- [x] Review the launch copy\n- [ ] Check the support rota';
    await send('Create a Doc, slide deck, feedback form and note. Show a launch checklist here too.');
    await check(0,'Launch plan','.grid-doc-page');
    await check(1,'Sales review','.mini-slide');
    await check(2,'Feedback','.grid-form-page');
    await check(3,'Follow up','.grid-note-page');
    const expand=cards.locator('.scout-file-expand');
    const roundControls=async (controls,count,fill)=>{
      assert.equal(await controls.count(),count);
      const matches=await controls.evaluateAll((els,fill)=>els.every(el=>{
        const style=getComputedStyle(el);
        return style.width===style.height && style.borderRadius==='50%' &&
          style.backgroundColor===style.getPropertyValue(fill).trim();
      }),fill);
      assert.ok(matches,'Expected circular controls with '+fill);
    };
    for(const theme of ['light','dark']){
      await page.mouse.move(1,1);
      await page.evaluate(t=>synchronousTheme.set(t),theme);
      await roundControls(checks,3,'--selected');
      await roundControls(expand,4,'--selected');
      if(proof)await reply.screenshot({path:join(proof,'scout-controls-'+theme+'.png')});
      await expand.first().hover();
      await roundControls(expand.first(),1,'--line-strong');
      await checks.nth(1).press('Tab');
      assert.ok(await checks.last().evaluate(el=>el.matches(':focus-visible')));
      await roundControls(checks.last(),1,'--line-strong');
      await checks.last().press('Space');
      assert.ok(await checks.last().isChecked());
      await checks.last().press('Space');
      assert.ok(!await checks.last().isChecked());
      await checks.last().blur();
    }
    await page.reload({waitUntil:'domcontentloaded'});
    await page.setViewportSize({width:390,height:785});
    await check(0,'Launch plan','.grid-doc-page');
    assert.ok(await cards.first().evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
    assert.deepEqual(errors,[]);
    console.log('PASS six generated file previews, independent editor actions, reload and narrow layout');
  }finally{await browser.close();server.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

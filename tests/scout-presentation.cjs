// Real workspace renderers, with saved turns and tool events as fixtures.
// This test intentionally makes no requests to remote sites or AI providers.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function run(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({apiKey:'',models:[],anthropicKey:'',geminiKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const errors=[],dir=process.env.SCOUT_PROOF;
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--mute-audio']});
    const page=await browser.newPage({viewport:{width:1250,height:1080},deviceScaleFactor:1.5,reducedMotion:'reduce'});
    page.on('pageerror',e=>errors.push(e.message));
    const origin='http://127.0.0.1:'+server.address().port;
    await page.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
    await page.goto(origin+'/chat/new',{waitUntil:'domcontentloaded'});
    await page.locator('#assistant-prompt').waitFor();
    await page.mouse.move(0,0);
    const log=page.locator('#assistant-thread');
    const user=log.locator('.scout-user-bubble').last(),reply=log.locator('.assistant-assistant').last();
    async function show(prompt,text,worklog,webCitations,activity,ms=53000){
      await page.evaluate(({prompt,text,worklog,webCitations,activity,ms})=>{
        const now=Date.now(),id=crypto.randomUUID();
        const thread={...create('Chat','Presentation check'),assistantChat:true,content:[
          {id,role:'user',text:prompt,at:now-ms},
          {id:crypto.randomUUID(),role:'assistant',replyTo:id,text,worklog,webCitations,activity,at:now}
        ]};
        save([...files,thread]);openAssistantThread(thread.id);
      },{prompt,text,worklog,webCitations,activity,ms});
      await reply.waitFor();
    }
    async function shot(theme,name){
      await page.evaluate(async theme=>{synchronousTheme.set(theme);await document.fonts.ready;},theme);
      await page.mouse.move(0,0);
      await page.waitForTimeout(350);
      const box=await log.boundingBox(),first=await user.boundingBox(),last=await reply.boundingBox();
      const y=Math.max(box.y,first.y-24);
      const clip={x:box.x,y,width:box.width,height:Math.min(last.y+last.height+8,box.y+box.height)-y};
      if(dir)await page.screenshot({path:join(dir,name+'-'+theme+'.png'),clip,animations:'disabled'});
      assert(await log.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'horizontal overflow '+name+' '+theme);
    }
    const data='{"id":"x^2","text":"**literal**","html":"<img src=x>","url":"[a](https://example.org)"}';
    await show(data,data);
    for(const el of [user.locator('p'),reply.locator(':scope > p')]){
      assert.equal(await el.textContent(),data);
      assert.equal(await el.locator('*').count(),0);
    }
    await show('Output plain text.','**raw** 2*3*4\n# literal\n[link](https://example.org)');
    assert.equal(await reply.locator(':scope > p').innerText(),'**raw** 2*3*4\n# literal\n[link](https://example.org)');
    const long=Array.from({length:150},(_,i)=>(i+1)+'. Keep **row '+(i+1)+'** and '+(i+1)+'*2*3.').join('\n');
    await show(long,long);
    assert.equal(await user.locator('.scout-read-item').count(),150);
    assert.equal(await reply.locator('li').count(),150);
    for(const item of [user,reply]){
      assert.equal(await item.locator('em').count(),0);
      assert.match(await item.textContent(),/150\*2\*3/);
    }
    console.log('PASS literal formats, arithmetic and 150-item questions and answers');
    const literalExample='Return JSON only:\n{"expression":"x^2","label":"**raw**"}';
    await show(literalExample,'{"answer":"x^2"}');
    assert.equal(await user.locator('p').textContent(),literalExample);
    assert.equal(await user.locator('strong,.scout-math').count(),0);
    const nested='**Read the _release_ notes** and ~~remove this~~.\n\n'+
      '- __Price__ · $25.50\n- [**Reference**](https://example.org/help)\n\n'+
      'Example | Output\n--- | ---\n\x60a | b\x60 | 4\n\x60\x60 x^2 + \x60c\x60 \x60\x60 | 2';
    await show(nested,nested);
    for(const block of [user,reply]){
      assert.equal(await block.locator('strong em').innerText(),'release');
      assert.equal(await block.locator('del').innerText(),'remove this');
      assert.deepEqual(await block.locator('code').allTextContents(),['a | b','x^2 + \x60c\x60']);
      assert.equal(await block.locator('.scout-math').count(),0);
    }
    assert.equal(await user.locator('a').count(),0);
    assert.equal(await reply.locator('li a strong').innerText(),'Reference');
    assert.equal(await reply.locator('tbody tr').count(),2);
    assert.equal(await reply.locator('p strong').first().evaluate(el=>getComputedStyle(el).fontSize),'12px');
    console.log('PASS embedded data, nested emphasis, literal code, linked labels and table pipes');
    const streamed=await page.evaluate(()=>{
      const host=document.createElement('div');
      const render=(text,prompt)=>{
        scoutMath.show(host,text,undefined,{streaming:true,prompt});
        return [host.textContent,host.querySelectorAll('*').length];
      };
      return [render('**as typed** x^2','Respond with plain text.'),
        render('{"partial":"x^2 **do not style**'),render('Use \x60\\[\x60 then **continue**.'),
        render('**Answer** \\[x^2'),render('**Answer** \\[x^2\\]')];
    });
    assert.deepEqual(streamed,[['**as typed** x^2',0],['{"partial":"x^2 **do not style**',0],
      ['Use \\[ then continue.',2],['Answer …',1],['Answerx²',2]]);
    console.log('PASS streaming exact output, JSON, inline code and partial equations');
    // The initial paint cannot depend on a timeout, the first provider
    // callback or a fake activity. Keep it stable across direct text chunks.
    const instant=await page.evaluate(()=>{
      const thread=document.createElement('div');
      const request={timeline:{started:Date.now(),steps:[]}};
      renderAssistantProgress(thread,request);
      const status=thread.querySelector('[role=status]');
      request.preview='Hello';
      renderAssistantProgress(thread,request);
      const state={label:status?.textContent,same:status===thread.querySelector('[role=status]'),
        timers:thread.querySelectorAll('.st-clock,.st-up,.st-spin').length,
        streamed:thread.querySelector('.scout-live-answer')?.textContent,steps:request.timeline.steps};
      renderAssistantProgress(thread,null);
      return {...state,remaining:thread.childElementCount};
    });
    assert.deepEqual(instant,{label:'Thinking',same:true,timers:0,streamed:'Hello',steps:[],remaining:0});
    // Activity stays separate as text arrives, including a query the user hid.
    const streamingLog=await page.evaluate(()=>{
      const thread=document.createElement('div');
      const timeline={started:Date.now(),steps:[{label:'Searched the web',status:'done',queries:['public plans']}]};
      const request={prompt:'Compare the plans',timeline,progress:'Preparing your answer'};
      renderAssistantProgress(thread,request);
      const log=thread.querySelector('.scout-chat-work');
      log.querySelector('.st-topic').click();
      request.preview='**Plan A**';
      renderAssistantProgress(thread,request);
      const line=thread.querySelector('.scout-live-answer');
      request.preview+=' costs less.';
      renderAssistantProgress(thread,request);
      const state={
        same:log.nextElementSibling===line&&thread.firstElementChild===log,
        expanded:log.querySelector('.st-topic').getAttribute('aria-expanded'),
        text:line.textContent,bold:line.querySelector('strong')?.textContent
      };
      renderAssistantProgress(thread,null);
      return {...state,remaining:thread.childElementCount};
    });
    assert.deepEqual(streamingLog,{same:true,expanded:'false',text:'Plan A costs less.',bold:'Plan A',remaining:0});
    await show('What is 15% of 200?', '30', {ms:6000,steps:[],sources:[]});
    assert.equal(await reply.locator('.scout-worklog').count(),0);
    assert.equal(await reply.locator(':scope > p').innerText(),'30');
    await show('Give a short answer.', 'Yes.', undefined, undefined, {ms:4100,steps:[]});
    assert.equal(await reply.locator('.scout-worklog').count(),0);
    assert.equal(await reply.locator(':scope > p').innerText(),'Yes.');
    for(const ms of [-100,0,999,1000,61010]){
      await show('Just say hello.','Hello!',undefined,undefined,undefined,ms);
      assert.equal(await reply.locator('.scout-worklog').count(),0);
      assert.equal(await reply.locator(':scope > p').innerText(),'Hello!');
    }
    await show('$57.60 after a 20% discount. Was it $72?', 'Correct! The backpack originally cost **$72**.', {ms:5000,steps:[{label:'Thinking'}]});
    for(const theme of ['light','dark']){
      await shot(theme,'direct');
      assert.equal(await reply.locator('.scout-worklog').count(),0);
      assert.doesNotMatch(await reply.innerText(),/Worked for/);
      assert.equal(await reply.locator('strong').innerText(),'$72');
    }
    console.log('PASS direct replies have no elapsed label or empty activity block in either theme');
    const checked={ms:9000,steps:[{label:'Checked the calculation',status:'done'}]};
    const bakery='The bakery makes **$210**.\n\n84 remain. That makes 15 boxes of 8. At $14 per box, that’s \\(15 \\times \\$14 = \\$210\\).';
    await show('What does the bakery make?',bakery,checked);
    assert.equal(await reply.locator('.scout-chat-log summary').innerText(),'Worked for 9s');
    await reply.locator('.scout-chat-log summary').click();
    assert.equal(await reply.locator('.st-context').innerText(),'I worked out how many full boxes the bakery could sell, then multiplied that by the price per box.');
    assert.equal(await reply.locator('.st-text').innerText(),'Calculated 15 boxes × $14 per box');
    assert.deepEqual(await page.evaluate(()=>assistantConversation().content.at(-1).worklog),checked);
    assert.equal(await page.evaluate(()=>assistantConversation().content.at(-1).text),bakery);
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await page.waitForFunction(theme=>{
        const node=document.querySelector('#assistant-thread .assistant-assistant');
        const style=selector=>getComputedStyle(node.querySelector(selector));
        const color=selector=>style(selector).color;
        const token=name=>getComputedStyle(node).getPropertyValue('--'+name).trim();
        const body=':scope > :is(p,.scout-rich-reply)';
        const ink=theme==='dark'?'rgb(212, 212, 212)':token('text-soft');
        const muted=theme==='dark'?'rgb(153, 153, 153)':token('muted');
        return document.documentElement.dataset.theme===theme &&
          [body,'strong','.st-context','.st-heading','.st-text'].every(s=>style(s).fontSize==='12px') &&
          style(body).fontWeight==='380' && style('.st-context').fontWeight==='380' &&
          style('strong').fontWeight==='600' && style('.st-heading').fontWeight==='400' &&
          color(body)===ink && color('.st-context')===ink && color('strong')===token('text') &&
          color('.st-heading')===token('faint') && color('.st-text')===muted && color('.st-pin')===muted;
      },theme,{timeout:3000});
    }
    const chatSizes=await page.evaluate(()=>{
      const root=document.documentElement;
      const sizes=()=>['.scout-user-bubble p','.st-context','.assistant-assistant > :is(p,.scout-rich-reply)']
        .map(s=>getComputedStyle(document.querySelector('#assistant-thread '+s)).fontSize);
      root.classList.add('large-chat');
      const large=sizes();
      root.classList.remove('large-chat');
      root.style.setProperty('--pref-content','16px');
      root.classList.add('pref-content');
      const custom=sizes();
      root.classList.remove('pref-content');
      root.style.removeProperty('--pref-content');
      return [large,custom,sizes()];
    });
    assert.deepEqual(chatSizes,['18px','16px','12px'].map(size=>Array(3).fill(size)));
    console.log('PASS Chat typography matches in both themes and honors larger text preferences');
    await show('Check the ticket sales.','We sold 26 tickets at $9 per ticket. 26 × $9 = $234.',checked);
    await reply.locator('.scout-chat-log summary').click();
    assert.equal(await reply.locator('.st-text').innerText(),'Calculated 26 tickets × $9 per ticket');
    await show('Add the two counts.','17 + 29 = 46.',checked);
    await reply.locator('.scout-chat-log summary').click();
    assert.equal(await reply.locator('.st-text').innerText(),'Calculated 17 + 29');
    await show('What is 2 + 2?','2 + 2 = 4.');
    assert.equal(await reply.locator('details,.st-context').count(),0);
    for(const text of ['15 × 14 = 250','15 × 14 = 210 and 3 × 4 = 12','No equation shown.']){
      await show('Check my math.',text,checked);
      await reply.locator('.scout-chat-log summary').click();
      assert.equal(await reply.locator('.st-text').innerText(),'Checked the calculation');
      assert.doesNotMatch(await reply.locator('.st-context').innerText(),/I checked the calculation/);
    }
    console.log('PASS contextual math receipts use only verifiable visible arithmetic and preserve the reply');
    const done=label=>({label,status:'done'});
    const results=['alpha.test','alpha.test/terms','beta.test','beta.test/terms'].map(host=>({url:'https://'+host}));
    const search={...done('Searched the web'),queries:['annual pricing for teams','volume discounts']};
    const pages={...done('Reviewed web results'),detail:'4 pages opened'};
    const pricingQuestion='Compare both providers’ annual pricing and discounts for larger teams.';
    const comparison='Both providers publish **annual pricing**. Volume discounts depend on team size.';
    const receipt=reply.locator('.scout-chat-log');
    await show(pricingQuestion,comparison,{ms:16000,steps:[search,pages],sources:results});
    await receipt.locator('summary').click();
    assert.equal(await receipt.locator('.st-context').innerText(),'I compared the providers’ annual pricing and checked whether larger teams qualify for discounts.');
    assert.deepEqual(await receipt.locator('.st-text').allTextContents(),['Searched the web','Read 4 sources']);
    assert.equal(await receipt.locator('.st-source:visible').count(),4);
    await show(pricingQuestion,comparison,{ms:1000,steps:[search],sources:results});
    await receipt.locator('summary').click();
    assert.doesNotMatch(await receipt.innerText(),/I compared|Read 4 sources/);
    assert.match(await receipt.innerText(),/Found 4 sources/);
    await show('What time am I free this afternoon?','Try 3 PM.',{ms:2000,steps:[done('Reviewed 3 events')]});
    await receipt.locator('summary').click();
    assert.match(await receipt.locator('.st-context').innerText(),/afternoon schedule.*existing meetings/);
    assert.equal(await receipt.locator('.st-calendar').count(),1);
    await show('Can I book a meeting this morning?','I couldn’t check.',{ms:2000,steps:[{label:'Checked calendar',status:'failed'}]});
    await receipt.locator('summary').click();
    assert.doesNotMatch(await receipt.innerText(),/I checked|Reviewed \d+ events/);
    assert.match(await receipt.innerText(),/couldn’t verify your availability/);
    await show('Am I free?','There are no events.',{ms:2000,steps:[done('Found no events')]});
    await receipt.locator('summary').click();
    assert.match(await receipt.locator('.st-context').innerText(),/didn’t find any events in the time range/);
    await show('Summarize the next steps.','Follow up tomorrow.',{ms:2000,steps:[done('Reviewed 3 messages')]});
    await receipt.locator('summary').click();
    assert.match(await receipt.locator('.st-context').innerText(),/conversation.*next steps/);
    await show('Check which messages still need a reply.','Two messages.',{ms:2000,steps:[done('Checked 8 emails')]});
    await receipt.locator('summary').click();
    assert.match(await receipt.locator('.st-context').innerText(),/email.*needs a reply/);
    await show('Run the examples.','Both passed.',{ms:2000,steps:[done('Tested total.js · 2 of 2 passed')]});
    await receipt.locator('summary').click();
    assert.match(await receipt.locator('.st-context').innerText(),/output.*expected results/);
    await show('Save this file.','Saved.',{ms:2000,steps:[done('Saved photo.png')]});
    await receipt.locator('summary').click();
    assert.match(await receipt.locator('.st-context').innerText(),/saved the image/);
    const phases=await page.evaluate(()=>{
      const host=document.createElement('div');
      host.className='scout-chat-work';
      const work={started:Date.now(),steps:[{label:'Reading Q2 Budget.xlsx'}]};
      const prompt='Find where spending exceeded the budget. My private phrase must stay out of activity.';
      const render=()=>{
        scoutTimeline.render(host,work,null,null,{prompt});
        return [...host.querySelectorAll('.st-context')].map(el=>el.textContent);
      };
      const first=render();
      Object.assign(work.steps[0],{label:'Read Q2 Budget.xlsx',status:'done'});
      work.steps.push({label:'Searching the web',queries:['annual prices for teams']});
      const second=render();
      Object.assign(work.steps[1],{label:'Searched the web',status:'done'});
      work.steps.push({label:'Checking the calculation'});
      return {first,second,third:render(),rows:host.querySelectorAll('.st-step').length};
    });
    assert.match(phases.first[0],/reviewing your budget spreadsheet/);
    assert.equal(phases.second.length,2);
    assert.match(phases.second[0],/reviewed your budget spreadsheet.*spending/);
    assert.match(phases.second[1],/looking up annual pricing/);
    assert.equal(new Set(phases.third).size,3);
    assert.equal(phases.rows,3);
    assert.doesNotMatch(JSON.stringify(phases),/private phrase/);
    console.log('PASS purpose, action counts, failed checks, citation-only evidence and live phase transitions');
    const earned='The bakery makes **$210** from the boxed afternoon batch.';
    const savedSteps='After selling 65%, 84 remain. Adding 36 gives 120 cupcakes, enough for 15 boxes. At $14 per box, that’s \\(15 \\times \\$14 = \\$210\\).';
    const previous=earned+'\n\n'+savedSteps;
    await show('How much does the bakery make?',previous);
    assert.equal(await reply.locator('ul li').count(),3);
    assert.equal(await reply.locator('li .scout-math').count(),1);
    assert.equal(await reply.locator('.scout-rich-reply > p strong').innerText(),'$210');
    assert.equal(await page.evaluate(()=>assistantConversation().content.at(-1).text),previous);
    await show('Use prose.',previous);
    assert.equal(await reply.locator('li').count(),0);
    const labeled=earned+'\n\n- **Boxes** · \\(120 \\div 8 = 15\\)\n- **Revenue** · \\(15 \\times \\$14 = \\$210\\)';
    await show('Explain the calculation.',labeled);
    const separators=reply.locator('li .scout-calculation-separator');
    assert.equal(await separators.count(),2);
    assert.equal(await separators.first().evaluate(e=>getComputedStyle(e).display),'inline');
    const originalViewport=page.viewportSize();
    await page.setViewportSize({width:390,height:844});
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#assistant-thread li .scout-calculation-separator')).display==='block');
    assert(await log.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await page.setViewportSize(originalViewport);
    console.log('PASS saved and labeled calculations, explicit prose, original text and mobile layout');
    const answer='The answer is **42**.\n\n---\n\n1. **Multiply**\n\\[6\\times7=42.\\]\n\n2. **Check**\n\\[42\\div7=6.\\]';
    await show('Explain the calculation.',answer);
    await reply.locator('.scout-equation svg').nth(1).waitFor();
    assert.equal(await reply.locator('.scout-math-result').innerText(),'The answer is 42.');
    assert.equal(await reply.locator('.scout-step-title').count(),2);
    assert.doesNotMatch(await reply.innerText(),/---/);
    assert.equal(await page.evaluate(()=>assistantConversation().content.at(-1).text),answer);
    const plain='The answer is 42.\n---\nSix groups of seven.';
    await show(plain,plain);
    assert.equal(await reply.locator(':scope > p').textContent(),plain.replace('---',''));
    assert.match(await user.textContent(),/---/);
    await show('Respond with plain text.',plain);
    assert.equal(await reply.locator(':scope > p').textContent(),plain);
    assert.deepEqual(await page.evaluate(text=>[true,false].map(streaming=>{
      const el=document.createElement('div');
      scoutMath.show(el,text,undefined,{streaming});
      return el.textContent;
    }),plain),[plain.replace('---',''),plain.replace('---','')]);
    console.log('PASS answer spacing, streaming, original prompt, saved text and literal replies');
    const rectangle="The **area** is \\(24\\text{ cm}^2\\).\n\nThe **perimeter** is \\(20\\text{ cm}\\).\n\nFor a rectangle with length \\(6\\) cm and width \\(4\\) cm,\n\\[A=6\\times4=24,\\qquad P=2(6+4)=20.\\]";
    await show('Find the area and perimeter.',rectangle);
    const toggle=reply.locator('.scout-work-toggle');
    await reply.hover();
    await toggle.click();
    assert.equal(await toggle.innerText(),'Show work');
    assert.match(await reply.innerText(),/area[\s\S]+perimeter/i);
    assert.equal(await reply.locator('.scout-equation:visible').count(),0);
    await reply.hover();
    await toggle.click();
    assert.equal(await reply.locator('.scout-equation:visible').count(),2);
    await show('Solve for x.',"The solution is \\(x=4\\).\n\nThis is only valid when \\(a\\ne0\\). For \\(a=0\\), every real number works.\n\nDivide both sides by \\(a\\).\n\\[ax=4a\\implies x=4.\\]");
    await reply.hover();
    await toggle.click();
    assert.match(await reply.innerText(),/only valid[\s\S]+every real number/);
    assert.match(await reply.locator('.scout-math-result').textContent(),/≠/);
    await show('Find the area.',"Start with the two sides of the rectangle, \\(6\\) cm and \\(4\\) cm.\n\nMultiply the length by the width.\n\\[A=6\\times 4=24\\text{ cm}^2.\\]\n\nThe area is **24 square centimeters**.");
    assert.equal(await toggle.count(),0);
    assert.match(await reply.innerText(),/24 square centimeters/);
    console.log('PASS answer-only keeps both values and exceptions, leaves a late conclusion visible');
    await show('Plan the release.',"**Plan for the release**\n\n1. **Prepare the build**\n   1. **Build** the app.\n   2. **Run** the tests.\n2. **Release**\n   1. **Publish** the package.\n   2. **Monitor** errors.");
    const markers=await reply.locator('.scout-item-label').evaluateAll(nodes=>nodes.map(n=>[n.innerText,n.getBoundingClientRect().x]));
    assert.deepEqual(markers.map(m=>m[0]),['1.','•','•','2.','•','•']);
    assert.ok(markers[1][1]>markers[0][1]);
    assert.equal(markers[3][1],markers[0][1]);
    const desktop=page.viewportSize();
    await page.setViewportSize({width:375,height:1000});
    await show('Compare the plans.',"The **Basic** plan is the cheapest for ten people.\n\n| Plan | Monthly per seat | Monthly cost for 10 | Annual total | File storage | Support |\n| --- | --- | --- | --- | --- | --- |\n| Basic | $8 | $80 | $960 | 20 GB | Email |\n| Plus | $14 | $140 | $1,680 | 100 GB | Email and chat |\n| Enterprise | $20 | $200 | $2,400 | 1 TB | Phone and chat |");
    const sort=reply.locator('.scout-table-order select');
    await sort.selectOption('-3');
    assert.equal(await reply.locator('tbody td').first().textContent(),'Enterprise');
    assert.equal(await reply.locator('tbody td').nth(2).getAttribute('data-field'),'Monthly cost for 10');
    assert.ok(await reply.locator('table').evaluate(t=>t.scrollWidth<=t.clientWidth+1));
    await sort.selectOption('');
    assert.equal(await reply.locator('tbody td').first().textContent(),'Basic');
    await show('| Region | Team | Owner | Seats |\n| --- | --- | --- | --- |\n| East | Design | Val | 12 |','The design team has 12 seats.');
    const userTable=user.locator('.scout-read-table');
    assert.ok(await userTable.evaluate(el=>el.clientWidth>150 && el.scrollWidth<=el.clientWidth+1));
    assert.equal(await userTable.locator('[role=cell]').last().getAttribute('data-field'),'Seats');
    await show('Show me the JavaScript.',"Filter the active users and return their names.\n\n\x60\x60\x60js\nconst activeNames = people.filter(person => person.isActive).map(person => person.name);\n\x60\x60\x60\n\nThis keeps the order of the original list.");
    const pre=reply.locator('pre');
    assert.ok(await pre.evaluate(p=>p.scrollWidth<=p.clientWidth+1));
    assert.match(await pre.textContent(),/isActive\)\.map\(person => person\.name\);/);
    await page.setViewportSize(desktop);
    console.log('PASS nested step indentation, phone comparison sorting and literal wrapped code');
    await show('Find the area and perimeter.',rectangle);
    await reply.hover();
    await toggle.click();
    const rendered=await page.evaluate(()=>{
      const node=()=>document.querySelector('#assistant-thread .assistant-assistant');
      const original=node(),thread=assistantConversation();
      const append={...thread,content:[...thread.content,{id:crypto.randomUUID(),role:'user',text:'Another question',at:Date.now()}]};
      const write=value=>save(files.map(f=>f.id===thread.id?value:f));
      write(append);
      const kept=node()===original && node().querySelector('.scout-work-toggle')?.textContent==='Show work';
      write({...append,content:append.content.map((m,i)=>i===1?{...m,text:'Updated reply'}:m)});
      return [kept,node()!==original,node().textContent.includes('Updated reply')];
    });
    assert.deepEqual(rendered,[true,true,true]);
    console.log('PASS chat append preserves existing controls and edits invalidate rendered history');
    for(const [text,word,dir] of [
      ['这是**重点**。','重点','ltr'],
      ['これは**重要**です。','重要','ltr'],
      ['السعر هو **٢٥ ريالًا**.','٢٥ ريالًا','rtl'],
      ['התשובה היא **כן**.','כן','rtl'],
      ['El total es **15,50 €**.','15,50 €','ltr'],
      ['Le total est de **25 €**.','25 €','ltr'],
      ['कुल **₹५०** है।','₹५०','ltr']
    ]){
      await show(text,text);
      for(const line of [user.locator('p'),reply.locator(':scope > p')]){
        assert.equal(await line.textContent(),text.replaceAll('**',''));
        assert.equal(await line.locator('strong').textContent(),word);
        assert.equal(await line.evaluate(el=>getComputedStyle(el).direction),dir);
      }
    }
    console.log('PASS multilingual and bidirectional prompts and replies');
    const mixed='## Check the totals\n- **North** sold 3 packs.\n- **South** sold 2 packs.\n\nRegion | Units per pack\n--- | ---\nNorth | 10\nSouth | 12\n\nHow many units did we sell? Show the calculation.';
    await show(mixed,'We sold **54 units** in total.\n\n1. **Count each region**\nNorth sold 30 units and South sold 24.\n\\[3 \\times 10 = 30 \\qquad 2 \\times 12 = 24\\]\n\n2. **Add the totals**\n\\[30 + 24 = 54\\]',{ms:3200,steps:[{label:'Checked the calculation',status:'done'}]});
    assert.equal(await user.locator('[role=row]').count(),3);
    assert.equal(await user.locator('strong').count(),2);
    assert.equal(await reply.locator('.scout-step-title').count(),2);
    await reply.locator('.scout-math svg').first().waitFor();
    assert.equal(await user.locator('p').evaluate(el=>getComputedStyle(el).fontSize),'12px');
    assert.equal(await reply.locator('.scout-rich-reply').evaluate(el=>getComputedStyle(el).fontSize),'12px');
    for(const mode of ['light','dark'])await shot(mode,'format');
    const flags=await page.evaluate(()=>{
      const target=document.createElement('button');
      const sample='## Notes\n- [x] **done**\n  - *nested*\n> A quote\n\nA | B\n--- | ---\n1 | 2\n\n~~~html\n<img src=x> x^2\n~~~\n2*3*4 + 2**3**4\n[read](https://example.org)';
      return ['prompt','show'].map(key=>{
        target.replaceChildren();
        scoutMath[key](target,sample);
        return [target.querySelectorAll('[role=row]').length,target.querySelectorAll('strong').length,
          target.querySelectorAll('em').length,target.querySelector('.scout-code-block')?.textContent,
          target.querySelectorAll('a,button,input,img').length,target.textContent.includes('2*3*4 + 2**3**4'),
          target.querySelector('.scout-read-quote')?.textContent.trim()];
      });
    });
    for(const row of flags)assert.deepEqual(row,[2,1,1,'<img src=x> x^2',0,true,'A quote']);
    console.log('PASS mixed math, tables, read-only messages, quotes, nested lists and untrusted markup');
    const sources=['www.invesco.com/qqq-etf/en/home.html','www.ssga.com/us/en/intermediary/etfs','www.ishares.com/us/products/239710/ishares-russell-2000-etf','www.nasdaq.com/market-activity/etf/qqq','www.morningstar.com/etfs','www.etf.com/QQQ','finance.yahoo.com/quote/DIA/history/'].map(url=>({url:'https://'+url}));
    const steps=[{label:'Searched the web',status:'done',queries:['10-year ETF returns','site:ssga.com SPY DIA 10-year performance']},
      {label:'Reviewed web results',status:'done',detail:'7 pages opened'}];
    const worklog={ms:53000,steps:[...steps,{label:'Checked source references',status:'done'}],sources};
    await show('Where can I check 10-year returns for QQQ, SPY, IWM and DIA?',
      'Start with the **fund providers’ performance pages**.\n\n- **QQQ** · Invesco\n- **SPY and DIA** · State Street\n- **IWM** · iShares\n\nCompare annualized total returns for the same end date, with dividends reinvested.',worklog);
    const activity=reply.locator('.scout-worklog');
    await activity.evaluate((host,{steps,sources})=>{
      scoutTimeline.render(host,{started:Date.now()-35000,sources,steps:[...steps,{label:'Checking source references'}]});
      for(const child of host.parentElement.children)if(child!==host)child.hidden=true;
    },{steps,sources});
    assert.equal(await activity.locator('.st-spin,.st-clock,summary:visible').count(),0);
    assert.equal(await activity.locator('.st-query:visible').count(),2);
    assert.equal(await activity.locator('.st-source:visible').count(),7);
    assert.equal(await activity.locator('.st-now').innerText(),'Checking source references');
    for(const mode of ['light','dark'])await shot(mode,'working');
    await activity.evaluate((host,work)=>{
      for(const child of host.parentElement.children)child.hidden=false;
      scoutTimeline.render(host,work);
    },worklog);
    assert.equal(await activity.locator('details').getAttribute('open'),null);
    assert.equal(await activity.locator('.st-spin').count(),0);
    for(const mode of ['light','dark'])await shot(mode,'answer');
    assert.equal(await reply.locator('.st-count,.st-view-all').count(),0);
    await activity.locator('summary').click();
    assert.equal(await activity.locator('.st-list > :first-child').getAttribute('class'),'st-context');
    assert.equal(await activity.locator('.st-query:visible').count(),2);
    assert.equal(await activity.locator('.st-source:visible').count(),7);
    assert.deepEqual(await activity.locator('.st-source').evaluateAll(links=>links.map(a=>a.href)),sources.map(s=>s.url));
    for(const mode of ['light','dark'])await shot(mode,'sources');
    await page.setViewportSize({width:375,height:1000});
    for(const mode of ['light','dark'])await shot(mode,'phone');
    await page.setViewportSize({width:1250,height:1080});
    const urls=["https://www.invesco.com/qqq-etf/en/home.html","https://www.ssga.com/us/en/individual/etfs/state-street-spdr-sp-500-etf-trust-spy","https://www.ishares.com/us/products/239710/ishares-russell-2000-etf","https://www.ssga.com/us/en/individual/etfs/state-street-spdr-dow-jones-industrial-average-etf-trust-dia"];
    const funds=[
      ['QQQ','Nasdaq-100','Invesco QQQ'],['SPY','S&P 500','State Street SPY'],
      ['IWM','Russell 2000','iShares IWM'],['DIA','Dow Jones Industrial Average','State Street DIA']
    ];
    const history={ms:18000,steps:[steps[0],{...steps[1],detail:'4 pages opened'}],
      sources:urls.map((url,i)=>({url,title:funds[i][2]}))};
    const question='Where can I check the 10-year returns for QQQ, SPY, IWM and DIA?';
    const lead='Check the **10-year annualized total return** in the Performance section of each issuer’s page.';
    const table='| ETF | Official performance page |\n| --- | --- |\n'+
      funds.map(([ticker,index,title],i)=>'| **'+ticker+'** · '+index+' | ['+title+']('+urls[i]+') |').join('\n');
    async function preview(name){
      for(const mode of ['light','dark']){
        await shot(mode,name+'-thread');
        const links=reply.locator('a.scout-cited-link');
        assert.equal(await links.count(),4);
        assert.ok(await links.evaluateAll(items=>items.every(link=>{
          const badge=link.nextElementSibling;
          return getComputedStyle(link).color===getComputedStyle(link.parentElement).color &&
            getComputedStyle(link).textDecorationLine==='none' &&
            badge?.matches('a.scout-citation') && badge.href===link.href &&
            badge.querySelector('img')?.naturalWidth>0;
        })),name+' '+mode+' uses normal text color and matching publisher links');
        const entry=await reply.boundingBox(),head=await activity.boundingBox();
        const end=await reply.locator('.scout-message-actions').boundingBox();
        const clip={x:entry.x-24,y:head.y-18,width:entry.width+48,height:end.y-head.y+24};
        if(dir)await page.screenshot({path:join(dir,name+'-'+mode+'.png'),clip,animations:'disabled'});
      }
    }
    await show(question,lead+'\n\n'+table,history);
    const summary=activity.locator('summary').first();
    assert.match(await summary.innerText(),/Worked for 18s/);
    assert.doesNotMatch(await summary.innerText(),/sources/i);
    assert.equal(await reply.locator('.st-count,.st-view-all,.voice-sources,.st-source:visible').count(),0);
    await preview('closed');
    const badges=reply.locator('td .scout-citation');
    assert.deepEqual(await badges.evaluateAll(b=>b.map(a=>a.href)),urls);
    await summary.click();
    assert.equal(await activity.locator('.st-source:visible').count(),4);
    await preview('expanded');
    await summary.click();
    await reply.locator('th button').first().click();
    assert.equal(await badges.count(),4);
    assert.ok(await badges.evaluateAll(links=>links.every(a=>a.href===a.previousElementSibling.href)));
    await page.setViewportSize({width:375,height:1000});
    await preview('compact');
    await page.setViewportSize({width:1250,height:1080});
    await show(question,lead+'\n\n'+funds.map(([ticker,,title],i)=>'- **'+ticker+'** · ['+title+']('+urls[i]+')').join('\n'),history);
    await preview('bullets');
    assert.equal(await reply.locator('li .scout-citation').count(),4);
    const first='The first finding is **supported**.',report=first+'[1]\n\nThe last paragraph has no explicit citation.';
    const many=Array.from({length:15},(_,i)=>({url:'https://example.org/report/'+i,after:report.length}));
    await show('Write a research report.',report,{ms:75000},[
      {...history.sources[0],before:first.length,after:first.length+3},...many]);
    assert.equal(await reply.locator('.scout-citation').count(),1);
    assert.equal(await reply.locator('.scout-citation').getAttribute('href'),urls[0]);
    assert.equal(await reply.locator('.st-view-all,.st-count,.st-source:visible,.voice-sources').count(),0);
    assert.doesNotMatch(await reply.innerText(),/view all sources|16 sources|\[1\]/i);
    await summary.click();
    assert.equal(await activity.locator('.st-source:visible').count(),16);
    assert.equal(await reply.locator('a:not(.scout-citation):not(.scout-worklog a)').count(),0);
    const legacy=lead+'\n\n### Sources\n'+history.sources.map(({title,url})=>'- ['+title+']('+url+')').join('\n');
    await show(question,legacy,history);
    assert.equal(await reply.locator('a:not(.scout-worklog a)').count(),0);
    await summary.click();
    assert.deepEqual(await activity.locator('.st-source:visible').evaluateAll(list=>list.map(a=>a.href)),urls);
    await show('Include a bibliography.',legacy,history);
    assert.equal(await reply.locator('li a').count(),4);
    await show(question,legacy,{...history,sources:history.sources.slice(0,3)});
    assert.equal(await reply.locator('li a').count(),4,'never discard a unique link');
    console.log('PASS source disclosure, linked table sort, bullets, and no footer even on a 16-source report');
    const stepsDone=['Check pricing','Compare plans','Summarize'];
    await show('Review prices and summarize.','**Plan A** costs less.',undefined,sources,{ms:18000,steps:stepsDone});
    assert.equal(await reply.locator('summary').count(),1);
    assert.equal(await summary.innerText(),'Worked for 18s');
    assert.equal(await reply.locator('li:visible,.st-source:visible').count(),0);
    await summary.click();
    assert.deepEqual(await activity.locator('li:visible').allTextContents(),stepsDone);
    assert.equal(await activity.locator('.st-source:visible').count(),sources.length);
    assert.equal(await reply.locator('a:not(.scout-worklog a)').count(),0);
    console.log('PASS one Worked for disclosure holds the workflow steps and its sources');
    assert.deepEqual(errors,[]);
    console.log('PASS live and saved activity, seven original links, light/dark, desktop and mobile');
  }finally{await browser?.close();server.close();}
}
run().catch(error=>{console.error(error);process.exitCode=1;});

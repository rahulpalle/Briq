const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
const practice={type:'practice',name:'Practice',title:'Sampling methods',cards:[
  {question:'Which method gives every student an equal chance of selection?',options:['The first 20 arrivals','A random draw','Volunteers only'],answer:'A random draw',why:'Everyone in the roster has the same chance in a fair draw.'},
  {question:'What is selection bias?',answer:'The sample systematically differs from the target population.',why:'A large sample can still be biased.'}
]};
const forecast={type:'forecast',name:'Capacity',title:'Workshop attendance',initial:100,unit:'people',period:'Month',periods:6,
  basis:'Illustrative monthly growth scenarios for a workshop.',scenarios:[
    {name:'Base',growth:3,net:0},{name:'Outreach',growth:7,net:2},{name:'Slowdown',growth:-2,net:0}]};
const matrix={type:'matrix',name:'Research',title:'Pilot study · sample data',headings:['Cohort','Invited','Attended','Method'],
  rows:[['Week 1',100,82,'Random'],['Week 2',115,93,'Volunteer'],['Week 3',110,88,'Random'],['Week 4',105,76,'Random']]};
const steps={type:'steps',name:'Plan',title:'Prepare the workshop',rows:[['Scope','Set a target audience'],['Recruit','Select a representative sample'],['Review','Compare outcomes with the baseline']]};
let panels=[practice],requests=[];
const settings={queryModel:async(_,opts)=>{
  const body=JSON.parse(opts.body);
  const input=body.input.at(-1).content;
  const prompt=input.split('User request:\n').at(-1);
  requests.push({prompt,input,visual:body.instructions.includes('scout-views'),optional:body.instructions.includes('you may conclude with one fenced scout-views')});
  console.log('Request',prompt,requests.at(-1).visual);
  const text='Here is a sample for practice.\n\n\x60\x60\x60scout-views\n'+JSON.stringify(panels)+'\n\x60\x60\x60';
  return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
}};
test(async({page,call,type,pane,wait,shot})=>{
  page.setDefaultTimeout(30000);
  const v=n=>pane('Visual '+n);
  const themes=async label=>{
    for(const theme of ['dark','light']){
      await page.evaluate(t=>synchronousTheme.set(t),theme);
      await page.waitForTimeout(500);
      const overflow=await call.locator('iframe[data-scout-view]:visible').evaluateAll(frames=>frames.map(f=>{
        const panel=f.contentDocument.querySelector('.scout-visual');
        const strip=f.contentDocument.querySelector('.pane-head')?.getBoundingClientRect();
        if(!strip || Math.abs(strip.left)>1 || Math.abs(strip.width-f.contentWindow.innerWidth)>1)return -1;
        if(!f.hasAttribute('srcdoc') || f.contentDocument.querySelector('script[src="/app.js"]'))return -2;
        return panel && panel.scrollWidth-panel.clientWidth;
      }));
      assert(overflow.length===panels.length && overflow.every(n=>n===0),JSON.stringify(overflow));
      await shot(label+'-'+theme);
    }
  };
  await page.setViewportSize({width:1490,height:1040});
  await type('Quiz me on sampling methods and include a flashcard');
  const quiz=v(1);
  await quiz.locator('.study-options').waitFor();
  await wait();
  assert(requests[0].visual);
  assert(!await quiz.locator('.study-feedback').count());
  await type('I choose A');
  await quiz.locator('.incorrect').waitFor();
  assert.equal(await quiz.locator('.correct').textContent(),'✓A random draw');
  await type('Next question');
  await quiz.getByText('What is selection bias?').waitFor();
  assert(!(await quiz.locator('.study').innerText()).includes('systematically'));
  await type('Flip the card');
  await quiz.getByText(practice.cards[1].answer).waitFor();
  await quiz.getByText('Got it',{exact:true}).click();
  await quiz.getByText('Finish',{exact:true}).click();
  await quiz.getByText('1 / 2').waitFor();
  await type('Review missed questions');
  await quiz.getByText('Question 1 of 1').waitFor();
  await type('B');
  await quiz.getByText('Correct',{exact:true}).waitFor();
  assert.equal(requests.length,1);
  await themes('practice');
  console.log('PASS hidden answers, local voice choices, flashcard, scoring, retry missed only, no second model turn');
  panels=[forecast,matrix];
  await type('Give me a scenario comparison for workshop attendance with a sortable table');
  const projection=v(1),table=v(2);
  await table.locator('.matrix').waitFor();
  await projection.locator('.forecast-values').waitFor();
  await wait();
  assert(requests.at(-1).input.includes('Which method gives every student'));
  const last=()=>projection.locator('.forecast-values strong').first().innerText();
  assert.equal(await last(),'119.41');
  await type('Set base growth to 10 percent');
  await projection.getByText('177.16',{exact:true}).first().waitFor();
  await type('Change the starting value to 200');
  await projection.getByText('354.31',{exact:true}).first().waitFor();
  const set=async(k,n)=>{
    const f=projection.locator('[data-field='+k+']');
    await f.fill(String(n));await f.press('Tab');
  };
  await set('periods',121);
  await projection.getByRole('alert').filter({hasText:'Check the inputs'}).waitFor();
  assert.equal(await last(),'354.31');
  await set('periods',2);
  assert.equal(await last(),'242');
  await set('net',5);
  assert.equal(await last(),'252.5');
  await type('Reset the forecast');
  await projection.getByText('119.41',{exact:true}).first().waitFor();
  await type('Sort the table by attended descending');
  const first=table.locator('tbody tr').first();
  await first.getByText('Week 2').waitFor();
  await type('Filter the table by random');
  await first.getByText('Week 3').waitFor();
  assert.equal(await table.locator('tbody tr').count(),3);
  await type('Clear table filter');
  await first.getByText('Week 2').waitFor();
  await table.getByRole('searchbox').fill('week 4');
  await first.getByText('Week 4').waitFor();
  await table.getByRole('searchbox').fill('');
  assert.equal(requests.length,2);
  await themes('planning');
  console.log('PASS scenario changes, invalid input rejected, reset, numeric sort, table filtering, both themes');
  panels=[forecast,matrix,practice,steps];
  await type('Build a study guide on this workshop in four screens');
  await v(3).locator('.study').waitFor();
  await v(4).locator('.visual-steps').waitFor();
  await wait();
  assert(requests.at(-1).input.includes('firstMatches') && requests.at(-1).input.includes('projection'));
  await themes('combined');
  assert.equal(requests.length,3);
  for(const view of ['Window','Miniplayer','Fullscreen']){
    await call.locator('.voice-options').click();
    await call.locator('#voice-views').getByRole('button',{name:view,exact:true}).click();
    await page.waitForFunction(view=>document.querySelector('#scout-voice').dataset.view===view,view);
    await page.waitForTimeout(550);
    await v(3).locator('.study-options').waitFor();
    if(view==='Miniplayer'){
      const {width,height}=await call.boundingBox();
      assert.deepEqual([width,height],[360,228]);
    }
    await shot('combined-'+view.toLowerCase());
  }
  console.log('PASS four activities in Window, fixed-size Miniplayer and Fullscreen');
  await type('Bring back the previous visual');
  await page.waitForFunction(()=>document.querySelector('#scout-voice').dataset.liveCount==='2');
  await projection.locator('.forecast-values').waitFor();
  assert.equal(requests.length,3);
  console.log('PASS four-pane combination, context for model follow-up and replay');
  await type('Show a literature review with public sources');
  await page.waitForFunction(()=>assistantConversation()?.content.at(-1)?.text.includes('couldn’t verify the requested public sources'));
  assert.equal(await call.locator('iframe[data-scout-view]:visible').count(),2);
  console.log('PASS unverified public research rejected without replacing visible work');
  await wait();
  panels=[practice];
  await type('J’aimerais réviser avec un jeu de questions sur les sondages');
  await v(1).locator('.study-options').waitFor();
  await wait();
  assert(requests.at(-1).optional);
  assert(!await page.evaluate(()=>assistantConversation().content.at(-1).text.includes('scout-views')));
  console.log('PASS optional interactive answer outside local keyword routing');
},null,settings).catch(e=>{console.error(e);process.exitCode=1});

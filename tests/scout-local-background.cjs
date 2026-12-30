// Requires the private loopback model used by the paired reasoning exam.
// The standard browser harness blocks every external request.
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const assert=require('node:assert/strict');

if(!process.env.SCOUT_LOCAL_REASONING_PORT || !process.env.SCOUT_LOCAL_REASONING_KEY)
  throw Error('Start the local reasoning service before running this test.');
browserTest(async open=>open(async page=>{
  const submissions=[];
  page.on('request',request=>{
    if(request.url().endsWith('/api/assistant/jobs'))submissions.push(request.postDataJSON());
  });
  for(const voice of [false,true]){
    const n=voice?15:13;
    const prompt='What is '+n+' times 4? Give only the number.';
    const before=submissions.length;
    const job=turn(page,'Background task: '+prompt,voice);
    const approve=page.locator('.scout-approve:visible').filter({hasText:'Run in background'});
    await approve.waitFor({timeout:8000});
    assert.equal(submissions.length,before);
    await approve.click();
    assert.match(await job,/Working on the local server/);
    assert.equal(submissions.length,before+1);
    const {origin,model,context,requestId}=submissions.at(-1);
    assert.equal(model,'local');
    assert.equal(origin,voice?'voice':'text');
    assert.equal(context,'');
    assert.equal(submissions.at(-1).prompt,prompt);
    await page.waitForFunction(id=>assistantConversation().content.some(m=>m.scoutJob===id),requestId,{timeout:90000});
    const results=await page.evaluate(id=>assistantConversation().content.filter(m=>m.scoutJob===id),requestId);
    assert.equal(results.length,1);
    assert.equal(results[0].text,String(4*n));
    assert.equal(results[0].agentOrigin,origin);
    assert.equal(results[0].agentStepCount,1);
    const usage=results[0].agentUsage;
    assert.equal(usage.requests,1);
    if(usage.measured)assert(usage.tokens>0 && usage.tokens===usage.input+usage.output);
    console.log('PASS local background answer',origin,results[0].text,usage.tokens,'reported tokens');
  }
  const denied=await page.evaluate(async()=>{
    const statuses=[];
    for(const extra of [{context:'private'},{workspace:{}},{team:true},{apps:['a']},{origin:'automation'}]){
      try{
        await scoutJobCall('jobs',{origin:'text',model:'local',context:'',prompt:'hello',...extra});
        statuses.push(200);
      }catch(e){statuses.push(e.status);}
    }
    return statuses;
  });
  assert.deepEqual(denied,[400,400,400,400,400]);
  console.log('PASS local model rejected context, workspace, teams, account reads and automation');
})).catch(e=>{console.error(e);process.exitCode=1;});

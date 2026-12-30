const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const {createServer}=require('node:http');
const {once}=require('node:events');

async function run(){
  const {localReasoning}=await import('../server/scout/local-reasoning.mjs');
  assert.equal(localReasoning('',null),null);
  assert.throws(()=>localReasoning('9000',''));
  assert.throws(()=>localReasoning('9000/elsewhere','private'));
  const requests=[],errors=[],hold=Promise.withResolvers();
  const server=createServer(async(req,res)=>{
    try{
      assert.equal(req.url,'/v1/chat/completions');
      assert.equal(req.headers.authorization,'Bearer private');
      let raw='';
      for await(const chunk of req)raw+=chunk;
      const data=JSON.parse(raw),prompt=data.messages.at(-1).content;
      assert.equal(data.tools,undefined);
      assert.equal(data.messages.length,2);
      requests.push(prompt);
      if(prompt==='Explain orbital motion')await hold.promise;
      let content='A shorter explanation';
      if(prompt.includes('Options:')){
        assert.equal(data.grammar,'root ::= "(" [ABC] ")"');
        content='(B)';
      }else if(prompt.includes('How many'))content='14 + 3 = 17\n17';
      if(prompt.includes('interrupt me'))res.writeHead(500);
      res.end(JSON.stringify({choices:[{message:{content},finish_reason:'stop'}]}));
    }catch(e){errors.push(e.message);res.writeHead(500).end();}
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  try{
    await browserTest(async open=>open(async page=>{
      const settings=await page.evaluate(()=>fetch('/api/assistant/models').then(r=>r.text()));
      assert.equal(JSON.parse(settings).localReasoning,true);
      assert.ok(!settings.includes('private'));
      const mc='Which word means a group?\nOptions:\n(A) tree\n(B) team\n(C) run';
      for(const voice of [false,true]){
        assert.equal(await turn(page,'What is 25 times 4?',voice),'100');
        assert.equal(await turn(page,mc,voice),'(B)');
        assert.equal(await turn(page,'We have 14 books and buy 3 more. How many books remain?',voice),'17');
      }
      assert.equal(requests.length,4);
      const composer=page.locator('#assistant-prompt');
      await composer.fill('Explain orbital motion');
      await composer.press('Enter');
      await page.waitForFunction(()=>!!assistantRequests.get(assistantThreadId)?.steer);
      await composer.fill('Use one sentence');
      await composer.press('Enter');
      await page.locator('.scout-steer').click();
      await page.waitForFunction(()=>!assistantRequests.size && !assistantSubmitting.size);
      assert.equal(requests.length,6);
      assert.match(requests.at(-1),/Explain orbital motion[\s\S]+Use one sentence/);
      assert.equal(await page.evaluate(()=>assistantConversation().content.at(-1).text),'A shorter explanation');
      assert.equal(await page.locator('.scout-queued').count(),0);
      assert.match(await turn(page,'Please interrupt me during this explanation',false),/local reasoning model/i);
      assert.deepEqual(errors,[]);
      console.log('PASS model isolation, numeric and choice answers, local steering and service failure');
    }),{reasoningPort:String(server.address().port),reasoningKey:'private'});
  }finally{
    hold.resolve();
    server.close();
    server.closeAllConnections();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});

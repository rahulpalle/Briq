const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const {createServer}=require('node:http');
const {once}=require('node:events');

async function run(){
  const {localReasoning,literalPythonAvailable}=await import('../server/scout/local-reasoning.mjs');
  assert.equal(localReasoning('',null),null);
  assert.throws(()=>localReasoning('9000',''));
  assert.throws(()=>localReasoning('9000/elsewhere','private'));
  const packets=[],requests=[],errors=[],hold=Promise.withResolvers();
  const server=createServer(async(req,res)=>{
    try{
      assert.equal(req.url,'/v1/chat/completions');
      assert.equal(req.headers.authorization,'Bearer private');
      let raw='';
      for await(const chunk of req)raw+=chunk;
      const data=JSON.parse(raw),prompt=data.messages.at(-1).content;
      assert.equal(data.tools,undefined);
      assert.equal(data.messages[0].role,'system');
      assert.ok(data.messages.length<=8);
      packets.push(data);
      requests.push(prompt);
      if(prompt==='Explain orbital motion')await hold.promise;
      let content='A shorter explanation';
      if(prompt.startsWith('Explain your choice') || /^(?:Using the supplied|In these|From the provided|In the following)/.test(prompt)){
        assert.equal(data.grammar,undefined);
        content='Option B describes a group.';
      }else if(prompt.startsWith('Which two')){
        assert.equal(data.grammar,undefined);
        content='(A) and (C)';
      }else if(prompt.includes('Options:')){
        assert.equal(data.grammar,'root ::= "(" [ABC] ")"');
        content='(B)';
      }else if(prompt.includes('How many'))content='14 + 3 = 17\n17';
      if(prompt==='Which release first supported custom colors? Just the answer. Do not guess.'){
        res.end(JSON.stringify({choices:[{message:{content:'Version 20'},finish_reason:'length'}]}));
        return;
      }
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
      const next={followUp:true};
      for(const voice of [true,false]){
        const count=requests.length;
        assert.equal(await turn(page,'What is eight times five?',voice),'40');
        assert.equal(await turn(page,'Actually, use twelve instead of eight.',!voice,next),'60');
        assert.equal(await turn(page,'What is the date 1 day after 2028-02-27?',voice),'2028-02-28');
        assert.equal(await turn(page,'What about two days later?',!voice,next),'2028-03-01');
        assert.equal(await turn(page,'What is 18 times 5?',voice),'90');
        assert.equal(await turn(page,'Now double that',!voice,next),'180');
        assert.equal(await turn(page,'And subtract 3 from it',voice,next),'177');
        assert.equal(requests.length,count);
        await turn(page,'Why did that work?',!voice,next);
        const history=packets.at(-1).messages.slice(1,-1);
        assert.deepEqual(history.map(m=>m.content),['What is 18 times 5?','90','Now double that','180','And subtract 3 from it','177']);
        await turn(page,'Try a different explanation',voice,next);
        assert.equal(packets.at(-1).messages.length,8);
        assert.equal(packets.at(-1).messages[1].content,'Now double that');
        await turn(page,mc,voice);
        assert.equal(packets.at(-1).messages.length,2);
        assert.equal(await turn(page,'These findings may explain a delay.\n'+mc.replace('tree','justifiable'),voice),'(B)');
        assert.match(packets.at(-1).messages[0].content,/standalone/);
        await turn(page,'Explain your choice for this:\n'+mc,!voice,next);
        assert.match(packets.at(-1).messages[0].content,/prior turns/);
        assert.equal(packets.at(-1).messages[2].content,'(B)');
        assert.equal(packets.at(-1).grammar,undefined);
        assert.equal(packets.at(-1).max_tokens,192);
        assert.match(packets.at(-1).messages[0].content,/decisive evidence/);
        await turn(page,'Explain your choice in detail.\n'+mc,voice);
        assert.equal(packets.at(-1).max_tokens,1024);
        for(const [lead,limit] of [
          ['In these sentences, explain your choice.',192],
          ['In these sentences, explain your choice.\nExcerpt: The team reviews code.',192],
          ['In these sentences, explain your choice.\nSentence: The team reads code.\nProvide examples.',1024],
          ['Using the supplied examples, justify the best answer.',192],
          ['From the provided table, explain the difference.',192],
          ['In the following paragraphs, explain your choice in five sentences.',1024],
          ['In these sentences, explain your choice with examples.',1024],
          ['Using the supplied examples, justify each option.',1024]
        ]){
          const prompt=lead+'\n'+mc;
          assert.equal(await turn(page,prompt,voice),'Option B describes a group.');
          const packet=packets.at(-1);
          assert.equal(packet.messages.at(-1).content,prompt);
          assert.equal(packet.max_tokens,limit,lead);
          assert.equal(packet.grammar,undefined);
        }
        const pair='Identify the two even numbers.\nOptions:\n(A) 3 and 10\n(B) 8 and 12\n(C) 13 and 17';
        assert.equal(await turn(page,pair,voice),'(B)');
        assert.equal(packets.at(-1).grammar,'root ::= "(" [ABC] ")"');
        assert.doesNotMatch(packets.at(-1).messages[0].content,/Ideal circuits|Gauss flux|wave speed/);
        for(const [stem,reference] of [
          ['How does wavelength change?',/speed = frequency times wavelength/],
          ['How does capacitance change?',/Q=CV/],
          ['How does the magnetic field change?',/Gauss flux/]
        ]){
          const prompt=stem+'\nOptions:\n(A) It increases\n(B) It decreases\n(C) It stays constant';
          await turn(page,prompt,voice);
          assert.equal(packets.at(-1).messages.at(-1).content,prompt);
          assert.match(packets.at(-1).messages[0].content,reference);
        }
        const multi='Which two are odd?\nOptions:\n(A) 1\n(B) 2\n(C) 3';
        assert.equal(await turn(page,multi,voice),'(A) and (C)');
        assert.equal(packets.at(-1).grammar,undefined);
        const selectTwo='Which two options contain fruit?\nOptions:\n(A) pears and dates\n(B) rice and beans\n(C) carrots and apples';
        assert.equal(await turn(page,selectTwo,voice),'(A) and (C)');
        assert.equal(packets.at(-1).grammar,undefined);
        await turn(page,'How many grams are in 3 kilograms? Include units.',voice,next);
        assert.doesNotMatch(packets.at(-1).messages[0].content,/without units/);
        await turn(page,'We had 9 bins, then removed 5. How many are left? Explain briefly.',voice);
        assert.equal(packets.at(-1).messages.at(-1).content,'We had 9 bins, then removed 5. How many are left? Explain briefly.');
        const program='Predict the return value of this Python function. Reply only with its Python repr.\ndef sort_names(names):\n    return sorted([s.lower() for s in names])\nsort_names(["Eva", "ANNA"])';
        if(literalPythonAvailable){
          const beforeCode=requests.length;
          assert.equal(await turn(page,program,voice),"['anna', 'eva']");
          const plain='What does this function return?\ndef label(word):\n    return word.strip().upper()\nlabel("  Hello  ")';
          assert.equal(await turn(page,plain,voice),"'HELLO'");
          assert.equal(requests.length,beforeCode);
        }
        const story='A store buys 9 bins, then sells 5 to a client who needs them. How many bins are left?';
        await turn(page,story,voice);
        assert.equal(packets.at(-1).messages.at(-1).content,story);
        assert.match(packets.at(-1).messages[0].content,/without units/);
        assert.match(packets.at(-1).messages[0].content,/short equations/);
        assert.equal(packets.at(-1).max_tokens,1024);
        const limited='We had 9 bins, then removed 5. How many are left? Explain briefly in 20 words.';
        await turn(page,limited,voice);
        assert.equal(packets.at(-1).messages.at(-1).content,limited);
        assert.doesNotMatch(packets.at(-1).messages[0].content,/without units/);
        await turn(page,'hello',voice,next);
        await turn(page,'Explain resonance',!voice,next);
        assert.equal(packets.at(-1).messages.length,2);
        const draft='Rewrite this as a friendly note in under 18 words. Send the 7 packages by Friday.';
        const edit='Move it to Monday. Just give the revised note.';
        assert.equal(await turn(page,draft,voice,{requireReply:true}),'A shorter explanation');
        assert.equal(await turn(page,edit,voice,{followUp:true,requireReply:true}),'A shorter explanation');
        assert.deepEqual(packets.at(-1).messages.slice(1).map(m=>m.content),[draft,'A shorter explanation',edit]);
        assert.equal(await page.evaluate(()=>scoutLocalRewrite('Move the files to Projects.',{})),false);
      }
      for(const voice of [false,true]){
        const question='Which release first supported custom colors? Just the answer. Do not guess.';
        const before=requests.length;
        const result=await turn(page,question,voice,{requireReply:true});
        assert.equal(result,"I can't verify that answer. My response was cut short.");
        assert.deepEqual(requests.slice(before),[question,question]);
      }
      const shape=await page.evaluate(()=>{
        const u={id:'q',role:'user',scopeId:'current',text:'ours'};
        const a={role:'assistant',replyTo:'q',localExchange:'off',text:'answer'};
        const read=(q,r)=>scoutLocalHistory({scopeMode:'off',scopeProject:'current',thread:{content:[{...u,...q},{...a,...r}]}}).length;
        return [read({},{}),read({scopeId:'other'},{}),read({sources:[{}]},{}),read({},{localExchange:'page'}),
          read({},{deliveries:[{}]}),read({},{text:'z'.repeat(4001)}),read({},{replyTo:'other'})];
      });
      assert.deepEqual(shape,[2,0,0,0,0,0,0]);
      const denied=await page.evaluate(async()=>{
        const user={role:'user',content:'a'},answer={role:'assistant',content:'b'};
        return Promise.all([[user],[answer,user],[{role:'system',content:'test'},answer],[user,{...answer,content:'x'.repeat(4000)}],
          Array(4).fill([user,answer]).flat()].map(history=>fetch('/api/assistant/reason',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({prompt:'hello',history})}).then(r=>r.status)));
      });
      assert.deepEqual(denied,[400,400,400,400,400]);
      assert.deepEqual(errors,[]);
      console.log('PASS cross-mode corrections, format overrides, history limits and isolation');
      console.log('PASS model isolation, numeric and choice answers, local steering and service failure');
    }),{reasoningPort:String(server.address().port),reasoningKey:'private'});
  }finally{
    hold.resolve();
    server.close();
    server.closeAllConnections();
  }
}
run().catch(e=>{console.error(e);process.exitCode=1;});

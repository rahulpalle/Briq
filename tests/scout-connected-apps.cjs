// Real Scout UI and server with local model and provider fixtures only.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const answer=text=>Response.json({output:[{content:[{type:'output_text',text}]}]});
const call=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const errors=[],requests=[],seen=[],tools=[],contexts=[];
  let mode='normal',lookUp='',reductions=0;
  const waiting=Promise.withResolvers(),resume=Promise.withResolvers(),inFlight=[];
  const server=createServer(createWorkspaceHandler({
    apiKey:'fixture',anthropicKey:'',geminiKey:'',models:['gpt-5-mini'],
    queryModel:async(url,init)=>{
      const data=JSON.parse(init.body);
      const input=data.input.at(-1).content;
      const ctx=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      if(data.instructions.includes('requested inbox briefing')){
        if(data.tools)errors.push('Unexpected tools during read-only briefing');
        contexts.push(ctx);
        return answer(mode==='denyBrief'?'I don’t have access to this inbox.':'Brief based on supplied evidence.');
      }
      if(!data.tools){
        if(!data.instructions.includes('batch of email'))errors.push('Unexpected model task');
        if(ctx.messages)seen.push(...ctx.messages.map(m=>m.subject));
        if(ctx.notes){
          reductions++;
          return answer(ctx.notes.join('\n').replaceAll('~',''));
        }
        return answer(ctx.messages.map(m=>m.subject).join(', ')+(mode==='large'?'~'.repeat(4000):''));
      }
      const search=data.tools.find(t=>t.name==='search_connected_app');
      tools.push(search?.parameters.properties.app.enum || []);
      contexts.push(ctx);
      if(mode==='account' && !ctx.steps.length){
        assert.ok(data.tools.some(tool=>tool.name==='inspect_account'));
        return call('inspect_account',{source:'usage'});
      }
      if(mode==='deny' && !ctx.steps.length)return answer('I cannot access your connected files.');
      if(lookUp && !ctx.attachments.length && !ctx.mailReviews){
        return call('search_connected_app',{app:lookUp,query:'Plan',page:0,unreadOnly:false,allPages:lookUp==='gmail'});
      }
      if(lookUp==='notion' && !ctx.steps.length){
        const {id}=JSON.parse(ctx.attachments[0].text).matches[0];
        return call('read_connected_file',{provider:'notion',id});
      }
      return answer('Brief based on supplied evidence.');
    }
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    const base='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
    const p=await browser.newPage();
    p.on('pageerror',e=>errors.push(e.message));
    await p.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
    const status=Object.fromEntries(['gmail','outlook','drive','onedrive','onenote','notion','google','microsoft'].map(key=>
      [key,{configured:true,connected:true}]));
    status.gmail.mailboxes=['a','b'].map(key=>({email:key+'@example.test',connectionId:key.repeat(16)}));
    await p.route('**/api/accounts/status',r=>mode==='offline'?r.fulfill({status:503,json:{}}):r.fulfill({json:status}));
    await p.route(/\/api\/(accounts\/(gmail|outlook|drive|onedrive)|notion|onenote)\//,r=>{
      const url=new URL(r.request().url()),params=url.searchParams;
      const app=url.pathname.split('/').at(-2),op=url.pathname.split('/').at(-1);
      if(r.request().method()!=='GET')errors.push('Unexpected write');
      if(op==='inbox-unread')return r.fulfill({json:{unread:0}});
      // The workspace also refreshes folder badges independently of Scout.
      if(op==='list' && params.has('folder'))return r.fulfill({json:{items:[]}});
      requests.push({app,op,query:params.get('q'),unread:params.get('unread')});
      if(op==='pages')return r.fulfill({json:{pages:[{id:'private-note-id',title:'Plan',kind:'page'}]}});
      if(op==='content')return r.fulfill({json:{content:'Release in June',items:[]}});
      if(['drive','onedrive'].includes(app))return r.fulfill({json:{items:[{id:'private-cloud-id',name:'Plan.docx'}]}});
      const box=params.get('connection')?.[0] || 'c';
      if(mode==='partial' && app==='outlook')return r.fulfill({status:503,json:{error:'Offline'}});
      if(op==='list'){
        if(mode==='cancel'){
          inFlight.push(box);
          if(inFlight.length===2)waiting.resolve();
          return resume.promise.then(()=>r.fulfill({json:{items:[{id:'unused'}]}}).catch(()=>{}));
        }
        if(mode==='loop')return r.fulfill({json:{items:[],next:'repeated'}});
        if(mode==='skip' && !params.has('cursor'))return r.fulfill({json:{items:[],next:'0'}});
        const index=Number(params.get('cursor') || 0);
        const total=mode==='empty'?0:box==='a'?(mode==='large'?161:63):box==='b'?2:3;
        const items=Array.from({length:Math.max(0,Math.min(total-index,9))},(_,i)=>({id:String(i+index),unread:true}));
        if(index)items.unshift({id:String(index-1),unread:true});
        if(!index && total)items.unshift({id:'read',unread:false});
        return r.fulfill({json:{items,next:index+9<total?String(index+9):null}});
      }
      const id=params.get('id');
      return r.fulfill({json:{from:'Fixture',subject:box+id,unread:id!=='read',body:'Launch update. '.repeat(80)}});
    });
    await p.goto(base+'/chat/new',{waitUntil:'domcontentloaded'});
    await p.locator('#assistant-prompt').waitFor();
    await require('./delegate-scout.cjs')(p);
    await p.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantModel',':auto');
      if(assistantReadingMode()!=='workspace')throw Error('The default private chat must see its workspace.');
    });
    const ask=(question,fresh=true)=>p.evaluate(async({question,fresh,voice})=>{
      if(fresh)openAssistantThread(null);
      if(voice){
        const controller=new AbortController(),done=Promise.withResolvers();
        const session=createScoutVoiceSession(controller.signal,done.resolve);
        const timer=setTimeout(()=>done.reject(Error('Voice lookup timed out')),45000);
        try{
          const routed=session.send(question,session.status());
          if(routed)throw Error(routed);
          await done.promise;
        }finally{clearTimeout(timer);controller.abort();}
      }else await sendAssistantMessage(question);
      return assistantConversation()?.content.at(-1)?.text || $('assistant-status').textContent;
    },{question,fresh,voice:process.argv.includes('--voice')});
    requests.length=0;
    const prompt='brief me on all unread emails';
    const reply=await ask(prompt);
    assert.match(reply,/Checked 68 unread emails in Gmail \(65\) and Outlook \(3\)/,reply);
    const review=contexts.at(-1).mailReviews[0];
    assert.equal(review.count,68);
    assert.equal(seen.length,68);
    assert.equal(new Set(seen).size,68);
    assert.match(review.notes.join(' '),/\ba0\b/);
    assert.match(review.notes.join(' '),/\ba62\b/);
    assert.doesNotMatch(JSON.stringify(review),/aaaaaaaaaaaaaaaa/);
    const lists=requests.filter(r=>r.op==='list');
    assert.ok(lists.every(r=>r.unread==='1' && !r.query),JSON.stringify(lists));
    console.log('PASS all 68 unread messages, distinct account IDs, read exclusion and multiple digest batches');
    requests.length=0;
    await ask('What is a launch plan?');
    assert.deepEqual(requests,[]);
    assert.deepEqual(tools.at(-1).sort(),['drive','gmail','notion','onedrive','onenote','outlook']);
    assert.deepEqual(contexts.at(-1).calendars,['google','microsoft']);
    assert.doesNotMatch(JSON.stringify(contexts.at(-1)),/@example.test/);
    for(const q of ['now give me a summary on unread emails','unread emails are connected','j bruh chck my inbox']){
      await ask(q,false);
      assert.match(await p.evaluate(()=>assistantConversation().content.at(-1).text),/Checked 68 unread emails/,q);
    }
    mode='denyBrief';
    assert.match(await ask(prompt),/Top senders and sample subjects[\s\S]+Fixture \(68\)/);
    mode='normal';
    await p.evaluate(()=>setWorkspacePreference('assistantModel','local'));
    assert.match(await ask(prompt),/Checked 68 unread emails[\s\S]+Fixture \(68\)/);
    await p.evaluate(()=>setWorkspacePreference('assistantModel',':auto'));
    const count=await p.evaluate(()=>{
      const items=Array.from({length:175},(_,i)=>create('Note','List fixture '+i));
      save([...files,...items,create('Folder','Scope'),{...create('Note','Deleted'),trash:true}]);
      return files.filter(f=>!f.trash&&!f.assistantChat&&!isContainer(f)).length;
    });
    assert.ok((await ask('howm any files do i have')).includes('**'+count+' files**'));
    await p.route('**/api/assistant/usage?*',r=>r.fulfill({json:{rows:[],weeklyRemainingFraction:0.375,credits:401}}));
    const usage=await ask('how much usaged do i have left');
    assert.match(usage,/37.5% left this week/);
    assert.match(usage,/401 credits/);
    mode='account';
    await ask('Can you check the available balance and explain it?');
    assert.match(contexts.at(-1).steps[0].result,/401 credits/);
    mode='normal';
    await p.route('**/api/assistant/usage?*',r=>r.fulfill({status:503,json:{}}));
    assert.match(await ask('how much scout usage do i have left'),/allowance unavailable/);
    assert.match(await ask('What apps are connected?'),/Gmail.*Outlook.*Google Calendar.*Microsoft Calendar/);
    mode='deny';lookUp='drive';
    assert.match(await ask('Look up our Plan in Drive'),/Brief based/);
    assert.equal(contexts.at(-1).steps[0].action,'Verify access');
    lookUp='';
    console.log('PASS inbox corrections, full file count, weekly usage, account discovery and lookup recovery');
    mode='partial';
    assert.match(await ask(prompt),/Partial results.*Gmail \(65\).*Outlook \(0\).*could not finish/);
    mode='empty';
    assert.match(await ask(prompt),/No unread/);
    mode='skip';
    assert.match(await ask('Brief me on unread emails in Outlook'),/3 unread emails in Outlook/);
    mode='offline';
    assert.match(await ask(prompt),/couldn’t check/);
    mode='normal';
    requests.length=0;
    assert.match(await ask('Summarize my unread Outlook emails'),/3 unread emails in Outlook/);
    assert.ok(requests.every(r=>r.app==='outlook'));
    console.log('PASS provider selection, failed status, partial results and empty inbox');
    mode='large';
    seen.length=0;
    assert.match(await ask(prompt),/166 unread emails/);
    assert.equal(new Set(seen).size,166);
    assert.ok(reductions>0);
    const notes=contexts.at(-1).mailReviews[0].notes.join(' ');
    assert.match(notes,/\ba0\b/);
    assert.match(notes,/\ba160\b/);
    mode='loop';
    assert.match(await ask(prompt),/couldn’t finish/);
    mode='cancel';
    const calls=contexts.length;
    requests.length=0;
    const running=ask(prompt);
    const timer=setTimeout(()=>waiting.reject(Error('Independent mailbox lists did not overlap')),10000);
    try{await waiting.promise;}finally{clearTimeout(timer);}
    await p.locator('#assistant-prompt').fill('Stop');
    await p.locator('#assistant-prompt').press('Enter');
    await running;
    resume.resolve();
    assert.deepEqual(inFlight.sort(),['a','b']);
    assert.deepEqual(requests.map(r=>[r.app,r.op]),[['gmail','list'],['gmail','list']]);
    assert.equal(contexts.length,calls);
    console.log('PASS 166 messages, multi-stage summaries, repeated cursors and cancellation');
    mode='normal';
    lookUp='gmail';
    requests.length=0;
    assert.match(await ask('Brief me on all emails about Plan'),/67 emails in Gmail/);
    assert.ok(requests.filter(r=>r.op==='list').every(r=>r.query==='Plan' && !r.unread));
    await p.evaluate(()=>setWorkspacePreference('assistantActions','false'));
    for(const app of ['drive','onedrive','onenote','notion']){
      lookUp=app;
      const reply=await ask('Find Plan in '+app);
      assert.match(reply,/Brief based/,reply);
      const ctx=contexts.at(-1);
      assert.doesNotMatch(JSON.stringify(ctx),/private-(note|cloud)-id/);
      assert.match(ctx.attachments[0].text,/Plan/);
      if(app==='notion')assert.match(ctx.steps.at(-1).result,/Release in June/);
    }
    lookUp='';
    await p.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    requests.length=0;
    assert.match(await ask('Check my inbox'),/limited/);
    assert.deepEqual(requests,[]);
    await ask('Tell me about notebooks');
    assert.deepEqual(tools.at(-1),[]);
    assert.deepEqual(errors,[]);
    console.log('PASS automatic connected file and note discovery, tool-driven mail search, no reads on unrelated prompts and restricted scope');
  }finally{await browser?.close();server.closeAllConnections();server.close()}
}
main().catch(error=>{console.error(error);process.exitCode=1});

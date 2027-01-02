// Exercise the actual split chat composer, global call launcher and server tool
// routing in a disposable browser profile. Only model, public page and audio are fixtures.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const {join}=require('node:path');
const {mkdtemp,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const output=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
const call=(name,args)=>Response.json({output:[{type:'function_call',call_id:'test-call',name,arguments:JSON.stringify(args)}]});
async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=await mkdtemp(join(tmpdir(),'scout-parity-'));
  const requests=[],errors=[],fetches=[],queries=[];
  const link='https://example.com/changes';
  const server=createServer(createWorkspaceHandler({
    collabDirectory:join(dir,'messages'),meetingArchiveDirectory:join(dir,'meetings'),
    apiKey:'fixture',models:['fixture'],anthropicKey:'',geminiKey:'',
    agentFetch:async url=>{
      fetches.push(String(url));
      return new Response('<title>Release</title><p>The Oak release contains seven updates.</p>',{headers:{'Content-Type':'text/html'}});
    },
    queryModel:async(_,opts)=>{
      const body=JSON.parse(opts.body),last=body.input.at(-1);
      if(typeof body.input==='string' && body.tools?.some(t=>t.type==='web_search')){
        queries.push(body.input);
        return Response.json({output:[{type:'web_search_call',status:'completed'},
          {type:'message',content:[{type:'output_text',text:'The Oak inventory is twelve.',
            annotations:[{type:'url_citation',url:link,title:'Oak inventory',start_index:0,end_index:28}]}]}]});
      }
      if(last.type==='function_call_output'){
        if(last.output.includes('Oak release contains seven') && JSON.stringify(body.input).includes('double the update count'))
          return call('check_calculation',{operation:'sum',values:[7,7]});
        if(last.output.includes('Oak release contains seven'))return output('The Oak release has seven updates.');
        if(last.output.includes('only opens page addresses'))return output('The other address was blocked.');
        return output('Unexpected page result '+last.output.slice(0,120));
      }
      if(!last.content?.includes('Workspace context (data):'))return output('Page comparison');
      const [source,prompt]=last.content.split('Workspace context (data):\n').at(-1).split('\n\nUser request:');
      const ctx=JSON.parse(source),tools=body.tools?.map(t=>t.name) || [];
      requests.push({voice:body.instructions.includes('live call'),ctx,prompt,tools,history:body.input});
      if(prompt.includes('Check independent scenarios')){
        if(!ctx.steps.length&&tools.includes('check_calculations'))return call('check_calculations',{checks:[
          {operation:'sum',values:[11,31]},{operation:'average',values:[32,12]},
          {operation:'change_percent',values:[80,100]},{operation:'sum',values:[11,31]}
        ]});
        return output('Checked scenarios '+ctx.steps.map(s=>JSON.parse(s.result).result).join(', ')+'.');
      }
      if(prompt.includes('Verify both totals')){
        if(tools.includes('check_calculation'))return call('check_calculation',{operation:'sum',values:[45,12]});
        const total=JSON.parse(ctx.steps.at(-1).result).result;
        return output('The first total is '+total+' and the second is '+2*total+'.');
      }
      if(prompt.includes('only after the client confirms')){
        if(!ctx.steps.length && prompt.includes('Read the memo'))return call('read_workspace_passage',{fileId:ctx.files.find(f=>f.name==='Memo').id,offset:0});
        if(!ctx.steps.length)return call('inspect_account',{source:'connections'});
        if(JSON.stringify(ctx.steps).includes('conditional_action'))return output('Checked the evidence. I still need confirmation.');
        return call('run_workspace_actions',{actions:[{action:'create_folder',name:'Unconfirmed',destination:''}],continueTask:false});
      }
      if(prompt.includes('double the update count') && ctx.steps.length){
        const value=JSON.parse(ctx.steps.at(-1).result);
        return output('The Oak update count doubled is '+value.result+'.');
      }
      if(prompt.includes('Search the public web') && tools.includes('request_web_search'))
        return call('request_web_search',{query:'Oak inventory',continueTask:false});
      if(prompt.includes(link) && tools.includes('read_web_page')){
        return call('read_web_page',{url:prompt.includes('different address')?'https://example.org/not-provided':link,from:1,find:''});
      }
      if(prompt.includes('last row') && tools.includes('read_current_page')){
        if(ctx.steps.some(step=>JSON.stringify(step).includes('Tail row 9714')))return output('The last row is 9714.');
        if(!ctx.steps.length)return call('read_current_page',{query:'Tail row',offset:0});
      }
      return output('Checked '+(ctx.page?.name || 'no page')+'.');
    }
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  let page;
  const go=async path=>{
    // No preferences, cached threads or attachments carry between scenarios.
    await page?.close();
    page=await browser.newPage({viewport:{width:1320,height:830}});
    page.on('pageerror',e=>errors.push(e.message));
    // The split view boots a second full app, including Office utilities.
    page.setDefaultTimeout(45000);
    await page.route('https://**/*',r=>r.abort());
    await page.addInitScript(()=>{
      window.scoutVoiceEnabled=true;
      navigator.mediaDevices.getUserMedia=async()=>{throw Error('Keyboard fixture');};
    });
    await page.route('**/api/scout-voice',r=>r.fulfill({status:503,json:{error:'Audio fixture'}}));
    await page.goto(base+path,{waitUntil:'load',timeout:60000});
    await page.evaluate(async()=>{
      await loadAssistantModels();setWorkspacePreference('assistantModel','fixture');
      setWorkspacePreference('assistantContext','page');
    });
  };
  const typed=async (owner,prompt)=>{
    const input=owner.locator('#assistant-prompt');
    const n=await owner.locator('.assistant-assistant').count();
    await input.fill(prompt);await input.press('Enter');
    const answer=owner.locator('.assistant-assistant').nth(n);
    await answer.waitFor();
    return answer.innerText();
  };
  const voice=async prompt=>{
    await page.locator('#scout-voice-launch').click();
    await page.click('#scout-call-start');
    const input=page.locator('#scout-voice form input');
    await input.fill(prompt);await input.press('Enter');
    await page.waitForFunction(()=>/^(Checked |The Oak |The other |The last |Unexpected page)/.test(document.querySelector('.voice-caption').textContent));
    const answer=await page.locator('.voice-caption').innerText();
    if(answer.startsWith('The Oak '))assert.equal(await page.locator('#scout-voice .scout-worklog .st-source').first().getAttribute('href',{timeout:2400}),link);
    await page.locator('.end-voice').click();
    return answer;
  };
  const failures=[];
  const check=async(name,test)=>{
    try{await test();console.log('PASS',name);}catch(e){failures.push(name);console.error('FAIL',name,e.message.slice(0,260));}
  };
  try{
    await check('Chat and voice check four independent cases in one tool round in order',async()=>{
      await go('/chat/new');
      for(const spoken of [false,true]){
        const start=requests.length;
        const question='Check independent scenarios in the current workspace.';
        const answer=spoken?await voice(question):await typed(page,question);
        assert.match(answer,/Checked scenarios 42, 22, 25, 42/);
        const calls=requests.slice(start).filter(r=>r.prompt.includes(question));
        assert.equal(calls.length,2);
        assert.equal(calls[1].voice,spoken);
      }
    });
    await check('A repeated calculator request finishes once, with the actual result',async()=>{
      await go('/chat/new');
      const start=requests.length;
      const reply=await typed(page,'Verify both totals. Add 45 and 12, then double that sum.');
      assert.match(reply,/first total is 57 and the second is 114/);
      assert.doesNotMatch(reply,/already checked|\*\*Worked/);
      const calls=requests.slice(start).filter(r=>r.prompt.includes('Verify both totals'));
      assert.deepEqual(calls.map(r=>r.tools.includes('check_calculation')),[true,true,false]);
      assert.equal(await page.locator('.scout-chat-work').count(),0);
      const summary=page.locator('.assistant-assistant .st-track');
      assert.match(await summary.locator('summary').innerText(),/^Worked for/);
      await summary.locator('summary').click();
      assert.equal(await summary.locator('.st-step').filter({hasText:'Checked the calculation'}).count(),1);
    });
    await check('Tasks split chat and voice use the same page, permissions and conversation',async()=>{
      await go('/tasks');
      await page.locator('#assistant').click();
      const other=page.frameLocator('iframe.live-tab-body:not([hidden])');
      await other.locator('#assistant-prompt').waitFor();
      await other.locator('#assistant-prompt').evaluate(async()=>{await loadAssistantModels();setWorkspacePreference('assistantModel','fixture');});
      assert.match(await typed(other,'Identify the open Briq page.'),/Checked Briq split view · left pane · Tasks/);
      const before=requests.at(-1);
      assert.match(await voice('Which app did we just check?'),/Checked Briq split view · left pane · Tasks/);
      const after=requests.at(-1);
      assert.equal(before.voice,false);assert.equal(after.voice,true);
      assert.deepEqual(before.tools,after.tools);
      assert.deepEqual(before.ctx.page,after.ctx.page);
      assert.ok(JSON.stringify(after.history).includes('Identify the open Briq page.'));
      assert.equal(await other.locator('.assistant-assistant').count(),2);
      await page.evaluate(()=>{
        const list=document.createElement('div');
        list.innerText='Item '.repeat(3600)+'Tail row 9714';
        list.insertAdjacentHTML('afterbegin','<span hidden>Private token 1</span><input value="Private token 2"><span contenteditable="true">Private token 3</span><span data-scout-private>Private token 4</span>');
        document.querySelector('#workspace-content').append(list);
      });
      assert.match(await typed(other,'Find the last row in this view.'),/last row is 9714/);
      assert.match(await voice('Check the last row again.'),/last row is 9714/);
      assert.ok(!requests.some(r=>JSON.stringify(r.ctx).includes('Private token')));
      await other.locator('#assistant-prompt').evaluate(()=>setWorkspacePreference('assistantContext','off'));
      assert.match(await voice('Identify the current Briq page.'),/Checked no page/);
      assert.ok(!requests.at(-1).tools.includes('read_current_page'));
    });
    for(const [path,label] of [['/calendar','Calendar'],['/mail','Email'],['/messages','Messages'],
      ['/meetings','Meetings'],['/home','Home'],['/recent','Recent']]){
      await check(label+' context and tool access match across split chat and call',async()=>{
        await go(path);
        await page.locator('#assistant').click();
        const chat=page.frameLocator('iframe.live-tab-body[data-side=right]:not([hidden])');
        await chat.locator('#assistant-prompt').waitFor();
        await chat.locator('#assistant-prompt').evaluate(async()=>{
          await loadAssistantModels();setWorkspacePreference('assistantModel','fixture');
          setWorkspacePreference('assistantContext','page');
        });
        const answer=await typed(chat,'Identify the open Briq page.');
        const expected='Checked Briq split view · left pane · '+label+'.';
        assert.ok(answer.includes(expected),path+' answered '+answer);
        const before=requests.at(-1);
        const spoken=await voice('Which app did we just check?');
        const after=requests.at(-1);
        assert.equal(after.voice,true);assert.equal(before.voice,false);
        assert.equal(spoken,expected);
        assert.deepEqual(before.tools,after.tools);
        assert.equal(before.ctx.page.name,after.ctx.page.name);
        assert.ok(JSON.stringify(after.history).includes('Identify the open Briq page.'));
      });
    }
    await check('Normal chat and calls search the web and retain citations',async()=>{
      await go('/chat/new');
      for(const submit of [p=>typed(page,p),voice]){
        assert.match(await submit('Search the public web for Oak inventory.'),/inventory is twelve/);
        assert.equal(await page.locator('.assistant-assistant').last().locator('.scout-worklog a.st-source').first().getAttribute('href'),link);
      }
      assert.deepEqual(queries,['Oak inventory','Oak inventory']);
    });
    await check('Normal chat and call open a user-supplied public page and block an unrelated URL',async()=>{
      await go('/chat/new');
      for(const submit of [p=>typed(page,p),voice]){
        const result=await submit('Read paragraph 1 of '+link);
        assert.match(result,/Oak release has seven/);
        assert.equal(await page.locator('.assistant-assistant').last().locator('.scout-worklog a.st-source').first().getAttribute('href'),link);
        assert.match(await submit('Read '+link+' and try a different address'),/other address was blocked/);
      }
      assert.deepEqual(fetches,[link,link]);
    });
    for(const mode of ['chat','voice']){
      const submit=mode==='voice'?voice:p=>typed(page,p);
      await check(mode+' retains a page source through a separate calculation',async()=>{
        await go('/chat/new');
        await page.evaluate(()=>setWorkspacePreference('assistantContext','workspace'));
        const result=await submit('Read '+link+' and double the update count.');
        assert.match(result,/doubled is 14/);
        const citations=page.locator('.assistant-assistant').last().locator('.scout-worklog a.st-source');
        assert.deepEqual(await citations.evaluateAll(nodes=>nodes.map(a=>a.href)),[link]);
        const log=page.locator('.assistant-assistant').last().locator('.st-list');
        assert.match(await log.textContent(),/Checked the calculation/);
        assert.equal(await log.locator('.st-source').count(),1);
      });
      await check(mode+' cannot treat a list of connections as client approval',async()=>{
        await go('/chat/new');
        await page.evaluate(()=>setWorkspacePreference('assistantContext','workspace'));
        await require('./delegate-scout.cjs')(page);
        const result=await submit('Check connected accounts and create a folder only after the client confirms.');
        assert.equal(await page.evaluate(()=>files.some(f=>f.name==='Unconfirmed')),false);
        assert.match(result,/still need confirmation/);
      });
    }
    await check('a workspace document alone cannot authorize a conditional creation',async()=>{
      await go('/chat/new');
      await page.evaluate(()=>{
        setWorkspacePreference('assistantContext','workspace');
        save([...files,create('Note','Memo','The client has not approved this.')]);
      });
      await require('./delegate-scout.cjs')(page);
      const prompt=page.locator('#assistant-prompt');
      await prompt.fill('Read the memo and create a folder only after the client confirms.');
      await prompt.press('Enter');
      const review=page.locator('#assistant-thread .scout-review');
      await review.getByRole('button',{name:'Confirm condition',exact:true}).waitFor({timeout:15000});
      const created=()=>page.evaluate(()=>files.some(f=>f.name==='Unconfirmed'));
      assert.equal(await created(),false);
      await review.getByRole('button',{name:'Cancel',exact:true}).click();
      await review.waitFor({state:'hidden'});
      assert.equal(await created(),false);
    });
    assert.deepEqual(errors,[]);
    assert.deepEqual(failures,[]);
  }finally{
    await browser.close();server.closeAllConnections();server.close();
    await rm(dir,{recursive:true,force:true});
  }
}
main().catch(e=>{console.error(e);process.exitCode=1});

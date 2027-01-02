// Hold a provider stream between actual tool events. Nothing in the UI may
// invent a query, a source or a completed step while the provider is idle.
const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdir}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium}=require('playwright');
const prompt='We need 25 seats. Microsoft 365 quoted us $9 per seat per month and Google Workspace quoted $12. Compare the costs and check the web for billing terms we should watch for.';
const query='Google Workspace flexible vs annual billing';
const query2='Microsoft 365 business plans annual commitment';
const prose='At your rates, Microsoft 365 saves **$75 a month** or **$900 a year** for 25 seats.';
const text=prose+' [Plan terms](https://microsoft.com/terms) · [Billing](https://workspace.google.com/plans)';
const links=['https://microsoft.com/terms','https://workspace.google.com/plans','https://support.google.com/terms',
  'https://example.org/monthly','https://example.org/annual','https://example.org/monthly#same'];
async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  let push,finish,finishImage,imageRounds=0;
  const structured='Return JSON only. Give the updated status of the design sprint as approved.';
  let firstDraft=true;
  const errors=[],proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  const server=createServer(createWorkspaceHandler({
    apiKey:'fixture',anthropicKey:'',geminiKey:'',models:['fixture'],
    queryModel:async(_,opts)=>{
      const body=JSON.parse(opts.body);
      const content=Array.isArray(body.input)&&body.input.at(-1)?.content;
      if(Array.isArray(content)&&content.some(part=>part.type==='input_image')){
        const values=[[14,3],[21,8]][imageRounds++];
        if(values)return Response.json({output:[{type:'function_call',name:'check_calculation',
          arguments:JSON.stringify({operation:'sum',values})}]});
        await new Promise(resolve=>{finishImage=resolve;});
        return Response.json({output:[{type:'message',content:[{type:'output_text',text:'The totals are 17 and 29.'}]}]});
      }
      if(Array.isArray(body.input)&&body.input.at(-1).content.endsWith(structured)&&
          body.input.at(-1).content.includes('Workspace context (data):')){
        const text=firstDraft?'Status approved.':'{"status":"approved"}';
        if(!firstDraft)assert.equal(body.tools,undefined);
        firstDraft=false;
        return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
      }
      if(body.input===query){
        assert.equal(body.stream,true);
        assert.match(body.instructions,/Bold only the key result/);
        const stream=new ReadableStream({start(controller){
          push=event=>controller.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\n\n'));
          finish=()=>{
            const annotations=links.map(url=>({type:'url_citation',url,title:'Sample plan',end_index:text.length}));
            push({type:'response.completed',response:{output:[{type:'message',content:[{type:'output_text',text,annotations}]}]}});
            controller.close();
          };
        }});
        return new Response(stream,{headers:{'content-type':'text/event-stream'}});
      }
      if(!body.input.at(-1).content.includes('Workspace context (data):'))return Response.json({output_text:'Team plans'});
      return Response.json({output:[{type:'function_call',name:'request_web_search',arguments:JSON.stringify({query,continueTask:false})}]});
    }
  }));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH,args:['--mute-audio']});
  try{
    for(const voice of [false,true]){
      const page=await browser.newPage({viewport:{width:1250,height:860},deviceScaleFactor:1.5});
      page.setDefaultTimeout(12000);
      page.setDefaultNavigationTimeout(90000);
      page.on('pageerror',err=>errors.push(err.message));
      await page.addInitScript(()=>{
        window.scoutVoiceEnabled=true;
        navigator.mediaDevices.getUserMedia=async()=>{throw Error('Test without a microphone');};
      });
      await page.route('https://**/*',route=>route.abort());
      await page.route('**/api/scout-voice',r=>r.fulfill({status:503,json:{error:'Audio fixture'}}));
      await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new');
      await require('./delegate-scout.cjs')(page);
      await page.evaluate(async()=>{
        await loadAssistantModels();
        setWorkspacePreference('assistantModel','fixture');
        setWorkspacePreference('assistantContext','workspace');
      });
      if(voice){
        await page.locator('#scout-voice-launch').click();
        await page.click('#scout-call-start');
      }
      const field=page.locator(voice?'#scout-voice form input':'#assistant-prompt');
      const host=page.locator(voice?'#scout-voice footer>.scout-worklog':'#assistant-thread .scout-worklog').last();
      const detail=host.locator('details');
      const summary=host.locator('summary');
      const check=async name=>{
        for(const theme of ['light','dark']){
          await page.evaluate(theme=>synchronousTheme.set(theme),theme);
          await page.evaluate(()=>document.fonts.ready);
          await host.waitFor();
          assert.ok(await host.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Timeline overflow '+name);
          if(proof){
            const message=host.locator('xpath=parent::article');
            const box=await (!voice && await message.count()?message:host).boundingBox();
            const clip=voice?{x:box.x-10,y:box.y-10,width:box.width+20,height:box.height+20}:
              {x:box.x-14,y:box.y-148,width:box.width+28,height:box.height+176};
            await page.screenshot({clip,path:join(proof,(voice?'voice':'chat')+'-'+name+'-'+theme+'.png'),animations:'disabled'});
          }
        }
      };
      if(!voice){
        // A plain inference turn has no tool detail to expand. The room,
        // chat and call all use this renderer.
        await page.evaluate(()=>{
          const item=document.createElement('div');
          item.id='plain-turn';
          item.className='scout-worklog scout-chat-work';
          document.querySelector('#assistant-thread').append(item);
          scoutTimeline.render(item,{started:Date.now(),steps:[{label:'Thinking'}]});
        });
        const plain=page.locator('#plain-turn');
        assert.equal(await plain.innerText(),'Thinking');
        assert.equal(await plain.locator('.st-up,.st-clock,.st-logo').count(),0);
        assert.equal(await plain.locator('summary').getAttribute('aria-disabled'),'true');
        await plain.locator('summary').click();
        assert.equal(await plain.locator('details').getAttribute('open'),null);
        for(const theme of ['light','dark']){
          await page.evaluate(theme=>synchronousTheme.set(theme),theme);
          assert.ok(await plain.locator('.st-label').evaluate(node=>{
            const style=getComputedStyle(node),ink=getComputedStyle(node.closest('.scout-worklog')).color;
            return style.color!==ink&&!style.backgroundImage.includes(ink);
          }),'Thinking must stay softer than body text in '+theme);
          if(proof)await plain.screenshot({path:join(proof,'thinking-'+theme+'.png'),animations:'disabled'});
        }
        await plain.evaluate(node=>node.remove());
        // Reusing a screenshot across calculator calls should not alternate
        // identical read/check rows on every round of the same response.
        await page.evaluate(async()=>{
          const canvas=document.createElement('canvas');
          canvas.getContext('2d').fillText('14 + 3, 21 + 8',10,40);
          const blob=await new Promise(resolve=>canvas.toBlob(resolve));
          await attachScoutUploads([new File([blob],'Screenshot.png',{type:'image/png'})]);
        });
        await field.fill('Check both totals in this screenshot.');
        await field.press('Enter');
        await summary.locator('.st-label').getByText('Thinking',{exact:true}).waitFor();
        await summary.click();
        const rows=detail.locator('.st-list .st-step');
        const completed=['Read Screenshot.png','Checked the calculation'];
        await detail.locator('.st-spin').waitFor();
        assert.deepEqual(await rows.allTextContents(),[...completed,'Thinking']);
        assert.equal(imageRounds,3);
        await check('screenshot-live');
        finishImage();
        await summary.filter({hasText:'Worked for'}).waitFor();
        for(let i=0;i<3;i++){
          await summary.click();
          assert.deepEqual(await rows.allTextContents(),completed);
          await summary.click();
        }
        await summary.click();
        await check('screenshot-complete');
        assert.deepEqual(await page.evaluate(()=>assistantConversation().content.at(-1).worklog.steps.map(s=>s.label)),completed);
        await page.evaluate(()=>openAssistantThread(null));
        // Reopen a log saved before deduplication. Keep different files, queries,
        // details and a failed attempt, and let a live retry have the spinner.
        const history=await page.evaluate(()=>{
          const read={label:'Read Screenshot.png',status:'done'};
          const checked={label:'Checked the calculation',status:'done'};
          const search={label:'Searched the web',status:'done',queries:['first query']};
          const steps=[read,checked,read,checked,{...read,label:'Read Other.png'},
            search,{...search,queries:['second query']},search,
            {...checked,status:'failed'},{...checked,detail:'Item 2'}];
          const log=scoutTimeline.view({ms:147000,steps});
          const saved=[...log.querySelectorAll('.st-step')].map(row=>
            [...row.children].slice(1).map(span=>span.textContent).join(' / '));
          scoutTimeline.render(log,{started:Date.now(),steps:[read,checked,read,checked,{label:'Reading Screenshot.png'}]});
          return {saved,live:[...log.querySelectorAll('.st-step')].map(row=>row.textContent),
            spins:log.querySelectorAll('.st-spin').length};
        });
        assert.deepEqual(history,{saved:[...completed,'Read Other.png','Searched the web / first query',
          'Searched the web / second query','Checked the calculation · Unsuccessful','Checked the calculation / Item 2'],
          live:['Checked the calculation','Reading Screenshot.png'],spins:1});
        console.log('PASS screenshot, repeated calculations, dropdown toggles, saved history and live retries');
      }
      push=null;
      await field.fill(prompt);
      await field.press('Enter');
      await summary.getByText(query,{exact:true}).waitFor();
      assert.equal(await summary.locator('.st-heading > :first-child').getAttribute('role'),'status');
      const label=summary.locator('.st-label');
      assert.equal(await label.evaluate(el=>getComputedStyle(el).animationName),'st-shimmer');
      await page.emulateMedia({reducedMotion:'reduce'});
      assert.equal(await label.evaluate(el=>getComputedStyle(el).animationName),'none');
      await page.emulateMedia({reducedMotion:'no-preference'});
      await check('compact');
      assert.equal(await host.locator('.st-source').count(),0);
      const first=await host.locator('.st-clock').innerText();
      await page.waitForFunction(first=>[...document.querySelectorAll('.st-clock')].some(el=>el.innerText!==first),first);
      await summary.click();
      assert.equal(await detail.getAttribute('open'),'');
      assert.ok(push);
      push({type:'response.output_item.done',item:{type:'reasoning',text:'Not for the timeline'}});
      push({type:'response.output_item.done',item:{type:'web_search_call',status:'completed',action:{type:'search',queries:[query,query2]}}});
      await detail.locator('.st-list').getByText(query2,{exact:true}).waitFor();
      assert.equal(await detail.locator('.st-list .st-query').count(),2);
      assert.doesNotMatch(await host.innerText(),/Not for the timeline/);
      push({type:'response.output_item.done',item:{type:'web_search_call',status:'completed',action:{type:'open_page',url:links[0]}}});
      await detail.locator('.st-list .st-source').first().waitFor();
      assert.equal(await detail.locator('.st-source').count(),1);
      await check('expanded');
      finish();
      await host.locator('summary').filter({hasText:'Worked for'}).waitFor();
      assert.equal(await detail.getAttribute('open'),null);
      assert.equal(await host.locator('.st-count').innerText(),'5 sources');
      assert.equal(await summary.locator('.st-label').evaluate(el=>getComputedStyle(el).animationName),'none');
      await check('complete');
      await summary.click();
      assert.equal(await detail.locator('.st-list .st-check').count(),3);
      assert.match(await detail.locator('.st-list').innerText(),/4 cited domains/);
      assert.equal(await detail.locator('.st-list .st-spin').count(),0);
      await check('history');
      await detail.locator('.st-more').click();
      assert.equal(await detail.locator('.st-source').count(),5);
      if(proof)await check('sources');
      assert.equal(await detail.locator('.st-source').first().getAttribute('href'),links[0]);
      assert.ok(await detail.locator('.st-source').evaluateAll(links=>links.every(a=>a.rel.includes('noreferrer'))));
      if(voice)await page.locator('.end-voice').click();
      const reply=page.locator('#assistant-thread .assistant-assistant').last();
      assert.equal(await reply.locator('.scout-worklog a.st-source').first().getAttribute('href'),links[0]);
      assert.equal(await reply.locator('.st-count').innerText(),'5 sources');
      assert.equal(await reply.locator(':scope > p').innerText(),prose.replaceAll('**',''));
      assert.equal(await reply.locator(':scope > p a').count(),0);
      await page.setViewportSize({width:390,height:750});
      await page.emulateMedia({reducedMotion:'reduce'});
      const saved=reply.locator('.scout-worklog');
      await saved.waitFor();
      if(await saved.locator('details').getAttribute('open')===null)await saved.locator('summary').click();
      assert.equal(await saved.locator('.st-list .st-query').count(),2);
      assert.ok(await saved.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      const unsafe=await page.evaluate(()=>scoutTimeline.view({ms:10,steps:[],sources:[
        {url:'javascript:alert(1)'},{url:'https://user:secret@example.com'},{url:'data:text/html,test'}
      ]}).querySelectorAll('a').length);
      assert.equal(unsafe,0);
      if(!voice){
        const cases=await page.evaluate(()=>{
          const one='https://example.org/first',two='https://example.org/second';
          const links=[{url:one+'#section',title:'Quarterly report'},{url:two,title:'Price history'},{url:one}];
          const log=scoutTimeline.view({sources:links});
          const marker='[Report]('+one+')',second='[History]('+two+')';
          const lead='Total **$12**. ';
          const text=lead+marker+' · '+second;
          const format=(text,webCitations=links)=>scoutInline.callText({text,webCitations});
          const table='| Row | Value |\n| --- | --- |\n| A | 12 |';
          return {
            count:log.querySelector('summary').textContent,
            pages:[...log.querySelectorAll('a')].map(link=>[link.href,link.textContent]),
            bare:format(text),
            positioned:format(text,[{url:one,before:lead.length,after:lead.length+marker.length},
              {url:two,before:text.length-second.length,after:text.length}]),
            preserved:['See '+marker+'.',text.replace(two,'https://example.org/uncited'),
              'Example \x60items[1]\x60. [4]',table,'\x60\x60\x60md\n'+text+'\n\x60\x60\x60'].every(s=>format(s)===s),
            stale:format('Cost $12.',[{url:one,before:5,after:8}])
          };
        });
        assert.deepEqual(cases,{count:'2 sources',
          pages:[['https://example.org/first#section','example.org · Quarterly report'],
            ['https://example.org/second','example.org · Price history']],
          bare:'Total **$12**.',positioned:'Total **$12**.',preserved:true,stale:'Cost $12.'});
        await page.evaluate(()=>openAssistantThread(null));
        await field.fill(prompt);
        await field.press('Enter');
        await summary.getByText(query,{exact:true}).waitFor();
        await page.getByRole('button',{name:'Stop response'}).click();
        await page.waitForFunction(()=>!assistantRequests.size);
        assert.equal(await page.locator('#assistant-thread .st-live').count(),0);
        assert.equal(await page.locator('#assistant-thread .st-check').count(),0);
      }
      await page.evaluate(()=>openAssistantThread(null));
      firstDraft=true;
      if(voice){
        await page.locator('#scout-voice-launch').click();
        await page.click('#scout-call-start');
      }
      await field.fill(structured);
      await field.press('Enter');
      await host.locator('summary').filter({hasText:'Worked for'}).waitFor({timeout:12000});
      if(await detail.getAttribute('open')===null)await summary.click();
      await detail.getByText('Parsed the JSON response',{exact:true}).waitFor({timeout:5000});
      assert.equal(await detail.locator('.st-error').count(),1);
      assert.match(await detail.innerText(),/Invalid JSON/);
      assert.doesNotMatch(await detail.innerText(),/Status approved\./);
      console.log('PASS',voice?'Voice':'Chat','live search, streamed queries and sources, history, theme switch and narrow view');
      await page.close();
    }
    assert.deepEqual(errors,[]);
  }finally{await browser.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});

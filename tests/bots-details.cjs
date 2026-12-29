const assert=require('node:assert/strict');
const {chromium}=require('playwright');
const {createServer}=require('node:http');
const {mkdtempSync,rmSync}=require('node:fs');
const {join}=require('node:path');
const {tmpdir}=require('node:os');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=mkdtempSync(join(tmpdir(),'bots-test-'));
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',collabDirectory:dir,
    queryModel:async()=>Response.json({output:[{type:'message',content:[{type:'output_text',text:'Prepared a brief.'}]}]})}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try{
    for(const theme of ['dark','light']){
      const page=await browser.newPage({viewport:{width:1280,height:790},colorScheme:theme,reducedMotion:'reduce'});
      const errors=[];
      page.on('pageerror',e=>{console.log(e.message);errors.push(e.message);});
      page.setDefaultTimeout(20000);
      await page.route('https://**/*',route=>route.abort());
      await page.addInitScript(t=>{if(self===top)localStorage.setItem('synchronous.theme',t);},theme);
      await page.goto(base+'/agents');
      await page.evaluate(()=>{
        const now=Date.now();
        const agent={id:'brief',name:'Morning brief',instructions:'Lead with the most important deadline. Keep the summary short and include links to relevant messages.',description:'A daily plan based on your meetings and priority messages.',skills:['writing'],task:'Summarize today’s meetings, unread messages and overdue tasks. Highlight anything that needs a decision before noon.',access:['mail','calendar'],source:'workspace',updated:now};
        const save=(key,value)=>workspaceStorage.setItem(key,JSON.stringify(value));
        save('synchronous.agents.v1',[
          {...agent,schedule:{repeat:'daily',time:'07:00',day:1,since:now}},
          {...agent,id:'priority',name:'Priority messages',task:'Draft a reply for review and flag any deadlines.',trigger:{event:'mail_received',match:'launch',since:now}},
          {...agent,id:'research',name:'Competitor research',agentState:'archived',task:'Compare pricing and recent product updates for the weekly review.',instructions:'Use public release notes and price lists. Link to every source.'},
          {...agent,id:'travel',name:'Travel planner',agentState:'trash',task:'Prepare an itinerary for the team trip.',instructions:'Use local times for departures and arrivals.'}
        ]);
        save(scoutMemoryKey,[{title:'Meeting time zone',text:'Use Eastern time for meetings and reminders, even when I am traveling.',project:null,at:now}]);
        save(scoutSkillsKey,[{id:'writing',name:'Writing style',description:'Apply the team’s voice and formatting guidelines.',instructions:'Lead with the decision. Use short sentences and plain language. Keep names, dates and amounts intact.'}]);
        files.push({id:'thread',type:'Chat',name:'Review launch milestones',assistantChat:true,agentRun:'manual',updated:now,created:now-9000,content:[
          {role:'user',id:'question',text:'Which launch milestones are overdue?',at:now-9000},
          {role:'assistant',id:'answer',replyTo:'question',text:'The landing page copy needs approval. Checkout testing is due today.',agentSteps:['list_tasks','read_files'],at:now}]});
        workspaceStorage.setItem(scoutAgentRefKey('thread'),'general-project');
        save('synchronous.files',files);
      });
      const root=page.locator('#local-workspace');
      const shot=async key=>{
        if(process.env.SCREENSHOTS)await page.screenshot({path:join(process.env.SCREENSHOTS,theme+'-'+key+'.png'),animations:'disabled'});
      };
      for(const section of ['agents','automations','triggers','skills','memory','logs','templates','archived','trash']){
        await page.goto(base+'/agents'+(section==='agents'?'':'/'+section));
        const first=root.locator('.agents-open').first();
        await first.waitFor();
        await shot(section+'-list');
        await first.click();
        await root.locator('.bot-heading').waitFor();
        await page.mouse.move(0,0);
        const title=await root.locator('h2').first().innerText();
        if(section==='agents')assert.equal(await root.locator('textarea').count(),0);
        await shot(section);
        await page.reload({waitUntil:"domcontentloaded"});
        await root.locator('.bot-heading').waitFor();
        assert.equal(await root.locator('h2').first().innerText(),title);
        await page.setViewportSize({width:390,height:844});
        await shot(section+'-mobile');
        assert(await root.evaluate(el=>el.scrollWidth<=el.clientWidth+1),section);
        if(section==='triggers'){
          await root.getByRole('button',{name:'Test',exact:true}).click();
          await page.locator('.workspace-dialog input').fill('Launch update');
          await page.locator('.workspace-dialog input').press('Enter');
          await page.getByText('Sample matches the trigger. No action was run.',{exact:true}).waitFor();
          await page.locator('.workspace-dialog button').last().click();
        }
        if(section==='memory'){
          await root.getByRole('button',{name:'Edit',exact:true}).click();
          await page.locator('dialog[open] textarea').fill('Use Eastern time.');
          await page.getByRole('button',{name:'Save memory'}).click();
          await root.getByText('Use Eastern time.',{exact:true}).waitFor();
        }
        await root.locator('.bot-heading button').first().click();
        await first.waitFor();
        await page.setViewportSize({width:1280,height:790});
        console.log(theme,section,title);
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
  }finally{await browser.close();server.closeAllConnections();server.close();rmSync(dir,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});

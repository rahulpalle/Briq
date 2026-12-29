const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const requests=[];
  const reply=text=>Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  const server=createServer(createWorkspaceHandler({models:['fixture'],apiKey:'fixture',anthropicKey:'',geminiKey:'',
    queryModel:async(url,opts)=>{
      const payload=JSON.parse(opts.body);
      const content=payload.input?.at?.(-1)?.content ?? payload.messages?.at?.(-1)?.content ?? '';
      const text=typeof content==='string'?content:Array.isArray(content)?content.map(part=>part.text || '').join('\n'):'';
      requests.push(text);
      if(text.includes('Write reusable instructions for a personal skill'))return reply('Keep every reply to three short points.');
      if(!payload.tools)return reply(JSON.stringify({text:'Background skill result',files:[],tasks:[]}));
      return reply('Skill reply');
    }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  try{
    const page=await browser.newPage({viewport:{width:1200,height:900},reducedMotion:'reduce'});
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.setDefaultTimeout(12000);
    await page.route('https://**/*',route=>route.abort());
    const content=page.locator('#local-workspace'),dialog=page.locator('#file-action-dialog');
    const button=(host,name)=>host.getByRole('button',{name,exact:true});
    await page.goto(base+'/agents/skills');
    await content.getByRole('heading',{name:'Skills',exact:true}).waitFor();
    await content.getByText('No skills yet').waitFor();
    await button(content,'Concise briefs template').click();
    await dialog.getByLabel('Name',{exact:true}).waitFor();
    assert.equal(await dialog.getByLabel('Name',{exact:true}).inputValue(),'Concise briefs');
    await dialog.getByLabel('Description',{exact:true}).fill('Turns notes into a few short points.');
    await button(dialog,'Improve with AI').click();
    await dialog.getByLabel('Instructions',{exact:true}).waitFor();
    await page.waitForFunction(()=>document.querySelector('#file-action-dialog textarea')?.value==='Keep every reply to three short points.');
    await button(dialog,'Create skill').click();
    await dialog.waitFor({state:'hidden'});
    await page.waitForURL(url=>url.pathname.startsWith('/agents/skills/'));
    await content.getByRole('heading',{name:'Concise briefs'}).waitFor();
    await content.getByText('Keep every reply to three short points.').waitFor();
    await button(content,'Skills').click();
    await page.waitForURL(base+'/agents/skills');
    await content.getByPlaceholder('Search skills').fill('short points');
    await button(content,'Concise briefs').waitFor();
    await content.getByPlaceholder('Search skills').fill('missing skill');
    await content.getByText('No matching skills').waitFor();
    await content.getByPlaceholder('Search skills').fill('');
    await button(content,'New skill').click();
    await dialog.getByLabel('Name',{exact:true}).fill('Status update');
    await dialog.getByLabel('Instructions',{exact:true}).fill('Write a short status update.');
    await button(dialog,'Create skill').click();
    await dialog.waitFor({state:'hidden'});
    await content.getByRole('heading',{name:'Status update'}).waitFor();

    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      workspaceStorage.setItem('synchronous.assistantApproval','auto');
      openAssistantThread(null);
    });
    await page.locator('#assistant-add').click();
    await page.locator('#assistant-add-skill').click();
    await page.locator('#assistant-attach-dialog[open]').waitFor();
    await button(page.locator('#assistant-attach-dialog'),'New skill').click();
    await dialog.getByLabel('Name',{exact:true}).fill('Launch recap');
    await dialog.getByLabel('Instructions',{exact:true}).fill('Keep recaps short.');
    await button(dialog,'Create skill').click();
    await dialog.waitFor({state:'hidden'});
    await page.locator('#assistant-attach-dialog[open]').waitFor();
    await button(page.locator('#assistant-attach-dialog'),'Launch recap').waitFor();
    await button(page.locator('#assistant-attach-dialog'),'Concise briefs').click();
    await page.locator('#assistant-attach-dialog').waitFor({state:'hidden'});
    await page.getByRole('button',{name:'Detach skill Concise briefs'}).waitFor();
    assert.equal(await page.getByRole('button',{name:'Detach skill Launch recap'}).count(),0);
    const live=page.waitForRequest(request=>request.url()===base+'/api/assistant' && request.method()==='POST');
    await page.getByPlaceholder('Work with Scout').fill('Summarize the launch notes');
    await page.getByPlaceholder('Work with Scout').press('Enter');
    const liveTurn=(await live).postDataJSON().messages.at(-1).content;
    for(const text of ['Keep every reply to three short points.','Summarize the launch notes'])assert.ok(liveTurn.includes(text),text);
    await page.locator('.assistant-assistant').filter({hasText:'Skill reply'}).waitFor();

    requests.length=0;
    await page.getByPlaceholder('Work with Scout').fill('Background: Summarize the launch notes');
    await page.getByPlaceholder('Work with Scout').press('Enter');
    await page.getByText('Working in the background.').waitFor();
    await page.waitForFunction(()=>!scoutPending().length,null,{timeout:30000});
    await page.locator('.assistant-assistant').filter({hasText:'Background skill result'}).waitFor();
    assert.ok(requests.some(text=>text.includes('Keep every reply to three short points.') && text.includes('Summarize the launch notes')),requests.join('\n---\n'));

    await page.goto(base+'/agents');
    await button(content,'New agent').click();
    await dialog.getByLabel('Name',{exact:true}).fill('Launch brief');
    await dialog.getByLabel('Instructions',{exact:true}).fill('Write a three-point launch brief.');
    await dialog.getByLabel('Concise briefs').check();
    await button(dialog,'Create agent').click();
    await dialog.waitFor({state:'hidden'});
    await content.getByRole('heading',{name:'Launch brief'}).waitFor();
    await button(content,'Concise briefs').click();
    await page.waitForURL(url=>url.pathname.startsWith('/agents/skills/'));
    await button(content,'Launch brief').waitFor();
    await button(content,'Delete').click();
    await button(page.locator('.workspace-dialog'),'Delete skill').click();
    await page.waitForURL(base+'/agents/skills');
    assert.equal(await page.evaluate(()=>scoutSkills().some(skill=>skill.name==='Concise briefs')),false);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'))[0].skills),[]);
    await page.goto(base+'/agents/agent/'+await page.evaluate(()=>JSON.parse(workspaceStorage.getItem('synchronous.agents.v1'))[0].id));
    await content.getByText('No skills attached.').waitFor();
    assert.deepEqual(errors,[]);
    console.log('Skills passed, including templates, chat attach, background work, agent use and delete cleanup');
  }finally{
    await browser.close();
    server.closeAllConnections();
    server.close();
  }
})().catch(error=>{console.error(error);process.exitCode=1});

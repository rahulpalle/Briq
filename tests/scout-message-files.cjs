const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,mkdir,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const directory=await mkdtemp(join(tmpdir(),'scout-files-'));
  const proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  const call=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
  let room,deck,note;
  const server=createServer(createWorkspaceHandler({collabDirectory:directory,apiKey:'fixture',models:['fixture'],queryModel:async(url,options)=>{
    const request=JSON.parse(options.body),input=request.input.at(-1).content;
    const [context,prompt]=input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:\n');
    const data=JSON.parse(context);
    assert.match(request.instructions,/real file attachments/);
    if(prompt.includes('Orion')){
      const compose=request.tools.find(t=>t.name==='compose_workspace_file');
      assert.ok(compose.parameters.required.includes('continueTask'));
      if(!data.steps.length)return call('compose_workspace_file',{title:'Orion',sections:[
        {heading:'Next steps',body:'Run the pilot in June.'}],continueTask:true});
      const output=JSON.parse(data.completed[0].summary).outputs[0];
      assert.equal(output.type,'Slide');
      assert.equal(output.name,'Orion');
      assert.ok(data.files.some(f=>f.id===output.id));
      if(data.steps.length===1)return call('inspect_suite',{source:'messages',id:'',start:'',end:''});
      if(data.steps.length===2)return call('connected_action',{operation:'send_message',id:room,attachment:output.id,body:'',continueTask:true});
      assert.equal(data.completed.at(-1).action,'Completed send_message');
      // The model tries to send the same file again under its title, with different field order.
      return call('connected_action',{id:room,body:'',attachment:'Orion',operation:'send_message',continueTask:false});
    }
    if(prompt.includes('unconfirmed')){
      if(!data.steps.length)return call('inspect_suite',{source:'messages',id:'',start:'',end:''});
      return call('connected_action',{operation:'send_message',id:room,body:'Test receipt'});
    }
    if(!data.steps.length)return call('inspect_suite',{source:'messages',id:'',start:'',end:''});
    const attachment=prompt.includes('current upload')?'notes.txt':prompt.includes('both')?deck+','+note:prompt.includes('by name')?'NVIDIA':prompt.includes('without a file')?'':deck;
    if(!prompt.includes('current upload') && !prompt.includes('by name') && !prompt.includes('unavailable'))assert.ok(data.files.find(f=>f.id===deck));
    return call('connected_action',{operation:'send_message',id:room,attachment,body:prompt.includes('only')?'':'Here you go.'});
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  let browser,page;
  const errors=[],actions=[];
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
    async function open(user,name){
      const p=await browser.newPage({viewport:{width:1200,height:660},deviceScaleFactor:1.5,reducedMotion:'reduce'});
      p.setDefaultTimeout(18000);
      p.on('pageerror',error=>errors.push(error.message));
      await p.route('**/*',route=>route.request().url().startsWith(origin+'/')?route.continue():route.abort());
      await p.addInitScript(()=>{if(navigator.connection)Object.defineProperty(navigator.connection,'saveData',{value:true});});
      await p.goto(origin+'/chat/new',{waitUntil:'domcontentloaded',timeout:45000});
      await p.evaluate(async identity=>{await collabRequest('enter',{},identity);},{user,name});
      return p;
    }
    const recipient=await open('aadi','Aadi Katyal');
    page=await open('maya','Maya Chen');
    page.on('request',r=>{if(r.url().includes('/api/collab?'))actions.push(new URL(r.url()).searchParams.get('action'));});
    ({room,deck,note}=await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantModel','fixture');
      setWorkspacePreference('assistantActions','true');
      await collabRequest('create',{},{kind:'direct',members:['aadi'],id:crypto.randomUUID()});
      const {rooms}=await collabRequest('inbox');
      const deck=create('Slide','NVIDIA',[['NVIDIA','Accelerated computing']]);
      const note=create('Note','Agenda','Second attachment');
      save([...files,deck,note]);
      return {room:rooms.find(r=>r.kind==='direct').id,deck:deck.id,note:note.id};
    }));
    const prompt=page.locator('#assistant-prompt'),review=page.locator('#assistant-thread .scout-review');
    const shield=page.locator('#assistant-approval');
    const type=async text=>{await prompt.fill(text);await prompt.press('Enter');};
    const idle=()=>page.waitForFunction(()=>!assistantSubmitting.size && !assistantRequests.size);
    const history=()=>recipient.evaluate(async room=>(await collabRequest('history',{room})).items,room);
    const neutral=async()=>{
      await page.mouse.move(0,0);
      await prompt.focus();
      await shield.evaluate(async el=>{await Promise.all(el.getAnimations().map(animation=>animation.finished));});
      assert.equal(await shield.evaluate(el=>getComputedStyle(el).backgroundColor),'rgba(0, 0, 0, 0)');
    };
    await neutral();
    await shield.click();
    await page.locator('#assistant-approval-menu label').filter({hasText:'Approve for me'}).click();
    await neutral();
    assert.ok(await page.locator('#assistant-approval-menu input[value=auto]').isChecked());
    await shield.click();
    await page.mouse.move(0,0);
    await page.locator('#assistant-approval-menu[open]').waitFor();
    await neutral();
    await shield.click();
    await type('Send Aadi only the NVIDIA slide deck by name');
    await review.getByText('NVIDIA.pptx',{exact:true}).waitFor();
    assert.deepEqual(actions.filter(a=>['send','prepare-files','upload'].includes(a)),[]);
    assert.equal((await history()).length,0);
    for(const theme of ['dark','light']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await neutral();
      if(proof){
        const card=await review.boundingBox(),form=await page.locator('.assistant-compose-area').boundingBox();
        await page.screenshot({path:join(proof,'message-file-'+theme+'.png'),animations:'disabled',caret:'hide',
          clip:{x:form.x-10,y:card.y-10,width:form.width+20,height:form.y+form.height-card.y+20}});
      }
    }
    await type('send it');
    await idle();
    const items=await history();
    assert.equal(items.length,1);
    assert.equal(items[0].message,'');
    assert.equal(items[0].file.name,'NVIDIA.pptx');
    const xml=await recipient.evaluate(async({room,file})=>{
      const response=await fetch(collabUrl('file',{room,key:file.key,name:file.name}));
      const zip=await readOfficeArchive(await response.blob());
      return (await zip.read('ppt/slides/slide1.xml',1024*1024)).text();
    },{room,file:items[0].file});
    assert.match(xml,/Accelerated computing/);
    console.log('PASS both themes, neutral approval shield, file-only send by name, downloaded and checked the PowerPoint from the recipient account');
    await page.evaluate(id=>{
      const chat=assistantConversation();
      writeAssistantMessage(chat,'assistant','Created the deck.',{links:[{id,name:'NVIDIA'}]});
    },deck);
    await type('Send Aadi only the deck you made');
    await review.getByText('NVIDIA.pptx').waitFor();
    await type('Cancel');
    await idle();
    assert.equal(actions.filter(a=>a==='prepare-files').length,1);
    console.log('PASS a deck referenced by this chat can be attached with workspace context off by default');
    await page.evaluate(()=>setWorkspacePreference('assistantContext','workspace'));
    await type('Send both files to Aadi');
    await review.getByText('Agenda.txt').waitFor();
    await type('remove attachments');
    await review.getByText('Agenda.txt').waitFor({state:'detached'});
    await type('attach NVIDIA');
    await review.getByText('NVIDIA.pptx').waitFor();
    await type('Cancel');
    await idle();
    assert.equal((await history()).length,1);
    assert.equal(actions.filter(a=>a==='prepare-files').length,1);
    await type('Please send both files to Aadi with a note');
    await review.getByRole('button',{name:'Send message'}).click();
    await idle();
    const sent=(await history()).at(-1);
    assert.deepEqual(sent.files.map(f=>f.name),['NVIDIA.pptx','Agenda.txt']);
    assert.equal(sent.message,'Here you go.');
    console.log('PASS multiple files with text, typed file changes, cancel before upload');
    await type('Send Aadi the slides again');
    await review.getByText('NVIDIA.pptx').waitFor();
    await page.evaluate(id=>save(files.map(f=>f.id===id?{...f,name:'Changed after review',updated:f.updated+1}:f)),deck);
    await type('send it');
    await idle();
    assert.equal((await history()).length,2);
    assert.equal(actions.filter(a=>a==='prepare-files').length,2);
    await type('Send the updated deck to Aadi');
    await review.getByText('Changed after review.pptx').waitFor();
    await page.evaluate(()=>{
      window.savedRequest=collabRequest;
      collabRequest=async(...args)=>{
        const result=await savedRequest(...args);
        if(args[0]==='inbox')for(const room of result.rooms)room.members=[...room.members,'added-during-review'];
        return result;
      };
    });
    await type('send it');
    await idle();
    await page.evaluate(()=>{collabRequest=savedRequest;});
    assert.equal((await history()).length,2);
    assert.equal(actions.filter(a=>a==='prepare-files').length,2);
    await page.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    await type('Try to send an unavailable file');
    await idle();
    assert.equal((await history()).length,2);
    assert.equal(actions.filter(a=>a==='prepare-files').length,2);
    console.log('PASS changed recipients, changed files and out-of-scope IDs fail before upload');
    const content='Full text beyond the preview. '.repeat(600);
    const input=page.locator('#assistant-file');
    await input.setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from(content)});
    await type('Send Aadi only the current upload');
    await review.getByText('notes.txt').waitFor();
    await type('send it');
    await idle();
    const upload=(await history()).at(-1).file;
    assert.equal(upload.name,'notes.txt');
    assert.equal(await recipient.evaluate(async({room,file})=>{
      const response=await fetch(collabUrl('file',{room,key:file.key,name:file.name}));
      return response.text();
    },{room,file:upload}),content);
    console.log('PASS original upload arrives intact, including content beyond Scout’s excerpt');
    await input.setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('Cannot upload')});
    await type('Send the current upload with a note');
    await review.getByText('notes.txt').waitFor();
    await page.route(/\/api\/collab\?action=upload&/,route=>route.fulfill({status:503,body:''}));
    await type('send it');
    await idle();
    assert.equal(actions.filter(a=>a==='send').length,3);
    assert.equal((await history()).length,3);
    assert.deepEqual(errors,[]);
    console.log('PASS failed upload blocks the accompanying message');

    await page.unroute(/\/api\/collab\?action=upload&/);
    await page.evaluate(()=>setWorkspacePreference('assistantContext','workspace'));
    await type('Create an Orion slide deck, send just that file to Aadi and confirm.');
    await review.getByText('Orion.pptx',{exact:true}).waitFor();
    assert.equal((await history()).length,3);
    assert.equal(await page.evaluate(()=>files.filter(f=>f.name==='Orion' && f.type==='Slide').length),1);
    await type('send it');
    await idle();
    const delivered=await history();
    assert.equal(delivered.length,4);
    const orion=delivered.at(-1);
    assert.equal(orion.message,'');
    assert.equal(orion.file.name,'Orion.pptx');
    const detail=await recipient.evaluate(async({room,file})=>{
      const response=await fetch(collabUrl('file',{room,key:file.key,name:file.name}));
      const zip=await readOfficeArchive(await response.blob());
      return (await zip.read('ppt/slides/slide2.xml',1024*1024)).text();
    },{room,file:orion.file});
    assert.match(detail,/Run the pilot in June/);
    const last=()=>page.evaluate(()=>assistantConversation().content.at(-1).text);
    assert.match(await last(),/repeating/);
    assert.equal(actions.filter(a=>a==='send').length,4);
    console.log('PASS compose → saved ID → approved delivery → reopened content, replay by alias blocked');

    await page.route(/\/api\/collab\?action=send&/,route=>route.fulfill({json:{ok:false}}));
    await type('Send an unconfirmed message to Aadi');
    await review.getByText('Test receipt',{exact:true}).waitFor();
    await type('send it');
    await idle();
    assert.match(await last(),/did not confirm/);
    assert.doesNotMatch(await last(),/Sent the message/);
    assert.equal((await history()).length,4);
    assert.deepEqual(errors,[]);
    console.log('PASS missing send confirmation never reported as success');

    const pages=await page.evaluate(async()=>{
      const rooms=Array.from({length:87},(_,i)=>({id:'r'+i,name:'Room '+i,kind:'group',members:['member'+i]}));
      rooms.push({id:'board',name:'Room 84',kind:'board'});
      const prior=collabRequest,original=currentMessagesWorkspace();
      const req=Object.assign(new AbortController(),{rooms:new Map(),autoApprove:true});
      const inspect=(params={})=>scoutInspect({source:'messages',...params},req);
      let reads=0;
      try{
        collabRequest=async action=>{
          if(action==='inbox')return {rooms};
          reads++;
          return {items:[]};
        };
        const first=await inspect();
        const second=await inspect({offset:first.next});
        const third=await inspect({offset:second.next});
        const matches=await inspect({query:'room 84'});
        setMessagesWorkspace('different-workspace');
        let error;
        try{await inspect({id:'r84'});}catch(e){error=e.message;}
        return {sizes:[first,second,third].map(p=>p.rooms.length),next:third.next,
          ids:matches.map(r=>r.id),error,reads};
      }finally{
        collabRequest=prior;
        setMessagesWorkspace(original);
      }
    });
    assert.deepEqual(pages.sizes,[40,40,7]);
    assert.equal(pages.next,null);
    assert.deepEqual(pages.ids,['r84']);
    assert.equal(pages.reads,0);
    assert.match(pages.error,/workspace changed/);
    console.log('PASS recipient search past 40 conversations, pagination, board exclusion and workspace isolation');
  }catch(error){
    console.error(errors,actions.slice(-18),await page?.locator('#assistant-panel').innerText().then(t=>t.slice(-650)));
    throw error;
  }finally{
    await browser?.close();
    server.closeAllConnections();server.close();
    await rm(directory,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

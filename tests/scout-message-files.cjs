const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,mkdir,rm,writeFile}=require('node:fs/promises');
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
  const chartNames=['10-Year Growth of $10,000 at 10%','10-Year Growth Comparison'];
  const growth=rates=>[['Year',...rates.map(r=>r+'% return')],...Array.from({length:11},(_,year)=>
    [year,...rates.map(rate=>Number((10000*(1+rate/100)**year).toFixed(2)))])];
  const charts=chartNames.map((name,i)=>({action:'write_file',fileType:'Chart',name,destination:'',
    text:JSON.stringify(growth(i?[10,15,20]:[10]))}));
  const server=createServer(createWorkspaceHandler({collabDirectory:directory,apiKey:'fixture',models:['fixture'],queryModel:async(url,options)=>{
    const request=JSON.parse(options.body),input=request.input.at(-1).content;
    const [context,prompt]=input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:\n');
    const data=JSON.parse(context);
    assert.match(request.instructions,/real file attachments/);
    if(prompt.includes('with a short note about kickoff')){
      assert.match(request.instructions,/lastReplyCharts/);
      assert.equal(data.lastReplyCharts.length,1);
      if(!data.steps.length)return call('inspect_suite',{source:'messages',query:'Aadi',id:'',start:'',end:''});
      if(data.steps.length===1)return call('connected_action',{operation:'send_message',id:room,body:'Year | 10% | 20%\n0 | 10000 | 10000'});
      assert.match(data.steps.at(-1).result,/lastReplyCharts/);
      return call('connected_action',{operation:'send_message',id:room,body:'For our kickoff.',attachment:data.lastReplyCharts[0].id});
    }
    if(prompt.includes('chart and report')){
      if(!data.steps.length)return call('run_workspace_actions',{actions:[{...charts[0],name:'Growth'},
        {...charts[1],name:'Regional report',text:JSON.stringify([['Region','Sales','Cost'],['East',40,16],['West',50,25]])}],continueTask:true});
      if(data.steps.length===1)return call('inspect_suite',{source:'messages',query:'Aadi',id:'',start:'',end:''});
      const outputs=JSON.parse(data.completed[0].summary).outputs;
      assert.deepEqual(outputs.map(f=>f.name),['Growth','Regional report']);
      return call('connected_action',{operation:'send_message',attachment:outputs.map(f=>f.id).join(','),body:'',id:room,continueTask:false});
    }
    if(prompt.includes('growth chart files'))return call('run_workspace_actions',{actions:charts,continueTask:false});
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
      await p.evaluate(async identity=>{
        workspaceStorage.setItem(displayNameKey,identity.name);
        await collabRequest('enter',{},identity);
      },{user,name});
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
      const fromLabel=await review.getByText('From',{exact:true}).boundingBox();
      const fromAvatar=await review.locator('.scout-sender-avatar').boundingBox();
      const toAvatar=await review.locator('.scout-recipient-avatar').boundingBox();
      const fileChip=await review.locator('.scout-draft-attachments .attachment-chip').boundingBox();
      assert.ok(toAvatar.y<fromAvatar.y && fromAvatar.y<fileChip.y);
      const cancelButton=review.getByRole('button',{name:'Cancel',exact:true});
      const cancel=await cancelButton.boundingBox();
      const cancelTextX=await cancelButton.evaluate(button=>{
        const text=document.createRange();
        text.selectNodeContents(button);
        return text.getBoundingClientRect().left;
      });
      assert.ok(Math.abs(cancelTextX-fromLabel.x)<1,'Align Cancel text with the field labels');
      const send=await review.getByRole('button',{name:'Send message',exact:true}).boundingBox();
      assert.ok(cancel.x+cancel.width<=send.x && cancel.y===send.y);
      assert.ok(Math.abs(fileChip.x-fromLabel.x-fromLabel.width-10)<1,'Keep the label column compact');
      assert.equal(fileChip.x,fromAvatar.x);
      assert.equal(fileChip.x,toAvatar.x);
      if(proof){
        const card=await review.boundingBox(),form=await page.locator('.assistant-compose-area').boundingBox();
        await page.screenshot({path:join(proof,'message-file-'+theme+'.png'),animations:'disabled',caret:'hide',
          clip:{x:form.x-10,y:card.y-10,width:form.width+20,height:form.y+form.height-card.y+20}});
        await cancelButton.hover();
        await review.screenshot({path:join(proof,'cancel-hover-'+theme+'.png'),animations:'disabled'});
        await page.mouse.move(0,0);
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
    console.log('PASS a deck referenced by this chat can be attached with automatic workspace context');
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
    await page.unroute(/\/api\/collab\?action=send&/);
    await page.setViewportSize({width:1260,height:1190});
    await page.evaluate(()=>{
      const distractors=['Operating plan','Untitled doc'].map(name=>create('Doc',name,'Private'));
      save([...files,...distractors]);
      writeAssistantMessage(assistantConversation(),'assistant','Created two documents.',{links:distractors.map(({name,id})=>({name,id}))});
    });
    await type('Save two growth chart files for a ten year comparison');
    await idle();
    const result=await page.evaluate(names=>{
      const charts=names.map(name=>files.find(f=>f.name===name && f.type==='Chart'));
      const inspect=report=>{
        const visual=report.pages[0].visuals[0],points=chartGroups(report,visual,report.rows);
        return [validChartReport(report),visual.kind,visual.x,visual.y,visual.series,points.filter(p=>p.x==='10').map(p=>[p.series,p.value])];
      };
      return charts.map(file=>inspect(file.content));
    },chartNames);
    assert.deepEqual(result,[
      [true,'line','Year','10% return','',[['',25937.42]]],
      [true,'line','Year','Value','Series',[['10% return',25937.42],['15% return',40455.58],['20% return',61917.36]]]
    ]);
    const cards=page.locator('#assistant-thread .scout-file-card .grid-report-page img');
    await cards.nth(1).waitFor();
    const before=actions.filter(a=>a==='prepare-files').length;
    await type('send these over to aadi');
    for(const name of chartNames)await review.getByText(name+'.png',{exact:true}).waitFor();
    assert.doesNotMatch(await review.innerText(),/Operating plan|Untitled doc/);
    assert.match(await review.innerText(),/Aadi Katyal/);
    if(proof)for(const theme of ['dark','light']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await cards.nth(1).waitFor();
      await cards.evaluateAll(images=>Promise.all(images.map(img=>img.decode())));
      const first=await page.locator('#assistant-thread .scout-file-card').filter({hasText:chartNames[0]}).first().boundingBox();
      const send=await review.getByRole('button',{name:'Send message'}).boundingBox();
      const form=await page.locator('.assistant-compose-area').boundingBox();
      await page.screenshot({path:join(proof,'chart-delivery-'+theme+'.png'),animations:'disabled',caret:'hide',
        clip:{x:form.x-10,y:first.y-66,width:form.width+20,height:send.y+send.height-first.y+90}});
    }
    await type('Cancel');
    await idle();
    assert.equal(actions.filter(a=>a==='prepare-files').length,before);
    assert.equal((await history()).length,4);
    console.log('PASS correct growth values and series, last reply only, no upload on cancel');

    // Restore the original faulty chart bindings and a clarification from an old chat.
    const restored=await page.evaluate(actions=>{
      const legacy=actions.map(action=>{
        const file=files.find(f=>f.name===action.name);
        const report=Object.assign(newChartReport(),chartDataset(JSON.parse(action.text)));
        report.source.name='Data supplied or generated for this request';
        report.pages[0].visuals=chartMeasures(report).map(y=>({...newReportVisual(report),y}));
        return {...file,content:report};
      });
      save(files.map(file=>legacy.find(replacement=>replacement.id===file.id) || file));
      const links=legacy.map(({name,id})=>({name,id}));
      writeAssistantMessage(assistantConversation(),'assistant','Created two charts.',{links});
      writeAssistantMessage(assistantConversation(),'user','send these over to aadi');
      writeAssistantMessage(assistantConversation(),'assistant','Which should I send to Aadi Katyal, the investment graphs, Operating plan and Untitled doc, or both?');
      const history=assistantConversation().content;
      const failed=[...history,{role:'user',text:'both'},{role:'assistant',text:'Could not find file',retryable:true}];
      const retry=scoutFileFollowup('send these over to aadi',failed);
      const cancelled=[...history,{role:'user',text:'both'},{role:'assistant',text:'Cancelled.'}];
      if(retry?.ids.join()!==links.map(l=>l.id).join() || scoutFileFollowup('both',cancelled))
        throw Error('Incorrect attachment scope on retry or cancellation.');
      const report=legacy[1].content,corrected=chartReportView(report);
      const initial=report.pages[0].visuals[0].y;
      const edited=structuredClone(report);
      edited.pages[0].visuals[0].title='Custom title';
      return [initial,corrected.pages[0].visuals[0].y,chartReportView(edited)===edited];
    },charts);
    assert.deepEqual(restored,['Year','Value',true]);
    await type('both');
    for(const name of chartNames)await review.getByText(name+'.png',{exact:true}).waitFor();
    assert.equal((await history()).length,4);
    await review.getByRole('button',{name:'Send message'}).click();
    await idle();
    const received=(await history()).at(-1);
    assert.deepEqual(received.files.map(f=>f.name),chartNames.map(name=>name+'.png'));
    const sizes=await recipient.evaluate(async({room,files})=>Promise.all(files.map(async file=>{
      const response=await fetch(collabUrl('file',{room,key:file.key,name:file.name}));
      const data=await response.blob(),bitmap=await createImageBitmap(data);
      const result=[bitmap.width,bitmap.height,data.size];
      bitmap.close();
      return result;
    })),{room,files:received.files});
    assert.ok(sizes.every(([w,h,size])=>w>=900 && h>=450 && size>10000));
    assert.notEqual(sizes[0][2],sizes[1][2]);
    assert.deepEqual(errors,[]);
    console.log('PASS older charts, clarification and both → reviewed IDs → two distinct PNGs decoded by recipient');

    await type('Create a chart and report and send both files to Aadi.');
    await review.getByText('Growth.png',{exact:true}).waitFor();
    await review.getByText('Regional report.pptx',{exact:true}).waitFor();
    assert.equal((await history()).length,5);
    await type('send it');
    await idle();
    const combined=(await history()).at(-1);
    assert.deepEqual(combined.files.map(f=>f.name),['Growth.png','Regional report.pptx']);
    const slides=await recipient.evaluate(async({room,file})=>{
      const response=await fetch(collabUrl('file',{room,key:file.key,name:file.name}));
      const zip=await readOfficeArchive(await response.blob());
      return Promise.all([2,3].map(async i=>(await zip.read('ppt/slides/slide'+i+'.xml',1024*1024)).text()));
    },{room,file:combined.files[1]});
    assert.match(slides[0],/Sales/);
    assert.match(slides[1],/Cost/);
    assert.doesNotMatch(await last(),/Some changes may have been saved|Choose a saved/);
    assert.deepEqual(errors,[]);
    console.log('PASS one request creates and sends a single plot and a complete multi-visual report after approval');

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

    // These charts exist only as Markdown inside chat. Exercise the actual
    // approval, local upload and recipient download, including the pixels.
    const checkImage=async(file,colors,output)=>{
      const result=await recipient.evaluate(async({room,file,colors,proof})=>{
        const response=await fetch(collabUrl('file',{room,key:file.key,name:file.name}));
        const blob=await response.blob(),bitmap=await createImageBitmap(blob);
        const canvas=document.createElement('canvas');
        canvas.width=bitmap.width;canvas.height=bitmap.height;
        const ctx=canvas.getContext('2d');
        ctx.drawImage(bitmap,0,0);
        bitmap.close();
        // Check the plot itself, excluding the title and legend.
        const pixels=ctx.getImageData(0,canvas.height/3,canvas.width,canvas.height*2/3).data;
        const counts=colors.map(([r,g,b])=>{
          let count=0;
          for(let i=0;i<pixels.length;i+=4)
            if(pixels[i]===r && pixels[i+1]===g && pixels[i+2]===b)count++;
          return count;
        });
        return {counts,width:canvas.width,height:canvas.height,bytes:proof?Array.from(new Uint8Array(await blob.arrayBuffer())):null};
      },{room,file,colors,proof:!!proof});
      assert.ok(result.width>=1200 && result.height>=700);
      if(proof)await writeFile(join(proof,output+'.png'),Buffer.from(result.bytes));
      return result.counts;
    };
    const colors=[[69,136,255],[244,146,54],[150,105,250],[227,84,184],[20,178,157]];
    const countFiles=()=>page.evaluate(()=>files.filter(file=>!file.assistantChat).length);
    const initial=await countFiles(),prior=(await history()).length;
    await page.evaluate(()=>synchronousTheme.set('dark'));
    await type('show chart starting 1.5 m annual 10 perecnt vs 15 vs 18 vs 20 vs 22 over 25 years compounds');
    await idle();
    const graph=page.locator('#assistant-thread .scout-plot-area').last();
    await graph.locator('polyline').first().waitFor();
    assert.equal(await graph.locator('polyline').count(),5);
    await type('send it to aadi');
    await review.getByText('Aadi Katyal',{exact:true}).waitFor();
    await review.getByText('Maya Chen',{exact:true}).waitFor();
    assert.doesNotMatch(await review.innerText(),/Awaiting approval|Send to Aadi/);
    assert.equal(await review.locator('.scout-draft-pane .scout-approve').innerText(),'Send');
    assert.doesNotMatch(await review.innerText(),/annual return|Year \|/);
    const preview=review.getByRole('button',{name:/Preview Compound growth.*png/});
    await preview.click();
    const pop=page.locator('.scout-file-peek, .scout-file-viewer');
    await pop.locator('img').first().waitFor();
    await page.keyboard.press('Escape');
    await pop.waitFor({state:'detached'});
    await prompt.focus();
    if(proof){
      await review.screenshot({path:join(proof,'inline-review.png'),animations:'disabled'});
      for(const theme of ['light','dark']){
        await page.evaluate(theme=>synchronousTheme.set(theme),theme);
        await review.screenshot({path:join(proof,'draft-files-'+theme+'.png'),animations:'disabled'});
      }
    }
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{
      configurable:true,value:{writeText:async text=>window.copiedDraft=text}
    }));
    await review.getByRole('button',{name:'Copy draft',exact:true}).click();
    assert.equal(await page.evaluate(()=>{
      delete navigator.clipboard;
      return window.copiedDraft;
    }),await preview.getAttribute('aria-label').then(label=>label.replace(/^Preview /,'')));
    assert.equal((await history()).length,prior);
    await review.getByRole('button',{name:'Send message'}).click();
    await idle();
    const shared=(await history()).at(-1);
    assert.equal(shared.message,'');
    assert.match(shared.file.name,/^Compound growth.*\.png$/);
    const marks=await checkImage(shared.file,colors,'inline-growth');
    assert.ok(marks.every(count=>count>200),JSON.stringify(marks));
    assert.equal(await countFiles(),initial);
    console.log('PASS inline projection → preview → approved visual PNG with all five line colors in the recipient download');

    const inlinePlots=async()=>page.evaluate(()=>{
      const fence='`'.repeat(3);
      const bars=['## Regional sales',fence+'bar','| Region | Sales |','| --- | --- |','| East | 32 |','| West | 24 |',fence];
      const line=['## Weekly visits',fence+'chart','| Day | Visits |','| --- | --- |','| Mon | 10 |','| Tue | 35 |',fence];
      writeAssistantMessage(assistantConversation(),'assistant',[...bars,'',...line].join('\n'));
      syncAssistantConversation();
    });
    await page.evaluate(()=>synchronousTheme.set('light'));
    await inlinePlots();
    await type('Send Aadi both charts');
    await review.getByText('Regional sales.png',{exact:true}).waitFor();
    await type('Cancel');
    await idle();
    assert.equal((await history()).length,prior+1);
    await inlinePlots();
    await type('Send it to Aadi');
    await idle();
    assert.match(await last(),/Which chart/);
    await type('both');
    await review.getByText('Regional sales.png',{exact:true}).waitFor();
    await review.getByText('Weekly visits.png',{exact:true}).waitFor();
    await type('send it');
    await idle();
    const two=(await history()).at(-1);
    assert.equal(two.message,'');
    assert.deepEqual(two.files.map(f=>f.name),['Regional sales.png','Weekly visits.png']);
    const [bars]=await checkImage(two.files[0],colors,'inline-bars');
    const [line]=await checkImage(two.files[1],colors,'inline-line');
    assert.ok(bars>100000 && line>500 && line<30000);
    assert.equal(await countFiles(),initial);
    console.log('PASS grouped bar and line visuals stay distinct, with no text summary or extra workspace files');

    await type('Show a chart of $10000 with 10% vs 20% annual growth over 10 years');
    await idle();
    await page.locator('.scout-plot-key').last().locator('button').first().click();
    await type('Message Aadi the chart with a short note about kickoff');
    await review.getByText('For our kickoff.',{exact:true}).waitFor();
    await type('send it');
    await idle();
    const withNote=(await history()).at(-1);
    assert.equal(withNote.message,'For our kickoff.');
    const [blue,orange]=await checkImage(withNote.file,colors,'inline-visible');
    assert.ok(blue===0 && orange>200);
    assert.deepEqual(errors,[]);
    console.log('PASS model-directed attachment includes a custom note and only the visible series');
    const reconstructed=await page.evaluate(()=>{
      const text='| Month | Orders |\n| --- | --- |\n| June | 10 |\n| July | 15 |';
      const views=inlineKind=>scoutInline.chartImages({role:'assistant',text,id:crypto.randomUUID(),inlineKind}).length;
      return [views('chart'),views('table'),views('answer')];
    });
    assert.deepEqual(reconstructed,[1,0,0]);
    await page.getByRole('button',{name:'Preview '+chartNames[1],exact:true}).last().click();
    const viewer=page.locator('.scout-file-viewer');
    await viewer.locator('.grid-report-page img').waitFor();
    await viewer.getByRole('button',{name:'Open in editor'}).click();
    await page.waitForFunction(()=>{
      const docs=[document,...Array.from(document.querySelectorAll('iframe.live-tab-body'),frame=>frame.contentDocument)];
      return docs.some(doc=>doc?.querySelector('.report-plot svg') &&
        ['10% return','15% return','20% return'].every(label=>doc.querySelector('.report-plot').textContent.includes(label)) &&
        !doc.querySelector('.report-editor').textContent.includes('Sum of Year by Year'));
    });
    assert.deepEqual(errors,[]);
    console.log('PASS reopening an older report from Scout shows all three series in the chart editor');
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

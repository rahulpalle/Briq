const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {createServer}=require('node:http');

async function test(exercise,batch,settings={}){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const modelInputs=[];
  const rows=[['Month','Subscriptions','Services'],['Jan',180,65],['Feb',240,97],['Mar',315,115],['Apr',362,146],['May',431,180],['Jun',485,207]];
  const proof=process.env.SCOUT_PROOF;
  const handler=createWorkspaceHandler({apiKey:'fixture',models:['fixture'],anthropicKey:'',geminiKey:'',
    queryModel:async(_,opts)=>{
      const input=JSON.parse(opts.body).input.at(-1).content;
      const prompt=input.split('User request:\n').at(-1);
      const ctx=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
      modelInputs.push({prompt,ctx});
      const invoke=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
      if(batch && prompt.startsWith('Build the regional pack'))return invoke('run_workspace_actions',{actions:batch(prompt)});
      const create=(fileType,name,data,continueTask=false)=>invoke('run_workspace_actions',{continueTask,actions:[
        {action:'write_file',fileType,name,text:JSON.stringify(data)}
      ]});
      if(prompt.startsWith('Build my')){
        if(!ctx.steps.length)return create('Sheet','Revenue by month',rows,true);
        const {id}=JSON.parse(ctx.steps[0].result).outputs[0];
        if(ctx.steps.length===1)return invoke('edit_workspace_file',{fileId:id,
          edit:{operation:'set_cells',startCell:'B3',worksheet:'',rows:[[272]]},continueTask:true});
        const chart=rows.map(row=>row.slice());
        chart[2][1]=272;
        return create('Chart','Monthly revenue',chart);
      }
      if(prompt.startsWith('Build a separate'))return create('Chart','Quarterly targets',[['Quarter','Goal'],['Q1',180],['Q2',250]]);
      if(prompt.startsWith('Create a document'))return create('Doc','Revenue brief',
        'July revenue review\n\nSubscriptions reached 557 and services reached 250. Together they contributed 807, up from 692 in June.\n\nNext step\nCompare the forecast with August renewals.');
      if(prompt.startsWith('Create a note'))return invoke('run_workspace_actions',{actions:[
        {action:'create_note',name:'Revenue highlights',text:'July subscriptions reached 557.'}
      ]});
      if(prompt.startsWith('Update the chart')){
        const chart=ctx.files.find(f=>f.name==='Quarterly targets');
        return invoke('edit_workspace_file',{fileId:chart.id,edit:{operation:'update_value',field:'Goal',record:'1',text:'195'}});
      }
      if(prompt.startsWith('Append')){
        const sheet=ctx.files.find(f=>f.current && f.type==='Sheet');
        if(sheet)return invoke('edit_workspace_file',{fileId:sheet.id,edit:{operation:'append_rows',worksheet:'',rows:[['Jul',557,250]]}});
      }
      return Response.json({output:[{type:'message',content:[{type:'output_text',text:'No matching file.'}]}]});
    },...settings});
  const server=createServer(handler);
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const errors=[],writes=[];
  const base='http://127.0.0.1:'+server.address().port;
  let browser,page;
  try{
    browser=await chromium.launch({channel:'chrome',args:['--mute-audio']});
    page=await browser.newPage({viewport:{width:1440,height:900},colorScheme:'dark'});
    page.setDefaultTimeout(22000);
    page.on('pageerror',e=>{console.error(e.stack);errors.push(e.message)});
    await page.route('**/*',route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin!==base)return route.abort();
      if(url.pathname.startsWith('/api/accounts/')){
        if(req.method()==='POST')writes.push(url.pathname);
        return route.fulfill({json:{}});
      }
      if(url.pathname==='/api/scout-voice'){
        const wav=Buffer.alloc(9644);
        Buffer.from('52494646a40c000057415645666d74201000000001000100803e0000007d00000200100064617461800c0000','hex').copy(wav);
        wav.writeUInt32LE(wav.length-8,4);wav.writeUInt32LE(wav.length-44,40);
        return route.fulfill({json:{sound:wav.toString('base64')}});
      }
      return route.continue();
    });
    await page.addInitScript(()=>{
      window.scoutVoiceEnabled=true;
      window.AudioWorkletNode=class extends AudioWorkletNode{
        constructor(...args){super(...args);window.clip=type=>this.port.onmessage({data:{type,audio:new Int16Array(4000)}});}
      };
      navigator.mediaDevices.getUserMedia=async()=>new AudioContext().createMediaStreamDestination().stream;
    });
    await page.goto(base+'/chat/new',{waitUntil:'domcontentloaded',timeout:45000});
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantActions','true');
      setWorkspacePreference('assistantContext','workspace');
      setWorkspacePreference('assistantModel','fixture');
    });
    const call=page.locator('#scout-voice');
    const pane=name=>call.locator('iframe[data-scout-view="'+name+'"]').contentFrame();
    await page.click('#scout-voice-launch');
    await page.click('#scout-call-start');
    await page.locator('#scout-voice[data-state=Listening]').waitFor();
    await call.locator('.voice-full').click();
    await page.locator('#scout-voice[data-view=Fullscreen]').waitFor();
    const type=text=>call.evaluate((d,value)=>{
      const form=d.querySelector('footer form');form.querySelector('input').value=value;form.requestSubmit();
    },text);
    const sheet=pane('Sheets'),chart=pane('Charts');
    const cell=id=>sheet.locator('td[data-cell="'+id+'"]');
    const stored=()=>page.evaluate(()=>files.filter(f=>['Monthly revenue','Revenue by month'].includes(f.name)&&!f.trash));
    const wait=()=>page.waitForFunction(()=>!assistantSubmitting.size && !assistantRequests.size);
    const shot=async name=>{
      if(proof)await page.screenshot({path:proof+'/'+name+'.png'});
    };
    await page.evaluate(()=>workspaceStorage.setItem(scoutApprovalKey,'auto'));
    if(exercise){
      await exercise({page,call,type,pane,cell,wait,shot,proof,stored});
      assert.deepEqual(writes,[]);
      assert.deepEqual(errors,[]);
      return;
    }
    await type('Build my monthly revenue spreadsheet, correct B3 to 272 and then create a chart of the results');
    await cell('B3').filter({hasText:'272'}).waitFor();
    await chart.locator('.report-plot svg').first().waitFor();
    await wait();
    assert.equal((await stored()).length,2);
    const saved=await stored();
    assert.equal(saved.find(f=>f.type==='Chart').content.source.sheetId,saved.find(f=>f.type==='Sheet').id);
    const url=page.url();
    await call.locator('.voice-receipt').waitFor();
    assert.equal(await cell('B3').getAttribute('aria-selected'),'true');
    console.log('PASS autonomous spreadsheet creation, cell correction, chart creation and display');
    await page.waitForTimeout(700);
    await shot('revenue-dark');
    await type('Set cell B4 to 354');
    await cell('B4').filter({hasText:'354'}).waitFor();
    await wait();
    assert.equal(await cell('B4').getAttribute('aria-selected'),'true');
    await type('Append July to this spreadsheet');
    await cell('A8').filter({hasText:'Jul'}).waitFor();
    await wait();
    assert.equal(await cell('C8').getAttribute('aria-selected'),'true');
    assert.equal(await cell('B4').innerText(),'354');
    await chart.locator('.report-plot svg').filter({hasText:'Jul'}).waitFor();
    await page.evaluate(()=>synchronousTheme.set('light'));
    await page.waitForTimeout(500);
    await shot('revenue-light');
    console.log('PASS follow-up edit and row append with chart still visible');
    await type('Build a separate editable chart for quarterly targets');
    await chart.locator('.report-plot svg').filter({hasText:'Q1'}).waitFor();
    await wait();
    await type('Update the chart by changing Q1 Goal to 195');
    await page.waitForFunction(()=>files.some(f=>f.name==='Quarterly targets' && Number(f.content.rows[0][1])===195));
    await wait();
    await chart.locator('.report-plot svg').first().waitFor();
    assert.equal((await stored()).length,2);
    assert.equal(page.url(),url);
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS saved chart edited without duplication or moving the call');
    await type('Close all views');
    await call.locator('[data-scout-view]:visible').first().waitFor({state:'detached'});
    await type('Open the spreadsheet named Revenue by month');
    await cell('A8').filter({hasText:'Jul'}).waitFor();
    assert.equal(await cell('B4').innerText(),'354');
    console.log('PASS reopen by name after removing all panes');
    await page.evaluate(()=>workspaceStorage.setItem(scoutApprovalKey,'review'));
    await type('Set cell B4 to 999');
    await call.getByRole('button',{name:'Cancel',exact:true}).click();
    await wait();
    assert.equal(await cell('B4').innerText(),'354');
    console.log('PASS cancelled edit left the sheet unchanged');
    const count=()=>page.evaluate(()=>files.filter(f=>!f.trash && f.type==='Chart').length);
    const before=await count();
    await type('Chart this spreadsheet');
    await chart.locator('.scout-output-inline .scout-data svg').first().waitFor();
    await wait();
    assert.equal(await count(),before);
    assert.equal(await cell('B4').innerText(),'354');
    console.log('PASS chart preview without creating another file');
    await page.evaluate(()=>workspaceStorage.setItem(scoutApprovalKey,'auto'));
    const graph=chart.locator('.scout-output-inline .scout-data');
    const oldGraph=await graph.elementHandle();
    await cell('B5').click();
    await type('Change this cell to 399');
    await cell('B5').filter({hasText:'399'}).waitFor();
    await wait();
    await oldGraph.waitForElementState('hidden');
    await graph.locator('svg').first().waitFor();
    assert.equal(await count(),before);
    console.log('PASS temporary chart followed the visible workbook edit');
    await type('Open the chart named Monthly revenue');
    await chart.locator('.report-plot svg').filter({hasText:'Jul'}).waitFor();
    await page.waitForFunction(()=>document.querySelector('iframe[data-scout-view=Charts]')?.contentWindow.scoutEditorHere()?.readFile().content.rows.some(row=>row.includes('399') || row.includes(399)));
    console.log('PASS reopening a saved chart picked up changes made while closed');
    // Simulate a newly mounted Notes pane missing the first display request.
    // Reopening must target the same saved id, without another write.
    await page.addInitScript(()=>{
      if(window===top)return;
      Object.defineProperty(window,'scoutShowOutput',{configurable:true,set(show){
        window.noteAttempts=[];
        Object.defineProperty(window,'scoutShowOutput',{configurable:true,writable:true,value:async(data,valid)=>{
          if(data.type==='Note' && data.fileId && noteAttempts.push(data.fileId)===1)return;
          return show(data,valid);
        }});
      }});
    });
    await type('Create a note called Revenue highlights with the July subscription figure');
    const note=pane('Notes').locator('.note-writing-area');
    await note.waitFor();
    await wait();
    assert.match(await note.inputValue(),/557/);
    const ids=await page.evaluate(()=>files.filter(f=>f.name==='Revenue highlights' && !f.trash).map(f=>f.id));
    assert.equal(ids.length,1);
    assert.deepEqual(await note.evaluate(node=>node.ownerDocument.defaultView.noteAttempts.slice(0,2)),[ids[0],ids[0]]);
    await type('Append "Review the forecast next week." to this note');
    await page.waitForFunction(()=>files.some(f=>f.name==='Revenue highlights' && f.content.includes('Review the forecast')));
    await wait();
    assert.match(await note.inputValue(),/Review the forecast/);
    assert.equal(await cell('B5').innerText(),'399');
    await chart.locator('.report-plot svg').filter({hasText:'Jul'}).waitFor();
    console.log('PASS created and edited a note next to the chart and spreadsheet');
    await page.waitForFunction(()=>{
      const frame=document.querySelector('iframe[data-scout-view=Charts]');
      const rect=frame.contentDocument.querySelector('.report-plot svg')?.getBoundingClientRect();
      return rect && rect.top>=0 && rect.bottom<=frame.contentWindow.innerHeight+1 && rect.height>=130;
    });
    await shot('three-views');
    const controls=chart.locator('.scout-chart-toggle');
    await controls.click();
    await chart.locator('.report-ribbon').waitFor();
    await controls.click();
    await type('Set cell D2 to =SUM(B2:C2)');
    await cell('D2').filter({hasText:'245'}).waitFor();
    await wait();
    console.log('PASS verified formula on the visible sheet');
    await sheet.getByTitle('Open full editor',{exact:true}).click();
    await sheet.locator('#editor .office-surface').waitFor();
    assert.equal(page.url(),url);
    console.log('PASS full spreadsheet editor mounted in the call pane');
    await call.locator('.end-voice').click();
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof chartWorkbook==='function' && typeof files!=='undefined' && files.some(f=>f.name==='Revenue by month'));
    const matrix=await page.evaluate(async()=>{
      await window.workspaceShellReady;
      const file=files.find(f=>f.name==='Revenue by month');
      const book=await chartWorkbook(file,undefined,scoutCallCalculate);
      const library=await chartLibrary('workbook');
      const raw=library.read(await (await savedOfficeBlob(file)).arrayBuffer(),{type:'array',sheetStubs:true});
      return {formula:raw.Sheets[book.names[0]].D2.f,rows:book.read(book.names[0])};
    });
    assert.equal(matrix.formula,'SUM(B2:C2)');
    assert.equal(Number(matrix.rows[1][3]),245);
    assert.equal(Number(matrix.rows[3][1]),354);
    assert.equal(Number(matrix.rows[4][1]),399);
    assert.equal(matrix.rows[7][0],'Jul');
    assert.deepEqual(writes,[]);
    assert.deepEqual(errors,[]);
    console.log('PASS reload persisted the edited XLSX');
  }catch(e){
    console.error(await page?.evaluate(()=>[window,...Array.from(document.querySelectorAll('iframe[data-scout-view]'),f=>f.contentWindow)].map(w=>{
      const book=w.scoutStoredFile(files.find(f=>f.name==='Revenue by month')?.id);
      const report=w.scoutEditorHere()?.readFile()?.content;
      return [book?.officeBlob,report?.source?.stamp,report?.rows?.length];
    })).catch(()=>null));
    console.error(modelInputs.map(({prompt,ctx})=>[prompt,ctx.steps.map(s=>s.action),ctx.files?.map(f=>[f.type,f.current])]),errors);
    console.error(await page?.locator('#scout-voice').innerText({timeout:1000}).catch(()=>null));
    console.error(await page?.locator('iframe[data-scout-view]').evaluateAll(frames=>frames.map(f=>[f.dataset.scoutView,f.contentDocument?.body.innerText.slice(0,340)])).catch(()=>null));
    if(proof)await page.screenshot({path:proof+'/debug.png'}).catch(()=>{});
    throw e;
  }finally{await browser?.close();server.closeAllConnections();server.close();}
}
module.exports=test;
if(require.main===module)test().catch(e=>{console.error(e);process.exitCode=1;});

const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {join}=require('node:path');
const {chromium}=require('playwright');
async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',geminiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH || undefined});
  const page=await browser.newPage({viewport:{width:1220,height:820}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(9000);
  const send=async (frame,text)=>{
    const input=frame.locator('#assistant-prompt');
    await input.fill(text);await input.press('Enter');
  };
  const splitChat=async()=>{
    if(await page.locator('#assistant-prompt').isVisible())return page;
    const frame=page.locator('iframe.live-tab-body:not([hidden])').last();
    await frame.contentFrame().locator('#assistant-prompt').waitFor();
    return (await frame.elementHandle()).contentFrame();
  };
  const screenshot=async name=>{
    if(process.env.SCOUT_PROOF)await page.screenshot({path:join(process.env.SCOUT_PROOF,name+'.png'),animations:'disabled'});
  };
  const prompt='can u edit this sheet and add a table';
  try{
    for(const sidebar of [false,true]){
      await page.goto(base+'/chat/new');
      await require('./delegate-scout.cjs')(page);
      await page.evaluate(dark=>synchronousTheme.set(dark?'dark':'light'),sidebar);
      if(sidebar)await page.locator('#assistant').click();
      const frame=sidebar?page.frameLocator('iframe.live-tab-body[data-side=right]:not([hidden])'):page;
      const input=frame.locator('#assistant-prompt');
      await input.waitFor();
      const id=await input.evaluate((_,sidebar)=>{
        if(sidebar){
          const sample=scoutStoredFile('sample-3');
          addAssistantAttachment(sample.name,assistantFileText(sample),{file:sample});
          return sample.id;
        }
        const f=create('Sheet','Weekly metrics',[['Week','Signups','Double'],['Week 1','12','=B2*2'],['Week 2','19','=B3*2']]);
        save([...files,f]);addAssistantAttachment(f.name,assistantFileText(f),{file:f});
        return f.id;
      },sidebar);
      await send(frame,prompt);
      await frame.locator('.assistant-assistant').filter({hasText:'Added a table'}).last().waitFor();
      const result=await input.evaluate(async(node,id)=>{
        const f=scoutStoredFile(id),pkg=await editableOfficePackage(await savedOfficeBlob(f));
        const doc=pkg.doc('xl/worksheets/sheet1.xml');
        const table=pkg.doc(pkg.linked('xl/worksheets/sheet1.xml',pkg.nodes(doc,'tablePart')[0]));
        return [table.documentElement.getAttribute('ref'),pkg.nodes(table,'tableColumn').map(c=>c.getAttribute('name')),
          pkg.nodes(doc,'f').map(f=>f.textContent),assistantConversation().content.map(m=>m.role),node.value];
      },id);
      assert.deepEqual(result,sidebar?['A1:C4',['Metric','Last week','This week'],[],['user','assistant'],'']:
        ['A1:C3',['Week','Signups','Double'],['B2*2','B3*2'],['user','assistant'],'']);
      await screenshot(sidebar?'scout-table-drawer':'scout-table-chat');
      if(sidebar){
        await frame.getByRole('button',{name:'Open Weekly metrics'}).click();
        await page.waitForFunction(id=>scoutCurrentEditor()?.routeFile?.id===id,id,{timeout:30000});
        assert.ok(await frame.locator('.assistant-assistant').filter({hasText:'Added a table'}).isVisible());
      }
      console.log('PASS one submission created a native table on the original Weekly metrics sheet',sidebar?'split, seeded data':'chat, formulas intact');
    }
    await page.goto(base+'/chat/new');
    const xlsx=require('../vendor/charts/xlsx-0.20.3.min.js');
    const book=xlsx.utils.book_new();
    xlsx.utils.book_append_sheet(book,xlsx.utils.aoa_to_sheet([['Keep'],['Original']]),'Notes');
    xlsx.utils.book_append_sheet(book,xlsx.utils.aoa_to_sheet([['Team','Score'],['Red',12],[],['Team','Score'],['Green',20]]),'Scores');
    await page.locator('#assistant-file').setInputFiles({name:'Teams.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer:Buffer.from(xlsx.write(book,{type:'array',bookType:'xlsx'}))});
    await send(page,prompt);
    let owner=page;
    const reply=text=>owner.locator('.assistant-assistant').filter({hasText:text}).last().waitFor();
    await reply('Which worksheet');
    await send(page,'Scores');
    await reply('Which range');
    await send(page,'A4:B5');
    await reply('Your uploaded file is unchanged');
    const copy=await page.evaluate(async()=>{
      const list=files.filter(f=>f.name==='Teams table');
      const blob=await savedOfficeBlob(list[0]),pkg=await editableOfficePackage(blob);
      return [list.length,pkg.doc('xl/tables/table1.xml').documentElement.getAttribute('ref'),await scoutWorkbookExcerpt(blob)];
    });
    assert.deepEqual(copy.slice(0,2),[1,'A4:B5']);
    assert.match(copy[2],/Original/);assert.match(copy[2],/Green\s+20/);
    console.log('PASS upload preserves both tabs, one-word worksheet and range answers complete the original request once.');
    await screenshot('scout-upload');
    await page.goto(base+'/recent');
    await page.evaluate(()=>{
      const sheet=create('Sheet','Metrics review',seeds[3].content);
      save([...files,sheet]);
      openWorkspaceFile(sheet,false,{nativeFileTab:true});
    });
    const editor=page.frameLocator('.office-frame');
    await editor.locator('#commands[aria-busy="false"]').waitFor({timeout:90000});
    if(!await page.locator('#assistant-prompt').isVisible())await page.locator('#assistant').click();
    owner=await splitChat();
    await send(owner,'Summarize this sheet');
    await reply('Revenue');
    await send(owner,prompt);
    await reply('Added a table');
    await editor.locator('#commands[aria-busy="false"]').waitFor({timeout:90000});
    await owner.waitForFunction(()=>!assistantRequests.size);
    await page.locator('.office-frame:not([data-opening])').waitFor({timeout:90000});
    const cell=editor.getByLabel('Cell address');
    await cell.fill('C2');await cell.press('Enter');
    await page.waitForFunction(()=>document.querySelector('.office-frame').contentDocument.querySelector('#cell-expression').value==='45100');
    await screenshot('scout-editor');
    console.log('PASS read and edited the active native Sheet without an attachment.');
    await page.evaluate(()=>{
      const day=localDayKey(new Date());
      workspaceStorage.setItem(recordsKey,JSON.stringify([{id:crypto.randomUUID(),type:'event',title:'Design review',when:day+'T08:00',end:day+'T09:00'}]));
    });
    await page.goto(base+'/calendar');await page.locator('#assistant').click();
    const event=page.locator('.fc-event').filter({hasText:'Design review'}).first();
    await event.waitFor();
    owner=await splitChat();
    await send(owner,'What is on my screen?');
    await reply('Design review');
    await event.scrollIntoViewIfNeeded();
    await screenshot('scout-screen');
    await owner.evaluate(()=>setWorkspacePreference('assistantContext','off'));
    await send(owner,'What is on my screen?');
    await reply('current reading scope');
    await owner.evaluate(()=>{
      const original=readScoutUpload;
      const pending=Promise.withResolvers();
      window.finishReading=pending.resolve;
      readScoutUpload=async file=>{await pending.promise;return original(file)};
    });
    await owner.locator('#assistant-file').setInputFiles({name:'Results.csv',mimeType:'text/csv',buffer:Buffer.from('City,Revenue\nAustin,9543\nBoston,2301')});
    await send(owner,'Summarize this file');
    const original=await owner.evaluate(()=>{
      const id=assistantThreadId;
      openAssistantThread(null);
      finishReading();
      return id;
    });
    await owner.waitForFunction(id=>!!assistantSubmitting.get(id)?.resume,original);
    assert.equal(await owner.locator('.assistant-user').count(),0);
    await owner.evaluate(id=>openAssistantThread(id),original);
    await owner.locator('.assistant-assistant').filter({hasText:'9543'}).last().waitFor();
    assert.equal(await owner.locator('.assistant-user').filter({hasText:'Summarize this file'}).count(),1);
    await send(owner,'Summarize the attached file again');
    await send(owner,'Tell me the history of trains');
    await owner.locator('.assistant-assistant').filter({hasText:'9543'}).nth(1).waitFor();
    await owner.locator('.assistant-assistant').last().filter({hasText:'connected model'}).waitFor();
    await owner.evaluate(()=>{
      const original=readScoutUpload,pending=Promise.withResolvers();
      window.finishReading=pending.resolve;
      readScoutUpload=async file=>{await pending.promise;return original(file)};
    });
    await owner.locator('#assistant-file').setInputFiles({name:'unsupported.bin',mimeType:'application/octet-stream',buffer:Buffer.from('bad')});
    await send(owner,'Open this file');
    await owner.evaluate(()=>finishReading());
    await reply('unsupported file type');
    assert.deepEqual(errors,[]);
    console.log('PASS current Calendar screen and attached CSV read from split chat');
  }catch(error){
    await screenshot('scout-first-error');
    console.error(errors,await Promise.all(page.frames().map(f=>f.evaluate(()=>[document.querySelector('#assistant-status')?.textContent,document.querySelector('#assistant-thread')?.innerText?.slice(-260)]).catch(()=>null))));
    throw error;
  }finally{await browser.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1});

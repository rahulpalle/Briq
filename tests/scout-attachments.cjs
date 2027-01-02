const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdir,readFile}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  const errors=[],requests=[];
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,options)=>{
    requests.push(JSON.parse(options.body));
    return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Ready for review.'}]}]});
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const page=await browser.newPage({viewport:{width:1320,height:1000},reducedMotion:'reduce',deviceScaleFactor:1.5});
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',r=>r.abort());
    const print=await browser.newPage();
    await print.setContent('<main style="padding:50px;font:22pt Arial"><h1>Quarterly report</h1><p>Revenue growth</p><div style="display:flex;align-items:end;gap:28px">'+
      [50,80,120,160,200].map(h=>'<div style="background:#4388ee;width:80px;height:'+h+'px"></div>').join('')+'</div><h2 style="break-before:page">Outlook</h2></main>');
    const pdf=await print.pdf({printBackground:true});
    await print.close();
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded'});
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantContext','off');
      setWorkspacePreference('assistantModel','fixture');
    });
    const prompt=page.locator('#assistant-prompt');
    const send=async text=>{
      await prompt.fill(text);
      await prompt.press('Enter');
      await page.waitForFunction(()=>!assistantSubmitting.size && !assistantRequests.size && !$('assistant-prompt').value);
      assert.deepEqual(errors,[]);
    };
    const shot=async(name,locator,below=locator)=>{
      if(!proof)return;
      await page.mouse.move(0,0);
      for(const theme of ['dark','light']){
        await page.evaluate(value=>synchronousTheme.set(value),theme);
        await page.evaluate(()=>document.fonts.ready);
        const a=await locator.boundingBox(),b=await below.boundingBox();
        const x=Math.max(0,a.x-12),y=Math.max(0,a.y-12);
        await page.screenshot({path:join(proof,name+'-'+theme+'.png'),animations:'disabled',caret:'hide',
          clip:{x,y,width:Math.min(1320-x,Math.max(a.width,b.width)+24),height:Math.min(1000-y,b.y+b.height-y+12)}});
      }
    };
    const chips=page.locator('.scout-file-chip'),peek=page.locator('.scout-file-peek');
    const viewer=page.locator('.scout-file-viewer'),cards=page.locator('.scout-file-card');
    const close=async()=>{await page.keyboard.press('Escape');await viewer.waitFor({state:'detached'});};
    const download=async(card,name)=>{
      const [result]=await Promise.all([page.waitForEvent('download'),card.locator('.scout-file-download').click()]);
      assert.equal(result.suggestedFilename(),name);
      assert.equal(await viewer.count(),0);
      return readFile(await result.path());
    };
    const bytes=await page.evaluate(async()=>{
      const rows=[['Category','April','May','June'],['Design','2400','2600','2500'],['Media','3100','3500','3800'],
        ['Tools','500','600','700'],['Total','6000','6700','7000']];
      const styles={};
      rows.forEach((row,r)=>row.forEach((_,c)=>styles[columnName(c)+(r+1)]={
        bold:r===0 || r===4,fill:r===0?'#d9f6e0':'',format:r && c?'Currency':'General'
      }));
      const book=excelPackage(create('Sheet','Q2 Budget',{worksheets:[{name:'Budget',rows,styles}]}));
      const brief=wordPackage(create('Doc','Launch brief',{html:'<h1>Launch brief</h1><h2>Objectives</h2><p>Introduce the new product to customers and measure adoption across our three launch markets.</p>'}));
      const slides=powerpointPackage(create('Slide','Pitch deck',[['Product strategy','Quarterly review','cover','',{background:'152C65',color:'FFFFFF',accent:'A7C2FF'}]]));
      await attachScoutUploads([new File([book],'Q2 Budget.xlsx'),new File([brief],'Launch brief.docx'),new File([slides],'Pitch deck.pptx')]);
      return [...new Uint8Array(await book.arrayBuffer())];
    });
    await prompt.drop({files:{name:'Q2 Report.pdf',mimeType:'application/pdf',buffer:pdf}});
    await chips.nth(3).waitFor();
    await chips.first().click();
    await peek.locator('.scout-worksheet').waitFor();
    assert.match(await peek.innerText(),/2,400/);
    await shot('sheet-draft',peek,page.locator('#assistant-form'));
    await peek.getByLabel('Expand preview').click();
    await viewer.getByText('Design',{exact:true}).waitFor();
    await close();
    await chips.nth(1).click();
    await peek.getByText('Launch brief',{exact:true}).waitFor();
    await peek.getByLabel('Close preview').click();
    await chips.nth(2).click();
    await peek.getByText('Product strategy',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    assert.equal(await peek.count(),0);
    assert.equal(requests.length,0);
    await send('Review these launch materials.');
    await cards.nth(3).locator('canvas').waitFor();
    await cards.nth(2).getByText('Product strategy',{exact:true}).waitFor();
    await cards.nth(1).locator('.grid-paper').waitFor();
    await cards.first().locator('.scout-worksheet').waitFor();
    assert.equal(await cards.count(),4);
    assert.equal(await page.locator('.scout-user-bubble').innerText(),'Review these launch materials.');
    const positions=await cards.evaluateAll(list=>list.map(el=>el.getBoundingClientRect().toJSON()));
    assert.equal(positions[0].y,positions[1].y);
    assert.ok(positions[1].x>positions[0].x && positions[2].y>positions[0].y);
    for(const theme of ['dark','light']){
      await page.evaluate(value=>synchronousTheme.set(value),theme);
      const heading=cards.first().getByText('Category',{exact:true});
      assert.deepEqual(await heading.evaluate(el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el).color]),
        ['rgb(217, 246, 224)','rgb(0, 0, 0)']);
      const slide=cards.nth(2).locator('.grid-slide-scene');
      assert.equal(await slide.evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(21, 44, 101)');
      assert.equal(await slide.getByText('Product strategy',{exact:true}).evaluate(el=>getComputedStyle(el).color),'rgb(255, 255, 255)');
    }
    await shot('sent-files',page.locator('.scout-file-grid'),page.locator('.scout-user-bubble'));
    assert.deepEqual(await download(cards.first(),'Q2 Budget.xlsx'),Buffer.from(bytes));
    await cards.nth(3).locator('.scout-file-open').click();
    await viewer.locator('canvas').waitFor();
    await viewer.getByText('Next page').click();
    await viewer.getByText('2 / 2').waitFor();
    await close();
    const id=await page.evaluate(()=>assistantThreadId);
    const work=page.locator('#assistant-thread .assistant-assistant .scout-chat-log').last();
    const previews=work.locator('.st-preview');
    await work.locator('.st-track > summary').click();
    assert.equal(await work.locator('.st-action').first().innerText(),'Viewed 4 files');
    assert.equal(await work.locator('.st-context').innerText(),'I reviewed the files you shared.');
    assert.equal(await previews.count(),4);
    await previews.first().locator('.scout-worksheet').waitFor();
    await previews.nth(1).locator('.grid-paper').waitFor();
    await previews.nth(2).getByText('Product strategy',{exact:true}).waitFor();
    await previews.nth(3).locator('canvas').waitFor();
    await shot('viewed-files',work);
    await previews.first().click();
    await viewer.getByText('Design',{exact:true}).waitFor();
    await close();
    await page.reload({waitUntil:'domcontentloaded'});
    await page.evaluate(id=>openAssistantThread(id),id);
    assert.equal(await work.locator('.st-track').getAttribute('open'),null);
    await work.locator('.st-track > summary').click();
    await previews.nth(3).click();
    await viewer.locator('canvas').waitFor();
    await close();
    await cards.nth(3).locator('canvas').waitFor();
    assert.deepEqual(await download(cards.nth(3),'Q2 Report.pdf'),pdf);
    console.log('PASS Office and PDF previews, two-column cards, pagination, original downloads and chat reload.');

    await page.evaluate(()=>openAssistantThread(null));
    const picture=async text=>page.evaluate(async text=>{
      const canvas=document.createElement('canvas');
      canvas.width=840;canvas.height=500;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#fff7e8';ctx.fillRect(0,0,840,500);ctx.fillStyle='#131211';
      ctx.font='bold 96px Arial';ctx.fillText(text,66,185);
      ctx.font='italic 110px Georgia';ctx.fillText('Muse',480,185);
      ctx.font='bold 100px Georgia';ctx.fillText('Orbit',66,370);
      ctx.font='bold 108px Arial';ctx.fillText('Alto',480,370);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve));
      await attachScoutUploads([new File([blob],'Wordmarks.png',{type:'image/png'})]);
      return [...new Uint8Array(await blob.arrayBuffer())];
    },text);
    await picture('First');
    await chips.locator('img').waitFor();
    await chips.click();
    await peek.locator('img').waitFor();
    await page.getByLabel('Remove attachment Wordmarks.png').click();
    assert.equal(await peek.count(),0);
    assert.equal(await chips.count(),0);
    await picture('First');
    const replacement=await picture('Forma');
    await chips.click();
    await peek.locator('img').waitFor();
    await shot('image-draft',peek,page.locator('#assistant-form'));
    await prompt.click();
    await send('Which wordmark reads best?');
    await cards.locator('img').waitFor();
    await work.locator('.st-track > summary').click();
    await previews.locator('img').waitFor();
    assert.equal(await previews.locator('.st-preview-caption').innerText(),'Wordmarks.png');
    assert.equal(await previews.locator('.st-preview-caption .scout-image-icon').count(),1);
    assert.equal(await previews.locator('img').evaluate(img=>img.naturalWidth),840);
    await previews.press('Enter');
    await viewer.locator('img').waitFor();
    const [previewFile]=await Promise.all([page.waitForEvent('download'),viewer.locator('.scout-file-download').click()]);
    assert.deepEqual(await readFile(await previewFile.path()),Buffer.from(replacement));
    await close();
    await shot('sent-image',cards,page.locator('.scout-user-bubble'));
    await cards.locator('strong').click();
    await viewer.locator('img').waitFor();
    assert.equal(await viewer.locator('img').evaluate(img=>img.naturalWidth),840);
    await close();
    assert.deepEqual(await download(cards,'Wordmarks.png'),Buffer.from(replacement));
    assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(assistantConversation())),/data:image|base64|blob:/);
    console.log('PASS image thumbnail, removal, same-name replacement, expanded preview, exact bytes and metadata-only storage.');

    const imageThread=await page.evaluate(()=>assistantThreadId);
    await page.evaluate(()=>{
      openAssistantThread(null);
      const file=create('Sheet','Sales',[['Region','Units'],['North','14']]);
      save([...files,file]);
      addAssistantAttachment(file.name,assistantFileText(file),{file});
    });
    await chips.click();
    await peek.getByText('North',{exact:true}).waitFor();
    await send('Summarize the regions.');
    await cards.getByText('North',{exact:true}).waitFor();
    await work.locator('.st-track > summary').click();
    await previews.getByText('North',{exact:true}).waitFor();
    // Rendered page bytes stay in this session and are scoped to this turn
    // and the exact version of the file. They never enter the work log.
    await page.evaluate(()=>{
      const chat=assistantConversation(),promptId=chat.content.at(-1).replyTo;
      const file=scoutStoredFile(chat.content.at(-1).worklog.steps[0].views[0].fileId);
      const request={thread:chat,promptId};
      const canvas=document.createElement('canvas');
      canvas.getContext('2d').fillText('Rendered page',10,25);
      scoutTimeline.start(request,'Reviewing page 1 of Sales');
      scoutAttachmentViews.rememberRead(request,{name:'Sales · Page 1',file,image:canvas.toDataURL('image/jpeg')});
      scoutTimeline.finish(request,'Reviewed page 1 of Sales');
      const log=scoutTimeline.snapshot(request),refs=log.steps[0].views;
      if(JSON.stringify(log).includes('base64')||scoutAttachmentViews.viewedItems(refs,chat,'other-turn').length||
        scoutAttachmentViews.viewedItems(refs,{id:'other-chat'},promptId).length||
        scoutAttachmentViews.viewedItems([{...refs[0],updated:-1}],chat,promptId).length)throw Error('Unexpected access to page preview');
      const root=scoutTimeline.chatView(log,chat,promptId);
      root.id='page-review-test';
      root.querySelector('details').open=true;
      document.querySelector('#assistant-thread').append(root);
    });
    const pageReview=page.locator('#page-review-test');
    await pageReview.locator('img').waitFor();
    await pageReview.locator('.st-preview').click();
    await viewer.locator('img').waitFor();
    assert.equal(await viewer.locator('.scout-file-download').count(),0);
    await close();
    await pageReview.evaluate(el=>el.remove());
    console.log('PASS page previews are scoped to the chat, turn and version without storing their bytes in history.');
    await page.evaluate(async()=>{
      const thread=assistantConversation(),promptId=thread.content.at(-1).replyTo;
      const request={thread,promptId},handle={app:'fixture-drive',account:'reader@example.test'};
      pluginAccounts[handle.app]={connected:true,email:handle.account};
      try{
        scoutTimeline.start(request,'Reading a connected file');
        scoutTimeline.finish(request,'Read Guide');
        scoutAttachmentViews.rememberRead(request,{handle,name:'Guide · Excerpt',text:'Private excerpt'});
        const log=scoutTimeline.snapshot(request);
        const previews=()=>scoutAttachmentViews.viewedItems(log.steps[0].views,thread,promptId);
        const [item]=previews();
        const excerpt=await item.source.load();
        if(JSON.stringify(log).includes('Private excerpt')||await excerpt.text()!=='Private excerpt')
          throw Error('Incorrect cloud excerpt');
        pluginAccounts[handle.app].email='other@example.test';
        if(previews().length||await item.source.load())throw Error('Preview survived an account change');
      }finally{delete pluginAccounts[handle.app];}
    });
    console.log('PASS connected file excerpts stay out of history and require the same account.');
    assert.ok((await download(cards,'Sales.xlsx')).length>100);
    await page.evaluate(()=>{
      const chat=assistantConversation();
      const legacy={...chat,content:chat.content.map(({attachmentInfo,...item})=>item)};
      save(files.map(f=>f.id===chat.id?legacy:f));
      openAssistantThread(null);
      openAssistantThread(chat.id);
    });
    await cards.getByText('North',{exact:true}).waitFor();
    console.log('PASS legacy workspace attachments retain previews without new upload metadata.');
    await page.setViewportSize({width:390,height:795});
    await cards.locator('.scout-file-open').click();
    await viewer.getByText('North',{exact:true}).waitFor();
    await close();
    assert.ok(await cards.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
    await page.evaluate(id=>openAssistantThread(id),id);
    await cards.nth(3).waitFor();
    const narrow=await cards.evaluateAll(list=>list.map(card=>card.getBoundingClientRect().toJSON()));
    assert.ok(narrow.every((r,i)=>r.right<=390 && (i===0 || r.y>narrow[i-1].y)));
    await work.locator('.st-track > summary').click();
    assert.ok(await work.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await previews.last().scrollIntoViewIfNeeded();
    await previews.last().locator('canvas').waitFor();
    await previews.last().click();
    await viewer.locator('canvas').waitFor();
    await close();
    console.log('PASS workspace sheet, narrow viewer and single-column layout.');

    await page.setViewportSize({width:1320,height:1000});
    await page.goto(new URL('/recent',page.url()).href,{waitUntil:'domcontentloaded'});
    await page.locator('#assistant').click();
    await page.evaluate(id=>openAssistantThread(id),id);
    await cards.nth(3).waitFor();
    await cards.first().scrollIntoViewIfNeeded();
    await cards.first().locator('.scout-worksheet').waitFor();
    assert.ok(await page.locator('#assistant-thread').evaluate(el=>el.scrollWidth<=el.clientWidth));
    await cards.first().locator('.scout-file-open').click();
    await viewer.getByText('Design',{exact:true}).waitFor();
    await close();
    await cards.first().locator('.scout-file-open').click();
    await viewer.getByText('Design',{exact:true}).waitFor();
    // Loading or replacing preview controls can move focus to the document.
    await viewer.evaluate(dialog=>{
      if(!dialog.contains(document.activeElement))throw Error('Preview did not receive focus.');
      document.activeElement.blur();
    });
    await close();
    await cards.first().waitFor({state:'visible'});
    console.log('PASS Escape closes a preview after focus loss and leaves the Scout drawer open.');
    await page.evaluate(imageThread=>openAssistantThread(imageThread),imageThread);
    await cards.locator('img').waitFor();
    await page.evaluate(id=>save(files.filter(file=>file.id!==id)),id);
    // Inspect only this test's isolated browser profile. Simulate the remaining upload being evicted.
    const keys=await page.evaluate(async()=>{
      const db=await new Promise((resolve,reject)=>{
        const req=indexedDB.open('briq.scout-uploads.local');
        req.onsuccess=()=>resolve(req.result);
        req.onerror=()=>reject(req.error);
      });
      return new Promise((resolve,reject)=>{
        const tx=db.transaction('files','readwrite'),store=tx.objectStore('files');
        const query=store.getAllKeys();
        store.clear();
        tx.oncomplete=()=>{db.close();resolve(query.result);};
        tx.onerror=()=>reject(tx.error);
      });
    });
    assert.deepEqual(keys.map(k=>k[0]),[imageThread]);
    await page.evaluate(imageThread=>{openAssistantThread(null);openAssistantThread(imageThread);},imageThread);
    await cards.getByText('Original unavailable on this device').waitFor();
    await work.locator('.st-track > summary').click();
    await previews.getByText('Original unavailable on this device').waitFor();
    assert.equal(await cards.locator('.scout-file-download').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS drawer preview, deletion scoped to one chat, and unavailable originals.');

    await page.goto(new URL('/chat/new',page.url()).href,{waitUntil:'domcontentloaded'});
    await page.evaluate(()=>loadAssistantModels());
    await picture('Forma');
    await prompt.drop({files:{name:'Q2 Report.pdf',mimeType:'application/pdf',buffer:pdf}});
    await chips.nth(1).waitFor();
    await send('Compare the wordmarks and the report.');
    await work.locator('.st-track > summary').click();
    assert.equal(await work.locator('.st-action').first().innerText(),'Viewed 2 attachments');
    assert.equal(await work.locator('.st-context').innerText(),'I reviewed the image and the document to compare them side by side.');
    assert.deepEqual(await previews.locator('.st-preview-caption > :last-child').allTextContents(),['Wordmarks.png','Q2 Report.pdf']);
    await previews.first().locator('img').waitFor();
    await previews.last().locator('canvas').waitFor();
    for(const theme of ['light','dark']){
      await page.evaluate(value=>synchronousTheme.set(value),theme);
      const sizes=await previews.evaluateAll(list=>list.map(card=>[card.offsetWidth,card.offsetHeight,
        card.querySelector('.st-preview-caption').offsetTop]));
      assert.deepEqual(sizes[0],sizes[1]);
    }
    await shot('viewed-mixed',work);
    for(const name of ['Wordmarks.png','Q2 Report.pdf']){
      await work.getByRole('button',{name:'Preview '+name,exact:true}).click();
      assert.equal(await viewer.locator('strong').innerText(),name);
      await close();
    }
    console.log('PASS mixed activity shows matching cards and opens the selected image or file in the viewer.');

    await page.setViewportSize({width:1100,height:820});
    await page.evaluate(()=>{
      const sheet=create('Sheet','Inventory',[['Item','Count'],['Folders','38'],['Markers','24']]);
      const links=[{id:sheet.id,name:sheet.name}];
      const chat=create('Chat','Planning',[{text:'Quarterly inventory',links}]);
      chat.chatDraft={text:'Check these',links};
      save([...files,sheet,chat]);
      openWorkspaceFile(chat);
    });
    const chat=page.frameLocator('iframe.live-tab-body[data-nav-active]');
    const example=chat.locator('.comm-chat-history .scout-file-card');
    await example.getByText('Markers',{exact:true}).waitFor();
    await chat.locator('.chat-attachments').getByLabel('Preview Inventory').click();
    await chat.locator('.scout-file-peek').getByText('Folders',{exact:true}).waitFor();
    await page.keyboard.press('Escape');
    await chat.locator('.chat-attachments').getByLabel('Remove Inventory').click();
    assert.equal(await example.count(),1);
    assert.equal(await chat.locator('.chat-attachments .attachment-chip').count(),0);
    assert.deepEqual(errors,[]);
    console.log('PASS workspace chat preview, draft inspection and independent removal.');
  }finally{await browser.close();server.closeAllConnections();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});

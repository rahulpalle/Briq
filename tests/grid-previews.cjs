const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium,webkit}=require('playwright');

async function verify(browser,base,width){
  const context=await browser.newContext({viewport:{width,height:800},deviceScaleFactor:1.5,reducedMotion:'reduce'});
  const page=await context.newPage(), errors=[];
  page.on('pageerror',err=>errors.push(err.message));
  const btn=name=>page.getByRole('button',{name,exact:true});
  const chooseView=async name=>{
    await btn('View options').click();
    await btn(name).click();
  };
  const tile=name=>page.locator('.library-card').filter({has:page.locator('.library-card-open').filter({hasText:name})});
  const preview=name=>tile(name).locator('.library-card-preview');
  page.setDefaultTimeout(9000);
  try{
    await page.goto(base+'?view=Slides');
    await chooseView('Grid view');
    await preview('Weekly review').getByText('Team discussion').waitFor();
    const sparseWidth=(await tile('Weekly review').boundingBox()).width;
    await page.evaluate(async()=>{
      const slides=[['Project Golden','The business case for expanding our pilot','cover','',{background:'192B37',color:'F3FAFC',accent:'80CBB1'}]];
      const deck=create('Slide','Project Golden: The business case',slides);
      const blank=create('Slide','Blank presentation',[['','']]);
      const archived=create('Slide','Imported presentation',[['Stale metadata','']]);
      const pkg=await editableOfficePackage(powerpointPackage({content:[
        ['Second slide','Leave this out','standard'],
        ['First in deck','Presentation order matters','cover','',{background:'203044',color:'EEF4FF'}]
      ]}));
      const path='ppt/presentation.xml',doc=pkg.doc(path),ids=pkg.nodes(doc,'sldId');
      ids[0].parentNode.prepend(ids[1]);pkg.saveXml(path,doc);
      if(!save([...files,deck,blank]))throw Error('Failed to create fixtures');
      await commitOfficeBlob({...archived,officeExtension:'pptx'},undefined,pkg.blob());
      const canvas=document.createElement('canvas');canvas.width=160;canvas.height=90;
      const ctx=canvas.getContext('2d');ctx.fillStyle='#bad6c9';ctx.fillRect(0,0,160,90);
      const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg'));
      pkg.parts['docProps/thumbnail.jpeg']=new Uint8Array(await png.arrayBuffer());
      await commitOfficeBlob({...create('Slide','Embedded cover'),officeExtension:'pptx'},undefined,pkg.blob());
    });
    const source=preview('Project Golden: The business case');
    await source.scrollIntoViewIfNeeded();
    await source.getByText('Project Golden',{exact:true}).waitFor();
    assert.equal(await source.locator('.mini-slide').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(25, 43, 55)');
    const imported=preview('Imported presentation');
    await imported.scrollIntoViewIfNeeded();
    await imported.getByText('First in deck',{exact:true}).waitFor();
    assert.doesNotMatch(await imported.innerText(),/Stale metadata|Second slide/);
    await preview('Embedded cover').scrollIntoViewIfNeeded();
    // Space renders the first slide. The regular Office loader can also use an embedded thumbnail.
    await preview('Embedded cover').getByText('First in deck',{exact:true}).waitFor();
    assert.equal(await page.evaluate(async()=>{
      const file=files.find(file=>file.name==='Embedded cover');
      const cover=await libraryPreviews.load(file,new AbortController().signal,false);
      await cover.decode();
      return cover.naturalWidth;
    }),160);
    for(const theme of ['light','dark']){
      await page.evaluate(value=>synchronousTheme.set(value),theme);
      const colors=el=>[getComputedStyle(el).backgroundColor,getComputedStyle(el.firstElementChild).color];
      assert.deepEqual(await source.locator('.mini-slide').evaluate(colors),['rgb(25, 43, 55)','rgb(243, 250, 252)']);
      assert.deepEqual(await imported.locator('.grid-slide-scene').evaluate(colors),['rgb(32, 48, 68)','rgb(238, 244, 255)']);
    }
    assert.equal(await page.locator('iframe.office-frame').count(),0);
    const bounds=await source.boundingBox();
    assert.ok(Math.abs(bounds.width/bounds.height-16/9)<0.04,JSON.stringify(bounds));
    assert.ok(sparseWidth<=(width<600?width:250) && Math.abs(sparseWidth-(await tile('Weekly review').boundingBox()).width)<1);
    const slideBounds=await source.locator('.mini-slide').boundingBox();
    assert.ok(Math.abs(slideBounds.width/slideBounds.height-16/9)<.04,JSON.stringify(slideBounds));
    const columns=await page.locator('#file-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);
    assert.ok(columns===(width<600?1:4),String(columns)+' columns at '+width);
    const visibleWidth=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth);
    assert.ok(visibleWidth);
    await btn('Actions for Weekly review').scrollIntoViewIfNeeded();
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
    await btn('Actions for Weekly review').click();await page.locator('#file-menu:popover-open').waitFor();await page.keyboard.press('Escape');
    await chooseView('List view');assert.equal(await page.locator('.library-card-preview').count(),0);
    await chooseView('Grid view');await page.reload();await imported.scrollIntoViewIfNeeded();await imported.getByText('First in deck',{exact:true}).waitFor();
    await page.evaluate(async()=>{
      const old=files.find(f=>f.name==='Imported presentation');
      await commitOfficeBlob(old,old,powerpointPackage({content:[['Revised cover','New quarter']]}));
    });
    await imported.getByText('Revised cover',{exact:true}).waitFor();
    assert.doesNotMatch(await imported.innerText(),/First in deck/);
    await page.evaluate(()=>navigate('Docs'));await chooseView('Grid view');
    await preview('Operating plan').getByText(/List objectives/).waitFor();
    await page.evaluate(()=>navigate('Sheets'));await chooseView('Grid view');
    await preview('Weekly metrics').getByText('Revenue',{exact:true}).waitFor();
    await page.evaluate(async()=>{
      const report=newChartReport();report.columns=['Month','Orders'];report.rows=[['May','20'],['June','45']];
      report.pages[0].visuals.push({...newReportVisual(report),title:'Orders by month'});
      const project=create('Project','Release workspace');
      project.tasks=[{title:'Review release'}];
      const doc=create('Doc','Release brief',{html:'<h2>Release criteria</h2><p>Confirm rollout with operations.</p>'});
      doc.parent=project.id;
      const sketch=[{points:[[10,10],[200,100]],color:'#eeeeee',width:3}];
      const form=create('Form','Release survey',{description:'Feedback for our release',questions:['How was the rollout?']});
      const chat=create('Chat','Release chat',[{text:'Deploy after review',links:[]}]);
      const note=create('Note','Release checklist','Check sign-off');
      note.note={items:[{id:'q',text:'Publish report',done:false}]};
      const group=create('Folder','Ready to share');
      const space=create('Space','Product space');group.parent=space.id;
      if(!save([...files,project,doc,create('Drawing','Flow diagram',sketch),form,chat,note,group,space,create('Chart','Orders report',report)]))throw Error('Setup failed');
      await commitOfficeBlob({...create('Doc','Imported brief'),officeExtension:'docx'},undefined,wordPackage(doc));
      await commitOfficeBlob({...create('Drawing','Imported diagram'),officeExtension:'odg'},undefined,drawingPackage({content:sketch}));
    });
    await page.evaluate(()=>navigate('Recent'));await chooseView('Grid view');
    const actual=async(name,selector)=>{
      await tile(name).scrollIntoViewIfNeeded();
      await preview(name).locator(selector).first().waitFor();
    };
    const contains=async(name,text)=>{
      await tile(name).scrollIntoViewIfNeeded();
      await preview(name).getByText(text,{exact:true}).first().waitFor();
    };
    await contains('Release brief','Release criteria');
    await contains('Imported brief','Release criteria');
    for (const name of ['Release brief','Imported brief']) {
      const geometry=await preview(name).locator('.grid-paper').evaluate(svg=>{
        const box=svg.viewBox.baseVal, matrix=svg.getScreenCTM();
        const content=svg.querySelector('.grid-doc-page');
        return {pageWidth:box.width,layoutWidth:content.offsetWidth,scaleX:matrix.a,scaleY:matrix.d,
          typeSize:parseFloat(getComputedStyle(content).fontSize)*matrix.d,
          expectedTypeSize:(11*96/72)*svg.getBoundingClientRect().width/box.width,
          top:svg.getBoundingClientRect().top-svg.parentElement.getBoundingClientRect().top};
      });
      assert.ok(geometry.pageWidth>=750 && Math.abs(geometry.layoutWidth-geometry.pageWidth)<1);
      assert.ok(Math.abs(geometry.scaleX-geometry.scaleY)<.001);
      assert.ok(geometry.typeSize>1 && Math.abs(geometry.typeSize-geometry.expectedTypeSize)<.05,JSON.stringify(geometry));
      assert.ok(Math.abs(geometry.top)<=1.1,'Page should start at the top of the preview');
    }
    assert.ok(await preview('Imported brief').evaluate(el=>getComputedStyle(el).backgroundColor===getComputedStyle(el).getPropertyValue('--hover').trim()));
    await actual('Flow diagram','polyline');await actual('Imported diagram','polyline');
    await contains('Release survey','How was the rollout?');await contains('Release chat','Deploy after review');
    await actual('Orders report','img');await contains('Orders report','Orders by month');
    await tile('Release checklist').scrollIntoViewIfNeeded();
    await preview('Release checklist').getByText(/Publish report/).waitFor();
    // Space cards show the file kind and timestamp, with the filename above.
    const cards=page.locator('#file-grid .library-card');
    const spaces=await cards.evaluateAll(cards=>cards.map(card=>{
      const box=selector=>card.querySelector(selector).getBoundingClientRect();
      const title=box('.library-filename'), dots=box('.action-dots');
      const type=box('.space-file-kind'), time=box('time');
      const center=box=>box.y+box.height/2;
      return [center(title)-center(dots),center(type)-center(time),title.x-type.x];
    }));
    for(const offsets of spaces)assert.ok(offsets.every(n=>Math.abs(n)<1),JSON.stringify(offsets));
    await page.evaluate(()=>navigate('Folders'));
    await chooseView('Grid view');
    await contains('Release workspace','Release brief');
    await contains('Product space','Ready to share');
    await btn('Release workspace').click();
    await chooseView('Grid view');
    await contains('Release brief','Release criteria');
    assert.ok(await tile('Release brief').locator('.library-card-open .file-icon').evaluate(el=>el.isEqualNode(icon('Doc'))));
    const action=await tile('Release brief').locator('.file-actions').boundingBox();
    const title=await tile('Release brief').locator('.library-card-open').boundingBox();
    assert.ok(action.x>title.x && action.y<title.y+title.height);
    const layout=await cards.evaluateAll(nodes=>nodes.map(card=>{
      const box=selector=>card.querySelector(selector).getBoundingClientRect();
      const centerX=box=>box.x+box.width/2, centerY=box=>box.y+box.height/2;
      const icon=box('.library-card-open .file-icon'), avatar=box('.sidebar-profile-avatar');
      const dots=box('.action-dots'), name=box('.library-filename'), person=box('.library-card-person');
      const footer=card.querySelector('.library-card-footer'), time=footer.querySelector('time');
      const expectedDate=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'}).format(new Date(time.dateTime));
      return {positions:[centerX(icon)-centerX(avatar),centerY(icon)-centerY(dots),centerY(icon)-centerY(name),
        centerY(avatar)-centerY(person),name.x-person.x,time.getBoundingClientRect().right-centerX(dots)],text:footer.innerText.replace(/\s+/g,''),expectedDate,
        clipped:footer.querySelector('.library-card-person').scrollWidth>person.width+1};
    }));
    for (const card of layout) {
      assert.ok(card.positions.every(offset=>Math.abs(offset)<1),JSON.stringify(card.positions));
      assert.equal(card.text,'You'+card.expectedDate.replace(/\s+/g,''));
      assert.ok(!card.clipped,'The guest name must fit alongside the date');
    }
    await page.evaluate(()=>{
      workspaceStorage.setItem(displayNameKey,'Morgan Lee');
      window.dispatchEvent(new StorageEvent('storage',{key:displayNameKey,newValue:'Morgan Lee'}));
    });
    assert.equal(await cards.first().locator('.library-card-person').textContent(),'Morgan Lee');
    assert.ok(await cards.first().locator('.sidebar-profile-avatar').evaluate(el=>el.firstChild.isEqualNode(document.getElementById('sidebar-profile-avatar').firstChild)));
    await page.evaluate(()=>navigate('Folders'));
    await tile('Release workspace').scrollIntoViewIfNeeded();
    const opened=await page.evaluate(()=>libraryPreviews.openedTime(files.find(f=>f.name==='Release workspace').id));
    assert.ok(Math.abs(Date.now()-opened)<60000,'Opening a folder updates its open date');
    await tile('Ready to share').scrollIntoViewIfNeeded();
    await preview('Ready to share').getByText('No items yet',{exact:true}).waitFor();
    await page.evaluate(()=>navigate('Notes'));await chooseView('Grid view');
    await tile('Release checklist').getByRole('checkbox',{name:'Publish report'}).check();
    await tile('Release checklist').getByRole('checkbox',{name:'Publish report',checked:true}).waitFor();
    await page.evaluate(()=>navigate('Docs'));await chooseView('Grid view');
    await contains('Release brief','Release criteria');
    if (width>600 && process.env.GRID_BROWSER!=='webkit') {
      await page.evaluate(async()=>{
        const legacy=create('Doc','Legacy memo');
        const rtf=new Blob([String.raw`{\rtf1\ansi Legacy review memo.}`],{type:'application/rtf'});
        await commitOfficeBlob({...legacy,officeExtension:'rtf'},undefined,rtf);
      });
      await tile('Legacy memo').scrollIntoViewIfNeeded();
      await preview('Legacy memo').getByText('Legacy review memo.',{exact:true}).last().waitFor({timeout:70000});
      await page.evaluate(()=>navigate('Sheets'));
      await page.evaluate(async()=>{
        const engine=await chartLibrary('workbook'),workbook=engine.utils.book_new();
        engine.utils.book_append_sheet(workbook,engine.utils.aoa_to_sheet([['Legacy sales',25]]),'Totals');
        const bytes=engine.write(workbook,{bookType:'biff8',type:'array'});
        await commitOfficeBlob({...create('Sheet','Legacy workbook'),officeExtension:'xls'},undefined,new Blob([bytes]));
      });
      await contains('Legacy workbook','Legacy sales');
      await page.evaluate(()=>navigate('Docs'));
    }
    if(process.env.GRID_SCREENSHOT && width>600) await page.screenshot({path:process.env.GRID_SCREENSHOT});
    await page.evaluate(()=>navigate('Slides'));
    await btn('Weekly review').click();
    await page.waitForURL(url=>url.searchParams.get('file')==='sample-4' || url.pathname==='/file/sample-4');
    assert.deepEqual(errors,[]);
    console.log(width+'px passed grid previews, revision updates, opened dates, file actions and navigation.');
  }finally{await context.close();}
}

(async()=>{
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try{
    browser=await (process.env.GRID_BROWSER==='webkit'?webkit:chromium).launch(process.env.GRID_BROWSER==='webkit'?{}:{executablePath:process.env.CHROME_PATH});
    for(const width of [1120,390])await verify(browser,'http://127.0.0.1:'+server.address().port+'/',width);
  }finally{await browser?.close();server.closeAllConnections();server.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});

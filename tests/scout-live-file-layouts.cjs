// Exercise real saved files, the real call dialog, and its per-file buttons.
// No external account, microphone, production model, or provider is required.
const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
const apps=['Sheets','Charts','Notes','Docs'];
const modes=['Fullscreen','Window','Miniplayer'];

async function exercise({page,call,type,pane,cell,wait,shot,proof}){
  page.setDefaultTimeout(45000);
  let returnedToChat=false;
  const mode=async value=>{
    if(await call.getAttribute('data-view')!==value){
      await call.locator('.voice-options').click();
      await call.locator('#voice-views').getByRole('button',{name:value,exact:true}).click();
    }
    await page.waitForFunction(value=>{
      const call=document.querySelector('#scout-voice');
      return call.dataset.view===value && (!document.fullscreenEnabled || !!document.fullscreenElement===(value==='Fullscreen'));
    },value);
    if(value==='Miniplayer')returnedToChat=true;
  };
  const settle=()=>page.evaluate(async()=>{
    await document.fonts.ready;
    for(let i=0;i<4;i++)await new Promise(resolve=>requestAnimationFrame(resolve));
  });
  const command=async text=>{await type(text);await wait();};
  await type('Build my monthly revenue spreadsheet, correct B3 to 272 and then create a chart of the results');
  await cell('B3').filter({hasText:'272'}).waitFor();
  await pane('Charts').locator('.report-plot svg').first().waitFor();
  await wait();
  await type('Append July to this spreadsheet');
  await cell('A8').filter({hasText:'Jul'}).waitFor();
  await pane('Charts').locator('.report-plot svg').filter({hasText:'Jul'}).waitFor();
  await wait();
  await page.waitForFunction(()=>!document.querySelector('iframe[data-scout-view=Charts]').contentWindow.scoutEditorHere()?.dirty());
  const url=page.url();
  assert.equal(new URL(url).pathname,'/call');
  const chatUrl=new URL('/chat/'+await page.evaluate(()=>assistantConversation().id),url).href;
  const book=await page.evaluate(async()=>{
    const file=files.find(f=>f.name==='Revenue by month');
    const library=await chartLibrary('workbook');
    const raw=library.read(await (await savedOfficeBlob(file)).arrayBuffer(),{type:'array'});
    return library.utils.sheet_to_json(raw.Sheets[raw.SheetNames[0]],{header:1}).map(row=>row.map(String));
  });
  assert.deepEqual(book[7],['Jul','557','250']);
  assert.equal(book[2][1],'272');
  await command('Show only Sheets');
  await page.waitForFunction(()=>document.querySelector('.scout-live')?.dataset.count==='1');
  await cell('B3').click();
  let layouts=0,expansions=0,comparisons=0;
  async function validate(names,theme,context){
    await settle();
    const issues=await call.evaluate((dialog,{names,theme,book})=>{
      const surface=dialog.querySelector('.scout-live'),errors=[];
      const frames=[...surface.querySelectorAll('iframe:not([hidden])')].sort((a,b)=>a.dataset.slot-b.dataset.slot);
      const box=surface.getBoundingClientRect(),style=getComputedStyle(surface);
      const scale=style.scale==='none'?1:Number(style.scale),gap=parseFloat(style.gap)*scale;
      if(dialog.dataset.view==='Miniplayer'){
        const frame=dialog.getBoundingClientRect();
        if(frame.width!==360 || frame.height!==228)errors.push('Miniplayer grew');
        const stage=dialog.querySelector('.voice-stage');
        if(Math.abs(box.width-(stage.clientWidth-16))>1 || Math.abs(box.height-stage.clientHeight)>1)errors.push('Preview fit '+JSON.stringify(box));
      }else{
        const stage=dialog.querySelector('.voice-stage').getBoundingClientRect();
        if(!(scale>0 && scale<=1) || scale!==1 && !surface.hasAttribute('data-fit'))errors.push('Unexpected scale');
        if(box.left<stage.left-1 || box.right>stage.right+1 || box.top<stage.top-1 || box.bottom>stage.bottom+1)errors.push('Outside call stage');
      }
      const rects=frames.map(f=>f.getBoundingClientRect());
      const files=JSON.parse(workspaceStorage.getItem('synchronous.files'));
      const actual=frames.map(f=>f.dataset.scoutView);
      if(actual.join()!==names.join())errors.push('Views '+actual.join());
      if(box.top<0 || box.left<0 || box.right>innerWidth+1 || box.bottom>innerHeight+1 ||
        dialog.querySelector('.voice-buttons').getBoundingClientRect().top<box.bottom-1)errors.push('Player bounds');
      const area=rects.reduce((sum,r)=>sum+r.width*r.height,0);
      let target=box.width*box.height;
      if(frames.length===2)target-=gap*(surface.classList.contains('stacked')?box.width:box.height);
      if(frames.length===3)target-=gap*(box.height+rects[1].width);
      if(frames.length===4)target=(box.width-gap)*(box.height-gap);
      if(Math.abs(area-target)>box.width+box.height)errors.push('Empty grid area');
      frames.forEach((f,i)=>{
        const r=rects[i],win=f.contentWindow,d=f.contentDocument;
        const app=actual[i],error=s=>errors.push(app+' '+s);
        // The grid and pointer scale together. Inside the iframe, hit targets
        // and saved content are still measured in document pixels.
        const width=f.clientWidth,height=f.clientHeight;
        if(Math.abs(width*scale-r.width)>1 || Math.abs(height*scale-r.height)>1)error('distorted preview');
        if(rects.slice(0,i).some(p=>p.left<r.right && r.left<p.right && p.top<r.bottom && r.top<p.bottom))error('overlap');
        if(r.left<box.left-1 || r.top<box.top-1 || r.right>box.right+1 || r.bottom>box.bottom+1)error('outside');
        if(d.documentElement.dataset.theme!==theme)error('theme');
        const head=d.querySelector('.pane-fallback'),bar=head?.getBoundingClientRect();
        if(!bar || Math.abs(bar.top)>1 || Math.abs(bar.width-width)>1)error('header '+JSON.stringify(bar));
        if(bar?.height!==frames[0].contentDocument.querySelector('.pane-fallback')?.getBoundingClientRect().height)error('inconsistent header height');
        if(!d.querySelector('.scout-pane-expand'))error('missing expand');
        let right=0;
        for(const b of head.querySelectorAll('button')){
          if(!b.offsetWidth)continue;
          const x=b.getBoundingClientRect();
          if(x.left<0 || x.right>width+1 || x.top<0 || x.bottom>bar.bottom+1)error('clipped '+b.title);
          if(x.left<right-1)error('overlapping '+b.title);
          right=x.right;
        }
        const ctx=win.scoutFileContext?.(),file=files.find(x=>x.id===ctx?.id);
        if(!file){error('missing saved file');return;}
        if(head.querySelector('.scout-output-tools span')?.textContent!==file.name)error('file name');
        if(app==='Sheets'){
          const scroller=d.querySelector('.scout-sheet-scroll');
          const grid=scroller.querySelector('table').getBoundingClientRect();
          if(grid.width+1<scroller.clientWidth || grid.height+1<scroller.clientHeight)error('grid gap');
          if(ctx.cell!=='B3')error('lost B3 selection '+ctx.cell);
          const corner=d.querySelector('td[data-cell="C8"]').getBoundingClientRect();
          if(corner.bottom>scroller.getBoundingClientRect().bottom+1 || corner.right>width+1)error('last value outside grid '+[corner.bottom,scroller.getBoundingClientRect().bottom,corner.right,width]);
          book.forEach((row,i)=>row.forEach((text,j)=>{
            const id=String.fromCharCode(65+j)+(i+1);
            if(d.querySelector('td[data-cell="'+id+'"]')?.textContent!==text)error(id+' mismatch');
          }));
        }
        if(app==='Charts'){
          const chart=d.querySelector('.report-plot svg');
          if(!chart?.textContent.includes('Jul'))error('missing plotted July');
          const plot=chart?.getBoundingClientRect();
          if(!plot || plot.left<-1 || plot.right>width+1 || plot.top<bar.bottom-1 || plot.bottom>height+1)
            error('plot bounds '+JSON.stringify(plot)+' for '+width+'x'+height);
          const data=win.scoutEditorHere().readFile().content;
          if(JSON.stringify(data.rows)!==JSON.stringify(file.content.rows) || data.source.sheetId!==files.find(f=>f.name==='Revenue by month').id)error('saved chart mismatch');
          if(!data.rows.some(row=>row.map(String).includes('557')))error('chart data stale');
        }
        if(app==='Notes'){
          const editor=d.querySelector('.note-writing-area');
          if(editor?.value!==file.content)error('note mismatch');
          if(editor.scrollHeight>editor.clientHeight+1 || editor.getBoundingClientRect().top+60>height)error('note clipped');
        }
        if(app==='Docs'){
          const doc=d.querySelector('.scout-doc-preview>div');
          if(doc?.parentElement.scrollHeight>doc?.parentElement.clientHeight+1)error('short document clipped');
          if(!doc || [...doc.children].map(line=>line.textContent).join('\n')!==file.content)error('document mismatch');
        }
      });
      return errors;
    },{names,theme,book});
    assert.deepEqual(issues,[],context+': '+issues.join(', '));
    assert.equal(page.url(),returnedToChat?chatUrl:url);
    comparisons+=names.length;
  }
  for(let n=1;n<=4;n++){
    const names=apps.slice(0,n);
    await mode('Fullscreen');
    if(n===2){
      await command('Show Sheets and Charts');
      if(!await pane('Charts').locator('.report-plot').count())await command('Open the chart named Monthly revenue');
      await pane('Charts').locator('.report-plot svg').first().waitFor();
    }
    if(n===3){
      await command('Create a note called Revenue highlights with the July subscription figure');
      await pane('Notes').locator('.note-writing-area').waitFor();
      await command('Append "Review the forecast next week." to this note');
      await page.waitForFunction(()=>files.some(f=>f.name==='Revenue highlights' && f.content.includes('Review the forecast')));
    }
    if(n===4){
      await command('Create a document named Revenue brief with a short July review');
      await pane('Docs').locator('.scout-doc-preview').waitFor();
    }
    await wait();
    for(const theme of ['light','dark']){
      await page.evaluate(theme=>synchronousTheme.set(theme),theme);
      await page.waitForFunction(theme=>[...document.querySelectorAll('.scout-live iframe:not([hidden])')].every(f=>f.contentDocument.documentElement.dataset.theme===theme),theme);
      for(const value of modes){
        await mode(value);
        const label=theme+'-'+value.toLowerCase()+'-'+n;
        await page.waitForTimeout(300);
        await validate(names,theme,label);
        await shot(label);
        if(value==='Window' && n===4){
          const original=page.viewportSize();
          for(const [width,height] of [[1024,768],[820,680]]){
            await page.setViewportSize({width,height});
            for(const open of [true,false]){
              if(await page.evaluate(()=>!document.body.classList.contains('context-closed'))!==open)
                await page.locator(open?'.global-tab-bar>.preview-sections':'.preview-context [aria-label="Collapse sidebar"]').first().click();
              await page.waitForFunction(open=>!document.body.classList.contains('context-closed')===open,open);
              await page.waitForTimeout(425);
              const key=label+'-'+width+'-'+(open?'open':'closed');
              await validate(names,theme,key);
              await shot(key);
              console.log('PASS '+key);
            }
          }
          await page.setViewportSize(original);
          await page.locator('.global-tab-bar>.preview-sections').first().click();
          await page.waitForTimeout(425);
        }
        if(value==='Miniplayer' && proof)await call.screenshot({path:proof+'/'+label+'-detail.png'});
        layouts++;
        console.log('PASS '+label);
        for(const name of names){
          const button=pane(name).locator('.scout-pane-expand');
          await button.click();
          await page.waitForFunction(name=>document.querySelector('#scout-voice')?.dataset.expandedFile===name && document.querySelector('#scout-voice')?.dataset.view==='Fullscreen' && !!document.fullscreenElement,name);
          await page.waitForTimeout(190);
          await validate([name],theme,label+' expanding '+name);
          if(n===4 && value==='Miniplayer')await shot(theme+'-expanded-'+name.toLowerCase());
          assert.equal(await button.getAttribute('aria-pressed'),'true');
          await button.click();
          await page.waitForFunction(value=>{
            const call=document.querySelector('#scout-voice');
            return !call.dataset.expandedFile && call.dataset.view===value &&
              !!document.fullscreenElement===(value==='Fullscreen');
          },value);
          await page.waitForTimeout(200);
          await validate(names,theme,label+' restoring '+name);
          assert.equal(await button.getAttribute('aria-pressed'),'false');
          expansions++;
        }
      }
    }
  }
  await mode('Window');
  // A background save must not replace the foreground spreadsheet.
  // Its sibling should show the new version on return, including when
  // another save arrives while the preview is already visible.
  const button=pane('Sheets').locator('.scout-pane-expand');
  const doc=pane('Docs').locator('.scout-doc-preview');
  const revise=text=>page.evaluate(text=>save(files.map(f=>f.name==='Revenue brief'?
    {...f,content:text,updated:Date.now()}:f),{background:true}),text);
  await button.click();
  await page.waitForFunction(()=>!!document.fullscreenElement);
  await revise('Edited while the preview was hidden');
  await page.waitForFunction(()=>document.querySelector('iframe[data-scout-view=Docs]').contentWindow.scoutStoredFile(
    files.find(f=>f.name==='Revenue brief').id)?.content==='Edited while the preview was hidden');
  assert.equal(await button.getAttribute('aria-pressed'),'true');
  await button.click();
  await doc.filter({hasText:'Edited while the preview was hidden'}).waitFor();
  await revise('Edited while the preview was visible');
  await doc.filter({hasText:'Edited while the preview was visible'}).waitFor();
  assert.equal(await cell('B3').getAttribute('aria-selected'),'true');
  console.log('PASS visible and hidden saved-file refresh without losing selection');
  await call.locator('.end-voice').click();
  assert.deepEqual([layouts,expansions,comparisons],[24,60,332]);
  console.log('PASS '+layouts+' layouts, '+expansions+' expand/restore cycles, '+comparisons+' file and pane checks');
}
test(exercise).catch(error=>{console.error(error);process.exitCode=1;});

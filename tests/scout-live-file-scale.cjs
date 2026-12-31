const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');

// Use a real XLSX package, including values outside the initial grid window.
// The fixture has no model answer for the prompts below. They must resolve
// through the call's file commands, selection and normal edit permissions.
test(async({page,call,type,pane,cell,wait})=>{
  page.setDefaultTimeout(45000);
  const id=await page.evaluate(async()=>{
    const library=await chartLibrary('workbook');
    const book=library.utils.book_new();
    const tab=(name,rows)=>library.utils.book_append_sheet(book,library.utils.aoa_to_sheet(rows),name);
    tab('Regions',Array.from({length:960},(_,r)=>Array.from({length:26},(_,c)=>r*26+c+1)));
    tab('Summary',[['Region','Jan','Feb','Total'],['North',100,50,{t:'n',f:'SUM(B2:C2)',v:150}],
      ['South',.125,148,{t:'n',f:'SUM(C2:C3)',v:198}]]);
    book.Sheets.Summary.B3.z='0.0%';
    tab('Hidden',[['Private']]);
    library.utils.book_set_sheet_visibility(book,2,1);
    const blob=new Blob([library.write(book,{bookType:'xlsx',type:'array'})]);
    const file={...create('Sheet','Regional totals'),officeExtension:'xlsx'};
    return (await commitOfficeBlob(file,undefined,blob,{background:true})).id;
  });
  const sheet=pane('Sheets');
  await type('Open the spreadsheet named Regional totals');
  await cell('A1').waitFor();
  assert.equal(await sheet.locator('.scout-sheet-tabs').getByText('Hidden').count(),0);
  const count=await sheet.locator('.scout-workbook').evaluate(panel=>{
    const doc=panel.ownerDocument;
    let checked=0;
    const click=name=>panel.querySelector('button[title="'+name+'"]')?.click();
    for(let block=0;block<12;block++){
      for(const width of [20,6]){
        const cells=panel.querySelectorAll('td[data-cell]');
        if(cells.length!==80*width)throw Error('Incomplete page');
        for(const td of cells){
          const ref=td.dataset.cell;
          const n=(Number(ref.slice(1))-1)*26+ref.charCodeAt(0)-64;
          if(td.textContent!==String(n))throw Error(ref+' has a different value');
          checked++;
        }
        click(width===20?'Next columns':'Previous columns');
      }
      click('Next rows');
    }
    return checked;
  });
  assert.equal(count,24960);
  console.log('PASS all 24,960 cells across 24 grid windows');
  const select=async name=>sheet.locator('.scout-sheet-tabs').getByText(name,{exact:true}).click();
  await select('Summary');
  assert.equal(await cell('B3').innerText(),'12.5%');
  assert.equal(await cell('D2').innerText(),'150');
  await cell('C2').click();
  await type('Change this cell to 80');
  await cell('C2').filter({hasText:'80'}).waitFor();
  await wait();
  assert.equal(await cell('D2').innerText(),'180');
  assert.equal(await cell('D3').innerText(),'228');
  console.log('PASS worksheet selection, number formats and dependent formulas');
  await select('Regions');
  await type('Set cell Z960 to 98123');
  await cell('Z960').filter({hasText:'98123'}).waitFor();
  await wait();
  const visible=()=>page.waitForFunction(()=>{
    const d=document.querySelector('iframe[data-scout-view=Sheets]').contentDocument;
    const s=d.querySelector('.scout-sheet-scroll').getBoundingClientRect();
    const r=d.querySelector('td[data-cell=Z960]').getBoundingClientRect();
    return r.left>s.left && r.top>s.top && r.right<=s.right+1 && r.bottom<=s.bottom+1;
  });
  await visible();
  await call.locator('.voice-options').click();
  await call.locator('#voice-views').getByRole('button',{name:'Miniplayer',exact:true}).click();
  await page.waitForFunction(()=>!document.fullscreenElement);
  await visible();
  await sheet.locator('.scout-pane-expand').click();
  await sheet.locator('.scout-pane-expand[aria-pressed=true]').waitFor();
  await page.waitForFunction(()=>!!document.fullscreenElement);
  await visible();
  await sheet.locator('.scout-pane-expand').click();
  await page.waitForFunction(()=>!document.fullscreenElement);
  await visible();
  assert.equal(await cell('Z960').getAttribute('aria-selected'),'true');
  await call.locator('.end-voice').click();
  await page.reload({waitUntil:'domcontentloaded'});
  await page.waitForFunction(id=>typeof files!=='undefined' && files.some(f=>f.id===id),id);
  const result=await page.evaluate(async id=>{
    const lib=await chartLibrary('workbook');
    const file=files.find(f=>f.id===id);
    const raw=lib.read(await (await savedOfficeBlob(file)).arrayBuffer(),{sheetStubs:true});
    return [raw.Sheets.Regions.Z960.v,raw.Sheets.Regions.C2.v,raw.Sheets.Summary.C2.v,
      raw.Sheets.Summary.D2.f,raw.Workbook.Sheets[2].Hidden];
  },id);
  assert.deepEqual(result,[98123,29,80,'SUM(B2:C2)',1]);
  console.log('PASS distant edit, untouched neighboring worksheet and saved XLSX reload');
}).catch(e=>{console.error(e);process.exitCode=1;});

const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
let calls=0;
test(async({page,call,type,pane,wait,shot,cell})=>{
  page.setDefaultTimeout(30000);
  await page.evaluate(async()=>{
    const lib=await chartLibrary('workbook');
    for(const [name,rows] of [
      ['Enrollment',[['Week','Morning','Evening'],[1,12,30],[2,14,29],[3,16,28],[4,18,27],[5,20,26],[6,22,28]]],
      ['Vocabulary',[['English','Spanish'],['Mountain','Montaña'],['Rain','Lluvia'],['Sun','Sol']]]
    ]){
      const book=lib.utils.book_new();
      lib.utils.book_append_sheet(book,lib.utils.aoa_to_sheet(rows),'Data');
      const file={...create('Sheet',name),officeExtension:'xlsx'};
      const data=lib.write(book,{bookType:'xlsx',type:'array'});
      await commitOfficeBlob(file,undefined,new Blob([data]),{background:true});
    }
  });
  await page.setViewportSize({width:1540,height:1080});
  const v=n=>pane('Visual '+n);
  const command=async s=>{console.log('Command',s);await type(s);await wait();};
  await command('Open the spreadsheet named Enrollment');
  await cell('B2').filter({hasText:'12'}).waitFor();
  await command('Forecast the next 4 periods from this spreadsheet');
  const row=(n,i)=>v(n).locator('tbody tr').nth(i).locator('td');
  await v(3).locator('.matrix').waitFor();
  assert.equal(await call.locator('iframe[data-scout-view]:visible').count(),4);
  assert.deepEqual(await row(3,1).allTextContents(),['Evening','28','25','3']);
  assert.equal((await row(2,0).allTextContents())[1],'24');
  await v(1).getByRole('slider').press('End');
  assert.equal(await v(1).locator('.series-key strong').first().innerText(),'30');
  for(const theme of ['light','dark']){
    await page.evaluate(t=>synchronousTheme.set(t),theme);
    await page.waitForTimeout(450);
    await shot('forecast-'+theme);
  }
  await command('Forecast the next 4 periods with a 2 period cycle from this spreadsheet');
  await v(3).getByText('RMSE',{exact:true}).waitFor();
  assert.equal((await row(2,0).allTextContents())[2],'24');
  assert.deepEqual(await row(3,0).allTextContents(),['Morning','0','0']);
  await shot('seasonal');
  console.log('PASS seasonal worksheet, prediction intervals and a full held-out cycle');
  await command('Forecast the next 4 periods from this spreadsheet');
  await v(3).getByText('Evening',{exact:true}).waitFor();
  await row(3,1).nth(3).waitFor();
  await v(1).getByRole('slider').press('End');
  await command('Set cell C7 to 25');
  await cell('C7').filter({hasText:'25'}).waitFor();
  await row(3,1).nth(3).filter({hasText:'0'}).waitFor();
  assert.deepEqual(await row(3,1).allTextContents(),['Evening','25','25','0']);
  assert.deepEqual(await row(2,0).allTextContents(),['7','24','24']);
  assert.equal(await v(1).locator('.series-key strong').last().innerText(),'21');
  console.log('PASS native XLSX trend, separate holdout, linked grid recalculation, preserved selection');
  await command('Close all views');
  await command('Open the spreadsheet named Vocabulary');
  await cell('B2').filter({hasText:'Montaña'}).waitFor();
  await command('Make flashcards from this spreadsheet');
  await v(1).getByText('Mountain',{exact:true}).waitFor();
  await command('Reveal the answer');
  await v(1).getByText('Montaña',{exact:true}).waitFor();
  await command('Show a sortable table from this spreadsheet');
  await v(1).locator('.matrix').waitFor();
  assert.deepEqual(await row(1,1).allTextContents(),['Rain','Lluvia']);
  await command('Sort the table by Spanish descending');
  assert.deepEqual(await row(1,0).allTextContents(),['Sun','Sol']);
  await shot('vocabulary');
  assert.equal(calls,0);
  console.log('PASS native XLSX flashcards and sortable text data without model calls');
},null,{queryModel:async(_,opts)=>{
  calls++;
  console.error('Unexpected model request',JSON.parse(opts.body).input.at(-1).content.split('User request:\n').at(-1));
  return Response.json({output:[{type:'message',content:[{type:'output_text',text:'No match.'}]}]});
}}).catch(e=>{console.error(e);process.exitCode=1});

const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
const calls=[];
test(async({page,call,type,pane,wait,cell,shot})=>{
  page.setDefaultTimeout(30000);
  await page.evaluate(async()=>{
    const lib=await chartLibrary('workbook'),book=lib.utils.book_new();
    const tab=lib.utils.aoa_to_sheet([['Month','North','South'],[1,42,27],[2,31,29],[3,62,44],[4,80,72]]);
    lib.utils.book_append_sheet(book,tab,'Regional');
    const file={...create('Sheet','Product forecast'),officeExtension:'xlsx'};
    const data=lib.write(book,{bookType:'xlsx',type:'array'});
    await commitOfficeBlob(file,undefined,new Blob([data]),{background:true});
  });
  await type('Open the spreadsheet named Product forecast');
  await cell('B2').filter({hasText:'42'}).waitFor();
  await wait();
  await type('Show me an interactive graph of this spreadsheet with details');
  const graph=pane('Visual 1'),values=pane('Visual 2');
  await values.locator('.reading').waitFor();
  await wait();
  await graph.getByRole('slider').press('Home');
  await values.locator('.value strong').filter({hasText:'42'}).waitFor();
  await type('Set cell B2 to 84');
  await cell('B2').filter({hasText:'84'}).waitFor();
  await wait();
  await values.locator('.value strong').filter({hasText:'84'}).waitFor();
  await graph.locator('.series-key').filter({hasText:'84'}).waitFor();
  assert.equal(await values.locator('.reading').innerText(),'Month · 1');
  assert.equal(await call.locator('iframe[data-scout-view]:visible').count(),3);
  await page.waitForTimeout(420);
  await shot('live-sheet');
  assert.equal(calls.length,0);
  console.log('PASS XLSX to linked numeric previews, native edit, two updated panels, preserved selection, no model call');
},null,{queryModel:async(_,opts)=>{
  const payload=JSON.parse(opts.body);
  calls.push(payload.input.at(-1).content.split('User request:\n').at(-1));
  console.error('unexpected model request',calls);
  return Response.json({output:[{type:'message',content:[{type:'output_text',text:'Unexpected request.'}]}]});
}}).catch(error=>{console.error(error);process.exitCode=1});

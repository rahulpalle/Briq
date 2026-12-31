// Explicit review in two different channels. No live user accounts.
const assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
browserTest(async open=>open(async page=>{
  const approve=name=>page.locator('.scout-review,.workspace-dialog').getByRole('button',{name,exact:true}).click({timeout:15000});
  const send=(text,voice)=>turn(page,text,voice,{context:'workspace'});
  const recalled=()=>page.evaluate(()=>scoutRecall(null,'currency'));
  const save=send('Remember my preference for currency: EUR',false);
  await approve('Remember');
  await save;
  assert.deepEqual(await recalled(),['currency: EUR']);
  const correction=send('Change my preference for currency to GBP',true);
  await approve('Update');
  await correction;
  await page.reload({waitUntil:'domcontentloaded'});
  await page.locator('#assistant-prompt').waitFor();
  assert.deepEqual(await recalled(),['currency: GBP']);
  const list=await send('Show my Scout memories',false);
  assert.match(list,/currency: GBP/);assert.doesNotMatch(list,/EUR/);
  const remove=send('Forget memory 1',true);
  await approve('Forget');
  await remove;
  assert.deepEqual(await recalled(),[]);
  console.log('PASS Chat save, Call correction, cross-session persistence and explicit removal');
})).catch(e=>{console.error(e);process.exitCode=1;});

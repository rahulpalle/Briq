const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
let count=0;
const text='The published series has three measurements.\n\n\x60\x60\x60scout-views\n'+JSON.stringify([
  {type:'series',name:'Generation',title:'Published measurements',columns:['Month','Wind','Solar'],rows:[[1,3,5],[2,4,6],[3,9,4]],unit:'MWh'},
  {type:'values',source:1,name:'Readings',title:'Monthly totals'}
])+'\n\x60\x60\x60';
const settings={queryModel:async(_,opts)=>{
  const body=JSON.parse(opts.body);
  count++;
  if(typeof body.input==='string'){
    console.log('Public search',body.input);
    assert.equal(body.input,'Published monthly energy');
    assert(!JSON.stringify(body).includes('confidential'));
    assert(body.instructions.includes('scout-views'));
    const cite={type:'url_citation',url:'https://example.test/energy',title:'Energy data',start_index:0,end_index:7};
    return Response.json({output:[{type:'web_search_call',status:'completed'},
      {type:'message',content:[{type:'output_text',text,annotations:[cite,cite,{...cite,url:'javascript:bad()'}]}]}]});
  }
  const prompt=body.input.at(-1).content.split('User request:\n').at(-1);
  console.log('Request',prompt);
  if(prompt.includes('unverified')){
    assert(!body.stream);
    return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  }
  return Response.json({output:[{type:'function_call',name:'request_web_search',
    arguments:JSON.stringify({query:'Published monthly energy',continueTask:false})}]});
}};
test(async({page,call,pane,type,wait})=>{
  page.setDefaultTimeout(30000);
  await type('Show an interactive comparison of unverified ETF returns over the past 10 years');
  await page.waitForFunction(()=>assistantConversation()?.content.at(-1)?.text.includes('couldn’t verify current market data'));
  await wait();
  assert.equal(await call.locator('iframe[data-scout-view]:visible').count(),0);
  await type('Add Calendar in split screen');
  await pane('Calendar').locator('body.scout-pane').waitFor();
  await type('Show me an interactive chart and details from the web for published monthly energy. My nickname is confidential.');
  const linked=async()=>{
    for(const i of [1,2]){
      const links=pane('Visual '+i).locator('.voice-sources a');
      await links.first().waitFor({state:'attached'});
      assert.equal(await links.count(),1);
      assert.equal(await links.first().getAttribute('href'),'https://example.test/energy');
    }
    await pane('Visual 2').locator('.reading').waitFor();
    await pane('Calendar').locator('body.scout-pane').waitFor();
    assert.deepEqual(await call.locator('iframe[data-scout-view]:visible').evaluateAll(fs=>fs.map(f=>f.hasAttribute("srcdoc")?!!f.contentDocument.querySelector('script[src="/office-opening.js"]'):f.contentWindow.canPreloadWorkspace())),[false,false,false]);
  };
  await linked();
  console.log('PASS cited views before reload');
  await wait();
  const id=await page.evaluate(()=>assistantThreadId);
  assert.equal(count,3);
  await call.locator('.end-voice').click();
  console.log('Loading the same thread');
  await page.waitForFunction(()=>!document.fullscreenElement && !document.querySelector('#scout-voice').open);
  await page.reload({waitUntil:'domcontentloaded'});
  console.log('Reloaded');
  await page.evaluate(async id=>{await window.workspaceShellReady;openAssistantThread(id);},id);
  await page.waitForFunction(id=>assistantThreadId===id && assistantConversation(id)?.content.at(-1).visualPlan,id);
  await page.click('#scout-voice-launch');
  await page.click('#scout-call-start');
  await page.locator('#scout-voice[data-state=Listening]').waitFor();
  console.log('Restoring');
  await type('Restore my last visual layout');
  await linked();
  assert.equal(count,3);
  console.log('PASS unsourced returns blocked, public query isolated, safe source links in both views, chat reload restores visuals and Calendar');
},null,settings).catch(e=>{console.error(e);process.exitCode=1});

const assert=require('node:assert/strict');
const test=require('./scout-live-files.cjs');
const invoke=(name,args)=>Response.json({output:[{type:'function_call',name,arguments:JSON.stringify(args)}]});
let fileId,publicMode=false;
const settings={queryModel:async(_,opts)=>{
  const body=JSON.parse(opts.body);
  const answer=(lead,panels)=>lead+'\n\n\x60\x60\x60scout-views\n'+JSON.stringify(panels)+'\n\x60\x60\x60';
  assert(body.instructions.includes('scout-views'));
  if(typeof body.input==='string'){
    assert.equal(body.input,'Learning methods published studies');
    assert(!opts.body.includes('Juniper'));
    const text=answer('Compare the two designs.',[{type:'matrix',name:'Studies',title:'Illustrative methods',
      headings:['Source','Approach','Limitation'],rows:[['Example A','Randomized','Short follow-up'],['Example B','Survey','Self-selection']]},
      {type:'evidence',name:'Evidence',title:'Methods review',claims:[
        {claim:'How did the designs differ?',finding:'The survey allowed participants to select themselves. The trial assigned participants at random.',sources:[1,2]},
        {claim:'What is missing?',finding:'The short follow-up leaves long-term outcomes uncertain.',sources:[1]}]}]);
    const annotations=['A','B'].map(id=>({type:'url_citation',title:'Example '+id,url:'https://example.test/'+id,start_index:0,end_index:7}));
    return Response.json({output:[{type:'web_search_call',status:'completed'},{type:'message',content:[{type:'output_text',text,annotations}]}]});
  }
  if(publicMode)return invoke('request_web_search',{query:'Learning methods published studies',continueTask:false});
  const input=body.input.at(-1).content;
  const ctx=JSON.parse(input.split('Workspace context (data):\n').at(-1).split('\n\nUser request:')[0]);
  console.log('Source step',ctx.steps.length);
  if(!ctx.steps.length)return invoke('search_workspace',{query:'Juniper',offset:0});
  if(ctx.steps.length===1)return invoke('read_workspace_passage',{fileId,offset:0});
  assert(ctx.steps.at(-1).result.includes('May 12'));
  const text=answer('Try this question from the brief.',[{type:'practice',name:'Practice',title:'Juniper brief',
    cards:[{question:'On which day does the launch start?',answer:'May 12',options:['May 2','May 12','May 22']}]}]);
  return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
}};
test(async({page,call,type,pane,wait,shot})=>{
  page.setDefaultTimeout(35000);
  fileId=await page.evaluate(()=>{
    const file=create('Doc','Juniper brief','Launch starts on May 12.');
    save([...files,file]);return file.id;
  });
  await type('Quiz me on the Juniper brief from my workspace');
  await pane('Visual 1').locator('.study-options').waitFor();
  await pane('Docs').locator('.scout-doc-preview').filter({hasText:'Launch starts on May 12.'}).waitFor();
  await wait();
  const links=await page.evaluate(()=>assistantConversation().content.at(-1).links);
  assert(links.some(l=>l.id===fileId));
  await type('I choose B');
  await pane('Visual 1').locator('.study-feedback').getByText('Correct').waitFor();
  const finish=pane('Visual 1').getByRole('button',{name:'Finish'});
  assert(await finish.evaluate(b=>b.getBoundingClientRect().bottom<=innerHeight));
  await shot('study-sources');
  console.log('PASS workspace search, authorized passage, linked document and graded question together');
  await type('Close all views');
  publicMode=true;
  await type('Build a research matrix on learning methods with public sources');
  const view=pane('Visual 1');
  await view.locator('.matrix').waitFor();
  await wait();
  assert.deepEqual(await view.locator('.voice-sources a').evaluateAll(a=>a.map(el=>el.href)),['https://example.test/A','https://example.test/B']);
  await type('Filter the matrix for survey');
  await view.locator('tbody tr').first().getByText('Example B').waitFor();
  await shot('research-sources');
  assert.equal(await call.locator('iframe[data-scout-view]:visible').count(),2);
  const evidence=pane('Visual 2');
  await evidence.locator('.canvas-claim').first().waitFor();
  assert.deepEqual(await evidence.locator('.canvas-claim').first().locator('a').evaluateAll(a=>a.map(el=>el.href)),['https://example.test/A','https://example.test/B']);
  console.log('PASS claim-specific links from returned citations only');
  console.log('PASS web query excluded private context, two source links and table filtering');
},null,settings).catch(e=>{console.error(e);process.exitCode=1});

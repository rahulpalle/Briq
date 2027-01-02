const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdir}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium}=require('playwright');

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  const errors=[],requests=[];
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(url,options)=>{
    requests.push(JSON.parse(options.body));
    return Response.json({output:[{type:'message',content:[{type:'output_text',text:'**Regional sales**\n\n| Region | Units |\n| --- | --- |\n| East | 32 |\n| West | 24 |'}]}]});
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  try{
    const page=await browser.newPage({viewport:{width:1320,height:1000},reducedMotion:'reduce',deviceScaleFactor:1.5});
    page.setDefaultTimeout(12000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',r=>r.abort());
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
    const routing=await page.evaluate(()=>[
      'Make a chart from the attached spreadsheet', 'Compare these options in a table',
      'Show a bar chart from results.xlsx', 'Create a sheet with a table', 'Update the table in the document',
      'Add a chart to my workbook', 'Export the chart as a PDF', 'Make a line chart, no file',
      'Compare Team vs Basic. No table.', 'Compare two laptops side by side, bullets only.',
      'Compare in prose without using a table.', 'Compare both offers in a table and save it as a spreadsheet.'
    ].map(scoutInline.intent));
    assert.deepEqual(routing,['chart','table','bar',null,null,null,null,'chart','answer','answer','answer',null]);
    await send('show chart starting 1.5 m annual 10 perecnt vs 15 vs 18 vs 20 vs 22 over 25 years compounds');
    const chart=page.locator('.scout-plot-area').first();
    const tip=chart.locator('.scout-plot-tip');
    await chart.locator('polyline').first().waitFor();
    assert.equal(await chart.locator('polyline').count(),5);
    assert.equal(await tip.isVisible(),false);
    assert.equal(requests.length,0);
    for(const theme of ['dark','light']){
      await page.evaluate(value=>synchronousTheme.set(value),theme);
      const box=await chart.boundingBox();
      await chart.hover({position:{x:65+(box.width-77)*9/25,y:100}});
      await tip.waitFor();
      assert.match(await tip.innerText(),/Year 9/);
      assert.equal(await tip.locator('span strong').count(),5);
      if(proof)await page.locator('.scout-rich-reply').first().screenshot({path:join(proof,'chart-'+theme+'.png')});
    }
    await chart.press('End');
    assert.match(await tip.innerText(),/Year 25/);
    await page.locator('.scout-plot-key button').first().click();
    assert.equal(await chart.locator('polyline').count(),4);
    const toolbar=page.locator('.scout-data-tools').first();
    const action=name=>toolbar.getByRole('button',{name,exact:true});
    const checkIcon=async (name,glyph)=>assert.ok(await action(name).evaluate((el,glyph)=>
      el.querySelector('svg')?.isEqualNode(outlineIcon(glyph)) && el.title===el.getAttribute('aria-label'),glyph),name);
    assert.match(await toolbar.textContent(),/^Compound growth/);
    await checkIcon('View table','sheet');
    await checkIcon('Copy chart','scoutCopy');
    await action('View table').click();
    await checkIcon('View chart','chart');
    const rows=page.locator('.scout-data tbody tr');
    assert.equal(await rows.count(),26);
    assert.equal(await rows.last().locator('td').last().textContent(),'$'+(1500000*1.22**25).toFixed(2));
    await page.locator('.scout-data th button').first().dblclick();
    assert.equal(await rows.first().locator('td').first().textContent(),'25');
    await page.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async s=>window.copied=s}}));
    await action('Copy table').click();
    const copied=await page.evaluate(()=>window.copied);
    assert.equal(copied.split('\n').length,27);
    assert.equal(copied.split('\n')[1].split('\t')[0],'25');
    await checkIcon('Copy table','checkmark');
    assert.match(await toolbar.textContent(),/^Compound growth/);
    await action('View chart').press('Enter');
    await chart.waitFor();
    await page.waitForFunction(()=>document.querySelector('.scout-data-tools [aria-label="Copy chart"] svg')?.isEqualNode(outlineIcon('scoutCopy')));
    assert.match(await toolbar.textContent(),/^Compound growth/);
    await send('Make a chart of regional sales, East 32 and West 24');
    assert.equal(await page.locator('.scout-plot-area rect').count(),2);
    assert.ok(requests.at(-1).instructions.includes('No file changes'));
    assert.ok(!requests.at(-1).tools?.some(t=>t.name==='run_workspace_actions'));
    await send('Compare East and West sales side by side in a table');
    const comparison=page.locator('.scout-data').last();
    assert.equal(await comparison.locator('table').count(),1);
    assert.equal(await comparison.locator('.scout-data-title').textContent(),'Regional sales');
    assert.equal(await comparison.getByRole('button',{name:'View chart'}).count(),1);
    if(proof)await comparison.screenshot({path:join(proof,'table.png')});
    assert.equal(await page.locator('.assistant-file-link').count(),0);
    assert.equal(await page.evaluate(()=>scoutInline.intent('Save this chart to a file named Growth')),null);
    await page.reload();
    await chart.locator('polyline').first().waitFor();
    assert.equal(await page.locator('.scout-data').count(),3);
    await page.setViewportSize({width:390,height:785});
    await chart.scrollIntoViewIfNeeded();
    await chart.press('Home');
    await tip.waitFor();
    assert.ok(await tip.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
    assert.ok(await chart.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    if(proof)await page.locator('.scout-rich-reply').first().screenshot({path:join(proof,'chart-narrow.png')});
    await page.locator('.scout-rich-reply').last().evaluate(host=>{
      const rows=Array.from({length:11},(_,year)=>'| '+year+' | '+Math.round(100000*1.15**year)+' |');
      const data=['| Year | Projected balance ($) |','| --- | --- |',...rows].join('\n');
      scoutInline.append(host,'## Savings forecast\n\n'+data,'chart');
      scoutInline.append(host,'## Projected balance ($)\n\n'+data,'chart');
      scoutInline.append(host,data,'chart');
      host.lastElementChild.style.width='279px';
    });
    const cards=page.locator('.scout-data');
    assert.equal(await cards.nth(-3).locator('.scout-plot-key').textContent(),'Projected balance ($)');
    assert.equal(await cards.nth(-2).locator('.scout-plot-key').count(),0);
    const compact=cards.last();
    await compact.locator('polyline').waitFor();
    assert.equal(await compact.locator('.scout-data-title').textContent(),'Projected balance ($) by Year');
    assert.equal(await compact.locator('.scout-plot-key').count(),0);
    await compact.getByRole('button',{name:'View table'}).click();
    await compact.getByRole('button',{name:'View chart'}).click();
    await compact.locator('polyline').waitFor();
    await page.mouse.move(0,0);
    for(const theme of ['light','dark']){
      await page.evaluate(value=>synchronousTheme.set(value),theme);
      assert.equal(await compact.locator('.scout-plot-key').count(),0);
      assert.ok(await compact.evaluate(el=>{
        const center=node=>node.getBoundingClientRect().top+node.getBoundingClientRect().height/2;
        const title=el.querySelector('.scout-data-title');
        return el.scrollWidth<=el.clientWidth && [...el.querySelectorAll('.scout-data-tools svg')].every(icon=>Math.abs(center(title)-center(icon))<1);
      }));
      if(proof)await compact.screenshot({path:join(proof,'chart-header-'+theme+'.png')});
    }
    assert.deepEqual(errors,[]);
    console.log('Verified inline projection, hover, keyboard, legend, sortable tables, model response, read-only tools and reload.');
  }finally{await browser.close();server.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

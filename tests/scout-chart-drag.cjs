const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {chromium}=require('playwright');
const {writeFile,mkdir}=require('node:fs/promises');
const data=[['Year','QQQ (%)','SPY (%)'],['2006','7.14','15.85'],['2007','19.03','5.15'],
  ['2008','-41.73','-36.79'],['2009','54.70','26.35'],['2010','19.91','15.06'],['2011','3.38','1.89'],
  ['2012','18.11','15.99'],['2013','36.63','32.31'],['2014','19.18','13.46'],['2015','9.44','1.23'],
  ['2016','7.10','12.00'],['2017','32.66','21.71'],['2018','-0.13','-4.57'],['2019','38.96','31.22'],
  ['2020','48.62','18.33'],['2021','27.42','28.73'],['2022','-32.58','-18.18'],['2023','54.86','26.18'],['2024','25.58','24.89'],['2025','20.77','17.72']];
const title='QQQ vs. SPY annual returns, 2006–2025';
async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const server=createServer(createWorkspaceHandler({models:[],apiKey:'',anthropicKey:''}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  let browser;
  try{
    browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
    for(const theme of ['light','dark']){
      const page=await browser.newPage({viewport:{width:1090,height:1120},permissions:['clipboard-read','clipboard-write'],reducedMotion:'reduce'});
      page.setDefaultTimeout(12000);
      page.setDefaultNavigationTimeout(45000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.route('https://**/*',r=>r.abort());
      let sent;
      await page.route('**/api/assistant/models',r=>r.fulfill({json:{models:['test-model']}}));
      await page.route('**/api/assistant',r=>{
        sent=JSON.parse(r.request().postDataJSON().context);
        return r.fulfill({json:{text:'Comparison complete.'}});
      });
      await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new');
      const prompt=page.locator('#assistant-prompt');
      await prompt.waitFor();
      const id=await page.evaluate(({data,title,theme})=>{
        synchronousTheme.set(theme);
        const report=create('Chart','Weekly orders',assistantWrittenContent('Chart',JSON.stringify([['Day','Orders'],['Mon',24],['Tue',42],['Wed',31],['Thu',39],['Fri',48]])));
        const text='## '+title+'\n\n'+[data[0],['---','---','---'],...data.slice(1)].map(row=>'| '+row.join(' | ')+' |').join('\n');
        const thread={...create('Chat','Chart comparison'),assistantChat:true,content:[
          {role:'assistant',id:crypto.randomUUID(),text,inlineKind:'chart',at:Date.now(),links:[{id:report.id}]}
        ]};
        save([...files,report,thread]);
        openAssistantThread(thread.id);
        return report.id;
      },{data,title,theme});
      const action=name=>page.getByRole('button',{name,exact:true});
      const area=page.locator('.scout-plot-area');
      await area.locator('polyline').first().waitFor();
      const shot=async name=>{if(proof)await page.screenshot({path:proof+'/'+theme+'-'+name+'.png',animations:'disabled'});};
      async function copy(both){
        const button=action('Copy chart');
        await button.click();
        await page.waitForFunction(()=>document.querySelector('[aria-label="Copy chart"] svg')?.isEqualNode(outlineIcon('checkmark')));
        const result=await page.evaluate(async()=>{
          const [item]=await navigator.clipboard.read();
          const png=await item.getType('image/png');
          const image=await createImageBitmap(png);
          const canvas=new OffscreenCanvas(image.width,image.height),ctx=canvas.getContext('2d');
          ctx.drawImage(image,0,0);
          const pixels=ctx.getImageData(0,0,image.width,image.height).data;
          let blue=0,orange=0;
          for(let i=0;i<pixels.length;i+=4){
            if(pixels[i+2]-pixels[i]>90)blue++;
            if(pixels[i]-pixels[i+2]>90)orange++;
          }
          return {width:image.width,blue,orange,bytes:Array.from(new Uint8Array(await png.arrayBuffer()))};
        });
        assert.ok(result.width>1500 && result.blue>1000);
        assert.equal(result.orange>1000,both);
        if(proof && both)await writeFile(proof+'/'+theme+'-clipboard.png',Buffer.from(result.bytes));
      }
      await copy(true);
      await prompt.focus();
      await page.keyboard.press(process.platform==='darwin'?'Meta+v':'Control+v');
      await page.locator('.assistant-context-tab').waitFor();
      const pngName=await page.evaluate(()=>[...assistantAttachments.values()][0].name);
      assert.equal(await page.evaluate(()=>[...assistantAttachments.values()][0].original.type),'image/png');
      await action('Preview '+pngName).click();
      await page.locator('.scout-file-peek img,.scout-file-peek canvas').first().waitFor();
      await shot('pasted-graph');
      await page.keyboard.press('Escape');
      await action('Remove attachment '+pngName).click();
      await action('View table').click();
      await action('Copy table').click();
      await page.waitForFunction(()=>document.querySelector('[aria-label="Copy table"] svg')?.isEqualNode(outlineIcon('checkmark')));
      assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),data.map(row=>row.join('\t')).join('\n'));
      await page.locator('.scout-data tbody tr').first().dragTo(prompt);
      await action('Remove attachment Year.tsv').waitFor();
      assert.deepEqual(await page.evaluate(()=>[...assistantAttachments.values()][0].matrix),data);
      await action('Remove attachment Year.tsv').click();
      await action('View chart').click();
      await action('SPY (%)').click();
      await copy(false);
      await prompt.fill('Compare the two charts');
      const start=await area.boundingBox();
      await page.mouse.move(start.x+60,start.y+110);
      await page.mouse.down();
      await page.mouse.move(start.x+160,start.y+130,{steps:8});
      await page.locator('.scout-drop-overlay').waitFor();
      await page.keyboard.press('Escape');
      await page.mouse.up();
      await page.locator('.scout-drop-overlay').waitFor({state:'hidden'});
      assert.equal(await page.locator('.assistant-context-tab').count(),0);
      const heading=page.locator('.scout-data-title');
      assert.equal(await heading.textContent(),title);
      if(proof)await page.locator('.scout-data').screenshot({path:proof+'/'+theme+'-titled-chart.png'});
      await heading.dragTo(prompt);
      await action('Remove attachment '+title+'.png').waitFor();
      assert.deepEqual(await page.evaluate(()=>[...assistantAttachments.values()][0].matrix),data);
      assert.match(await page.evaluate(()=>[...assistantAttachments.values()][0].text),/Visible series: QQQ \(%\)\n/);
      await action('Remove attachment '+title+'.png').click();
      await action('SPY (%)').click();
      const box=await area.boundingBox(),dest=await prompt.boundingBox();
      await page.mouse.move(box.x+95,box.y+95);
      await page.mouse.down();
      await page.mouse.move(dest.x+50,dest.y+10,{steps:12});
      await page.locator('.scout-drop-overlay').waitFor();
      await shot('drag');
      await page.mouse.up();
      await action('Remove attachment '+title+'.png').waitFor();
      await action('Preview Weekly orders').dragTo(prompt);
      await action('Remove attachment Weekly orders').waitFor();
      assert.equal(await prompt.inputValue(),'Compare the two charts');
      assert.ok(await page.evaluate(id=>assistantAttachments.get(id).file===scoutStoredFile(id),id));
      await page.mouse.move(1,1);
      await shot('attached');
      await action('Preview '+title+'.png').click();
      await page.locator('.scout-file-peek img,.scout-file-peek canvas').first().waitFor();
      await page.keyboard.press('Escape');
      await prompt.drop({files:{name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('original notes 42')}});
      await action('Remove attachment notes.txt').waitFor();
      await page.mouse.move(1,1);
      await shot('files');
      await prompt.press('Enter');
      await page.getByText('Comparison complete.',{exact:true}).waitFor();
      assert.ok(sent.attachments.some(a=>a.id===id && a.text.includes('48')));
      assert.ok(sent.attachments.some(a=>a.name===title+'.png' && a.text.includes('2022\t-32.58\t-18.18')));
      const history=page.locator('#assistant-thread');
      await history.getByRole('button',{name:'Preview notes.txt',exact:true}).dragTo(prompt);
      await action('Remove attachment notes.txt').waitFor();
      assert.equal(await page.evaluate(()=>assistantAttachments.get('upload:notes.txt').original.text()),'original notes 42');
      await history.getByRole('button',{name:'Preview '+title+'.png',exact:true}).dragTo(prompt);
      await action('Remove attachment '+title+'.png').waitFor();
      assert.deepEqual(await page.evaluate(()=>[...assistantAttachments.values()].find(a=>a.matrix).matrix),data);
      assert.deepEqual(errors,[]);
      console.log(theme,'PNG pixels, hidden series, TSV, original matrix, file identity and draft passed');
      await page.close();
    }
  }finally{await browser?.close();server.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

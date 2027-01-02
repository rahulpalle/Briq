const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdir}=require('node:fs/promises');
const {join}=require('node:path');
const {chromium}=require('playwright');

const minimum=String.raw`The minimum is \(\frac{3}{2}\), attained only when \(a=b=c=1\).

1. **Rewrite the sum**
Set \(x=1/a,\ y=1/b,\ z=1/c\). Then \(xyz=1\) and \(y+z=a(b+c)\), so the sum becomes
\[S=\frac{x^2}{y+z}+\frac{y^2}{x+z}+\frac{z^2}{x+y}.\]

2. **Find the lower bound**
By Cauchy–Schwarz and AM–GM,
\[S\ge\frac{(x+y+z)^2}{2(x+y+z)}=\frac{x+y+z}{2}\ge\frac32.\]
Equality requires \(x=y=z\), so \(xyz=1\) forces \(a=b=c=1\).`;
const roots=String.raw`**Real roots** · None.
**Complex roots** · \(e^{2\pi i k/5}\) for \(k=1,2,3,4\).

Multiplying by \(x-1\) makes the middle terms cancel.
\[(x-1)P(x)=x^5-1.\]
The only real fifth root of unity is \(x=1\), but \(P(1)=5\), so it is excluded.`;

async function main(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const proof=process.env.SCOUT_PROOF;
  if(proof)await mkdir(proof,{recursive:true});
  const calls=[],errors=[];
  const hold=Promise.withResolvers();
  const server=createServer(createWorkspaceHandler({apiKey:'fixture',models:['fixture'],queryModel:async(_,options)=>{
    const body=JSON.parse(options.body);
    calls.push(body);
    const text=[minimum,roots,'The total is **16**.','The two files show 24 items.'][calls.length-1];
    if(calls.length===2)await hold.promise;
    return Response.json({output:[{type:'message',content:[{type:'output_text',text}]}]});
  }}));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const browser=await chromium.launch({executablePath:process.env.CHROME_PATH});
  const page=await browser.newPage({viewport:{width:1220,height:1024},reducedMotion:'reduce',deviceScaleFactor:1.5});
  try{
    page.setDefaultTimeout(9000);
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('https://**/*',r=>r.abort());
    await page.goto('http://127.0.0.1:'+server.address().port+'/chat/new',{waitUntil:'domcontentloaded'});
    await page.evaluate(async()=>{
      await loadAssistantModels();
      setWorkspacePreference('assistantModel','fixture');
    });
    const field=page.locator('#assistant-prompt'),send=page.locator('#assistant-send'),log=page.locator('#assistant-thread');
    const complete=async count=>{
      await page.waitForFunction(n=>!assistantSubmitting.size && !assistantRequests.size && assistantConversation()?.content.length>=n,count*2);
      const history=await page.evaluate(()=>assistantConversation().content.map(m=>[m.text,m.attachmentNames]));
      assert.equal(history.length,count*2);
      assert.equal(history.at(-2)[0],'');
      assert.equal(calls.length,count);
      assert.deepEqual(errors,[]);
      assert.equal(await log.locator('.scout-user-bubble').count(),0);
      assert.doesNotMatch(await log.innerText(),/Review the attached material/);
      return history;
    };
    await field.fill('   ');
    await field.press('Enter');
    assert.equal(calls.length,0);
    await field.fill('');
    await field.evaluate(async field=>{
      const canvas=document.createElement('canvas');
      canvas.width=520;canvas.height=80;
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='white';ctx.fillRect(0,0,520,80);
      ctx.fillStyle='black';ctx.font='17px sans-serif';
      ctx.fillText('For positive a, b, c with abc = 1, find the minimum of',12,29);
      ctx.fillText('1/[a³(b+c)] + 1/[b³(a+c)] + 1/[c³(a+b)].',12,58);
      const data=new DataTransfer();
      data.items.add(new File([await new Promise(r=>canvas.toBlob(r))],'question.png',{type:'image/png'}));
      field.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
    });
    await field.press('Enter');
    const history=await complete(1);
    assert.equal(history[1][0],minimum);
    assert.deepEqual(history[0][1],['question.png']);
    assert.ok(calls[0].input.at(-1).content.some(p=>p.type==='input_image' && p.image_url.startsWith('data:image/')));
    await log.locator('.scout-equation svg').last().waitFor();
    const result=log.locator('.scout-math-result').first();
    assert.match(await result.innerText(),/The minimum is/);
    assert.equal(await result.locator('strong').textContent(),'The minimum is');
    assert.equal(await result.locator('.scout-inline-stop').first().textContent(),'3/2,');
    const substitutions=log.locator('.scout-solution .scout-inline-stop').first();
    await substitutions.locator('svg').first().waitFor();
    assert.match(await substitutions.textContent(),/z\s*=\s*1\/c/);
    const tops=await substitutions.locator('svg').evaluateAll(parts=>parts.map(p=>p.getBoundingClientRect().top));
    assert.ok(Math.max(...tops)-Math.min(...tops)<1,'The substitutions should fit on one line');
    async function capture(name){
      const lead=log.locator('.scout-math-result').last();
      const reply=lead.locator('..');
      await reply.locator('.scout-equation svg').last().waitFor();
      for(const theme of ['light','dark']){
        await page.evaluate(t=>synchronousTheme.set(t),theme);
        assert.deepEqual(await lead.evaluate(el=>[
          getComputedStyle(el).borderBlockEndWidth,el.nextElementSibling.offsetHeight>0
        ]),['0px',true]);
        if(!proof)continue;
        await log.screenshot({path:join(proof,name+'-'+theme+'.png')});
        const {x,y,width,height}=await reply.boundingBox();
        await page.screenshot({path:join(proof,name+'-answer-'+theme+'.png'),
          clip:{x:x-20,y:y-10,width:width+40,height:height+26},animations:'disabled'});
      }
    }
    await capture('minimum');
    await result.hover();
    await log.getByRole('button',{name:'Answer only'}).click();
    assert.ok(await result.isVisible());
    assert.equal(await log.locator('.scout-solution:visible').count(),0);
    await log.getByRole('button',{name:'Show work'}).click();
    const file=page.locator('#assistant-file');
    await file.setInputFiles({name:'roots.txt',mimeType:'text/plain',buffer:Buffer.from('Find the roots of x^4+x^3+x^2+x+1.')});
    await send.click();
    await page.waitForFunction(()=>assistantRequests.size===1);
    await file.setInputFiles({name:'costs.csv',mimeType:'text/csv',buffer:Buffer.from('Amount\n7\n9')});
    await send.click();
    await page.getByRole('button',{name:'Edit queued message: costs.csv'}).waitFor();
    hold.resolve();
    const all=await complete(3);
    assert.equal(all[3][0],roots);
    assert.deepEqual(all[4][1],['costs.csv']);
    assert.match(JSON.stringify(calls[1].input),/Find the roots/);
    assert.match(JSON.stringify(calls[2].input),/Amount/);
    for(const body of calls){
      assert.match(body.instructions,/without a caption/);
      assert.ok((body.tools||[]).every(t=>['check_calculation','check_calculations'].includes(t.name)));
    }
    await capture('roots');
    const metrics=await page.evaluate(()=>performance.getEntriesByName('scout.turn').map(m=>m.detail));
    assert.deepEqual(metrics.map(m=>[m.mode,m.attachments,m.outcome,m.providerCalls]),Array(3).fill(['chat',1,'completed',1]));
    assert.ok(metrics[2].queueMs>=0 && metrics[0].queueMs===null);
    assert.doesNotMatch(JSON.stringify(metrics),/png|roots|csv|Review/);
    await page.setViewportSize({width:375,height:790});
    assert.ok(await log.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    assert.equal(await log.locator('.scout-math-result').count(),2);
    console.log('PASS paste + Enter, file + click, queued CSV and read-only context');
    await page.evaluate(()=>{
      window.testRead=Promise.withResolvers();
      void attachScoutUploads([{name:'broken.txt',readAttachment:()=>window.testRead.promise}]);
    });
    await field.press('Enter');
    await page.evaluate(()=>window.testRead.reject(Error('Unreadable file.')));
    await page.waitForFunction(()=>!assistantSubmitting.size && $('assistant-status').textContent.includes('Unreadable'));
    assert.deepEqual(await page.evaluate(()=>[assistantQueues.size,assistantConversation().content.length]),[0,6]);
    assert.equal(calls.length,3);
    assert.deepEqual(errors,[]);
    console.log('PASS empty composer and failed upload do not create empty turns');
    const print=await browser.newPage();
    await print.setContent('<p>Inventory review. Monday 17 items.</p>');
    const pdf=await print.pdf();
    await print.close();
    await file.setInputFiles([
      {name:'inventory.pdf',mimeType:'application/pdf',buffer:pdf},
      {name:'restock.txt',mimeType:'text/plain',buffer:Buffer.from('Tuesday 7 more items.')}
    ]);
    await field.press('Enter');
    const saved=await complete(4);
    assert.deepEqual(saved[6][1],['inventory.pdf','restock.txt']);
    assert.match(JSON.stringify(calls[3].input),/Inventory review/);
    assert.match(JSON.stringify(calls[3].input),/Tuesday 7 more/);
    await page.reload({waitUntil:'domcontentloaded'});
    await log.getByText('The two files show 24 items.').waitFor();
    assert.deepEqual(await page.evaluate(()=>assistantConversation().content.filter(m=>m.role==='user').map(m=>m.text)),['','','','']);
    assert.equal(await log.locator('.scout-user-bubble').count(),0);
    assert.equal(await log.locator('.scout-file-open').count(),5);
    console.log('PASS multi-file PDF + text and captionless history after reload');
    await page.evaluate(()=>{
      openAssistantThread(null);
      setWorkspacePreference('assistantModel','local');
      window.testRead=Promise.withResolvers();
      const file=new File(['Local report has 943 units.'],'readme.txt',{type:'text/plain'});
      file.readAttachment=async()=>{await window.testRead.promise;return readScoutUpload(file);};
      void attachScoutUploads([file]);
    });
    await send.click();
    await page.evaluate(()=>window.testRead.resolve());
    await log.locator('.assistant-assistant').filter({hasText:'943 units'}).waitFor();
    assert.equal(calls.length,4);
    assert.deepEqual(errors,[]);
    console.log('PASS in-flight file submitted by click, local text summary without a model call');
  }catch(error){
    console.error({errors,calls:calls.length,ui:await page.evaluate(()=>[$('assistant-status').textContent,$('assistant-thread').innerText.slice(-210),assistantAttachments.size])});
    throw error;
  }finally{hold.resolve();await browser.close();server.close();}
}
main().catch(error=>{console.error(error);process.exitCode=1;});

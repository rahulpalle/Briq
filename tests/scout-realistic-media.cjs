// The fixture contains only an original solid color and a short moving bar.
// This checks the provider boundary, approval, decode and attachment paths.
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const assert=require('node:assert/strict');

const calls=[];
let samples;
const settings={mediaKey:'fixture-media',mediaQuery:async(url,options)=>{
  assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/interactions');
  assert.equal(options.headers['x-goog-api-key'],'fixture-media');
  assert.equal(options.redirect,'error');
  const data=JSON.parse(options.body);
  assert.equal(data.store,false);
  assert.deepEqual(Object.keys(data).sort(),['input','model','store']);
  calls.push(data);
  const video=data.model.includes('omni');
  const part=video?{type:'video',mime_type:'video/mp4',data:samples.video}:
    {type:'image',mime_type:'image/png',data:samples.image};
  if(data.input.includes('broken'))part.data=Buffer.from('bad data').toString('base64');
  return Response.json({status:'completed',steps:[{type:'user_input',content:[{...part,data:'bad'}]},
    {type:'model_output',content:[part]}]});
}};

browserTest(async open=>open(async page=>{
  samples=await page.evaluate(async()=>{
    const canvas=document.createElement('canvas');
    canvas.width=160;canvas.height=90;
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='orange';ctx.fillRect(0,0,160,90);
    const image=canvas.toDataURL().split(',')[1];
    const stream=canvas.captureStream(15),chunks=[];
    const recorder=new MediaRecorder(stream,{mimeType:'video/mp4'});
    recorder.ondataavailable=e=>chunks.push(e.data);
    const done=new Promise(resolve=>{recorder.onstop=resolve;});
    recorder.start();
    for(let i=0;i<10;i++){
      ctx.fillStyle='royalblue';ctx.fillRect(10*i,10,10,40);
      await new Promise(resolve=>setTimeout(resolve,80));
    }
    recorder.stop();
    await done;
    stream.getTracks().forEach(t=>t.stop());
    const bytes=new Uint8Array(await new Blob(chunks).arrayBuffer());
    return {image,video:btoa(Array.from(bytes,b=>String.fromCharCode(b)).join(''))};
  });
  const blocked=await page.evaluate(()=>fetch('/api/assistant/media',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({kind:'image',prompt:'unreviewed'})}).then(r=>r.status));
  assert.equal(blocked,400);
  for(const voice of [false,true]){
    for(const [kind,brief] of [['image','Create a photorealistic image of a cabin'],['video','Make a cinematic video of a waterfall']]){
      const before=calls.length;
      const task=turn(page,brief,voice);
      const approve=page.locator('.scout-approve:visible').filter({hasText:'Generate '+kind});
      await approve.waitFor();
      assert.equal(calls.length,before);
      await approve.click();
      assert.match(await task,new RegExp('Here’s your '+kind));
      assert.equal(calls.length,before+1);
      assert(calls.at(-1).input.startsWith(brief));
      const [download]=await Promise.all([page.waitForEvent('download'),page.locator('.scout-file-download').last().click()]);
      assert.match(download.suggestedFilename(),kind==='image'?/\.png$/:/\.mp4$/);
    }
    const cancel=turn(page,'Create a realistic image of the sky',voice);
    await page.locator('.scout-review-actions:visible').getByText('Cancel',{exact:true}).click();
    await cancel;
  }
  assert.equal(calls.length,4);
  const bad=await page.evaluate(()=>fetch('/api/assistant/media',{method:'POST',
    headers:{'Content-Type':'application/json','X-Scout-Media':'reviewed'},
    body:JSON.stringify({kind:'image',prompt:'broken'})}).then(r=>r.status));
  assert.equal(bad,502);
  console.log('PASS text and voice image/video approvals, decode, download, cancellation and malformed media');
}),settings).catch(e=>{console.error(e);process.exitCode=1;});

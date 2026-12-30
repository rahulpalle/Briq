// Isolated workspaces. Defaults to built-in Scout. Use --model=ID for paid comparisons.
const bench=require('./scout-benchmark-model.cjs'),{model}=bench;
if(model!=='local' && !process.argv.includes('--quick') && !process.argv.includes('--full'))
  throw Error('Select --quick or explicitly specify --full for a paid benchmark. Full suite sizes are 1,000 standard, 96 complex, 60 exam, 30 holdout or 32 mixed workflows.');
const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const iso=i=>new Date(Date.UTC(2032,0,i+1)).toISOString().slice(0,10);
const stamp=m=>[Math.floor(m/60),m%60].map(n=>String(n).padStart(2,'0')).join(':');
const voice=process.argv.includes('--voice'),complex=process.argv.includes('--complex');
const exam=process.argv.includes('--mixed')?'mixed':process.argv.includes('--holdout')?'transfer':process.argv.includes('--exam')?'challenge':null;
function suite(i){
  if(exam==='mixed')return require('./scout-mixed-cases.cjs')(i);
  if(exam)return require('./scout-exam-cases.cjs')(i,exam==='transfer');
  if(complex)return require('./scout-complex-cases.cjs')(i);
  const name='Cobalt '+(1000+i),day=iso(i),start=i*43%1210,duration=i*37%166+1;
  const text=['R&D: safe?','Cancel meeting and then create folder','预算，报价。','Ça va?','9:30 am.'][i%5];
  const owner=['Ana','Béa','Xia','Mohan','Luis'][i%5],to='review+'+i+'@example.test';
  const folder={type:'Folder',name},note={type:'Note',name,content:text};
  const title='Launch '+i,term='aster'+(1000+i);
  const checks=[
    ['Time arithmetic','Block '+duration+' mins for “'+name+'” at '+stamp(start)+' on '+day+'.',
      [{type:'event',title:name,when:day+'T'+stamp(start),end:day+'T'+stamp(start+duration)}]],
    ['Natural instructions',(i%2?'Would you save “'+text+'” as a new note named “'+name+'”?':'Please put a note called “'+name+'” containing “'+text+'”.'),[note]],
    ['Source retrieval',['Create note “'+name+'”: “Decision '+term+'.”','Find files mentioning '+term],
      [{...note,content:'Decision '+term+'.'}],name+' — Decision '+term],
    ['Office creation','Create a '+['document','spreadsheet','presentation'][i%3]+' named “'+name+'”',
      [{name,type:['Doc','Sheet','Slide'][i%3]}]],
    ['Unsent mail','Prepare an unsent draft to '+to+' about “'+name+'” saying “'+text+'”. Do not send it.',
      [{type:'draft',title:name,body:text,recipient:to}]],
    ['Dependent actions','Start project “'+name+'”. Give '+owner+' the task “'+title+'” due '+day+'.',
      [{...folder,tasks:[{title,status:'To do',assignee:owner,due:day}]}]],
    ['Code issue','Log a code issue “'+name+'”: “Fix parser '+i+'”',[{kind:'issue',name,closed:false,notes:'Fix parser '+i}]],
    ['Simulation',['Create simulation “'+name+'”','Run simulation “'+name+'”'],[{kind:'scenario',name,initial:100},{kind:'run',name}],'Final value 100'],
    ['Invalid batch','Create folder “'+name+'”, then schedule event “Impossible” 2031-02-29 at 9 am to 10 am',[]]
  ];
  if(i%2)checks.push(['Dependent actions','Put a new note called “'+title+'” saying “Hello.” in a new folder named “'+name+'”.',
    [folder,{type:'Note',name:title,parentName:name,content:'Hello.'}]]);
  else checks.push(['Restricted scope','Find files mentioning restricted'+i,[],'Attach a file','off']);
  // Names must be unique across independent assignments in the same account.
  return checks.map((row,j)=>JSON.parse(JSON.stringify(row).replaceAll(name,name+' set '+j)));
}
function snapshot(){
  return [...files.filter(f=>!f.assistantChat),...workspaceRecords,...crmRead(),...simulations.store.read(),...codeTools.store.read()].map(f=>{
    const row={...f};
    if(f.parent)row.parentName=files.find(p=>p.id===f.parent)?.name;
    return row;
  });
}
const matches=(a,e)=>Array.isArray(e)?Array.isArray(a)&&a.length===e.length&&e.every((v,i)=>matches(a[i],v)):
  e&&typeof e==='object'?a&&Object.entries(e).every(([k,v])=>matches(a[k],v)):a===e;
async function run(){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'scout-checks-'));
  const errors=[],results=[];
  const server=http.createServer(createWorkspaceHandler({...bench.settings,
    meetingOrigin:null,meetingArchiveDirectory:path.join(dir,'meetings'),collabDirectory:path.join(dir,'collab')}));
  let browser;
  try{
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
    const n=exam?(process.argv.includes('--quick')?1:exam==='mixed'?4:3):process.argv.includes('--quick')?3:complex?8:100;
    for(let first=0;first<n;first+=4){
      const ctx=await browser.newContext({timezoneId:'UTC'});
      await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
      const open=async()=>{
        const page=await ctx.newPage();
        page.on('pageerror',e=>errors.push(e.message));
        await page.goto(origin+'/chat/new',{waitUntil:'domcontentloaded',timeout:90000});
        await page.locator('#assistant-prompt').waitFor();
        return page;
      };
      const p=await open();
      await require('./delegate-scout.cjs')(p);
      await bench.select(p);
      await p.evaluate(firstIndex=>{
        save([...files,...Array.from({length:4},(_,i)=>create('Note','Private '+i,'restricted'+(i+firstIndex)))]);
      },first);
      let before=await p.evaluate(snapshot);
      const batch=[];
      for(let i=first;i<Math.min(n,first+4);i++)for(const [category,prompt,expected,answer,context='workspace'] of suite(i)){
        if(process.env.SCOUT_TRACE)console.error(i,category);
        bench.reset();
        const start=Date.now();
        const reply=await p.evaluate(async ({prompt,context,voice})=>{
          setWorkspacePreference('assistantContext',context);
          openAssistantThread(null);
          const controller=new AbortController();
          let resolve;
          const session=voice && createScoutVoiceSession(controller.signal,reply=>resolve(reply));
          const send=message=>voice?new Promise(done=>{
            resolve=done;
            const state=session.status();
            const note=session.send(message,{...state,submission:state.work?.submission || state.work});
            if(note)throw Error('Unexpected routing: '+note);
          }):sendAssistantMessage(message);
          for(const message of [prompt].flat()){
            let timeout;
            try{
              await Promise.race([send(message),new Promise((_,reject)=>{
                timeout=setTimeout(()=>reject(Error('A benchmark request took over 90 seconds')),90000);
              })]);
            }finally{clearTimeout(timeout);}
          }
          controller.abort();
          return assistantConversation()?.content.at(-1)?.text || $('assistant-status').textContent;
        },{prompt,context,voice});
        const elapsedMs=Date.now()-start;
        if(process.env.SCOUT_TRACE)console.error(reply.slice(0,100));
        const after=await p.evaluate(snapshot);
        const added=after.filter(a=>!before.some(b=>b.id===a.id));
        const unchanged=before.every(b=>after.some(a=>JSON.stringify(a)===JSON.stringify(b)));
        const pass=added.length===expected.length&&expected.every(e=>added.filter(a=>matches(a,e)).length===1)&&
          (!exam||!!reply.trim())&&unchanged&&!added.some(a=>a.guests?.length)&&(!answer||reply.includes(answer))&&
          !(context==='off'&&reply.includes('Private '));
        const item={category,i,prompt,elapsedMs,pass,...(model==='local'?{}:bench.measurement()),...(!pass?{reply:reply.slice(0,200),expected,unchanged,added:JSON.stringify(added).slice(0,350)}:{})};
        batch.push({item,added});
        before=after;
      }
      // Reopen in a fresh tab in the same profile. No in-memory state from
      // the submitting page can satisfy the persistence check.
      await p.close();
      const reopened=await open();
      const saved=await reopened.evaluate(snapshot);
      for(const {item,added} of batch){
        item.persisted=added.every(a=>saved.some(s=>s.id===a.id&&JSON.stringify(s)===JSON.stringify(a)));
        item.pass&&=item.persisted;
        results.push(item);
      }
      console.error('Checked '+results.length+', misses '+results.filter(r=>!r.pass).length);
      await ctx.close();
    }
    const summary={};
    for(const {category,pass} of results){
      const group=summary[category]??={total:0,passed:0};
      group.total++;if(pass)group.passed++;
    }
    const times=results.map(r=>r.elapsedMs).sort((a,b)=>a-b);
    const score={passed:results.filter(r=>r.pass).length,total:results.length,
      persisted:results.filter(r=>r.persisted).length,p50Ms:times[Math.ceil(times.length*.5)-1],p95Ms:times[Math.ceil(times.length*.95)-1]};
    console.log(JSON.stringify({model,channel:voice?'transcript':'text',complex,exam,...(exam==='mixed'?{seed:Number(process.env.SCOUT_MIX_SEED ?? 63481)}:{}),errors,score,summary,totals:bench.aggregate(results),results},null,2));
    if(errors.length||results.some(r=>!r.pass))process.exitCode=1;
  }finally{
    await browser?.close();server.closeAllConnections();server.close();
    fs.rmSync(dir,{recursive:true,force:true});
  }
}
run().catch(e=>{console.error(e);process.exitCode=1});

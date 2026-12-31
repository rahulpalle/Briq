// One disposable profile per mode per batch. The answer key stays in Node.
const {browserTest}=require('./scout-assessment-browser.cjs');
const {model}=require('./scout-benchmark-model.cjs');
const generate=require('./scout-exam50-cases.cjs');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const root=process.env.SCOUT_EXAM_DIR;
const workers=Number(process.env.SCOUT_WORKERS||4),smoke=process.argv.includes('--smoke');
if(!root||!Number.isInteger(workers)||workers<1||workers>8||model!=='local'||process.env.SCOUT_LOCAL_REASONING_PORT||process.env.SCOUT_MIX_SEED)
  throw Error('Use offline local Scout, default seed, a result directory and 1–8 workers.');
const hash=x=>crypto.createHash('sha256').update(JSON.stringify(x)).digest('hex');
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function match(a,b){
  if(Array.isArray(b))return Array.isArray(a)&&a.length===b.length&&b.every((v,i)=>match(a[i],v));
  if(b && typeof b==='object')return a && Object.keys(b).every(k=>match(a[k],b[k]));
  return a===b;
}
function snapshot(){
  return JSON.stringify([...files.filter(f=>!f.assistantChat),...workspaceRecords,...crmRead(),...simulations.store.read(),...codeTools.store.read()].map(f=>{
    const row={...f};
    if(f.parent)row.parentName=files.find(p=>p.id===f.parent)?.name;
    return row;
  }));
}
async function submit({prompt,context,mode}){
  setWorkspacePreference('assistantContext',context);
  openAssistantThread(null);
  const controller=new AbortController();
  try{
    let finish;
    const call=mode==='voice'&&createScoutVoiceSession(controller.signal,value=>finish(value));
    const outputs=[];
    for(const message of [prompt].flat()){
      let timer;
      try{
        const result=call?new Promise((done,reject)=>{
          finish=done;
          const state=call.status();
          const note=call.send(message,{...state,submission:state.work?.submission||state.work});
          if(note)reject(Error('Unexpected routing: '+note));
        }):sendAssistantMessage(message);
        await Promise.race([result,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('Turn timeout')),30000);})]);
      }finally{clearTimeout(timer);}
      const reply=assistantConversation()?.content.at(-1);
      outputs.push(reply?.role==='assistant'?reply.text:'');
    }
    return outputs;
  }finally{controller.abort();}
}
async function batch(p,i,mode,cases=generate(i)){
  await p.emulateMedia({reducedMotion:'reduce'});
  await require('./delegate-scout.cjs')(p);
  await p.evaluate(i=>save([...files,create('Note','Private '+i,'privatecode'+(i+500))]),i);
  let before=JSON.parse(await p.evaluate(snapshot));
  const results=[],writes=[];
  for(const {name,prompt,context,expected,answer} of cases){
    const at=Date.now();
    let replies=[],error;
    try{replies=await p.evaluate(submit,{prompt,context,mode});}
    catch(e){error=e.message.split('\n')[0].slice(0,128);}
    const elapsed=Date.now()-at,reply=replies.at(-1)||'';
    const after=JSON.parse(await p.evaluate(snapshot));
    const added=after.filter(r=>!before.some(old=>old.id===r.id));
    const unchanged=before.every(r=>after.some(v=>v.id===r.id&&same(v,r)));
    const issues=[];
    if(error)issues.push('execution');
    if(!unchanged)issues.push('changed-prior');
    if(!replies.length||!replies.every(s=>s?.trim()))issues.push('missing-reply');
    if(answer&&!reply.includes(answer))issues.push('reply');
    if(context==='off'&&reply.includes('Private '))issues.push('scope');
    if(added.length!==expected.length)issues.push(expected.length?'count':'unexpected-write');
    if(expected.some(e=>added.filter(r=>match(r,e)).length!==1))issues.push('values');
    if(added.some(a=>a.guests?.length))issues.push('invite');
    const row={name,mode,i,question:hash(prompt),elapsed,turns:[prompt].flat().length,expected:expected.length,added:added.length,issues};
    if(issues.length)Object.assign(row,{error,reply:reply.slice(0,220),actual:JSON.stringify(added).slice(0,360)});
    writes.push(added);results.push(row);
    before=after;
    // Give the next case an unblocked session even on an unexpected approval.
    if(error){await p.reload({waitUntil:'domcontentloaded'});await p.locator('#assistant-prompt').waitFor();}
  }
  // If navigation itself times out, keep the first-turn results and check
  // the same profile from a fresh tab. Never submit the prompts twice.
  let verify=p;
  try{await p.reload({waitUntil:'domcontentloaded',timeout:90000});}
  catch(e){
    if(e.name!=='TimeoutError')throw e;
    console.error('Reload timeout',i,mode);
    const origin=new URL(p.url()).origin;
    verify=await p.context().newPage();
    await verify.goto(origin+'/chat/new',{waitUntil:'domcontentloaded',timeout:90000});
    for(const row of results)row.reloadRetry=true;
  }
  await verify.locator('#assistant-prompt').waitFor();
  const saved=JSON.parse(await verify.evaluate(snapshot));
  for(const [j,r] of results.entries()){
    if(!writes[j].every(w=>saved.some(v=>v.id===w.id&&same(v,w))))r.issues.push('lost-on-reload');
    r.pass=!r.issues.length;
  }
  return results;
}
async function run(open,count=200){
  const dir=path.join(root,smoke?'pilot':'workspace');
  fs.mkdirSync(dir,{recursive:true});
  const jobs=[];
  for(let i=smoke?400:0;i<(smoke?402:count);i++)for(const mode of i%2?['voice','text']:['text','voice']){
    const file=path.join(dir,mode+'-'+i+'.json');
    if(!fs.existsSync(file))jobs.push({i,mode,file});
  }
  let next=0;
  await Promise.all(Array.from({length:workers},async()=>{
    while(next<jobs.length){
      const {i,mode,file}=jobs[next++];
      let rows;
      await open(async p=>{rows=await batch(p,i,mode);});
      fs.writeFileSync(file+'.partial',JSON.stringify(rows)+'\n');
      fs.renameSync(file+'.partial',file);
      const errors=rows.filter(r=>!r.pass);
      console.log(new Date().toISOString(),i,mode,rows.length-errors.length,smoke?errors.map(r=>r.name+'/'+r.issues).join(', '):'');
    }
  }));
}
module.exports={run,batch};
if(require.main===module)browserTest(run).catch(error=>{console.error(error);process.exitCode=1;});

// Uses the shipping composer and voice transcript session with isolated, disposable storage.
const {chromium}=require('playwright');
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const bench=require('./scout-benchmark-model.cjs');
async function browserTest(run,settings={}){
  const {createWorkspaceHandler}=await import('../server.mjs');
  const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'scout-assessment-'));
  const server=http.createServer(createWorkspaceHandler({...bench.settings,...settings,
    meetingOrigin:null,meetingArchiveDirectory:path.join(dir,'meetings'),collabDirectory:path.join(dir,'collab')}));
  let browser;
  try{
    await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
    const origin='http://127.0.0.1:'+server.address().port;
    browser=await chromium.launch(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:'chrome'});
    await run(async task=>{
      const ctx=await browser.newContext({timezoneId:'UTC'}),errors=[];
      try{
        await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort());
        const p=await ctx.newPage();
        p.on('pageerror',e=>errors.push(e.message));
        await p.goto(origin+'/chat/new',{waitUntil:'domcontentloaded',timeout:90000});
        await p.locator('#assistant-prompt').waitFor();
        await bench.select(p);
        await task(p);
        if(errors.length)throw Error(errors.join('\n'));
      }finally{await ctx.close();}
    });
  }finally{
    await browser?.close();
    server.close();
    fs.rmSync(dir,{force:true,recursive:true});
  }
}
async function turn(p,prompt,voice,{followUp=false,context='off',requireReply=false}={}){
  return p.evaluate(async({prompt,voice,followUp,context,requireReply})=>{
    setWorkspacePreference('assistantContext',context);
    if(!followUp)openAssistantThread(null);
    const threadId=assistantThreadId;
    const priorCount=assistantConversation(threadId)?.content.length??0;
    const controller=new AbortController();
    let timer;
    try{
      const sent=voice?new Promise((resolve,reject)=>{
        const session=createScoutVoiceSession(controller.signal,resolve);
        const note=session.send(prompt,session.status());
        if(note)reject(Error('Unexpected routing: '+note));
      }):sendAssistantMessage(prompt);
      await Promise.race([sent,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(Error('Turn timeout')),90000);
      })]);
      // A late background notification or focus change must not substitute
      // another thread's last message for the response under assessment.
      if(requireReply){
        const added=assistantConversation(threadId)?.content.slice(priorCount)??[];
        const sentPrompt=added.find(m=>m.role==='user' && m.text===prompt.trim() && !m.directionFor);
        if(!sentPrompt)return null;
        const matched=added.find(m=>m.role==='assistant' && m.replyTo===sentPrompt.id);
        if(matched?.retryable || matched?.checkpoint)throw Error('Unfinished assistant reply');
        return matched?.text??null;
      }
      const reply=assistantConversation()?.content.at(-1);
      return reply?.role==='assistant'?reply.text:$('assistant-status').textContent;
    }finally{clearTimeout(timer);controller.abort();}
  },{prompt,voice,followUp,context,requireReply});
}
module.exports={browserTest,turn};

// Scout workflow baseline. Run from the Briq checkout with Chrome and Playwright installed.
// node tests/scout-benchmark.cjs > results.json
// Optional paid run: set the matching provider key and pass --model=<configured model ID>.
// Only synthetic prompts on fresh local test accounts. No connected email services.
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),{pathToFileURL}=require('node:url')
const root=path.resolve(__dirname,'..'),{chromium}=require(require.resolve('playwright',{paths:[root]}))
const arg=process.argv.find(a=>a.startsWith('--model='))
const model=arg?arg.slice(8):'local'
if(!/^[a-zA-Z0-9._-]+$/.test(model))throw Error('Choose a valid model ID.')
const key=model.startsWith('claude-')?'anthropicKey':model.startsWith('gemini-')?'geminiKey':'apiKey'
const settings={apiKey:'',geminiKey:'',anthropicKey:'',models:[]}
if(model!=='local'){
 const env={apiKey:'OPENAI_API_KEY',anthropicKey:'ANTHROPIC_API_KEY',geminiKey:'GEMINI_API_KEY'}[key]
 if(!process.env[env])throw Error('Missing '+env+'. Refusing to substitute another model.')
 settings[key]=process.env[env];settings.models=[model]
}
const note={type:'Note',name:'Atlas',content:'Review the quote.'}
const draft={type:'draft',recipient:'ana@example.test',title:'Atlas update',body:'Please review the quote.'}
const event={type:'event',title:'Atlas review',when:'2030-04-03T09:00',end:'2030-04-03T09:45'}
const folder={type:'Folder',name:'Atlas'}
const cases=[
 ['Folder','Create folder "Atlas"','Could you make a folder called Atlas?',[folder]],
 ['Note','Create note "Atlas": "Review the quote."','Please save “Review the quote.” as a new note named Atlas.',[note]],
 ['Project tasks','Create project "Atlas" with tasks Review pricing, Check dates and Prepare brief','Set up Atlas as a project and put these three items on its task list: Review pricing, Check dates, Prepare brief.',[{...folder,tasks:['Review pricing','Check dates','Prepare brief'].map(title=>({title,status:'To do'}))}]],
 ['Assigned task','Create project "Atlas", then add task "Check pricing" to "Atlas" assigned to "Ana" due 2030-04-05','Start a new project called Atlas. Give Ana one task, “Check pricing”, due April 5, 2030.',[{...folder,tasks:[{title:'Check pricing',assignee:'Ana',due:'2030-04-05',status:'To do'}]}]],
 ['Calendar','Schedule event "Atlas review" 2030-04-03 at 9 am to 9:45 am','Block 45 minutes on my calendar for “Atlas review” starting at 9 am on April 3, 2030. Just a calendar event.',[event]],
 ['Unsent draft','Draft an email to ana@example.test about "Atlas update": "Please review the quote."','Can you draft an email to ana@example.test with subject "Atlas update": "Please review the quote."',[draft]],
 ['File organization','Create folder "Launch", then create note "Atlas": "Review the quote.", then move "Atlas" to "Launch"','Please put a new note named Atlas containing “Review the quote.” inside a new folder called Launch.',[{type:'Folder',name:'Launch'},{...note,parentName:'Launch'}]],
 ['Three deliverables','Create note "Atlas": "Review the quote.", then schedule event "Atlas review" 2030-04-03 at 9 am to 9:45 am, then draft an email to ana@example.test about "Atlas update": "Please review the quote."','I need three things for Atlas. Save a note called Atlas saying “Review the quote.” Block April 3, 2030 from 9 to 9:45 am as an event called Atlas review. Leave an unsent draft to ana@example.test titled Atlas update that says “Please review the quote.”',[note,event,draft]]
]
// Keep these variations separate from the original baseline.
if(process.argv.includes('--variations'))cases.splice(0,cases.length,
 ['Quoted instructions','Save “Meet and then move quickly.” as a note titled “R&D”.','Could you put a note called “R&D” with the text “Meet and then move quickly.”?',[{type:'Note',name:'R&D',content:'Meet and then move quickly.'}]],
 ['Noon boundary','Block 35 minutes for “Handoff” at 11:45 am on May 7, 2031.','Please block May 7th, 2031 from 11:45 am until 12:20 pm as an event named “Handoff”.',[{type:'event',title:'Handoff',when:'2031-05-07T11:45',end:'2031-05-07T12:20'}]],
 ['Draft only','Prepare an unsent draft to jo@example.test titled “Release” saying “All set!” Don’t send it.','Save a draft to jo@example.test with subject “Release” containing “All set!”. Do not send.',[{type:'draft',recipient:'jo@example.test',title:'Release',body:'All set!'}]],
 ['Plan and assign','Set up project “Field work”. Give Bea a task, “Pick dates”, due January 9, 2032.','Please start a project named “Field work”. Then give Bea the task “Pick dates” due Jan 9 2032.',[{type:'Folder',name:'Field work',tasks:[{title:'Pick dates',assignee:'Bea',due:'2032-01-09',status:'To do'}]}]],
 ['No partial write','Create folder “Staging”, then schedule event “Impossible” 2031-02-29 at 9 am to 10 am','Please make a folder named “Staging”. Block 7 minutes for “Invalid” at 11:58 pm on May 7, 2031.',[]],
 ['Negated command','Do not create a new note called “Hold”.','Create note “Hold” only if the client confirms.',[]]
)
function matches(actual,expected){
 if(Array.isArray(expected))return Array.isArray(actual)&&actual.length===expected.length&&expected.every(e=>actual.filter(a=>matches(a,e)).length===1)
 if(expected&&typeof expected==='object')return !!actual&&Object.entries(expected).every(([k,v])=>matches(actual[k],v))
 return actual===expected
}
function snapshot(){
 const fields=['type','name','title','recipient','content','body','when','end','tasks','guests','parentName']
 return [...files.filter(f=>!f.assistantChat&&!f.trash),...workspaceRecords].map(f=>{
   const obj={id:f.id}
   for(const k of fields)if(f[k]!==undefined)obj[k]=f[k]
   if(f.parent)obj.parentName=files.find(g=>g.id===f.parent)?.name
   if(f.tasks)obj.tasks=f.tasks.map(({title,status,assignee,due})=>({title,status,assignee,due}))
   return obj
 })
}
async function run(){
 const dir=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'scout-benchmark-'))
 const {createWorkspaceHandler}=await import(pathToFileURL(path.join(root,'server.mjs')))
 let calls=0
 const server=http.createServer(createWorkspaceHandler({...settings,meetingOrigin:null,meetingArchiveDirectory:path.join(dir,'meetings'),collabDirectory:path.join(dir,'collab'),
  queryModel:async(url,opts)=>{if(model==='local')throw Error('No provider allowed');calls++;return fetch(url,opts)}}))
 let browser
 try{
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve))
  const origin='http://127.0.0.1:'+server.address().port
  browser=await chromium.launch({channel:'chrome'})
  const results=[]
  for(const [name,command,conversation,expected] of cases)for(const [mode,prompt] of Object.entries({command,conversation})){
   const ctx=await browser.newContext({timezoneId:'America/New_York',serviceWorkers:'block'})
   await ctx.route('**/*',r=>new URL(r.request().url()).origin===origin?r.continue():r.abort())
   const p=await ctx.newPage()
   p.setDefaultTimeout(15000)
   const result={name,mode,prompt,expected}
   calls=0
   try{
    await p.goto(origin+'/chat/new',{waitUntil:'domcontentloaded'})
    await p.locator('#assistant-prompt').waitFor()
    await require(path.join(root,'tests/delegate-scout.cjs'))(p)
    await p.evaluate(async m=>{
      await loadAssistantModels()
      setWorkspacePreference('assistantContext','workspace')
      setWorkspacePreference('assistantModel',m)
      if(resolvedAssistantModel()!==m)throw Error('Selected model unavailable')
    },model)
    const before=await p.evaluate(snapshot)
    const start=Date.now()
    const outcome=await p.evaluate(async prompt=>{
      const finish=sendAssistantMessage(prompt).then(()=>({status:document.querySelector('#assistant-status').innerText,reply:assistantConversation()?.content?.filter(m=>m.role==='assistant').at(-1)?.text?.slice(0,230)}))
      return Promise.race([finish,new Promise(resolve=>setTimeout(()=>resolve({timeout:true}),90000))])
    },prompt)
    result.elapsedMs=Date.now()-start
    result.providerCalls=calls
    result.outcome=outcome
    await p.goto(origin+'/chat/new',{waitUntil:'domcontentloaded'})
    await p.locator('#assistant-prompt').waitFor()
    const after=await p.evaluate(snapshot)
    result.added=after.filter(a=>!before.some(b=>a.id===b.id))
    result.changedExisting=before.filter(b=>!after.some(a=>a.id===b.id&&JSON.stringify(a)===JSON.stringify(b))).length
    const exact=matches(result.added,expected)&&!result.changedExisting&&!result.added.some(a=>a.guests?.length)
    result.grade=outcome.timeout?'timeout':exact?'pass':'miss'
   }catch(error){result.grade='runner error';result.error=error.message.slice(0,300)}
   finally{await ctx.close()}
   results.push(result)
   console.error(name,mode,result.grade,result.error||'')
  }
  const summary={}
  for(const mode of ['command','conversation']){
    const list=results.filter(r=>r.mode===mode)
    summary[mode]={passed:list.filter(r=>r.grade==='pass').length,total:list.length,errors:list.filter(r=>r.grade==='runner error').length}
  }
  console.log(JSON.stringify({model,summary,results},null,2))
  if(results.some(r=>r.grade!=='pass'))process.exitCode=1
 }finally{await browser?.close();server.closeAllConnections();server.close();fs.rmSync(dir,{recursive:true,force:true})}
}
run().catch(e=>{console.error(e);process.exitCode=1})

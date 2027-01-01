// Production code paths against a local model. The worker never reads answer keys.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {digest}=require('../frontier/bank.cjs');
const {browserTest,turn}=require('../../../tests/scout-assessment-browser.cjs');
const {setTimeout:delay}=require('node:timers/promises');
async function run(dir,name,output=name,streams='chat,call,meeting',select=()=>true){
  const read=key=>JSON.parse(fs.readFileSync(path.join(dir,key+'.json'))).rows;
  const bank=read(name),modes=streams.split(',');
  const profile=process.env.SCOUT_LOCAL_PROFILE;
  // The candidate has one inference slot. Isolate its answers from baseline
  // grading and run one channel at a time against the same input manifest.
  if(profile==='qwen36-27b-q3'){
    assert.equal(output,name+'-27b','Choose a separate candidate log');
    assert.equal(modes.length,1,'Use one channel with the candidate');
  }else assert.equal(profile,'qwen35-9b-q6');
  assert(bank.length===new Set(bank.map(r=>r.id)).size);
  assert(modes.every(m=>['chat','call','meeting','spoken'].includes(m)));
  const {localMeetingAnswer}=await import('../../../server/meetings/scout-room.mjs');
  const {meetingCalculation}=await import('../../../server/meetings/meeting-ask.mjs');
  const {localReasoning}=await import('../../../server/scout/local-reasoning.mjs');
  const ask=localMeetingAnswer(localReasoning(process.env.SCOUT_LOCAL_REASONING_PORT,process.env.SCOUT_LOCAL_REASONING_KEY));
  assert(ask);
  // Stop on local service shutdown. A down server must not convert the rest
  // of the sample into near-instant failures. Keep the failed turn in the log.
  async function checkServer(){
    const port=process.env.SCOUT_LOCAL_REASONING_PORT;
    assert(/^\d{4,5}$/.test(port));
    const status=await fetch('http://127.0.0.1:'+port+'/health',{
      redirect:'error',signal:AbortSignal.timeout(10000)
    });
    if(!status.ok)throw Error('Local server unavailable. Resume the same log when healthy.');
    await status.body?.cancel();
  }
  const file=path.join(dir,output+'-answers.jsonl'),seen=new Map();
  if(fs.existsSync(file))for(const line of fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean)){
    const r=JSON.parse(line),key=r.mode+'/'+r.source;
    assert(r.profile===profile&&bank.some(t=>t.id===r.source)&&!seen.has(key));
    seen.set(key,r.input);
  }
  const audioPath=path.join(dir,name+'-clips.jsonl');
  async function spoken(i){
    for(let j=0;j<120;j++){
      const line=fs.existsSync(audioPath)&&fs.readFileSync(audioPath,'utf8').trim().split('\n')[i];
      if(line){
        const clip=JSON.parse(line);
        assert.equal(clip.i,i);assert.equal(clip.prompt,bank[i].question);
        return clip.transcript.trim()?bank[i].prefix+clip.transcript.trim():'';
      }
      await delay(1000);
    }
    throw Error('Waiting for offline audio. Resume after capture completes.');
  }
  await browserTest(async open=>{
    for(let offset=0;offset<bank.length;offset+=12){
      const batch=bank.slice(offset,offset+12).filter((row,j)=>select(row,offset+j));
      const pending=mode=>batch.some(row=>!seen.has(mode+'/'+row.id));
      if(!modes.some(pending))continue;
      await checkServer();
      const tasks=modes.map(async mode=>{
        const work=async page=>{
          for(let i=offset;i<Math.min(offset+12,bank.length);i++){
            const row=bank[i];assert.equal(row.id,digest(row.input));
            if(!select(row,i))continue;
            const input=mode==='spoken'?await spoken(i):row.input,key=mode+'/'+row.id;
            if(seen.has(key)){assert.equal(seen.get(key),digest(input));continue;}
            const start=Date.now();
            let reply='',error;
            try{
              if(!input.trim())error='empty capture';
              else if(mode==='meeting')reply=meetingCalculation(input)??await ask({question:input,spoken:true,signal:AbortSignal.timeout(70000)});
              else reply=await turn(page,input,mode!=='chat',{requireReply:true});
              if(!reply?.trim())error??='blank';
              if(reply==="I can't verify that answer. My response was cut short.")error='token-limit';
            }catch(e){error=e.name==='TimeoutError'?'timeout':'turn failed';}
            const record={mode,i:row.i,profile,source:row.id,input:digest(input),reply:reply||'',error,ms:Date.now()-start};
            fs.appendFileSync(file,JSON.stringify(record)+'\n',{mode:0o600});
            seen.set(key,record.input);
            if(seen.size%12===0)console.log('attempts',seen.size);
            if(error)await checkServer();
          }
        };
        if(!pending(mode))return;
        if(mode==='meeting')return work();
        return open(work);
      });
      await Promise.all(tasks);
    }
  });
  for(const row of bank.filter(select))for(const mode of modes)assert(seen.has(mode+'/'+row.id));
}
if(require.main===module)run(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});
module.exports={run};

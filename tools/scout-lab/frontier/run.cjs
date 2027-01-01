const fs=require('node:fs'),assert=require('node:assert/strict');
const {grade,digest}=require('./bank.cjs');
const {browserTest,turn}=require('../../../tests/scout-assessment-browser.cjs');
async function run(bank,output){
  const {rows}=JSON.parse(fs.readFileSync(bank,'utf8'));
  const sampleId=row=>row.source && row.missing!==undefined?row.source:row.id;
  assert(rows.length&&rows.every(r=>r.id===digest(r.input))&&new Set(rows.map(sampleId)).size===rows.length);
  const {localMeetingAnswer}=await import('../../../server/meetings/scout-room.mjs');
  const {meetingCalculation,meetingAnswerTimeoutMs}=await import('../../../server/meetings/meeting-ask.mjs');
  const {localReasoning}=await import('../../../server/scout/local-reasoning.mjs');
  const ask=localMeetingAnswer(localReasoning(process.env.SCOUT_LOCAL_REASONING_PORT,process.env.SCOUT_LOCAL_REASONING_KEY));
  assert(ask,'Launch with tools/scout-local.mjs');
  const seen=new Set(),modes=['chat','call-transcript','meeting'];
  if(fs.existsSync(output))for(const line of fs.readFileSync(output,'utf8').split('\n').filter(Boolean)){
    const r=JSON.parse(line),key=r.id+'/'+r.mode;
    const item=rows.find(t=>sampleId(t)===r.id);
    assert(item && item.i===r.i && modes.includes(r.mode) && !seen.has(key));
    assert.equal(r.inputHash??r.id,item.id,'Changed prompt during resume');
    assert.equal(r.profile,process.env.SCOUT_LOCAL_PROFILE,'Mixed local model profiles');
    seen.add(key);
  }
  async function attempt(item,mode,page){
    const {i,input,target}=item,id=sampleId(item);
    if(seen.has(id+'/'+mode))return;
    const start=Date.now();
    let reply='',error;
    try{
      if(!input?.trim())error='blank';
      else if(mode==='meeting'){
        reply=meetingCalculation(input)??await ask({question:input,spoken:true,signal:AbortSignal.timeout(meetingAnswerTimeoutMs)});
      }else reply=await turn(page,input,mode==='call-transcript',{requireReply:true});
      if(!reply?.trim())error='blank';
    }catch(e){
      // A crashed browser cannot grade subsequent turns. Stop and resume
      // from the last recorded turn, without dropping real model timeouts.
      if(page?.isClosed()||/Target .*closed|browser has been closed|[Pp]age crashed/i.test(e.message))throw e;
      error=e.name==='TimeoutError'?'timeout':'turn failed';
    }
    const pass=item.science!==undefined ? !error&&require('./science.cjs').gradeScience(reply,item.science)
      : item.manual?null:!error&&grade(reply,target);
    const record={i,id,inputHash:item.id,mode,pass,error,elapsed:Date.now()-start,answer:digest(reply||''),profile:process.env.SCOUT_LOCAL_PROFILE};
    fs.appendFileSync(output,JSON.stringify(record)+'\n',{mode:0o600});
    if(process.env.SCOUT_REVIEW_FILE)fs.appendFileSync(process.env.SCOUT_REVIEW_FILE,JSON.stringify({id,mode,reply})+'\n',{mode:0o600});
    console.log(i,mode,error??pass,record.elapsed);
  }
  await browserTest(async open=>{
    for(let start=0;start<rows.length;start+=10){
      if(process.env.SCOUT_SERIAL_MODES==='paired'){
        // Each turn starts a fresh thread. Keep the same question next to
        // itself to reuse the prompt prefix, never another mode's answer.
        await open(async p=>{
          for(const item of rows.slice(start,start+10)){
            for(const mode of modes)await attempt(item,mode,p);
          }
        });
        continue;
      }
      const evaluate=mode=>open(async p=>{
        for(const item of rows.slice(start,start+10))await attempt(item,mode,p);
      });
      // A single inference slot otherwise consumes the meeting deadline
      // while waiting for two unrelated requests from other modes.
      if(process.env.SCOUT_SERIAL_MODES==='1'){
        for(const mode of modes)await evaluate(mode);
      }else await Promise.all(modes.map(evaluate));
    }
  });
}
if(require.main===module)run(process.argv[2],process.argv[3]).catch(e=>{console.error(e);process.exitCode=1});
module.exports={run};

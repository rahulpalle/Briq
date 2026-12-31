// Matched browser transfer. Compare the first application response through
// both entry points with the meeting calculator on the same unmodified input.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {browserTest,turn}=require('../../../tests/scout-assessment-browser.cjs');
const {generate,hash}=require('./cases.cjs');
function sample(seed){
  const pool=generate(seed).filter(r=>r.kind==='question');
  const categories=[...new Set(pool.map(r=>r.category))];
  const previous=new Set(generate(271828).map(r=>r.id));
  const items=categories.flatMap((name,i)=>pool.filter(r=>r.category===name&&!previous.has(r.id))
    .sort((a,b)=>a.id.localeCompare(b.id)).slice(0,i<4?17:16));
  assert.equal(items.length,100);
  return items;
}
async function run(dest,seed){
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT);
  const items=sample(seed);
  const {meetingCalculation}=await import('../../../server/meetings/meeting-ask.mjs');
  const fd=fs.openSync(dest,'wx',0o600);
  function grade(item,mode,text,start,error){
    const answer=String(text??'').trim().replace(/ Fahrenheit$/,' °F');
    const pass=!error&&answer===item.expected;
    const record={mode,category:item.category,name:item.name,id:item.id,pass,elapsed:Date.now()-start,
      answer:hash(answer),issues:pass?[]:[error?'error':answer?'wrong':'blank']};
    fs.writeSync(fd,JSON.stringify(record)+'\n');
    if(!pass)console.log(mode,item.name,record.issues[0],answer.slice(0,90));
  }
  for(const item of items)grade(item,'meeting calculator',meetingCalculation(item.input),Date.now());
  try{
    await browserTest(async open=>{
      for(let i=0;i<items.length;i+=20)await open(async page=>{
        for(const item of items.slice(i,i+20))for(const mode of ['chat','call-transcript']){
          const start=Date.now();
          try{grade(item,mode,await turn(page,item.input,mode!=='chat',{requireReply:true}),start);}
          catch{grade(item,mode,null,start,true);}
        }
      });
    });
  }finally{fs.closeSync(fd);}
}
module.exports={sample,run};
if(require.main===module)run(process.argv[2],Number(process.argv[3])).catch(e=>{console.error(e);process.exitCode=1;});

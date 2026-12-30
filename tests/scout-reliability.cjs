// Local transfer checks. No provider or connector calls. Every case goes
// through sendAssistantMessage and the final-transcript voice session.
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=process.env.SCOUT_EXAM_DIR;
const day=86400000;
const iso=ms=>new Date(ms).toISOString().slice(0,10);
function cases(i){
  const y=1990+i;
  const date=Date.UTC(y,1,26), n=i%13+1;
  const month=i%12;
  const first=Date.UTC(y,month,1);
  const name=new Date(first).toLocaleString('en-US',{month:'long',timeZone:'UTC'});
  // Enumerate the actual Thursdays instead of repeating the app's modular arithmetic.
  const thursdays=Array.from({length:28},(_,d)=>first+d*day).filter(d=>new Date(d).getUTCDay()===4);
  const start=700+i,added=2*i+13,lost=5+i,sold=i%19+1;
  const a=i+3,b=i%17+1,c=4+(i%5);
  return [
    ['relative','The day before yesterday was '+iso(date)+'. What is the date '+n+' days from now?',iso(date+(2+n)*day)],
    ['weekday','Today is the fourth Thursday of '+name+' '+y+'. What is the date one week ago?',iso(thursdays[3]-7*day)],
    ['quarter','Today is the last day of the fourth quarter of '+y+'. What is the date tomorrow?',(y+1)+'-01-01'],
    ['stock','We had '+start+' bolts. We received '+added+' bolts, then sold '+sold+' and lost '+lost+' bolts. How many bolts are left?',start+added-sold-lost],
    ['count','I have '+a+' mice, '+b+' tables, '+c+' geese and two guitars. How many animals do I have?',a+c],
    ['rate','If '+a+' pencils cost $'+(a*c)+', how much would '+(i+1)+' pencils cost?',(i+1)*c],
    ['math','What is '+a+' plus '+b+' times '+c+' minus '+sold+'?',a+b*c-sold],
    ['logic','Evaluate ('+a+' > '+(2*b)+') and not ('+sold+' < '+c+')',a>2*b && sold>=c?'True':'False']
  ].map(([group,prompt,target])=>({group,i,prompt,target:String(target)}));
}
const transfer=process.argv.includes('--transfer');
const measures=process.argv.includes('--measures');
assert(!(transfer&&measures),'Choose one family per run');
const generate=measures?require('./scout-transfer-cases.cjs').measurements:transfer?require('./scout-transfer-cases.cjs'):cases;
const inputs=Array.from({length:measures?64:transfer?128:256},(_,i)=>generate(i)).flat();
assert.equal(new Set(inputs.map(s=>s.prompt)).size,inputs.length);
async function suite(open){
  const dest=path.join(root,measures?'measures.jsonl':transfer?'transfer.jsonl':'reliability.jsonl');
  fs.mkdirSync(root,{recursive:true});
  const expected=new Map(inputs.map(v=>[v.group+'/'+v.i,v]));
  const done=new Set();
  const totals={};
  const record=r=>{
    const key=r.group+'/'+r.i+'/'+r.mode;
    assert(!done.has(key));
    done.add(key);
    const row=totals[r.group]??={text:0,voice:0,failed:0};
    if(r.pass)row[r.mode]++;else row.failed++;
  };
  if(fs.existsSync(dest))for(const line of fs.readFileSync(dest,'utf8').trim().split('\n').filter(Boolean)){
    const r=JSON.parse(line);
    const current=expected.get(r.group+'/'+r.i);
    assert(current && current.i===r.i && ['text','voice'].includes(r.mode));
    assert.equal(current.prompt,r.prompt);assert.equal(current.target,r.target);
    assert.equal(r.pass,r.answer?.trim()===current.target);
    record(r);
  }
  const jobs=inputs.flatMap(s=>['text','voice'].map(mode=>({...s,mode}))).filter(r=>!done.has(r.group+'/'+r.i+'/'+r.mode));
  let index=0;
  await Promise.all(Array.from({length:3},async()=>{
    while(index<jobs.length)await open(async page=>{
      for(let k=0;k<32&&index<jobs.length;k++){
        const row=jobs[index++],start=Date.now();
        const answer=await turn(page,row.prompt,row.mode==='voice');
        const data={...row,answer,ms:Date.now()-start,pass:answer?.trim()===row.target};
        record(data);
        fs.appendFileSync(dest,JSON.stringify(data)+'\n');
        if(!(done.size%256))console.log(done.size,Object.values(totals).reduce((sum,row)=>sum+row.failed,0),'misses');
      }
    });
  }));
  console.table(totals);
  assert.equal(done.size,inputs.length*2);
  assert(Object.values(totals).every(row=>!row.failed));
}
module.exports={inputs};
if(require.main===module){
  if(process.argv.includes('--unit')){
    const tools=require('node:vm').runInNewContext(fs.readFileSync('src/features/scout/scout-utilities.js','utf8')+'\nscoutUtilities');
    const errors=inputs.filter(s=>tools.answer(s.prompt)!==s.target);
    console.log(inputs.length,errors.length,errors.slice(0,3));
    if(errors.length)process.exitCode=1;
  }else{
    if(!root||process.env.SCOUT_LOCAL_REASONING_PORT||require('./scout-benchmark-model.cjs').model!=='local')throw Error('Choose a directory and built-in Scout.');
    browserTest(suite).catch(e=>{console.error(e);process.exitCode=1;});
  }
}

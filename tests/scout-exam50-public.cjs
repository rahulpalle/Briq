// Score the returned answer only. Keep questions and gold answers outside the output.
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const {load,normalize}=require('./scout-public.cjs');
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
const root=process.env.SCOUT_EXAM_DIR;
const workers=Number(process.env.SCOUT_WORKERS||4);
if(!root||!Number.isInteger(workers)||workers<1||workers>8||require('./scout-benchmark-model.cjs').model!=='local')
  throw Error('Choose a results folder and 1–8 local workers.');
if(require.main===module&&!process.env.SCOUT_EXAM_PREFLIGHT&&(!process.env.SCOUT_LOCAL_REASONING_KEY||!process.env.SCOUT_LOCAL_REASONING_PORT))throw Error('Start local reasoning first.');
const names=['gsm8k','date_understanding','object_counting','multistep_arithmetic_two','word_sorting','boolean_expressions'];
const extra=require('./scout-exam50-sources.json');
names.push(...Object.keys(extra));
async function questions(name){
  if(!Object.hasOwn(extra,name))return load(name);
  const {urls,sha256}=extra[name],list=[];
  const cache=process.env.SCOUT_EXTRA_DATA||path.join(root,'data');
  fs.mkdirSync(cache,{recursive:true});
  for(const [i,url] of urls.entries()){
    const file=path.join(cache,name+'-'+i+'.json');
    if(!fs.existsSync(file)){
      const r=await fetch(url,{signal:AbortSignal.timeout(45000)});
      if(!r.ok)throw Error(name+' HTTP '+r.status);
      fs.writeFileSync(file,JSON.stringify(await r.json()));
    }
    const body=JSON.parse(fs.readFileSync(file));
    list.push(...(body.examples||body.rows.map(r=>r.row)));
  }
  const seen=new Set();
  const selected=list.filter(r=>name!=='mmlu-physics'||!seen.has(r.question)&&seen.add(r.question)).slice(0,200);
  if(hash(JSON.stringify(selected))!==sha256)throw Error('Dataset changed: '+name);
  const {format}=require('./scout-breadth.cjs');
  return selected.map((row,i)=>row.input?row:format(name,row,i));
}
const first=name=>name==='gsm8k'?200:Object.hasOwn(extra,name)?0:50;
async function suite(name,{outputRoot=root,count=200,source=questions,start=first(name),compareRequests=false,requireReply=false}={}){
  if(source===questions&&!names.includes(name))throw Error('Invalid task '+name);
  const items=(await source(name)).slice(start,start+count);
  if(items.length!==count || new Set(items.map(x=>x.input)).size!==count)throw Error('Expected '+count+' different items.');
  if(process.env.SCOUT_EXAM_PREFLIGHT)return console.log(name,items.length,Math.max(...items.map(x=>x.input.length)));
  const dest=path.join(outputRoot,name+'.jsonl');
  const existing=new Map();
  if(fs.existsSync(dest))for(const s of fs.readFileSync(dest,'utf8').trim().split('\n').filter(Boolean)){
    const r=JSON.parse(s);
    if(r.question!==hash(items[r.i-start].input)||existing.has(r.mode+r.i))throw Error('Mismatched resume');
    existing.set(r.mode+r.i,r);
  }
  const jobs=[];
  for(let i=start;i<start+count;i++)for(const mode of i%2?['text','voice']:['voice','text'])
    if(!existing.has(mode+i))jobs.push({i,mode});
  if(!jobs.length)return;
  let next=0;
  await browserTest(async open=>{
    await Promise.all(Array.from({length:workers},async()=>{
      while(next<jobs.length)await open(async p=>{
        const http=[],packets=[];
        // Optional parity check. Store body fingerprints only, never headers or raw inputs.
        if(compareRequests)p.on('request',r=>{
          if(r.method()==='POST' && new URL(r.url()).pathname==='/api/assistant/reason')
            packets.push(hash(r.postData()||''));
        });
        p.on('response',r=>{if(new URL(r.url()).pathname==='/api/assistant/reason')http.push(r.status());});
        for(let n=0;n<40 && next<jobs.length;n++){
          const {i,mode}=jobs[next++],{input,target}=items[i-start];
          const at=Date.now();
          let reply='',error;
          try{
            reply=await turn(p,input,mode==='voice',{requireReply});
            if(requireReply && (typeof reply!=='string'||!reply.trim())){
              error=reply===null?'missing-message':'empty-message';
              reply='';
            }
          }catch(e){error=e.name;}
          const statuses=http.splice(0);
          if(statuses.some(s=>s!==200))error='reason-http';
          const leading=requireReply && typeof reply==='string' && reply.trim().match(/^\(([A-Z])\)(?:\s|[.,:]|$)/i);
          const row={name,i,mode,question:hash(input),answer:hash(normalize(reply||'')),
            ...(leading?{leadingLabel:leading[1].toUpperCase()}:{}),
            ...(compareRequests?{requests:packets.splice(0)}:{}),
            ...(name==='cruxeval'?{literalAnswer:hash(String(reply??'').trim())}:{}),elapsed:Date.now()-at,
            pass:!error && normalize(reply)===normalize(target),statuses,error};
          fs.appendFileSync(dest,JSON.stringify(row)+'\n');
          existing.set(mode+i,row);
          if(existing.size%20===0)console.log(new Date().toISOString(),name,existing.size,'correct',[...existing.values()].filter(r=>r.pass).length,'errors',[...existing.values()].filter(r=>r.error).length);
          if(error && error!=='reason-http')break;
        }
      });
    }));
  });
}
module.exports={names,first,questions,suite};
if(require.main===module)(async()=>{
  fs.mkdirSync(root,{recursive:true});
  const selected=process.argv.slice(2);
  for(const name of selected.length?selected:names)await suite(name);
})().catch(e=>{console.error(e);process.exitCode=1;});

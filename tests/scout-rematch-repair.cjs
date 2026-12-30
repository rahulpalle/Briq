// Replay every changed route, including earlier successes. This is a
// separate diagnostic. Never merge its scores into the original ranking.
const {Readable}=require('node:stream'),{EventEmitter}=require('node:events');
const {readFileSync,existsSync}=require('node:fs'),path=require('node:path');
const {runInNewContext}=require('node:vm'),assert=require('node:assert/strict');
const {load,validate}=require('./scout-rematch.cjs');

function route(directory){
  const {answer}=runInNewContext(readFileSync(path.join(directory,'src/features/scout/scout-utilities.js'),'utf8')+'\nscoutUtilities');
  const {localReasoning}=require(path.join(directory,'server/scout/local-reasoning.mjs'));
  return async prompt=>{
    const direct=answer(prompt);
    if(direct!==undefined)return 'tool '+direct;
    let packet;
    const handler=localReasoning(20555,'fixture',async(url,request)=>{
      packet=request.body;
      return {ok:true,json:async()=>({choices:[{finish_reason:'stop',message:{content:'A'}}]})};
    },'qwen35-9b-q6');
    const req=Readable.from([Buffer.from(JSON.stringify({prompt}))]);
    req.method='POST';
    req.headers={'content-type':'application/json'};
    await handler(req,new EventEmitter(),()=>{});
    return packet;
  };
}
async function main(){
  const root=process.env.SCOUT_EXAM_DIR;
  const before=route(path.resolve(process.env.SCOUT_REFERENCE_APP));
  const after=route(process.cwd());
  const all=await load(process.env.SCOUT_PEER_BASE);
  const changed=[];
  for(const [index,{input}] of all.entries())
    if(await before(input)!==await after(input))changed.push(index);
  const items=changed.map(i=>all[i]);
  if(process.argv[2]==='--inspect')return console.log(changed);
  assert(items.length);
  const read=file=>readFileSync(path.join(root,file+'.jsonl'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
  if(process.argv[2]==='--run'){
    assert(process.env.SCOUT_LOCAL_REASONING_KEY&&process.env.SCOUT_LOCAL_REASONING_PORT);
    assert(!existsSync(path.join(root,'repair.jsonl')));
    await require('./scout-exam50-public.cjs').suite('repair',{start:0,count:items.length,
      source:async()=>items,compareRequests:true});
  }
  const old=read('rematch').filter(r=>changed.includes(r.i));
  const current=read('repair');
  const summary={indices:changed,perMode:items.length};
  for(const [name,rows] of [['before',old],['after',current]]){
    const seen=new Set();
    for(const r of rows){
      const i=name==='before'?changed.indexOf(r.i):r.i;
      assert.equal(r.name,name==='before'?'rematch':'repair');
      assert(Number.isInteger(i)&&i>=0&&i<items.length);
      validate(r,items[i]);
      assert(!seen.has(r.mode+i));seen.add(r.mode+i);
    }
    assert.equal(seen.size,2*items.length);
    summary[name]=Object.fromEntries(['text','voice'].map(mode=>{
      const turns=rows.filter(r=>r.mode===mode);
      return [mode,{correct:turns.filter(r=>r.pass).length,errors:turns.filter(r=>r.error).length}];
    }));
  }
  // Diagnose conflicts between user directions and exact grading. Verify
  // against the hash of the actual displayed reply. Never award partial credit.
  const {normalize}=require('./scout-public.cjs');
  const {hash}=require('./scout-exam80.cjs');
  summary.fullTablesWithMatchingChoice={text:0,voice:0};
  for(const row of current){
    if(row.pass||row.error||row.requests.length)continue;
    const {input,target}=items[row.i];
    if(!/\bcomplete truth table\b/i.test(input))continue;
    const tool=await after(input);
    if(!tool?.startsWith('tool '+target+' ') || !tool.includes('\n\n| '))continue;
    if(hash(normalize(tool.slice(5)))===row.answer)summary.fullTablesWithMatchingChoice[row.mode]++;
  }
  console.log(JSON.stringify(summary));
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});

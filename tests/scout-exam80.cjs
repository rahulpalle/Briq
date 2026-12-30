// Fixed 100-case comparison on the original 50 families plus 30 new ones.
// Keep the earlier exam and this one in separate result directories.
const fs=require('node:fs'),crypto=require('node:crypto'),path=require('node:path');
const assert=require('node:assert/strict');
const base=require('./scout-exam50-public.cjs'),sources=require('./scout-exam80-sources.json');
const {browserTest}=require('./scout-assessment-browser.cjs');
const {format}=require('./scout-breadth.cjs');
const root=process.env.SCOUT_EXAM_DIR, names=[...base.names,...Object.keys(sources)];
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const first=name=>Object.hasOwn(sources,name)?0:base.first(name);
async function questions(name){
  if(!Object.hasOwn(sources,name))return base.questions(name);
  const {url,more,sha256}=sources[name],rows=[],seen=new Set();
  for(const endpoint of [url,more].filter(Boolean)){
    const file=path.join(root,'data',name+(endpoint===more?'-more':'')+'.json');
    if(!fs.existsSync(file)){
      const response=await fetch(endpoint,{signal:AbortSignal.timeout(45000)});
      if(!response.ok)throw Error(name+' HTTP '+response.status);
      fs.mkdirSync(path.dirname(file),{recursive:true});
      fs.writeFileSync(file,JSON.stringify(await response.json()));
    }
    for(const {row} of JSON.parse(fs.readFileSync(file)).rows){
      if(more&&seen.has(row.question))continue;
      rows.push(row);seen.add(row.question);
      if(rows.length===100)break;
    }
  }
  assert.equal(hash(JSON.stringify(rows)),sha256,'Changed dataset '+name);
  return rows.map((r,i)=>format(name,r,i));
}
async function run(){
  const [kind,...selected]=process.argv.slice(2);
  fs.mkdirSync(root,{recursive:true});
  if(kind==='work')return browserTest(open=>require('./scout-exam50-work.cjs').run(open,100));
  if(kind==='practice'){
    const {run,settings}=require('./scout-exam80-practice.cjs');
    return browserTest(run,settings);
  }
  if(kind==='speech'){
    const {run,settings,fieldQuestion}=require('./scout-exam80-practice.cjs');
    const clips=await require('./scout-exam50-audio.cjs').transcribe(path.join(root,'field-audio.jsonl'),100,i=>[fieldQuestion(i).prompt]);
    return browserTest(open=>run(open,clips),settings);
  }
  if(kind!=='public')throw Error('Choose public, work, speech, or practice');
  if(!process.env.SCOUT_EXAM_PREFLIGHT&&(!process.env.SCOUT_LOCAL_REASONING_PORT||!process.env.SCOUT_LOCAL_REASONING_KEY))
    throw Error('Start local reasoning first');
  for(const name of selected.length?selected:names){
    assert(names.includes(name));
    await base.suite(name,{count:100,start:first(name),source:questions});
  }
}
module.exports={questions,first,names,hash};
if(require.main===module)run().catch(error=>{console.error(error);process.exitCode=2;});

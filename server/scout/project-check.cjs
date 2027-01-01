const {Worker}=require('node:worker_threads');
const {resolve}=require('node:path');

// Test contracts are supplied by the requester, never extracted from the
// answer. Only synchronous plain scripts with literal JSON examples qualify.
function contract(question){
  const cases=[];
  let entry;
  for(const raw of question.slice(0,16000).split('\n')){
    const match=raw.trim().match(/^(?:[-*] )?([a-zA-Z_$][\w$]{0,63})\((.{0,800})\)\s*(?:=>|→)\s*(.{1,800})$/);
    if(!match)continue;
    if(entry && match[1]!==entry || cases.length===12)return;
    try{
      const args=JSON.parse('['+match[2]+']'),expected=JSON.parse(match[3]);
      if(!safeLiteral([args,expected]))return;
      cases.push({args,expected});
      entry=match[1];
    }catch{return;}
  }
  if(entry)return {entry,cases};
}
function safeLiteral(value,depth=0){
  if(depth>7)return false;
  if(typeof value==='number')return Number.isFinite(value)&&Math.abs(value)<=Number.MAX_SAFE_INTEGER;
  if(typeof value==='string')return value.length<=400;
  return !value||typeof value!=='object'||Object.values(value).every(item=>safeLiteral(item,depth+1));
}

// The Vercel build places the bundled worker next to its CommonJS handler.
const workerPath=resolve(__dirname,'check-worker.cjs');
let active=0;
async function checkProject(text,spec,signal){
  const blocks=[...text.matchAll(/^\x60{3}(?:js|javascript)(?:[ \t]+[\w.-]+\.js)?[ \t]*\r?\n([\s\S]*?)^\x60{3}[ \t]*\r?$/gim)];
  if(!blocks.length||blocks.length>6)return;
  const source=blocks.map(m=>m[1]).join('\n;\n');
  if(source.length>24000||/^\s*(?:export|import)\b/m.test(source))return;
  signal?.throwIfAborted();
  if(active>=3)return {error:true};
  active++;
  let worker,timer,cancel;
  try{
    worker=new Worker(workerPath,{
      workerData:{source,...spec},execArgv:[],env:{},
      resourceLimits:{maxOldGenerationSizeMb:48,maxYoungGenerationSizeMb:8,stackSizeMb:3}
    });
    return await new Promise(done=>{
      cancel=()=>done({error:true});
      // Allow worker startup on a busy host. The guest still has its own 1s deadline.
      timer=setTimeout(cancel,8000);
      signal?.addEventListener('abort',cancel,{once:true});
      worker.once('message',done);
      worker.once('error',cancel);
      worker.once('exit',cancel);
    });
  }catch{return {error:true};}
  finally{
    clearTimeout(timer);
    if(cancel)signal?.removeEventListener('abort',cancel);
    if(worker)await worker.terminate();
    active--;
  }
}

module.exports={contract,checkProject};

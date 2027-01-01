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

// Link a narrow subset of ES modules in memory. Filenames are identifiers
// only. No import is ever resolved through the filesystem, npm or the web.
function assemble(blocks,entry){
  if(!blocks.some(([,file,source])=>/^\s*(?:export|import)\b/m.test(source)))
    return blocks.map(([,file,source])=>source).join('\n;\n');
  const files=new Map(),owners=[];
  for(const [,file,raw] of blocks){
    if(!file||files.has(file)||!/^[a-zA-Z0-9_-][\w.-]*\.js$/.test(file))return;
    const links=[],names=[];
    const source=raw.replace(/^[ \t]*import\s*\{([^{}\n]+)\}\s*from\s*(['"])\.\/([\w.-]+\.js)\2[ \t]*;?[ \t]*$/gm,(_,bindings,quote,from)=>{
      const pairs=bindings.split(',').map(value=>value.trim().match(/^([a-z_$][\w$]*)(?:\s+as\s+([a-z_$][\w$]*))?$/i));
      links.push({from,pairs});
      return '';
    }).replace(/^[ \t]*export[ \t]+((?:function|const|let|var|class)[ \t]+([a-z_$][\w$]*))/gim,(_,declaration,name)=>{
      names.push(name);
      return declaration;
    });
    if(/\b(?:import|export)\b/.test(source)||names.includes('__proto__'))return;
    if(names.includes(entry))owners.push(file);
    files.set(file,{source,names,links});
  }
  if(owners.length!==1)return;
  const output=[],done=new Map(),visiting=new Set();
  function visit(file){
    if(done.has(file))return true;
    if(visiting.has(file)||!files.has(file))return false;
    visiting.add(file);
    const {source,names,links}=files.get(file);
    const imports=[];
    for(const {from,pairs} of links){
      if(!visit(from))return false;
      for(const pair of pairs){
        if(!pair||!files.get(from).names.includes(pair[1]))return false;
        imports.push('const '+(pair[2]||pair[1])+'=__scoutMods['+done.get(from)+'].'+pair[1]+';');
      }
    }
    visiting.delete(file);
    done.set(file,output.length);
    output.push('__scoutMods.push((()=>{\n'+imports.join('\n')+'\n'+source+'\nreturn {'+names.join(',')+'};\n})());');
    return true;
  }
  if(!visit(owners[0])||done.size!==files.size||entry==='__scoutMods')return;
  return 'const __scoutMods=[];\n'+output.join('\n')+'\nconst '+entry+'=__scoutMods['+done.get(owners[0])+'].'+entry+';';
}

// The Vercel build places the bundled worker next to its CommonJS handler.
const workerPath=resolve(__dirname,'check-worker.cjs');
let active=0;
async function checkProject(text,spec,signal){
  const blocks=[...text.matchAll(/^\x60{3}(?:js|javascript)(?:[ \t]+([\w.-]+\.js))?[ \t]*\r?\n([\s\S]*?)^\x60{3}[ \t]*\r?$/gim)];
  if(!blocks.length||blocks.length>6)return;
  if(blocks.reduce((size,m)=>size+m[2].length,0)>24000)return;
  const source=assemble(blocks,spec.entry);
  if(!source||source.length>26000)return;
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

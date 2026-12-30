// Optional local reasoning profile for Scout. No downloads or provider requests.
// Set SCOUT_GGUF and LLAMA_SERVER. With no arguments, start the local app.
// A supplied Node entry point runs against the same private inference process.
import {spawn} from 'node:child_process';
import {createHash,randomBytes} from 'node:crypto';
import {createReadStream} from 'node:fs';
import {createServer} from 'node:net';
import {once} from 'node:events';
import {setTimeout as wait} from 'node:timers/promises';
import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const profile={
  model:'unsloth/Qwen3.5-9B-GGUF',revision:'3885219b6810b007914f3a7950a8d1b469d598a5',
  filename:'Qwen3.5-9B-Q6_K.gguf',sha256:'91898433cf5ce0a8f45516a4cc3e9343b6e01d052d01f684309098c66a326c59'
};
export function flags(file,port,head){
  return ['-m',resolve(file),'--host','127.0.0.1','--port',String(port),'--no-ui',
    ...(head?['--lora-scaled',resolve(head)+':0','--lora-init-without-apply']:[]),
    '--reasoning','off','-np','4','-c','16384','--kv-unified','--cache-ram','0',
    '-b','1024','-ub','512','-fa','on'];
}
async function main(){
  const file=process.env.SCOUT_GGUF;
  if(!file)throw Error('Set SCOUT_GGUF to '+profile.filename);
  const digest=createHash('sha256');
  for await(const chunk of createReadStream(file))digest.update(chunk);
  if(digest.digest('hex')!==profile.sha256)throw Error('Unexpected weights. Check the model filename and revision.');
  const head=process.env.SCOUT_CHOICE_GGUF;
  if(head){
    const checksum=createHash('sha256');
    for await(const chunk of createReadStream(head))checksum.update(chunk);
    if(checksum.digest('hex')!==process.env.SCOUT_CHOICE_SHA256)throw Error('Unexpected answer adapter checksum.');
  }
  const sock=createServer().listen(0,'127.0.0.1');
  await once(sock,'listening');
  const {port}=sock.address();
  sock.close();
  await once(sock,'close');
  const key=randomBytes(32).toString('hex');
  let stopping=false;
  const children=new Set();
  function start(command,args,env){
    const child=spawn(command,args,{env,stdio:'inherit'});
    children.add(child);
    child.done=new Promise(resolve=>{
      child.on('error',err=>{console.error(err.message);resolve(1)});
      child.on('exit',code=>resolve(code??1));
    }).finally(()=>children.delete(child));
    return child;
  }
  function stop(){
    stopping=true;
    for(const child of children)child.kill('SIGTERM');
  }
  process.once('SIGTERM',stop);
  process.once('SIGINT',stop);
  try{
    const model=start(process.env.LLAMA_SERVER||'llama-server',flags(file,port,head),{
      PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:process.env.TMPDIR,LLAMA_API_KEY:key
    });
    const base='http://127.0.0.1:'+port;
    let ready=false;
    for(let i=0;i<180 && !stopping && children.has(model);i++){
      const res=await fetch(base+'/health',{redirect:'error',signal:AbortSignal.timeout(1500)}).catch(()=>null);
      if(res?.ok){ready=true;break}
      await wait(500);
    }
    if(stopping)return;
    if(!ready || !children.has(model))throw Error('Local reasoning failed to start.');
    const auth=await fetch(base+'/v1/chat/completions',{method:'POST',body:'{}',redirect:'error',
      headers:{'Content-Type':'application/json'},signal:AbortSignal.timeout(5000)});
    if(auth.status!==401)throw Error('The model server did not require authentication.');
    if(head){
      const state=await fetch(base+'/lora-adapters',{headers:{Authorization:'Bearer '+key},
        signal:AbortSignal.timeout(3000),redirect:'error'});
      const adapters=await state.json();
      if(!state.ok || !Array.isArray(adapters) || adapters.length!==1 ||
         adapters[0].id!==0 || adapters[0].scale!==0)throw Error('The answer adapter must start disabled.');
    }
    const args=process.argv.slice(2);
    const app=start(process.execPath,args.length?args:['server.mjs'],{
      ...process.env,SCOUT_LOCAL_REASONING_PORT:String(port),SCOUT_LOCAL_REASONING_KEY:key,
      SCOUT_LOCAL_PROFILE:'qwen35-9b-q6',SCOUT_CHOICE_ACTIVE:head?'1':'0'
    });
    process.exitCode=await Promise.race([app.done,model.done.then(()=>1)]);
  }finally{
    stop();
    const timer=setTimeout(()=>{for(const child of children)child.kill('SIGKILL')},5000);
    try{await Promise.all([...children].map(child=>child.done))}finally{clearTimeout(timer)}
  }
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  main().catch(err=>{console.error(err.message);process.exitCode=1});
}

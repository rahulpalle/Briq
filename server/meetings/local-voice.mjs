import {statSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function wave(rate,pcm){
  if(!Number.isInteger(rate)||rate<8000||rate>96000||pcm.length<100)return;
  const h=Buffer.alloc(44);
  h.write('RIFF');h.writeUInt32LE(36+pcm.length,4);h.write('WAVEfmt ',8);
  h.writeUInt32LE(16,16);h.writeUInt16LE(1,20);h.writeUInt16LE(1,22);
  h.writeUInt32LE(rate,24);h.writeUInt32LE(rate*2,28);h.writeUInt16LE(2,32);
  h.writeUInt16LE(16,34);h.write('data',36);h.writeUInt32LE(pcm.length,40);
  return Buffer.concat([h,pcm]);
}
let child,active,buffer='';
const queue=[];
function pump(){
  if(active)return;
  if(!queue.length)return;
  if(!child){
    const swift=fileURLToPath(new URL('voice.swift',import.meta.url));
    const executable=fileURLToPath(new URL('../../.synchronous-data/voice/meeting-voice',import.meta.url));
    const built=statSync(executable,{throwIfNoEntry:false})?.mtimeMs>=statSync(swift).mtimeMs;
    const worker=child=spawn(built?executable:'/usr/bin/swift',built?[]:[swift],{stdio:['pipe','pipe','ignore']});
    const fail=()=>{
      if(child!==worker)return;
      child=null;worker.kill();buffer='';active?.finish();
    };
    worker.on('error',fail);worker.on('exit',fail);worker.stdin.on('error',fail);
    worker.stdout.setEncoding('ascii');
    worker.stdout.on('data',data=>{
      if(child!==worker)return;
      buffer+=data;
      if(buffer.length>8000000)return fail();
      if(!buffer.endsWith('\n'))return;
      const [rate,pcm]=buffer.trim().split(' ');
      buffer='';
      active?.finish(wave(Number(rate),Buffer.from(pcm||'','base64')));
    });
  }
  active=queue.shift();
  const worker=child;
  const timer=setTimeout(()=>{worker.kill('SIGKILL')},active.warmup?45000:8000);
  const task=active;
  task.finish=value=>{
    clearTimeout(timer);
    active=null;
    task.resolve(value);
    pump();
  };
  child.stdin.write(task.text+'\n');
}
export async function synthesize(text,signal,warmup=false){
  if(process.platform!=='darwin'||signal?.aborted||queue.length>=6)return;
  return new Promise(resolve=>{
    const abort=()=>{
      clearTimeout(deadline);signal?.removeEventListener('abort',abort);
      const index=queue.indexOf(task);
      if(index>=0)queue.splice(index,1);
      resolve();
    };
    // Don't make the room wait for a cold or stalled worker. Fall back to browser speech.
    const deadline=warmup?null:setTimeout(abort,text.length>100?3500:1600);
    const task={warmup,text:text.replace(/\s+/g,' ').slice(0,550),resolve:value=>{
      clearTimeout(deadline);signal?.removeEventListener('abort',abort);
      resolve(value);
    }};
    signal?.addEventListener('abort',abort,{once:true});
    queue.push(task);pump();
  });
}
export function closeVoice(){

  for(const task of queue.splice(0))task.resolve();
  child?.kill();
}

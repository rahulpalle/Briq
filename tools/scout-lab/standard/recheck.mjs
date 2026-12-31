// Retain every first-pass failure. Score repeated and previously unseen facts separately.
import {localReasoning} from '../../../server/scout/local-reasoning.mjs';
import {localMeetingAnswer} from '../../../server/meetings/scout-room.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir=process.argv[2];
const read=file=>JSON.parse(fs.readFileSync(path.join(dir,file+'.json')));
const bank=read('facts'),prior=read('facts-summary'),extra=read('transfer-facts');
const queue=[...prior.filter(t=>t.result==='incomplete').map(t=>({i:t.i,set:'recovery',question:bank[t.i]})),
             ...extra.map(({i,question})=>({i,set:'transfer',question}))];
const hash=q=>createHash('sha256').update(q).digest('hex');
const log=path.join(dir,'recheck.jsonl');
assert.equal(process.env.SCOUT_LOCAL_PROFILE,'qwen35-9b-q6');
const ask=localMeetingAnswer(localReasoning(process.env.SCOUT_LOCAL_REASONING_PORT,process.env.SCOUT_LOCAL_REASONING_KEY));
const done=new Set();
if(fs.existsSync(log))for(const line of fs.readFileSync(log,'utf8').split('\n').filter(Boolean)){
  const t=JSON.parse(line);
  assert(queue.some(q=>q.i===t.i&&q.set===t.set&&t.hash===hash(q.question)));
  assert(!done.has(t.hash));done.add(t.hash);
}
let n=0;
async function worker(){
  while(n<queue.length){
    const {i,set,question}=queue[n++];
    const r={i,set,hash:hash(question)};
    if(done.has(r.hash))continue;
    try{
      r.text=await ask({question,signal:AbortSignal.timeout(75000)});
      if(!r.text)r.error='incomplete';
    }catch{r.error='failed';}
    fs.appendFileSync(log,JSON.stringify(r)+'\n',{mode:0o600});
  }
}
await Promise.all(Array.from({length:4},worker));

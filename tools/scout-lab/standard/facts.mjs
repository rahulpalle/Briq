// One blind inference per item using the shared local reasoning handler. No browser or live call.
import {localReasoning} from '../../../server/scout/local-reasoning.mjs';
import {localMeetingAnswer} from '../../../server/meetings/scout-room.mjs';
import {createHash} from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const dir=process.argv[2];
const raw=fs.readFileSync(path.join(dir,'facts.json'));
assert.equal(createHash('sha256').update(raw).digest('hex'),'6004fdd8c47aaeed6ea2adb4a83620f86c453a8fb624dd3ddb08bd562f9a9517');
const bank=JSON.parse(raw),log=path.join(dir,'responses.jsonl');
const done=new Set();
if(fs.existsSync(log))for(const row of fs.readFileSync(log,'utf8').trim().split('\n').filter(Boolean)){
  const r=JSON.parse(row);
  assert(!done.has(r.i)&&bank[r.i]&&r.profile===process.env.SCOUT_LOCAL_PROFILE);done.add(r.i);
}
assert.equal(process.env.SCOUT_LOCAL_PROFILE,'qwen35-9b-q6');
let i=0;
async function worker(){
  for(;;){
    const id=i++;
    if(id>=bank.length)return;
    if(done.has(id))continue;
    const r={i:id,profile:process.env.SCOUT_LOCAL_PROFILE};
    const limited=async(url,opts)=>{
      const body=JSON.parse(opts.body);
      assert.equal(new URL(url).hostname,'127.0.0.1');
      body.max_tokens=Math.min(body.max_tokens,40);
      return fetch(url,{...opts,body:JSON.stringify(body)});
    };
    const reason=localReasoning(process.env.SCOUT_LOCAL_REASONING_PORT,process.env.SCOUT_LOCAL_REASONING_KEY,limited);
    const ask=localMeetingAnswer(reason);
    try{
      r.text=await ask({question:bank[id],signal:AbortSignal.timeout(75000)});
      if(!r.text)r.error='incomplete';
    }catch{r.error='failed';}
    fs.appendFileSync(log,JSON.stringify(r)+'\n',{mode:0o600});
    done.add(id);
    if(done.size%10===0)console.log('Attempts',done.size);
  }
}
await Promise.all(Array.from({length:4},worker));

import {createMeetingService} from '../server/meetings/meeting-service.mjs';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir=await mkdtemp(join(tmpdir(),'meeting-plan-'));
const room=randomUUID(),secret=randomUUID();
const init=()=>createMeetingService({archiveDirectory:dir,meetingParticipant:{}});
let service=init();
const server=createServer((req,res)=>service(req,res,req.url));
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const origin='http://127.0.0.1:'+server.address().port;
const post=(path,data,owner=secret)=>fetch(origin+'/api/meetings/'+room+'/'+path,{method:data?'POST':'GET',headers:{origin,'content-type':'application/json','x-meeting-archive':owner},body:data?JSON.stringify(data):undefined});
try{
  assert.ok((await post('reserve',{secret})).ok);
  const plan='participant-plan';
  assert.equal((await post(plan,null,randomUUID())).status,403);
  assert.equal((await post(plan,{mode:'Participate'},randomUUID())).status,403);
  assert.equal((await post(plan,{mode:'unknown'})).status,400);
  for(const mode of ['On demand','Participate','Notes only','']){
    assert.ok((await post(plan,{mode})).ok);
    service=init();
    assert.equal((await (await post(plan)).json()).mode,mode);
  }
  console.log('PASS owner-only plans, invalid modes, restart, removal');
}finally{server.closeAllConnections();server.close();await rm(dir,{recursive:true,force:true});}

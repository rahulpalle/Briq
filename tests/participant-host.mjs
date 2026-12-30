import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
const dir=await mkdtemp(join(tmpdir(),'scout-host-'));
const proxy=randomUUID(),secret=randomUUID(),room=randomUUID();
const child=spawn(process.execPath,['meeting-server.mjs'],{env:{PATH:process.env.PATH,
  SYNCHRONOUS_MEETING_PROXY_SECRET:proxy,SYNCHRONOUS_MEETING_PORT:'0',SYNCHRONOUS_MEETING_ARCHIVE_DIR:dir},stdio:['ignore','pipe','inherit']});
try{
  const [output]=await once(child.stdout,'data',{signal:AbortSignal.timeout(15000)});
  const base='http://127.0.0.1:'+String(output).trim().split(':').at(-1);
  const get=path=>fetch(base+path);
  assert.equal((await (await get('/api/meeting-settings')).json()).participant,true);
  assert.match(await (await get('/call.html')).text(),/participant.js/);
  for(const asset of ['/participant.js','/participant.css'])assert.equal((await get(asset)).status,200);
  const post=(action,data,headers={})=>fetch(base+'/api/meetings/'+room+'/'+action,{method:'POST',
    headers:{'content-type':'application/json',...headers},body:JSON.stringify(data)});
  const auth={'x-synchronous-meeting-proxy':proxy,'x-meeting-archive':secret};
  assert.equal((await post('reserve',{secret},auth)).status,200);
  assert.equal((await post('participant-plan',{mode:'On demand'})).status,403);
  assert.equal((await post('participant-plan',{mode:'On demand'},auth)).status,200);
  assert.equal((await get('/api/meetings/'+room+'/participant')).status,403);
  console.log('PASS hosted meeting assets, capability, proxy and organizer-only invitation');
}finally{
  if(child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}
  await rm(dir,{recursive:true,force:true});
}

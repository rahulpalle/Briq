import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {createWorkspaceHandler} from '../server.mjs';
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
  for(const asset of ['/scout-stage.js','/participant.js','/participant.css','/scout-format.js','/scout-math.js','/scout-math.css','/vendor/math/load-renderer.js','/vendor/math/tex-svg-3.2.2.js'])assert.equal((await get(asset)).status,200);
  const post=(action,data,headers={})=>fetch(base+'/api/meetings/'+room+'/'+action,{method:'POST',
    headers:{'content-type':'application/json',...headers},body:JSON.stringify(data)});
  const auth={'x-synchronous-meeting-proxy':proxy,'x-meeting-archive':secret};
  assert.equal((await post('reserve',{secret},auth)).status,200);
  assert.equal((await post('participant-plan',{mode:'On demand'})).status,403);
  assert.equal((await post('participant-plan',{mode:'On demand'},auth)).status,200);
  assert.equal((await get('/api/meetings/'+room+'/participant')).status,403);
  console.log('PASS hosted meeting assets, capability, proxy and organizer-only invitation');
  const workspace=createServer(createWorkspaceHandler({meetingOrigin:base,meetingProxySecret:proxy,apiKey:'',models:[],
    anthropicKey:'',geminiKey:'',meetingArchiveDirectory:dir,collabDirectory:dir+'/collab'}));
  await new Promise(resolve=>workspace.listen(0,'127.0.0.1',resolve));
  try{
    const origin='http://127.0.0.1:'+workspace.address().port;
    assert.deepEqual(await (await fetch(origin+'/api/meeting-settings')).json(),{origin:base,participant:true});
    assert.equal((await fetch(origin+'/participant.js')).status,200);
    assert.equal((await fetch(origin+'/scout-stage.js')).status,200);
    assert.equal((await fetch(origin+'/api/meetings/'+room+'/participant-plan')).status,403);
    const path=origin+'/api/meetings/'+room+'/';
    const headers={'Content-Type':'application/json'};
    const send=async(action,data)=>{
      const result=await fetch(path+action,{method:'POST',headers,body:JSON.stringify(data)});
      assert.ok(result.ok,action+' '+result.status);
      return result.json();
    };
    const peer=await send('join',{name:'Host',hostKey:secret,start:true});
    assert.equal(peer.scoutControls,true);
    headers.Authorization='Bearer '+peer.token;headers['X-Participant']=peer.id;
    const {value:{id}}=await send('participant',{op:'invite'});
    await send('participant',{op:'ask',id,question:'show Home'});
    const events=await (await fetch(path+'events',{headers})).json();
    const review=events.find(e=>e.type==='scout-control');
    assert.equal(review.intent.kind,'views');
    assert.equal(review.actor,peer.id);
    assert.ok((await send('participant',{op:'approve',id,token:review.token})).approved);
    const content={kind:'dashboard',title:'Results',rows:[['A',4]],style:'bar',metric:'Count'};
    assert.ok((await send('participant',{op:'stage',id,action:'start',revision:0,content})).ok);
    const materials=await (await fetch(path+'materials',{headers})).json();
    assert.deepEqual(materials.participant.stage.rows,content.rows);
    assert.ok((await send('participant',{op:'stage',id,action:'stop',revision:1})).ok);
    assert.equal((await send('ask',{question:'What is 26 times 7?'})).answer,'182');
    await send('leave',{});
    console.log('PASS separate meeting service and workspace proxy from discovery through approval');
  }finally{workspace.closeAllConnections();workspace.close();}
}finally{
  if(child.exitCode===null){const stopped=once(child,'exit');child.kill();await stopped;}
  await rm(dir,{recursive:true,force:true});
}

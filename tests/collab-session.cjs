const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

(async()=>{
  const source=await readFile(join(__dirname,'../deploy/collab.mjs'),'utf8');
  assert.match(source,/async function blobWrite[\s\S]*allowOverwrite:true/);
  assert.match(source,/async function blobInsert[\s\S]*allowOverwrite:false/);
  assert.match(source,/BLOB_READ_WRITE_TOKEN/);
  assert.match(source,/withMessagesBlob/);
  const {createCollabApi}=await import('../deploy/collab.mjs');
  const {createFsCollabStore}=await import('../deploy/collab-fs.mjs');
  const directory=await mkdtemp(join(tmpdir(),'collab-session-'));
  const data=new Map();
  const store={
    clientUpload:false,
    async read(path){return data.has(path)?{value:structuredClone(data.get(path)),etag:'1'}:null;},
    async write(path,value){data.set(path,structuredClone(value));},
    async insert(path,value){
      if(data.has(path))return structuredClone(data.get(path));
      data.set(path,structuredClone(value));
      return value;
    },
    async meter(){},
    async list(prefix){
      const start=prefix.replace(/\/$/,'');
      const blobs=[...data.keys()].filter(key=>key===start || key.startsWith(start+'/')).map(pathname=>({pathname:'collab-v1/'+pathname}));
      return {blobs,hasMore:false};
    },
    async del(path){data.delete(path);},
    async head(){return null;},
    async putBytes(){},
    async getBytes(){return null;},
    async setTtl(){}
  };
  const api=createCollabApi(store,{local:false,cookie:'chat',secure:false});
  const user='550e8400-e29b-41d4-a716-446655440000';
  const server=createServer((req,res)=>{
    req.briqAccountId=user;
    req.briqAccountEmail='alex@example.com';
    req.briqAccountName='Alex';
    return api.handler(req,res);
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  async function session(){
    const response=await fetch(origin+'/api/collab?action=session&workspace=default');
    const body=await response.json();
    assert.equal(response.status,200,body.error || 'session failed');
    assert.equal(body.user,user);
    assert.equal(body.workspaces.some(item=>item.id==='default' && item.name==='Work'),true);
    return body;
  }
  try{
    await session();
    await session();
    const parallel=await Promise.all([session(),session(),session()]);
    assert.equal(parallel.length,3);
    const inbox=await fetch(origin+'/api/collab?action=inbox&workspace=default');
    const rooms=await inbox.json();
    assert.equal(inbox.status,200,rooms.error || 'inbox failed');
    assert.equal(rooms.rooms.some(room=>room.name==='general'),true);
    const channels=await fetch(origin+'/api/collab?action=channels&workspace=default');
    const listed=await channels.json();
    assert.equal(channels.status,200,listed.error || 'channels failed');
    assert.equal(listed.channels.some(channel=>channel.name==='general'),true);
    const bootstrap=await fetch(origin+'/api/collab?action=bootstrap&workspace=default');
    const packed=await bootstrap.json();
    assert.equal(bootstrap.status,200,packed.error || 'bootstrap failed');
    assert.equal(packed.user,user);
    assert.equal(packed.rooms.some(room=>room.name==='general'),true);

    const other='7c9e6679-7425-40de-944b-e07fc1f90ae7';
    data.set('workspace/default/members/'+other,{id:other,joined:Date.now()});
    async function getContactPresence(){
      const response=await fetch(origin+'/api/collab?action=directory&workspace=default');
      const result=await response.json();
      assert.equal(response.status,200,result.error);
      return result.members.find(member=>member.id===other)?.presence;
    }
    assert.equal(await getContactPresence(),'offline');
    data.set('presence/'+other,{user:other,state:'active',at:Date.now()});
    assert.equal(await getContactPresence(),'active');
    data.set('presence/'+other,{user:other,state:'dnd',at:Date.now()});
    assert.equal(await getContactPresence(),'dnd');
    data.set('presence/'+other,{user:other,state:'dnd',at:Date.now()-46000});
    assert.equal(await getContactPresence(),'offline');
    const presenceResponse=await fetch(origin+'/api/collab?action=presence&workspace=default',{
      method:'POST',headers:{'Content-Type':'application/json',Origin:origin},
      body:JSON.stringify({state:'dnd'})
    });
    assert.equal(presenceResponse.status,200);
    assert.equal(data.get('presence/'+user).state,'dnd');
    let recipient=false;
    const emailServer=createServer((req,res)=>{
      req.briqAccountId=recipient?other:user;
      req.briqAccountEmail=recipient?'sam@example.com':'alex@example.com';
      req.briqAccountName=recipient?'Sam':'Alex';
      req.resolveBriqEmail=async email=>{
        assert.equal(email,'sam@example.com');
        return other;
      };
      return api.handler(req,res);
    });
    await new Promise(resolve=>emailServer.listen(0,'127.0.0.1',resolve));
    const emailOrigin='http://127.0.0.1:'+emailServer.address().port;
    const created=await fetch(emailOrigin+'/api/collab?action=create&workspace=default',{
      method:'POST',
      headers:{'Content-Type':'application/json',Origin:emailOrigin},
      body:JSON.stringify({id:'11111111-1111-4111-8111-111111111111',kind:'direct',members:['sam@example.com']})
    });
    const room=await created.json();
    assert.equal(created.status,200,room.error || 'email conversation failed');
    assert.equal(room.members.includes(user) && room.members.includes(other),true);
    const conversationAction=(action,id,data)=>fetch(emailOrigin+'/api/collab?'+new URLSearchParams({action,room:id,workspace:'default'}),data===undefined?{}:{
      method:'POST',headers:{'Content-Type':'application/json',Origin:emailOrigin},body:JSON.stringify(data)
    });
    const contact=await (await conversationAction('conversation-contact',room.id)).json();
    assert.equal(contact.id,other);
    assert.equal(contact.blocked,false);
    assert.equal(Object.hasOwn(contact,'email'),false);
    const general=rooms.rooms.find(channel=>channel.name==='general');
    assert.equal((await conversationAction('conversation-block',general.id,{blocked:true})).status,400);
    assert.equal((await conversationAction('conversation-block',room.id,{blocked:true})).status,200);
    assert.equal((await (await conversationAction('conversation-contact',room.id)).json()).blocked,true);
    const message={id:'22222222-2222-4222-8222-222222222222',message:'Message after unblock'};
    assert.equal((await conversationAction('send',room.id,message)).status,403);
    assert.equal((await conversationAction('conversation-block',room.id,{blocked:false})).status,200);
    const checkSend=async id=>(await fetch(emailOrigin+'/api/collab?'+new URLSearchParams({
      action:'send-status',room:id,workspace:'default',requestId:message.id}))).json();
    assert.deepEqual(await checkSend(room.id),{ok:false});
    assert.equal((await conversationAction('send',room.id,message)).status,200);
    assert.deepEqual(await checkSend(room.id),{ok:true,id:user+'-'+message.id});
    assert.deepEqual(await checkSend(general.id),{ok:false});
    const latest=async()=> (await (await conversationAction('history',room.id)).json()).items.at(-1);
    const sent=await latest();
    assert.deepEqual(sent.receipt,{});
    recipient=true;
    assert.equal((await conversationAction('read',room.id,{at:sent.sent})).status,200);
    const restored=async()=> (await (await conversationAction('bootstrap',room.id)).json()).rooms.find(row=>row.id===room.id);
    const recovered=await restored();
    assert.equal(recovered.unread,0);
    assert.equal(recovered.deliveryId,sent.id);
    recipient=false;
    assert.deepEqual((await latest()).receipt,{},'a read cursor and a fetch are not a delivery');
    recipient=true;
    assert.equal((await conversationAction('message-ack',room.id,{messageId:sent.id})).status,200);
    assert.equal((await restored()).deliveryId,undefined);
    recipient=false;
    const delivered=(await latest()).receipt;
    assert.ok(delivered.deliveredAt>=sent.sent);
    assert.equal(delivered.readAt,undefined);
    console.log('PASS hosted UUID delivery recovery after a private read without a delivery acknowledgment');
    await new Promise(resolve=>emailServer.close(resolve));

    const legacy=new Map();
    const generalId=require('node:crypto').createHash('sha256').update('channel:general').digest('hex');
    legacy.set('rooms/'+generalId+'/head',{id:generalId,kind:'channel',visibility:'public',name:'general',topic:'Announcements and conversation',owner:'legacy',createdBy:'legacy',created:Date.now(),items:[],archive:null});
    const legacyStore={
      clientUpload:false,
      async read(path){return legacy.has(path)?{value:structuredClone(legacy.get(path)),etag:'1'}:null;},
      async write(path,value){legacy.set(path,structuredClone(value));},
      async insert(path,value){
        if(legacy.has(path))return structuredClone(legacy.get(path));
        legacy.set(path,structuredClone(value));
        return value;
      },
      async meter(){},
      async list(prefix){
        const start=prefix.replace(/\/$/,'');
        const blobs=[...legacy.keys()].filter(key=>key===start || key.startsWith(start+'/')).map(pathname=>({pathname:'collab-v1/'+pathname}));
        return {blobs,hasMore:false};
      },
      async del(path){legacy.delete(path);},
      async head(){return null;},
      async putBytes(){},
      async getBytes(){return null;},
      async setTtl(){}
    };
    const legacyApi=createCollabApi(legacyStore,{local:false,cookie:'chat',secure:false});
    const legacyServer=createServer((req,res)=>{
      req.briqAccountId=user;
      req.briqAccountEmail='alex@example.com';
      req.briqAccountName='Alex';
      return legacyApi.handler(req,res);
    });
    await new Promise(resolve=>legacyServer.listen(0,'127.0.0.1',resolve));
    const legacyOrigin='http://127.0.0.1:'+legacyServer.address().port;
    const legacySession=await fetch(legacyOrigin+'/api/collab?action=session&workspace=default');
    const legacyBody=await legacySession.json();
    assert.equal(legacySession.status,200,legacyBody.error || 'legacy general session failed');
    assert.equal(legacyBody.user,user);
    await new Promise(resolve=>legacyServer.close(resolve));

    const fsApi=createCollabApi(createFsCollabStore(directory),{local:false,cookie:'chat',secure:false});
    const fsServer=createServer((req,res)=>{
      req.briqAccountId=user;
      req.briqAccountEmail='alex@example.com';
      req.briqAccountName='Alex';
      return fsApi.handler(req,res);
    });
    await new Promise(resolve=>fsServer.listen(0,'127.0.0.1',resolve));
    const fsOrigin='http://127.0.0.1:'+fsServer.address().port;
    for(let i=0;i<2;i++){
      const response=await fetch(fsOrigin+'/api/collab?action=session&workspace=default');
      const body=await response.json();
      assert.equal(response.status,200,body.error || 'filesystem session failed');
    }
    await new Promise(resolve=>fsServer.close(resolve));
    console.log('PASS hosted Messages session can reload after profile and workspace writes');
  }finally{
    await new Promise(resolve=>server.close(resolve));
    await rm(directory,{recursive:true,force:true});
  }
})().catch(error=>{console.error(error);process.exitCode=1;});

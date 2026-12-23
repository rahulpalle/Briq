const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {mkdtemp,readFile,rm}=require('node:fs/promises');
const {tmpdir}=require('node:os');
const {join}=require('node:path');

(async()=>{
  const source=await readFile(join(__dirname,'../deploy/collab.mjs'),'utf8');
  assert.match(source,/async function blobWrite[\s\S]*allowOverwrite:true/);
  assert.match(source,/async function blobInsert[\s\S]*allowOverwrite:false/);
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

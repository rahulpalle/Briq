import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import test from 'node:test';

test('Hosted call media checks session, origin, review, prompt limits and provider outputs',async t=>{
  const env={SYNCHRONOUS_FILES_SUPABASE_URL:'https://store.example.test',
    SYNCHRONOUS_FILES_SUPABASE_SECRET:'fixture',SCOUT_MEDIA_GEMINI_KEY:'fixture-media'};
  for(const [key,value] of Object.entries(env)){
    const before=process.env[key];
    t.after(()=>{if(before===undefined)delete process.env[key];else process.env[key]=before;});
    process.env[key]=value;
  }
  let count=0;
  const bytes=Buffer.from('000000206674797069736f6d','hex');
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    const payload=JSON.parse(opts.body);
    if(String(url).startsWith('https://store.example.test/')){
      assert.equal(payload.operation,'meter');return Response.json({limited:false});
    }
    assert.equal(url,'https://generativelanguage.googleapis.com/v1beta/interactions');
    assert.equal(opts.headers['x-goog-api-key'],'fixture-media');
    assert.equal(payload.store,false);
    count++;
    const content=[{type:'video',mime_type:'video/mp4',data:bytes.toString('base64')}];
    return Response.json({status:'completed',steps:[{type:'model_output',content}]});
  });
  const {default:handler}=await import('../deploy/collab.mjs');
  const call=async({user='a',origin='https://briq.test',review='reviewed',body}={})=>{
    const req={briqAccountId:user,url:'/api/collab?space=files&action=scout-media'+(body?'':'-status'),
      method:body?'POST':'GET',headers:{host:'briq.test',origin,'content-type':'application/json','x-scout-media':review},body};
    const res=Object.assign(new EventEmitter(),{statusCode:200,setHeader(){},writeHead(status){this.statusCode=status;},
      end(data){this.value=Buffer.isBuffer(data)?data:JSON.parse(data);}});
    await handler(req,res);return res;
  };
  const body={kind:'video',prompt:'An original silent clip of a cloud.'};
  assert.equal((await call({user:null})).statusCode,401);
  assert.deepEqual((await call()).value,{available:true});
  assert.equal((await call({body,origin:'https://other.test'})).statusCode,403);
  assert.equal((await call({body,review:''})).statusCode,400);
  assert.equal((await call({body:{...body,prompt:'x'.repeat(1501)}})).statusCode,400);
  assert.equal(count,0);
  const result=await call({body});
  assert.equal(result.statusCode,200);assert.deepEqual(result.value,bytes);assert.equal(count,1);
});

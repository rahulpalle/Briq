const assert=require('node:assert/strict');
const {createServer}=require('node:http');
const {randomUUID}=require('node:crypto');

async function main(){
  const {createMeetingService}=await import('../server/meetings/meeting-service.mjs');
  const calls=[];
  const handle=createMeetingService({
    apiKey:'fixture-key',
    transcribeFetch:async(url,options)=>{
      calls.push({url,options});
      assert.equal(url,'https://api.openai.com/v1/chat/completions');
      const body=JSON.parse(options.body);
      assert.equal(body.model,'gpt-4.1-mini');
      assert.match(body.messages[1].content,/Ship the beta on Friday/);
      assert.equal(body.messages.at(-1).content,'What did we decide?');
      return Response.json({choices:[{message:{content:'You decided to ship the beta on Friday.'}}]});
    }
  });
  const server=createServer((req,res)=>handle(req,res,req.url.split('?')[0]));
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const origin='http://127.0.0.1:'+server.address().port;
  const room=randomUUID();
  const api=origin+'/api/meetings/'+room;
  try{
    assert.equal((await fetch(api+'/ask',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({question:'What did we decide?'})})).status,403);
    const join=await fetch(api+'/join',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'Host'})});
    assert.equal(join.status,201);
    const host=await join.json();
    const headers={Authorization:'Bearer '+host.token,'X-Participant':host.id,'Content-Type':'application/json'};
    const empty=await fetch(api+'/ask',{method:'POST',headers,body:JSON.stringify({question:'What did we decide?'})});
    assert.equal(empty.status,409);
    const selfContained=await fetch(api+'/ask',{method:'POST',headers,body:JSON.stringify({question:'What is 18% of 2400?'})});
    assert.deepEqual(await selfContained.json(),{answer:'432'});
    assert.equal(calls.length,0);
    await fetch(api+'/transcribing',{method:'POST',headers,body:JSON.stringify({enabled:true})});
    await fetch(api+'/state',{method:'POST',headers,body:JSON.stringify({audio:true})});
    const caption=await fetch(api+'/caption',{method:'POST',headers,body:JSON.stringify({text:'Ship the beta on Friday.'})});
    assert.equal(caption.status,200);
    const asked=await fetch(api+'/ask',{method:'POST',headers,body:JSON.stringify({question:'What did we decide?'})});
    assert.equal(asked.status,200);
    assert.deepEqual(await asked.json(),{answer:'You decided to ship the beta on Friday.'});
    assert.equal(calls.length,1);
    console.log('Meeting questions answered from the live transcript.');
  }finally{
    await new Promise(resolve=>server.close(resolve));
  }
}

main().catch(error=>{console.error(error);process.exit(1);});

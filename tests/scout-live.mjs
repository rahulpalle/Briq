import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {EventEmitter,once} from 'node:events';
import {Readable} from 'node:stream';
import WebSocket from 'ws';
import {attachTranscription,speakLocally} from '../server/scout/scout-stream.mjs';

test('only same-origin speech playback is accepted on the local HTTP route',async()=>{
  let calls=0;
  const post=(origin,body)=>speakLocally(Object.assign(Readable.from([Buffer.from(JSON.stringify(body))]),
    {method:'POST',headers:{host:'localhost:8200',origin,'content-type':'application/json'}}),
    (status,data)=>({status,data}),'fixture',async(url,options)=>{
      calls++;
      assert.equal(url,'https://api.openai.com/v1/audio/speech');
      assert.equal(JSON.parse(options.body).input,'Hello');
      return new Response('audio');
    });
  const own='http://localhost:8200';
  assert.equal((await post('https://other.test',{speak:'Hello'})).status,403);
  assert.equal((await post(own,{turns:['arbitrary prompt']})).status,400);
  assert.equal((await post(own,{speak:'Hello'})).status,200);
  assert.equal(calls,1);
});

test('realtime bridge accepts one final only after a matching commit and never forwards partial words',async t=>{
  const server=createServer();
  let mode;
  const packets=[];
  attachTranscription(server,'test-key',(url,opts)=>{
    assert.equal(url,'wss://api.openai.com/v1/realtime?intent=transcription');
    assert.equal(opts.headers.Authorization,'Bearer test-key');
    const upstream=new EventEmitter();
    const emit=data=>upstream.emit('message',JSON.stringify(data));
    upstream.terminate=()=>{};
    upstream.send=data=>{
      const e=JSON.parse(data);
      packets.push(e);
      if(e.type==='session.update'){
        assert.equal(e.session.type,'transcription');
        assert.equal(e.session.audio.input.turn_detection,null);
        if(mode==='bad handshake')e.session.type='realtime';
        emit({type:'session.updated',session:e.session});
      }else if(e.type==='input_audio_buffer.append'){
        assert.equal(Buffer.from(e.audio,'base64').length,4800);
        emit({type:'conversation.item.input_audio_transcription.delta',delta:'stop'});
      }else{
        assert.equal(e.type,'input_audio_buffer.commit');
        emit({type:'input_audio_buffer.committed',item_id:'ours'});
        emit({type:'conversation.item.input_audio_transcription.completed',item_id:mode==='wrong id'?'prior':'ours',transcript:'Please continue'});
      }
    };
    setImmediate(()=>upstream.emit('open'));
    return upstream;
  });
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(()=>server.close());
  const host='127.0.0.1:'+server.address().port;
  for(mode of ['success','wrong id','bad handshake','odd','other origin']){
    packets.length=0;
    const c=new WebSocket('ws://'+host+'/api/scout-live',{origin:mode==='other origin'?'https://example.org':'http://'+host});
    const replies=[];
    c.on('message',msg=>replies.push(JSON.parse(msg)));
    if(mode==='other origin'){
      await once(c,'error');
      assert.equal(packets.length,0);
      continue;
    }
    const closed=once(c,'close');
    await once(c,'open');
    c.send(Buffer.alloc(mode==='odd'?3201:3200));
    c.send('end');
    await closed;
    assert.deepEqual(replies,mode==='success'?[{text:'Please continue'}]:[]);
  }
});

test('live worklet sends short ordered frames and exactly one end even after a mid-turn pause',async()=>{
  const {readFileSync}=await import('node:fs');
  const {runInNewContext}=await import('node:vm');
  let capture;
  const events=[];
  runInNewContext(readFileSync('src/features/scout/voice-capture.js','utf8'),{
    sampleRate:16000,
    AudioWorkletProcessor:class{port={postMessage:e=>events.push(e)};},
    registerProcessor:(_,Ctor)=>capture=new Ctor()
  });
  const feed=(n,level)=>{for(let i=0;i<n;i++)capture.process([[new Float32Array(128).fill(level)]]);};
  const control=data=>capture.port.onmessage({data});
  control(true);control({live:true});
  feed(24,0);feed(40,.18);feed(75,0);
  assert.equal(events[0].type,'start');
  assert(events.some(e=>e.type==='chunk'));
  assert(!events.some(e=>e.type==='end'));
  feed(32,.2);feed(140,0);
  assert.equal(events.filter(e=>e.type==='end').length,1);
  // First frame includes pre-roll. Every subsequent packet covers at most 80 ms.
  assert(events.slice(2).every(e=>e.audio.length<=1280));
  const audio=events.slice(1).flatMap(e=>Array.from(e.audio));
  assert.equal(audio.filter(v=>v>0).length,72*128);
  const before=events.length;
  control(false);feed(30,.18);feed(140,0);
  assert.equal(events.length,before);
});

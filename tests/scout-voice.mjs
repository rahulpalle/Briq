import assert from 'node:assert/strict';
import {scoutVoice} from '../server/scout/scout-voice.mjs';
const pcm=Buffer.alloc(32000,1);
const transcript=await scoutVoice({audio:pcm.toString('base64')},'fixture',async(url,{body})=>{
  assert.ok(url.endsWith('/audio/transcriptions'));
  assert.ok(body.getAll('keywords[]').includes('Stripe'));
  assert.ok(!body.getAll('keywords[]').some(s=>/send|approve|confirm/i.test(s)));
  const data=Buffer.from(await body.get('file').arrayBuffer());
  assert.equal(data.toString('ascii',0,4),'RIFF');
  assert.equal(data.readUInt32LE(24),16000);
  assert.equal(data.readUInt32LE(40),pcm.length);
  assert.deepEqual(data.subarray(44),pcm);
  return Response.json({text:'Hello'});
});
assert.equal(transcript.text,'Hello');
const result=await scoutVoice({speak:'Hello'},'fixture',async(url,{body})=>{
  assert.ok(url.endsWith('/audio/speech'));
  assert.equal(JSON.parse(body).input,'Hello');
  return new Response('sample');
});
assert.equal(result.sound,Buffer.from('sample').toString('base64'));
for(const data of [{audio:'invalid!'},{audio:'a'.repeat(1200000)},{speak:' '},{speak:'a'.repeat(1201)},{}]){
  await assert.rejects(scoutVoice(data,'fixture'),{status:400});
}
console.log('Scout voice input validation and audio conversion passed.');

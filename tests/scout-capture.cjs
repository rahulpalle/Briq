const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(require.resolve('../src/features/scout/voice-capture.js'),'utf8');
function capture(playback){
  const events=[];
  let gate,frame=0;
  vm.runInNewContext(source,{sampleRate:16000,
    AudioWorkletProcessor:class{port={postMessage:({type})=>events.push(type)};},
    registerProcessor(_,Capture){gate=new Capture();}
  });
  gate.port.onmessage({data:true});
  gate.port.onmessage({data:{playback}});
  function tone(amplitude,blocks){
    for(let block=0;block<blocks;block++){
      const samples=Float32Array.from({length:128},()=>amplitude*Math.sin(2*Math.PI*200*(frame++)/16000));
      gate.process([[samples]]);
    }
  }
  // A motor at a constant speed plus a repeatable broadband component.
  let seed=214;
  function fan(amplitude,blocks){
    for(let i=0;i<blocks;i++){
      const samples=Float32Array.from({length:128},()=>{
        seed=(Math.imul(seed,1664525)+1013904223)>>>0;
        return amplitude*(Math.sin(2*Math.PI*165*frame++/16000)+1.2*(seed/4294967296-.5));
      });
      gate.process([[samples]]);
    }
  }
  return {tone,fan,events};
}
for(const playing of [false,true]){
  test('steady low hum followed by silence stays closed, playback '+playing,()=>{
    const {tone,events}=capture(playing);
    tone(.04,125);tone(0,140);
    assert.deepEqual(events,[]);
  });
  test('quiet interruption above a low floor is captured once, playback '+playing,()=>{
    const {tone,events}=capture(playing);
    tone(0,60);tone(.024,23);tone(0,140);
    assert.deepEqual(events,['start','end']);
  });
  test('steady broadband fan followed by speech, playback '+playing,()=>{
    const {tone,fan,events}=capture(playing);
    fan(.006,70);fan(.046,120);fan(.006,155);
    assert.deepEqual(events,[]);
    tone(.031,24);tone(0,150);
    assert.deepEqual(events,['start','end']);
  });
  test('a brief click does not interrupt, playback '+playing,()=>{
    const {tone,events}=capture(playing);
    tone(0,60);tone(.3,4);tone(0,140);
    assert.deepEqual(events,[]);
  });
}

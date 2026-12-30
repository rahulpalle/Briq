import {synthesize,closeVoice} from '../server/meetings/local-voice.mjs';
import assert from 'node:assert/strict';
import {performance} from 'node:perf_hooks';
if(process.platform!=='darwin'){
  console.log('Local macOS speech is unavailable here.');
  process.exit(0);
}
try{
  const sample=async text=>{
    const t=performance.now();
    const data=await synthesize(text,undefined,text==='Ready');
    const elapsed=Math.round(performance.now()-t);
    assert.equal(data?.toString('ascii',0,4),'RIFF');
    assert.equal(data.readUInt32LE(40),data.length-44);
    assert.ok(data.length>4200&&data.subarray(44).some(v=>v!==0));
    return elapsed;
  };
  console.log('Cold worker startup ms',await sample('Ready'));
  const turns=[];
  for(let i=0;i<12;i++)turns.push(await sample([
    'The team approved the new onboarding design.',
    'The next step is to prepare the launch brief by Thursday.',
    'Maya will prepare the final slide deck. The review is on Wednesday, with the launch planned for Friday.'
  ][i%3]));
  console.log('Warm synthesis ms',turns.join(', '));
  console.log('Long synthesis ms',await sample('The meeting is about a launch. '.repeat(12)));
  const controller=new AbortController();
  const dropped=synthesize('Please interrupt the rest of this response.',controller.signal);
  controller.abort();
  assert.equal(await dropped,undefined);
  console.log('First reply after cancellation ms',await sample('I stopped.'));
}finally{closeVoice();}

// Speech Commands v0.02, Pete Warden, CC BY 4.0. Replay PCM into Scout's
// actual capture processor. Use --words to test a local recognizer too.
const fs=require('node:fs'),crypto=require('node:crypto'),zlib=require('node:zlib'),vm=require('node:vm');
const path=process.env.SCOUT_SPEECH_DATA || require('node:path').join(require('node:os').tmpdir(),'bq-speech-test.tar.gz');
const revision=process.argv.find(v=>v.startsWith('--revision='))?.slice(11) ??
  (process.argv.includes('--baseline')?'9e32582':undefined);
if(revision!==undefined && !/^[0-9a-f]{7,40}$/i.test(revision))throw Error('Use a commit hash for --revision');
const source=revision
  ? require('node:child_process').execFileSync('git',['show',revision+':src/features/scout/voice-capture.js'],{encoding:'utf8'})
  : fs.readFileSync('src/features/scout/voice-capture.js','utf8');
const holdout=process.argv.includes('--holdout');
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
let Capture;
class AudioWorkletProcessor{
  constructor(){this.events=[];this.port={postMessage:m=>this.events.push(m)};}
}
vm.compileFunction(source,['AudioWorkletProcessor','sampleRate','registerProcessor'])(AudioWorkletProcessor,16000,(_,ctor)=>{Capture=ctor;});
const silence=new Float32Array(128);
const words=process.argv.includes('--words');
const stream=process.argv.includes('--stream-capture');
if(stream && (words || process.stdout.isTTY))throw Error('Pipe captures to the offline training process only.');
const clips=[];
const room=process.argv.includes('--room');
// Deterministic stress test. Simulate a running microphone with 0.5 s
// before the word and 1.25 s after it. Add fan hum and broadband noise
// without changing speech levels. This does not model echo cancellation.
function withRoomNoise(audio,id){
  let seed=parseInt(hash(id).slice(0,8),16);
  const out=new Float32Array(audio.length+28000);
  out.set(audio,8000);
  for(let i=0;i<out.length;i++){
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    const hiss=.009*(seed/4294967296-.5);
    const hum=.007*Math.sin(i*2*Math.PI*120/16000);
    out[i]=Math.max(-1,Math.min(1,out[i]+hiss+hum));
  }
  return out;
}
function detect(audio,playback){
  const capture=new Capture();
  capture.port.onmessage({data:true});
  capture.port.onmessage({data:{playback}});
  for(let i=0;i<audio.length;i+=128)capture.process([[audio.subarray(i,i+128)]]);
  if(!room)for(let i=0;i<130;i++)capture.process([[silence]]);
  return capture.events;
}
async function run(){
  const blob=fs.existsSync(path)?fs.readFileSync(path):Buffer.from(await (await fetch(
    'https://storage.googleapis.com/download.tensorflow.org/data/speech_commands_test_set_v0.02.tar.gz')).arrayBuffer());
  if(hash(blob)!=='cc2a00c1147c2254e9be3fa0f779d8c17421dc349b86366567a8edfa9acd51df')throw Error('Unexpected audio archive');
  if(!fs.existsSync(path))fs.writeFileSync(path,blob);
  const archive=zlib.gunzipSync(blob),rows={};
  // Fixed archive checksum, regular WAV entries only, no filesystem extraction.
  for(let i=0;i+512<=archive.length;){
    const name=archive.toString('ascii',i,i+100).split('\0')[0];
    if(!name)break;
    const size=parseInt(archive.toString('ascii',i+124,i+136),8);
    const wav=archive.subarray(i+512,i+512+size);
    i+=512+Math.ceil(size/512)*512;
    if(!name.endsWith('.wav'))continue;
    const label=name.split('/').at(-2),silent=label==='_silence_';
    const speaker=name.split('/').at(-1).split('_nohash_')[0];
    if((parseInt(hash(silent?name:speaker).slice(0,2),16)>=128)!==holdout)continue;
    if(wav.toString('ascii',0,4)!=='RIFF'||wav.readUInt32LE(24)!==16000||wav.readUInt16LE(22)!==1||
        wav.readUInt16LE(34)!==16||wav.readUInt16LE(20)!==1)throw Error('Expected PCM16 mono');
    let start=12;
    while(start+8<=size&&wav.toString('ascii',start,start+4)!=='data')start+=8+wav.readUInt32LE(start+4);
    const audio=new Float32Array(wav.readUInt32LE(start+4)/2);
    for(let j=0;j<audio.length;j++)audio[j]=wav.readInt16LE(start+8+2*j)/32768;
    const signal=room?withRoomNoise(audio,name):audio;
    for(const playback of [false,true]){
      const mode=playback?'playback':'listening';
      const group=rows[mode]??={};
      const row=group[label]??={total:0,passed:0,starts:0};
      const messages=detect(signal,playback);
      const events=messages.map(m=>m.type);
      if(stream && playback){
        const pcm=events.join(' ')==='start end'?messages.at(-1).audio:null;
        const record={...(process.argv.includes('--event-counts')?{events}:{}),id:hash(name),speaker:hash(silent?name:speaker),label,pcm:pcm?Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength).toString('base64'):null};
        if(!process.stdout.write(JSON.stringify(record)+'\n'))await require('node:events').once(process.stdout,'drain');
      }
      // Include every stop clip and a fixed sample of the other nine commands.
      // Missing captures remain misses. No target words go to the recognizer.
      if(words && playback && !silent && label!=='_unknown_' && (label==='stop'||row.total<24))
        clips.push({label,id:hash(name),pcm:events.join(' ')==='start end'?messages.at(-1).audio:null});
      row.total++;
      if(events.includes('start'))row.starts++;
      if(silent?!events.length:events.join(' ')==='start end')row.passed++;
    }
  }
  for(const [mode,group] of Object.entries(rows)){
    const speech=Object.entries(group).filter(([name])=>name!=='_silence_').map(([,row])=>row);
    const sum=key=>speech.reduce((n,r)=>n+r[key],0);
    console.error(mode,'speech',sum('passed'),sum('total'),'stop',group.stop.passed,group.stop.total,'quiet',group._silence_.passed,group._silence_.total);
  }
  if(stream)return;
  if(words){
    const asr=await require('./scout-exam50-audio.cjs').openRecognizer();
    try{
      for(const {id,label,pcm} of clips){
        const text=pcm?await asr.read(pcm):'';
        const actual=text.trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g,'');
        console.log(JSON.stringify({id,label,heard:!!pcm,actual,correct:actual===label}));
      }
    }finally{await asr.close();}
  }else console.log(JSON.stringify({holdout,room,rows},null,2));
}
run().catch(e=>{console.error(e);process.exitCode=1;});

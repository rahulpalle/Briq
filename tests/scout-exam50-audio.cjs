// Supplemental macOS diagnostic. Synthetic command audio uses a local
// recognizer in place of the hosted transcription provider. Never records a mic.
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const path=require('node:path'),fs=require('node:fs'),vm=require('node:vm');
const {execFileSync}=require('node:child_process');
const {createRequire}=require('node:module');
const root=process.env.SCOUT_EXAM_DIR;
if(!root||!process.env.SCOUT_ASR_HOME||require('./scout-benchmark-model.cjs').model!=='local'||process.env.SCOUT_LOCAL_REASONING_PORT)
  throw Error('Use an output directory, SCOUT_ASR_HOME and built-in Scout.');
let Capture;
class Processor{
  constructor(){this.events=[];this.port={postMessage:m=>this.events.push(m)};}
}
vm.compileFunction(fs.readFileSync('src/features/scout/voice-capture.js','utf8'),
  ['AudioWorkletProcessor','sampleRate','registerProcessor'])(Processor,16000,(_,ctor)=>{Capture=ctor;});
function capture(file,playback){
  const wav=fs.readFileSync(file);
  let start=12,valid=false;
  while(start+8<=wav.length&&wav.toString('ascii',start,start+4)!=='data'){
    if(wav.toString('ascii',start,start+4)==='fmt ')valid=wav.readUInt16LE(start+8)===1&&wav.readUInt16LE(start+10)===1&&wav.readUInt32LE(start+12)===16000&&wav.readUInt16LE(start+22)===16;
    const length=wav.readUInt32LE(start+4);
    start+=8+length+length%2;
  }
  if(!valid || start+8>=wav.length || wav.readUInt32LE(start+4)<8000)throw Error('Need mono 16 kHz speech data');
  const samples=wav.readUInt32LE(start+4)/2,signal=new Float32Array(samples+24000);
  for(let j=0;j<samples;j++)signal[j+3200]=wav.readInt16LE(start+8+2*j)/32768;
  const processor=new Capture();
  processor.port.onmessage({data:true});
  processor.port.onmessage({data:{playback}});
  for(let j=0;j<signal.length;j+=128)processor.process([[signal.subarray(j,j+128)]]);
  return processor.events;
}
function question(i){
  const a=15+Math.floor(i/4),b=2+(i*7%9),c=3+(i*11%18);
  return [['What is '+a+' times '+b+' plus '+c+'?',a*b+c],
    ['What is '+a+' minus '+b+' times '+c+'?',a-b*c],
    ['What is '+a+' percent of '+100*b+'?',a*b],
    ['What is '+a+' plus '+b+' times '+c+'?',a+b*c]][i%4];
}
async function openRecognizer(){
  const {scoutVoice}=await import('../server/scout/scout-voice.mjs');
  const home=path.resolve(process.env.SCOUT_ASR_HOME);
  const {pipeline,env,Tensor}=createRequire(path.join(home,'package.json'))('@huggingface/transformers');
  env.allowRemoteModels=false;env.localModelPath=home+'/';
  const asr=await pipeline('automatic-speech-recognition',process.env.SCOUT_ASR_MODEL==='base'?'base/whisper':'whisper',{dtype:'q8',session_options:{intraOpNumThreads:1}});
  // The local Transformers.js Whisper adapter otherwise forces English.
  // Infer the prefix from audio only. Never use the prompt, speaker, or key.
  const config=asr.model.generation_config;
  const detect=process.env.SCOUT_ASR_LANGUAGE==='detect';
  const languageIds=Object.entries(config?.lang_to_id||{});
  if(detect&&(!config?.is_multilingual||!languageIds.length)){
    await asr.dispose();throw Error('A multilingual Whisper checkpoint is required.');
  }
  async function language(pcm){
    const {input_features}=await asr.processor(pcm);
    const decoder_input_ids=new Tensor('int64',BigInt64Array.of(BigInt(config.decoder_start_token_id)),[1,1]);
    const outputs=await asr.model({input_features,decoder_input_ids});
    const {data}=outputs.logits;
    const [token,id]=languageIds.reduce((best,pair)=>data[pair[1]]>data[best[1]]?pair:best);
    if(!Number.isFinite(data[id])||!/^<\\|[a-z]{2,3}\\|>$/.test(token))throw Error('No language token');
    return token.slice(2,-2);
  }
  async function recognize(_,opts){
    const wav=Buffer.from(await opts.body.get('file').arrayBuffer());
    const pcm=new Float32Array((wav.length-44)/2);
    for(let i=0;i<pcm.length;i++)pcm[i]=wav.readInt16LE(44+i*2)/32768;
    return Response.json({text:(await asr(pcm,{max_new_tokens:70,...(detect?{language:await language(pcm),task:'transcribe'}:{})})).text});
  }
  return {close:()=>asr.dispose(),async read(pcm){
    const audio=Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength).toString('base64');
    const {text}=await scoutVoice({audio},'local-only',recognize);
    return text;
  }};
}
async function transcribe(file,count,question){
  const asr=await openRecognizer();
  const dir=fs.mkdtempSync(path.join(root,'spoken-'));
  const known=new Map(fs.existsSync(file)?fs.readFileSync(file,'utf8').trim().split('\n').filter(Boolean).map(s=>{const r=JSON.parse(s);return [r.i,r];}):[]);
  try{
    for(let i=0;i<count;i++){
      if(known.has(i)){
        if(known.get(i).prompt!==question(i)[0])throw Error('Mismatched speech input');
        continue;
      }
      const [prompt,target,speaker=i%3===0?'Daniel':'Samantha',slot=i]=question(i),rate=[152,178,210][Math.floor(slot/5)%3];
      const wav=path.join(dir,i+'.wav'),playback=slot%8>=4;
      execFileSync('/usr/bin/say',['-v',speaker,'-r',String(rate),'-o',wav,'--data-format=LEI16@16000','--',prompt],{timeout:90000});
      const events=capture(wav,playback),parts=[];
      for(const event of events)if(event.audio){
        parts.push(await asr.read(event.audio));
      }
      const r={i,prompt,target,speaker,rate,playback,events:events.map(e=>e.type),transcript:parts.join(' ')};
      fs.appendFileSync(file,JSON.stringify(r)+'\n');known.set(i,r);
      if(i%25===0)console.log('audio',i,r.transcript);
    }
  }finally{fs.rmSync(dir,{recursive:true,force:true});await asr.close();}
  return known;
}
async function run(){
  const known=await transcribe(path.join(root,'audio.jsonl'),200,question);
  const dest=path.join(root,'spoken-scores.jsonl');
  const done=new Set(fs.existsSync(dest)?fs.readFileSync(dest,'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s).i):[]);
  await browserTest(async open=>{
    for(let start=0;start<200;start+=20)await open(async p=>{
      for(let i=start;i<start+20;i++){
        if(done.has(i))continue;
        const {prompt,target,transcript,events}=known.get(i);
        const text=await turn(p,prompt,false);
        const segmented=events.filter(e=>e==='start').length===1&&events.filter(e=>e==='end').length===1;
        const voice=transcript?await turn(p,transcript,true):'';
        const score={i,segmented,textPass:text?.trim()===String(target),voicePass:segmented&&voice?.trim()===String(target)};
        fs.appendFileSync(dest,JSON.stringify(score)+'\n');
      }
      console.log('scored',start+20);
    });
  });
}
module.exports={openRecognizer,transcribe};
if(require.main===module)run().catch(e=>{console.error(e);process.exitCode=1;});

// Real held-out Speech Commands clips with added room noise. No microphone or provider calls.
const {spawn}=require('node:child_process'),fs=require('node:fs'),readline=require('node:readline');
const {once}=require('node:events'),assert=require('node:assert/strict');
async function audio(file,revision,decode,shard=0,count=1){
  assert(Number.isInteger(shard)&&Number.isInteger(count)&&count>0&&shard>=0&&shard<count);
  const child=spawn(process.execPath,['tests/scout-speech.cjs','--room','--holdout','--stream-capture','--event-counts',
    ...(revision?['--revision='+revision]:[])],{stdio:['ignore','pipe','inherit']});
  const end=once(child,'exit'),clips=[];
  for await(const line of readline.createInterface({input:child.stdout}))clips.push(JSON.parse(line));
  assert.equal((await end)[0],0);
  clips.sort((a,b)=>a.id.localeCompare(b.id));
  const known=clips.filter(c=>!c.label.startsWith('_')&&c.label!=='stop');
  const rows=[...clips.filter(c=>c.label==='_silence_').slice(0,200),...clips.filter(c=>c.label==='stop').slice(0,240),
    ...known.slice(0,460),...clips.filter(c=>c.label==='_unknown_').slice(0,100)];
  assert.equal(rows.length,1000);
  const fd=fs.openSync(file,'wx',0o600);
  let asr;
  try{
    if(decode)asr=await require('../../../tests/scout-exam50-audio.cjs').openRecognizer();
    for(const {id,pcm,label,events} of rows.filter((_,i)=>i%count===shard)){
      const silent=label==='_silence_',pass=silent?events.length===0:events.join(' ')==='start end';
      const row={mode:'capture',category:'voice',name:silent?'silence':label,id,pass,issues:pass?[]:[silent?'false start':'missed speech']};
      if(asr){
        let word='';
        if(pcm)try{
          const bytes=Buffer.from(pcm,'base64');
          word=(await asr.read(new Int16Array(bytes.buffer,bytes.byteOffset,bytes.length/2))).trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g,'');
        }catch{row.asrError=true;}
        row.falseStop=label!=='stop'&&word==='stop';
        if(!label.startsWith('_'))row.recognized=word===label;
      }
      fs.writeSync(fd,JSON.stringify(row)+'\n');
    }
  }finally{fs.closeSync(fd);await asr?.close();}
}
module.exports={audio};
if(require.main===module)audio(process.argv[2],process.env.SCOUT_REVISION,process.argv.includes('--decode'),Number(process.env.SCOUT_AUDIO_SHARD||0),Number(process.env.SCOUT_AUDIO_PARTS||1)).catch(e=>{console.error(e);process.exitCode=1;});

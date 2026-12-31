// Repeat exactly the original device, rate, playback schedule and capture code.
// Choose one clip with each available synthetic speaker, before inspecting results.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {generate,digest}=require('../frontier/bank.cjs');
const {transcribe}=require('../../../tests/scout-exam50-audio.cjs');
async function run(root){
  const read=file=>fs.readFileSync(path.join(root,file),'utf8');
  const {seed,rows}=JSON.parse(read('fresh.json'));
  assert.deepEqual(rows,generate(seed));assert.equal(process.env.SCOUT_ASR_LANGUAGE,'detect');
  const previous=read('clips.jsonl').trim().split('\n').map(JSON.parse);
  assert.equal(previous.length,19);
  const selected=previous.filter((t,i)=>previous.findIndex(x=>x.speaker===t.speaker)===i);
  assert.equal(selected.length,3);
  const file=path.join(root,'detect-clips.jsonl');
  const audio=await transcribe(file,3,j=>{
    const t=selected[j];
    return [t.prompt,t.target,t.speaker,t.i];
  });
  const probes=selected.map((t,j)=>{
    const item=audio.get(j),input=item.transcript.trim(),r=rows[t.i];
    assert.equal(item.prompt,r.input);assert.equal(item.speaker,t.speaker);
    assert.equal(item.rate,t.rate);assert.equal(item.playback,t.playback);
    return {...r,source:r.id,id:digest(input),input,events:item.events,missing:!input};
  });
  fs.writeFileSync(path.join(root,'languages.json'),JSON.stringify({rows:probes}),{flag:'wx',mode:0o600});
}
run(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});

// Synthesize only the public question. Keep the written instructions constant.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {transcribe}=require('../../../tests/scout-exam50-audio.cjs');
const {digest}=require('../frontier/bank.cjs');
async function capture(dir,name){
  const read=file=>path.join(dir,name+file);
  const bank=JSON.parse(fs.readFileSync(read('.json')));
  assert(bank.rows.every(row=>row.input===row.prefix+row.question&&row.id===digest(row.input)));
  const clips=await transcribe(read('-clips.jsonl'),bank.rows.length,i=>[bank.rows[i].question,null]);
  assert.equal(clips.size,bank.rows.length);
  const rows=bank.rows.map((item,i)=>{
    const clip=clips.get(i);assert.equal(clip.prompt,item.question);
    const question=clip.transcript.trim(),input=question?item.prefix+question:'';
    return {...item,source:item.id,id:digest(input),question,input,missing:!question};
  });
  fs.writeFileSync(read('-spoken.json'),JSON.stringify({...bank,rows}),{flag:'wx',mode:0o600});
  console.log(rows.length,'captured,',rows.filter(r=>r.missing).length,'blank');
}
if(require.main===module)capture(...process.argv.slice(2)).catch(e=>{console.error(e);process.exitCode=1});

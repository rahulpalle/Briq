// Only locally generated prompts. The recognition transcript is passed through
// unchanged. Preserve failures even if a speaker or recognizer was unavailable.
const fs=require('node:fs'),assert=require('node:assert/strict');
const {generate,digest}=require('./bank.cjs');
async function main(){
  const [, ,bank,log,out]=process.argv;
  const {seed,rows}=JSON.parse(fs.readFileSync(bank));
  assert.deepEqual(rows,generate(seed));
  const {transcribe}=require('../../../tests/scout-exam50-audio.cjs');
  const audio=await transcribe(log,rows.length,j=>[rows[j].input,rows[j].target,j===16?'Paulina':undefined]);
  const result=rows.map((r,i)=>{
    const item=audio.get(i),input=item.transcript.trim();
    assert.equal(item.prompt,r.input);
    return {...r,source:r.id,id:digest(input),input,events:item.events,missing:!input};
  });
  fs.writeFileSync(out,JSON.stringify({seed,rows:result}),{flag:'wx',mode:0o600});
  console.log('Transcripts',result.filter(x=>x.input).length,'of',rows.length);
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});

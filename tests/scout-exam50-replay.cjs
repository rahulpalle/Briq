// A post-exam diagnostic. Reuse the recognized words in text mode, then
// probe only the affected numeric operators in both modes. Never overwrite grades.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {browserTest,turn}=require('./scout-assessment-browser.cjs');
const root=process.env.SCOUT_EXAM_DIR;
if(!root||require('./scout-benchmark-model.cjs').model!=='local'||process.env.SCOUT_LOCAL_REASONING_PORT)
  throw Error('Use the audio results directory and built-in Scout.');
function read(file){
  const rows=fs.readFileSync(path.join(root,file+'.jsonl'),'utf8').trim().split('\n').map(JSON.parse).sort((a,b)=>a.i-b.i);
  assert.equal(rows.length,200);
  rows.forEach((r,i)=>assert.equal(r.i,i));
  return rows;
}
const audio=read('audio'),scores=read('spoken-scores');
const normalize=s=>s.replace(/(\d)\s*x\s*(?=\d)/gi,'$1×').replace(/(\d)\s*–\s*(?=\d)/g,'$1-');
async function run(open){
  const results=[];
  for(let start=0;start<audio.length;start+=20)await open(async p=>{
    for(const {i,target,transcript} of audio.slice(start,start+20)){
      const correct=async(s,voice)=>!!s&&(await turn(p,s,voice))?.trim()===String(target);
      const rawText=await correct(transcript,false);
      const row={i,rawText,rawVoice:scores[i].voicePass};
      const parsed=normalize(transcript);
      if(parsed!==transcript){
        row.operators=[...transcript.matchAll(/(\d)\s*([x–])\s*(?=\d)/gi)].map(v=>v[2]);
        row.normalizedText=await correct(parsed,false);
        row.normalizedVoice=await correct(parsed,true);
      }
      results.push(row);
    }
  });
  const edited=results.filter(r=>r.operators);
  const summary={total:results.length,textOnTranscripts:results.filter(r=>r.rawText).length,
    differentOutcomes:results.filter(r=>r.rawText!==r.rawVoice).length,
    changed:edited.length,x:edited.filter(r=>r.operators.includes('x')).length,dash:edited.filter(r=>r.operators.includes('–')).length,
    recoveredBoth:edited.filter(r=>!r.rawText&&!r.rawVoice&&r.normalizedText&&r.normalizedVoice).length,
    regressed:edited.filter(r=>(r.rawText&&!r.normalizedText)||(r.rawVoice&&!r.normalizedVoice)).length};
  fs.writeFileSync(path.join(root,'replay.json'),JSON.stringify({summary,results})+'\n');
  console.log(JSON.stringify(summary));
}
browserTest(run).catch(e=>{console.error(e);process.exitCode=1;});

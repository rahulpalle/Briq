// Replay development speakers only. Run each trial in its own temporary
// folder. Evaluation does not change the shipping detector.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const variants=[
  ['reference',[]],
  ['softer onset',[['this.peak>this.quiet*2.2','this.peak>this.quiet*2.0'],['this.edgeMax>this.edgeMin*2.2','this.edgeMax>this.edgeMin*2.0']]],
  ['longer noise history',[['this.peak*.98','this.peak*.987']]],
  ['shorter voiced minimum',[['.016 : .040','.016 : .032']]],
  ['stronger speech boundary',[['this.edgeMax>this.edgeMin*1.85','this.edgeMax>this.edgeMin*2.0'],['.016 : .040','.016 : .032']]],
  ['stable slope',[['this.edgeMin*1.003','this.edgeMin*1.005'],['this.edgeMax*.997','this.edgeMax*.995']]],
  ['soft vowels',[['.006 : .021','.005 : .019'],['.016 : .040','.016 : .032']]]
];
const root=process.argv[2],source=fs.readFileSync('src/features/scout/voice-capture.js','utf8')
  .replace('this.peak*.987)', 'this.peak*.98)');
const test=path.resolve('tests/scout-speech.cjs');
fs.mkdirSync(path.join(root,'src/features/scout'),{recursive:true});
const results=[];
for(const [name,changes] of variants){
  let code=source;
  for(const [a,b] of changes){assert(code.includes(a),a);code=code.replace(a,b);}
  fs.writeFileSync(path.join(root,'src/features/scout/voice-capture.js'),code);
  const run=spawnSync(process.execPath,[test,'--room'],{cwd:root,encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const {rows}=JSON.parse(run.stdout);
  const metrics={};
  for(const [mode,data] of Object.entries(rows)){
    metrics[mode]=Object.entries(data).filter(([k])=>k!=='_silence_').reduce((n,[,v])=>n+v.passed,0);
    metrics[mode+'Quiet']=data._silence_.passed;
    metrics[mode+'Stop']=data.stop.passed;
  }
  const eligible=!results.length||Object.keys(metrics).every(k=>metrics[k]>=results[0].metrics[k]);
  results.push({name,metrics,eligible,changes});
  console.log(name,JSON.stringify(metrics),eligible);
}
fs.writeFileSync(path.join(root,'sweep.json'),JSON.stringify(results,null,2),{flag:'wx'});

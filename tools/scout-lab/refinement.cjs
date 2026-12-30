// Assemble a report only from complete paired runs. Scope and denominators
// stay independent for development probes, repeatable fixtures and audio.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const read=(...parts)=>fs.readFileSync(path.join(...parts),'utf8');
const json=(...parts)=>JSON.parse(read(...parts));

function capture(before,after,noisy){
  const out={};
  for(const mode of ['listening','playback']){
    const combine=(name,labels)=>{
      out[mode]??={};
      const values=[before,after].map(run=>{
        assert(run.holdout && run.room===noisy);
        const rows=labels.map(k=>run.rows[mode][k]);
        const sum=k=>rows.reduce((n,r)=>n+r[k],0);
        return {correct:sum('passed'),total:sum('total')};
      });
      assert.equal(values[0].total,values[1].total);
      out[mode][name]={total:values[0].total,before:values[0].correct,after:values[1].correct};
    };
    combine('speech',Object.keys(before.rows[mode]).filter(k=>k!=='_silence_'));
    combine('stop',['stop']);
    combine('quiet',['_silence_']);
    assert.equal(out[mode].speech.total,2586);
    assert.equal(out[mode].stop.total,242);
    assert.equal(out[mode].quiet.total,200);
  }
  return out;
}
function words(first,last){
  const stats=()=>({total:0,before:0,after:0,gains:0,losses:0});
  const byLabel={},total=stats(),seen=new Set();
  const rows=source=>source.trim().split('\n').filter(Boolean).map(JSON.parse);
  const baseline=rows(first),final=rows(last);
  assert.equal(baseline.length,458);
  assert.equal(final.length,baseline.length);
  baseline.forEach((a,i)=>{
    const b=final[i];
    assert.equal(a.id,b.id);assert.equal(a.label,b.label);
    assert(!seen.has(a.id));seen.add(a.id);
    for(const row of [a,b])assert.equal(row.correct,row.heard && row.actual===row.label);
    const current=byLabel[a.label]??=stats();
    for(const s of [total,current]){
      s.total++;
      s.before+=Number(a.correct);s.after+=Number(b.correct);
      if(!a.correct && b.correct)s.gains++;
      if(a.correct && !b.correct)s.losses++;
    }
  });
  assert.equal(Object.keys(byLabel).length,10);
  for(const [label,s] of Object.entries(byLabel))assert.equal(s.total,label==='stop'?242:24);
  return {total,byLabel};
}
function collect(dir){
  const data=json(dir,'summary.json');
  for(const [key,count] of Object.entries({before:300,after:300,focusedBefore:198,focusedAfter:198,focus:600,unique:882})){
    const r=data[key];
    assert(r.complete && r.totals.pairs===count && r.recorded===count*2 && !r.unpaired);
    for(const s of Object.values(r.subjects))assert.equal(s.misses.length,s.pairs-s.both);
  }
  const regression=read(dir,'regression-final.log');
  const checks=Object.fromEntries(['tests','pass','fail','skipped','cancelled'].map(key=>{
    const m=regression.match(new RegExp('(?:ℹ |# )'+key+' (\\d+)'));
    assert(m);return [key,+m[1]];
  }));
  const transfer=json(dir,'transfer.json');
  assert.equal(Object.keys(transfer).length,4);
  for(const v of Object.values(transfer))assert.equal(v.pairs,64);
  const recheck=json(dir,'recheck.json');
  const {ids}=require('../../tests/scout-refinement-recheck.cjs');
  const locations=Object.entries(ids).flatMap(([k,items])=>items.map(n=>k+'/'+n)).sort();
  assert.deepEqual(recheck.changed.map(r=>r.subject+'/'+r.index).sort(),locations);
  assert.equal(recheck.generated.pairs,96);
  const controls={};
  for(const name of ['conversation','interruptions','exam']){
    const {total,passed,failures}=json(dir,name+'.txt');
    assert(total>0 && passed===total-failures.length);
    controls[name]={total,passed};
  }
  const coverage={before:json(dir,'pre.json').totals,after:json(dir,'post-final.json').totals};
  for(const v of Object.values(coverage))assert(v.total===10000 && v.correct+v.wrong+v.deferred===v.total);
  const voice=(name)=>json(dir,'voice',name+'.json');
  const audio={
    clean:capture(voice('before-clean'),voice('final-clean'),false),
    noisy:capture(voice('before-eval'),voice('final-noisy'),true),
    words:words(read(dir,'voice','before-words.jsonl'),read(dir,'voice','after-words.jsonl'))
  };
  const reference=require('../../docs/scout-subject-results.json');
  return {scope:'Local diagnostic. Calls start at the final transcript. Focus and broad views share 18 items.',
    model:reference.model,broadBaseline:'0f67ef5',toolAndAudioBaseline:'5e17edd',
    ...data,coverage,transfer,recheck,controls,checks,audio,earlierSubjectAudit:reference.finalReplay};
}
module.exports={capture,words,collect};
if(require.main===module){
  const result=collect(process.argv[2]);
  if(process.argv[3]==='--write'){
    const dir=path.join(__dirname,'../../docs');
    const report=path.join(dir,'scout-refinement.html');
    const marker=/(<script type="application\/json" id="data">)[^<]*(<\/script>)/;
    const template=read(report);
    assert(marker.test(template));
    const payload=JSON.stringify(result).replaceAll('<','\\u003c');
    fs.writeFileSync(path.join(dir,'scout-refinement-results.json'),JSON.stringify(result,null,2)+'\n');
    fs.writeFileSync(report,template.replace(marker,(_,start,end)=>start+payload+end));
  }else console.log(JSON.stringify(result,null,2));
}

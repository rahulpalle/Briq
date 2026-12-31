// A shareable, aggregate-only report. Raw answers, datasets and auth never leave scratch.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {areas,generate}=require('../frontier/bank.cjs');
const {variation}=require('../frontier/challenge.cjs');
const {models}=require('../arena/pilot.cjs');
const descriptions=[
  ['Access','The public download required gated dataset access.'],
  ['Practice','Offline public environments using the SDK. The experimental explorer is separate from Scout.'],
  ['Access','Tier 4 evaluation access was unavailable. Counting drills do not qualify.'],
  ['Sample','Prior run used four public physics items. The full Olympiad and Research tracks and official judges were not run.'],
  ['Missing','The verified browsing and independent grading run is outstanding.'],
  ['Missing','No isolated repository evaluation containers were available.'],
  ['Missing','No isolated terminal evaluation environment was available.'],
  ['Public','All 300 public v1.1 prompts on the shared local handler. Key matches only. The private set and designated judge were unavailable.'],
  ['Sample','Prior public tasks had no blinded expert comparison of the deliverables.'],
  ['Access','Private long-running project tasks and evaluation.'],
  ['Access','Private application workflows and evaluation.'],
  ['Access','Private questions, spreadsheets and grading.'],
  ['Missing','Requires a configured ServiceNow benchmark instance.'],
  ['Sample','Prior public scenario samples only. No matched user simulator and tool sessions.'],
  ['Component','All 500 cleaned S cases ranked. The upstream user-turn retrieval rules scored 419. No end-to-end QA judge.'],
  ['Missing','Local synthetic audio does not exercise the required interactive voice simulator.'],
  ['Missing','No standardized multilingual customer and tool simulator run.'],
  ['Public','All 281 test queries. Extractive highlights scored against references. No separate hosted service, voice or browser inference.'],
  ['Missing','The required deliberations, provenance labels and evaluation were unavailable.']
];
function collect(root){
  const read=name=>fs.readFileSync(path.join(root,name),'utf8');
  const data=name=>JSON.parse(read(name+'.json'));
  const lines=name=>read(name+'.jsonl').trim().split('\n').map(JSON.parse);
  const paired=data('paired');
  const tally=(rows,key)=>rows.reduce((v,r)=>{v[r[key]]=(v[r[key]]||0)+1;return v;},{});
  const publicFacts=fs.existsSync(path.join(root,'correction/facts-summary.json'))?
    data('correction/facts-summary'):data('facts-summary'),retry=data('recheck-summary');
  assert.equal(publicFacts.length,300);
  const facts={initial:tally(publicFacts,'result'),domains:{},recovery:tally(retry.filter(r=>r.group==='recovery'),'result'),
    transfer:tally(retry.filter(r=>r.group==='transfer'),'result')};
  for(const {domain} of publicFacts)facts.domains[domain]=tally(publicFacts.filter(t=>t.domain===domain),'result');
  assert.equal(retry.length,20+(facts.initial.incomplete||0));
  assert.deepEqual(retry.filter(t=>t.group==='recovery').map(t=>t.i).sort((a,b)=>a-b),
    publicFacts.filter(t=>t.result==='incomplete').map(t=>t.i).sort((a,b)=>a-b));
  const arc=[];
  for(const [seed,budget] of [[0,160],[6817,160],[45361,512]])for(const policy of ['random','adaptive']){
    const file='arc/'+policy+'-'+seed+'-'+budget;
    const records=lines(file),card=data('arc/score-'+policy+'-'+seed+'-'+budget);
    assert.equal(new Set(records.map(t=>t.game)).size,25);
    assert.equal(card.environments.length,25);
    arc.push({seed,budget,policy,score:card.score,games:records.length,errors:records.filter(t=>t.error).length,
      levels:records.reduce((a,t)=>a+t.levels,0),solved:records.filter(t=>t.win).length});
  }
  const compare={},modes=['chat','call-transcript','meeting'],seeds={};
  const peerRows=lines('peers'),fresh=data('fresh');
  assert.deepEqual(fresh.rows,generate(fresh.seed));
  assert.deepEqual(data('reworded').rows,variation(data('reworded').seed));
  assert.equal(peerRows.length,models.length*fresh.rows.length);
  function stats(rows,bank,spoken){
    const map=new Map(rows.map(r=>[r.id,r]));
    assert.equal(rows.length,map.size);
    assert.equal(map.size,bank.length);
    const scores=bank.map(t=>{
      const r=map.get(spoken?t.source:t.id);
      assert.equal(r.i,t.i);
      if(r.inputHash)assert.equal(r.inputHash,t.id);
      assert.equal(typeof r.pass,'boolean');
      return r.pass;
    });
    return {passed:scores.filter(Boolean).length,n:scores.length,errors:rows.filter(r=>r.error).length,
      missed:bank.filter((_,i)=>!scores[i]).map(t=>areas[t.i][1]),scores};
  }
  const sets=['fresh','reworded','replay','speech','fixes','transferchecks','soundreplay','languages'];
  if(fs.existsSync(path.join(root,'automatic.jsonl')))sets.push('automatic');
  for(const set of sets){
    const {rows,seed}=data(set),results=lines(set);
    if(seed!==undefined)seeds[set]=seed;
    assert.equal(results.length,rows.length*3);
    compare[set]=Object.fromEntries(modes.map(m=>[m,stats(results.filter(t=>t.mode===m),rows,!!rows[0].source)]));
    if(set==='fresh')for(const model of models)compare[set][model]=stats(peerRows.filter(t=>t.model===model),rows,false);
  }
  for(const [before,rerun] of [['reworded','fixes'],['speech','soundreplay']]){
    const first=lines(before).filter(t=>t.mode==='call-transcript'&&!t.pass);
    const again=lines(rerun).filter(t=>t.mode==='call-transcript');
    assert.deepEqual(first.map(t=>t.inputHash).sort(),again.map(t=>t.inputHash).sort());
  }
  const roles=data('attribution');
  seeds.attribution=roles.seed;
  compare.roles={};
  for(const mode of modes){
    const rows=roles.outcomes.filter(t=>t.mode===mode);
    assert.equal(new Set(rows.map(r=>r.id)).size,13);
    const repeat=rows.filter(t=>t.repeat);
    assert.equal(repeat.length,1);
    assert.equal(repeat[0].id,data('reworded').rows.find(t=>t.i===18).id);
    compare.roles[mode]={passed:rows.filter(t=>!t.repeat&&t.pass).length,n:12,
      repeated:repeat[0].pass,missed:rows.filter(t=>!t.pass).map(()=>'byline')};
  }
  if(compare.automatic){
    const recognized=data('automatic').rows;
    assert.deepEqual(recognized.map(t=>t.source),fresh.rows.map(t=>t.id));
    assert.deepEqual(recognized.map(t=>t.target),fresh.rows.map(t=>t.target));
    const config=rows=>rows.map(({speaker,rate,prompt,playback})=>({speaker,rate,prompt,playback}));
    assert.deepEqual(config(lines('clips')),config(lines('auto-clips')));
  }
  const cb=lines('coverage');
  assert.equal(cb.length,7500);
  const automated=read('all-3.log').match(/ℹ pass (\d+)/);
  assert(automated&&read('all-3.log').includes('ℹ fail 0'));
  const checks={automated:+automated[1],generated:{passed:cb.filter(t=>t.pass).length,n:cb.length}};
  for(const key of ['meeting','chat','voice'])checks[key]=read(key+'-check.log').split('\n').filter(line=>line.startsWith('PASS')).length;
  checks.clarification=data('clarification');
  assert.equal(checks.clarification.scoredCorrect,0);
  checks.selectorBrowser=read('evidence-2.log').split('\n').filter(line=>line.startsWith('PASS')).length;
  return {paired,facts,arc,seeds,compare,checks,peerCost:+peerRows.reduce((n,t)=>n+t.cost,0).toFixed(6),
    tracker:areas.map(([name,skill,url],i)=>({name,skill,url,status:descriptions[i][0],detail:descriptions[i][1]}))};
}
if(require.main===module){
  const result=collect(process.argv[2]),out=process.argv[3];
  fs.mkdirSync(out,{recursive:true});
  const html=fs.readFileSync(path.join(__dirname,'report.html'),'utf8');
  fs.writeFileSync(path.join(out,'index.html'),html.replace('/*RESULTS*/{}',()=>JSON.stringify(result).replaceAll('<','\\u003c')));
  fs.writeFileSync(path.join(out,'results.json'),JSON.stringify(result,null,2));
}
module.exports={collect};

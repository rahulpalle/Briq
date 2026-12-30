// Run the identical precommitted sample through each model process, one
// process at a time. No target, evaluation history or grade goes to Scout.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const {validate,load}=require('../../tests/scout-rematch.cjs');
const {normalize}=require('../../tests/scout-public.cjs');
const hash=s=>crypto.createHash('sha256').update(s).digest('hex');
const profiles=['qwen35-9b-q6','qwen36-27b-q3'];
function cases(seed,exam){
  assert(Number.isSafeInteger(seed) && seed>=0 && seed<2**32);
  let state=seed;
  const draw=n=>Math.floor(((state=(Math.imul(1664525,state)+1013904223)>>>0)/2**32)*n);
  const items=[];
  function add(group,question,answers){
    assert.equal(new Set(answers).size,4);
    const shuffled=answers.slice();
    for(let i=3;i>0;i--){
      const j=draw(i+1);
      [shuffled[i],shuffled[j]]=[shuffled[j],shuffled[i]];
    }
    items.push({group,input:question+'\nOptions:\n'+shuffled.map((s,i)=>'('+'ABCD'[i]+') '+s).join('\n'),
      target:'('+'ABCD'[shuffled.indexOf(answers[0])]+')'});
  }
  // One independently sampled previously scored item per subject.
  for(let i=0;i<17;i++)items.push({...exam[17*draw(100)+i],group:'replay'});
  for(let i=0;i<20;i++){
    const tag=seed.toString(36)+'-'+i,units=draw(90)+25,late=draw(13)+2,held=draw(Math.min(5,late-1))+1;
    const count=draw(40)+12,step=draw(6)+2;
    add('business','Batch '+tag+' contains '+units+' orders. Exactly '+late+' are delayed, including all '+held+
      ' orders on hold. Every other order shipped. Which count shipped?',
      [units-late,units-late-held,units-held,units+late]);
    add('code','For ticket '+tag+', which value does this JavaScript expression return?\n'+
      'Array.from({length: '+count+'}, (_, i) => i).filter(i => i % '+step+' === 0).length',
      [Math.ceil(count/step),Math.ceil(count/step)-1,Math.ceil(count/step)+1,count]);
    const name=['June','Kai','Rae','Teo'][draw(4)],day=['Monday','Thursday','Tuesday'][draw(3)];
    add('writing','Edit ticket '+tag+' in active voice. Preserve the responsible person, tentative timing and count. Original: “'+units+
      ' samples may be shipped by '+name+' on '+day+'.”',
      [name+' may ship '+units+' samples on '+day+'.',name+' will ship '+units+' samples on '+day+'.',
       name+' may ship '+(units+1)+' samples on '+day+'.',units+' samples may be shipped on '+day+'.']);
    const revenue=draw(800)+200,paid=draw(15)+10,invoice=draw(12)+50;
    add('finance','Ledger '+tag+' shows $'+revenue+' received from customers and $'+paid+' paid to suppliers. Another $'+invoice+
      ' was invoiced but remains uncollected. With no other flows, which is the net change in cash?',
      [revenue-paid,revenue+invoice-paid,revenue+paid,revenue+invoice]);
    add('evidence','In study '+tag+', '+units+' volunteers chose whether to use a tutor. Tutor users averaged '+late+
      ' points more. There was no random assignment or adjustment for prior scores. Which conclusion follows?',
      ['The two groups differed in observed mean score.','Tutoring raised every score by '+late+' points.',
       'The groups had equal baseline scores.','Random assignment established a causal effect.']);
  }
  assert.equal(new Set(items.map(x=>x.input)).size,117);
  return items;
}
function index(items,rows){
  const byId=new Map();
  for(const row of rows){
    assert.equal(row.name,'trial');
    assert(Number.isSafeInteger(row.i) && items[row.i]);
    validate(row,items[row.i]);
    assert(Array.isArray(row.requests) && row.requests.length===row.statuses.length);
    const id=row.mode+row.i;
    assert(!byId.has(id));
    byId.set(id,row);
  }
  assert.equal(byId.size,items.length*2);
  return byId;
}
function compare(items,first,second){
  const a=index(items,first),b=index(items,second),results={};
  let eligible=true;
  for(const mode of ['text','voice']){
    const other=mode==='text'?'voice':'text';
    const stats={};
    for(const [i,{group}] of items.entries()){
      const x=a.get(mode+i),y=b.get(mode+i);
      const r=stats[group]??={count:0,before:0,after:0,gained:0,lost:0,failed:0,unmatched:0,different:0};
      r.count++;r.before+=+x.pass;r.after+=+y.pass;
      r.gained+=+(!x.pass&&y.pass);r.lost+=+(x.pass&&!y.pass);
      r.failed+=+Boolean(x.error||y.error||x.answer===hash('')||y.answer===hash(''));
      r.unmatched+=+(!x.requests.length || x.requests.join()!==y.requests.join() ||
        x.requests.join()!==a.get(other+i).requests.join() || y.requests.join()!==b.get(other+i).requests.join());
      r.different+=+(y.answer!==b.get(other+i).answer);
    }
    results[mode]=stats;
    if(Object.values(stats).some(r=>r.lost||r.failed||r.unmatched||r.different) ||
        !Object.values(stats).some(r=>r.gained))eligible=false;
  }
  return {eligibleForFullEvaluation:eligible,results};
}
async function main(){
  const [action,root]=process.argv.slice(2);
  const file=path.join(root,'manifest.json');
  const seed=action==='prepare'?crypto.randomInt(2**32):JSON.parse(fs.readFileSync(file)).seed;
  process.env.SCOUT_WORKERS='1';
  const items=cases(seed,await load(process.env.SCOUT_PEER_BASE));
  const manifest={seed,hash:hash(JSON.stringify(items)),count:items.length};
  if(action==='prepare'){
    fs.mkdirSync(root,{recursive:true,mode:0o700});
    fs.writeFileSync(file,JSON.stringify(manifest),{flag:'wx',mode:0o600});
    return console.log(manifest);
  }
  assert.deepEqual(JSON.parse(fs.readFileSync(file)),manifest);
  if(action==='compare'){
    const read=name=>fs.readFileSync(path.join(root,name,'trial.jsonl'),'utf8').trimEnd().split('\n').map(JSON.parse);
    return console.log(JSON.stringify(compare(items,...profiles.map(read)),null,2));
  }
  const profile=process.env.SCOUT_LOCAL_PROFILE;
  assert(action==='run' && profiles.includes(profile) && process.env.SCOUT_LOCAL_REASONING_PORT &&
    process.env.SCOUT_LOCAL_REASONING_KEY && !process.env.SCOUT_EXAM_PREFLIGHT && process.env.SCOUT_CHOICE_ACTIVE==='0');
  const dir=path.join(root,profile);
  fs.mkdirSync(dir,{mode:0o700});
  const {suite}=require('../../tests/scout-exam50-public.cjs');
  await suite('trial',{outputRoot:dir,source:async()=>items,count:items.length,start:0,compareRequests:true,requireReply:true});
}
module.exports={cases,compare};
if(require.main===module)main().catch(e=>{console.error(e.message);process.exitCode=1;});

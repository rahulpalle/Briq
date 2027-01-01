// One model at a time. Compare only matching question/mode pairs and
// checkpoint each result on disk. Resuming never discards failed answers.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const {digest}=require('../frontier/bank.cjs');
const profiles={'9b':'qwen35-9b-q6','27b':'qwen36-27b-q3'};
const modes=['chat','call-transcript','meeting'];
function progress(dir,bank){
  const all=Object.keys(profiles).map(name=>{
    const file=path.join(dir,name+'.jsonl'),map=new Map();
    if(fs.existsSync(file))for(const line of fs.readFileSync(file,'utf8').split('\n').filter(Boolean)){
      const row=JSON.parse(line),key=row.i+'/'+row.mode;
      assert.equal(row.profile,profiles[name]);
      assert.equal(bank.rows[row.i].id,row.id);
      assert(modes.includes(row.mode)&&!map.has(key)&&typeof row.pass==='boolean');
      map.set(key,row);
    }
    return map;
  });
  const counts={};
  for(const {group,i} of bank.rows)for(const mode of modes){
    const [base,next]=all.map(set=>set.get(i+'/'+mode));
    for(const label of ['Total',group,mode,group+' / '+mode]){
      const c=counts[label]??={paired:0,base:0,next:0,gains:0,losses:0,expected:0};
      c.expected++;
      if(!base||!next)continue;
      c.paired++;
      c.base+=Number(base.pass);
      c.next+=Number(next.pass);
      c.gains+=Number(!base.pass&&next.pass);
      c.losses+=Number(base.pass&&!next.pass);
    }
  }
  const sizes=all.map(s=>s.size),t=counts.Total;
  const complete=t.paired===t.expected;
  const pass=complete&&t.base>0&&10*t.next>11*t.base&&10*(t.paired-t.next)<9*(t.paired-t.base)
    &&Object.values(counts).every(c=>c.next>=c.base);
  const text=['# Scout local comparison','',
    'Seed '+bank.seed+' · '+bank.size+' prompts per category · synthetic transfer tasks',
    '','9B completed '+sizes[0]+' replies. 27B completed '+sizes[1]+'. Only matched replies count. Call uses transcripts. Meeting uses the server answer path.',
    '', 'A switch requires over 10% relative accuracy gain, over 10% relative error reduction, and no regression in any category or mode.',
    '',complete?(pass?'Eligible for review.':'Below threshold.'):'Incomplete. Keep the current model.','',
    '| Group | Matched / planned | 9B correct | 27B correct | Fixed | Regressed |','|---|---:|---:|---:|---:|---:|',
    ...Object.entries(counts).map(([label,c])=>'| '+[label,c.paired+' / '+c.expected,c.base,c.next,c.gains,c.losses].join(' | ')+' |')].join('\n');
  const dest=path.join(dir,'progress.md'),tmp=dest+'.'+process.pid+'.tmp';
  fs.writeFileSync(tmp,text+'\n',{mode:0o600});
  fs.renameSync(tmp,dest);
  return {sizes,complete,pass,total:t};
}
function compare(dir,reportOnly){
  const bank=JSON.parse(fs.readFileSync(path.join(dir,'trial.json'),'utf8'));
  assert(bank.rows.length===3600&&new Set(bank.rows.map(r=>r.id)).size===3600);
  assert(bank.rows.every((r,i)=>r.i===i&&r.id===digest(r.input)));
  let status=progress(dir,bank);
  console.log(status);
  if(reportOnly)return;
  const models=[process.env.SCOUT_BASE_GGUF,process.env.SCOUT_NEXT_GGUF];
  for(const file of models)assert(file&&fs.existsSync(file),'Set both local GGUF files');
  const file=path.join(dir,'batch.json');
  // Restrict an initial smoke run without ever marking it as complete.
  const pilot=process.argv.includes('--pilot');
  for(let end=12;!status.complete;end=Math.min(bank.rows.length,end+60)){
    for(const [i,name] of Object.keys(profiles).entries()){
      if(status.sizes[i]>=end*modes.length)continue;
      fs.writeFileSync(file,JSON.stringify({rows:bank.rows.slice(0,end)}),{mode:0o600});
      const dest=path.join(dir,name);
      // Resume a failed worker on its exact input prefix. A timeout or
      // incorrect model reply is a recorded score, never grounds for retry.
      let child;
      for(let attempt=0;attempt<3;attempt++){
        child=spawnSync(process.execPath,['tools/scout-local.mjs','tools/scout-lab/frontier/run.cjs',file,dest+'.jsonl'],
        {stdio:'inherit',env:{...process.env,SCOUT_GGUF:models[i],SCOUT_SERIAL_MODES:'paired',SCOUT_REVIEW_FILE:dest+'-review.jsonl'}});
        status=progress(dir,bank);
        console.log(status);
        if(child.status===0||child.signal||child.error||status.sizes[i]===end*modes.length)break;
      }
      assert.equal(child.status,0,child.error?.message||'Profile failed to run');
      assert.equal(status.sizes[i],end*modes.length);
    }
    if(pilot)break;
  }
}
if(require.main===module)compare(process.argv[2],process.argv.includes('--report'));
module.exports={progress};

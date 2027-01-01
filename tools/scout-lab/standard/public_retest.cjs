// Check unseen cases before replay. Never overwrite or replace an initial result.
const {run}=require('./public_modes.cjs');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
async function retest(dir){
  const lines=name=>fs.readFileSync(path.join(dir,name+'.jsonl'),'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
  const original=lines('first-answers');
  const bank=name=>JSON.parse(fs.readFileSync(path.join(dir,name+'.json'))).rows;
  const first=bank('first'),holdout=bank('holdout');
  const all=new Set(first.map(t=>t.id));
  assert(holdout.every(t=>!all.has(t.id)));
  for(const mode of ['chat','call','meeting']){
    const done=original.filter(r=>r.mode===mode);
    assert.equal(done.length,all.size);
    assert.deepEqual(new Set(done.map(t=>t.source)),all);
  }
  console.log('Starting holdout');
  await run(dir,'holdout');
  const incomplete=new Set(original.filter(r=>r.error||!r.reply?.trim()).map(r=>r.source));
  console.log('Replaying incomplete items',incomplete.size);
  if(incomplete.size)await run(dir,'first','retry','chat,call,meeting',r=>incomplete.has(r.id));
  const clips=path.join(dir,'first-clips.jsonl');
  const count=fs.existsSync(clips)?lines('first-clips').length:0;
  console.log('Checking captured speech',count);
  if(count)await run(dir,'first','first-audio','spoken',(_,i)=>i<count);
  // Select by prompt alone. Keep held-out outcomes and answer keys out of replay selection.
  const {evidenceChecks}=await import('../../../server/scout/scout-checks.mjs');
  const selected=first.filter(({input})=>evidenceChecks(input).length ||
    /\b(?:version|release|introduced|deprecated|effective date|as of|first available|budget|fiscal|million|billion|percentage|rounded|reported)\b/i.test(input));
  console.log('Replaying relevant first-set questions in meeting handler',selected.length);
  const ids=new Set(selected.map(t=>t.id));
  const target=path.join(dir,'replay-ids.json');
  if(fs.existsSync(target))assert.deepEqual(JSON.parse(fs.readFileSync(target)),[...ids]);
  else fs.writeFileSync(target,JSON.stringify([...ids]),{flag:'wx',mode:0o600});
  await run(dir,'first','replay','meeting',r=>ids.has(r.id));
}
if(require.main===module)retest(process.argv[2]).catch(e=>{console.error(e.name,e.message?.slice(0,120));process.exitCode=1});

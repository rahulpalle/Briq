// Run from tools/scout-local.mjs. Both profiles must use the same frozen files.
const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict');
const {run}=require('../frontier/run.cjs');
async function paired(dir){
  const profile=process.env.SCOUT_LOCAL_PROFILE;
  assert(['qwen35-9b-q6','qwen36-27b-q3'].includes(profile));
  assert.equal(process.env.SCOUT_CHOICE_ACTIVE,'0');
  const candidate=profile==='qwen36-27b-q3';
  const diagnostic=path.join(dir,'trial.json'),holdout=path.join(dir,'holdout','trial.json');
  const rows=file=>JSON.parse(fs.readFileSync(file,'utf8')).rows;
  const dev=new Set(rows(diagnostic).map(r=>r.id));
  assert(rows(holdout).every(r=>!dev.has(r.id)));
  for(const [file,name,serial] of [
    [diagnostic,candidate?'27b':'9b-fixed','1'],
    [holdout,candidate?'27b':'9b','paired']
  ]){
    const dest=path.join(path.dirname(file),name);
    process.env.SCOUT_SERIAL_MODES=serial;
    process.env.SCOUT_REVIEW_FILE=dest+'-review.jsonl';
    await run(file,dest+'.jsonl');
  }
}
if(require.main===module)paired(process.argv[2]).catch(e=>{console.error(e);process.exitCode=1;});

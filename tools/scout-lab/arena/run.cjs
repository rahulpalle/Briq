// Offline by default. Provider requests are separate, explicit pilot commands.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {randomInt}=require('node:crypto'),{spawnSync}=require('node:child_process');
const {report}=require('./report.cjs');
function main(){
  const dir=path.resolve(process.argv[2]||'.synchronous-data/arena/'+Date.now());
  const seed=Number(process.argv[3]||randomInt(2**32));
  assert(Number.isInteger(seed)&&seed>=0&&seed<2**32);
  assert(!process.env.SCOUT_LOCAL_REASONING_PORT,'Use a clean shell without a model endpoint.');
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const manifest=path.join(dir,'run.json');
  fs.writeFileSync(manifest,JSON.stringify({seed,created:new Date().toISOString()}),{flag:'wx',mode:0o600});
  console.log('Output',dir,'seed',seed);
  const launch=(name,...args)=>{
    const child=spawnSync(process.execPath,[path.join(__dirname,name+'.cjs'),...args.map(String)],{stdio:'inherit'});
    if(child.status!==0)throw Error(name+' did not finish. Preserve partial results in '+dir);
  };
  launch('local',path.join(dir,'v1.jsonl'),seed);
  launch('audio',path.join(dir,'capture.jsonl'));
  launch('workspace',path.join(dir,'work'),seed,process.env.SCOUT_WORKERS||2);
  if(!report(dir,seed,'v1','capture'))throw Error('Incomplete run');
  const data=JSON.parse(fs.readFileSync(path.join(dir,'report.json')));
  if(data.misses.length||data.mismatches)process.exitCode=1;
}
if(require.main===module)main();

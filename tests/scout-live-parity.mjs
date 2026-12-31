// Read only public browser assets. No credentials, account requests or model calls.
import {execFileSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';
import {fileURLToPath} from 'node:url';

const cwd=fileURLToPath(new URL('..',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd,maxBuffer:8*1024*1024});
const main=git('rev-parse','origin/main').toString().trim();
const paths=git('ls-files','--deduplicate','src/features/agents/*.js','src/features/scout/*.js',
  'src/features/scout/*.css','src/features/shell/preview-shell.js','src/features/shell/preview-shell.css',
  'src/features/settings/workspace-settings.js','src/features/library/cloud-workspace.js',
  'src/features/sharing/public-collab.js','src/styles/style.css','vendor/scout/worker.js').toString().trim().split('\n');
const results=[];
let next=0;
async function compare(){
  while(next<paths.length){
    const path=paths[next++],file=path.startsWith('vendor/')?path:basename(path);
    try{
      const url=new URL(file,'https://www.briq.sh/');
      const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(20000),cache:'no-store'});
      const type=response.headers.get('content-type') || '';
      if(!response.ok || !/(javascript|text\/css)/i.test(type))throw Error('Unexpected '+response.status+' '+type);
      const live=Buffer.from(await response.arrayBuffer());
      const local=await readFile(new URL('../'+path,import.meta.url));
      const published=git('show',main+':'+path);
      results.push({file,main:live.equals(published),local:live.equals(local)});
    }catch(error){
      results.push({file,error:error.cause?.message || error.message});
    }
  }
}
await Promise.all(Array.from({length:4},compare));
const diff=key=>results.filter(row=>row[key]===false).map(row=>row.file).sort();
const errors=results.filter(row=>row.error);
const summary={main,checked:results.length-errors.length,errors,
  differentFromMain:diff('main'),differentFromWorkspace:diff('local')};
console.log(JSON.stringify(summary,null,2));
if(errors.length || !summary.checked)process.exitCode=2;
else if(summary.differentFromWorkspace.length || summary.differentFromMain.length)process.exitCode=1;

import {assetPath} from '../server/assets.mjs';
import {copyFile,mkdir,rename,writeFile} from 'node:fs/promises';
import {join,dirname} from 'node:path';
import {build} from 'esbuild';

export async function buildAuth(root,output,files){
  await build({entryPoints:[join(root,assetPath('sign-in.js'))],outfile:join(files,'sign-in.js'),platform:'browser',format:'esm',bundle:true,minify:true});
  await build({entryPoints:[join(root,'deploy/workspace-session.mjs')],outfile:join(files,'workspace-session.js'),platform:'browser',format:'esm',bundle:true,minify:true});
  const entry=join(output,'functions','api','workspace-entry.func');
  const pages=['index.html','office/frame.html','office/transfer.html'];
  for(const page of pages){
    const destination=join(entry,'pages',page);
    await mkdir(dirname(destination),{recursive:true});
    await rename(join(files,page),destination);
  }
  await copyFile(join(files,'call.html'),join(entry,'pages/call.html')).catch(error=>{if(error.code!=='ENOENT')throw error;});
  await copyFile(join(root,assetPath('onboarding.html')),join(entry,'pages/onboarding.html'));
  await copyFile(join(root,assetPath('onboarding.css')),join(files,'onboarding.css'));
  await copyFile(join(root,assetPath('theme.css')),join(files,'theme.css'));
  await copyFile(join(root,assetPath('theme.js')),join(files,'theme.js'));
  await build({entryPoints:[join(root,assetPath('onboarding.js'))],outfile:join(files,'onboarding.js'),platform:'browser',format:'esm',bundle:true,minify:true});
  await writeFile(join(entry,'protected-pages.json'),JSON.stringify(pages));
  await build({entryPoints:[join(root,'deploy/workspace-entry.cjs')],external:['./protected-pages.json'],outfile:join(entry,'index.cjs'),platform:'node',format:'cjs',bundle:true,target:'node22'});
  await writeFile(join(entry,'.vc-config.json'),JSON.stringify({runtime:'nodejs22.x',handler:'index.cjs',launcherType:'Nodejs',shouldAddHelpers:false}));
  const collab=join(output,'functions/api/collab.func');
  await build({entryPoints:[join(root,'deploy/auth-server.cjs')],outfile:join(collab,'auth.cjs'),platform:'node',format:'cjs',bundle:true,target:'node22'});
  await writeFile(join(collab,'index.cjs'),`const handler=require('./handler.cjs').default;
const protectedHandler=require('./auth.cjs').protectedApi(handler);
module.exports=(req,res)=>{
  const url=new URL(req.url,'https://briq.sh');
  const scheduler=url.pathname==='/api/simulation-recovery'||url.searchParams.get('space')==='simulations' &&
    ['recover','continue'].includes(url.searchParams.get('action'))||url.pathname==='/api/agent-schedules'||
    url.searchParams.get('space')==='agents' && url.searchParams.get('action')==='dispatch';
  return req.method==='GET' && scheduler ? handler(req,res) : protectedHandler(req,res);
};`);
  const refresh=join(output,'functions/api/sheet-refresh.func');
  await build({entryPoints:[join(root,'deploy/auth-server.cjs')],outfile:join(refresh,'auth.cjs'),platform:'node',format:'cjs',bundle:true,target:'node22'});
  await writeFile(join(refresh,'index.cjs'),`const handler=require('./handler.cjs').default;
const protectedHandler=require('./auth.cjs').protectedApi(handler);
module.exports=(req,res)=>{
  const action=new URL(req.url,'https://briq.sh').searchParams.get('action');
  // The scheduled handler validates its own scheduler credential.
  return req.method==='GET' && (!action || action==='continue') ? handler(req,res) : protectedHandler(req,res);
};`);
  // Only explicit protected pages precede the filesystem. The workspace
  // fallback must run after Vercel has resolved API functions.
  return pages.map(page=>({src:page==='index.html'?'^/(?:index\\.html)?$':'^/'+page.replace('.','\\.')+'$',dest:'/api/workspace-entry?page='+page}));
}

import {assetPath} from '../server/assets.mjs';
import {buildAuth} from './build-auth.mjs';
import {cp,mkdir,mkdtemp,readdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
import {createHash} from 'node:crypto';

const root=fileURLToPath(new URL('../',import.meta.url));
const directory=process.argv.includes('--vercel-build') ? root : await mkdtemp(join(tmpdir(),'synchronous-preview-'));
const output=join(directory,'.vercel','output');
const files=join(output,'static');
await mkdir(files,{recursive:true});
await build({entryPoints:[join(root,'deploy/upload-client.mjs')],outfile:join(files,'upload-client.js'),format:'esm',platform:'browser',bundle:true,minify:true});
const fn=join(output,'functions','api','collab.func');
await mkdir(fn,{recursive:true});
// Bundle the shipped QuickJS VM with the fixed worker entry point.
await build({entryPoints:[join(root,'server/scout/check-worker.cjs')],outfile:join(fn,'check-worker.cjs'),
  platform:'node',target:'node22',format:'cjs',bundle:true});
// The Framer SDK uses top-level await. Keep it lazy and ESM alongside the CommonJS handler.
await build({entryPoints:['framer-api'],absWorkingDir:root,outfile:join(fn,'framer.mjs'),platform:'node',target:'node22',format:'esm',bundle:true});
const framerPlugin={name:'framer-esm',setup(builder){
  builder.onResolve({filter:/^framer-api$/},()=>({path:'./framer.mjs',external:true}));
}};
await build({entryPoints:[join(root,'deploy','collab.mjs')],outfile:join(fn,'handler.cjs'),platform:'node',target:'node22',format:'cjs',bundle:true,plugins:[framerPlugin]});
await writeFile(join(fn,'index.cjs'),"module.exports=require('./handler.cjs').default;\n");
// Scout uses this handler for up to 150 seconds of background work plus result storage.
await writeFile(join(fn,'.vc-config.json'),JSON.stringify({runtime:'nodejs22.x',handler:'index.cjs',launcherType:'Nodejs',shouldAddHelpers:true,maxDuration:240}));
// Vercel Schedules run every 15 minutes on every plan. `off` restores the daily cron job.
const agentSchedule=process.env.SYNCHRONOUS_AGENT_SCHEDULE || '*/15 * * * *';
if(agentSchedule!=='off'){
  const worker=join(output,'functions','api','agent-worker.func');
  await mkdir(worker,{recursive:true});
  await cp(join(fn,'handler.cjs'),join(worker,'handler.cjs'));
  await cp(join(fn,'framer.mjs'),join(worker,'framer.mjs'));
  await writeFile(join(worker,'index.cjs'),`// The trigger below keeps this function private to Vercel's scheduler.
const {runScheduledAgents}=require('./handler.cjs');
module.exports=async(req,res)=>{
  await runScheduledAgents();
  res.statusCode=200;res.end();
};\n`);
  await writeFile(join(worker,'.vc-config.json'),JSON.stringify({runtime:'nodejs22.x',handler:'index.cjs',launcherType:'Nodejs',shouldAddHelpers:false,maxDuration:300,
    experimentalTriggers:[{type:'schedule/v1beta'}]}));
}

const refresh=join(output,'functions','api','sheet-refresh.func');
await mkdir(refresh,{recursive:true});
await cp(join(fn,'framer.mjs'),join(refresh,'framer.mjs'));
for(const [source,target] of [['sheet-refresh.mjs','handler.cjs'],['sheet-query-worker.cjs','query-worker.cjs']]){
  await build({entryPoints:[join(root,'deploy',source)],outfile:join(refresh,target),plugins:[framerPlugin],platform:'node',target:'node22',format:'cjs',bundle:true});
}
await writeFile(join(refresh,'index.cjs'),"module.exports=require('./handler.cjs').default;\n");
await writeFile(join(refresh,'.vc-config.json'),JSON.stringify({runtime:'nodejs22.x',handler:'index.cjs',launcherType:'Nodejs',shouldAddHelpers:true,maxDuration:120}));
const html=await readFile(join(root,'index.html'),'utf8');
const assets=new Set([...html.matchAll(/(?:src|href)="([\w/.-]+\.(?:js|css))"/g)].map(match=>match[1].replace(/^\//,'')));
for(const name of ['voice-capture.js','scout-coastlines.js','briq-soft-dark.svg','briq-soft-light.svg'])assets.add(name);
for(const asset of assets){
  if(!asset || asset.startsWith('/') || asset.split('/').includes('..'))throw Error('Invalid preview asset path.');
  if(asset.startsWith('vendor/'))continue;
  const dest=join(files,asset);
  await mkdir(dirname(dest),{recursive:true});
  await cp(join(root,assetPath(asset)),dest);
}
await cp(join(root,'vendor'),join(files,'vendor'),{recursive:true});
await build({entryPoints:[join(root,'deploy/query-browser.cjs')],outfile:join(files,'vendor/query/worker.js'),platform:'browser',bundle:true,minify:true});
// Package the browser editors without publishing build scripts or the unused upstream WASM.
const office=join(root,'office');
const officeFiles=(await readdir(office)).filter(name=>/\.(?:js|html|css)$/.test(name));
officeFiles.push('vendor','runtime/workspace-icons.zip','runtime/ribbon.json','runtime/soffice.js','runtime/soffice.data',
  'runtime/soffice.data.js.metadata','runtime/soffice.dark.wasm','runtime/soffice.light.wasm');
await mkdir(join(files,'office','runtime'),{recursive:true});
for(const name of officeFiles)await cp(join(office,name),join(files,'office',name),{recursive:true});
// The runtime loads itself again as a dedicated pthread worker. A conditional
// response without the embedder policy can prevent that worker starting in WebKit.
const runtime=await readFile(join(office,'runtime','soffice.js'));
const runtimeHash=createHash('sha256').update(runtime).digest('hex').slice(0,16);
const runtimeName='soffice.'+runtimeHash+'.js';
await writeFile(join(files,'office','runtime',runtimeName),runtime);
// Stable, content-addressed URLs let repeat visits use the local 58 MB runtime cache.
const binaries=await Promise.all([['wasm','soffice.dark.wasm','application/wasm'],['lightwasm','soffice.light.wasm','application/wasm'],['data','soffice.data','application/octet-stream']].map(async ([key,name,mime])=>{
  const bytes=await readFile(join(office,'runtime',name));
  const hash=createHash('sha256').update(bytes).digest('hex').slice(0,16);
  return {key,name,mime,url:'soffice.'+hash+'.'+name.split('.').pop()};
}));
const binaryAttributes=binaries.map(b=>'data-'+b.key+'="'+b.url+'"').join(' ');
const frameHtml=await readFile(join(office,'frame.html'),'utf8');
const frameScript='<script src="frame.js"';
if(!frameHtml.includes(frameScript))throw Error('The editor bootstrap script is missing.');
await writeFile(join(files,'office','frame.html'),frameHtml.replace(frameScript,'<script data-runtime="runtime/'+runtimeName+'" '+binaryAttributes+' src="frame.js"'));
const meetingOrigin=process.env.SYNCHRONOUS_MEETING_ORIGIN;
const meetingsEnabled=Boolean(meetingOrigin && process.env.SYNCHRONOUS_MEETING_PROXY_SECRET?.length >= 32);
let inviteOrigin=null;
if (meetingsEnabled) {
  const url=new URL(meetingOrigin);
  if(url.protocol!=='https:' || url.origin!==meetingOrigin)throw Error('Use the public HTTPS origin of the meeting host.');
  for(const name of ['call.css','call.js','scout-stage.js','participant.js','participant.css','meeting-attachments.js','call-recorder.js','meeting-speech.js','camera-background.js','meeting-transcript.js','workspace-icons.js','workspace-dialog.js','workspace-dialog.css','zip-store.js'])
    await cp(join(root,assetPath(name)),join(files,name));
  // Advertise short invitations only when their lobby and meeting client match this release.
  if(url.origin==='https://meet.briq.sh'){
    try {
      const signal=AbortSignal.timeout(4000);
      const [lobby,client,current]=await Promise.all([
        fetch(url.origin+'/AAAAAAAAQACAAAAAAAAAAA',{redirect:'error',signal}),
        fetch(url.origin+'/call.js',{redirect:'error',signal}),
        readFile(join(root,assetPath('call.js')),'utf8')
      ]);
      if(lobby.ok && client.ok && (await lobby.text()).includes('id="caption-speaker"') &&
        (await client.text())===current)inviteOrigin=url.origin;
    } catch { /* Keep workspace invitations available during host outages. */ }
  }
  const inviteMeta=inviteOrigin?'<meta name="briq-invite-origin" content="'+inviteOrigin+'">':'';
  const lobby=await readFile(join(root,assetPath('call.html')),'utf8');
  await writeFile(join(files,'call.html'),lobby.replace('<head>','<head>'+inviteMeta+'<meta name="briq-meeting-origin" content="'+url.origin+'">'));
  const organizer=join(output,'functions','api','meeting-organizer.func');
  await mkdir(organizer,{recursive:true});
  await build({entryPoints:[join(root,'deploy','meeting-organizer.cjs')],outfile:join(organizer,'index.cjs'),platform:'node',target:'node22',format:'cjs',bundle:true});
  await writeFile(join(organizer,'.vc-config.json'),JSON.stringify({runtime:'nodejs22.x',handler:'index.cjs',launcherType:'Nodejs',shouldAddHelpers:false,maxDuration:60}));
}
await writeFile(join(files,'preview-mode.js'),'window.synchronousStaticPreview = true;\nwindow.briqNativeMeetings = '+meetingsEnabled+';\nwindow.briqInviteOrigin = '+JSON.stringify(inviteOrigin)+';\nwindow.briqMeetingOrigin = '+JSON.stringify(meetingsEnabled ? meetingOrigin : null)+';\n');
const storageScript='<script src="/account-storage.js" defer>';
if(!html.includes(storageScript))throw Error('The workspace storage script is missing.');
const openingScript='<script src="/office-opening.js"';
const workspaceHtml=html.replace(openingScript,'<script data-lightwasm="/office/runtime/'+binaries.find(b=>b.key==='lightwasm').url+'" data-wasm="/office/runtime/'+binaries.find(b=>b.key==='wasm').url+'" src="/office-opening.js"');
await writeFile(join(files,'index.html'),workspaceHtml.replace(storageScript,'<script src="/preview-mode.js" defer></script>\n'+storageScript));
for (const name of ['apple-touch-icon.png','favicon-32.png','favicon.ico','privacy.html','terms.html','legal.css','sign-in.html','sign-in.css','theme.css','theme.js']) await cp(join(root,assetPath(name)),join(files,name));
const authRoutes=await buildAuth(root,output,files);
await writeFile(join(output,'config.json'),JSON.stringify({
  version:3,...(agentSchedule!=='off'?{schedules:{'agent-runs':{schedule:agentSchedule,function:'api/agent-worker'}}}:{}),
  crons:[{path:'/api/sheet-refresh',schedule:'0 7 * * *'},{path:'/api/simulation-recovery',schedule:process.env.SYNCHRONOUS_SIMULATION_RECOVERY_CRON||'0 8 * * *'},
    // The daily cron job stays as a backstop. Leases prevent duplicate runs.
    {path:'/api/agent-schedules',schedule:process.env.SYNCHRONOUS_AGENT_CRON||'0 12 * * *'}],routes:[
    ...(meetingsEnabled ? [
      {src:'^/join/([A-Za-z0-9_-]{22})$',dest:'/api/workspace-entry?page=call.html&meeting=$1'},
      {src:'^/api/meeting-settings$',dest:'/api/meeting-organizer?route=settings'},
      {src:'^/api/meetings/([a-f0-9-]{36}/[a-z-]+(?:/[a-zA-Z0-9_.-]+){0,2})$',dest:'/api/meeting-organizer?route=$1'}
    ] : []),
    {src:'^/api/((?:accounts|calendars|onenote|notion)/[a-z/]+)$',dest:'/api/collab?space=providers&route=$1'},
    {src:'/(.*)',headers:{'Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp'},continue:true},
    {src:'^/office/runtime/soffice\\.'+runtimeHash+'\\.js$',headers:{'Cache-Control':'public, max-age=31536000, immutable','Cross-Origin-Resource-Policy':'same-origin'},continue:true},
    ...binaries.map(({name,mime,url})=>({src:'^/office/runtime/'+url.replaceAll('.','\\.')+'$',dest:'/office/runtime/'+name,
      headers:{'Cache-Control':'public, max-age=31536000, immutable','Content-Encoding':'br','Content-Type':mime,'Cross-Origin-Resource-Policy':'same-origin'}})),
    {src:'/office/transfer\\.html$',headers:{'Cross-Origin-Opener-Policy':'unsafe-none'},continue:true},
    {src:'/office/runtime/soffice\\.(?:dark|light)\\.wasm$',headers:{'Content-Encoding':'br','Content-Type':'application/wasm'},continue:true},
    {src:'/office/runtime/soffice\\.data$',headers:{'Content-Encoding':'br','Content-Type':'application/octet-stream'},continue:true},
    {src:'^/api/simulation-recovery$',dest:'/api/collab?space=simulations&action=recover'},
    {src:'^/api/agent-schedules$',dest:'/api/collab?space=agents&action=dispatch'},
    ...authRoutes,{handle:'filesystem'},
    {src:'^/((?:[^/.]+/)*[^/.]+)$',dest:'/api/workspace-entry?page=index.html'}
  ]
},null,2)+'\n');
console.log(directory);

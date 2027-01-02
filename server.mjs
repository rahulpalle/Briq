import {localJobHistory} from './server/scout/local-job-history.mjs';
import {mediaService} from './server/scout/scout-media.mjs';
import {localReasoning} from './server/scout/local-reasoning.mjs';
import {assetPath} from './server/assets.mjs';
import {attachAgentSources,createScoutHandler} from './server/scout/scout-server.mjs';
import {providerBridge} from './server/agents/agent-providers.mjs';
import {mkdirSync,writeFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {createCollabApi} from './deploy/collab.mjs';
import {createFsCollabStore} from './deploy/collab-fs.mjs';
import { createShareService } from './server/services/share-service.mjs';
import { createCalendarProviders } from './server/integrations/calendar-providers.mjs';
import { createMeetingService, meetingNetwork } from './server/meetings/meeting-service.mjs';
import {sharedMeetingAnswer,personalMeetingSearch,localMeetingAnswer} from './server/meetings/scout-room.mjs';
import { createServer, request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import { readFile, stat } from 'node:fs/promises';
import { createReadStream, readFileSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {createReportSources} from './server/integrations/report-data-sources.mjs';

const assets = new Set(['meeting-sources.js','scout-stage.js','participant.js','participant.css','snippets.js','database.js','database.css','crm.js','crm.css','workspace-tools.js','tool-controls.js','code-tools.js','simulations.js','agents.js','agent-events.js','agent-automation.js','agent-connect.js','trash-views.js','scout-apps.js','workspace-tools.css','pdf-reader.js','vendor/pdf/pdf.min.mjs','vendor/pdf/pdf.worker.min.mjs','vendor/pdf/LICENSE','rail-choices.js','calls.js','rail-flyout.js','preview-shell.js','scout-live-views.js','scout-live-workflows.js','scout-live-pane.js','scout-live-views.css','scout-live-mail.js','scout-live-mail.css','scout-voice.js','scout-voice.css','voice-capture.js','briq-soft-light.svg','briq-soft-dark.svg','preview-shell.css','inbox-views.js','inbox-views.css','library-preview.css','communication-preview.css','agenda-preview.css',
  'shared-edit-merge.js','file-access.js','live-collab.js','scout-board.js','scout-finance.js','scout-file-edit.js','scout-drafts.js', 'scout-inline.js','scout-canvas-math.js','scout-film.js','scout-canvas.js','scout-visuals.js','scout-coastlines.js', 'scout-timeline.js', 'scout-timeline.css', 'scout-math.css', 'scout-format.js', 'scout-math.js', 'attachment-cards.css','attachment-cards.js','scout-attachments.js','scout-utilities.js','scout-media.js', 'scout-agent.js','scout-audit.js','scout-runs.js','scout-activity.js','scout-changes.js','scout-editors.js','scout-review.js','scout-work.js','scout-notifications.js','scout-memory.js','scout-catalog.js','scout-connectors.js','financial-planning.js',
  'messages.js', 'public-collab.js', 'whiteboards.js', 'office-connections.js', 'query-data.js', 'vendor/query/worker.js', 'vendor/scout/worker.js', 'slide-media.js', 'vendor/mail/postal-mime-4.2.1.js', 'vendor/mail/LICENSE.txt', 'vendor/mail/icloud.jpeg', 'vendor/mail/yahoo.jpeg', 'vendor/mail/proton.jpeg',
  'slide-templates.js', 'brand-kits.js', 'office/fonts.js', 'meeting-tasks.js', 'meeting-recap.js',
  'apple-touch-icon.png','favicon-32.png','favicon.ico','vendor/briq-tab.svg', 'vendor/briq-mark.svg', 'workspace-icons.js', 'office/runtime/workspace-icons.zip', 'office/vendor/images_sifr_dark.zip', 'office/vendor/SIFR-LICENSE.txt',
  'vendor/fonts/dm-sans.woff2', 'vendor/fonts/manrope.woff2', 'vendor/fonts/plus-jakarta-sans.woff2', 'vendor/fonts/space-grotesk.woff2', 'vendor/fonts/work-sans.woff2', 'vendor/fonts/nunito.woff2', 'vendor/fonts/sora.woff2', 'vendor/fonts/roboto.woff2', 'vendor/fonts/open-sans.woff2', 'vendor/fonts/montserrat.woff2', 'vendor/fonts/source-sans-3.woff2', 'vendor/fonts/playfair-display.woff2', 'vendor/fonts/lora.woff2', 'vendor/fonts/source-serif-4.woff2', 'vendor/fonts/jetbrains-mono.woff2', 'vendor/fonts/fira-code.woff2',
  'account-storage.js', 'assistant-actions.js', 'scout-passage-model.js', 'scout-evidence.js', 'scout-knowledge.js', 'workspace-settings.js', 'billing-charts.js', 'billing-charts.css', 'preferences.js', 'preferences.css', 'office-package.js', 'vendor/math/load-renderer.js', 'vendor/math/tex-svg-3.2.2.js', 'vendor/math/LICENSE', 'vendor/plugin-icons.js', 'vendor/scout-source-icons.js', 'vendor/plugin-directory.js', 'vendor/plugin-directory-icons.js', 'vendor/PLUGIN-ICONS.txt', 'vendor/fonts/inter.woff2', 'vendor/fonts/inter.ttf', 'vendor/fonts/Inter-OFL.txt', 'vendor/fonts/instrument-sans.ttf', 'vendor/fonts/OFL.txt', 'vendor/calendar/fullcalendar-6.1.19.js', 'vendor/calendar/ical-2.2.1.js',
  'meeting-links.js', 'meeting-exit.js', 'meeting-exit.css', 'workspace-dialog.js', 'workspace-dialog.css', 'zip-store.js', 'call.html', 'meeting-attachments.js','call-recorder.js','meeting-speech.js','camera-background.js','vendor/meeting/vision_wasm_nosimd_internal.wasm','vendor/meeting/vision_wasm_nosimd_internal.js','vendor/meeting/selfie.tflite','vendor/meeting/vision_wasm_internal.wasm','vendor/meeting/vision_wasm_internal.js','vendor/meeting/vision_bundle.mjs', 'call.js', 'call.css', 'meeting-transcript.js', 'index.html', 'sign-in.html', 'sign-in.css', 'sign-in.js', 'privacy.html', 'terms.html', 'legal.css', 'style.css', 'theme.css', 'theme.js', 'csv.js', 'workspace.js', 'notes.js', 'meetings.js', 'forms.js', 'office-editors.js',
  'chart-visual-options.js', 'chart-data.js', 'charts.js', 'charts.css', 'vendor/charts/echarts-6.0.0.min.js', 'vendor/charts/xlsx-0.20.3.min.js',
  'mail-tag-criteria.js',
  'chats.js', 'share-activity.js', 'recovery.js', 'projects.js', 'sharing.js', 'form-questions.js', 'office-export.js', 'document-merge.js', 'office-opening.js', 'native-office.js', 'office/frame.html', 'office/frame.js', 'office/player.js', 'office/animation-program.js', 'office/ribbon.js', 'office/validation.js', 'office/choice-dialog.js', 'office/choice-controls.js', 'office/editor-navigation.js', 'office/frame.css', 'office/runtime/ribbon.json', 'office/transfer.html', 'office/transfer.js', 'office/thread.js', 'office/editor-theme.js', 'office/vendor/zeta.js', 'plugins.js', 'connected-calendars.js', 'cloud-workspace.js', 'calendar.js', 'assistant.js', 'workspace-navigation.js', 'dashboard.js','dashboard.css','workspace-search.js', 'library-previews.js', 'app.js'
]);
const types = { png:"image/png", ico:"image/x-icon", jpeg:'image/jpeg', mjs:'text/javascript', wasm:'application/wasm', svg:'image/svg+xml', zip:'application/zip', ttf:'font/ttf', woff2:'font/woff2', txt:'text/plain; charset=utf-8', json: 'application/json', html: 'text/html; charset=utf-8', css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8' };
export function createWorkspaceHandler({
  realtimeVoice=false,
  persistScoutJobs=process.env.SCOUT_LOCAL_JOB_HISTORY==='1',
  mediaKey=process.env.SCOUT_MEDIA_GEMINI_KEY,mediaQuery,
  reasoningPort=process.env.SCOUT_LOCAL_REASONING_PORT,reasoningKey=process.env.SCOUT_LOCAL_REASONING_KEY,
  workspaceOrigin,
  meetingOrigin=workspaceOrigin ? null : process.env.SYNCHRONOUS_MEETING_ORIGIN,
  meetingProxySecret=process.env.SYNCHRONOUS_MEETING_PROXY_SECRET,
  apiKey = process.env.OPENAI_API_KEY,
  anthropicKey = process.env.ANTHROPIC_API_KEY,
  geminiKey = process.env.GEMINI_API_KEY,
  models = (process.env.SYNCHRONOUS_MODELS ?? '').split(',').map(value => value.trim()).filter(Boolean),
  calendarOptions, assistantGrants,
  shareService = createShareService(),
  queryModel = fetch, assistantUsage, reportSourceConfig=process.env.SYNCHRONOUS_REPORT_SOURCES,
  reportSources=createReportSources(reportSourceConfig), scheduledReportSource,
  meetingNetworkConfig=meetingNetwork(),
  meetingArchiveDirectory=process.env.SYNCHRONOUS_MEETING_ARCHIVE_DIR || '.synchronous-data/meeting-archives',
  collabDirectory=process.env.SYNCHRONOUS_COLLAB_DIR || '.synchronous-data/collab',
  agentScheduler=false,agentFetch
} = {}) {
  const media=!workspaceOrigin && mediaService(mediaKey,mediaQuery);
  const reason=!workspaceOrigin && localReasoning(reasoningPort,reasoningKey);
  const assistant=createScoutHandler({localReasoning:reason,apiKey,anthropicKey,geminiKey,models,assistantGrants,queryModel,assistantUsage,
    secure:workspaceOrigin?.startsWith('https:'),fetchPage:agentFetch});
  const calendars = createCalendarProviders({...calendarOptions,workspaceOrigin});
  const bridge=providerBridge({handle:calendars,origin:workspaceOrigin || 'http://127.0.0.1'});
  let deviceCookie;
  const cookieOf=from=>/(?:^|;\s*)(sync_cal=[A-Za-z0-9_-]+)/.exec(from?.headers?.cookie || '')?.[1];
  const agentProviders=(owner,from)=>{
    if(owner!=='local')return calendarOptions?.grants?bridge(owner):null;
    const cookie=cookieOf(from) || deviceCookie;
    return cookie?bridge(undefined,cookie):null;
  };
  agentProviders.remember=(owner,from)=>{if(owner==='local')deviceCookie=cookieOf(from) || deviceCookie;};
  const configuredKey=(calendarOptions?.env || process.env).SYNCHRONOUS_PROVIDER_KEY;
  let agentKey=/^[0-9a-f]{64}$/i.test(configuredKey || '')?Buffer.from(configuredKey,'hex'):null;
  // Shared servers need an operator key. A single-device server keeps its own beside its data.
  const loadKey=()=>{
    if(agentKey || workspaceOrigin)return agentKey;
    const file=join(collabDirectory,'agent-key');
    mkdirSync(collabDirectory,{recursive:true});
    try{writeFileSync(file,randomBytes(32).toString('hex'),{mode:0o600,flag:'wx'});}catch(error){if(error.code!=='EEXIST')throw error;}
    return agentKey=Buffer.from(readFileSync(file,'utf8').trim(),'hex');
  };
  const history=!workspaceOrigin && persistScoutJobs && localJobHistory(collabDirectory,loadKey);
  const collabApi=createCollabApi(createFsCollabStore(collabDirectory),{local:true,mailSession:calendars.hasSession,cookie:'synchronous-local-chat',secure:false,scout:assistant,agentScheduler,agentProviders,agentKey:loadKey,agentFetch});
  const collab=collabApi.handler;
  attachAgentSources(assistant,(req,ids,zone)=>collabApi.agentSchedules.sources(req.workspaceAccount || 'local',ids,zone,req));
  const meetings = createMeetingService({askShared:sharedMeetingAnswer(assistant,models,{apiKey,anthropicKey,geminiKey})||localMeetingAnswer(reason),
    ...meetingNetworkConfig,archiveDirectory:meetingArchiveDirectory,apiKey,transcribeFetch:queryModel});
  const remoteMeetings=meetingOrigin ? new URL(meetingOrigin) : null;
  if(remoteMeetings && (remoteMeetings.origin!==meetingOrigin ||
    !(remoteMeetings.protocol==='https:' || remoteMeetings.protocol==='http:' && ['127.0.0.1','localhost'].includes(remoteMeetings.hostname)) ||
    !meetingProxySecret || meetingProxySecret.length<32)){
    throw Error('Configure a meeting service origin and a meeting proxy secret of at least 32 characters.');
  }
  return async function handle(request, response) {
    const reply = (status, value) => {
      response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      response.end(JSON.stringify(value));
    };
    const host = request.headers.host ?? '';
    if (workspaceOrigin ? (host !== new URL(workspaceOrigin).host || request.headers.origin && request.headers.origin !== workspaceOrigin) : (!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host) ||
        (request.headers.origin && request.headers.origin !== 'http://' + host))) {
      return reply(403, { error: 'Open Synchronous from its local server.' });
    }
    const pathname = (request.url ?? '/').split('?')[0];
    const localSession=!workspaceOrigin && pathname==='/workspace-session.js';
    if((pathname==='/sign-in.js' || localSession) && ['GET','HEAD'].includes(request.method)){
      const {build}=await import('esbuild');
      const bundle=await build({entryPoints:[fileURLToPath(new URL(localSession?'./deploy/workspace-session.mjs':'./src/features/auth/sign-in.js',import.meta.url))],bundle:true,format:'esm',platform:'browser',write:false});
      response.writeHead(200,{'Content-Type':'application/javascript','Cache-Control':'no-store'});
      return response.end(bundle.outputFiles[0].contents);
    }
    if(pathname==='/api/report-sources' || pathname.startsWith('/api/report-sources/'))return reportSources.handle(request,pathname,reply,scheduledReportSource);
    if (pathname.startsWith('/shared/') || pathname.startsWith('/api/shares/')) return shareService(request,response,pathname);
    if ((pathname.startsWith('/api/calendars/') || pathname.startsWith('/api/onenote/') || pathname.startsWith('/api/notion/') || pathname.startsWith('/api/accounts/'))) return calendars(request,response,pathname);
    if (pathname === '/api/meeting-settings' && request.method === 'GET') {
      let participant=!!meetingNetworkConfig.meetingParticipant;
      if(remoteMeetings){
        participant=false;
        try{
          const settings=await fetch(new URL('/api/meeting-settings',remoteMeetings),{redirect:'error',signal:AbortSignal.timeout(1800)});
          participant=settings.ok&&(await settings.json()).participant===true;
        }catch{ /* The meeting lobby still works without Scout. */ }
      }
      return reply(200,{origin:remoteMeetings?.origin || null,...(participant?{participant:true}:{})});
    }
    // Only the loopback preview can pair a room with the host's Chat session.
    // The HttpOnly Chat cookie stays scoped to /api/assistant.
    if(!workspaceOrigin&&!remoteMeetings&&meetingNetworkConfig.meetingParticipant?.localWeb&&
      request.method==='POST'&&request.headers.origin==='http://'+host&&/^\/api\/assistant\/meeting-web\/[a-f0-9-]{36}$/.test(pathname)){
      request.meetingWeb=await personalMeetingSearch(assistant,request.headers);
      return meetings(request,response,'/api/meetings/'+pathname.split('/').at(-1)+'/participant');
    }
    if (pathname.startsWith('/api/meetings/')) {
      if(remoteMeetings){
        const organizer=/^\/api\/meetings\/[a-f0-9-]{36}\/(reserve$|participant-plan$|archive(?:\/|$))/i.test(pathname);
        const participant=/^\/api\/meetings\/[a-f0-9-]{36}\/(participant(?:\/[a-f0-9-]{36})?|role|join|events|attendance|admission|cancel-admission|leave|state|signal|ice-servers|chat|caption|speech|transcribe|ask|notes|materials|lock|remove|recording|transcribing|waiting-room|admit|decline|mute|end|assets(?:\/[a-f0-9-]{36})?|recording-file\/[a-f0-9-]{36})$/i.test(pathname);
        if(!organizer && !participant)return reply(404,{error:'Unknown meeting request.'});
        const address=new URL(remoteMeetings.origin+pathname);
        if(address.pathname!==pathname)return reply(400,{error:'Invalid meeting request.'});
        const connect=remoteMeetings.protocol==='https:'?requestHttps:requestHttp;
        const headers=organizer?{'X-Synchronous-Meeting-Proxy':meetingProxySecret}:{};
        if(request.method==='POST' && pathname.endsWith('/join') && request.workspaceAccount){
          headers['X-Synchronous-Meeting-Proxy']=meetingProxySecret;
          headers['X-Briq-Meeting-Account']=request.workspaceAccount;
          if(request.workspaceEmail)headers['X-Briq-Meeting-Email']=encodeURIComponent(request.workspaceEmail);
        }
        for(const name of organizer?['content-type','content-length','x-meeting-archive','authorization','range']:['content-type','content-length','content-range','x-participant','authorization','x-asset-name','x-recording-picture']){
          if(request.headers[name])headers[name]=request.headers[name];
        }
        const remote=connect(address,{method:request.method,headers,timeout:participant?50000:15000},upstream=>{
          for(const name of ['content-type','content-length','content-disposition','content-range','accept-ranges','cache-control','x-content-type-options']){
            if(upstream.headers[name])response.setHeader(name,upstream.headers[name]);
          }
          response.writeHead(upstream.statusCode);
          pipeline(upstream,response).catch(()=>response.destroy());
        });
        remote.on('timeout',()=>remote.destroy());
        remote.on('error',()=>{
          if(response.headersSent)response.destroy();
          else reply(502,{error:'Could not reach the meeting server. Try again.'});
        });
        response.once('close',()=>remote.destroy());
        request.pipe(remote);
        return;
      }
      return meetings(request,response,pathname);
    }
    if(!workspaceOrigin && realtimeVoice && pathname==='/api/scout-voice'){
      const {speakLocally}=await import('./server/scout/scout-stream.mjs');
      return speakLocally(request,reply,apiKey,queryModel);
    }
    if(history && ['/api/assistant/jobs','/api/assistant/job','/api/assistant/cancel-job'].includes(pathname))
      request.scoutJobStore=history;
    if(media && pathname==='/api/assistant/media')return media(request,response,reply);
    if(reason && pathname==='/api/assistant/reason')return reason(request,response,reply);
    if(pathname==='/api/assistant' || pathname.startsWith('/api/assistant/'))
      return assistant(request,response,pathname,reply);
    if(pathname==='/api/collab')return collab(request,response);
    if (pathname === '/office/transfer.html') {
      response.setHeader('Cross-Origin-Opener-Policy', 'unsafe-none');
      response.setHeader('Content-Security-Policy', "default-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'");
    } else response.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    response.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
    if (/^\/office\/runtime\/soffice\.(?:dark\.wasm|light\.wasm|wasm|data|js|data\.js\.metadata)$/.test(pathname) &&
        ['GET', 'HEAD'].includes(request.method)) {
      const path = new URL('.' + pathname, import.meta.url);
      try {
        const { size } = await stat(path);
        const extension = pathname.split('.').at(-1);
        const mime = { wasm: 'application/wasm', data: 'application/octet-stream', js: types.js, metadata: 'application/json' };
        response.writeHead(200, {
          'Content-Type': mime[extension], 'Content-Length': size,
          'Cache-Control': 'private, max-age=86400',
          ...(['wasm', 'data'].includes(extension) ? { 'Content-Encoding': 'br' } : {})
        });
        if (request.method === 'HEAD') response.end();
        else await pipeline(createReadStream(path), response);
      } catch {
        if (!response.headersSent) return reply(404, { error: 'Install the office engine with node office/install.mjs.' });
      }
      return;
    }
    const asset = /^\/join\/[\w-]{22}$/.test(pathname) ? 'call.html' : pathname === '/' || pathname === '/index.html' ? 'index.html' : pathname.slice(1);
    const pdfResource = /^vendor\/pdf\/(standard_fonts|cmaps|iccs|wasm)\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*$/.test(asset);
    const workspaceRoute = !pathname.includes('.') && !/^\/(api|beta|shared|office|vendor)(\/|$)/.test(pathname);
    if ((asset==='index.html' || (workspaceRoute && !assets.has(asset) && !pdfResource)) && ['GET','HEAD'].includes(request.method)) {
      let content = await readFile(new URL('index.html', import.meta.url),'utf8');
      if(!workspaceOrigin){
        const params=new URL(request.url,'http://localhost').searchParams;
        if(pathname==='/' && (params.has('code') || params.has('error'))){
          const callback=new URLSearchParams();
          for(const key of ['code','error','error_description'])if(params.has(key))callback.set(key,params.get(key));
          response.writeHead(302,{Location:'/sign-in.html?'+callback,'Cache-Control':'no-store'});
          return response.end();
        }
        if(request.headers.cookie?.includes('-auth-token')){
          try{
            const {user}=await import('./deploy/auth-server.cjs');
            const account=await user(request,response);
            if(account){
              const identity=JSON.stringify({id:account.id,email:account.email,name:request.briqAccountName}).replace(/</g,'\\u003c');
              content=content.replace('<head>',()=>'<head><script>window.briqIdentity='+identity+'</script><script type="module" src="/workspace-session.js"></script>');
            }
          }catch{
            return reply(503,{error:'Could not verify your Briq session. Retry or open /sign-in.html#logout.'});
          }
        }
      }
      if(realtimeVoice && !workspaceOrigin)content=content.replace('<html lang="en">','<html lang="en" data-scout-live>');
      response.writeHead(200, { 'Content-Type': types.html, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return request.method === 'HEAD' ? response.end() : response.end(content);
    }
    if (request.method !== 'GET' || !(assets.has(asset) || pdfResource)) return reply(404, { error: 'Page not found.' });
    try {
      const content = await readFile(new URL(assetPath(asset), import.meta.url));
      response.writeHead(200, { 'Content-Type': types[asset.split('.').at(-1)] || 'application/octet-stream', 'Cache-Control': asset === 'office/vendor/images_sifr_dark.zip' ? 'private, max-age=86400' : 'no-store', 'X-Content-Type-Options': 'nosniff', ...(asset === 'call.html' ? { 'Content-Security-Policy': "frame-ancestors 'self'", 'Cross-Origin-Resource-Policy': 'same-origin' } : {}) });
      response.end(content);
    } catch (error) {
      if (error.code === 'ENOENT') return reply(404, { error: 'Page not found.' });
      reply(500, { error: 'The page could not be loaded.' });
    }
  };
}

export function publicShareHandler(origin, shareService) {
  return (req,res) => {
    const path = (req.url || '/').split('?')[0];
    if (!path.startsWith('/shared/') || (req.headers.origin && req.headers.origin !== origin)) {
      res.writeHead(404); res.end(); return;
    }
    return shareService(req,res,path,true);
  };
}

function applyEnvFile(file) {
  let text;
  try { text = readFileSync(file, 'utf8'); } catch { return; }
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const split = trimmed.indexOf('=');
    if (split < 1) continue;
    const key = trimmed.slice(0, split).trim();
    let value = trimmed.slice(split + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!process.env[key]) process.env[key] = value;
  }
}

async function startWorkspaceServer(){
  applyEnvFile(fileURLToPath(new URL('./deploy/.env', import.meta.url)));
  const port = Number(process.env.SYNCHRONOUS_PORT ?? 8080);
  const origin = process.env.SYNCHRONOUS_SHARE_ORIGIN;
  if (origin && (new URL(origin).origin !== origin || new URL(origin).protocol !== 'https:')) throw Error('Set SYNCHRONOUS_SHARE_ORIGIN to an HTTPS origin.');
  const shareService = createShareService({origin});
  if (origin) {
    createServer(publicShareHandler(origin,shareService)).listen(Number(process.env.SYNCHRONOUS_SHARE_PORT || 8082),'127.0.0.1');
  }
  const realtimeVoice=process.env.SCOUT_LOCAL_VOICE==='realtime';
  const app=createServer(createWorkspaceHandler({shareService,agentScheduler:true,realtimeVoice}));
  if(realtimeVoice){
    const {attachTranscription}=await import('./server/scout/scout-stream.mjs');
    attachTranscription(app,process.env.OPENAI_API_KEY);
  }
  app.listen(port, '127.0.0.1', () => {
    console.log('Synchronous: http://127.0.0.1:' + port);
  });
}

if(process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url)
  startWorkspaceServer().catch(error=>{console.error(error.message);process.exitCode=1;});

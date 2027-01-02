import {assetPath} from './server/assets.mjs';
// Meeting-only service behind an HTTPS reverse proxy. Workspace files and the assistant are served separately.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createHash,timingSafeEqual} from 'node:crypto';
import {createMeetingService,meetingNetwork} from './server/meetings/meeting-service.mjs';
import {createScoutHandler,hostedScoutModels} from './server/scout/scout-server.mjs';
import {sharedMeetingAnswer} from './server/meetings/scout-room.mjs';
const origin = new URL(process.env.SYNCHRONOUS_MEETING_ORIGIN || 'http://127.0.0.1:8081').origin;
const proxySecret=process.env.SYNCHRONOUS_MEETING_PROXY_SECRET;
if(!proxySecret || proxySecret.length<32)throw Error('Configure SYNCHRONOUS_MEETING_PROXY_SECRET with at least 32 characters.');
const hash=value=>createHash('sha256').update(value).digest();
const proxyDigest=hash(proxySecret);
const workspaceOrigins=new Set(
  (process.env.SYNCHRONOUS_WORKSPACE_ORIGIN || '').split(',').map(value=>value.trim()).filter(Boolean)
);
if(origin==='https://meet.briq.sh'){
  workspaceOrigins.add('https://www.briq.sh');
  workspaceOrigins.add('https://briq.sh');
}
const binaryUpload=/^\/api\/meetings\/[a-f0-9-]{36}\/(?:recording-file\/[a-f0-9-]{36}|assets(?:\/[a-f0-9-]{36})?)$/i;
function meetingCors(requestOrigin){
  if(!requestOrigin || requestOrigin===origin || !workspaceOrigins.has(requestOrigin))return {};
  return {
    'Access-Control-Allow-Origin':requestOrigin,
    'Vary':'Origin',
    'Access-Control-Allow-Methods':'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':'Authorization, Content-Type, Content-Range, X-Participant, X-Asset-Name, X-Recording-Picture',
    'Access-Control-Max-Age':'600'
  };
}
const models=hostedScoutModels(process.env.SYNCHRONOUS_MEETING_ASK_MODEL||process.env.SYNCHRONOUS_MODELS);
const providers={apiKey:process.env.OPENAI_API_KEY,anthropicKey:process.env.ANTHROPIC_API_KEY||process.env.Claudekey,geminiKey:process.env.GEMINI_API_KEY};
const askShared=sharedMeetingAnswer(createScoutHandler({...providers,models}),models,providers);
const handle = createMeetingService({...meetingNetwork(),meetingParticipant:{},archiveDirectory:process.env.SYNCHRONOUS_MEETING_ARCHIVE_DIR || '.synchronous-data/meeting-archives',apiKey:providers.apiKey,askShared,askModel:process.env.SYNCHRONOUS_MEETING_ASK_MODEL});
const assets = new Map([['/meeting-links.js','text/javascript'],['/meeting-exit.js','text/javascript'],['/meeting-exit.css','text/css'],['/theme.js','text/javascript'],['/theme.css','text/css'],['/apple-touch-icon.png','image/png'],['/favicon-32.png','image/png'],['/favicon.ico','image/x-icon'],['/vendor/briq-tab.svg','image/svg+xml'],['/vendor/briq-mark.svg','image/svg+xml'],['/workspace-icons.js','text/javascript'],['/workspace-dialog.js','text/javascript'],['/workspace-dialog.css','text/css'],['/vendor/fonts/instrument-sans.ttf','font/ttf'],['/vendor/fonts/inter.woff2','font/woff2'],['/call.html','text/html'],['/call.css','text/css'],['/attachment-cards.css','text/css'],['/attachment-cards.js','text/javascript'],['/meeting-attachments.js','text/javascript'],['/query-data.js','text/javascript'],['/office-package.js','text/javascript'],['/vendor/pdf/pdf.min.mjs','text/javascript'],['/vendor/pdf/pdf.worker.min.mjs','text/javascript'],['/vendor/charts/xlsx-0.20.3.min.js','text/javascript'],['/call.js','text/javascript'],['/camera-background.js', 'text/javascript'],['/vendor/meeting/vision_wasm_nosimd_internal.wasm', 'application/wasm'],['/vendor/meeting/vision_wasm_nosimd_internal.js', 'text/javascript'],['/vendor/meeting/selfie.tflite', 'application/octet-stream'],['/vendor/meeting/vision_wasm_internal.wasm', 'application/wasm'],['/vendor/meeting/vision_wasm_internal.js', 'text/javascript'],['/vendor/meeting/vision_bundle.mjs', 'text/javascript'],['/meeting-transcript.js','text/javascript'],['/meeting-speech.js','text/javascript'],['/call-recorder.js','text/javascript'],['/zip-store.js','text/javascript']]);
assets.set('/brand-kits.js','text/javascript');
assets.set('/office-export.js','text/javascript');
assets.set('/scout-stage.js','text/javascript');
assets.set('/scout-math.css','text/css');
assets.set('/scout-format.js','text/javascript');
assets.set('/scout-math.js','text/javascript');
assets.set('/scout-timeline.css','text/css');
assets.set('/scout-timeline.js','text/javascript');
assets.set('/vendor/scout-source-icons.js','text/javascript');
assets.set('/vendor/math/load-renderer.js','text/javascript');
assets.set('/vendor/math/tex-svg-3.2.2.js','text/javascript');
assets.set('/participant.js','text/javascript');
assets.set('/participant.css','text/css');
createServer(async (req,res) => {
  const path = req.url.split('?')[0];
  const pathname = /^\/[\w-]{22}$/.test(path) ? '/call.html' : path;
  if(pathname==='/api/meeting-settings' && req.method==='GET'){
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    return res.end(JSON.stringify({origin,participant:true}));
  }
  if (pathname.startsWith('/api/meetings/')) {
    const requestOrigin=req.headers.origin;
    const cors=meetingCors(requestOrigin);
    const workspaceBinary=Boolean(requestOrigin && workspaceOrigins.has(requestOrigin) && binaryUpload.test(pathname));
    if(requestOrigin && requestOrigin!==origin && !workspaceBinary){
      res.writeHead(403,{'Content-Type':'application/json',...cors});
      res.end(JSON.stringify({error:'Open the meeting from Briq.'}));
      return;
    }
    if(req.method==='OPTIONS'){
      res.writeHead(workspaceBinary?204:403,cors);
      res.end();
      return;
    }
    for(const [key,value] of Object.entries(cors))res.setHeader(key,value);
    if(workspaceBinary)res.setHeader('Cross-Origin-Resource-Policy','cross-origin');
    if(/^\/api\/meetings\/[^/]+\/(reserve$|participant-plan$|archive(?:\/|$))/i.test(pathname) &&
      !timingSafeEqual(hash(req.headers['x-synchronous-meeting-proxy'] || ''),proxyDigest)){
      res.writeHead(403,{'Content-Type':'application/json'});
      return res.end(JSON.stringify({error:'Use the organizer workspace to manage this room.'}));
    }
    if(req.method==='POST' && pathname.endsWith('/join') &&
      timingSafeEqual(hash(req.headers['x-synchronous-meeting-proxy'] || ''),proxyDigest)){
      const account=req.headers['x-briq-meeting-account'];
      if(typeof account==='string' && /^[a-f0-9-]{36}$/i.test(account)){
        req.workspaceAccount=account;
        try{req.workspaceEmail=decodeURIComponent(req.headers['x-briq-meeting-email'] || '');}catch{}
      }
    }
    return handle(req,res,pathname);
  }
  if (!['GET','HEAD'].includes(req.method) || !assets.has(pathname)) {res.writeHead(404);res.end();return;}
  try {
    let content = await readFile(new URL(assetPath(pathname.slice(1)),import.meta.url));
    if(pathname==='/call.html')content=content.toString().replace('</head>','<link rel="stylesheet" href="/participant.css"><script defer src="/participant.js"></script></head>');
    res.writeHead(200,{'Content-Type':assets.get(pathname) + '; charset=utf-8','X-Content-Type-Options':'nosniff',
      'Referrer-Policy':'no-referrer','Cache-Control':'no-store','Cross-Origin-Resource-Policy':'cross-origin','Cross-Origin-Embedder-Policy':'require-corp','Content-Security-Policy':"default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; media-src 'self' blob:; object-src 'none'; frame-ancestors 'self' https: http://127.0.0.1:* http://localhost:*; base-uri 'none'"});
    res.end(req.method==='HEAD'?undefined:content);
  } catch {res.writeHead(500);res.end();}
}).listen(Number(process.env.SYNCHRONOUS_MEETING_PORT || 8081),'127.0.0.1',function () {
  console.log('Meeting service listening on 127.0.0.1:' + this.address().port);
});

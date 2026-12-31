// Standalone loopback entry. The normal server never loads the participant UI.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {createWorkspaceHandler} from './server.mjs';
import {hostedScoutModels} from './server/scout/scout-server.mjs';
import {synthesize,closeVoice} from './server/meetings/local-voice.mjs';
export {synthesize};
// Only the preview entry points load credentials. An isolated test room never
// inherits a developer's provider key or spends their search budget.
export function localScoutOptions(env=process.env){
  return {apiKey:env.OPENAI_API_KEY||env.MEETING_SCOUT_KEY||'',
    anthropicKey:env.ANTHROPIC_API_KEY||env.Claudekey||'',geminiKey:env.GEMINI_API_KEY||'',
    models:hostedScoutModels(env.SYNCHRONOUS_MODELS||'')};
}
export function createLocalMeeting({voice=synthesize,enabled=true,apiKey='',...options}={}){
  const handler=createWorkspaceHandler({apiKey,models:apiKey?hostedScoutModels():[],anthropicKey:'',geminiKey:'',meetingOrigin:null,
    meetingNetworkConfig:enabled?{meetingParticipant:{voice,localWeb:true}}:{},...options});
  const server=createServer(async(req,res)=>{
    const host=req.headers.host||'';
    if(!/^(?:127\.0\.0\.1|localhost)(?::\d+)?$/i.test(host)||(req.headers.origin&&req.headers.origin!=='http://'+host))return handler(req,res);
    const path=req.url.split('?')[0];
    if(enabled&&req.method==='GET'&&path==='/api/meeting-settings'){
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      return res.end(JSON.stringify({origin:null,participant:true}));
    }
    if(enabled&&req.method==='GET'&&(/^\/join\/[\w-]{22}$/.test(path)||['/call.html','/scout-stage.js','/participant.js','/participant.css'].includes(path))){
      try{
        const name=path.startsWith('/join/')?'call.html':path.slice(1);
        let content=await readFile(new URL('src/features/meetings/'+name,import.meta.url),'utf8');
        if(name==='call.html')content=content.replace('</head>','<link rel="stylesheet" href="/participant.css"><script defer src="/participant.js"></script></head>');
        res.writeHead(200,{'Content-Type':name.endsWith('.js')?'text/javascript':name.endsWith('.css')?'text/css':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':"frame-ancestors 'self'",'Cross-Origin-Resource-Policy':'same-origin','Cross-Origin-Opener-Policy':'same-origin','Cross-Origin-Embedder-Policy':'require-corp','X-Content-Type-Options':'nosniff'});
        res.end(content);
      }catch{res.writeHead(404);res.end();}
      return;
    }
    return handler(req,res);
  });
  if(enabled){
    server.once('listening',()=>void synthesize('Ready',undefined,true));
    server.once('close',closeVoice);
  }
  return server;
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  createLocalMeeting({enabled:process.env.MEETING_SCOUT==='1',...localScoutOptions()})
    .listen(18476,'127.0.0.1',()=>console.log('http://127.0.0.1:18476/meetings'));
}

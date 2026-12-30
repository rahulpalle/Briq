const https = require('node:https');
const {pipeline} = require('node:stream/promises');
const {user} = require('./auth-server.cjs');

module.exports = async function meetingOrganizer(req, res) {
  const reject = (status, error) => {
    res.writeHead(status, {'Content-Type':'application/json','Cache-Control':'no-store'});
    res.end(JSON.stringify({error}));
  };
  const origin = process.env.SYNCHRONOUS_MEETING_ORIGIN;
  const secret = process.env.SYNCHRONOUS_MEETING_PROXY_SECRET;
  if (!origin || !secret || secret.length < 32) return reject(503,'Meeting service unavailable.');
  const url = new URL(req.url,'https://localhost');
  const route = url.searchParams.get('route');
  if (route === 'settings' && req.method === 'GET') {
    res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
    // Keep the existing lobby usable while the independent meeting host rolls out.
    let participant=false;
    try{
      const response=await fetch(origin+'/api/meeting-settings',{redirect:'error',signal:AbortSignal.timeout(1800)});
      participant=response.ok && (await response.json()).participant===true;
    }catch{}
    return res.end(JSON.stringify({origin,participant}));
  }
  const roomRoute = /^([a-f0-9-]{36})\/(reserve|participant-plan|archive(?:\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)?)?)$/.exec(route || '');
  // Participant requests must never receive organizer privileges or workspace cookies.
  const participant=/^[a-f0-9-]{36}\/(participant(?:\/[a-f0-9-]{36})?|role|join|events|attendance|admission|cancel-admission|leave|state|signal|ice-servers|chat|caption|speech|transcribe|ask|notes|materials|lock|remove|recording|transcribing|waiting-room|admit|decline|mute|end|assets(?:\/[a-f0-9-]{36})?|recording-file\/[a-f0-9-]{36})$/.test(route);
  if ((!roomRoute && !participant) || route.includes('..')) return reject(404,'Unknown meeting request.');
  const reserve = roomRoute && ['reserve','archive/scout/start','archive/scout/stop'].includes(roomRoute[2]);
  if (participant || roomRoute?.[2]==='participant-plan' ? !['GET','POST'].includes(req.method) : req.method !== (reserve ? 'POST' : 'GET')) return reject(405,'Unsupported method.');
  if (req.method === 'POST' && req.headers.origin !== 'https://' + req.headers.host) return reject(403,'Open the meeting from Briq.');
  const headers = participant ? {} : {'X-Synchronous-Meeting-Proxy':secret};
  if (participant && route.endsWith('/join') && req.method==='POST') {
    try {
      const account=await user(req,res);
      if(account){
        headers['X-Synchronous-Meeting-Proxy']=secret;
        headers['X-Briq-Meeting-Account']=account.id;
        if (account.email && account.email_confirmed_at) {
          headers['X-Briq-Meeting-Email']=encodeURIComponent(account.email);
        }
      }
    } catch {
      return reject(503,'Could not verify your Briq account. Try again.');
    }
  }
  const allowed = participant ? ['content-type','content-length','content-range','x-participant','authorization','x-asset-name','x-recording-picture'] : ['content-type','x-meeting-archive','authorization','range'];
  for (const key of allowed) {
    if (req.headers[key]) headers[key] = req.headers[key];
  }
  const upstream = https.request(origin + '/api/meetings/' + route,{method:req.method,headers,timeout:participant ? 50000 : 15000});
  upstream.on('timeout',()=>upstream.destroy());
  upstream.on('error',()=>res.headersSent ? res.destroy() : reject(502,'Could not reach the meeting server.'));
  upstream.on('response',remote=>{
    for (const key of ['content-type','content-length','content-range','accept-ranges','content-disposition']) {
      if (remote.headers[key]) res.setHeader(key,remote.headers[key]);
    }
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Cache-Control','no-store');
    res.writeHead(remote.statusCode);
    pipeline(remote,res).catch(()=>res.destroy());
  });
  res.on('close',()=>upstream.destroy());
  req.pipe(upstream);
};

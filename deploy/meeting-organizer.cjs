// Guest call traffic goes directly to the meeting host. Only organizer requests
// pass through Briq so the proxy credential stays on the server.
const https = require('node:https');
const {pipeline} = require('node:stream/promises');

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
    return res.end(JSON.stringify({origin}));
  }
  const roomRoute = /^([a-f0-9-]{36})\/(reserve|archive(?:\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_.-]+)?)?)$/.exec(route || '');
  if (!roomRoute || route.includes('..')) return reject(404,'Unknown meeting request.');
  const reserve = ['reserve','archive/scout/start','archive/scout/stop'].includes(roomRoute[2]);
  if (req.method !== (reserve ? 'POST' : 'GET')) return reject(405,'Unsupported method.');
  if (reserve && req.headers.origin !== 'https://' + req.headers.host) return reject(403,'Open the meeting from Briq.');
  const headers = {'X-Synchronous-Meeting-Proxy':secret};
  for (const key of ['content-type','x-meeting-archive','range']) {
    if (req.headers[key]) headers[key] = req.headers[key];
  }
  const upstream = https.request(origin + '/api/meetings/' + route,{method:req.method,headers,timeout:15000});
  upstream.on('timeout',()=>upstream.destroy());
  upstream.on('error',()=>res.headersSent ? res.destroy() : reject(502,'Could not reach the meeting server.'));
  upstream.on('response',remote=>{
    for (const key of ['content-type','content-length','content-range','accept-ranges','content-disposition']) {
      if (remote.headers[key]) res.setHeader(key,remote.headers[key]);
    }
    res.setHeader('Cache-Control','no-store');
    res.writeHead(remote.statusCode);
    pipeline(remote,res).catch(()=>res.destroy());
  });
  res.on('close',()=>upstream.destroy());
  req.pipe(upstream);
};

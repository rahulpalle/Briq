// Optional service behind the local or authenticated workspace handler. Never expose the key to the app, accept a
// caller-supplied URL, fetch a generated URL or replay a billable request.
const endpoint='https://generativelanguage.googleapis.com/v1beta/interactions';
const limit=32*1024*1024;
async function readJson(body,max){
  let size=0;
  const chunks=[];
  for await(const part of body){
    size+=part.length;
    if(size>max)throw Error('Too large');
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
function valid(bytes,type){
  if(type==='image/png')return bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  if(type==='image/jpeg')return bytes.length>3 && bytes.readUIntBE(0,3)===0xffd8ff;
  if(type==='image/webp')return bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP';
  return type==='video/mp4' && bytes.toString('ascii',4,8)==='ftyp';
}
export function mediaService(key,query=fetch){
  let busy=false;
  return async (req,res,reply)=>{
    if(req.method==='GET')return reply(200,{available:Boolean(key)});
    if(!key)return reply(503,{error:'No media provider is configured on this server.'});
    if(req.method!=='POST'||req.headers['x-scout-media']!=='reviewed'||!/^application\/json\b/i.test(req.headers['content-type']||''))
      return reply(400,{error:'Review a media prompt first.'});
    let data;
    try{
      if(req.body===undefined || req.body?.getReader)data=await readJson(req,12000);
      else{
        const bytes=Buffer.isBuffer(req.body)?req.body:Buffer.from(typeof req.body==='string'?req.body:JSON.stringify(req.body));
        if(bytes.length<=12000)data=JSON.parse(bytes.toString('utf8'));
      }
    }catch{}
    if(!['image','video'].includes(data?.kind) || typeof data.prompt!=='string' ||
        !data.prompt.trim() || data.prompt.length>1500)return reply(400,{error:'Choose an image or video and a short prompt.'});
    if(busy)return reply(429,{error:'Wait for the current render to finish.'});
    const video=data.kind==='video';
    const control=new AbortController();
    const stop=()=>control.abort();
    busy=true;
    res.once('close',stop);
    try{
      const response=await query(endpoint,{
        method:'POST',redirect:'error',signal:AbortSignal.any([control.signal,AbortSignal.timeout(180000)]),
        headers:{'Content-Type':'application/json','x-goog-api-key':key,'Api-Revision':'2026-05-20'},
        body:JSON.stringify({model:video?'gemini-omni-1.2-flash':'gemini-nano-banana-3',store:false,
          input:data.prompt+(video?'\nCreate an original silent video without music.':'')})
      });
      if(!response.ok)throw Error();
      const result=await readJson(response.body,Math.ceil(limit*4/3)+1048576);
      if(result.status!=='completed')throw Error();
      const part=result.steps.filter(s=>s.type==='model_output').flatMap(s=>s.content)
        .findLast(p=>p.type===data.kind);
      if(!part?.mime_type?.startsWith(data.kind+'/') || typeof part.data!=='string')throw Error();
      const bytes=Buffer.from(part.data,'base64');
      if(bytes.length>limit || !valid(bytes,part.mime_type))throw Error();
      if(control.signal.aborted)return;
      res.writeHead(200,{'Content-Type':part.mime_type,'Content-Length':bytes.length,
        'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(bytes);
    }catch{
      if(!control.signal.aborted)return reply(502,{error:'No usable media came back. Check the provider before retrying.'});
    }finally{
      busy=false;
      res.off('close',stop);
    }
  };
}

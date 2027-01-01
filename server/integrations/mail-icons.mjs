import {parse} from 'tldts';

const cache=new Map();
const shared=/^(gmail|googlemail|hotmail|outlook|live|msn|icloud|me|mac|yahoo|ymail|aol|proton|protonmail|pm|fastmail|gmx|substack|beehiiv|mailchimp|sendgrid|amazonses|constantcontact|list-manage|onmicrosoft|mailgun|buttondown|convertkit|hubspotemail)\./;

async function lookup(domain,token,request){
  const sources=[];
  if(token)sources.push('https://img.logo.dev/'+domain+'?format=png&size=96&fallback=404&token='+encodeURIComponent(token));
  sources.push('https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://'+domain+'&size=64');
  for(const url of sources){
    try{
      const response=await request(url,{redirect:'error',signal:AbortSignal.timeout(2500)});
      if(response.status!==200 || response.headers.get('content-type')?.split(';')[0]!=='image/png'){
        await response.body?.cancel();
        continue;
      }
      const chunks=[];
      let size=0;
      for await(const chunk of response.body){
        size+=chunk.length;
        if(size>65536)break;
        chunks.push(chunk);
      }
      if(size>65536 || size<24)continue;
      const bytes=Buffer.concat(chunks);
      if(bytes.toString('hex',0,8)!=='89504e470d0a1a0a')continue;
      if([16,20].some(offset=>bytes.readUInt32BE(offset)>512 || bytes.readUInt32BE(offset)<12))continue;
      return 'data:image/png;base64,'+bytes.toString('base64');
    }catch{/* Leave initials visible if both services fail. */}
  }
  return null;
}

export async function mailIcon(host,token=process.env.LOGO_DEV_TOKEN,request=fetch){
  if(!host || host.length>253 || !/^[a-z0-9.-]+$/.test(host))return null;
  const {domain,isIcann,isPrivate}=parse(host,{allowPrivateDomains:true});
  if(!domain || !isIcann || isPrivate || shared.test(domain))return null;
  const existing=cache.get(domain);
  if(existing?.expires>Date.now())return existing.value;
  if(cache.size>=512)cache.delete(cache.keys().next().value);
  const entry={expires:Date.now()+300000,value:lookup(domain,token,request)};
  cache.set(domain,entry);
  const icon=await entry.value;
  if(icon)entry.expires=Date.now()+86400000;
  return icon;
}

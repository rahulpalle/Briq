import {parse} from 'tldts';

const cache=new Map();
const homepages=new Map([
  ['myworkdayjobs.com','workday.com'],
  ['afterpay.com','afterpay.com.au'],
  ['gtalumni.org','ramblinwreck.com'],
  ['gatech.edu','ramblinwreck.com']
]);
const shared=/^(gmail|googlemail|hotmail|outlook|live|msn|icloud|me|mac|yahoo|ymail|aol|proton|protonmail|pm|fastmail|gmx|substack|beehiiv|mailchimp|sendgrid|amazonses|constantcontact|list-manage|onmicrosoft|mailgun|buttondown|convertkit|hubspotemail)\./;

// Read the encoded dimensions. CDN size parameters are only hints.
function dimensions(bytes,type){
  if(type==='image/png'){
    if(bytes.toString('hex',0,8)!=='89504e470d0a1a0a')return;
    return [bytes.readUInt32BE(16),bytes.readUInt32BE(20)];
  }
  if(bytes.readUInt16BE(0)!==0xffd8 || bytes.readUInt16BE(bytes.length-2)!==0xffd9)return;
  for(let i=2;i+9<bytes.length;){
    if(bytes[i++]!==255)return;
    while(bytes[i]===255)i++;
    const marker=bytes[i++];
    if(marker===0xda || i+7>bytes.length)return;
    const length=bytes.readUInt16BE(i);
    if(length<2 || i+length>bytes.length)return;
    if([0xc0,0xc1,0xc2].includes(marker) && length>=8)return [bytes.readUInt16BE(i+5),bytes.readUInt16BE(i+3)];
    i+=length;
  }
}

async function candidate(url,request){
  try{
    const response=await request(url,{redirect:'error',signal:AbortSignal.timeout(2200)});
    const type=response.headers.get('content-type')?.split(';')[0];
    const placeholder=url.startsWith('https://icon.horse/') && response.headers.get('x-icon-fallback')!=='false';
    if(placeholder || response.status!==200 || !['image/png','image/jpeg'].includes(type)){
      await response.body?.cancel();
      return;
    }
    const chunks=[];
    let size=0;
    for await(const chunk of response.body){
      size+=chunk.length;
      if(size>98304)return;
      chunks.push(chunk);
    }
    if(size<24)return;
    const bytes=Buffer.concat(chunks);
    const shape=dimensions(bytes,type);
    if(!shape || shape.some(n=>n<12 || n>512))return;
    return {pixels:Math.min(...shape),icon:'data:'+type+';base64,'+bytes.toString('base64')};
  }catch{/* Keep any working lower-resolution candidate. */}
}

async function lookup(domain,token,request){
  const favicon=(host,size)=>'https://t2.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&url=https://'+host+'&size='+size;
  const primary=[favicon(domain,256)];
  if(token)primary.unshift('https://img.logo.dev/'+domain+'?format=png&size=256&fallback=404&token='+encodeURIComponent(token));
  let best;
  for(const batch of [primary,[favicon('www.'+domain,128),favicon(domain,64)]]){
    for(const item of await Promise.all(batch.map(url=>candidate(url,request)))){
      if(item && (!best || item.pixels>best.pixels))best=item;
    }
    if(best?.pixels>=128)break;
  }
  if(!best || best.pixels<96){
    const alternative=await candidate('https://icon.horse/icon/'+domain,request);
    if(alternative && (!best || alternative.pixels>best.pixels))best=alternative;
  }
  return best?.icon || null;
}

export async function mailIcon(host,token=process.env.LOGO_DEV_TOKEN,request=fetch){
  if(!host || host.length>253 || !/^[a-z0-9.-]+$/.test(host))return null;
  const {domain:root,isIcann,isPrivate}=parse(host,{allowPrivateDomains:true});
  if(!root || !isIcann || isPrivate || shared.test(root))return null;
  const domain=homepages.get(root) || root;
  const existing=cache.get(domain);
  if(existing?.expires>Date.now())return existing.value;
  if(cache.size>=256)cache.delete(cache.keys().next().value);
  const entry={expires:Date.now()+300000,value:lookup(domain,token,request)};
  cache.set(domain,entry);
  const icon=await entry.value;
  if(icon)entry.expires=Date.now()+86400000;
  return icon;
}

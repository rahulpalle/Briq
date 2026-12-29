import {lookup} from 'node:dns/promises';
import {request as httpsRequest} from 'node:https';
import {BlockList,isIP} from 'node:net';

// Outbound requests for agents. Each hop resolves once and connects to that
// checked address, so a second DNS answer cannot redirect it inward.
const privateV4=new BlockList();
for(const subnet of ['0.0.0.0/8','10.0.0.0/8','100.64.0.0/10','127.0.0.0/8','169.254.0.0/16','172.16.0.0/12','192.0.0.0/24',
  '192.0.2.0/24','192.88.99.0/24','192.168.0.0/16','198.18.0.0/15','198.51.100.0/24','203.0.113.0/24','224.0.0.0/3']){
  const [address,bits]=subnet.split('/');
  privateV4.addSubnet(address,Number(bits),'ipv4');
}
// Only global unicast IPv6 is reachable, which excludes mapped, NAT64 and local ranges.
const globalV6=new BlockList();
globalV6.addSubnet('2000::',3,'ipv6');
const reservedV6=new BlockList();
for(const [address,bits] of [['2001::',23],['2001:db8::',32],['2002::',16],['3fff::',20]])reservedV6.addSubnet(address,bits,'ipv6');

export function publicAddress(ip){
  const family=isIP(ip);
  if(family===4)return !privateV4.check(ip,'ipv4');
  if(family===6)return !ip.includes('%') && globalV6.check(ip,'ipv6') && !reservedV6.check(ip,'ipv6');
  return false;
}
const refused=()=>Object.assign(Error('That page address is not allowed.'),{status:400});
const hostOf=url=>url.hostname.replace(/^\[|\]$/g,'').replace(/\.+$/,'').toLowerCase();

async function resolvePublic(value,offline=false){
  const raw=String(value || '').trim();
  let url;
  try{url=new URL(raw);}catch{throw Object.assign(Error('Enter a public https page.'),{status:400});}
  if(url.protocol!=='https:')throw Object.assign(Error('Only public https pages can be read.'),{status:400});
  if(url.username || url.password || url.port || raw.length>2048)throw refused();
  const host=hostOf(url);
  const literal=isIP(host);
  if(!host || !literal && (!host.includes('.') || /(^|\.)(localhost|local|internal|lan|home\.arpa|onion|test|invalid)$/.test(host)))throw refused();
  let rows;
  if(literal)rows=[{address:host,family:literal}];
  else if(offline)rows=[{address:'',family:4}];
  else{
    let timer;
    try{rows=await Promise.race([lookup(host,{all:true}),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('timeout')),5000);})]);}
    catch{throw Object.assign(Error('That website could not be found.'),{status:400});}
    finally{clearTimeout(timer);}
  }
  if(!rows.length || !(offline && !literal) && rows.some(row=>!publicAddress(row.address)))throw refused();
  url.hash='';
  return {url,target:rows.find(row=>row.family===4) || rows[0]};
}
export async function assertPublicUrl(value){return (await resolvePublic(value)).url;}

async function pinnedRequest({url,target},{method='GET',headers={},body,signal,limit}){
  return new Promise((resolve,reject)=>{
    const req=httpsRequest(url,{method,agent:false,signal,family:target.family,
      lookup:(_host,options,done)=>options?.all?done(null,[target]):done(null,target.address,target.family),
      headers:{'user-agent':'BriqAgent/1.0 (+https://www.briq.sh)','accept-encoding':'identity',...headers,
        ...(body!==undefined?{'content-length':Buffer.byteLength(body)}:{})}},response=>{
      const status=response.statusCode || 0,chunks=[];
      const answer=truncated=>({status,ok:status>=200 && status<300,headers:{get:name=>{
        const found=response.headers[name.toLowerCase()];return Array.isArray(found)?found.join(', '):found ?? null;}},
        truncated,bytes:Buffer.concat(chunks)});
      if([301,302,303,307,308].includes(status)){resolve(answer(false));response.destroy();return;}
      let size=0,done=false;
      response.on('data',chunk=>{
        if(done)return;
        if(size+chunk.length>limit){
          chunks.push(chunk.subarray(0,limit-size));done=true;
          resolve(answer(true));response.destroy();return;
        }
        size+=chunk.length;chunks.push(chunk);
      });
      response.on('end',()=>{if(!done){done=true;resolve(answer(false));}});
      response.on('error',error=>{if(!done)reject(error);});
      response.on('close',()=>{if(!done)reject(Error('The connection closed early.'));});
    });
    req.on('error',reject);
    req.end(body);
  });
}
async function readLimited(response,limit){
  const chunks=[];let size=0,truncated=false;
  if(response.body)for await(const chunk of response.body){
    const bytes=Buffer.from(chunk);
    if(size+bytes.length>limit){chunks.push(bytes.subarray(0,limit-size));truncated=true;break;}
    size+=bytes.length;chunks.push(bytes);
  }
  return {status:response.status,ok:response.ok,headers:response.headers,truncated,bytes:Buffer.concat(chunks)};
}
function decodeBody(bytes,type){
  const charset=/charset=["']?([\w-]+)/i.exec(type || '')?.[1] || 'utf-8';
  try{return new TextDecoder(charset).decode(bytes);}catch{return bytes.toString('utf8');}
}
// One checked request. Requests that carry credentials never follow redirects.
export async function publicRequest(value,{method='GET',headers,body,follow=method==='GET',limit=2*1024*1024,timeout=12000,fetchPage,signal}={}){
  const overall=AbortSignal.any([AbortSignal.timeout(timeout),...(signal?[signal]:[])]);
  let next=value;
  for(let hop=0;hop<5;hop++){
    // An injected transport never touches the network.
    const resolved=await resolvePublic(next,Boolean(fetchPage));
    let response;
    try{
      response=fetchPage?await readLimited(await fetchPage(resolved.url,{method,headers,body,redirect:'manual',signal:overall}),limit):
        await pinnedRequest(resolved,{method,headers,body,signal:overall,limit});
    }catch{throw Error(overall.aborted?'The website took too long to answer.':'The website could not be reached.');}
    if([301,302,303,307,308].includes(response.status)){
      if(!follow)return {...response,ok:false,status:response.status,url:resolved.url.href,text:''};
      const location=response.headers.get('location');
      if(!location)throw Error('The page redirected without a destination.');
      try{next=new URL(location,resolved.url).href;}catch{throw refused();}
      continue;
    }
    return {...response,url:resolved.url.href,text:decodeBody(response.bytes,response.headers.get('content-type'))};
  }
  throw Error('The page redirected too many times.');
}

const entities={amp:'&',lt:'<',gt:'>',quot:'"',apos:"'",nbsp:' ',ndash:'–',mdash:'—',lsquo:'‘',rsquo:'’',ldquo:'“',rdquo:'”',hellip:'…',
  bull:'•',middot:'·',copy:'©',reg:'®',trade:'™',euro:'€',pound:'£',yen:'¥',cent:'¢',deg:'°',times:'×',minus:'−',shy:'',thinsp:' ',ensp:' ',emsp:' ',zwnj:'',zwj:'',eacute:'é',egrave:'è',uuml:'ü',ouml:'ö',auml:'ä',ccedil:'ç',ntilde:'ñ',aacute:'á',iacute:'í',oacute:'ó',uacute:'ú',szlig:'ß'};
function decode(text){
  return text.replace(/&(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z]{2,8});/gi,(whole,key)=>{
    if(key[0]!=='#')return Object.hasOwn(entities,key.toLowerCase())?entities[key.toLowerCase()]:whole;
    const hex=key[1].toLowerCase()==='x';
    const code=parseInt(key.slice(hex?2:1),hex?16:10);
    return code>0 && code<=0x10ffff && (code<0xd800 || code>0xdfff)?String.fromCodePoint(code):' ';
  });
}

// A single forward pass keeps hostile markup from causing expensive backtracking.
function* tokens(html,source=String(html || '')){
  const lower=source.replace(/[A-Z]+/g,run=>run.toLowerCase());
  let at=0,broken=0,headless=false;
  while(at<source.length){
    const open=source.indexOf('<',at);
    if(open<0){yield {text:source.slice(at)};return;}
    if(open>at)yield {text:source.slice(at,open)};
    if(lower.startsWith('<!--',open)){
      const end=lower.indexOf('-->',open+4);
      if(end<0)return;
      at=end+3;continue;
    }
    if(lower.startsWith('<![cdata[',open)){
      const end=source.indexOf(']]>',open+9);
      if(end<0)return;
      yield {text:source.slice(open+9,end).replace(/&/g,'&amp;')};
      at=end+3;continue;
    }
    let close=source.indexOf('>',open+1);
    if(close<0){yield {text:source.slice(open)};return;}
    // Stop honoring quotes after repeated broken tags, which would otherwise rescan the page each time.
    if(broken<3 && /^[a-z]/i.test(source[open+1]) && /["']/.test(source.slice(open,close))){
      let quote='',ended=false;
      for(let i=open+1;i<source.length;i++){
        const ch=source[i];
        if(quote){if(ch===quote)quote='';}
        else if(ch==='>'){close=i;ended=true;break;}
        else if((ch==='"' || ch==="'") && /=\s*$/.test(source.slice(Math.max(open,i-8),i)))quote=ch;
      }
      if(!ended)broken++;
    }
    const inner=lower.slice(open+1,Math.min(close,open+1000));
    at=close+1;
    const match=/^(\/?)([a-z][a-z0-9:-]*)/.exec(inner);
    if(!match){if(!/^[!?]/.test(inner))yield {text:source.slice(open,close+1)};continue;}
    const name=match[2],closing=Boolean(match[1]);
    if(!closing && ['script','style','svg','noscript','template','textarea','iframe','title','head'].includes(name) && !inner.endsWith('/')){
      const end=name==='head' && headless?-1:lower.indexOf('</'+name,at);
      if(end<0){if(name==='head'){headless=true;continue;}return;}
      if(name==='title')yield {title:source.slice(at,end)};
      if(name==='head'){
        const start=lower.indexOf('<title',at);
        const from=start>=0 && start<end?lower.indexOf('>',start):-1,to=from>=0?lower.indexOf('</title',from):-1;
        if(to>from)yield {title:source.slice(from+1,to)};
      }
      const after=lower.indexOf('>',end);
      if(after<0)return;
      at=after+1;continue;
    }
    yield {name,closing,attrs:inner};
  }
}
const blocks=new Set(['p','div','section','article','main','header','footer','aside','nav','ul','ol','li','table','tr','h1','h2','h3','h4','h5','h6','blockquote','pre','figure','figcaption','dl','dt','dd','form','hr','item','entry']);
const chrome=new Set(['nav','footer','aside','button','select','dialog']);
const asideText=/role=["']?(navigation|banner|contentinfo|complementary)|class=["'][^"']*\b(hatnote|vector-page-titlebar-toc|mw-interlanguage-selector|mw-portlet-lang|mw-editsection|noprint|cookie-banner|sr-only|visually-hidden|screen-reader-text)\b|display:\s*none/;
const inline=text=>decode(text).replace(/\s+/g,' ').trim();
const tidy=text=>text.replace(/[ \t\u00a0]+/g,' ').replace(/ ?\n ?/g,'\n').replace(/\n{3,}/g,'\n\n').trim();

export function pageText(html){
  let out='';
  for(const token of tokens(html)){
    if(token.text!==undefined)out+=decode(token.text).replace(/\s+/g,' ');
    else if(token.name==='br')out+='\n\n';
    else if(token.name==='td' || token.name==='th')out+=' ';
    else if(blocks.has(token.name))out+='\n\n';
  }
  return tidy(out);
}
export function mailText(html){
  let out='';
  for(const token of tokens(String(html || '').slice(0,400000))){
    if(token.text!==undefined)out+=decode(token.text).replace(/\s+/g,' ');
    else if(token.name==='br' || token.closing && blocks.has(token.name))out+='\n';
    else if(token.name==='td' || token.name==='th')out+=' ';
    if(out.length>40000)break;
  }
  return tidy(out);
}
export function pageParagraphs(text){
  return String(text || '').split(/\n\s*\n/).map(part=>part.replace(/\s+/g,' ').trim()).filter(part=>part.length>40).slice(0,20);
}

function extract(html){
  const collect=scope=>{
    let out='',para=null,depth=0,skip=0,skipTag='',ref=0,title='';
    const paras=[];let heading=null,title2='';const before=[];
    const flush=()=>{if(para!==null){const done=para.replace(/\s+/g,' ').trim();if(done.length>40){paras.push(done);before.push(title2);title2='';}}para=null;};
    for(const token of tokens(html)){
      if(token.title!==undefined){title||=inline(token.title.slice(0,2000));continue;}
      if(token.text!==undefined){
        if(scope && !depth || skip || ref)continue;
        const text=decode(token.text).replace(/\s+/g,' ');
        out+=text;if(para!==null)para+=text;if(heading!==null)heading+=text;
        continue;
      }
      const {name,closing,attrs}=token;
      const selfClosed=attrs.trimEnd().endsWith('/');
      if(name===scope){depth+=closing?-1:1;if(scope==='article' && depth<=0)break;depth=Math.max(0,depth);continue;}
      if(scope && !depth)continue;
      if(skip){if(name===skipTag && !selfClosed)skip+=closing?-1:1;continue;}
      if(!closing && !selfClosed && (chrome.has(name) || ['div','section','span','header','ul','ol','table'].includes(name) && asideText.test(attrs))){
        skip=1;skipTag=name;continue;
      }
      if(name==='sup'){if(closing)ref=0;else if(/reference/.test(attrs)){ref=1;continue;}}
      if(name==='table'){
        if(!closing && /infobox|navbox|ambox/.test(attrs)){flush();skip=1;skipTag=name;continue;}
      }
      if(/^h[1-4]$/.test(name)){if(closing){const done=(heading || '').replace(/\s+/g,' ').trim();if(done)title2=done.slice(0,200);heading=null;}else heading='';}
      if(name==='p'){flush();if(!closing)para='';}
      else if(closing && ['div','section','li'].includes(name) || !closing && ['div','ul','ol','table'].includes(name))flush();
      if(name==='br'){out+='\n';if(para!==null)para+=' ';}
      else if(name==='td' || name==='th')out+=' ';
      else if(blocks.has(name))out+='\n\n';
    }
    flush();
    return {title,text:tidy(out),paras,before};
  };
  const whole=collect(null);
  for(const scope of ['main','article']){
    if(!new RegExp('<'+scope+'[\\s>]','i').test(html))continue;
    const part=collect(scope);
    if(part.text.length>300)return {...part,title:whole.title};
  }
  return whole;
}

export async function readPublicPage(value,{fetchPage,signal,from=1,find=''}={}){
  const response=await publicRequest(value,{fetchPage,signal,limit:6*1024*1024,
    headers:{accept:'text/html,application/xhtml+xml,text/plain;q=0.9,application/json;q=0.8,text/csv;q=0.8'}});
  if(!response.ok)throw Error('The page could not be read (HTTP '+response.status+').');
  const type=String(response.headers.get('content-type') || '');
  const html=!type || /text\/html|application\/xhtml/i.test(type);
  if(!html && !/text\/(plain|csv|markdown)|application\/(json|rss\+xml|atom\+xml)|text\/xml|application\/xml/i.test(type))
    throw Error('That address is not a readable page.');
  let {title,text,paras,before=[]}=html?extract(response.text):/xml/i.test(type)?{title:'',text:pageText(response.text),paras:[]}:{title:'',text:response.text.trim(),paras:[]};
  if(!text)throw Error('The page had no readable text.');
  const base={url:response.url,title:(title || new URL(response.url).hostname).slice(0,200)};
  const needle=typeof find==='string'?find.trim().toLowerCase():'';
  if(needle){
    const lines=text.split(/\n+/).map(part=>part.trim()).filter(Boolean).flatMap(part=>part.length>1800?part.match(/[\s\S]{1,1200}/g):[part]);
    const known=new Set(paras);
    const source=[...paras.map((part,index)=>[index+1,part]),...lines.filter(part=>!known.has(part)).map(part=>[0,part])];
    const words=needle.split(/\s+/).filter(word=>word.length>2);
    const hits=source.map(([n,part])=>{const low=part.toLowerCase();return {n,part,score:(low.includes(needle)?5:0)+words.filter(word=>low.includes(word)).length};})
      .filter(hit=>hit.score).sort((a,b)=>b.score-a.score).slice(0,6);
    return {...base,matches:hits.map(hit=>({...(hit.n?{paragraph:hit.n}:{}),text:hit.part.slice(0,1800)}))};
  }
  const first=Math.max(1,Number.isInteger(from)?from:1),prose=paras.reduce((sum,part)=>sum+part.length,0);
  // Pages built from lists and tables keep their layout order.
  if(paras.length<2 || prose<text.length*0.3){
    const offset=(first-1)*12000;
    return {...base,text:text.slice(offset,offset+12000),...(offset+12000<text.length?{moreTextFrom:first+1}:{})};
  }
  const start=Math.min(paras.length,first)-1;
  const paragraphs=[];let budget=9000;
  for(let i=start;i<paras.length && paragraphs.length<25 && budget>0;i++){
    const part=paras[i].slice(0,3000);budget-=part.length;
    paragraphs.push({n:i+1,...(before[i]?{heading:before[i]}:{}),text:part});
  }
  const next=start+paragraphs.length+1,seen=new Set(paras);
  const other=start===0?text.split('\n\n').filter(part=>!seen.has(part)).join('\n').slice(0,3000):'';
  return {...base,paragraphCount:paras.length,paragraphs,...(next<=paras.length?{nextParagraph:next}:{}),...(other?{otherContent:other}:{})};
}

export function agentBundle(raw){
  const clean=String(raw || '').trim().replace(/^```(?:json)?\s*|\s*```$/gi,'');
  if(!clean.startsWith('{'))return null;
  try{
    const bundle=JSON.parse(clean);
    return bundle && typeof bundle.text==='string' && bundle.text.trim()?bundle:null;
  }catch{return null;}
}
export function agentDisplayText(raw){return agentBundle(raw)?.text ?? raw;}

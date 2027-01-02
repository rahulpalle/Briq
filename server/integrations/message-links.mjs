import {parse} from 'tldts';
import {publicRequest,pageText} from '../agents/agent-web.mjs';
import {mailIcon} from './mail-icons.mjs';

const titles=new Map();

// Read only the public page head. Never render markup, scripts or a page's
// suggested destination in the conversation.
function pageHeading(html){
  const head=html.split(/<\/head\s*>|<body\b/i,1)[0]
    .replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,'');
  const clean=value=>pageText(value || '').replace(/[\u202a-\u202e\u2066-\u2069]/g,'')
    .replace(/\s+/g,' ').trim().slice(0,240);
  for(const [tag] of head.matchAll(/<meta\b[^>]{1,2048}>/gi)){
    const attributes=new Map();
    for(const [,name,double,single,bare] of tag.matchAll(/\s+([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))
      attributes.set(name.toLowerCase(),double ?? single ?? bare);
    if(/^(og:title|twitter:title)$/i.test(attributes.get('property') || attributes.get('name'))){
      const title=clean(attributes.get('content'));
      if(title)return title;
    }
  }
  return clean(head.match(/<title\b[^>]*>([^<]*)<\/title\s*>/i)?.[1]);
}

function canRead(url){
  if(url.protocol!=='https:' || url.port || url.username || url.password)return false;
  // Don't consume single-use links, access keys or account actions just
  // because someone opened the conversation.
  const sensitive=/token|secret|password|signature|session|api[_-]?key|^(auth|code|key|sig|ticket|otp)$/i;
  if([...url.searchParams.keys()].some(name=>sensitive.test(name)))return false;
  let path;
  try{path=decodeURIComponent(url.pathname);}catch{return false;}
  return !/(?:^|\/)(?:unsubscribe|sign-?(?:in|out)|log-?(?:in|out)|verify|activate|reset|oauth|confirm|magic-?link|join|accept-invite)\b/i.test(path);
}

async function readHeading(url,fetchPage,redirects=2){
  const response=await publicRequest(url.href,{fetchPage,follow:false,limit:96*1024,timeout:3000,
    headers:{accept:'text/html,application/xhtml+xml','user-agent':'BriqLinkPreview/1.0 (+https://www.briq.sh)'}});
  if(redirects && response.status>=300 && response.status<400 && response.headers.get('location')){
    const next=new URL(response.headers.get('location'),url);
    if(canRead(next) && next.hostname.replace(/^www\./,'')===url.hostname.replace(/^www\./,''))
      return readHeading(next,fetchPage,redirects-1);
  }
  if(!response.ok || !/^(text\/html|application\/xhtml\+xml)\b/i.test(response.headers.get('content-type')))return '';
  const title=pageHeading(response.text);
  return /^(sign in|log in|access denied|just a moment|attention required|robot check|403 forbidden|404 not found|page not found)\b/i.test(title)?'':title;
}

export async function messageLinkPreview(text,{icon=false,fetchPage,lookupIcon=mailIcon}={}){
  if(typeof text!=='string' || text.length>2048 || !/^https?:\/\/[^\s<>"\\]+$/i.test(text))return {};
  let url;
  try{url=new URL(text);}catch{return {};}
  url.hash='';
  const host=url.hostname;
  const site=parse(host,{allowPrivateDomains:true});
  if(!site.domain || !site.isIcann || site.domain==='briq.sh' || url.username || url.password || url.port)return {};
  let title='';
  if(canRead(url)){
    let entry=titles.get(url.href);
    if(!entry || entry.expires<=Date.now()){
      if(titles.size>=512)titles.delete(titles.keys().next().value);
      entry={value:readHeading(url,fetchPage).catch(()=>''),expires:Date.now()+300000};
      titles.set(url.href,entry);
    }
    title=entry.value;
  }
  // The icon service only needs a public hostname, never a shared path or query.
  const [heading,image]=await Promise.all([title,icon && !site.isPrivate?lookupIcon(host).catch(()=>null):null]);
  return {title:heading,icon:image};
}

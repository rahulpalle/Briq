const {readFile} = require('node:fs/promises');
const path = require('node:path');
const {user} = require('./auth-server.cjs');
function profileName(account){
  const metadata=account.user_metadata || {};
  return [metadata.full_name,metadata.name,...(account.identities || []).map(identity=>identity.identity_data?.full_name || identity.identity_data?.name)].find(value=>typeof value==='string' && value.trim())?.trim();
}
module.exports = async function(req,res){
  const url = new URL(req.url,'https://briq.sh');
  const page = url.searchParams.get('page') || 'index.html';
  if(page==='call.html'){
    res.setHeader('Cache-Control','private, no-store');
    const meeting=url.searchParams.get('meeting');
    if(!/^[A-Za-z0-9_-]{22}$/.test(meeting || '')){res.statusCode=404;return res.end();}
    const account=await user(req,res).catch(()=>null);
    if(account){
      res.writeHead(302,{Location:'/meetings/'+meeting});
      return res.end();
    }
    const lobby=await readFile(path.join(__dirname,'pages/call.html'),'utf8').catch(error=>{
      if(error.code!=='ENOENT')throw error;
    });
    if(!lobby){res.statusCode=404;return res.end();}
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(lobby);
  }
  const pages = require('./protected-pages.json');
  if (!pages.includes(page)) {res.statusCode=404;return res.end();}
  const account = await user(req,res);
  if (!account || url.searchParams.has('code') || url.searchParams.has('error')) {
    const target = new URL('/sign-in.html','https://briq.sh');
    for(const key of ['code','error','error_description']) if(url.searchParams.has(key))target.searchParams.set(key,url.searchParams.get(key));
    res.writeHead(302,{Location:target.pathname+target.search});return res.end();
  }
  const onboarding=account.user_metadata?.briq_onboarding?.version!==1;
  if(onboarding && page!=='index.html'){res.writeHead(302,{Location:'/'});return res.end();}
  // Consume the navigation marker once. Supabase has already verified the account.
  const freshLogin=(req.headers.cookie || '').split(';').some(cookie=>cookie.trim()==='__Host-briq-login='+account.id);
  if(freshLogin){
    res.setHeader('Set-Cookie',[].concat(res.getHeader('Set-Cookie') || [],'__Host-briq-login=; Path=/; Secure; SameSite=Lax; Max-Age=0'));
  }else if(onboarding){
    res.writeHead(302,{Location:'/sign-in.html#logout'});
    return res.end();
  }
  let html = await readFile(path.join(__dirname,'pages',onboarding?'onboarding.html':page),'utf8');
  if(page==='index.html'){
    const name=profileName(account);
    const accountData=JSON.stringify({id:account.id,email:account.email,name}).replace(/</g,'\\u003c');
    html=html.replace('<head>',()=>'<head><script>window.briqIdentity='+accountData+'</script>'+(onboarding?'':'<script type="module" src="/workspace-session.js"></script>'));
  }
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Cache-Control','private, no-store');
  res.end(html);
};

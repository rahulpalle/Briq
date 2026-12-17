const {readFile} = require('node:fs/promises');
const path = require('node:path');
const {user} = require('./auth-server.cjs');
module.exports = async function(req,res){
  const url = new URL(req.url,'https://briq.sh');
  const page = url.searchParams.get('page') || 'index.html';
  const pages = require('./protected-pages.json');
  if (!pages.includes(page)) {res.statusCode=404;return res.end();}
  const account = await user(req,res);
  if (!account || url.searchParams.has('code') || url.searchParams.has('error')) {
    const target = new URL('/sign-in.html','https://briq.sh');
    for(const key of ['code','error','error_description']) if(url.searchParams.has(key))target.searchParams.set(key,url.searchParams.get(key));
    res.writeHead(302,{Location:target.pathname+target.search});return res.end();
  }
  let html = await readFile(path.join(__dirname,'pages',page),'utf8');
  if(page==='index.html'){
    const accountData=JSON.stringify({id:account.id,email:account.email}).replace(/</g,'\\u003c');
    html=html.replace('<head>','<head><script>window.briqIdentity='+accountData+'</script><script type="module" src="/workspace-session.js"></script>');
  }
  res.setHeader('Content-Type','text/html; charset=utf-8');res.end(html);
};

// Read-only local monitor. Only aggregate metrics and hashed task IDs are served.
const fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {build}=require('./report.cjs');
const [, ,dir,rawSeed,version='v1',voice='capture']=process.argv;
const seed=Number(rawSeed);
const html=fs.readFileSync(path.join(__dirname,'dashboard.html'),'utf8');
const app=http.createServer((req,res)=>{
  if(req.headers.host!=='127.0.0.1:'+app.address().port || req.method!=='GET' || req.url!=='/'){
    res.writeHead(404);res.end();return;
  }
  try{
    const data=build(dir,seed,version,voice);
    delete data.outcomes;
    const json=JSON.stringify(data).replaceAll('<','\\u003c');
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY',
      'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'"});
    res.end(html.replace('/*DATA*/null',()=>json).replace('<title>','<meta http-equiv="refresh" content="30"><title>'));
  }catch{
    res.writeHead(503,{'Content-Type':'text/plain','Refresh':'15'});
    res.end('Waiting for complete and consistent input files.');
  }
});
app.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+app.address().port+'/'));

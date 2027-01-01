// Standalone loopback demo. No credentials, real microphone, external model,
// outbound delivery or real account connections. All changes live in memory.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {createWorkspaceHandler} from '../server.mjs';
import sampleMail from './scout-live-mail-fixture.cjs';

const assets=createWorkspaceHandler({apiKey:'',anthropicKey:'',geminiKey:'',models:[],meetingOrigin:null,
  calendarOptions:{env:{}},reportSources:{},agentScheduler:false});
const html=(await readFile(new URL('../index.html',import.meta.url),'utf8')).replace('<head>',`<head>
<script>
window.scoutVoiceEnabled=true;
// The loopback demo is isolated from the real workspace. Seed once so manual
// testing can change a record, switch views and see the same edit again.
if(self===top && !localStorage.getItem('scout.demo.ready')){
  const date=new Date(),day=[date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');
  const seed=(key,value)=>{if(localStorage.getItem(key)===null)localStorage.setItem(key,JSON.stringify(value));};
  seed('briq.crm.records.v1.local',[
    {id:'north',kind:'company',name:'Northstar Studio'},
    {id:'noah',kind:'person',name:'Noah Park',email:'noah@example.test',companyId:'north',notes:'Design lead at Northstar Studio.'},
    {id:'mobile',kind:'deal',name:'Mobile redesign',companyId:'north',personId:'noah',amount:24000,currency:'USD',stage:'Proposal'},
    {id:'kickoff',kind:'call',name:'Project kickoff',companyId:'north',personId:'noah',when:day+'T10:00'}
  ]);
  seed('synchronous.records',[
    ['Product sync','13:00','13:30'],['Launch checklist','14:30','15:15'],
    ['Design review with Noah','16:30','17:00'],['Weekly planning','17:15','18:00']
  ].map(([title,start,end],i)=>({title,type:'event',id:'demo'+i,when:day+'T'+start,end:day+'T'+end,allDay:false})));
  seed('synchronous.files',[{id:'project',type:'Folder',name:'Product launch',updated:Date.now(),
    tasks:['Check revised mobile screens','Review the launch checklist','Share notes with Noah','Prepare weekly update'].map((title,i)=>({
      id:'task'+i,title,due:day,description:['Design review','Release checks','Customer follow-up','Weekly planning'][i],
      assignee:'Maya',status:'To do',created:Date.now(),workedAt:Date.now()-1800000*(i+1)
    }))}]);
  localStorage.setItem('scout.demo.ready','true');
}
if(self===top)addEventListener('DOMContentLoaded',function installDemo(){
  const launch=document.querySelector('#scout-voice-launch');
  const call=document.querySelector('#scout-voice');
  if(!launch || !call)return setTimeout(installDemo,100);
  const badge=document.createElement('button');
  badge.textContent='◐';badge.title=badge.ariaLabel='Sample workspace · Switch theme';
  badge.style.cssText='position:absolute;left:92px;width:30px;height:30px;padding:0;color:var(--muted);font:12px system-ui;border-radius:20px;background:var(--surface)';
  const small=matchMedia('(max-width:520px)');
  const fit=()=>{badge.hidden=small.matches;};fit();small.addEventListener('change',fit);
  badge.onclick=()=>synchronousTheme.set(document.documentElement.dataset.theme==='dark'?'light':'dark');
  call.querySelector('header').append(badge);
  const start=document.createElement('button');
  start.textContent='Preview fullscreen Mail';
  start.style.cssText='position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:99999;color:var(--bg);background:var(--text);padding:10px 18px;border-radius:24px;border:none;font:500 14px system-ui;cursor:pointer';
  document.body.append(start);
  start.onclick=()=>{
    launch.click();
    document.querySelector('#scout-call-start').click();
    call.querySelector('.voice-full').click();
    const form=call.querySelector('form'),input=form.querySelector('input');
    const begin=()=>{
      if(!call.open || call.dataset.view!=='Fullscreen')return;
      if(form.hidden){setTimeout(begin,100);return;}
      input.placeholder='Try “Show Mail, CRM, Calendar and Tasks”';
      input.value='Go over my recent emails';
      form.requestSubmit();
    };
    setTimeout(begin,350);
  };
});
</script>`);
const {data,status}=sampleMail();
const drafts=[],sent=[];
function mailbox(action,params,payload){
  const item=data.find(m=>m.id===payload.id);
  const folder=params.get('folder') || 'inbox';
  const q=(params.get('q')||'').toLowerCase();
  switch(action){
    case 'status':return status;
    case 'message':return [...data,...drafts,...sent].find(m=>m.id===params.get('id'));
    case 'list':{
      const rows=folder==='drafts'?drafts:folder==='sent'?sent:data.filter(m=>
        folder==='starred'?m.starred:folder==='all' || (m.folder || 'inbox')===folder);
      return {items:rows.filter(m=>[m.from,m.subject,m.body].join(' ').toLowerCase().includes(q))};
    }
    case 'mark':if(item)item.unread=payload.unread;break;
    case 'archive':if(item)item.folder=payload.undo?'inbox':'archive';break;
    case 'trash':if(item)item.folder='trash';break;
    case 'star':if(item)item.starred=payload.starred;break;
    case 'draft':{
      const id=crypto.randomUUID();
      drafts.unshift({id,draftId:id,date:new Date().toISOString(),from:'maya@example.test',to:payload.to.join(', '),
        subject:payload.subject,body:String(payload.body).replace(/<[^>]*>/g,' '),unread:false});
      return {id};
    }
    case 'send':{
      const i=drafts.findIndex(d=>d.id===payload.id);
      if(i<0)return {ok:false};
      const [draft]=drafts.splice(i,1);
      delete draft.draftId;
      sent.unshift(draft);
      break;
    }
    default:return {};
  }
  return {ok:true,id:payload.id};
}
const server=createServer(async(req,res)=>{
  const host='127.0.0.1:'+server.address().port;
  if(req.headers.host!==host || req.headers.origin && req.headers.origin!=='http://'+host){
    res.writeHead(403);return res.end();
  }
  const url=new URL(req.url,'http://'+host);
  res.setHeader('Cache-Control','no-store');
  res.setHeader('Permissions-Policy','microphone=(), camera=()');
  res.setHeader('Content-Security-Policy',"default-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' data: blob:; frame-ancestors 'self'; form-action 'self'");
  if(!url.pathname.startsWith('/api/')){
    if(req.method==='GET' && /^\/[\w./-]+\.(js|css|woff2|svg|png|ico|webp|gif|jpg|wasm)$/.test(url.pathname))return assets(req,res);
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(html);
  }
  res.setHeader('Content-Type','application/json');
  const json=value=>res.end(JSON.stringify(value));
  try{
    let raw='';
    req.setEncoding('utf8');
    for await(const chunk of req){raw+=chunk;if(raw.length>4000000)throw Error();}
    const payload=raw?JSON.parse(raw):{};
    if(url.pathname.startsWith('/api/accounts/'))return json(mailbox(url.pathname.split('/').pop(),url.searchParams,payload) || {});
    if(url.pathname==='/api/scout-voice' && payload.speak){
      // Keep the real playback timeline for the captioned, silent demo.
      const wav=Buffer.alloc(44+Math.max(32000,Math.min(96000,1000*payload.speak.length)));
      Buffer.from('52494646a40c000057415645666d74201000000001000100803e0000007d00000200100064617461800c0000','hex').copy(wav);
      wav.writeUInt32LE(wav.length-8,4);wav.writeUInt32LE(wav.length-44,40);
      return json({sound:wav.toString('base64')});
    }
    if(url.pathname==='/api/scout-voice')return json({text:'This local demo supports Mail controls only. Try “Open my inbox”.'});
    if(url.pathname==='/api/calendars/status')return json({google:{connected:false,configured:false},outlook:{connected:false,configured:false}});
    if(url.pathname==='/api/meeting-settings')return json({origin:null});
    if(url.pathname==='/api/assistant/models')return json({models:[]});
    res.statusCode=404;
    json({error:'Sample Mail only. No external services are connected.'});
  }catch{res.statusCode=400;json({error:'Invalid preview request.'});}
});
server.listen(Number(process.env.PREVIEW_PORT || 0),'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/chat/new'));

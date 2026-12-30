import {EventEmitter} from 'node:events';
import shared from '../../src/features/agents/agent-events.js';
import {agentBundle,agentDisplayText,readPublicPage} from './agent-web.mjs';
export const {localClock,matchesConditions,dueOccurrence,watchState,detectEvents,baselineOf,changesSince}=shared;

// Read-only tools for unattended agent runs. They only see the snapshot the
// workspace supplied for this agent.
const str=(value,max)=>typeof value==='string'?value.slice(0,max):'';
const num=value=>Number.isFinite(value)?value:0;
const list=(value,max)=>Array.isArray(value)?value.filter(item=>item && typeof item==='object').slice(0,max):[];

export const agentEventNames=['webhook','calendar_added','calendar_soon','crm_changed','form_response','meeting_ended','task_overdue','task_added','task_done','file_created','file_changed','mail_received','message_received'];

const cleanMail=rows=>Array.isArray(rows)?list(rows,40).map(mail=>({id:str(mail.id,1100),box:str(mail.box,128),from:str(mail.from,200),address:str(mail.address,200),
  to:str(mail.to,300),thread:str(mail.thread,300),subject:str(mail.subject,300),date:str(mail.date,40),at:num(mail.at),
  unread:mail.unread===true,starred:mail.starred===true,body:str(mail.body,800)})).filter(mail=>mail.id):null;

export function cleanWorkspace(input){
  const data=input && typeof input==='object'?input:{};
  let budget=260000;
  const files=list(data.files,120).map(file=>{
    const text=str(file.text,Math.min(8000,Math.max(0,budget)));
    budget-=text.length;
    return {id:str(file.id,80),name:str(file.name,200),type:str(file.type,40),folder:str(file.folder,200),
      ...(file.type==="Form"?{responses:num(file.responses)}:{}),created:num(file.created),updated:num(file.updated),text};
  }).filter(file=>file.id);
  return {
    label:str(data.label,200),
    files,
    tasks:list(data.tasks,300).map(task=>({id:str(task.id,80),title:str(task.title,300),board:str(task.board,200),
      status:str(task.status,40) || 'To do',assignee:str(task.assignee,120),due:str(task.due,10),description:str(task.description,400)})).filter(task=>task.id),
    events:list(data.events,200).map(event=>({id:str(event.id,80),title:str(event.title,300),type:str(event.type,20),
      when:str(event.when,40),end:str(event.end,40),startAt:num(event.startAt),endAt:num(event.endAt),
      location:str(event.location,200),notes:str(event.notes,4000)})).filter(event=>event.id),
    mail:cleanMail(data.mail),
    sent:cleanMail(data.sent),
    crm:Array.isArray(data.crm)?list(data.crm,200).map(row=>({id:str(row.id,80),kind:str(row.kind,20),name:str(row.name,200),email:str(row.email,200),
      domain:str(row.domain,200),company:str(row.company,200),person:str(row.person,200),stage:str(row.stage,40),value:str(row.value,60),
      date:str(row.date,40),notes:str(row.notes,400)})).filter(row=>row.name):null,
    messages:Array.isArray(data.messages)?list(data.messages,20).map(room=>({id:str(room.id,80),name:str(room.name,200),
      updated:num(room.updated),unread:num(room.unread),
      items:list(room.items,15).map(item=>({author:str(item.author,120),message:str(item.message,600)}))})).filter(room=>room.id):null,
    ...(Number.isFinite(data.memoryUntil)?{memoryUntil:data.memoryUntil}:{}),
    memories:Array.isArray(data.memories)?data.memories.filter(item=>typeof item==='string').slice(0,10).map(item=>item.slice(0,500)):[]
  };
}

export function cleanMemory(input){
  return list(input,5).map(run=>({at:num(run.at),text:str(run.text,2500)})).filter(run=>run.text);
}

function tool(name,description,properties){
  return {type:'function',name,description,strict:true,
    parameters:{type:'object',additionalProperties:false,required:Object.keys(properties),properties}};
}
const text={type:'string'};
const terms=query=>String(query || '').toLowerCase().split(/\s+/).filter(word=>word.length>1).slice(0,8);
function rank(items,query,fields){
  const words=terms(query);
  if(!words.length)return items;
  return items.map(item=>{
    const hay=fields(item).toLowerCase();
    return [item,words.reduce((score,word)=>score+(hay.includes(word)?1:0),0)];
  }).filter(([,score])=>score).sort((a,b)=>b[1]-a[1]).map(([item])=>item);
}
const fileRef=file=>({id:file.id,name:file.name,type:file.type,folder:file.folder || undefined,
  updated:file.updated?new Date(file.updated).toISOString():undefined});

export const webPageTool=tool('read_web_page','Read the exact text of a public https page, with numbered paragraphs. Use this when the task names a page or asks for a specific passage. Start with from=1. Pass nextParagraph or moreTextFrom as from to read further. find returns only matching passages; use an empty string otherwise.',
  {url:text,from:{type:'integer'},find:text});
export const bounded=value=>{const out=JSON.stringify(value ?? {});return out.length>16000?out.slice(0,16000)+' [truncated]':out;};
const siteOf=url=>url.hostname.replace(/^www\./,'');
const domainPattern=/(?<![\p{L}\p{N}@._-])(?:[\p{L}\p{N}-]{1,63}\.)+\p{L}{2,24}(?:[/?#][^\s"<>`{}|\\]*)?/giu;
const fullPattern=/https?:\/\/[^\s"<>`{}|\\]+/gi;
// Loose matching is safe because only the trusted copy is ever fetched.
function pageKey(url){
  const params=new URLSearchParams(url.search);
  for(const key of [...params.keys()])if(key.startsWith('utm_'))params.delete(key);
  let path=url.pathname;
  try{path=decodeURIComponent(path);}catch{}
  return siteOf(url)+(path.replace(/\/+$/,'')+'?'+params).toLowerCase();
}
function pageUrl(value){
  const raw=String(value ?? '').trim();
  if(!raw || raw.length>2048)return null;
  try{
    const url=new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(raw)?raw:'https://'+raw);
    if(!['https:','http:'].includes(url.protocol))return null;
    url.protocol='https:';url.hash='';
    return url;
  }catch{return null;}
}
function trimAddress(value){
  let out=value;
  for(;;){
    const next=out.replace(/[.,;:!?\]’'”*>_]+$/,'');
    const cut=next.endsWith(')') && next.split(')').length>next.split('(').length?next.slice(0,-1):next;
    if(cut===out)return out;
    out=cut;
  }
}
// Agent instructions travel JSON-encoded inside the prompt.
function writtenText(value){
  return String(value || '').replace(/^\{"name":.*$/m,line=>{
    try{const data=JSON.parse(line);return [data.name,data.instructions,...(data.skills || []).map(skill=>skill.instructions)].join('\n');}
    catch{return line;}
  });
}
// An agent holding private data only opens addresses its owner wrote or a web search cited,
// so text planted in an email or page cannot send that data to another site.
export function pageGuard(written,cited=[]){
  const trusted=new Map(),hosts=new Set(),authored=new Set();
  const allow=(value,own=false)=>{
    const url=pageUrl(value);
    if(!url)return;
    if(own)authored.add(pageKey(url));
    trusted.set(pageKey(url),url.href);
    if(own)hosts.add(siteOf(url));
  };
  const source=writtenText(written);
  for(const match of source.matchAll(fullPattern)){allow(match[0],true);allow(trimAddress(match[0]),true);}
  const rest=source.replace(fullPattern,' ');
  for(const [match] of rest.matchAll(domainPattern))allow(trimAddress(match),true);
  for(const value of cited)allow(value);
  return {
    allow:value=>allow(value),
    resolve(value){const url=pageUrl(value);return url && trusted.get(pageKey(url)) || null;},
    owns(value){const url=pageUrl(value);return Boolean(url && authored.has(pageKey(url)));},
    // Search providers may open addresses in a query, so only owner-written sites keep theirs.
    query(value){
      return value.normalize('NFKC').slice(0,300).replace(/\S+/g,word=>{
        const url=word.includes('.')?pageUrl(trimAddress(word.replace(/^\W*site:|^[(<\["']+/gi,''))):null;
        if(url && hosts.has(siteOf(url)))return trusted.get(pageKey(url)) || url.hostname;
        if(/[/\\]{2}|http/i.test(word))return '';
        return word.replace(/[。｡]/g,'.').replace(/(?<!\d)\.(?=\S)|\.(?=[^\d\s])/g,' ');
      }).replace(/\s+/g,' ').trim();
    }
  };
}
export async function pageResult(args,{fetchPage,signal,guard,retry='Search the web for the page first, or tell the user to include its full address in the assignment.'}={}){
  try{
    let url=args.url;
    if(guard){
      url=guard.resolve(url);
      if(!url)throw Error('To protect private data, this agent only opens page addresses the user wrote or that a web search cited. '+retry);
    }
    const page=await readPublicPage(url,{fetchPage,signal,from:args.from,find:args.find});
    guard?.allow(page.url);
    return bounded(page);
  }
  catch(error){return JSON.stringify({error:error.message || 'The web lookup failed.'});}
}
// sources: [{key,name,topics:{topic:description},read({topic,period,find})}]
export function appTool(sources){
  return tool('read_app','Read live data from an outside app the user connected for this agent. '+
    sources.map(app=>app.key+' is '+app.name+' and offers '+Object.entries(app.topics).map(([topic,about])=>topic+' ('+about+')').join(', ')+'.').join(' ')+
    ' period sets the reporting window. find narrows records or searches titles; use an empty string otherwise.',
    {app:{type:'string',enum:sources.map(app=>app.key)},topic:text,
      period:{type:'string',enum:['today','yesterday','last_24_hours','last_7_days','last_30_days','this_month']},find:text});
}
export async function appResult(sources,args){
  const app=sources.find(item=>item.key===args.app);
  if(!app)return {error:'That app is not connected for this agent.'};
  try{return await app.read(args);}catch(error){return {error:error.status?error.message:app.name+' could not be read right now.'};}
}

export function agentToolbox(workspace,memory,changes,{live,sources=[]}={}){
  // The model sees short references. Provider ids are attached on the server afterwards.
  const refs=new Map(),byId=new Map();
  const refOf=mail=>{
    if(!byId.has(mail.id)){const ref='e'+(refs.size+1);refs.set(ref,mail);byId.set(mail.id,ref);}
    return byId.get(mail.id);
  };
  const tools=[
    tool('search_files','Find workspace files by name, type, folder or content. Use an empty query for the most recently updated files.',{query:text}),
    tool('read_files','Read the contents of up to four workspace files by id.',{ids:{type:'array',items:text}}),
    tool('list_tasks','List tasks. status is open, done, overdue or all. query filters by title, project or assignee; use an empty string for no filter.',
      {status:{type:'string',enum:['open','done','overdue','all']},query:text}),
    tool('read_calendar','Read calendar events and meetings between local dates YYYY-MM-DD. end is exclusive. Includes saved meeting notes.',{start:text,end:text}),
    tool('search_web','Search the public web for current facts, news, or a named page. Give a standalone public question. At most three searches per run, so cover the topic broadly first. Keep private workspace details out of the query.',{query:text}),
    webPageTool
  ];
  if(sources.length)tools.push(appTool(sources));
  if(workspace.mail)tools.push(tool('read_mail','Read up to 20 recent inbox emails. Use an empty query for the latest messages. page is 1 for the first 20 or 2 for older ones. A thread id links an email to related sent mail.',{query:text,page:{type:'integer'}}));
  if(workspace.sent)tools.push(tool('read_sent_mail','Read email the user sent recently, to check whether they replied or are waiting on a reply. Use an empty query for the latest messages.',{query:text}));
  if(live && workspace.mail)tools.push(tool('find_email','Search the whole mailbox, including older and sent email, by sender, subject or keyword.',{query:text}),
    tool('open_email','Open one email in full using its ref from read_mail or find_email.',{ref:text}));
  if(workspace.crm)tools.push(tool('read_crm','Read CRM contacts, companies, deals and logged calls. Use an empty query to list records.',{query:text}));
  if(workspace.messages)tools.push(tool('read_messages','Read recent Briq messages. Use an empty query for the latest conversations.',{query:text}));
  if(memory.length)tools.push(tool('previous_runs','Read this agent’s earlier results and what changed in the workspace since the last run.',{}));
  const brief=({id,box,at,body,to,thread,starred,address,unread,...mail})=>({ref:refOf(workspaceRef.get(id)),...mail,...(address && !mail.from.includes(address)?{address}:{}),
      ...(unread?{unread}:{}),...(to?{to}:{}),...(thread?{thread:threadOf(thread)}:{}),...(starred?{starred}:{}),preview:body.slice(0,240)});
  const workspaceRef=new Map([...(workspace.sent || []),...(workspace.mail || [])].map(mail=>[mail.id,mail]));
  const threads=new Map();
  const threadOf=thread=>{if(!threads.has(thread))threads.set(thread,'t'+(threads.size+1));return threads.get(thread);};
  async function lookup(name,args){
    try{
      if(name==='read_app')return await appResult(sources,args);
      if(name==='find_email'){
        const query=typeof args.query==='string'?args.query.trim():'';
        if(!query)return {error:'Give a search query.'};
        const found=await live.searchMail(query);
        for(const mail of found)if(!workspaceRef.has(mail.id))workspaceRef.set(mail.id,{...mail,outside:true});
        return {total:found.length,mail:found.slice(0,25).map(mail=>brief(workspaceRef.get(mail.id)))};
      }
      if(name==='open_email'){
        const mail=refs.get(args.ref);
        return mail?{ref:args.ref,...await live.message(mail)}:{error:'Use a ref returned by read_mail or find_email.'};
      }
    }catch(error){return {error:error.status?error.message:'Email could not be read right now.'};}
  }
  function call(name,args,today){
    if(name==='search_files'){
      const matches=rank(workspace.files,args.query,file=>[file.name,file.name,file.type,file.folder,file.text].join(' '));
      return {total:matches.length,files:matches.slice(0,20).map(fileRef)};
    }
    if(name==='read_files'){
      const ids=Array.isArray(args.ids)?args.ids.slice(0,4):[];
      return ids.map(id=>{
        const file=workspace.files.find(item=>item.id===id);
        return file?{...fileRef(file),text:file.text || '(No readable text)'}:{id,error:'No file with this id is available to this agent.'};
      });
    }
    if(name==='list_tasks'){
      const status=args.status;
      const tasks=workspace.tasks.filter(task=>status==='all' || status==='done' && task.status==='Done' ||
        status==='overdue' && task.status!=='Done' && task.due && task.due<today ||
        (status==='open' || !['all','done','overdue'].includes(status)) && task.status!=='Done');
      const matches=rank(tasks,args.query,task=>[task.title,task.board,task.assignee,task.description].join(' '));
      return {total:matches.length,tasks:matches.slice(0,60).map(({id,...task})=>task)};
    }
    if(name==='read_calendar'){
      const start=/^\d{4}-\d{2}-\d{2}/.test(args.start)?args.start.slice(0,10):today;
      const end=/^\d{4}-\d{2}-\d{2}/.test(args.end)?args.end.slice(0,10):'9999-12-31';
      // The same date for both ends means that one day.
      const events=workspace.events.filter(event=>event.when.slice(0,10)>=start && (end===start?event.when.slice(0,10)===start:event.when.slice(0,10)<end));
      return {total:events.length,events:events.slice(0,40).map(({id,startAt,endAt,notes,...event})=>({...event,...(notes?{notes}:{})}))};
    }
    if(name==='read_mail'){
      const matches=rank(workspace.mail,args.query,mail=>[mail.from,mail.address,mail.subject,mail.body].join(' '));
      return {total:matches.length,mail:matches.slice(args.page===2?20:0,args.page===2?40:20).map(brief)};
    }
    if(name==='read_sent_mail')return rank(workspace.sent,args.query,mail=>[mail.to,mail.subject,mail.body].join(' ')).slice(0,15).map(brief);
    if(name==='read_crm'){
      const matches=rank(workspace.crm,args.query,row=>Object.values(row).join(' '));
      return {total:matches.length,records:matches.slice(0,40).map(row=>Object.fromEntries(Object.entries(row).filter(([,value])=>value)))};
    }
    if(name==='read_messages')return rank(workspace.messages,args.query,room=>room.name+' '+room.items.map(item=>item.message).join(' ')).slice(0,6)
      .map(({id,updated,...room})=>room);
    if(name==='previous_runs')return {runs:memory.map(run=>({at:new Date(run.at).toISOString(),result:run.text})),changesSinceLastRun:changes};
    return {error:'Unknown tool.'};
  }
  const searchable=new Set(['read_app','find_email','open_email']);
  return {tools,call,lookup,refs,refOf,searchable};
}

// Count provider responses even when the provider omits token usage. Never
// place prompts, tool arguments, source data or credentials in live progress.
export function agentMeter(){
  const meter={requests:0,measured:0,tokens:0};
  function measureUsage(row){
    meter.requests++;
    if(!row.measured)return;
    meter.measured++;
    for(const key of ['input','cached','output']){
      const count=Number.isSafeInteger(row[key]) && row[key]>=0?row[key]:0;
      meter[key]=(meter[key] || 0)+count;
      if(key!=='cached')meter.tokens+=count;
    }
  }
  return {meter,measureUsage};
}

export async function runAgent({scout,owner,cookie,usage,measureUsage,onProgress,model,reasoningEffort,prompt,workspace,memory=[],changes=[],reason='',timeZone='UTC',syncedAt,quiet=false,
  live,sources=[],delivery,autoArchive=false,fresh=[],unavailable=[],newMail=[],fetchPage}){
  const clock=localClock(timeZone);
  const box=agentToolbox(workspace,memory,changes,{live,sources});
  const open=workspace.tasks.filter(task=>task.status!=='Done');
  const context={
    localDate:clock.stamp,timeZone:clock.zone,scope:workspace.label || 'No workspace files',
    ...(syncedAt?{snapshotTakenAt:localClock(timeZone,syncedAt).stamp}:{}),
    ...(fresh.length?{fetchedLive:fresh}:{}),
    ...(unavailable.length?{unavailableSources:unavailable}:{}),
    ...(reason?{startedBecause:reason}:{}),
    ...(newMail.length?{newEmails:newMail.map(mail=>({ref:box.refOf(mail),from:mail.from,address:mail.address,subject:mail.subject,preview:(mail.body || '').slice(0,600)}))}:{}),
    ...(sources.length?{connectedApps:sources.map(app=>app.name)}:{}),
    files:workspace.files.slice(0,40).map(fileRef),fileCount:workspace.files.length,
    openTasks:open.length,overdueTasks:open.filter(task=>task.due && task.due<clock.day).length,
    upcomingEvents:workspace.events.filter(event=>event.when.slice(0,10)>=clock.day).slice(0,8).map(event=>event.when+' · '+event.title),
    ...(workspace.mail?{recentMail:workspace.mail.length}:{}),
    ...(workspace.messages?{conversations:workspace.messages.length}:{}),
    ...(workspace.crm?{crmRecords:workspace.crm.length}:{}),
    ...(workspace.memories.length?{memories:workspace.memories}:{}),
    ...(memory.length?{lastRun:{at:localClock(timeZone,memory[0].at).stamp,result:memory[0].text.slice(0,1500)},changesSinceLastRun:changes.slice(0,20)}:{})
  };
  const guarded=['files','tasks','events','mail','sent','crm','messages'].some(key=>workspace[key]?.length) || Array.isArray(workspace.mail) || workspace.memories?.length>0 || sources.length>0;
  const web=guarded?pageGuard(prompt):null,named=web || pageGuard(prompt);
  const steps=[];
  const started=Date.now();
  const failed=new Set();
  const agentLoop={
    measureUsage,progress:()=>onProgress?.(steps.length),tools:box.tools,web,quiet:quiet===true,crm:Boolean(workspace.crm),mail:Boolean(workspace.mail),delivery,autoArchive,
    async step(name,raw,signal){
      let args={};
      try{args=JSON.parse(raw) || {};}catch{}
      let result;
      if(name==='read_web_page'){
        result=await pageResult(args,{fetchPage,signal,guard:web});
        // A page the owner named is required. Sites found by search often refuse automated readers.
        if(named.owns(args.url))agentLoop.mark('page:'+named.resolve(args.url),!result.startsWith('{"error":'));
      }
      else if(box.searchable.has(name)){
        const value=await box.lookup(name,args);
        const mark=name==='read_app'?'app:'+args.app:'mail';
        if(value?.error)failed.add(mark);else failed.delete(mark);
        result=bounded(value);
      }else result=bounded(box.call(name,args,clock.day));
      return {result,more:agentLoop.record(name)};
    },
    mark(source,ok){if(ok)failed.delete(source);else failed.add(source);},
    record(name){
      steps.push(name);
      return steps.length<12 && Date.now()-started<50000;
    }
  };
  const input={method:'POST',headers:{'content-type':'application/json',cookie},workspaceAccount:owner,scoutAccountUsage:usage,agentLoop,
    body:{model,reasoningEffort,timeZone:clock.zone,context:JSON.stringify(context).slice(0,60000),messages:[{role:'user',content:prompt}]}};
  await onProgress?.(0);
  const result=await scout(input,new EventEmitter(),'/api/assistant',(status,value)=>({status,value}));
  if(!result?.value?.text)throw Object.assign(Error(result?.value?.error || 'The agent did not return a result.'),{status:result?.status});
  const answer=result.value.text,shown=agentDisplayText(answer);
  if(quiet===true && /^[\s`*_"]*NOTHING_TO_REPORT[\s`*_".]*$/.test(shown))return {text:'',steps,quiet:true};
  let text=answer,message;
  let bundle=agentBundle(answer);
  if(!bundle && /"(?:deliver|files|tasks|send|crm|archive)"\s*:\s*[[{]/.test(answer) && /"text"\s*:/.test(answer)){
    bundle=agentBundle(answer.slice(answer.indexOf('{'),answer.lastIndexOf('}')+1));
    if(bundle)text=JSON.stringify(bundle);
    else if(delivery || answer.trimStart().startsWith('{'))throw Object.assign(Error('The agent returned a result that could not be read.'),{status:504});
  }
  if(bundle && !delivery && Array.isArray(bundle.send) && bundle.send.length){
    // Links a draft reply to the email it answers. The server resolves the reference.
    const subjectOf=value=>String(value || '').toLowerCase().replace(/^(?:\s*(?:re|fwd?|aw)\s*:)+/,'').trim();
    const addressOf=value=>(/[^\s<>,"]+@[^\s<>,"]+/.exec(String(value || ''))?.[0] || '').toLowerCase();
    bundle.send=bundle.send.map(item=>{
      if(!item || typeof item!=='object')return item;
      const {replyTo,thread,...draft}=item;
      if(Array.isArray(draft.to))draft.to=draft.to.filter(value=>typeof value==='string').join(', ');
      if(draft.kind!=='email' || typeof draft.to!=='string')return draft;
      draft.to=draft.to.split(/[,;]/).map(part=>addressOf(part) || part.trim()).filter(Boolean).join(', ');
      const wanted=draft.to.split(', ')[0].toLowerCase();
      const involves=mail=>mail && /^(gmail|outlook):./.test(mail.id) && (addressOf(mail.address || mail.from)===wanted || String(mail.to || '').toLowerCase().includes(wanted));
      let mail=typeof replyTo==='string'?box.refs.get(replyTo):null;
      if(!involves(mail))mail=/^\s*re\s*:/i.test(draft.subject || '')?[...box.refs.values()].filter(row=>involves(row) && subjectOf(row.subject) && subjectOf(row.subject)===subjectOf(draft.subject))
        .sort((a,b)=>(b.at || 0)-(a.at || 0))[0]:null;
      return mail?{...draft,thread:{id:mail.id,box:mail.box || '',to:wanted}}:draft;
    });
    text=JSON.stringify(bundle);
  }
  if(delivery && bundle && !bundle.deliver && !bundle.send?.length)bundle.deliver={subject:'',body:bundle.text};
  const archive=[];
  if(bundle){
    const {archive:wanted,deliver,...rest}=bundle;
    const fill=text===answer && (!Array.isArray(rest.files) || !Array.isArray(rest.tasks)) && [rest.files,rest.tasks,rest.send,rest.crm].some(rows=>Array.isArray(rows) && rows.length);
    if(delivery){
      const draft=deliver && typeof deliver==='object'?deliver:Array.isArray(rest.send)?rest.send.find(item=>typeof item?.body==='string'):null;
      if(draft)message={subject:str(draft.subject,200),body:str(draft.body,12000)};
      rest.send=[];
    }
    const seen=new Set();
    for(const item of workspace.mail?list(Array.isArray(wanted)?wanted.map(row=>typeof row==='string'?{ref:row}:row):[],40):[]){
      const mail=box.refs.get(item.ref);
      if(!mail || mail.starred || mail.outside || !/^(gmail|outlook):/.test(mail.id) || seen.has(mail.id) || !workspace.mail.some(row=>row.id===mail.id) || archive.length>=30)continue;
      seen.add(mail.id);
      archive.push({id:mail.id,box:mail.box || '',from:mail.from.slice(0,120),subject:mail.subject.slice(0,200),reason:str(item.reason,200)});
    }
    if(fill || wanted!==undefined || deliver!==undefined || delivery)text=JSON.stringify({...rest,files:Array.isArray(rest.files)?rest.files:[],tasks:Array.isArray(rest.tasks)?rest.tasks:[]});
  }
  return {text,steps,...(delivery?{message:{subject:message?.subject || '',body:message?.body.trim()?message.body:shown},incomplete:unavailable.length>0 || failed.size>0}:{}),
    ...(archive.length?{archive,incomplete:unavailable.length>0 || failed.size>0}:{})};
}

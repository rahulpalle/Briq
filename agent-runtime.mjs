import {EventEmitter} from 'node:events';
import shared from './agent-events.js';
export const {localClock,dueOccurrence,watchState,detectEvents,baselineOf,changesSince}=shared;

// Read-only tools for unattended agent runs. They only see the snapshot the
// workspace supplied for this agent.
const str=(value,max)=>typeof value==='string'?value.slice(0,max):'';
const num=value=>Number.isFinite(value)?value:0;
const list=(value,max)=>Array.isArray(value)?value.filter(item=>item && typeof item==='object').slice(0,max):[];

export const agentEventNames=['meeting_ended','task_overdue','task_added','task_done','file_created','file_changed','mail_received','message_received'];

export function cleanWorkspace(input){
  const data=input && typeof input==='object'?input:{};
  let budget=260000;
  const files=list(data.files,120).map(file=>{
    const text=str(file.text,Math.min(8000,Math.max(0,budget)));
    budget-=text.length;
    return {id:str(file.id,80),name:str(file.name,200),type:str(file.type,40),folder:str(file.folder,200),
      created:num(file.created),updated:num(file.updated),text};
  }).filter(file=>file.id);
  return {
    label:str(data.label,200),
    files,
    tasks:list(data.tasks,300).map(task=>({id:str(task.id,80),title:str(task.title,300),board:str(task.board,200),
      status:str(task.status,40) || 'To do',assignee:str(task.assignee,120),due:str(task.due,10),description:str(task.description,400)})).filter(task=>task.id),
    events:list(data.events,200).map(event=>({id:str(event.id,80),title:str(event.title,300),type:str(event.type,20),
      when:str(event.when,40),end:str(event.end,40),startAt:num(event.startAt),endAt:num(event.endAt),
      location:str(event.location,200),notes:str(event.notes,4000)})).filter(event=>event.id),
    mail:Array.isArray(data.mail)?list(data.mail,20).map(mail=>({id:str(mail.id,200),from:str(mail.from,200),subject:str(mail.subject,300),
      date:str(mail.date,40),at:num(mail.at),unread:mail.unread===true,body:str(mail.body,1500)})).filter(mail=>mail.id):null,
    messages:Array.isArray(data.messages)?list(data.messages,20).map(room=>({id:str(room.id,80),name:str(room.name,200),
      updated:num(room.updated),unread:num(room.unread),
      items:list(room.items,15).map(item=>({author:str(item.author,120),message:str(item.message,600)}))})).filter(room=>room.id):null,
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

export function agentToolbox(workspace,memory,changes){
  const tools=[
    tool('search_files','Find workspace files by name, type, folder or content. Use an empty query for the most recently updated files.',{query:text}),
    tool('read_files','Read the contents of up to four workspace files by id.',{ids:{type:'array',items:text}}),
    tool('list_tasks','List tasks. status is open, done, overdue or all. query filters by title, project or assignee; use an empty string for no filter.',
      {status:{type:'string',enum:['open','done','overdue','all']},query:text}),
    tool('read_calendar','Read calendar events and meetings between local dates YYYY-MM-DD. end is exclusive. Includes saved meeting notes.',{start:text,end:text})
  ];
  if(workspace.mail)tools.push(tool('read_mail','Read recent inbox email. Use an empty query for the latest messages.',{query:text}));
  if(workspace.messages)tools.push(tool('read_messages','Read recent Briq messages. Use an empty query for the latest conversations.',{query:text}));
  if(memory.length)tools.push(tool('previous_runs','Read this agent’s earlier results and what changed in the workspace since the last run.',{}));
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
      const events=workspace.events.filter(event=>event.when.slice(0,10)>=start && event.when.slice(0,10)<end);
      return {total:events.length,events:events.slice(0,40).map(({id,startAt,endAt,notes,...event})=>({...event,...(notes?{notes}:{})}))};
    }
    if(name==='read_mail')return rank(workspace.mail,args.query,mail=>[mail.from,mail.subject,mail.body].join(' ')).slice(0,8)
      .map(({id,at,...mail})=>mail);
    if(name==='read_messages')return rank(workspace.messages,args.query,room=>room.name+' '+room.items.map(item=>item.message).join(' ')).slice(0,6)
      .map(({id,updated,...room})=>room);
    if(name==='previous_runs')return {runs:memory.map(run=>({at:new Date(run.at).toISOString(),result:run.text})),changesSinceLastRun:changes};
    return {error:'Unknown tool.'};
  }
  return {tools,call};
}

export async function runAgent({scout,owner,cookie,usage,model,reasoningEffort,prompt,workspace,memory=[],changes=[],reason='',timeZone='UTC',syncedAt}){
  const clock=localClock(timeZone);
  const box=agentToolbox(workspace,memory,changes);
  const open=workspace.tasks.filter(task=>task.status!=='Done');
  const context={
    localDate:clock.stamp,timeZone:clock.zone,scope:workspace.label || 'No workspace files',
    ...(syncedAt?{snapshotTakenAt:localClock(timeZone,syncedAt).stamp}:{}),
    ...(reason?{startedBecause:reason}:{}),
    files:workspace.files.slice(0,40).map(fileRef),fileCount:workspace.files.length,
    openTasks:open.length,overdueTasks:open.filter(task=>task.due && task.due<clock.day).length,
    upcomingEvents:workspace.events.filter(event=>event.when.slice(0,10)>=clock.day).slice(0,8).map(event=>event.when+' · '+event.title),
    ...(workspace.mail?{recentMail:workspace.mail.length}:{}),
    ...(workspace.messages?{conversations:workspace.messages.length}:{}),
    ...(workspace.memories.length?{memories:workspace.memories}:{}),
    ...(memory.length?{lastRun:{at:localClock(timeZone,memory[0].at).stamp,result:memory[0].text.slice(0,1500)},changesSinceLastRun:changes.slice(0,20)}:{})
  };
  const steps=[];
  const started=Date.now();
  const agentLoop={
    tools:box.tools,
    step(name,raw){
      let args={};
      try{args=JSON.parse(raw) || {};}catch{}
      const result=JSON.stringify(box.call(name,args,clock.day));
      steps.push(name);
      return {result:result.length>12000?result.slice(0,12000)+' [truncated]':result,more:steps.length<5 && Date.now()-started<24000};
    }
  };
  const input={method:'POST',headers:{'content-type':'application/json',cookie},workspaceAccount:owner,scoutAccountUsage:usage,agentLoop,
    body:{model,reasoningEffort,timeZone:clock.zone,context:JSON.stringify(context).slice(0,60000),messages:[{role:'user',content:prompt}]}};
  const result=await scout(input,new EventEmitter(),'/api/assistant',(status,value)=>({status,value}));
  if(!result?.value?.text)throw Object.assign(Error(result?.value?.error || 'The agent did not return a result.'),{status:result?.status});
  return {text:result.value.text,steps};
}

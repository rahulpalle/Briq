// Schedule and event checks shared by the workspace and the agent server.
const agentEvents=(()=>{
function localClock(timeZone,at=Date.now()){
  let zone=timeZone;
  try{new Intl.DateTimeFormat('en-US',{timeZone:zone});}catch{zone='UTC';}
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23',weekday:'short'}).formatToParts(new Date(at)).map(part=>[part.type,part.value]));
  const day=parts.year+'-'+parts.month+'-'+parts.day;
  return {zone,day,time:parts.hour+':'+parts.minute,weekday:['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday),
    stamp:day+'T'+parts.hour+':'+parts.minute};
}

function matchesDay(plan,day,weekday){
  if(plan.repeat==='once')return plan.date===day;
  if(plan.repeat==='weekly')return weekday===plan.day;
  if(plan.repeat==='weekdays')return weekday>0 && weekday<6;
  if(plan.repeat==='custom')return Boolean(plan.days?.includes(weekday));
  if(plan.repeat==='monthly'){
    const [year,month,date]=day.split('-').map(Number);
    return date===Math.min(plan.monthDay,new Date(Date.UTC(year,month,0)).getUTCDate());
  }
  return plan.repeat==='daily';
}

// Latest scheduled occurrence at or before now, if it falls within the last day.
function dueOccurrence(plan,timeZone,now=Date.now()){
  if(!plan)return null;
  if(plan.repeat==='once'){
    // Resolve the actual instant at approval. A clock change or a repeated DST
    // hour must never turn a single follow-up into a recurring job.
    const at=plan.at;
    return Number.isFinite(at) && at>plan.since && at<=now && now-at<86400000 ? {day:plan.date,at}:null;
  }
  for(const back of [0,1]){
    const probe=localClock(timeZone,now-back*86400000);
    const [hour,minute]=plan.time.split(':').map(Number);
    const [h,m]=probe.time.split(':').map(Number);
    const at=now-back*86400000+((hour-h)*60+(minute-m))*60000-(now%60000);
    if(at>now)continue;
    if(now-at>=86400000 || at<=plan.since)return null;
    if(!matchesDay(plan,probe.day,probe.weekday))return null;
    return {day:probe.day,at};
  }
  return null;
}

function watchState(workspace,timeZone,now=Date.now()){
  const today=localClock(timeZone,now).day;
  return {
    at:now,
    calendar:workspace.events.map(item=>item.id),
    crm:(workspace.crm || []).map(row=>[row.id || row.name,row.stage]),
    forms:Object.fromEntries(workspace.files.filter(file=>file.type==='Form').map(file=>[file.id,file.responses || 0])),
    files:Object.fromEntries(workspace.files.map(file=>[file.id,file.updated])),
    tasks:Object.fromEntries(workspace.tasks.map(task=>[task.id,task.status])),
    overdue:workspace.tasks.filter(task=>task.status!=='Done' && task.due && task.due<today).map(task=>task.id+':'+task.due),
    mail:(workspace.mail || []).map(mail=>mail.id),
    rooms:Object.fromEntries((workspace.messages || []).map(room=>[room.id,room.updated]))
  };
}

function matchesConditions(content,conditions='',any=false){
  const terms=conditions.toLowerCase().split(',').map(t=>t.trim()).filter(Boolean);
  return !terms.length || terms[any?'some':'every'](term=>content.toLowerCase().includes(term));
}
function detectEvents(event,before,workspace,timeZone,now=Date.now(),match='',conditions='',any=false){
  if(!before)return [];
  const today=localClock(timeZone,now).day;
  const found=[];
  const add=(key,text,content=text)=>{
    if(matchesConditions(content,conditions,any))found.push({key,text});
  };
  if(event==='calendar_added' && before.calendar)for(const row of workspace.events){
    if(!before.calendar.includes(row.id) && row.startAt>now)add(row.id,'New event: '+row.title+' '+row.when);
  }
  if(event==='calendar_soon')for(const row of workspace.events){
    if(row.startAt>now && row.startAt-1800000<=now && row.startAt-1800000>before.at)add(row.id+':'+row.startAt,'Starts within 30 minutes: '+row.title+' '+row.when);
  }
  if(event==='crm_changed' && before.crm){
    const stages=new Map(before.crm);
    for(const row of workspace.crm || []){
      const id=row.id || row.name;
      if(!stages.has(id) || stages.get(id)!==row.stage)add(id+':'+row.stage,'CRM update: '+row.name+' '+(row.stage || ''));
    }
  }
  if(event==='form_response' && before.forms)for(const file of workspace.files){
    if(file.type==='Form' && file.responses>(before.forms[file.id] ?? 0))add(file.id+':'+file.responses,'Form response: '+file.name);
  }
  if(event==='meeting_ended')for(const item of workspace.events){
    if(item.type==='meeting' && item.endAt>before.at && item.endAt<=now)add(item.id+':'+item.endAt,'Meeting ended: '+item.title+' ('+item.when+')');
  }
  if(event==='task_overdue'){
    const seen=new Set(before.overdue);
    for(const task of workspace.tasks)if(task.status!=='Done' && task.due && task.due<today && !seen.has(task.id+':'+task.due))
      add(task.id+':'+task.due,'Task overdue: '+task.title+' in '+task.board+', due '+task.due);
  }
  if(event==='task_added')for(const task of workspace.tasks)if(!Object.hasOwn(before.tasks,task.id))
    add(task.id,'New task: '+task.title+' in '+task.board);
  if(event==='task_done')for(const task of workspace.tasks)if(task.status==='Done' && Object.hasOwn(before.tasks,task.id) && before.tasks[task.id]!=='Done')
    add(task.id,'Task completed: '+task.title+' in '+task.board);
  if(event==='file_created')for(const file of workspace.files)if(!Object.hasOwn(before.files,file.id) && (file.created || file.updated)>before.at-60000)
    add(file.id,'New '+file.type+': '+file.name+' (file id '+file.id+')');
  if(event==='file_changed')for(const file of workspace.files)if(Object.hasOwn(before.files,file.id) && file.updated>before.files[file.id])
    add(file.id+':'+file.updated,file.type+' changed: '+file.name+' (file id '+file.id+')');
  if(event==='mail_received'){
    const seen=new Set(before.mail);
    const words=String(match || '').toLowerCase().split(',').map(word=>word.trim()).filter(Boolean);
    for(const mail of workspace.mail || []){
      if(seen.has(mail.id) || mail.at<=before.at-60000)continue;
      const hay=[mail.from,mail.address,mail.subject,mail.body].join(' ').toLowerCase();
      if(words.length && !words.some(word=>hay.includes(word)))continue;
      add(mail.id,'New email from '+mail.from+(mail.address && !String(mail.from).includes(mail.address)?' <'+mail.address+'>':'')+': '+mail.subject,hay);
    }
  }
  if(event==='message_received')for(const room of workspace.messages || [])if(room.unread>0 && room.updated>(before.rooms[room.id] || before.at))
    add(room.id+':'+room.updated,'New messages in '+room.name);
  return found.slice(0,20);
}

function baselineOf(workspace,now=Date.now()){
  return {at:now,files:Object.fromEntries(workspace.files.map(file=>[file.id,[file.name,file.updated]])),
    tasks:Object.fromEntries(workspace.tasks.map(task=>[task.id,[task.title,task.status,task.due]]))};
}

function changesSince(baseline,workspace){
  if(!baseline?.files || !baseline.tasks)return [];
  const changes=[];
  const tasks=new Set(workspace.tasks.map(task=>task.id));
  for(const task of workspace.tasks){
    const old=baseline.tasks[task.id];
    if(!old)changes.push('New task: '+task.title+' ('+task.status+')');
    else if(old[1]!==task.status)changes.push('Task '+task.title+' moved from '+old[1]+' to '+task.status);
    else if(old[2]!==task.due)changes.push('Task '+task.title+' due date changed to '+(task.due || 'none'));
  }
  for(const [id,[title]] of Object.entries(baseline.tasks))if(!tasks.has(id))changes.push('Task removed: '+title);
  for(const file of workspace.files){
    const old=baseline.files[file.id];
    if(!old && (file.created || file.updated)>baseline.at)changes.push('New file: '+file.name);
    else if(old && file.updated>old[1])changes.push('Updated file: '+file.name);
  }
  return changes.slice(0,40);
}

return {localClock,matchesConditions,matchesDay,dueOccurrence,watchState,detectEvents,baselineOf,changesSince};
})();
if(typeof module!=='undefined' && module.exports)module.exports=agentEvents;

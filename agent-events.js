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

// Latest scheduled occurrence at or before now, if it falls within the last day.
function dueOccurrence(plan,timeZone,now=Date.now()){
  if(!plan)return null;
  for(const back of [0,1]){
    const probe=localClock(timeZone,now-back*86400000);
    const [hour,minute]=plan.time.split(':').map(Number);
    const [h,m]=probe.time.split(':').map(Number);
    const at=now-back*86400000+((hour-h)*60+(minute-m))*60000-(now%60000);
    if(at>now)continue;
    if(now-at>=86400000 || at<=plan.since)return null;
    const weekday=probe.weekday;
    if(plan.repeat==='weekdays' && (weekday===0 || weekday===6))return null;
    if(plan.repeat==='weekly' && weekday!==plan.day)return null;
    return {day:probe.day,at};
  }
  return null;
}

function watchState(workspace,timeZone,now=Date.now()){
  const today=localClock(timeZone,now).day;
  return {
    at:now,
    files:Object.fromEntries(workspace.files.map(file=>[file.id,file.updated])),
    tasks:Object.fromEntries(workspace.tasks.map(task=>[task.id,task.status])),
    overdue:workspace.tasks.filter(task=>task.status!=='Done' && task.due && task.due<today).map(task=>task.id+':'+task.due),
    mail:(workspace.mail || []).map(mail=>mail.id),
    rooms:Object.fromEntries((workspace.messages || []).map(room=>[room.id,room.updated]))
  };
}

function detectEvents(event,before,workspace,timeZone,now=Date.now(),match=''){
  if(!before)return [];
  const today=localClock(timeZone,now).day;
  const found=[];
  const add=(key,text)=>found.push({key,text});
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
      add(mail.id,'New email from '+mail.from+(mail.address && !String(mail.from).includes(mail.address)?' <'+mail.address+'>':'')+': '+mail.subject);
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

return {localClock,dueOccurrence,watchState,detectEvents,baselineOf,changesSince};
})();
if(typeof module!=='undefined' && module.exports)module.exports=agentEvents;

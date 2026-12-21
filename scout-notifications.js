// Scout work can originate in the main page, the side chat or another Briq tab.
// The top window owns a single bell. Only receipt IDs and status are persisted.
function scoutInboxUpdate(thread,state,message,id,promptId){
  try{
    scoutHost().scoutInbox?.update(thread && {thread,state,message,id,promptId,at:Date.now()});
  }catch(error){
    // A dismissed frame or unavailable browser storage must never fail a saved edit.
    console.warn('Scout notification unavailable',error.name);
  }
}
function scoutRequestStarted(thread,id){
  const request=assistantRequests.get(thread);
  if(!request)return;
  request.promptId=id;
  request.started=Date.now();
  scoutInboxUpdate();
}
function scoutRequestFinished(request){
  const thread=assistantConversation(request.thread.id);
  if(!thread || !request.promptId || request.background)return scoutInboxUpdate();
  const start=thread.content.findIndex(m=>m.id===request.promptId);
  if(start<0)return scoutInboxUpdate();
  const replies=[];
  for(const message of thread.content.slice(start+1)){
    if(message.role==='user')break;
    if(message.role==='assistant' && !message.scoutJob)replies.push(message);
  }
  // A multi-step run can finish with a plain summary after its last saved item.
  const reply=(!request.outcome && replies.findLast(m=>m.links?.length || m.notificationTarget)) || replies.at(-1);
  if(!reply && !request.outcome)return scoutInboxUpdate();
  const state=request.outcome || (request.applied || reply.links?.length || reply.notificationTarget || reply.undoId ? 'done' : 'reply');
  scoutInboxUpdate(thread.id,state,reply?.id || request.promptId,request.promptId);
}
function scoutActiveRequests(){
  return Array.from(assistantRequests.values()).filter(r=>r.promptId && !r.background).map(r=>({
    id:r.promptId,thread:r.thread.id,message:r.promptId,state:r.waiting?'waiting':'working',progress:r.progress,at:r.started,active:true
  }));
}
function scoutHasThread(id){
  return assistantThreadId===id && (isFullPageScout() || !$('assistant-panel').inert || assistantRequests.has(id));
}
function scoutChatVisible(id){
  const history=$('assistant-thread');
  if(window===top && document.querySelector('iframe.live-tab-body[data-nav-active]:not([hidden])') && !document.body.classList.contains('tab-body-split'))return false;
  return assistantThreadId===id && !$('assistant-panel').inert && !!history.getClientRects().length &&
    !document.querySelector('#settings-dialog[open]') && !window.frameElement?.hidden;
}
function scoutFocusReceipt(thread,message){
  if(assistantThreadId!==thread || !assistantConversation(thread))return;
  if($('assistant-panel').inert)toggleAssistant(true);
  syncAssistantConversation();
  const entry=Array.from($('assistant-thread').children).find(e=>e.dataset.messageId===message);
  if(!entry)return;
  entry.scrollIntoView({block:'center'});
  const review=entry.querySelector('[data-scout-review]');
  if(!review)entry.tabIndex=-1;
  (review || entry).focus({preventScroll:true});
}

// Resolve saved IDs at display and click time. Titles may change or be duplicated.
function noticeLinkTarget(link){
  if(link.record){
    const record=workspaceRecords.find(r=>r.id===link.id);
    if(!record)return;
    const type={draft:'Email',meeting:'Meetings',event:'Calendar'}[record.type];
    if(type)return {type,recordId:record.id,label:record.title};
    return;
  }
  const file=scoutStoredFile(link.id);
  if(!file)return;
  if(link.taskId){
    const task=file.tasks?.find(t=>t.id===link.taskId);
    if(task)return {type:'Task',fileId:file.id,taskId:task.id,label:task.title};
    return;
  }
  return {type:file.type,fileId:file.id,label:file.name,showTasks:link.showTasks};
}
function scoutNoticeTarget(row,thread){
  if(!['done','saved','notes','summary'].includes(row.state))return;
  const result=thread.content.find(m=>m.id===row.message);
  for(const link of result?.links || []){
    const target=noticeLinkTarget(link);
    if(target)return target;
  }
  return result?.notificationTarget;
}
function noticeButton({state,title,detail,at,unread,type,hint,open}){
  const entry=button('',open,'scout-notice');
  entry.dataset.state=state;
  if(unread)entry.setAttribute('aria-description','Unread');
  const glyphs={Calendar:'calendar',Meetings:'video',Email:'mail',Messages:'message',Task:'checkboxField',
    Reminder:'recent',Sync:'storage',Plugin:'plug',Settings:'settings',Chat:'message'};
  const statusIcons={failed:'spamMail',partial:'sheetDetails',waiting:'activityHourglass',review:'checkboxField',
    working:'recent',stopped:'recent',live:'video',ended:'video'};
  const icon=type ? workspaceTabIcon(type,glyphs[type]) : statusIcons[state] ?
    workspaceTabIcon('Status',statusIcons[state]) : workspaceTabIcon('Chat','message');
  icon.setAttribute('aria-hidden','true');
  const when=new Date(at);
  const today=when.toDateString()===new Date().toDateString();
  const time=element('time',today?when.toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):when.toLocaleDateString([],{month:'short',day:'numeric'}));
  time.dateTime=when.toISOString();
  time.title=when.toLocaleString();
  entry.append(icon,element('strong',title),time,element('span',detail,'scout-notice-detail'));
  entry.title=hint;
  return entry;
}

function createScoutInbox(storageKey,channel,notify){
  const popover=$('workspace-notifications'),bell=$('notifications-toggle');
  const badge=element('span','','scout-count');
  badge.ariaHidden='true';
  bell.append(badge);
  const statuses={
    working:'Working',waiting:'Waiting for approval',live:'Taking notes',review:'Ready for review',
    saved:'Changes saved',done:'Task finished',reply:'Reply ready',failed:'Task failed',
    stopped:'Task stopped',partial:'Needs attention',summary:'Meeting summary ready',
    notes:'Meeting notes saved',ended:'Meeting ended'
  };
  let fallback;
  function read(){
    if(fallback)return fallback;
    try{
      const stored=JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(stored)?stored.filter(r=>r && typeof r.thread==='string' && typeof r.id==='string' &&
        Object.hasOwn(statuses,r.state) && Number.isFinite(r.at)).slice(0,30):[];
    }catch{return [];}
  }
  function write(rows){
    const latest=rows.slice(0,30);
    try{localStorage.setItem(storageKey,JSON.stringify(latest));fallback=null;}
    catch{fallback=latest;}
    refresh();
  }
  function owners(){
    return [window,...Array.from(document.querySelectorAll('iframe.live-tab-body,#scout-chat-drawer'),frame=>frame.contentDocument?.defaultView)].filter(Boolean);
  }
  function watching(id){
    return !document.hidden && document.hasFocus() && !$('settings-dialog').open &&
      owners().some(owner=>owner.scoutChatVisible?.(id));
  }
  // In-flight requests vanish with their owner. Never persist a stale progress indicator.
  function activeRows(rows){
    const live=owners().flatMap(owner=>owner.scoutActiveRequests?.() || []);
    for(const task of scoutPending()){
      if(!live.some(row=>row.id===task.promptId))live.push({
        id:task.id,thread:task.thread,message:task.promptId,promptId:task.promptId,
        state:task.live?'live':'working',event:task.event || task.meeting?.id,at:task.at,active:true
      });
    }
    return live.filter(item=>!rows.some(row=>row.id===item.id) && assistantConversation(item.thread));
  }
  function refresh(){
    const enabled=channel()!=='Off';
    const rows=enabled?read().filter(row=>assistantConversation(row.thread)):[];
    const live=enabled?activeRows(rows):[];
    const count=rows.filter(row=>!row.seen).length;
    const activity=live.some(row=>row.state==='waiting')?'Waiting for approval':live.length?'Scout is working':'';
    badge.hidden=!count && !activity;
    badge.classList.toggle('scout-busy',!count && !!activity);
    badge.textContent=count>9?'9+':count?String(count):'';
    const status=[count?count+' unread':'',activity].filter(Boolean).join(' · ');
    bell.title=status?'Notifications · '+status:'Notifications';
    bell.setAttribute('aria-description',status || 'No unread notifications');
    if(popover.matches(':popover-open'))briqPreferences.renderAlerts();
  }
  function open(row){
    const thread=assistantConversation(row.thread);
    if(!thread){refresh();return;}
    if(popover.matches(':popover-open'))popover.hidePopover();
    if(!row.active)write(read().map(r=>r.id===row.id?{...r,seen:true}:r));
    const target=scoutNoticeTarget(row,thread);
    if(target && window.showNotificationTarget(target))return;
    window.showScoutReceipt(row.thread,row.message);
  }
  function update(row){
    if(!row || channel()==='Off')return refresh();
    const rows=read();
    if(rows.some(r=>r.id===row.id && r.state===row.state))return;
    const visible=watching(row.thread);
    row.seen=row.state==='saved' || row.state==='stopped' || visible && row.state!=='review';
    if(channel()!=='Desktop' || window.Notification?.permission!=='granted')
      write([row,...rows.filter(r=>r.id!==row.id)]);
    if(!visible && !row.seen && !popover.matches(':popover-open'))
      notify('responses','Scout · '+statuses[row.state],channel(),()=>open(row));
  }
  function describe(row,thread){
    const message=thread.content.find(m=>m.id===row.message);
    const prompt=thread.content.find(m=>m.id===(row.promptId || row.id) && m.role==='user');
    const subject=(prompt?.text || thread.name || 'Scout chat').replace(/^background(?: task)?:\s*/i,'').slice(0,160);
    if(row.event)return workspaceRecords.find(r=>r.id===row.event)?.title || subject;
    if(row.state==='review' && message?.proposal){
      const {files,tasks}=message.proposal;
      return [files.length && files.length+' file'+(files.length===1?'':'s'),
        tasks.length && tasks.length+' task'+(tasks.length===1?'':'s')].filter(Boolean).join(' and ')+' · '+subject;
    }
    if(row.state==='done' && (message?.links?.length || message?.notificationTarget)){
      const lines=message.text.split('\n');
      return lines.length>2?lines[0]+' +'+(lines.length-1)+' more':lines.join(' ');
    }
    if(row.state==='notes' || row.state==='summary')return message?.links?.[0]?.name || subject;
    if(row.state==='saved')return message?.links?.map(l=>l.name).join(', ') || thread.name;
    return subject;
  }
  function render(history){
    if(channel()==='Off')return false;
    const rows=read().filter(row=>assistantConversation(row.thread));
    const active=activeRows(rows);
    if(rows.some(row=>!row.seen)){
      const mark=button('Mark all read',()=>write(read().map(r=>({...r,seen:true}))),'scout-mark-read');
      history.append(mark);
    }
    for(const row of [...active,...rows]){
      const thread=assistantConversation(row.thread);
      if(!thread)continue;
      const target=scoutNoticeTarget(row,thread);
      const proposal=row.state==='review' && thread.content.find(m=>m.id===row.message)?.proposal;
      const proposedType=proposal && (proposal.files[0]?.type || 'Task');
      history.append(noticeButton({
        state:row.state,at:row.at,unread:!row.active && !row.seen,
        type:target?.type || proposedType,title:row.state==='working' && row.progress || statuses[row.state],
        detail:describe(row,thread),open:()=>open(row),
        hint:target?'Open '+(target.label || target.type):row.state==='review'?'Open chat to review changes':'Open Scout chat'
      }));
    }
    return rows.length>0;
  }
  window.addEventListener('storage',event=>{
    if([storageKey,'synchronous.scoutPending','synchronous.files',recordsKey].includes(event.key))setTimeout(refresh,0);
  });
  refresh();
  return {update,render,refresh,clear:()=>write([])};
}

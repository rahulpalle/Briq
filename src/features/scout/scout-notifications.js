// Scout work can originate in the main page, the side chat or another Briq tab.
// The top window owns a single bell. Only receipt IDs and status are persisted.
function scoutRequestStarted(thread,id){
  const request=assistantRequests.get(thread);
  if(!request)return;
  request.promptId=id;
  agentTools.runsChanged();
}
function scoutRequestFinished(request){
  agentTools.runsChanged();
  const thread=assistantConversation(request.thread.id);
  if(!thread || !request.promptId || request.background)return;
  if(request.outcome || !request.changedEvents?.size)return;
  const start=thread.content.findIndex(m=>m.id===request.promptId);
  if(start<0)return;
  for(const message of thread.content.slice(start+1)){
    if(message.role==='user')break;
    for(const link of message.links || []){
      if(!link.record || !request.changedEvents.has(link.id))continue;
      const deadline=upcomingBriqEvent(link.id);
      if(!deadline)continue;
      try{
        scoutHost().scoutInbox?.update({thread:thread.id,state:'upcoming',message:message.id,
          id:request.promptId+':'+link.id,recordId:link.id,deadline,at:Date.now()});
      }catch(error){console.warn('Scout notification unavailable',error.name);}
    }
  }
}
function upcomingBriqEvent(id){
  const record=workspaceRecords.find(r=>r.id===id);
  if(!record || !['event','meeting'].includes(record.type) || record.allDay || record.trash)return;
  const deadline=Date.parse(record.when),remaining=deadline-Date.now();
  if(remaining>0 && remaining<=15*60*1000)return deadline;
}
function scoutHasThread(id){
  return assistantThreadId===id && (isFullPageScout() || !$('assistant-panel').inert || assistantRequests.has(id));
}
function scoutChatVisible(id=assistantThreadId){
  // A new tab can load this script before app.js has initialized its view.
  if(assistantThreadId!==id || window.frameElement?.hidden)return false;
  const history=document.getElementById('assistant-thread');
  if(!history?.getClientRects().length || history.closest('[inert]'))return false;
  // A live tab or Settings covers the center chat, but leaves a docked chat visible.
  if(history.closest('.scout-home-page') && (document.querySelector('#settings-dialog[open]') ||
    (document.querySelector('iframe.live-tab-body[data-nav-active]:not([hidden])') && !document.body.classList.contains('tab-body-split'))))return false;
  return true;
}
function scoutFocusReceipt(thread,message){
  if(assistantThreadId!==thread || !assistantConversation(thread))return;
  if($('assistant-panel').inert)toggleAssistant(true);
  syncAssistantConversation();
  const entry=Array.from($('assistant-thread').children).find(e=>e.dataset.messageId===message);
  const active=assistantRequests.get(thread);
  const pending=assistantHeldReviews.get(message) || active;
  if(!entry || (pending?.review && pending.promptId===message)){
    const approval=pending?.thread.id===thread?pending.review:null;
    approval?.scrollIntoView({block:'center'});
    approval?.querySelector('.scout-approve')?.focus({preventScroll:true});
    return;
  }
  entry.scrollIntoView({block:'center'});
  const review=entry.querySelector('[data-scout-review]');
  if(!review)entry.tabIndex=-1;
  (review || entry).focus({preventScroll:true});
}

// Resolve saved IDs at display and click time. Titles may change or be duplicated.
function upcomingEventTarget(row){
  const event=workspaceRecords.find(r=>r.id===row.recordId);
  if(event && row.deadline===upcomingBriqEvent(event.id))
    return {type:event.type==='meeting'?'Meetings':'Calendar',recordId:event.id,label:event.title};
}
function noticeButton({state,title,detail,at,unread,type,hint,open}){
  const entry=button('',open,'scout-notice');
  entry.dataset.state=state;
  if(unread)entry.setAttribute('aria-description','Unread');
  const glyphs={Calendar:'calendar',Meetings:'video',Email:'mail',Messages:'message',Task:'form',
    Reminder:'recent',Sync:'storage',Plugin:'plug',Settings:'settings',Chat:'composeChat'};
  const statusIcons={failed:'spamMail',partial:'sheetDetails',review:'checkboxField',ended:'video'};
  const icon=type ? workspaceTabIcon(type,glyphs[type]) : statusIcons[state] ?
    workspaceTabIcon('Status',statusIcons[state]) : workspaceTabIcon('Status','scout');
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

function createScoutInbox(storageKey,channel,notify,extraUnread=()=>0){
  if(activeOrganization)storageKey+='.'+workspaceAccountKey;
  const popover=$('workspace-notifications'),bell=$('notifications-toggle'),profile=$('sidebar-profile');
  const badge=element('span','','scout-count');
  badge.ariaHidden='true';
  bell.append(badge);
  let fallback,expiryTimer;
  function read(){
    try{
      const stored=fallback || JSON.parse(localStorage.getItem(storageKey) || '[]');
      return Array.isArray(stored)?stored.filter(row=>row?.state==='upcoming' && typeof row.thread==='string' &&
        typeof row.id==='string' && Number.isFinite(row.at) && Number.isFinite(row.deadline) &&
        row.deadline===upcomingBriqEvent(row.recordId)).slice(0,30):[];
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
    return !document.hidden && document.hasFocus() &&
      owners().some(owner=>owner.scoutChatVisible?.(id));
  }
  const visibleRows=()=>channel()==='Off'?[]:read().filter(row=>assistantConversation(row.thread));
  const unreadCount=()=>visibleRows().filter(row=>!row.seen).length;
  function refresh(){
    const rows=visibleRows();
    clearTimeout(expiryTimer);
    if(rows.length)expiryTimer=setTimeout(refresh,Math.max(1,Math.min(...rows.map(row=>row.deadline))-Date.now()));
    const count=rows.filter(row=>!row.seen).length+extraUnread();
    badge.hidden=!count;
    badge.textContent=count>99?'99+':count?String(count):'';
    const status=count?count+' unread':'';
    bell.title=status?'Notifications · '+status:'Notifications';
    bell.setAttribute('aria-description',status || 'No unread notifications');
    profile.toggleAttribute('data-activity-indicator',count>0);
    if(count)profile.setAttribute('aria-description',status+(count===1?' notification':' notifications'));
    else profile.removeAttribute('aria-description');
    if(popover.matches(':popover-open'))briqPreferences.renderAlerts();
  }
  function open(row){
    const thread=assistantConversation(row.thread);
    if(!thread){refresh();return;}
    if(popover.matches(':popover-open'))popover.hidePopover();
    write(read().map(r=>r.id===row.id?{...r,seen:true}:r));
    const target=upcomingEventTarget(row);
    if(target && window.showNotificationTarget(target))return;
    window.showScoutReceipt(row.thread,row.message);
  }
  function update(row){
    if(row.state!=='upcoming' || !row.deadline || channel()==='Off' || watching(row.thread))return;
    const rows=read();
    if(rows.some(r=>r.recordId===row.recordId && r.deadline===row.deadline))return;
    row.seen=false;
    if(channel()!=='Desktop' || window.Notification?.permission!=='granted')
      write([row,...rows.filter(r=>r.recordId!==row.recordId)]);
    if(!popover.matches(':popover-open'))
      notify('responses','An event starts within 15 minutes.',channel(),()=>open(row));
  }
  function render(history){
    const rows=visibleRows();
    for(const row of rows){
      const thread=assistantConversation(row.thread);
      if(!thread)continue;
      const target=upcomingEventTarget(row);
      if(!target)continue;
      const time=new Date(row.deadline).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
      const entry=noticeButton({
        state:row.state,at:row.at,unread:!row.seen,type:target.type,
        title:target.type==='Meetings'?'Meeting starting soon':'Event starting soon',
        detail:target.label+' · '+time,open:()=>open(row),hint:'Open '+target.label
      });
      entry.dataset.scoutReceipt=row.id;
      history.append(entry);
    }
    return rows.length>0;
  }
  window.addEventListener('storage',event=>{
    if([storageKey,'synchronous.files',recordsKey].includes(event.key))setTimeout(refresh,0);
  });
  refresh();
  return {update,render,refresh,unreadCount,markRead:ids=>write(read().map(row=>!ids || ids.has(row.id)?{...row,seen:true}:row)),clear:()=>write([])};
}

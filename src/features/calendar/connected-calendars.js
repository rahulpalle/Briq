const calendarNames = {google:'Google Calendar',microsoft:'Outlook Calendar'};
const cloudCalendars = {accounts:{},destination:'local'};
let calendarAccountsCache;
const upcomingCalendarCache = new Map();

function getCalendarAccounts() {
  if (!workspaceHasProviderAPI) return Promise.resolve({});
  if (!calendarAccountsCache || Date.now() >= calendarAccountsCache.expires) {
    const entry = {expires:Date.now() + 30000};
    entry.request = cloudCalendarRequest('status').then(accounts => {
      if (calendarAccountsCache === entry) cloudCalendars.accounts = accounts;
      return accounts;
    }).catch(error => {
      if (calendarAccountsCache === entry) calendarAccountsCache = null;
      throw error;
    });
    calendarAccountsCache = entry;
  }
  return calendarAccountsCache.request;
}

function upcomingCloudEvents(provider) {
  const cached = upcomingCalendarCache.get(provider);
  if (cached && Date.now() < cached.expires) return cached.request;
  const start = new Date(), end = new Date(start);
  end.setFullYear(end.getFullYear() + 1);
  const range = new URLSearchParams({start:start.toISOString(),end:end.toISOString()});
  const entry = {expires:Date.now()+60000};
  entry.request = cloudCalendarRequest(provider+'/events?'+range).then(({events}) => events.map(event => ({
    ...event, provider, when:event.start, type:event.join?'meeting':'event'
  }))).catch(error => {
    if (upcomingCalendarCache.get(provider) === entry) upcomingCalendarCache.delete(provider);
    throw error;
  });
  upcomingCalendarCache.set(provider,entry);
  return entry.request;
}

async function cloudCalendarRequest(path,method='GET',data) {
  const response = await fetch('/api/calendars/' + path,{method,cache:'no-store',
    headers:{'Content-Type':'application/json','X-Workspace-Calendar':'1'},body:data ? JSON.stringify(data) : undefined});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'Calendar request failed.');
  if(method!=='GET' && result.ok===true && /^(google|microsoft)\/events$/.test(path))
    window.scoutDataChanged?.({app:'Calendar',provider:path.split('/')[0]});
  return result;
}
async function calendarAccounts() {
  const {dialog,body}=mailDialog('Connect calendar');
  body.classList.add('mailbox-picker');
  const status=element('p','Loading accounts…');
  status.setAttribute('role','status');
  body.append(status);
  function providerRow(name,description,src,actionLabel,action,glyph='plus'){
    const row=button('',action,'mailbox-choice');
    row.ariaLabel=actionLabel;
    const icon=element('img');icon.src=src;icon.alt='';
    const label=element('span',name);
    label.append(element('small',description));
    row.append(icon,label);
    row.append(outlineIcon(glyph));
    body.insertBefore(row,status);
    return row;
  }
  let accounts={};
  try{
    accounts=await cloudCalendarRequest('status');
    status.textContent='';
  }catch(error){status.textContent=error.message;}
  if(!dialog.open || !body.isConnected)return;
  for(const [provider,name] of Object.entries(calendarNames)){
    const account=accounts[provider];
    const src=workspaceAppIcons[provider==='google'?'calendar.google.com':'outlook.cloud.microsoft'];
    if(account?.connected){
      const address=account.email || name;
      const details=element('div','','mailbox-accounts');
      details.hidden=true;
      const row=providerRow(name,account.email || 'Connected for this session',src,name+' accounts',()=>{
        details.hidden=!details.hidden;
        row.setAttribute('aria-expanded',String(!details.hidden));
      });
      row.setAttribute('aria-expanded','false');
      row.lastChild.remove();
      const heading=element('span',name,'mailbox-provider-name');
      heading.append(outlineIcon('chevronDown'));
      row.children[1].firstChild.replaceWith(heading);
      const group=element('div','','mailbox-group');
      const bar=element('div','','mailbox-provider-bar');
      const options=libraryPopup(name+' options','more');
      const accountRow=element('div','','mailbox-account-row');
      const accountButton=button('',()=>{
        dialog.close();
        openCalendar({source:provider});
      },'mailbox-address');
      accountButton.append(row.firstChild.cloneNode(),element('span',address));
      const menu=libraryPopup(address+' options','more');
      function addDisconnect(panel){
        panel.append(button('Disconnect '+address,async()=>{
          panel.hidePopover();
          try{
            await cloudCalendarRequest(provider+'/disconnect','POST');
            calendarAccountsCache=null;
            upcomingCalendarCache.delete(provider);
            void refreshCalendarActivity();
            if(calendarState.source===provider)calendarState.source='all';
            render();
            calendarAccounts();
          }catch(error){status.textContent=error.message;}
        }));
      }
      addDisconnect(menu.panel);
      addDisconnect(options.panel);
      options.panel.append(button('Add calendar',()=>{options.panel.hidePopover();calendarAccounts();}));
      accountRow.append(accountButton,menu.trigger,menu.panel);
      details.append(accountRow,button('Add calendar',calendarAccounts,'mailbox-add'));
      row.replaceWith(group);
      bar.append(row,options.trigger,options.panel);
      group.append(bar,details);
    }else{
      const connect=()=>showAppConfirmation('Connect '+name,name,src,
        ()=>assignWorkspaceLocation('/api/calendars/'+provider+'/connect'),calendarAccounts);
      providerRow(name,'Events from your '+(provider==='google'?'Google':'Microsoft')+' account',src,'Connect '+name,()=>{
        if(account?.configured)connect();
        else status.textContent=name+' connection is unavailable in this workspace.';
      });
    }
  }
  providerRow('Apple Calendar','Import a calendar file (.ics)',appleCalendarIcon,'Import Apple Calendar',()=>{
    showAppConfirmation('Import Apple Calendar','Apple Calendar',appleCalendarIcon,importCalendar,calendarAccounts);
  });
}
const calendarActivity = new Map();
function updateCalendarActivity(provider,events){
  const upcoming=events.filter(event=>event.needsRsvp===true &&
    (event.allDay?event.end>localDayKey(new Date()):+new Date(event.end)>Date.now()));
  const previous=calendarActivity.get(provider);
  calendarActivity.set(provider,new Set(upcoming.map(event=>event.id)));
  briqPreferences.setActivity('Calendar',provider,upcoming.length,upcoming.map(event=>event.id));
  if(!previous)return;
  for(const event of upcoming)if(!previous.has(event.id))
    briqPreferences.activityNotice('calendar-invite:'+provider+':'+event.id,'Calendar invitation',event.title,
      {type:'Calendar',provider,day:event.start.slice(0,10),label:event.title});
}
let calendarActivityRequest;
function refreshCalendarActivity(){
  if(!workspaceHasProviderAPI)return;
  if(window!==top){
    try{return window.parent.refreshCalendarActivity?.();}catch{return;}
  }
  if(calendarActivityRequest)return calendarActivityRequest;
  calendarActivityRequest=(async()=>{
    const accounts=await getCalendarAccounts();
    const start=new Date(), end=new Date(start);
    end.setDate(end.getDate()+30);
    const range=new URLSearchParams({start:start.toISOString(),end:end.toISOString()});
    await Promise.allSettled(Object.keys(calendarNames).map(async provider=>{
      if(!accounts[provider]?.connected){
        calendarActivity.delete(provider);
        briqPreferences.setActivity('Calendar',provider,0);
        return;
      }
      const {events}=await cloudCalendarRequest(provider+'/events?'+range);
      updateCalendarActivity(provider,events);
    }));
  })().catch(()=>{}).finally(()=>{calendarActivityRequest=null;});
  return calendarActivityRequest;
}
window.addEventListener('focus',()=>{if(window===top)void refreshCalendarActivity();});
window.addEventListener('load',()=>{
  if(window!==top || !workspaceHasProviderAPI)return;
  void refreshCalendarActivity();
  setInterval(()=>{if(!document.hidden)void refreshCalendarActivity();},120000);
});
async function attachConnectedCalendars(calendar,host,destination,search,warning,matchesTiming) {
  if (!workspaceHasProviderAPI) return;
  try {
    const accounts = await getCalendarAccounts();
    if (!host.isConnected || calendarState.instance !== calendar) return;
    cloudCalendars.accounts = accounts;
    for (const [provider,account] of Object.entries(accounts)) {
      if (!account.connected || !Object.hasOwn(calendarNames,provider)) continue;
      destination.add(new Option(calendarNames[provider],provider));
      if (hiddenCalendarProviders.has(provider) || (calendarState.source !== 'all' && calendarState.source !== provider)) continue;
      calendar.addEventSource({id:provider,editable:false,
        async events(range,done) {
          try {
            const params = new URLSearchParams({start:range.start.toISOString(),end:range.end.toISOString()});
            const {events} = await cloudCalendarRequest(provider + '/events?' + params);
            const query = search.value.trim().toLowerCase();
            done(events.filter(item => matchesTiming(item.allDay) && [item.title,item.location,...(item.guests || [])].some(v => v?.toLowerCase().includes(query))).map(event => ({
              id:provider + ':' + event.id,title:event.title,start:event.start,end:event.end,allDay:event.allDay,extendedProps:{provider,remote:event}
            })));
            warning.querySelector('[data-provider="' + provider + '"]')?.remove();
          } catch(error) {
            done([]);
            let line = warning.querySelector('[data-provider="' + provider + '"]');
            if (!line) { line = element('p'); line.dataset.provider = provider; warning.append(line); }
            line.textContent = calendarNames[provider] + ' · ' + error.message;
          }
        }});
    }
    destination.hidden = calendarState.source !== 'all' || destination.options.length < 2;
    const selected = calendarState.source === 'all' ? cloudCalendars.destination : calendarState.source;
    destination.value = accounts[selected]?.connected ? selected : 'local';
    if (Object.hasOwn(calendarNames,calendarState.source) && !accounts[calendarState.source]?.connected) {
      warning.textContent = calendarNames[calendarState.source]+' is disconnected.';
    }
  } catch(error) {
    if (host.isConnected) warning.textContent = error.message;
  }
}
function editCloudEvent(provider,record,start,end,allDay=false,video=false,initialTitle='') {
  const dialog = $('file-action-dialog'), form = element('form');
  form.classList.add('calendar-event-form');
  const existing = Boolean(record), readonly = existing && !record.editable;
  $('file-action-title').textContent = calendarNames[provider] + (existing ? ' event' : ' · New event');
  $('file-action-body').replaceChildren(form);
  const title = field('Title','input',record?.title || initialTitle,form); title.required = true;
  title.autofocus = !readonly;
  const whole = field('All day','input','',form); whole.type = 'checkbox'; whole.checked = record?.allDay ?? allDay;
  const begin = field('Start','input','',form), finish = field('End (exclusive for all-day events)','input','',form);
  function setType() { for (const input of [begin,finish]) input.type = whole.checked ? 'date' : 'datetime-local'; }
  setType();
  const from = record ? calendarDate(record.start) : start || new Date();
  const until = end ? new Date(end) : new Date(from);
  if (!end && whole.checked) until.setDate(until.getDate()+1);
  else if (!end) until.setMinutes(until.getMinutes()+30);
  begin.value = calendarTime(from,whole.checked); finish.value = calendarTime(record ? calendarDate(record.end) : until,whole.checked);
  begin.required = finish.required = true;
  whole.onchange = () => {
    const values = [begin.value,finish.value]; setType();
    [begin,finish].forEach((input,i) => {input.value = whole.checked ? values[i].slice(0,10) : values[i] + 'T09:00';});
  };
  const place = field('Location','input',record?.location || '',form);
  const guests = field('Guests','input',(record?.guests || []).join(', '),form); guests.type='email'; guests.multiple = true;
  // Keep the organizer's attendee list, responses and provider-managed online meeting body intact on edits.
  guests.readOnly = existing;
  const available = field('Show as','select','',form);
  available.add(new Option('Busy','busy')); available.add(new Option('Free','free')); available.value = record?.availability || 'busy';
  const addVideo = existing ? null : field(provider === 'google' ? 'Add Google Meet' : 'Add Teams meeting','input','',form);
  if (addVideo) {addVideo.type = 'checkbox';addVideo.checked = video;}
  const description = existing ? null : field('Description','textarea','',form);
  if (!existing) {
    addVideo.parentElement.prepend(element('span','Meetings'));
    compactEventFields(form,{title,allDay:whole,start:begin,end:finish,guests,meeting:addVideo,place,description});
  }
  if (readonly) for (const control of form.elements) control.disabled = true;
  const notice = element('p'); notice.setAttribute('role','status'); form.append(notice);
  if (!readonly) notice.textContent = 'Changes are saved to your account. The provider can notify guests.';
  const actions = element('div','','actions');
  if (!readonly) actions.append(element('button',existing ? 'Save changes' : 'Create event','primary'));
  actions.append(button(readonly ? 'Done' : 'Cancel',() => dialog.close()));
  if (record?.join && safeMeetingUrl(record.join)) actions.append(meetingAnchor('Join meeting',record.join));
  if (record?.web && safeMeetingUrl(record.web)) actions.append(openInIcon(meetingAnchor('Open in ' + calendarNames[provider],record.web)));
  if (record?.join && safeMeetingUrl(record.join)) {
    actions.append(button('Open meeting notes',() => openMeetingNote({id:provider + ':' + record.id},record.title,'')));
    actions.append(button('Draft follow-up',() => editRecord({type:'draft',title:'Follow-up · ' + record.title,recipient:record.guests.join(', ')})));
  }
  const readFields = () => ({title:title.value.trim(),location:place.value.trim(),availability:available.value,
    start:begin.value,end:finish.value,allDay:whole.checked});
  const initialFields = readFields();
  const requestId = crypto.randomUUID();
  async function submit(method,payload) {
    for (const control of actions.querySelectorAll('button')) control.disabled = true;
    try {
      await cloudCalendarRequest(provider + '/events',method,payload);
      upcomingCalendarCache.delete(provider);
      dialog.close();
      if (view === 'Meetings' || view === 'Scheduled') render();
      else calendarState.instance?.refetchEvents();
      notifyCalendarNavigation();
    } catch(error) {notice.textContent = error.message;}
    finally {for (const control of actions.querySelectorAll('button')) control.disabled = false;}
  }
  if (existing && !readonly) actions.append(button('Delete event',async () => {
    if (await workspaceConfirm('Delete this event from ' + calendarNames[provider] + '? The provider can notify guests.', 'Delete event')) submit('DELETE',{id:record.id,etag:record.etag});
  }));
  form.append(actions);
  form.onsubmit = event => {
    event.preventDefault(); if (readonly) return;
    if (!title.value.trim() || !(calendarDate(finish.value) > calendarDate(begin.value))) {notice.textContent = 'Enter a title and an end after the start.';return;}
    const fields = readFields();
    const changed = Object.keys(fields).filter(key => fields[key] !== initialFields[key]);
    if (existing && !changed.length) {dialog.close();return;}
    const stamp = value => whole.checked ? value : calendarDate(value).toISOString();
    submit(existing ? 'PATCH' : 'POST',{id:record?.id,etag:record?.etag,requestId,changed,title:title.value.trim(),location:place.value.trim(),availability:available.value,
      allDay:whole.checked,start:stamp(begin.value),end:stamp(finish.value),guests:guests.value.split(',').map(s => s.trim()).filter(Boolean),description:description?.value,video:addVideo?.checked || false});
  };
  dialog.showModal();
}

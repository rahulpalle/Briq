const appleCalendarIcon='data:image/svg+xml,'+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="white"/><path d="M7 0h18a7 7 0 0 1 7 7v3H0V7a7 7 0 0 1 7-7" fill="#ff453a"/><text x="16" y="26" text-anchor="middle" font-family="Arial,sans-serif" font-size="17" fill="#161616">17</text></svg>');
const localDayKey = date => [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-');
const calendarTime = (date, allDay) => allDay ? localDayKey(date) : localDayKey(date) + 'T' + [date.getHours(),date.getMinutes()].map(n => String(n).padStart(2,'0')).join(':');
const calendarDate = value => new Date(value?.length === 10 ? value + 'T00:00' : value);
const calendarState = { view: 'timeGridWeek', date: null, miniSelection: null, instance: null, source:'all' };
const calendarViews = { timeGridDay: 'Day', timeGridWeek: 'Week', dayGridMonth: 'Month', multiMonthYear: 'Year', listWeek: 'Agenda' };

function notifyCalendarNavigation() {
  window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Calendar'}));
}

function calendarNewEvent(start = new Date(), end = null, allDay = false, title = '') {
  const provider = calendarState.source === 'all' ? cloudCalendars.destination : calendarState.source;
  if (Object.hasOwn(calendarNames,provider)) {
    if (!cloudCalendars.accounts[provider]?.connected) return calendarAccounts();
    return editCloudEvent(provider,null,start,end,allDay,false,title);
  }
  editRecord({type:'event',title,allDay,when:calendarTime(start,allDay),end:end ? calendarTime(end,allDay) : ''});
}

function scheduleTimeParts(record) {
  const start = calendarDate(record.when || record.start);
  const finish = record.end ? calendarDate(record.end) : null;
  const sameDate = finish && localDayKey(start) === localDayKey(finish);
  let date = start.toLocaleDateString(undefined,{weekday:'short',year:'numeric',month:'short',day:'numeric'});
  let time = 'All day';
  if (record.allDay) {
    if (finish && +finish > +start) {
      const inclusive = new Date(finish); inclusive.setDate(inclusive.getDate()-1);
      if (+inclusive > +start) date += ' – '+inclusive.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
    }
  } else {
    time = agendaClock(start);
    if (finish) time += ' – '+(sameDate ? agendaClock(finish) : finish.toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}));
  }
  return {start,date,time};
}

function scheduleDetails(record, edit) {
  const dialog = $('file-action-dialog'), body = $('file-action-body');
  const provider = record.provider;
  const origin = calendarNames[provider] || 'Local calendar';
  const heading = $('file-action-title');
  heading.textContent = record.title || 'Untitled event';
  const details = element('dl', '', 'schedule-detail');
  function field(label, value) {
    if (value) details.append(element('dt', label), element('dd', value));
  }
  const {date,time}=scheduleTimeParts(record);
  field('When',date+' · '+time);
  field('Calendar',origin);
  field('Location',record.location);
  field('Guests',(record.guests || []).join(', '));
  field('Notes',record.body || record.description);
  const actions = element('div','','dialog-actions');
  const join = record.join || record.url;
  if (safeMeetingUrl(join)) {
    if (!record.provider && typeof ensureBriqMeetingLink === 'function') {
      actions.append(button('Join meeting', async () => {
        try { openNativeMeeting(await ensureBriqMeetingLink(record)); }
        catch (error) { workspaceAlert(error.message || 'Could not start the meeting.'); }
      }));
    } else actions.append(meetingAnchor('Join meeting',join));
  }
  if (!provider || record.editable) actions.append(button('Edit '+(record.type==='meeting'?'meeting':'event'),()=>{dialog.close();edit();}));
  actions.append(button('Done',()=>dialog.close()));
  body.replaceChildren(details,actions);
  dialog.showModal();
}

function openScheduledItem(item) {
  scheduleDetails(item, () => {
    if (item.provider) return editCloudEvent(item.provider,item);
    const series = item.scheduleOccurrence && workspaceRecords.find(record => record.id === item.id);
    return editRecord(item,series ? {record:series,key:item.scheduleOccurrence} : null);
  });
}

async function calendarUpcoming(source, accounts) {
  const local = source === 'all' || source === 'local' ? localRecordsFor('Scheduled').filter(visibleCalendarRecord) : [];
  const providers = Object.keys(calendarNames).filter(provider => accounts[provider]?.connected && !hiddenCalendarProviders.has(provider) && (source === 'all' || source === provider));
  const responses = await Promise.allSettled(providers.map(upcomingCloudEvents));
  const events = [...local], warnings = [];
  for (const [index,response] of responses.entries()) {
    if (response.status === 'fulfilled') events.push(...response.value);
    else warnings.push(calendarNames[providers[index]]+' · '+response.reason.message);
  }
  events.sort((a,b) => calendarDate(a.when)-calendarDate(b.when));
  return {events, warnings};
}

const hiddenCalendarProviders=new Set(JSON.parse(workspaceStorage.getItem('briq.hiddenCalendarProviders') || '[]'));
function visibleCalendarRecord(record) {
  return !hiddenCalendarProviders.has('apple') || !/^PRODID:[^\r\n]*\bApple(?: Inc\.)?\/\//im.test(record.icalSource || record.series || '');
}
function calendarNewAppointment(){
  const start = new Date(calendarState.date || Date.now());
  start.setHours(9, 0, 0, 0);
  const end = new Date(start);
  end.setHours(17);
  editRecord({type:'event', appointmentSchedule:true, availability:'free',
    when:calendarTime(start, false), end:calendarTime(end, false)});
}

function renderCalendarNavigation(ui) {
  const current = !folder && !activeEditor && (view === 'Calendar' || view === 'Scheduled');
  const source = calendarState.source;
  function openCalendar(changes) {
    if (!closeEditor(() => openCalendar(changes))) return;
    Object.assign(calendarState, changes);
    ui.go('Calendar');
  }
  const create = ui.disclosure('New', 'plus');
  const event = create.item('Event', 'calendar', () => calendarNewEvent(calendarState.date || new Date()));
  create.item('Tasks', 'form', () => sourceTaskDialog());
  create.item('Appointment schedule', 'scheduledMail', calendarNewAppointment);
  const menu = event.parentElement;
  menu.classList.add('sidebar-create-menu');
  const sources=ui.disclosure('All calendars','calendar');
  for(const [id,label,icon] of [['microsoft','Outlook',workspaceAppIcons['outlook.cloud.microsoft']],['google','Google Calendar',workspaceAppIcons['calendar.google.com']],['apple','Apple Calendar',appleCalendarIcon]]){
    const box=sources.checkbox(label,icon,!hiddenCalendarProviders.has(id),checked=>{
      if(checked)hiddenCalendarProviders.delete(id);else hiddenCalendarProviders.add(id);
      workspaceStorage.setItem('briq.hiddenCalendarProviders',JSON.stringify([...hiddenCalendarProviders]));
      for(const input of document.querySelectorAll('input[data-calendar-provider]')){
        if(input.dataset.calendarProvider===id)input.checked=checked;
      }
      if(current){calendarState.source='all';render()}
      notifyCalendarNavigation();
    });
    box.dataset.calendarProvider=id;
  }
  addSourceAction(sources,'Calendar');
  const eventsRow=ui.item('Events','calendar',() => {
    openCalendar({});
    if (view === 'Calendar') restoreCalendarScroll(0);
  },current && view === 'Calendar');
  const mini=element('section','','mini-month');eventsRow.after(mini);
  const selectedDay = calendarState.miniSelection || new Date();
  renderMiniMonth(mini,selectedDay,date=>openCalendar({date,miniSelection:date}));
  const accounts=getCalendarAccounts();
  ui.item('Scheduled','recent',() => ui.go('Scheduled'),current && view === 'Scheduled');
  const links=ui.disclosure('Booking links','link',false);
  const linkKey='briq.calendar.bookingLinks';
  function addLink(item){links.item(item.name,'link',()=>window.open(item.url,'_blank','noopener'));}
  for(const item of JSON.parse(workspaceStorage.getItem(linkKey)||'[]'))addLink(item);
  links.item('Add booking link','plus',async()=>{const value=await workspacePrompt('Booking page URL');if(!value)return;let url;try{url=new URL(value);if(url.protocol!=='https:')throw Error()}catch{return workspaceAlert('Enter an HTTPS booking page URL.');}const item={name:url.hostname,url:url.href};const stored=JSON.parse(workspaceStorage.getItem(linkKey)||'[]');if(!stored.some(x=>x.url===item.url)){workspaceStorage.setItem(linkKey,JSON.stringify([...stored,item]));addLink(item);}});
  const upcoming=ui.disclosure('Upcoming events','calendar',false);
  accounts.catch(() => ({})).then(async states => {
    const {events,warnings} = await calendarUpcoming(source,states);
    if (!mini.isConnected) return;
    if(warnings.length)upcoming.empty('Some calendars could not be loaded.');
    if(!events.length && !warnings.length)upcoming.empty('No upcoming events.');

    for (const event of events.slice(0,5)) {
      const row=upcoming.item(event.title || 'Untitled event',event.type==='meeting'?'video':'calendar',() => openScheduledItem(event));
      const start=calendarDate(event.when);
      const date=start.toLocaleDateString(undefined,{month:'short',day:'numeric'});
      const time=event.allDay?'All day':agendaClock(start);
      const label=row.querySelector('.context-item-label');
      if(label) {
        label.classList.add('upcoming-label');
        label.replaceChildren(element('span',event.title || 'Untitled event','upcoming-title'),
          element('small',date+' · '+time,'upcoming-date'));
      }
      row.ariaLabel=(event.title || 'Untitled event')+', '+date+', '+time;
      row.title = [event.title,calendarNames[event.provider] || 'Local calendar',start.toLocaleString()].join(' · ');
    }
  }).catch(() => {});
}

function restoreCalendarLink() {
  const params = window.workspaceRoute?.paramsFromLocation(location) || new URLSearchParams(location.search), view = params.get('calendar'), day = params.get('date');
  if (!Object.hasOwn(calendarViews, view)) return false;
  calendarState.view = view;
  if (/^\d{4}-\d{2}-\d{2}$/.test(day || '')) {
    const date = calendarDate(day);
    if (localDayKey(date) === day) calendarState.date = date;
  }
  return true;
}

function icalDate(time, component, property) {
  const id = component.getFirstProperty(property)?.getParameter('tzid');
  if (time.isDate || !id || time.zone !== ICAL.Timezone.localTimezone) return time.toJSDate();
  // A number of providers omit VTIMEZONE for IANA identifiers. Use the browser's timezone database.
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: id, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23', minute: '2-digit', second: '2-digit' });
  const desired = Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
  let stamp = desired;
  for (let pass = 0; pass < 4; pass++) {
    const p = Object.fromEntries(parts.formatToParts(stamp).map(({type,value}) => [type,value]));
    const difference = desired - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
    if (!difference) break;
    stamp += difference;
  }
  return new Date(stamp);
}

function calendarFields(event, start = event.startDate, end = event.endDate) {
  const source = event.component;
  const endValue = !start.isDate && start.compare(end) === 0 ? '' :
    calendarTime(icalDate(end, source, source.hasProperty('dtend') ? 'dtend' : 'dtstart'), end.isDate);
  return { title: event.summary || 'Untitled event', body: event.description || '', allDay: start.isDate,
    when: calendarTime(icalDate(start, source, 'dtstart'), start.isDate),
    end: endValue,
    guests: source.getAllProperties('attendee').map(p => String(p.getFirstValue())).filter(v => /^mailto:/i.test(v)).map(v => v.slice(7)),
    availability: source.getFirstPropertyValue('transp') === 'TRANSPARENT' ? 'free' : 'busy',
    reminder: relativeReminder(source),
    url: source.getFirstPropertyValue('url') || '', location: event.location || '' };
}

function readCalendarFile(text) {
  const root = new ICAL.Component(ICAL.parse(text));
  if (root.name !== 'vcalendar') throw Error('Choose an iCalendar file.');
  const groups = new Map();
  for (const component of root.getAllSubcomponents('vevent')) {
    const uid = component.getFirstPropertyValue('uid');
    if (!uid) throw Error('An event is missing its UID.');
    if (!groups.has(uid)) groups.set(uid, []);
    groups.get(uid).push(component);
  }
  const records = [];
  for (const [uid, components] of groups) {
    const master = components.find(c => !c.hasProperty('recurrence-id'));
    if (!master) throw Error('The file contains a changed occurrence without its series.');
    if (master.getFirstPropertyValue('status') === 'CANCELLED') continue;
    const calendar = new ICAL.Component('vcalendar');
    for (const prop of root.getAllProperties()) calendar.addProperty(new ICAL.Property(structuredClone(prop.toJSON())));
    if (!calendar.hasProperty('prodid')) calendar.addPropertyWithValue('prodid','-//Synchronous//Calendar//EN');
    for (const component of [...root.getAllSubcomponents('vtimezone'), ...components]) {
      calendar.addSubcomponent(new ICAL.Component(structuredClone(component.toJSON())));
    }
    const event = new ICAL.Event(calendar.getAllSubcomponents('vevent').find(c => !c.hasProperty('recurrence-id')));
    const fields = calendarFields(event);
    records.push({ id: crypto.randomUUID(), type: safeMeetingUrl(fields.url) ? 'meeting' : 'event', ...fields,
      icalUid: uid, ...{ [event.isRecurring() ? 'series' : 'icalSource']: calendar.toString() } });
  }
  if (!records.length) throw Error('The file contains no importable events.');
  return records;
}

function importCalendar() {
  const picker = element('input');
  picker.type = 'file'; picker.accept = '.ics,text/calendar';
  picker.onchange = async () => {
    const file = picker.files[0];
    if (!file) return;
    try {
      const incoming = readCalendarFile(await file.text());
      const next = [...workspaceRecords];
      for (const event of incoming) {
        const index = next.findIndex(r => r.icalUid === event.icalUid || r.id + '@synchronous.local' === event.icalUid);
        if (index < 0) next.push(event);
        else next[index] = { ...event, id: next[index].id, exceptions: next[index].exceptions };
      }
      const merged = persistRecords(recordsKey, workspaceRecords, next);
      if (!merged) return;
      workspaceRecords = merged;
      calendarState.date = calendarDate(incoming[0].when);
      render();
    } catch (error) { workspaceAlert('Could not import calendar. ' + error.message); }
  };
  picker.click();
}

function calendarOccurrences(record, start, end) {
  if (!record.series && !record.repeat) {
    const from = calendarDate(record.when);
    const until = calendarDate(record.end);
    const overlaps = from < end && (until > from ? until > start : from >= start || (record.allDay
      ? localDayKey(from) === localDayKey(start) : from.getTime() + 30*60000 > start.getTime()));
    return overlaps ? [{ item: record }] : [];
  }
  const source = record.series || calendarEvent(record);
  const components = new ICAL.Component(ICAL.parse(source)).getAllSubcomponents('vevent');
  const series = new ICAL.Event(components.find(c => !c.hasProperty('recurrence-id')));
  const iterator = series.iterator();
  const hits = [];
  const exceptions = record.exceptions || {};
  function add(item, key) {
    if (calendarDate(item.when) < end && calendarDate(item.end || item.when) >= start) hits.push({ item, key });
  }
  for (let i = 0; ; i++) {
    const time = iterator.next();
    if (!time || icalDate(time, series.component, 'dtstart') >= end) break;
    if (i >= 100000) throw Error('This repeating event exceeds the display limit: ' + record.title);
    const key = time.toString();
    if (Object.hasOwn(exceptions, key)) continue;
    const instance = series.getOccurrenceDetails(time);
    if (instance.item.component.getFirstPropertyValue('status') === 'CANCELLED') continue;
    add({ ...record, ...calendarFields(instance.item, instance.startDate, instance.endDate) }, key);
  }
  for (const [key, item] of Object.entries(exceptions)) if (item) add({ ...record, ...item }, key);
  return hits;
}

function occurrenceChange(record, key, item) {
  const fields = item && Object.fromEntries(['title','body','when','end','allDay','url','location','guests','availability','reminder'].map(k => [k,item[k]]));
  return { ...record, exceptions: { ...(record.exceptions || {}), [key]: fields } };
}

function disposeCalendar() {
  calendarState.gridObserver?.disconnect();
  calendarState.dateObserver?.disconnect();
  calendarState.instance?.destroy();
  calendarState.instance = null;
}

async function calendarShareSnapshot(start,end,providers) {
  const first=calendarDate(start),last=calendarDate(end);
  if(!start || !end || localDayKey(first)!==start || localDayKey(last)!==end || end<start ||
    Date.parse(end)-Date.parse(start)>=366*86400000) throw Error('Choose a calendar range of up to 366 days.');
  const until=new Date(last);until.setDate(until.getDate()+1);
  const events=[];
  function add({title,start,end,allDay,private:privateEvent}){
    const from=calendarDate(start),to=calendarDate(end);
    if(!Number.isFinite(+from) || from>=until || (to>from?to<=first:from<first))return;
    const begin=from<first?first:from,finish=to>until?until:to;
    const stamp=value=>allDay?localDayKey(value):value.toISOString();
    events.push({title:privateEvent?'Busy':String(title || '').trim().slice(0,512) || 'Untitled event',
      start:stamp(begin),end:finish>begin?stamp(finish):null,allDay:Boolean(allDay)});
  }
  for(const record of workspaceRecords){
    if(!['meeting','event'].includes(record.type))continue;
    const source=record.series || record.icalSource;
    const privateEvent=record.private || source && new ICAL.Component(ICAL.parse(source)).getAllSubcomponents('vevent')
      .some(event=>['PRIVATE','CONFIDENTIAL'].includes(String(event.getFirstPropertyValue('class')).toUpperCase()));
    for(const {item} of calendarOccurrences(record,first,until)){
      add({title:item.title,start:item.when,end:item.end,allDay:item.allDay,private:privateEvent});
    }
  }
  const params=new URLSearchParams({start:first.toISOString(),end:until.toISOString()});
  const connected=await Promise.all(providers.map(async provider=>{
    try {return (await cloudCalendarRequest(provider+'/events?'+params)).events;}
    catch(e) {throw Error(calendarNames[provider]+' · '+e.message);}
  }));
  for(const group of connected)for(const event of group)add(event);
  if(events.length>5000)throw Error('Choose a shorter date range to share up to 5,000 events.');
  return {start,end,events};
}

function availabilityHours(day,startTime,endTime,minutes) {
  function boundary(time){
    if(!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time))throw Error('Choose a date and working hours.');
    const stamp=day+'T'+time,date=calendarDate(stamp);
    if(!Number.isFinite(+date) || calendarTime(date,false)!==stamp)throw Error('That time does not exist on this date in your time zone. Choose a different time.');
    // Offset changes are not always one hour. Distinguish repeated wall times at either boundary.
    const tomorrow=new Date(date);tomorrow.setDate(tomorrow.getDate()+1);
    const delta=tomorrow.getTimezoneOffset()-date.getTimezoneOffset();
    if(delta>0 && calendarTime(new Date(+date+delta*60000),false)===stamp)throw Error('That clock time occurs twice on this date. Choose working hours outside the repeated hour.');
    return date;
  }
  const start=boundary(startTime),end=boundary(endTime);
  if(end<=start)throw Error('Working hours must end after they start.');
  if(!Number.isInteger(minutes) || minutes<1 || minutes>1440)throw Error('Choose a duration between 1 and 1,440 minutes.');
  return {start,end};
}

async function availabilityWindows({day,startTime,endTime,minutes,source}) {
  const {start,end}=availabilityHours(day,startTime,endTime,minutes);
  const busy=[],checked=[];
  function add(from,to,availability,allDay,provider) {
    if(availability==='free')return;
    const begin=calendarDate(from);
    let finish=calendarDate(to);
    if(!from || !Number.isFinite(+begin) || (to && !Number.isFinite(+finish)))throw Error('An event has an unreadable time.');
    if(!(finish>begin)){
      if(provider || (to && +finish!==+begin))throw Error('An event has an incomplete time range.');
      finish=new Date(begin);
      if(allDay)finish.setDate(finish.getDate()+1);else finish=new Date(+begin+30*60000);
    }
    if(begin<end && finish>start)busy.push([Math.max(+start,+begin),Math.min(+end,+finish)]);
  }
  if(source==='all' || source==='local') {
    const previousDay=calendarDate(day);previousDay.setDate(previousDay.getDate()-1);
    for(const event of workspaceRecords){
      if(!['event','meeting'].includes(event.type))continue;
      if(!event.when || !Number.isFinite(+calendarDate(event.when)) || (event.end && !Number.isFinite(+calendarDate(event.end))))throw Error('A local event has an unreadable time. Check the calendar before copying.');
      for(const {item} of calendarOccurrences(event,previousDay,end))add(item.when,item.end,item.availability,item.allDay,false);
    }
    checked.push('Local calendar');
  }
  if(source!=='local') {
    let accounts;
    try{accounts=await cloudCalendarRequest('status');}catch{throw Error('Connected calendars could not be checked. Retry or choose Local calendar only.');}
    const providers=source==='all'?Object.keys(calendarNames):[source];
    const range=new URLSearchParams({start:start.toISOString(),end:end.toISOString()});
    await Promise.all(providers.map(async provider=>{
      if(typeof accounts?.[provider]?.connected!=='boolean')throw Error('Connection status for '+(calendarNames[provider] || 'this calendar')+' is unknown.');
      if(!accounts[provider].connected){
        if(source===provider)throw Error(calendarNames[provider]+' is disconnected.');
        return;
      }
      try{
        const {events}=await cloudCalendarRequest(provider+'/events?'+range);
        if(!Array.isArray(events))throw Error();
        for(const event of events)add(event.start,event.end,event.availability,event.allDay,true);
      }catch{throw Error(calendarNames[provider]+' could not be checked. Retry or choose another source.');}
    }));
    for(const provider of providers)if(accounts[provider].connected)checked.push(calendarNames[provider]+' (primary)');
  }
  const windows=[],minimum=minutes*60000;
  let cursor=Math.max(+start,Math.ceil(Date.now()/60000)*60000);
  for(const [from,to] of busy.sort((a,b)=>a[0]-b[0])){
    if(from-cursor>=minimum)windows.push([new Date(cursor),new Date(from)]);
    cursor=Math.max(cursor,to);
  }
  if(+end-cursor>=minimum)windows.push([new Date(cursor),end]);
  return {windows,checked};
}

function copyCalendarAvailability(selectedDay) {
  const dialog=$('file-action-dialog'),form=element('form');
  $('file-action-title').textContent='Copy availability';
  const date=field('Date','input','',form);date.type='date';date.value=localDayKey(selectedDay);date.required=true;
  const hours=element('div','','availability-hours');form.append(hours);
  const start=field('Work starts','input','',hours),end=field('Work ends','input','',hours);
  for(const [input,time] of [[start,'09:00'],[end,'18:00']]){input.type='time';input.required=true;input.value=time;}
  const minutes=field('Meeting length (minutes)','input','',form);minutes.type='number';minutes.min='1';minutes.max='1440';minutes.required=true;minutes.value='30';
  const source=field('Check calendars','select','',form);
  if(workspaceHasProviderAPI)source.add(new Option('Local and all connected calendars','all'));
  source.add(new Option('Local calendar only','local'));
  const appendProvider=provider=>{if(!Array.from(source.options).some(option=>option.value===provider))source.add(new Option(calendarNames[provider]+' (primary) only',provider));};
  if(workspaceHasProviderAPI && Object.hasOwn(calendarNames,calendarState.source))appendProvider(calendarState.source);
  source.value=workspaceHasProviderAPI ? calendarState.source : 'local';
  const zone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  form.append(element('small','Time zone · '+zone));
  const status=element('p');status.setAttribute('role','status');
  const output=element('textarea');output.readOnly=true;output.hidden=true;output.rows=5;output.ariaLabel='Availability text';
  const actions=element('div','','dialog-actions'),preview=element('button','Preview times');
  const copy=button('Copy times',async()=>{
    try{await navigator.clipboard.writeText(output.value);status.textContent='Availability copied.';}
    catch{output.focus();output.select();status.textContent='Use your device’s Copy command for the highlighted text.';}
  },'primary');
  copy.disabled=true;actions.append(preview,copy);form.append(status,output,actions);
  let version=0;
  const reset=()=>{++version;output.hidden=true;output.value='';copy.disabled=true;preview.disabled=false;status.textContent='';};
  form.addEventListener('input',reset);form.addEventListener('change',reset);
  form.onsubmit=async event=>{
    event.preventDefault();reset();
    const revision=version;
    preview.disabled=true;status.textContent='Checking calendars…';
    try{
      const length=Number(minutes.value);
      const {windows,checked}=await availabilityWindows({day:date.value,startTime:start.value,endTime:end.value,minutes:length,source:source.value});
      if(revision!==version || !form.isConnected || !dialog.open)return;
      if(!windows.length){status.textContent='No upcoming '+length+'-minute windows in these working hours. Checked '+checked.join(', ')+'.';return;}
      const dateLabel=calendarDate(date.value).toLocaleDateString(undefined,{weekday:'long',year:'numeric',month:'long',day:'numeric'});
      const clock=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit',timeZoneName:'short'});
      output.value=['Available windows for a '+length+'-minute meeting',dateLabel+' · '+zone,...windows.map(([a,b])=>clock.format(a)+' – '+clock.format(b)),'Calendars checked: '+checked.join(', ')].join('\n');
      output.hidden=false;copy.disabled=false;status.textContent=windows.length+(windows.length===1?' window':' windows')+' available.';
    }catch(error){if(revision===version)status.textContent=error.message;}
    finally{if(revision===version)preview.disabled=false;}
  };
  $('file-action-body').replaceChildren(form);dialog.showModal();date.focus();
  if(workspaceHasProviderAPI)getCalendarAccounts().then(accounts=>{
    if(!form.isConnected)return;
    for(const provider of Object.keys(calendarNames))if(accounts[provider]?.connected)appendProvider(provider);
  }).catch(()=>{});
}

function manageCalendarShare(first,last) {
  const dialog=$('file-action-dialog'),body=$('file-action-body'),area=element('div','','share-manager');
  $('file-action-title').textContent='Share calendar';
  const status=element('p');status.setAttribute('role','status');
  const key='synchronous.share.calendar';
  const readKeys=()=>JSON.parse(workspaceStorage.getItem(key) || 'null');
  function withLock(fn){return navigator.locks?navigator.locks.request(key,fn):fn();}
  body.replaceChildren(area,status);dialog.showModal();
  if(workspaceStaticPreview){
    area.append(element('p','Calendar sharing requires a workspace server.'));
    return;
  }
  if(location.protocol==='file:'){
    const link=element('a','Open full workspace');
    link.href='http://127.0.0.1:8080/?calendar='+calendarState.view+'&date='+localDayKey(calendarState.date);
    area.append(element('p','Open the workspace server to publish a shared calendar link.'),link);
    return;
  }
  const defaults={start:localDayKey(first),end:localDayKey(new Date(last-1))};
  let remote,keys=readKeys(),accounts={};
  const active=()=>dialog.open && area.isConnected;
  function run(label,fn) {
    const control=button(label,async()=>{
      for(const action of area.querySelectorAll('button'))action.disabled=true;
      status.textContent='';
      try{await fn();}catch(e){status.textContent=e.message;}
      finally{for(const action of area.querySelectorAll('button'))action.disabled=false;}
    });
    area.append(control);
  }
  async function load() {
    keys=readKeys();remote=null;
    if(keys)try{remote=await shareRequest(keys);}catch(e){if(e.status!==404)throw e;}
  }
  function draw() {
    if(!active())return;
    area.replaceChildren(element('p','Anyone with the link can view the published event titles and times. Private events appear as Busy. Publish an update to share later changes.'));
    const range=remote?.item.calendar || defaults;
    const start=field('From date','input',range.start,area),end=field('Through date','input',range.end,area);
    start.type=end.type='date';
    const sources=Object.entries(accounts).filter(([,account])=>account.connected).map(([provider])=>{
      const label=element('label','Include '+calendarNames[provider],'calendar-share-source'),input=element('input');
      input.type='checkbox';input.checked=keys?.providers?.includes(provider) || false;
      label.prepend(input);area.append(label);return {input,provider};
    });
    if(remote){
      const url=remote.viewUrl || remote.url;
      const link=field('Calendar link','input',url,area);link.readOnly=true;link.onclick=()=>link.select();
      const open=element('a','Open shared calendar');open.href=url;open.target='_blank';open.rel='noopener noreferrer';
      if(['localhost','127.0.0.1'].includes(new URL(url).hostname))
        area.append(element('p','Share from a hosted workspace to give viewers access on other devices.'));
      run('Copy calendar link',async()=>{
        link.select();
        await navigator.clipboard.writeText(url);status.textContent='Calendar link copied.';
      });
      area.append(open);
    }
    run(remote?'Publish calendar update':'Create share link',async()=>{
      const providers=sources.filter(item=>item.input.checked).map(item=>item.provider);
      const calendar=await calendarShareSnapshot(start.value,end.value,providers);
      if(!active())return;
      const updating=Boolean(remote),expected=keys?.id;
      await withLock(async()=>{
        await load();
        if(updating && (remote?.item.type!=='Calendar' || keys?.id!==expected))
          throw Error('The calendar link changed. Reopen sharing to try again.');
        if(!updating && remote){draw();throw Error('A calendar link already exists. Publish an update to change it.');}
        if(updating){
          await shareRequest(keys,'POST',{calendar});
          keys={...keys,providers};
          workspaceStorage.setItem(key,JSON.stringify(keys));
        }else{
          keys={id:crypto.randomUUID(),owner:crypto.randomUUID(),providers};
          workspaceStorage.setItem(key,JSON.stringify(keys));
          await shareRequest(keys,'PUT',{type:'Calendar',name:'Shared calendar',calendar});
        }
        await load();
      });
      draw();status.textContent=updating?'Calendar updated on the same link.':'Calendar link ready.';
    });
    if(remote)run('Revoke calendar link',async()=>{
      if(!await workspaceConfirm('Remove access to the shared calendar?', 'Revoke link'))return;
      await withLock(async()=>{
        await shareRequest(keys,'DELETE');workspaceStorage.removeItem(key);await load();
      });
      draw();status.textContent='Calendar link revoked.';
    });
  }
  status.textContent='Loading calendar sharing…';
  Promise.all([load(),cloudCalendarRequest('status').then(value=>{accounts=value;}).catch(()=>{})])
    .then(()=>{draw();status.textContent='';}).catch(e=>{status.textContent=e.message;});
}

function calendarScrollArea(){
  return Array.from(document.querySelectorAll('.calendar-grid .fc-scroller')).find(el=>el.clientHeight && el.scrollHeight>el.clientHeight);
}
let pendingCalendarScroll=window.frameElement?.briqRestore?.state?.calendarScroll;
function restoreCalendarScroll(top){
  if(!Number.isFinite(top))return;
  const area=calendarScrollArea();
  if(area){
    pendingCalendarScroll=undefined;
    workspaceNavigation.restoreScroll(top,area);
  }else pendingCalendarScroll=top;
}

function renderMonthCalendar(host) {
  const inScout=window.frameElement?.dataset.scoutView==='Calendar';
  const toolbar = element('div', '', 'calendar-toolbar');
  const controls = element('div', '', 'calendar-controls');
  const heading = element('h2');
  heading.setAttribute('aria-live', 'polite');
  const dateText = element('time');
  const shortDate = element('time', '', 'calendar-short-date');
  heading.append(dateText,shortDate);
  const dayFormat = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'});
  function syncDate() {
    const focused = calendar.getDate();
    calendarState.date = focused;
    dateText.dateTime = date.value = localDayKey(focused);
    dateText.textContent = calendar.view.type === 'multiMonthYear' ? String(focused.getFullYear()) : calendar.view.type==='timeGridDay' ? dayFormat.format(focused) : focused.toLocaleDateString(undefined,{month:'long',year:'numeric'});
    dateText.title = focused.toLocaleDateString(undefined,{dateStyle:'full'});
    shortDate.dateTime = dateText.dateTime;
    shortDate.title = dateText.title;
    const compactFormat = calendar.view.type === 'timeGridDay' ? {month:'short',day:'numeric'} : {month:'short',year:'numeric'};
    shortDate.textContent = calendar.view.type === 'multiMonthYear' ? dateText.textContent : focused.toLocaleDateString(undefined,compactFormat);
  }
  const surface = element('section', '', 'calendar-surface');
  const calendarHost = element('div', '', 'calendar-grid');
  // In Scout, the Hub-style week strip navigates the same calendar as the
  // toolbar and voice commands. Keep the buttons mounted for keyboard focus.
  const week = inScout ? element('div', '', 'scout-week') : null;
  if (week) {
    week.setAttribute('role','group');
    week.ariaLabel = 'Agenda dates';
    for (let i=0;i<7;i++) {
      const day = button('',()=>calendar.gotoDate(day.dataset.date));
      day.append(element('small'),element('span'));
      week.append(day);
    }
    surface.append(week);
  }
  function syncScoutWeek(view) {
    week.hidden = view.type !== 'listWeek';
    if (week.hidden) return;
    const focus = calendar.getDate(), today = localDayKey(new Date());
    const monday = focus.getDate() - (focus.getDay()+6)%7;
    const selected = localDayKey(focus);
    for (const [i,day] of Array.from(week.children).entries()) {
      const date = new Date(focus);
      date.setDate(monday+i);
      const key = localDayKey(date);
      day.dataset.date = key;
      day.ariaLabel = date.toLocaleDateString(undefined,{dateStyle:'full'});
      day.ariaPressed = String(key===selected);
      day.ariaCurrent = key===today ? 'date' : null;
      day.firstChild.textContent = date.toLocaleDateString(undefined,{weekday:'short'});
      day.lastChild.textContent = date.getDate();
    }
  }
  const agenda = element('aside', '', 'day-itinerary');
  agenda.setAttribute('aria-label','Daily agenda');
  agenda.id='calendar-daily-agenda';
  agenda.hidden=true;
  function showDayAgenda(events, focus) {
    const from = new Date(focus); from.setHours(0,0,0,0);
    const until = new Date(from); until.setDate(until.getDate()+1);
    const shown = events.filter(e=>e.start < until && (e.end ? e.end>from : e.start>=from)).sort((a,b)=>a.start-b.start);
    const day=element('h3',from.toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric'}));
    const list=element('div','','itinerary-items');
    for (const event of shown) {
      const item=button('',()=>openCalendarEvent(event),'itinerary-event');
      item.append(element('time',event.allDay?'All day':agendaClock(event.start)),element('span',event.title));list.append(item);
    }
    if (!shown.length)list.append(element('p',search.value?'No matching events.':'No events scheduled.'));
    agenda.replaceChildren(element('small','Agenda'),day,list);
  }
  surface.append(agenda,calendarHost);
  const warning = element('div', '', 'calendar-warning');
  warning.setAttribute('role','status');
  const select = element('select');
  const viewPicker = element('div', '', 'calendar-view-picker');
  const viewLabel = element('span', '', 'calendar-view-label');viewLabel.setAttribute('aria-hidden','true');
  const fullViewName=element('span','','calendar-full-view-name');
  viewLabel.append(fullViewName);
  select.setAttribute('aria-label','Calendar view');
  for (const [id,label] of Object.entries(calendarViews)) select.add(new Option(label,id));
  select.value = calendarState.view;
  select.onchange = () => calendar.changeView(select.value);
  viewPicker.append(viewLabel,select);
  const destination = element('select'); destination.hidden = true; destination.setAttribute('aria-label','Create events in');
  destination.add(new Option('This workspace','local')); destination.onchange = () => {cloudCalendars.destination = destination.value;};
  const encounter = calendarNewEvent;
  const previous = ribbonTool('Previous period','previous',() => calendar.prev());
  const next = ribbonTool('Next period','next',() => calendar.next());
  controls.setAttribute('role','group');
  controls.setAttribute('aria-label','Calendar navigation');
  const today=button('Today',() => {calendarState.miniSelection=null;calendar.today();syncDate();notifyCalendarNavigation();});
  controls.append(today,previous,next);
  const search = element('input');
  search.type = 'search'; search.placeholder = 'Search this calendar'; search.setAttribute('aria-label',search.placeholder);
  search.value = calendarState.search || '';
  search.oninput = () => { calendarState.search = search.value; calendar.refetchEvents(); };
  const date = element('input');
  date.type = 'date'; date.title = 'Go to date'; date.setAttribute('aria-label','Go to date');
  date.onchange = () => { if (date.value) {calendar.gotoDate(date.value);syncDate();} };
  const cabinet = element('details', '', 'calendar-options');
  const summary = element('summary');summary.title = 'Select date';summary.setAttribute('aria-label',summary.title);
  summary.append(outlineIcon('calendarGrid'));
  const menu = element('div','','calendar-tool-menu');
  const dateLabel = element('label','Go to date');dateLabel.append(date);
  menu.append(dateLabel,destination);
  if (workspaceHasProviderAPI) menu.append(ribbonTool('Calendar accounts','plug',calendarAccounts,true),
    ribbonTool('Refresh calendars','redo',() => {
      calendarAccountsCache=null;upcomingCalendarCache.clear();render();
    },true));
  let timing=0;
  const matchesTiming=allDay=>!timing || Boolean(allDay)===(timing===1);
  const filters=toolbarChoiceMenu('Filter calendar','filter',['All events','All-day events','Timed events'],index=>{timing=index;calendar.refetchEvents();});
  cabinet.append(summary,menu);
  cabinet.onkeydown = e => {if(e.key === 'Escape') {cabinet.open = false;summary.focus();}};
  const shareCalendar = ()=>{
    manageCalendarShare(calendar.view.currentStart,calendar.view.currentEnd);
  };
  const period = element('div','','calendar-period');
  const agendaToggle=button('Agenda',()=>{
    agenda.hidden=!agenda.hidden;
    agendaToggle.setAttribute('aria-expanded',String(!agenda.hidden));
    calendar.updateSize();
  });
  agendaToggle.setAttribute('aria-controls',agenda.id);
  agendaToggle.setAttribute('aria-expanded','false');
  period.append(heading);
  toolbar.append(period);
  const searchRow=element('div','','library-toolbar calendar-search-row');
  const [more,morePanel]=toolbarMore('More calendar actions', [
      ['Copy availability',()=>copyCalendarAvailability(calendar.getDate())],
      ['Import calendar file', importCalendar],
      ['Export calendar', exportWorkspaceCalendar],
      ['Show or hide weekends', () => calendar.setOption('weekends', !calendar.getOption('weekends'))],
      ['Export visible agenda', () => {
        const {activeStart,activeEnd}=calendar.view;
        const events=calendar.getEvents().filter(event=>event.start<activeEnd && (event.end || event.start)>=activeStart)
          .sort((left,right)=>left.start-right.start);
        chartExportCsv('Calendar agenda',[['Event','Start','End','All day'],...events.map(e=>[e.title,e.startStr,e.endStr,e.allDay?'Yes':'No'])]);
      }]
    ]);
  const compactNavigation = element('div', '', 'calendar-compact-navigation');
  compactNavigation.append(button('Today',()=>{
    morePanel.hidePopover();
    today.click();
  }));
  morePanel.prepend(compactNavigation,agendaToggle);
  const share=ribbonTool('Share calendar link','link',()=>{
    if(morePanel.matches(':popover-open'))morePanel.hidePopover();
    shareCalendar();
  });
  morePanel.classList.add('calendar-overflow');
  morePanel.prepend(share,...filters,cabinet);
  const [find,searchField]=agendaSearch(search);
  const createActions=[
    ['Event',()=>encounter(calendar.getDate(),null,false)],
    ['All-day event',()=>encounter(calendar.getDate(),null,true)]
  ];
  const [create,createMenu]=toolbarMore('New calendar item',createActions);
  const compactView=element('select');
  compactView.ariaLabel='Calendar view';
  for(const [id,label] of Object.entries(calendarViews)) compactView.add(new Option(label,id));
  compactView.onchange=()=>{morePanel.hidePopover();calendar.changeView(compactView.value);};
  compactNavigation.append(compactView);
  create.classList.add('calendar-create');
  create.replaceChildren(outlineIcon('plus'),element('span','New'),outlineIcon('chevronDown'));
  searchRow.append(controls,viewPicker,create,createMenu,find,more,morePanel);
  toolbar.classList.add('calendar-workbar');
  toolbar.append(searchRow);
  const providerWarnings = element('div','','calendar-warning');
  providerWarnings.setAttribute('role','status');
  host.replaceChildren(toolbar,searchField,warning,providerWarnings,surface);
  const instances = new Map();
  function openCalendarEvent(event) {
    const {provider,remote}=event.extendedProps;
    if(provider)return openScheduledItem({...remote,provider,when:remote.start,type:remote.join?'meeting':'event'});
    const hit=instances.get(event.id);
    if(hit)scheduleDetails(hit.item,()=>editRecord(hit.item,hit.key?{record:hit.record,key:hit.key}:null));
  }
  function move(info) {
    const { record, key, item } = instances.get(info.event.id);
    const changed = { ...item, when:calendarTime(info.event.start,info.event.allDay),
      end:info.event.end ? calendarTime(info.event.end,info.event.allDay) : '', allDay:info.event.allDay };
    const latest = workspaceRecords.find(r => r.id === record.id);
    if (JSON.stringify(latest) !== JSON.stringify(record)) { info.revert(); render(); return; }
    const saved = key ? occurrenceChange(record,key,changed) : changed;
    const merged = persistRecords(recordsKey,workspaceRecords,workspaceRecords.map(r => r.id === saved.id ? saved : r));
    if (!merged) { info.revert(); return; }
    workspaceRecords = merged; calendar.refetchEvents();
  }
  const calendar = new FullCalendar.Calendar(calendarHost, {
    firstDay:Number(briqPreferences.get('weekStart') || 0), initialView:calendarState.view, initialDate:calendarState.date || new Date(), headerToolbar:false,
    scrollTime:'00:00:00', height:'100%', editable:true, selectable:true, nowIndicator:false, allDaySlot:false, dayMaxEvents:3,
    navLinks:true, eventResizableFromStart:true, defaultTimedEventDuration:'00:30:00', forceEventDuration:true,
    views: {
      multiMonthYear:{multiMonthMinWidth:240,multiMonthMaxColumns:4,dayMaxEvents:1,showNonCurrentDates:false},
      // Start the agenda on the selected day, even across a week boundary.
      ...(inScout ? {listWeek:{
        duration:{days:7},dateAlignment:'day',dateIncrement:{weeks:1},
        displayEventEnd:false,eventTimeFormat:{hour:'numeric',minute:'2-digit'}
      }} : {})
    },
    eventsSet(events){showDayAgenda(events,calendar.getDate())},
    dayHeaderContent(info) {
      if(inScout && info.view.type==='listWeek'){
        if(localDayKey(info.date)!==localDayKey(info.view.currentStart))return 'Upcoming';
        if(localDayKey(info.date)===localDayKey(new Date()))return 'Today';
        return info.date.toLocaleDateString(undefined,{weekday:'long',month:'short',day:'numeric'});
      }
      if(info.view.type==='dayGridMonth'){
        const name=element('span',info.text,'month-day-full'),initial=element('span',info.date.toLocaleDateString(undefined,{weekday:'narrow'}),'month-day-initial');
        initial.title=info.date.toLocaleDateString(undefined,{weekday:'long'});return {domNodes:[name,initial]};
      }
      if(!['timeGridWeek','timeGridDay'].includes(info.view.type))return info.text;
      const weekday=element('span',info.date.toLocaleDateString(undefined,{weekday:'short'}),'calendar-weekday');
      const dateNumber=element('span',String(info.date.getDate()),'calendar-date-number');
      return {domNodes:[weekday,dateNumber]};
    },
    datesSet(info) {
      if(week)syncScoutWeek(info.view);
      showDayAgenda(calendar.getEvents(),calendar.getDate());
      if(info.view.type==='multiMonthYear') {
        calendarHost.querySelectorAll('.fc-multimonth-title').forEach((title,index)=>{
          const firstDay=new Date(info.view.currentStart.getFullYear(),index,1);
          const openMonth=()=>calendar.changeView('dayGridMonth',firstDay);
          title.tabIndex=0;
          title.setAttribute('role','button');
          title.setAttribute('aria-label','Open '+firstDay.toLocaleDateString(undefined,{month:'long',year:'numeric'}));
          title.onclick=openMonth;
          title.onkeydown=event=>{
            if(event.key==='Enter' || event.key===' '){event.preventDefault();openMonth();}
          };
        });
      }
      const viewChanged = calendarState.view !== info.view.type;
      const dateChanged = !calendarState.date || localDayKey(calendarState.date)!==localDayKey(calendar.getDate());
      syncDate();
      calendarState.view = select.value = info.view.type;
      compactView.value = info.view.type;
      select.title = calendarViews[info.view.type];fullViewName.textContent = select.title;
      viewLabel.dataset.initial = select.title[0];
      if (viewChanged || dateChanged) {
        workspaceNavigation.changed();
        if (viewChanged) notifyCalendarNavigation();
      }
    },
    select(info) { calendar.unselect(); encounter(info.start,info.end,info.allDay); },
    eventClick(info) { openCalendarEvent(info.event); },
    eventDrop:move, eventResize:move,
    events(range,done) {
      instances.clear();
      if (calendarState.source !== 'all' && calendarState.source !== 'local') {
        warning.textContent = '';
        done([]);
        return;
      }
      const results = [];
      const issues = [];
      for (const record of workspaceRecords.filter(r => r.type === 'meeting' || r.type === 'event')) {
        if(!visibleCalendarRecord(record))continue;
        try {
          for (const hit of calendarOccurrences(record,range.start,range.end)) {
            const {item,key} = hit;
            if(!matchesTiming(item.allDay))continue;
            const query = search.value.trim().toLowerCase();
            if (query && ![item.title,item.body,item.location,...(item.guests || [])].some(v => v?.toLowerCase().includes(query))) continue;
            const id = record.id + (key ? '/' + key : '');
            instances.set(id,{record,key,item});
            results.push({id,title:item.title,start:item.when,end:item.end || undefined,allDay:Boolean(item.allDay)});
          }
        } catch (error) { issues.push(error.message); }
      }
      warning.textContent = issues.join(' · ');
      done(results);
    }
  });
  calendarState.instance = calendar;
  calendar.render();
  requestAnimationFrame(()=>restoreCalendarScroll(pendingCalendarScroll));
  calendarState.gridObserver = new ResizeObserver(() => calendar.updateSize());
  calendarState.gridObserver.observe(calendarHost);
  // Compare the rendered date with the space between Today and the view picker.
  const observer = new ResizeObserver(() => {
    const fullWidth=fullViewName.offsetWidth + 30;
    const available=heading.clientWidth + viewPicker.offsetWidth - dateText.offsetWidth;
    const compact=available < fullWidth;
    viewPicker.style.width=(compact ? 40 : fullWidth)+'px';
    viewLabel.classList.toggle('use-initial',compact);
    heading.classList.toggle('use-short-date', dateText.getBoundingClientRect().width > heading.clientWidth);
  });
  observer.observe(heading);
  observer.observe(dateText);
  observer.observe(viewLabel);
  observer.observe(fullViewName);
  calendarState.dateObserver = observer;
  attachConnectedCalendars(calendar,calendarHost,destination,search,providerWarnings,matchesTiming);
}

// Only edit the reminder expressed by the controls. Preserve imported email, absolute and end alarms.
function editableAlarm(component) {
  return component.getAllSubcomponents('valarm').find(alarm => {
    const trigger = alarm.getFirstProperty('trigger');
    const duration = trigger?.getFirstValue();
    return alarm.getFirstPropertyValue('action') === 'DISPLAY' && trigger?.getParameter('related') !== 'END' &&
      typeof duration?.toSeconds === 'function' && duration.toSeconds() <= 0 && duration.toSeconds() % 60 === 0;
  });
}
function relativeReminder(component) {
  const alarm = editableAlarm(component);
  return alarm ? Math.abs(alarm.getFirstPropertyValue('trigger').toSeconds() / 60) : null;
}
function writeInvitePreferences(component, record) {
  if (record.guests) {
    const remaining = new Map(record.guests.map(address => [address.toLowerCase(),address]));
    for (const attendee of component.getAllProperties('attendee')) {
      const uri = String(attendee.getFirstValue());
      if (/^mailto:/i.test(uri) && !remaining.delete(uri.slice(7).toLowerCase())) component.removeProperty(attendee);
    }
    for (const address of remaining.values()) {
      const attendee = component.addPropertyWithValue('attendee','mailto:' + address);
      attendee.setParameter('rsvp','TRUE');
    }
  }
  if (record.availability) component.updatePropertyWithValue('transp', record.availability === 'free' ? 'TRANSPARENT' : 'OPAQUE');
  if (record.reminder !== undefined && record.reminder !== relativeReminder(component)) {
    const previous = editableAlarm(component);
    if (previous) component.removeSubcomponent(previous);
    if (record.reminder !== null) {
      const alarm = new ICAL.Component('valarm');
      alarm.addPropertyWithValue('action','DISPLAY');
      alarm.addPropertyWithValue('description',record.title);
      alarm.addPropertyWithValue('trigger',ICAL.Duration.fromSeconds(-record.reminder * 60));
      component.addSubcomponent(alarm);
    }
  }
}

function exportWorkspaceCalendar() {
  const root = new ICAL.Component('vcalendar');
  root.addPropertyWithValue('version','2.0');
  root.addPropertyWithValue('prodid','-//Synchronous//Calendar//EN');
  const zones = new Set();
  for (const record of workspaceRecords.filter(item => ['event','meeting'].includes(item.type))) {
    const calendar = new ICAL.Component(ICAL.parse(calendarEvent(record)));
    for (const component of calendar.getAllSubcomponents()) {
      if (component.name === 'vtimezone') {
        const id = component.getFirstPropertyValue('tzid');
        if (zones.has(id)) continue;
        zones.add(id);
      }
      root.addSubcomponent(new ICAL.Component(structuredClone(component.toJSON())));
    }
  }
  downloadFile('Synchronous calendar.ics', 'text/calendar;charset=utf-8', root.toString() + '\r\n');
}

function findCalendarSlot(record, occurrence, when, end, allDay) {
  const start = calendarDate(when);
  const originalEnd = calendarDate(end);
  const dayCount = Math.max(1, Math.round((originalEnd - start) / 86400000) || 1);
  const duration = originalEnd > start ? originalEnd - start : 30 * 60000;
  function finish(date) {
    if (!allDay) return new Date(date.getTime() + duration);
    const result = new Date(date); result.setDate(result.getDate() + dayCount); return result;
  }
  const horizon = new Date(start); horizon.setDate(horizon.getDate() + 30);
  const busy = [];
  for (const entry of workspaceRecords.filter(r => ['event','meeting'].includes(r.type))) {
    if (entry.id === record.id && !occurrence) continue;
    for (const hit of calendarOccurrences(entry, start, finish(horizon))) {
      if (hit.item.availability === 'free' || (entry.id === record.id && hit.key === occurrence?.key)) continue;
      const from = calendarDate(hit.item.when);
      let until = calendarDate(hit.item.end);
      if (!(until > from)) {
        until = new Date(from);
        if (hit.item.allDay) until.setDate(until.getDate() + 1);
        else until.setMinutes(until.getMinutes() + 30);
      }
      busy.push([from,until]);
    }
  }
  let current = start;
  for (const [from,until] of busy.sort((a,b) => a[0] - b[0])) {
    if (from >= finish(current)) break;
    if (until <= current) continue;
    current = new Date(until);
    if (allDay && calendarTime(current,false).slice(-5) !== '00:00') {
      current.setDate(current.getDate() + 1); current.setHours(0,0,0,0);
    }
    if (current > horizon) return null;
  }
  return { when: calendarTime(current,allDay), end: calendarTime(finish(current),allDay) };
}

function agendaSearch(input){
  const field=toolbarSearch(input);
  const toggle=pageSearchToggle(field);
  field.classList.add('agenda-search-field');
  return [toggle,field];
}

function agendaClock(date) {
  return date.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'});
}

function renderScheduledAgenda(host) {
  const frame=element('section','','scheduled-agenda');
  const tools=element('header','','agenda-heading');
  const search=element('input');search.type='search';search.placeholder='Find an event';search.ariaLabel='Search schedule';
  const month=element('h2','Upcoming');
  const [find,searchField]=agendaSearch(search);
  tools.append(month,find,ribbonTool('New event','plus',()=>calendarNewEvent()));
  const filters=element('div','','agenda-choices');
  let type='All',reverse=false;
  for(const label of ['All','Events','Meetings'])filters.append(button(label,()=>{type=label;draw()}));
  const order=ribbonTool('Reverse date order','sort',()=>{reverse=!reverse;draw();panel.hidePopover()},true);
  const [more,panel]=toolbarMore('More schedule actions',[
    ['Open calendar',()=>navigate('Calendar')],
    ['Export as CSV',()=>chartExportCsv('Schedule',[['Title','Start','End','Location'],...matches().map(r=>[r.title,r.when,r.end,r.location])])]
  ]);
  panel.classList.add('agenda-more');panel.prepend(filters,order);tools.append(more,panel);
  const feed=element('div','','schedule-days');
  const warning=element('p','','calendar-warning');
  warning.setAttribute('role','status');
  const source=calendarState.source;
  let scheduled=source==='all' || source==='local' ? localRecordsFor('Scheduled').filter(visibleCalendarRecord) : [];
  function matches(){
    const term=search.value.trim().toLowerCase();
    const rows=scheduled.filter(r=>(type==='All'||r.type===(type==='Events'?'event':'meeting'))&&
      [r.title,r.body,r.when,r.location,...(r.guests||[])].some(v=>v?.toLowerCase().includes(term)));
    return reverse?rows.reverse():rows;
  }
  function draw(){
    feed.replaceChildren();
    for(const b of filters.children)b.setAttribute('aria-pressed',String(b.textContent===type));
    order.setAttribute('aria-pressed',String(reverse));
    let last='',lastMonth='',group;
    for(const r of matches()){
      const start=calendarDate(r.when),key=localDayKey(start);
      if(key.slice(0,7)!==lastMonth){
        lastMonth=key.slice(0,7);
        feed.append(element('h3',start.toLocaleDateString(undefined,{month:'long',year:'numeric'}),'schedule-month'));
      }
      if(key!==last){
        last=key;group=element('section','','agenda-date-group');
        const day=element('div','','agenda-date');
        day.append(element('small',start.toLocaleDateString(undefined,{weekday:'short'})),element('strong',String(start.getDate())),element('small',start.toLocaleDateString(undefined,{month:'short'})));
        const entries=element('div');group.append(day,entries);feed.append(group);
      }
      const item=button('',()=>openScheduledItem(r),'agenda-item');
      const origin=calendarNames[r.provider] || 'Local calendar';
      item.title=[r.title,origin,r.location].filter(Boolean).join(' · ');
      item.append(element('time',r.allDay?'All day':agendaClock(start)),outlineIcon(r.type==='meeting'?'video':'calendar'),element('span',r.title),element('small',[r.location,r.provider?origin:''].filter(Boolean).join(' · ')));
      group.lastElementChild.append(item);
    }
    if(!feed.childElementCount){
      const empty=element('div','','agenda-empty');
      empty.append(outlineIcon('calendar'),element('h3',search.value.trim()?'No matching events':'Your schedule is clear'),
        button('Open calendar',()=>navigate('Calendar')));
      feed.append(empty);
    }
  }
  search.oninput=draw;
  frame.append(tools,searchField,warning,feed);host.replaceChildren(frame);draw();
  if(source!=='local')getCalendarAccounts().then(async accounts=>{
    const {events,warnings}=await calendarUpcoming(source,accounts);
    if(!frame.isConnected)return;
    if(source!=='all' && !accounts[source]?.connected)warnings.push(calendarNames[source]+' is disconnected.');
    scheduled=events;warning.textContent=warnings.join(' · ');draw();
  }).catch(error=>{if(frame.isConnected)warning.textContent=error.message});
}

function renderMiniMonth(mini,selectedDay,onSelect){
  let cursor=new Date(selectedDay);cursor.setDate(1);
  function drawMonth(){
    const title = element('select');
    title.ariaLabel = 'Choose month';
    for (let month = 0; month < 12; month++) {
      const date = new Date(cursor.getFullYear(), month, 1);
      title.add(new Option(date.toLocaleDateString(undefined, {month:'long', year:'numeric'}), String(month)));
    }
    title.value = String(cursor.getMonth());
    title.onchange = () => { cursor.setMonth(Number(title.value)); drawMonth(); mini.querySelector('select').focus(); };
    const prev=button('‹',()=>{cursor.setMonth(cursor.getMonth()-1);drawMonth()});prev.ariaLabel='Previous month';
    const next=button('›',()=>{cursor.setMonth(cursor.getMonth()+1);drawMonth()});next.ariaLabel='Next month';
    const picker = element('label', '', 'mini-month-picker');
    const caption = element('span', title.selectedOptions[0].text);
    caption.setAttribute('aria-hidden', 'true');
    picker.append(caption, title);
    const header=element('header');header.append(picker,prev,next);const grid=element('div');
    for(const day of 'SMTWTFS')grid.append(element('small',day));
    for(let i=0;i<cursor.getDay();i++)grid.append(element('span'));
    const today=localDayKey(new Date());
    for(let day=1;day<=new Date(cursor.getFullYear(),cursor.getMonth()+1,0).getDate();day++){
      const date=new Date(cursor.getFullYear(),cursor.getMonth(),day);const b=button(String(day),()=>{selectedDay=date;drawMonth();onSelect(date)});b.ariaLabel=date.toDateString();
      if(localDayKey(date)===today)b.setAttribute('aria-current','date');
      b.setAttribute('aria-pressed',String(localDayKey(date)===localDayKey(selectedDay)));
      grid.append(b);
    }mini.replaceChildren(header,grid);
  }drawMonth();
}

// Keep the record and provider serializers on local ISO values while editing the date once.
function compactEventFields(form, {title, allDay, start, end, guests, meeting, addRoom, place, description}) {
  form.classList.add('compact-event');
  const timing = element('div','','event-timing');
  const date = field('Date','input','',timing);
  const from = field('Start','input','',timing);
  const to = field('End','input','',timing);
  const options = element('details');
  options.append(element('summary','More options'),allDay.parentElement);
  const until = field('End date','input','',options);
  date.type = until.type = 'date';
  from.type = to.type = 'time';
  date.required = true;
  start.parentElement.remove();
  end.parentElement.remove();
  const meetings = element('div','','event-meetings');
  meetings.append(meeting.parentElement);
  if (addRoom) meetings.append(addRoom);
  const main = [title.parentElement,timing,guests.parentElement,meetings,place.parentElement,description.parentElement];
  for (const child of [...form.children]) if (!main.includes(child)) options.append(child);
  form.append(...main,options);
  description.rows = 3;
  guests.placeholder = 'Add email addresses';
  const nextDay = value => {
    const day = calendarDate(value);
    day.setDate(day.getDate()+1);
    return localDayKey(day);
  };
  function sync() {
    const whole = allDay.checked;
    from.parentElement.hidden = to.parentElement.hidden = whole;
    from.required = !whole;
    to.required = !whole && end.required;
    until.required = whole;
    until.parentElement.firstChild.textContent = whole ? 'End date (exclusive)' : 'End date';
    start.type = end.type = whole ? 'date' : 'datetime-local';
    start.value = whole ? date.value : date.value + 'T' + from.value;
    end.value = whole ? until.value : to.value ? (until.value || date.value) + 'T' + to.value : '';
    to.setCustomValidity('');
    until.setCustomValidity('');
    if (end.value && end.value <= start.value) {
      const target = whole || until.value < date.value ? until : to;
      target.setCustomValidity('Choose a later end or set the end date in More options.');
    }
  }
  function refresh() {
    date.value = start.value.slice(0,10);
    from.value = start.value.slice(11) || '09:00';
    to.value = allDay.checked ? '09:30' : end.value.slice(11);
    until.value = end.value.slice(0,10) || (allDay.checked ? nextDay(date.value) : date.value);
    options.open ||= allDay.checked || until.value !== date.value;
    sync();
  }
  date.oninput = () => {
    until.value = allDay.checked && date.value ? nextDay(date.value) : date.value;
    sync();
  };
  allDay.onchange = () => {
    until.value = allDay.checked && date.value ? nextDay(date.value) : date.value;
    sync();
  };
  until.oninput = from.oninput = to.oninput = sync;
  until.oninvalid = () => { options.open = true; };
  refresh();
  return refresh;
}

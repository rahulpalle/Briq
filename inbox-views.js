// Home combines the records already available to the current workspace.
function homeInboxItems() {
  const items = [];
  for (const file of files.filter(f => !f.trash)) {
    items.push({title:file.name, kind:file.type, group:file.type === 'Chat' ? 'Chats' : 'Files', time:file.updated,
      icon:types[file.type]?.[0] || 'doc', detail:files.find(parent => parent.id === file.parent)?.name || 'Space',
      file, open:() => openWorkspaceFile(file)});
    if (file.type !== 'Folder') continue;
    for (const task of file.tasks || []) {
      if (task.status === 'Done') continue;
      items.push({title:task.title, kind:'Task', group:'Tasks', time:file.updated, icon:'form', detail:file.name,
        open:() => projectTaskDialog(file, task)});
    }
  }
  for (const record of workspaceRecords) {
    const kind = {draft:'Draft', event:'Event', meeting:'Meeting'}[record.type];
    if (!kind) continue;
    items.push({title:record.title || 'Untitled '+kind.toLowerCase(), kind, group:kind === 'Draft' ? 'Mail' : 'Calendar',
      time:Number(record.updated) || Date.parse(record.updated || record.when) || 0,
      detail:record.recipient || (record.when ? calendarDate(record.when).toLocaleDateString() : ''),
      icon:{Draft:'draft', Event:'calendar', Meeting:'video'}[kind], open:() => editRecord(record)});
  }
  try {
    const drafts=JSON.parse(workspaceStorage.getItem(messageDraftsKey) || '[]');
    for(const draft of drafts)items.push({title:draft.email,kind:'Message draft',group:'Chats',time:draft.sent,icon:'message',
      detail:draft.message,open:()=>{navigate('Messages');const target=Array.from($('local-workspace').querySelectorAll('.messages-conversation')).find(row=>row.textContent.includes(draft.email));target?.click()}});
  } catch {}
  return items.sort((a,b) => b.time-a.time);
}

function inboxDateLabel(value) {
  if (!value) return 'Undated';
  const day = new Date(value), today = new Date(), yesterday = new Date();
  yesterday.setDate(today.getDate()-1);
  if (day.toDateString() === today.toDateString()) return 'Today';
  if (day.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return day.toLocaleDateString(undefined,{month:'short',day:'numeric',year:'numeric'});
}

function inboxSection(title) {
  const head = element('header','','inbox-title');
  head.append(element('h1',title));
  return head;
}

function scopeButtons(labels, active, select) {
  const choices = element('div','','inbox-scopes');
  choices.setAttribute('role','group');
  for (const label of labels) {
    const item = button(label,() => {
      for (const b of choices.children) b.setAttribute('aria-pressed',String(b === item));
      select(label);
    });
    item.setAttribute('aria-pressed',String(label === active));
    choices.append(item);
  }
  return choices;
}

function drawHomeInbox(target) {
  const head = inboxSection('Workspace inbox');
  const search = document.createElement('input');
  search.type='search'; search.placeholder='Find in inbox'; search.ariaLabel=search.placeholder;
  const searchRow=toolbarSearch(search);
  const toggle=pageSearchToggle(searchRow);
  head.append(toggle);
  const items=homeInboxItems(), list=element('div','','inbox-feed');
  let selected='All';
  function draw() {
    const term=search.value.trim().toLowerCase();
    list.replaceChildren();
    let last;
    for (const item of items) {
      if (selected !== 'All' && selected !== item.group) continue;
      if (term && ![item.title,item.kind,item.detail].join(' ').toLowerCase().includes(term)) continue;
      const day=inboxDateLabel(item.time);
      if (day !== last) list.append(element('h2',day));
      last=day;
      const row=button('',item.open,'inbox-row');
      row.append(outlineIcon(item.icon),element('span',item.title),element('small',item.detail),element('small',item.kind));
      if(item.file){warmOfficeOnIntent(row,item.file);enableScoutFileDrag(row,item.file)}
      list.append(row);
    }
    if (!items.length && !term && selected==='All') list.append(emptyPanel('home','No recent items yet','Files you open will appear here.'));
    else if (!list.childElementCount) list.append(element('p',term?'No matching items.':'No items in this view yet.','inbox-empty'));
  }
  search.oninput=draw;
  target.replaceChildren(head,searchRow,scopeButtons(['All','Files','Chats','Mail','Calendar','Tasks'],selected,label=>{selected=label;draw()}),list);
  draw();
}

// Beta only syncs synchronous.* keys. An unsupported key rejects the whole
// batch, including Scout's file edit and its conversation receipt.
const workspaceActivityKey=window.betaAccount?'synchronous.activity':'briq.preview.activity';
const activityScopes=['Timeline','Analytics'];
let activeActivityScope='Timeline';

function recordWorkspaceChanges(changes, previous, userInitiated) {
  try {
    const key=workspaceActivityKey;
    const history=JSON.parse(workspaceStorage.getItem(key) || '[]');
    const actor=userInitiated ? (window.betaAccount?.email || workspaceStorage.getItem(displayNameKey) || 'You') : '';
    const time=Date.now();
    const events=changes.map(file=>{
      const old=previous.get(file.id);
      let action=file.trash?'Moved to Trash':!old?'Created':old.trash?'Restored':old.name!==file.name?'Renamed':old.parent!==file.parent?'Moved':'Updated';
      let change='';
      if(action==='Updated' && old.tasks && file.tasks){
        const earlier=new Map(old.tasks.map(task=>[task.id,task.status]));
        const updatedTasks=file.tasks.filter(task=>earlier.has(task.id) && earlier.get(task.id)!==task.status);
        if(updatedTasks.length===1){
          const task=updatedTasks[0];
          action=task.status==='Done'?'Completed a task in':earlier.get(task.id)==='Done'?'Reopened a task in':'Changed a task in';
          change=task.title+' · '+task.status;
        }
      }
      return {time,id:file.id,name:file.name,type:file.type,actor,action,change,priorName:action==='Renamed'?old.name:''};
    });
    workspaceStorage.setItem(key,JSON.stringify([...events,...(Array.isArray(history)?history:[])].slice(0,200)));
  } catch {}
}

function drawWorkspaceActivity(page,analytics) {
  const heading=inboxSection(activeActivityScope);
  const feed=element('section','','inbox-feed activity-feed');
  let logs=[];
  try {const saved=JSON.parse(workspaceStorage.getItem(workspaceActivityKey) || '[]'); if(Array.isArray(saved))logs=saved;} catch {}
  const byId=new Map(files.map(f=>[f.id,f]));
  let last;
  for(const event of logs) {
    const day=inboxDateLabel(event.time);
    if(last!==day)feed.append(element('h2',day));
    last=day;
    const file=byId.get(event.id);
    const row=file?button('',()=>file.trash?navigate('Trash'):openWorkspaceFile(file),'inbox-row'):element('div','','inbox-row');
    const type=event.type || file?.type;
    const subject=element('span','','activity-entry');
    const phrase=element('span','','activity-phrase');
    if(event.actor)phrase.append(element('span',event.actor+' '));
    const verb=event.action==='Moved to Trash'?'Trashed':event.action;
    phrase.append(event.actor?verb[0].toLowerCase()+verb.slice(1):verb, ' ', element('strong',event.name));
    subject.append(phrase);
    const context=[type,event.change,event.priorName?'Previously '+event.priorName:''].filter(Boolean);
    if(context.length)subject.append(element('small',context.join(' · ')));
    row.append(outlineIcon(types[type]?.[0] || 'doc'),subject,element('time',new Date(event.time).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})));
    feed.append(row);
  }
  if(!logs.length)feed.append(element('p','File and folder changes will appear here.','inbox-empty'));
  const scopes=scopeButtons(activityScopes,activeActivityScope,tab=>{
    activeActivityScope=tab;heading.querySelector('h1').textContent=tab;
    feed.hidden=tab!=='Timeline';analytics.hidden=tab!=='Analytics';
    window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Activity'}));
  });
  scopes.classList.add('activity-local-scopes');
  feed.hidden=activeActivityScope!=='Timeline';analytics.hidden=activeActivityScope!=='Analytics';
  page.append(heading,scopes,feed,analytics);
}

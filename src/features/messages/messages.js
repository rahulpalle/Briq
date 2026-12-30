const messageDraftsKey='synchronous.messageDrafts';
let messageCleanup, pendingMessageRequest;
const unsentMessages=new Map();
const messageDate=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'});
const messageTime=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
const messageDay=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
const messageDayWithYear=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric'});

function messageListTimestamp(value,now=new Date()){
  const date=new Date(value);
  if(date.toDateString()===now.toDateString())return messageTime.format(date);
  const yesterday=new Date(now);
  yesterday.setDate(yesterday.getDate()-1);
  if(date.toDateString()===yesterday.toDateString())return 'Yesterday';
  return (date.getFullYear()===now.getFullYear()?messageDay:messageDayWithYear).format(date);
}


let messageNavigation, deferredMessageAction, messageNavigationVersion = '';


function conversationFind(log) {
  const bar = element('div', '', 'conversation-find');
  const input = element('input');
  input.type = 'search';
  input.placeholder = 'Find messages';
  input.setAttribute('aria-label', 'Find in loaded messages');
  const status = element('span', '', 'conversation-find-count');
  status.setAttribute('role','status');
  let selectedId = null;
  const trigger = ribbonTool('Find in conversation','find', () => {
    if (!bar.hidden) return close(true);
    bar.hidden = false;
    trigger.setAttribute('aria-expanded','true');
    input.focus();
  });
  trigger.setAttribute('aria-expanded','false');
  const previous = ribbonTool('Previous match','previous', () => refresh(-1,true));
  const next = ribbonTool('Next match','next', () => refresh(1,true));
  const dismiss = ribbonTool('Close conversation search','close', () => close(true));
  function refresh(step=0, scroll=false) {
    const term = input.value.trim().toLowerCase();
    const matches = [];
    for (const row of log.children) {
      row.classList.remove('conversation-find-current');
      if (term && Array.from(row.querySelectorAll(':scope > p,:scope > a,.slack-message-content > p,.slack-message-content > a')).some(node=>node.textContent.toLowerCase().includes(term))) matches.push(row);
    }
    let index = matches.findIndex(row=>(row.dataset.findKey || row.dataset.sourceMessage)===selectedId);
    if (index < 0 && matches.length) index = 0;
    else if (matches.length) index = (index + step + matches.length) % matches.length;
    const active = matches[index];
    selectedId = active?.dataset.findKey || active?.dataset.sourceMessage;
    previous.disabled = next.disabled = matches.length < 2;
    const count = !term ? '' : !active ? 'No matches' : (index+1) + ' of ' + matches.length;
    if (status.textContent !== count) status.textContent = count;
    if (active) {
      active.classList.add('conversation-find-current');
      if (scroll) active.scrollIntoView({block:'nearest'});
    }
  }
  function close(focus=false) {
    bar.hidden = true;
    trigger.setAttribute('aria-expanded','false');
    input.value = '';
    refresh();
    if (focus) trigger.focus();
  }
  input.addEventListener('input',()=>{selectedId=null;refresh(0,true);});
  bar.addEventListener('keydown',event=>{
    if(event.key==='Escape') {event.stopPropagation();event.preventDefault();close(true);}
    else if(event.target===input && event.key==='Enter') {event.preventDefault();refresh(event.shiftKey?-1:1,true);}
  });
  const field=toolbarSearch(input);
  field.append(status);
  bar.append(field,previous,next,dismiss);
  bar.hidden = true;
  return {trigger,bar,refresh,close};
}

function updateMessageNavigation() {
  if (!messageNavigation) return;
  const state = messageNavigation.state();
  const version = JSON.stringify([state.current,state.composing,state.section]);
  if (version === messageNavigationVersion) return;
  messageNavigationVersion = version;
  queueMicrotask(() => window.dispatchEvent(new CustomEvent('section-navigation-changed', {detail:'Messages'})));
}

function registerMessageNavigation(controller) {
  messageNavigation = controller;
  updateMessageNavigation();
  if (deferredMessageAction) {
    const action = deferredMessageAction;
    deferredMessageAction = null;
    queueMicrotask(() => {
      if (view === 'Messages' && messageNavigation === controller) action(controller);
    });
  }
}

function localConversationRows(entries) {
  const rows = new Map();
  for (const item of entries) {
    if (!item.email) continue;
    const row=rows.get(item.email) || {id:item.email,name:item.email,updated:0,hasSent:false,hasShared:false};
    row.updated=Math.max(row.updated,item.sent || 0);
    row.hasSent ||= Boolean(item.hasSent || item.outgoing);
    row.hasShared ||= Boolean(item.hasShared || /https?:\/\//i.test(item.message || ''));
    rows.set(item.email,row);
  }
  return [...rows.values()].sort((a,b) => b.updated - a.updated);
}

function openMessageSearchResult(row) {
  if (!closeEditor(()=>openMessageSearchResult(row))) return;
  if (view!=='Messages' || !messageNavigation) navigate('Messages');
  if (row.local && workspaceStaticPreview && !window.betaAccount) {
    disposeMessages();
    const host=$('local-workspace');
    host.replaceChildren();
    renderMessages(host,true);
  }
  const visit=controller=>controller.thread(row);
  if(messageNavigation) visit(messageNavigation);
  else deferredMessageAction=visit;
}

const messageProviderKey='briq.hiddenMessageProviders';
const messageProviders=[
  ['Microsoft Teams','teams.microsoft.com','teams'],['Google Chat','chat.google.com','googlechat'],
  ['Discord','discord.com','discord'],['Slack','slack.com','slack']
];
function hiddenMessageProviders(){
  return new Set(JSON.parse(workspaceStorage.getItem(messageProviderKey) || '[]'));
}
const messageBookmarksKey='briq.messageBookmarks';
const messageSections=[
  ['Feed','conversationStack','conversations'],
  ['Pinned','pin','pinned conversations'],['Starred','star','starred conversations'],
  ['Recents','recent','recent conversations'],['Channels','channelHash','channels'],
  ['Groups','people','groups'],['Texts','chat','texts'],['Invites','people','invites'],
  ['Contacts','people','contacts'],['Archived','archive','archived conversations'],
  ['Trash','trash','conversations in Trash'],['Tags','tag','tagged conversations']
];
function messageSectionRows(label,rows){
  const saved=JSON.parse(workspaceStorage.getItem(messageBookmarksKey) || '{}');
  const folder=label==='Archived' || label==='Trash' ? label : undefined;
  const hidden=hiddenMessageProviders();
  const excluded=new Set(messageProviders.filter(([,domain])=>hidden.has(domain)).flat().map(value=>value.toLowerCase()));
  rows=rows.filter(row=>saved[row.id]?.folder===folder && !excluded.has(row.provider?.toLowerCase?.()));
  switch(label){
    case 'Pinned': case 'Starred': return rows.filter(r=>saved[r.id]?.[label]);
    case 'Channels': return rows.filter(r=>r.kind==='channel');
    case 'Groups': return rows.filter(r=>r.kind==='dm'||r.kind==='group');
    case 'Texts': return rows.filter(r=>!r.kind||r.kind==='direct');
    case 'Sent': return rows.filter(r=>r.hasSent);
    case 'Shared': return rows.filter(r=>r.hasShared);
    default: return [...rows].sort((a,b)=>b.updated-a.updated);
  }
}
function messageBookmarks(id,onChange,{icons=false}={}){
  return ['Pinned','Starred'].map((label,i)=>{
    const text=document.createTextNode('');
    const action=button('',()=>{
      const saved=JSON.parse(workspaceStorage.getItem(messageBookmarksKey)||'{}');
      saved[id]||={};
      saved[id][label]=!saved[id][label];
      workspaceStorage.setItem(messageBookmarksKey,JSON.stringify(saved));
      paint();
      onChange?.();
    });
    function paint(){
      const active=!!JSON.parse(workspaceStorage.getItem(messageBookmarksKey)||'{}')[id]?.[label];
      text.textContent=active?(i?'Unstar':'Unpin'):(i?'Star':'Pin');
      action.setAttribute('aria-pressed',String(active));
    }
    if(icons)action.append(outlineIcon(i?'star':'pin'));
    action.append(text);
    paint();
    return action;
  });
}
function messageFolderActions(id,onChange){
  const saved=JSON.parse(workspaceStorage.getItem(messageBookmarksKey) || '{}');
  const folder=saved[id]?.folder;
  function move(next){
    const current=JSON.parse(workspaceStorage.getItem(messageBookmarksKey) || '{}');
    current[id]={...current[id],folder:next};
    workspaceStorage.setItem(messageBookmarksKey,JSON.stringify(current));
    onChange();
  }
  if(folder==='Trash')return [button('Restore',()=>move())];
  return [
    folder==='Archived'?button('Unarchive',()=>move()):button('Archive',()=>move('Archived')),
    button('Move to Trash',()=>move('Trash'))
  ];
}
function renderMessagesNavigation(ui) {
  if(activeOrganization){
    ui.section('Channels');
    ui.item('General','channelHash',()=>ui.go('Messages'),true);
    ui.item('Members','people',()=>navigate('Organizations',null,null,null,{section:'members',id:activeOrganization.id}));
    return;
  }
  const current = view === 'Messages' && !activeEditor ? messageNavigation : null;
  const state = current?.state();
  function invoke(action) {
    if (!closeEditor(() => invoke(action))) return;
    if (view !== 'Messages' || !messageNavigation) ui.go('Messages');
    if (view !== 'Messages') return;
    if (messageNavigation) action(messageNavigation);
    else deferredMessageAction = action;
  }
  const create = ui.disclosure('New', 'plus');
  const channel = create.item('Channel', 'channelHash', () => invoke(controller => controller.channel()));
  channel.parentElement.classList.add('sidebar-create-menu');
  create.item('Message', 'chat', () => invoke(controller => controller.compose()));
  create.item('Contact', 'people', () => invoke(controller => controller.contact()));
  const providers=ui.disclosure('All messages','conversationStack');
  let all;
  for(const [name,domain] of messageProviders){
    const box=providers.checkbox(name,workspaceAppIcons[domain],!hiddenMessageProviders().has(domain),checked=>{
      const hidden=hiddenMessageProviders();
      if(checked)hidden.delete(domain);else hidden.add(domain);
      workspaceStorage.setItem(messageProviderKey,JSON.stringify([...hidden]));
      for(const input of document.querySelectorAll('input[data-message-provider]')){
        if(input.dataset.messageProvider===domain)input.checked=checked;
      }
      current?.refreshProviders?.();
    });
    box.dataset.messageProvider=domain;
    all=box.closest('details');
  }
  addSourceAction(providers,'Messages');
  all.classList.add('all-messages-row');
  all.querySelector('summary').addEventListener('click',()=>{
    if(current && (state.current || state.composing || state.section))invoke(controller=>controller.all());
  });
  for(const [label,icon] of messageSections){
    if(label==='Tags')continue;
    const item=ui.item(label,icon,()=>invoke(controller=>controller.section(label)),state?.section===label);
    if(label==='Feed')item?.setAttribute('data-message-feed','');
  }
}

let captureMessagePosition=null;
let pendingMessagePosition=window.frameElement?.briqRestore?.state?.messages;
const messageReloadKey='briq.messages.reload.'+(workspaceAccountKey||'')+'.'+location.pathname+'.'+(typeof betaAccount==='undefined'?'guest':betaAccount.id);
window.addEventListener('briq-organizations-updated',()=>{
  messageNavigationVersion='';
  if(view==='Messages')window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Messages'}));
});
if(window.parent===window){
  if(performance.getEntriesByType('navigation')[0]?.type==='reload'){
    try{
      const saved=JSON.parse(sessionStorage.getItem(messageReloadKey));
      if(saved?.url===location.href)pendingMessagePosition=saved.position;
    }catch{}
  }
  window.addEventListener('pagehide',()=>{
    try{sessionStorage.setItem(messageReloadKey,JSON.stringify({url:location.href,position:captureMessagePosition?.() || pendingMessagePosition}));}catch{}
  });
}
function disposeMessages(){
  captureMessagePosition=null;
  $('collection-actions')?.querySelector('.comm-context-actions[data-section=Messages]')?.remove();
  messageNavigation=null;messageNavigationVersion='';
  if(view!=='Messages')deferredMessageAction=null;
  messageCleanup?.();
  messageCleanup=null;
}

function messagesToolbar(tabs,tools,searchRow,more,select,compose,channel,accounts){
  tabs.setAttribute('aria-label','Conversation views');
  const views=['Read','Unread'];
  function selectView(name){
    for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.name===name));
    select(name);
  }
  if(accounts)tabs.append(accounts.trigger,accounts.panel);
  else for(const name of views){
    const tab=button('',()=>selectView(name));
    tab.dataset.name=tab.ariaLabel=tab.title=name;
    tab.append(outlineIcon(name==='Read'?'message':'mail'),element('span',name));
    tab.setAttribute('aria-pressed',String(name==='Read'));tabs.append(tab);
  }
  const menu=libraryPopup('New','plus');
  menu.trigger.classList.add('messages-new');
  menu.trigger.append(element('span','New'),outlineIcon('chevronDown'));
  menu.panel.classList.add('mail-toolbar-menu');
  for(const [label,icon,action] of [
    ['Channel','channelHash',channel],
    ['Messages','chat',compose],
    ['Contact','people',()=>messageNavigation.contact()]
  ]){
    const item=button(label,()=>{menu.panel.hidePopover();action();});
    item.prepend(outlineIcon(icon));
    menu.panel.append(item);
  }
  tools.append(menu.trigger,menu.panel,pageSearchToggle(searchRow),more.trigger,more.panel);
}

function messagesStartEmpty(compose,importConversation,emptyInbox=true){
  const wrap=element('div','','upcoming-empty messages-start-empty');
  const actions=element('div','','empty-meeting-actions');
  for(const [label,icon,run] of [['New message','plus',compose],['Import conversation','import',importConversation]]){
    const action=button(label,run);action.prepend(outlineIcon(icon));actions.append(action);
  }
  wrap.append(
    emptyArt('message'),
    element('h2',emptyInbox?'No messages yet':'No conversations yet'),
    element('p',emptyInbox?'Send a message to start a conversation.':'Write your first message or import a conversation.'),
    actions
  );
  return wrap;
}
function renderMessages(host,localOnly=false,openImport=false){
  if(activeOrganization)return renderOrganizationThread(host);
  if((workspaceStaticPreview || (workspaceHasServer && !window.betaAccount)) && !localOnly)return renderPublicMessages(host);
  const hosted=Boolean(window.betaAccount);
  const lifetime=new AbortController();
  let latestInboxId;
  let poll,refreshVersion=0,conversations=[],older=[],recent=[],cursor=null,loaded=false,sending=false;
  let inboxKey, messageRecipient='',searchAnchor=null;
  messageCleanup=()=>{clearTimeout(poll);lifetime.abort();};
  const drafts=()=>JSON.parse(workspaceStorage.getItem(messageDraftsKey) || '[]');
  const historyKey='synchronous.importedMessageHistory';
  const readImports=()=>JSON.parse(workspaceStorage.getItem(historyKey) || '[]');
  let imported=readImports();
  const importedFindKeys = new WeakMap();
  function inboxItems(){
    const latest=new Map(conversations.map(item=>[item.email,item]));
    for(const item of imported){
      if(!latest.has(item.email) || latest.get(item.email).sent<item.sent)latest.set(item.email,item);
    }
    return Array.from(latest.values());
  }
  function importHistory(){
    more.panel.hidePopover();
    importCsvDialog('Import message history',
      'Include Contact and Message. Date and Direction are optional. Imported history stays in your workspace and sends no messages.',
      [['Contact','Message','Date','Direction'],['alex@example.com','See you Monday','2026-12-01T09:00:00Z','incoming']], rows=>{
        const address=document.createElement('input');address.type='email';
        const now=Date.now();
        const batch=rows.map((row,i)=>{
          const email=(row.contact || row.email || '').toLowerCase(), message=row.message || row['latest message'];
          address.value=email;
          if(!email || !address.validity.valid || !message)throw Error('Row '+(i+2)+' needs a contact email and a message.');
          const direction=(row.direction || 'incoming').toLowerCase();
          if(!['incoming','outgoing'].includes(direction))throw Error('Row '+(i+2)+' needs incoming or outgoing as its direction.');
          const sent=row.date?Date.parse(row.date):now;
          if(!Number.isFinite(sent))throw Error('Row '+(i+2)+' has an invalid date.');
          return {email,message,sent,outgoing:direction==='outgoing',undated:!row.date,imported:true};
        });
        return ()=>{
          const next=readImports();
          const identity=item=>JSON.stringify([item.email,item.message,item.outgoing,item.undated?null:item.sent]);
          const seen=new Set(next.map(identity));
          for(const item of batch){
            const key=identity(item);
            if(!seen.has(key)){next.push(item);seen.add(key);}
          }
          workspaceStorage.setItem(historyKey,JSON.stringify(next));
          imported=next;showInbox();
        };
      });
  }
  const layout=element('section','','messages-workspace comm-conversations');
  let category='Feed',readFilter=null;
  layout.setAttribute('aria-label','Messages');
  const sidebar=element('aside','','messages-inbox');
  const search=element('input');
  search.type='search';search.placeholder='Search messages';
  search.setAttribute('aria-label',search.placeholder);
  const results=element('ul','','messages-conversations');
  const empty=element('div','','messages-empty');
  sidebar.append(results,empty);

  const thread=element('section','','messages-thread');
  const heading=element('h2');
  const history=element('div','','messages-history');
  const olderButton=button('Load earlier messages',loadOlder);
  const log=element('ol','','messages-log');
  log.setAttribute('role','log');
  log.setAttribute('aria-label','Conversation');
  history.append(olderButton,log);
  function acknowledgeBeta(messageId,seen=false){
    const key='beta/'+window.betaAccount.id;
    acknowledgeBatch(key,[messageId],seen,()=>fetchMessages('?ack',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({messageId,seen})}));
  }
  const checkRead=hosted && watchMessageVisibility(history,lifetime.signal,()=>{
    const last=recent.at(-1);
    if(!last || last.outgoing || thread.hidden || searchAnchor)return;
    const message=log.querySelector('[data-source-message="'+last.id+'"]:not([data-find-key]) p');
    if(message && messageVisible(message,history.getBoundingClientRect()))acknowledgeBeta(last.id,true);
  });
  const form=element('form','','messages-compose');
  const replyDrafts=new Map();
  const quotePreview=element('div','','messages-reply-preview');
  const recipient=field('To','input','',form);
  recipient.type='email';recipient.required=true;recipient.maxLength=254;
  recipient.placeholder='name@example.com';
  const content=field('Message','textarea','',form);
  content.placeholder='Write a message…';
  content.required=true;content.maxLength=4000;content.rows=3;
  form.insertBefore(quotePreview,content.parentElement);
  const actions=element('div','','messages-compose-actions');
  const remove=button('Delete draft',deleteDraft);
  const status=element('p','','messages-status');status.setAttribute('role','status');
  const submit=element('button',hosted?'Send':'Save draft');submit.type='submit';
  actions.append(status,remove,submit);
  form.append(actions);
  const back=ribbonTool('Back to messages','previous',()=>showInbox(true));
  const threadHeader=element('header','','messages-thread-header');
  const latest=button('Latest messages',()=>open(messageRecipient,true));
  latest.hidden=true;
  const finder = conversationFind(log);
  threadHeader.append(back,heading,latest,finder.trigger);
  thread.append(threadHeader,finder.bar,history,form);
  if (!hosted) {
    const note = element('div', 'Device draft · Only you can see this message.', 'messages-note comm-delivery');
    if (workspaceStaticPreview) note.append(button('Sign in to send', () => {
      if (content.value && !recipient.reportValidity()) return;
      if (content.value.trim()) {
        const email = recipient.value.trim().toLowerCase();
        try {workspaceStorage.setItem(messageDraftsKey, JSON.stringify([{email,message:content.value,sent:Date.now()}, ...drafts().filter(row => row.email !== email)]));}
        catch {status.textContent='Could not save the draft on this device.';return;}
      }
      disposeMessages();host.replaceChildren();renderPublicMessages(host,true);
    }));
    threadHeader.after(note);
  }
  const page=element('section','','comm-page'),toolbar=element('header','','comm-header'),tabs=element('nav','','comm-tabs'),tools=element('div','','comm-tools');
  tabs.setAttribute('aria-label','Message categories');
  toolbar.classList.add('messages-toolbar');
  toolbar.append(tabs,tools);page.append(toolbar);
  const searchRow=toolbarSearch(search);
  function newChannel(){disposeMessages();host.replaceChildren();renderPublicMessages(host,true,'group');}
  let days=0, sort=0;
  const contacts=libraryPopup('Contacts','profile');
  contacts.panel.addEventListener('beforetoggle',event=>{
    if(event.newState!=='open')return;
    const picker=element('form');
    const address=field('Email address','input','',picker);
    address.type='email';address.required=true;
    picker.append(element('button','Write message'));
    picker.onsubmit=e=>{e.preventDefault();contacts.panel.hidePopover();open(address.value.trim().toLowerCase(),true);};
    contacts.panel.replaceChildren(picker);
    const known=new Set(inboxItems().map(item=>item.email));
    for(const record of workspaceRecords) {
      for(const email of [...(record.guests || []),...(record.recipient || '').split(',')]) {
        if(email.trim())known.add(email.trim().toLowerCase());
      }
    }
    for(const email of [...known].sort(libraryCollator.compare))contacts.panel.append(button(email,()=>{
      contacts.panel.hidePopover();open(email,true);
    }));
  });
  const more=libraryPopup('More message actions','more');
  if(workspaceStaticPreview)more.panel.append(button('Online messages',()=>{
    disposeMessages();host.replaceChildren();renderPublicMessages(host,true);
  }));
  more.panel.append(button('Import history from CSV',importHistory),button('Refresh',()=>{
    more.panel.hidePopover();
    if(hosted)refresh();else {conversations=drafts();drawInbox(true);}
  }),button('Export list',()=>{
    more.panel.hidePopover();
    chartExportCsv('Conversations',[['Contact','Latest message'],...inboxItems().map(item=>[item.email,item.message])]);
  }),button('Copy recipient address',async()=>{
    more.panel.hidePopover();
    try {await navigator.clipboard.writeText(recipient.value);status.textContent='Address copied.';}
    catch {status.textContent='Could not copy the address.';}
  }));
  more.panel.lastElementChild.dataset.copyAddress='';
  more.panel.addEventListener('beforetoggle',()=>{more.panel.querySelector('[data-copy-address]').disabled=thread.hidden || !recipient.value.trim();});
  const sorting=accountSelect('Sort conversations',{0:'Newest first',1:'Oldest first',2:'Recipient A–Z'},'0',value=>{sort=Number(value);showInbox()});
  const filtering=accountSelect('Filter conversations',{0:'All dates',7:'Last 7 days',30:'Last 30 days'},'0',value=>{days=Number(value);showInbox()});
  more.panel.classList.add('comm-display');
  for(const [name,select] of [['Sort',sorting],['Filter',filtering]]){const label=element('label',name);label.append(select);more.panel.prepend(label)}
  const choices=element('div','','comm-layouts');for(const control of recordViewButtons('Messages',results)){control.append(control.title.split(' ')[0]);choices.append(control)}more.panel.append(choices);
  contacts.trigger.append('Contacts');more.panel.prepend(contacts.trigger,contacts.panel);
  messagesToolbar(tabs,tools,searchRow,more,name=>{
    readFilter=name;showInbox();
  },()=>open('',true),newChannel);
  const selection=communicationEmpty('message','Select a conversation','Choose a conversation to read its messages or write a reply.');
  layout.append(sidebar,selection,thread);page.append(searchRow,layout);host.append(page);
  search.oninput=()=>showInbox();
  content.oninput=()=>unsentMessages.set(messageRecipient,content.value);
  form.onsubmit=event=>{event.preventDefault();sendMessage();};

  function drawInbox(force=false){
    const query=search.value.trim().toLowerCase();
    const section=messageSections.find(([label])=>label===category);
    let source;
    if(section){
      const byEmail=new Map(inboxItems().map(item=>[item.email,item]));
      const rows=localConversationRows([...conversations,...imported]);
      source=messageSectionRows(category,rows).map(row=>byEmail.get(row.id));
    }else if(category==='All')source=inboxItems();
    else if(category==='Drafts')source=drafts();
    else source=Array.from(new Map([...imported].sort((a,b)=>a.sent-b.sent).map(m=>[m.email,m])).values());
    const shown=source.filter(item=>(!readFilter || Boolean(item.unread)===(readFilter==='Unread')) && (!days || item.sent>=Date.now()-days*86400000) &&
      [item.email,item.message].some(value=>value.toLowerCase().includes(query)));
    shown.sort((a,b)=>sort===2?libraryCollator.compare(a.email,b.email):sort===1?a.sent-b.sent:b.sent-a.sent);
    updateMessageNavigation();
    const key=JSON.stringify([messageRecipient,category,query,days,shown,readFilter,source.length]);
    if(!force && inboxKey===key)return;
    inboxKey=key;
    results.replaceChildren(...shown.map(item=>{
      const row=element('li');
      const choice=button('',()=>open(item.email,true),'messages-conversation');
      if(item.email===messageRecipient)choice.setAttribute('aria-current','true');
      const avatar=element('i',item.email.slice(0,1).toUpperCase(),'comm-avatar');avatar.setAttribute('aria-hidden','true');choice.append(avatar,element('strong',item.email),element('span',item.message));
      const timestamp=element('time',messageDate.format(item.sent));
      timestamp.dateTime=new Date(item.sent).toISOString();
      choice.append(timestamp);
      row.append(choice);return row;
    }));
    empty.hidden=shown.length>0;
    selection.hidden=!thread.hidden||!shown.length;
    const searching=query||days;
    empty.replaceChildren(readFilter==='Unread' && !searching?communicationEmpty('message','No unread conversations yet',''):section && category!=='Channels' && !searching?communicationEmpty('message','No '+section[2]+' yet',''):category==='Channels'?communicationEmpty('message','No channels yet','Create a channel to start a group conversation.',[button('New channel',newChannel)]):!searching && category==='All'?messagesStartEmpty(()=>open('',true),importHistory,!source.length):communicationEmpty(searching?'find':'message',searching?'No matching conversations':category==='Imported'?'No imported conversations':category==='Drafts'?'No message drafts yet':'No conversations yet',searching?'Change your search or date filter.':category==='Imported'?'Import a CSV of your messages to read them here.':hosted?'Start a conversation with someone in your workspace.':'Write a message and save it on this device.',!searching&&category==='Imported'?[button('Import history',importHistory)]:[]));
    layout.classList.toggle('no-threads',!shown.length);
  }
  function drawHistory(scroll=false){
    olderButton.hidden=!hosted || cursor===null;
    const entries=[...older,...recent,...imported.filter(item=>item.email===messageRecipient)].sort((a,b)=>a.sent-b.sent);
    history.hidden=!entries.length;
    log.replaceChildren(...entries.map(item=>{
      const row=element('li','','messages-bubble');
      row.classList.toggle('outgoing',Boolean(item.outgoing));
      const meta=element('div','','messages-bubble-meta');
      const time=element('time',messageDate.format(item.sent));
      time.dateTime=new Date(item.sent).toISOString();
      meta.append(element('span',item.outgoing?'You':messageRecipient),time);
      if(item.imported)meta.append(element('small','Imported'));
      if(hosted && !item.imported){
        meta.append(button('Reply',()=>{
          if(sending)return;
          replyDrafts.set(messageRecipient,item);
          drawQuotePreview();
          content.focus();
        },'messages-reply'));
      }
      const source={kind:'message',email:messageRecipient,id:item.id||String(item.sent),name:item.message.slice(0,160),sent:item.sent};
      row.dataset.sourceMessage=source.id;
      if (item.imported) {
        if (!importedFindKeys.has(item)) importedFindKeys.set(item,crypto.randomUUID());
        row.dataset.findKey = importedFindKeys.get(item);
      }
      meta.append(button('Create task',()=>sourceTaskDialog(source),'messages-reply'));row.append(meta);
      if(item.replyTo)row.append(quoteBlock(item.quoteOutgoing,item.quoteMessage));
      row.append(element('p',item.message));
      if(hosted && !searchAnchor && item===entries.at(-1) && item.outgoing && item.receipt){
        const label=element('span',messageReceiptText(item.receipt),'message-receipt');
        label.setAttribute('role','status');
        row.append(label);
      }
      return row;
    }));
    if (!finder.bar.hidden) {finder.refresh();return;}
    if(searchAnchor) {
      const target=[...log.children].find(node=>node.dataset.sourceMessage===searchAnchor);
      if(target){target.classList.add('preview-source-message');if(scroll)target.scrollIntoView({block:'center'});}
    } else if(scroll)history.scrollTop=history.scrollHeight;
  }
  function quoteBlock(outgoing,message){
    const block=element('blockquote','','messages-quote');
    block.append(element('strong',outgoing?'You':messageRecipient),element('span',message));
    return block;
  }
  function drawQuotePreview(){
    const quoted=replyDrafts.get(messageRecipient);
    quotePreview.hidden=!quoted;
    quotePreview.replaceChildren();
    if(!quoted)return;
    const cancel=button('Remove quote',()=>{
      if(sending)return;
      replyDrafts.delete(messageRecipient);drawQuotePreview();content.focus();
    },'messages-reply');
    quotePreview.append(quoteBlock(quoted.outgoing,quoted.message),cancel);
  }
  function showInbox(focus=false){
    if(sending)return;
    const wasOpen=!thread.hidden;
    thread.hidden=true;sidebar.hidden=false;layout.classList.remove('thread-open');
    messageRecipient='';
    if(captureMessagePosition)workspaceNavigation.changed();
    sidebar.append(status);status.textContent='';
    drawInbox(true);
    if(hosted && wasOpen)refresh();
    if(focus)tools.querySelector('.messages-new').focus();
  }
  function open(email,focus=false,anchor=null){
    if(sending)return;
    finder.close();
    finder.trigger.hidden = !email;
    searchAnchor=anchor;
    latest.hidden=!hosted || !anchor;
    sidebar.hidden=false;thread.hidden=false;selection.hidden=true;layout.classList.add('thread-open');actions.prepend(status);
    messageRecipient=email;
    if(captureMessagePosition)workspaceNavigation.changed();
    older=[];recent=[];cursor=null;loaded=false;
    heading.textContent=email || 'New message';
    threadHeader.querySelector('.message-bookmarks')?.remove();
    if(email){
      const controls=element('div','','message-bookmarks');
      controls.append(...messageBookmarks(email),...messageFolderActions(email,()=>showInbox()));threadHeader.append(controls);
    }
    recipient.value=email;recipient.readOnly=Boolean(email);
    recipient.parentElement.hidden=Boolean(email);
    content.value=unsentMessages.get(email) ?? (!hosted?drafts().find(draft=>draft.email===email)?.message:'') ?? '';
    remove.hidden=hosted || !conversations.some(item=>item.email===email);
    status.textContent='';
    drawInbox();drawHistory();drawQuotePreview();
    if(hosted)refresh();
    if(focus)(email?content:recipient).focus();
  }
  host.addEventListener('preview-open-message',e=>{open(e.detail.email);const locate=()=>{const row=Array.from(log.children).find(n=>n.dataset.sourceMessage===e.detail.id);if(row){row.scrollIntoView({block:'center'});row.classList.add('preview-source-message');return true}return false};if(!locate()){const observer=new MutationObserver(()=>{if(locate())observer.disconnect()});observer.observe(log,{childList:true});setTimeout(()=>observer.disconnect(),5000)}},{signal:lifetime.signal});
  async function fetchMessages(suffix='',options={}){
    const response=await betaRequest('/beta/messages'+suffix,{signal:lifetime.signal,...options});
    return response.json();
  }
  async function refresh(){
    clearTimeout(poll);
    const version=++refreshVersion,email=messageRecipient;
    try{
      const [inbox,detail]=await Promise.all([fetchMessages(),email?fetchMessages('?'+new URLSearchParams({with:email,...(searchAnchor?{before:String(Number(searchAnchor)+1)}:{})})):null]);
      if(version!==refreshVersion || lifetime.signal.aborted)return;
      conversations=inbox.conversations;
      for(const item of conversations)if(!item.outgoing)acknowledgeBeta(item.id);
      const incoming=latestInboxId!==undefined && conversations.find(item=>item.id>latestInboxId && item.outgoing===0);
      if(incoming){
        briqPreferences.notify('messages','You have a new direct message.',undefined,
          {type:'Messages',email:incoming.email,messageId:incoming.id});
      }
      latestInboxId=Math.max(latestInboxId||0,Number(conversations[0]?.id)||0);
      drawInbox();
      if(detail){
        const firstLoad=!loaded;
        const last=detail.messages.at(-1);
        const changed=recent.at(-1)?.id!==last?.id ||
          messageReceiptText(recent.at(-1)?.receipt)!==messageReceiptText(last?.receipt);
        if(changed || firstLoad){
          if(older.length){
            const first=detail.messages[0]?.id || Infinity;
            older=[...older,...recent].filter(item=>item.id<first);
          }else cursor=detail.next;
          const atBottom=history.scrollHeight-history.scrollTop-history.clientHeight<32;
          recent=detail.messages;
          drawHistory(firstLoad || atBottom);
        }
        checkRead();
      }
      loaded=true;
      if(status.dataset.refreshError){status.textContent='';delete status.dataset.refreshError;}
    }catch(error){
      if(!lifetime.signal.aborted && version===refreshVersion){status.textContent=error.message;status.dataset.refreshError='true';}
    }finally{
      if(!lifetime.signal.aborted && version===refreshVersion)poll=setTimeout(refresh,5000);
    }
  }
  async function loadOlder(){
    if(cursor===null || olderButton.disabled)return;
    const email=messageRecipient,before=cursor;
    olderButton.disabled=true;
    try{
      const result=await fetchMessages('?with='+encodeURIComponent(email)+'&before='+before);
      if(messageRecipient!==email || lifetime.signal.aborted)return;
      const height=history.scrollHeight;
      older=[...result.messages,...older];cursor=result.next;
      drawHistory();
      history.scrollTop+=history.scrollHeight-height;
    }catch(error){if(!lifetime.signal.aborted)status.textContent=error.message;}
    finally{olderButton.disabled=false;}
  }
  function deleteDraft(){
    if(!messageRecipient)return;
    try{
      const saved=drafts().filter(item=>item.email!==messageRecipient);
      workspaceStorage.setItem(messageDraftsKey,JSON.stringify(saved));
      unsentMessages.delete(messageRecipient);
      conversations=saved;showInbox(true);
    }catch(error){status.textContent=error.message;}
  }
  async function sendMessage(){
    if(sending)return;
    const email=recipient.value.trim().toLowerCase(),message=content.value.trim();
    if(!message){content.focus();return;}
    const previous=messageRecipient;
    sending=true;submit.disabled=true;content.readOnly=true;
    status.textContent='';delete status.dataset.refreshError;
    try{
      if(hosted){
        const replyTo=replyDrafts.get(previous)?.id ?? null;
        if(pendingMessageRequest?.email!==email || pendingMessageRequest?.message!==message || pendingMessageRequest?.replyTo!==replyTo){
          pendingMessageRequest={email,message,replyTo,id:crypto.randomUUID()};
        }
        const request=pendingMessageRequest;
        await fetchMessages('',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(request)});
        if(pendingMessageRequest===request){
          pendingMessageRequest=null;unsentMessages.delete(previous);replyDrafts.delete(previous);
        }
      }else{
        const next=[{email,message,sent:Date.now()},...drafts().filter(item=>item.email!==email && item.email!==previous)];
        workspaceStorage.setItem(messageDraftsKey,JSON.stringify(next));
        conversations=next;unsentMessages.delete(previous);unsentMessages.delete(email);
      }
      sending=false;
      if(lifetime.signal.aborted)return;
      if(hosted)open(email,true);else showInbox(true);
      status.textContent=hosted?'':'Draft saved.';
    }catch(error){if(!lifetime.signal.aborted)status.textContent=error.message;}
    finally{sending=false;submit.disabled=false;content.readOnly=false;}
  }
  window.addEventListener('storage',event=>{
    if(event.key!==historyKey)return;
    imported=readImports();drawInbox(true);drawHistory();
  },{signal:lifetime.signal});
  if(!hosted)conversations=drafts();
  showInbox();
  registerMessageNavigation({
    all:()=>{messageNavigation.section('Feed');},
    compose:()=>open('',true),
    contact:()=>{disposeMessages();host.replaceChildren();renderPublicMessages(host,true,'contact');},
    channel:()=>{
      disposeMessages();
      host.replaceChildren();
      renderPublicMessages(host,true,'group');
    },
    section:label=>{readFilter=null;for(const tab of tabs.children)tab.setAttribute('aria-pressed','false');category=label;search.value='';days=0;showInbox();},
    thread:row=>open(row.id,!row.target,row.target ? String(row.target.id || row.target.sent) : null),
    state:()=>({section:category,current:messageRecipient, composing:!thread.hidden && !messageRecipient, rows:localConversationRows([...conversations,...imported])})
  });
  captureMessagePosition=()=>({category,readFilter,query:search.value,searchOpen:!searchRow.hidden,days,sort,
    thread:!thread.hidden,email:messageRecipient,anchor:searchAnchor,to:recipient.value,body:content.value,
    pageTop:workspaceNavigation.scroller().scrollTop,historyTop:history.scrollTop,inboxTop:sidebar.scrollTop});
  const saved=workspaceNavigation.restoringPosition?.messages || pendingMessagePosition;
  pendingMessagePosition=null;
  if(saved){
    category=saved.category || 'All';
    readFilter=saved.readFilter===undefined?'Read':saved.readFilter;
    for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.dataset.name===readFilter));
    sorting.value=String(sort=saved.sort);filtering.value=String(days=saved.days);
    if(saved.searchOpen)tools.querySelector('[aria-controls="'+searchRow.id+'"]').click();
    search.value=saved.query;showInbox();
    if(saved.thread){open(saved.email,false,saved.anchor);recipient.value=saved.to;content.value=saved.body;}
    requestAnimationFrame(()=>{
      workspaceNavigation.restoreScroll(saved.historyTop,history);
      workspaceNavigation.restoreScroll(saved.inboxTop,sidebar);
      workspaceNavigation.restoreScroll(saved.pageTop);
    });
  }
  if(openImport)importHistory();
}

// The native Messages thread uses organization membership, independently of
// personal provider channels and their address books.
function renderOrganizationThread(host){
  const org=activeOrganization;
  const layout=element('section','','messages-workspace organization-thread');
  const thread=element('section','','messages-thread');
  const header=element('header','','messages-thread-header');
  const history=element('div','','messages-history');
  const log=element('ol','','messages-log');
  log.role='log';
  const finder=conversationFind(log);
  const form=element('form','','messages-compose');
  const input=field('Message','textarea',workspaceStorage.getItem('general.draft')||'',form);
  input.placeholder='Message everyone in '+org.name;
  input.required=true;input.maxLength=4000;input.rows=2;
  input.oninput=()=>workspaceStorage.setItem('general.draft',input.value);
  const actions=element('div','','messages-compose-actions');
  const status=element('p','','messages-status');status.role='status';
  const send=element('button','Send');send.type='submit';
  actions.append(status,send);form.append(actions);
  header.append(element('h2','General'),finder.trigger,ribbonTool('Refresh','refresh',()=>update()));
  history.append(log);
  thread.append(header,finder.bar,history);
  if(workspaceAccess('messages')===2)thread.append(form);
  else thread.append(element('p','You can read messages in this workspace.'));
  layout.append(thread);host.append(layout);
  let sequence=0,last;
  async function update(operation='list',value=''){
    const current=++sequence;
    try{
      const rows=await window.briqOrganizations(operation,org.id,value);
      if(!thread.isConnected||current!==sequence)return;
      const group=rows.find(r=>r.id===org.id&&r.accepted);
      if(!group)return switchBriqWorkspace(null);
      const messages=group.items.filter(item=>item.kind==='message').reverse();
      status.textContent='';
      if(operation==='message'){input.value='';input.oninput();}
      const key=JSON.stringify(messages);
      if(key===last)return;
      last=key;
      const bottom=history.scrollHeight-history.scrollTop-history.clientHeight<36;
      log.replaceChildren();
      for(const item of messages){
        const mine=item.author===window.briqIdentity.id;
        const bubble=element('li','','messages-bubble'+(mine?' outgoing':''));
        const meta=element('div','','messages-bubble-meta');
        const author=group.members.find(m=>m.id===item.author);
        meta.append(element('strong',mine?'You':author?.email||'Former member'),element('time',new Date(item.time).toLocaleString()));
        if(workspaceAccess('messages')===2&&(mine||group.admin||group.owner))meta.append(button('Delete',async()=>{
          if(await workspaceConfirm('Delete this message?','Delete'))update('delete',JSON.stringify({id:item.id}));
        },'messages-reply'));
        bubble.append(meta,element('p',item.title));log.append(bubble);
      }
      if(!messages.length)log.append(element('li','No messages yet','messages-empty'));
      if(bottom||operation==='message')history.scrollTop=history.scrollHeight;
    }catch{status.textContent='Could not update this conversation. Try again.';}
  }
  form.onsubmit=async event=>{
    event.preventDefault();
    if(!input.value.trim()||send.disabled)return;
    send.disabled=input.disabled=true;
    await update('message',JSON.stringify({title:input.value.trim()}));
    send.disabled=input.disabled=false;
    input.focus();
  };
  input.onkeydown=event=>{
    if(event.key==='Enter'&&!event.shiftKey&&!event.isComposing){event.preventDefault();form.requestSubmit();}
  };
  const timer=setInterval(()=>{if(!document.hidden&&!send.disabled)update();},10000);
  messageCleanup=()=>clearInterval(timer);
  update();
}

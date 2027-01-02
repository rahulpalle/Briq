const cloudApps = {drive:'Google Drive',onedrive:'OneDrive',gmail:'Gmail',outlook:'Outlook'};
const driveService = key => key === 'drive' || key === 'onedrive';
const cloudEndpoint = (key,action) => '/api/accounts/' + key + '/' + action;
let activeMailbox = null;
let activeMailConnection = null;
function mailConnectionId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{16,128}$/.test(value) ? value : null;
}

async function accountRequest(key,action,data,signal) {
  if (data && typeof data.connectionId === 'string' && data.connectionId && !/[?&]connection=/.test(action))
    action += (action.includes('?') ? '&' : '?') + 'connection=' + encodeURIComponent(data.connectionId);
  const response = await fetch(cloudEndpoint(key,action),{method:data ? 'POST' : 'GET',cache:'no-store',signal,
    ...(data ? {headers:{'Content-Type':'application/json','X-Workspace-Calendar':'1'},body:JSON.stringify(data)} : {})});
  let result;
  try {result=await response.json();} catch {throw Error('The provider returned an unreadable response.');}
  if (!result || typeof result!=='object' || Array.isArray(result)) throw Error('The provider returned an incomplete response.');
  if (!response.ok) throw Object.assign(Error(typeof result.error==='string' ? result.error : 'Account request failed.'),{status:response.status});
  if (data && mailProviders.includes(key) && !action.startsWith('image')) {
    const operation=action.split('?')[0];
    for (const account of mailSession.accounts || []) {
      if (account.provider!==key || (data.connectionId && data.connectionId!==account.connectionId)) continue;
      const box=mailBoxCache(account);
      // A read already in flight has the pre-write snapshot. Never reuse it
      // for the confirmation view or let it evict a newer request.
      for(const pending of box.pending.keys()){
        if(pending.startsWith('list?') || (pending.startsWith('message?') &&
            new URLSearchParams(pending.slice(8)).get('id')===data.id))box.pending.delete(pending);
      }
      if (operation==='mark') {
        for (const page of box.pages.values()) {
          const row=page.items.find(entry=>entry.id===data.id);
          if (row) row.unread=data.unread;
        }
        const cached=box.bodies.get(data.id);
        if (cached) cached.unread=data.unread;
        continue;
      }
      box.revision++;
      box.pages.clear();
      if (data.id) box.bodies.delete(data.id);
      if (action.startsWith('disconnect')) {
        mailSession.boxes.delete(mailBoxKey(account));
        mailSession.accounts=null;
      }
    }
    if((operation==='draft' && result.id) ||
       (['send','send-status','mark','star','archive','trash'].includes(operation) && result.ok===true)){
      window.scoutDataChanged?.({app:'Mail',provider:key,connectionId:data.connectionId,operation,
        id:data.id,unread:data.unread,starred:data.starred});
    }
  }
  if(data && mailProviders.includes(key) && /^(?:mark|archive|trash|disconnect)(?:\?|$)/.test(action))
    setTimeout(()=>void refreshMailActivity(),0);
  return result;
}
function accountSelect(label,choices,selected,onchange) {
  const select = element('select');
  select.setAttribute('aria-label',label);
  for (const [value,text] of Object.entries(choices)) select.add(new Option(text,value));
  select.value = selected;
  select.onchange = () => onchange(select.value);
  return select;
}
function providerLink(target,text) {
  try {
    const url = new URL(target);
    if (url.protocol!=='https:' || url.username || url.password) return null;
    const link=element('a',text,'join-meeting');
    link.href=url.href;link.target='_blank';link.rel='noopener noreferrer';
    return link;
  } catch {return null;}
}
async function modelAccount(key,container,connected,knownState,libraryTitle) {
  const area=element('div','','cloud-account-state');
  container.append(area);
  const status=element('p','Checking account…');status.setAttribute('role','status');area.append(status);
  try {
    const state=knownState || await accountRequest(key,'status');
    if (!area.isConnected) return;
    if (state.connected) {area.remove();connected();return;}
    const through = libraryTitle && libraryTitle !== cloudApps[key] ? ' to use '+libraryTitle : '';
    status.textContent = state.configured
      ? 'Connect '+cloudApps[key]+(through ? through+'.' : ' to use your account here.')
      : 'Set up '+cloudApps[key]+' on this server'+(through || ' to connect an account')+'.';
    if (state.configured) area.append(button('Connect '+cloudApps[key],()=>{
      rememberCloudReturn({view,provider:key,kind:container.dataset.cloudKind || '',title:libraryTitle || ''});
      assignWorkspaceLocation(cloudEndpoint(key,'connect'));
    },'primary'));
    else {
      const details=element('details');
      details.append(element('summary','Connection settings'));
      const vendor=['drive','gmail'].includes(key) ? 'GOOGLE' : 'MICROSOFT';
      details.append(element('p','Register the callback below. Set SYNCHRONOUS_'+vendor+'_CLIENT_ID and SYNCHRONOUS_'+vendor+'_CLIENT_SECRET on the workspace server, then restart it.'));
      details.append(element('code',location.origin+cloudEndpoint(key,'callback')));area.append(details);
    }
  } catch(error) {status.textContent=error.message;}
}
function accountSearch(label,update) {
  const form=element('form','','account-search');
  const search=element('input');search.type='search';search.placeholder=label;search.setAttribute('aria-label',label);
  const submit=ribbonTool(label,'find',()=>form.requestSubmit());form.append(search,submit);
  form.onsubmit=e=>{e.preventDefault();update(search.value.trim());};
  search.addEventListener('search',()=>{if (!search.value) update('');});
  return form;
}
function disconnectAccount(key,container,reload,connectionId) {
  const control=ribbonTool('Disconnect '+(connectionId ? 'this account' : cloudApps[key]),'plug',async()=>{
    control.disabled=true;
    try {await accountRequest(key,'disconnect',connectionId ? {connectionId} : {});if(container.isConnected)reload();}
    catch(error) {control.disabled=false;container.append(element('p',error.message));}
  });return control;
}
async function importCloudFile(key,item,dialog) {
  const response=await fetch(cloudEndpoint(key,'content?id='+encodeURIComponent(item.id)),{cache:'no-store'});
  if (!response.ok) throw Error((await response.json()).error || 'Import failed.');
  const extension=response.headers.get('X-Workspace-Extension');
  const source=new File([await response.blob()],item.name.toLowerCase().endsWith('.'+extension) ? item.name : item.name+'.'+extension);
  const name=source.name.slice(0,-extension.length-1);
  if (!dialog.open || !closeEditor(()=>importCloudFile(key,item,dialog).catch(e=>workspaceAlert(e.message)))) return;
  if (['svg','vsd','vdx','vsdx','csv'].includes(extension)) {
    const diagram=extension!=='csv';
    const file=create(diagram?'Drawing':'Sheet',name);
    file.cloudOriginal=item.web;
    dialog.close();
    openWorkspaceFile(file,true,diagram?{drawingSource:source}:{csv:source});
  } else {
    if (!Object.hasOwn(officeExtensions,extension)) throw Error('This file type cannot be imported.');
    const file=create(officeExtensions[extension],name);
    file.officeExtension=extension;
    file.cloudOriginal=item.web;
    const imported=await commitOfficeBlob(file,undefined,source);
    dialog.close(); openWorkspaceFile(imported);
  }
}
const cloudFileKinds = new Set(['document','spreadsheet','presentation','drawing','form','site','vid','loop','whiteboard','clipchamp']);
function browseCloudFiles(key='drive', options={}) {
  const kind = cloudFileKinds.has(options.kind) ? options.kind : '';
  const libraryTitle = kind && options.title ? options.title : '';
  const dialog=$('file-action-dialog'),body=$('file-action-body');
  $('file-action-title').textContent=libraryTitle || 'Cloud files';
  const root=element('section','','account-workspace');
  if (kind) root.dataset.cloudKind = kind;
  body.replaceChildren(root);
  if (!dialog.open) dialog.showModal();
  if (!kind) root.append(accountSelect('File account',{drive:'Google Drive',onedrive:'OneDrive'},key,next=>browseCloudFiles(next)));
  modelAccount(key,root,()=>{
    const trail=[{id:'root',name:libraryTitle || cloudApps[key]}];
    const locationBar=element('nav','','account-path');locationBar.setAttribute('aria-label','Cloud folder');
    const results=element('div','','account-results');
    const search=accountSearch('Search files in '+(libraryTitle || cloudApps[key]),value=>{term=value;load();});
    const reopen = () => browseCloudFiles(key, kind ? {kind, title:libraryTitle} : {});
    root.append(search,locationBar,results,disconnectAccount(key,root,reopen));
    let term='',generation=0;
    async function load(cursor) {
      const request=++generation, parent=trail.at(-1);
      locationBar.replaceChildren(...trail.map((entry,index)=>button(entry.name,()=>{
        trail.splice(index+1);term='';search.reset();load();
      })));
      if (!cursor) results.replaceChildren();
      const progress=element('p','Loading files…');progress.setAttribute('role','status');results.append(progress);
      try {
        const page=await accountRequest(key,'list?'+new URLSearchParams({parent:parent.id,q:term,...(kind?{kind}:{}),...(cursor?{cursor}:{})}));
        if (!results.isConnected || request!==generation) return;
        progress.remove();
        for (const item of page.items) {
          const row=element('div','','account-entry');
          if (item.folder) {
            const folderButton=button('',()=>{if(term)trail.splice(1);trail.push(item);term='';search.reset();load();},'flat');
            folderButton.append(outlineIcon('folder'),document.createTextNode(item.name));row.append(folderButton);
          } else {
            row.append(element('span',item.name));
            if (item.ext && canRunOffice) {
              const copy=button('Import copy',async()=>{
                copy.disabled=true;
                try {await importCloudFile(key,item,dialog);}
                catch(error) {copy.disabled=false;row.append(element('small',error.message));}
              });
              row.append(copy);
            }
            const link=providerLink(item.web,'Open original');if(link)row.append(openInIcon(link));
          }
          results.append(row);
        }
        if (!results.children.length && !page.next) results.append(element('p','No matching files.'));
        if (page.next) {const more=button('More files',()=>{more.remove();load(page.next);});results.append(more);}
      } catch(error) {if(request===generation)progress.textContent=error.message;}
    }
    load();
  },undefined,libraryTitle);
}
const mailProviders = ['gmail', 'outlook'];
const mailFolders = {inbox:'Inbox', pinned:'Pinned', sent:'Sent', drafts:'Drafts', trash:'Trash',starred:'Starred',scheduled:'Scheduled',important:'Important',shared:'Shared',archive:'Archives',all:'All mail',spam:'Spam',tags:'Tags'};
let selectedMailFolder = 'inbox';
let mailAccountFilter=new Set();
let selectedMailMessage = null;
let pendingMailAccounts;
const hiddenMailProviders=new Set(JSON.parse(workspaceStorage.getItem('briq.hiddenMailProviders') || '[]'));

function getMailSelection() {
  return view === 'Drafts'
    ? {folder:'drafts', provider:null, connection:null}
    : {folder:selectedMailFolder, provider:activeMailbox, connection:activeMailConnection};
}

function selectMailLocation(folder = 'inbox', provider = null, message = null, connection = null) {
  if (!Object.hasOwn(mailFolders, folder) || (provider !== null && !mailProviders.includes(provider))) return false;
  if(provider)mailAccountFilter.clear();
  selectedMailMessage = message;
  activeMailbox = provider;
  activeMailConnection = provider ? mailConnectionId(connection) : null;
  selectedMailFolder = folder === 'drafts' && !provider ? 'inbox' : folder;
  return true;
}

function openMailFolder(folder = 'inbox', provider = null, message = null, connection = undefined, sectionTitle = null) {
  if (!closeEditor(() => openMailFolder(folder, provider, message, connection, sectionTitle))) return;
  const next = connection === undefined ? (provider === activeMailbox ? activeMailConnection : null) : connection;
  if (!selectMailLocation(folder, provider, message, next)) return;
  navigate(folder === 'drafts' && !provider ? 'Drafts' : 'Email', null, null, sectionTitle);
}

function getMailAccounts() {
  if (!workspaceHasProviderAPI) return Promise.resolve([]);
  if (!pendingMailAccounts) {
    pendingMailAccounts = fetch('/api/accounts/status', {cache:'no-store', signal:AbortSignal.timeout(10000)})
      .then(async response => {
        if (!window.betaAccount && response.status === 401) return [];
        if (!response.ok) throw Error('Couldn’t load mail account status.');
        const states = await response.json();
        return mailProviders.flatMap(provider => {
          const state=states?.[provider];
          if (!state || typeof state.connected!=='boolean' || (!state.error && typeof state.configured!=='boolean'))
            return [{provider,connected:false,error:'Could not check this account.'}];
          const boxes=Array.isArray(state.mailboxes) ? state.mailboxes.filter(box => box && mailConnectionId(box.connectionId)) : [];
          if (state.connected && boxes.length) return boxes.map(box => ({provider,connected:true,configured:!!state.configured,connectionId:box.connectionId,...(typeof box.email==='string' ? {email:box.email} : {})}));
          return [{...state,provider}];
        });
      })
      .then(accounts => {
        const connected=new Set(accounts.filter(a=>a.connected).map(mailBoxKey));
        for (const key of mailSession.boxes.keys()) if (!connected.has(key)) mailSession.boxes.delete(key);
        mailSession.accounts=accounts;
        return accounts;
      })
      .catch(error => mailProviders.map(provider => ({provider, connected:false, configured:false, error:error.message})))
      .finally(() => { pendingMailAccounts = null; });
  }
  return pendingMailAccounts;
}

// Recovery copies include attachments and are isolated to the current authorized mailbox connection.
let mailRecoveryDatabase;
function mailRecoveryStore(mode, operation) {
  if (!mailRecoveryDatabase) {
    mailRecoveryDatabase = new Promise((resolve,reject) => {
      const request = indexedDB.open('briq.mail-recovery'+(window.briqIdentity ? '.'+window.briqIdentity.id : ''),1);
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore('drafts',{keyPath:'id'});
        store.createIndex('connection','connection');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    }).catch(error => {mailRecoveryDatabase=null;throw error;});
  }
  return mailRecoveryDatabase.then(db => new Promise((resolve,reject) => {
    const tx=db.transaction('drafts',mode), request=operation(tx.objectStore('drafts'));
    tx.oncomplete=()=>resolve(request.result);
    tx.onabort=()=>reject(tx.error || request.error || Error('Draft storage is unavailable.'));
  }));
}

const mailRecoveryWrites = new Map();
const pendingMailRecoveries = new Map();
window.addEventListener('beforeunload',event=>{if(pendingMailRecoveries.size){event.preventDefault();event.returnValue='';}});
async function recoveryIdentity(connection) {
  const bytes = new TextEncoder().encode(connection);
  const digest = async purpose => crypto.subtle.digest('SHA-256',new Uint8Array([...new TextEncoder().encode(purpose),...bytes]));
  const [index,secret] = await Promise.all([digest('briq-index:'),digest('briq-key:')]);
  return {index:Array.from(new Uint8Array(index),v=>v.toString(16).padStart(2,'0')).join(''),
    key:await crypto.subtle.importKey('raw',secret,'AES-GCM',false,['encrypt','decrypt'])};
}
function queueMailRecovery(id, operation) {
  const task=(mailRecoveryWrites.get(id) || Promise.resolve()).catch(()=>{}).then(operation);
  mailRecoveryWrites.set(id,task);
  task.finally(()=>{if(mailRecoveryWrites.get(id)===task) mailRecoveryWrites.delete(id);}).catch(()=>{});
  return task;
}
function saveMailRecovery(connection,value) {
  const pending={connection,value};
  pendingMailRecoveries.set(value.id,pending);
  return queueMailRecovery(value.id,async()=>{
    const identity=await recoveryIdentity(connection), iv=crypto.getRandomValues(new Uint8Array(12));
    const attachments=await Promise.all(value.attachments.map(async file=>({name:file.name,type:file.type,bytes:await fileBase64(file)})));
    const payload=new TextEncoder().encode(JSON.stringify({...value,attachments}));
    const data=await crypto.subtle.encrypt({name:'AES-GCM',iv},identity.key,payload);
    await mailRecoveryStore('readwrite',store=>store.put({id:value.id,connection:identity.index,iv,data}));
    if(pendingMailRecoveries.get(value.id)===pending) pendingMailRecoveries.delete(value.id);
  });
}
async function loadMailRecoveries(connection) {
  const identity=await recoveryIdentity(connection);
  const pending=[...pendingMailRecoveries.values()].filter(draft=>draft.connection===connection).map(draft=>draft.value);
  let items;
  try {items=await mailRecoveryStore('readonly',store=>store.index('connection').getAll(identity.index));}
  catch(error){if(pending.length)return pending;throw error;}
  const updated=new Set(pending.map(draft=>draft.id));
  const saved=await Promise.all(items.filter(item=>!updated.has(item.id)).map(async item=>{
    const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:item.iv},identity.key,item.data);
    const value=JSON.parse(new TextDecoder().decode(bytes));
    value.attachments=value.attachments.map(file=>new File([Uint8Array.from(atob(file.bytes),c=>c.charCodeAt(0))],file.name,{type:file.type}));
    return value;
  }));
  return [...pending,...saved];
}
function clearMailRecovery(id) {
  pendingMailRecoveries.delete(id);
  return queueMailRecovery(id,()=>mailRecoveryStore('readwrite',store=>store.delete(id)));
}

function mailCreateActions(refresh=render) {
  return [
    ['Email',()=>composeMail({},refresh)],
    ['Schedule',()=>composeMail({schedule:true},refresh)],
    ['Draft',()=>editRecord({type:'draft'})],
    ['Tag',()=>openMailTagDialog()]
  ];
}

async function composeMail(initial = {}, refresh = render) {
  const selection = getMailSelection();
  const startView = view;
  const accounts = await getMailAccounts();
  if (view !== startView || activeMailbox !== selection.provider || selectedMailFolder !== selection.folder || activeMailConnection !== selection.connection) return;
  const connected = accounts.filter(account => account.connected && (!selection.provider || account.provider === selection.provider) && (!selection.connection || account.connectionId === selection.connection));
  if (!connected.length) return openMailConnections();
  const start = account => composeCloudMail(account.provider, initial, refresh, null, account.connectionId);
  if (connected.length === 1) return start(connected[0]);
  const {body} = mailDialog('Send from');
  for (const account of connected) body.append(button(account.email || cloudApps[account.provider], () => start(account)));
}

function disconnectedInbox(accounts) {
  if (accounts.some(account => account.error)) {
    return communicationEmpty('mail','Mail is offline','Check your connection or open Accounts.',[button('Accounts',()=>openMailConnections())]);
  }
  const state = communicationEmpty('mail','Connect your inbox','Connect your emails to Briq to get started.',[button('Connect mailbox',()=>openMailConnections())]);
  state.classList.add('mail-connect-empty');
  const art = state.querySelector('.comm-empty-mark');
  art.setAttribute('aria-hidden','true');
  art.replaceChildren(element('i'),element('i'));
  return state;
}

function mailAccountStamp(accounts) {
  return JSON.stringify((accounts || []).map(account => [account.provider, !!account.connected, account.connectionId || '', account.email || '', account.error || '']));
}
// Workspace tabs are same-origin frames. Keep mail in memory for this workspace
// session only, partitioned by connected mailbox, including legacy single accounts.
const mailSession = (() => {
  let host = window;
  try { if (parent.location.origin === location.origin) host = parent; } catch {}
  return host.briqMailSession ??= {boxes:new Map(), accounts:null};
})();
function mailBoxKey(account) {
  return JSON.stringify([account.provider,account.connectionId,account.email]);
}
function mailBoxCache(account) {
  const key = mailBoxKey(account);
  if (!mailSession.boxes.has(key)) mailSession.boxes.set(key,{
    pages:new Map(), bodies:new Map(), pending:new Map(), images:new Map(), revision:0
  });
  return mailSession.boxes.get(key);
}
function rememberMail(map,key,value,limit) {
  map.delete(key);
  map.set(key,value);
  while (map.size > limit) map.delete(map.keys().next().value);
}
function mailRead(box,provider,action) {
  if (box.pending.has(action)) return box.pending.get(action);
  const read = async () => {
    for (let attempt=0; ; attempt++) {
      try {
        return await accountRequest(provider,action,null,AbortSignal.timeout(30000));
      } catch(error) {
        if (attempt >= 2 || (error.status && error.status !== 429 && error.status < 500)) throw error;
        await new Promise(resolve=>setTimeout(resolve,1000 * 3**attempt + Math.random()*300));
      }
    }
  };
  const pending = read().finally(()=>{if(box.pending.get(action)===pending)box.pending.delete(action);});
  box.pending.set(action,pending);
  return pending;
}
async function mailBodyRead(account,id,draft=false) {
  const box=mailBoxCache(account);
  if (!draft && box.bodies.has(id)) return {...box.bodies.get(id)};
  const params=new URLSearchParams({id});
  if (account.connectionId) params.set('connection',account.connectionId);
  const message=await mailRead(box,account.provider,'message?'+params);
  if (message.id !== id || typeof message.from !== 'string') throw Error('Incomplete message');
  if (!draft && message.body?.length < 1000000) rememberMail(box.bodies,id,message,20);
  return {...message};
}
async function mailPage(account,folder,term,cursor,{tagScan=false}={}) {
  const box=mailBoxCache(account);
  const params=new URLSearchParams({folder,q:term});
  if (cursor) params.set('cursor',cursor);
  if (account.connectionId) params.set('connection',account.connectionId);
  const result=await mailRead(box,account.provider,'list?'+params);
  const page={...result,items:result.items?.slice()};
  if (!Array.isArray(page.items) || page.items.some(item=>!item || typeof item.id!=='string') ||
      (page.next && page.next===cursor)) throw Error('Incomplete mail list');
  if(folder==='inbox' && mailSession.boxes.get(mailBoxKey(account))===box){
    try{mailTagCriteria.apply(account,page.items);}
    catch(error){
      // A storage failure should neither hide the inbox nor advance the scan.
      if(tagScan)throw error;
    }
  }
  return page;
}
// Retain summaries only, scoped to the current account session.
const inboxSummaryLimit=240;
async function warmInbox(account,first,background=false) {
  const box=mailBoxCache(account);
  const revision=++box.revision;
  const items=[...first.items];
  let next=first.next;
  const current=()=>revision===box.revision && mailSession.boxes.get(mailBoxKey(account))===box;
  const save=()=>rememberMail(box.pages,'inbox',{items:[...items],next},12);
  save();
  async function warmBodies() {
    for (const item of items.slice(0,20)) {
      if (!current()) break;
      await mailBodyRead(account,item.id);
    }
  }
  // The main workspace already preloads its inbox. A call shares the cache
  // and should spend provider requests only on messages the caller opens.
  if(!window.frameElement?.hasAttribute('data-scout-mail'))void warmBodies().catch(()=>{});
  try {
    // Page sequentially, retaining the cursor at a complete page boundary.
    while (background && next && items.length<100 && current()) {
      const page=await mailPage(account,'inbox','',next);
      if (!current() || !page.items.length) break;
      if (items.length + page.items.length>100) break;
      items.push(...page.items);
      next=page.next;
      save();
    }
  } catch { /* Keep the last successful page. Foreground reads can resume here. */ }
}
let mailActivityTicket=0;
const mailActivitySources=new Set();
async function refreshMailActivity(accounts){
  if(!workspaceHasProviderAPI)return;
  if(window!==top){
    try{await window.parent.refreshMailActivity?.();}catch{}
    return;
  }
  const ticket=++mailActivityTicket;
  const active=(accounts || await getMailAccounts()).filter(account=>account.connected && !hiddenMailProviders.has(account.provider));
  mailTagCriteria.sync(active);
  const results=await Promise.allSettled(active.map(account=>{
    const path='inbox-unread'+(account.connectionId?'?connection='+encodeURIComponent(account.connectionId):'');
    return accountRequest(account.provider,path);
  }));
  if(ticket!==mailActivityTicket)return;
  const activeKeys=new Set(active.map(mailBoxKey));
  for(const key of mailActivitySources)if(!activeKeys.has(key)){
    mailActivitySources.delete(key);
    briqPreferences.setActivity('Mail',key,0);
  }
  results.forEach((item,index)=>{
    if(item.status!=='fulfilled')return;
    const key=mailBoxKey(active[index]),unread=Number(item.value.unread) || 0;
    mailActivitySources.add(key);
    briqPreferences.setActivity('Mail',key,unread);
  });
}
window.addEventListener('focus',()=>{if(window===top)void refreshMailActivity();});
window.addEventListener('load',async()=>{
  if (window!==parent || !workspaceHasProviderAPI) return;
  const accounts=await getMailAccounts();
  void refreshMailActivity(accounts);
  setInterval(()=>{if(!document.hidden)void refreshMailActivity();},120000);
  for (const account of accounts) {
    if (!account.connected || hiddenMailProviders.has(account.provider)) continue;
    const box=mailBoxCache(account);
    if (box.pages.has('inbox')) continue;
    try {
      const first=await mailPage(account,'inbox','','');
      if (!box.pages.has('inbox')) void warmInbox(account,first,true);
    } catch { /* Opening Mail will try again. */ }
  }
});
function pinStore(account){
  return 'briq.mail.pins.'+account.provider+'.'+(account.email || account.connectionId);
}
function pinnedMail(account){
  return JSON.parse(workspaceStorage.getItem(pinStore(account)) || '[]');
}
function setMailPin(account,item,pinned){
  const pins=pinnedMail(account).filter(pin=>pin.id!==item.id);
  if(pinned){
    const {id,subject,from,fromName,preview,to,date,threadId,unread,starred}=item;
    pins.push({id,subject,from,fromName,preview,to,date,provider:account.provider,threadId,unread,starred});
  }
  workspaceStorage.setItem(pinStore(account),JSON.stringify(pins));
  window.scoutDataChanged?.({app:'Mail',provider:account.provider,connectionId:account.connectionId,operation:'pin'});
}
// Wait for provider confirmation before another folder reads this mailbox.
async function setMailStar(account,id,starred){
  const box=mailBoxCache(account);
  const pending=box.starWrites ??= new Set();
  const write=accountRequest(account.provider,'star',{id,starred,connectionId:account.connectionId});
  pending.add(write);
  try{
    await write;
    const pins=pinnedMail(account);
    const pin=pins.find(entry=>entry.id===id);
    if(pin){
      pin.starred=starred;
      workspaceStorage.setItem(pinStore(account),JSON.stringify(pins));
    }
  }finally{pending.delete(write);}
}
async function trashMail(account,id){
  await accountRequest(account.provider,'trash',{id,connectionId:account.connectionId});
  setMailPin(account,{id},false);
  setMailSnooze(account,id,0);
}
function mailSnoozes(account){
  return JSON.parse(workspaceStorage.getItem('briq.mail.snooze.'+mailBoxKey(account)) || '{}');
}
function setMailSnooze(account,id,until){
  const entries=mailSnoozes(account);
  for(const key of Object.keys(entries))if(entries[key]<=Date.now())delete entries[key];
  if(until)entries[id]=until;else delete entries[id];
  workspaceStorage.setItem('briq.mail.snooze.'+mailBoxKey(account),JSON.stringify(entries));
}
function snoozeMail(choose){
  const dialog=$('file-action-dialog'),form=element('form');
  $('file-action-title').textContent='Snooze email';
  $('file-action-body').replaceChildren(form);
  const when=field('Show in inbox again','input','',form);
  when.type='datetime-local';
  when.required=true;
  when.min=calendarTime(new Date(Date.now()+60000));
  when.value=calendarTime(new Date(Date.now()+3600000));
  when.oninput=()=>when.setCustomValidity('');
  const actions=element('div','','actions');
  actions.append(element('button','Snooze','primary'),button('Cancel',()=>dialog.close()));
  form.append(actions);
  form.onsubmit=event=>{
    event.preventDefault();
    const until=Date.parse(when.value);
    if(!(until>Date.now())){when.setCustomValidity('Choose a future time.');when.reportValidity();return;}
    dialog.close();
    choose(until);
  };
  dialog.showModal();
}
function messageTags(account,id){
  const key='briq.mail.messageTags.'+JSON.stringify([mailBoxKey(account),id]);
  const read=()=>JSON.parse(mailTagStorage.getItem(key) || '[]');
  function set(name,enabled){
    const other=read().filter(tag=>tag!==name);
    if(!enabled)mailTagCriteria.removed(account,id,name);
    mailTagStorage.setItem(key,JSON.stringify(enabled?[...other,name]:other));
  }
  return {read,set};
}
function mailTagEditor(account,id,header){
  const {read,set}=messageTags(account,id);
  const chips=element('div','','mail-message-tags');
  header.append(chips);
  function draw(){
    chips.replaceChildren(...read().map(tag=>{
      const chip=button(tag+' ×',()=>{
        set(tag,false);
        header.dispatchEvent(new CustomEvent('mail-tag-removed',{bubbles:true,detail:tag}));
        draw();
      });
      showMailTagColor(chip,tag);
      chip.ariaLabel='Remove tag '+tag;
      return chip;
    }));
  }
  draw();
  return ()=>openMailTagDialog(name=>{
    set(name,true);
    draw();
  });
}

function readMailTags(){
  return JSON.parse(mailTagStorage.getItem('briq.mail.tags') || '[]');
}
function mailTagColor(name){
  return mailTagStorage.getItem('briq.mail.tagColor.'+name) || '#808080';
}
function showMailTagColor(item,name){
  const dot=element('span','','mail-tag-dot');
  dot.style.backgroundColor=mailTagColor(name);
  item.prepend(dot);
}
function composePalette(swatch){
  for(let column=0;column<12;column++)swatch('hsl(0 0% '+Math.round(column*100/11)+'%)');
  for(const shade of [92,80,68,55,42,30,18]){
    for(let hue=0;hue<360;hue+=30)swatch('hsl('+hue+' 82% '+shade+'%)');
  }
}
function openMailTagDialog(onSave,original,createOnly=false){
  return openTagDialog({
    attach:onSave && !createOnly, original, tags:readMailTags(), colorFor:mailTagColor,
    submit(name,color,existing){
      if(!existing)saveMailTag(original,name,color);
      onSave?.(name);
    }
  });
}

function openTagDialog({attach,original,tags,colorFor,submit}){
  const {body,dialog}=mailDialog(original?'Edit tag':attach?'Add tag':'New mail tag');
  body.classList.add('mail-tag-sheet');
  const form=element('form'),input=element('input'),choices=element('datalist');
  input.placeholder='Tag name';
  input.value=original || '';
  input.ariaLabel='Tag name';
  input.maxLength=80;
  input.required=true;
  if(attach){
    choices.id='mail-tag-options';
    input.setAttribute('list',choices.id);
    for(const name of tags)choices.append(new Option(name,name));
  }
  const grid=element('div','','compose-color-grid');
  const custom=element('input');
  custom.type='color';
  const picker=element('label','Custom color','mail-tag-custom');
  picker.append(custom);
  const preview=element('span','','mail-tag-dot');
  const line=element('div','','mail-tag-line');
  line.append(preview,input);
  const save=element('button',original?'Save changes':attach?'Add tag':'Create tag','primary');
  const actions=element('div','','actions');
  actions.append(button('Cancel',()=>dialog.close()),save);
  let selected=original?colorFor(original):'#2e8bea';
  const context=document.createElement('canvas').getContext('2d');
  composePalette(color=>{
    context.fillStyle=color;
    const hex=context.fillStyle;
    const swatch=button('',()=>{selected=hex;update()});
    swatch.type='button';
    swatch.style.backgroundColor=hex;
    swatch.title=swatch.ariaLabel=hex;
    grid.append(swatch);
  });
  function update(){
    const name=input.value.trim();
    const existing=tags.find(tag=>tag!==original && tag.toLowerCase()===name.toLowerCase());
    input.setCustomValidity(existing && !attach?'This tag already exists.':'');
    save.disabled=!name;
    custom.disabled=!!existing;
    custom.value=existing?colorFor(existing):selected;
    preview.style.backgroundColor=custom.value;
    for(const swatch of grid.children){
      swatch.disabled=!!existing;
      swatch.setAttribute('aria-pressed',String(swatch.title===custom.value));
    }
    return existing;
  }
  input.oninput=update;
  custom.oninput=()=>{selected=custom.value;update()};
  form.append(line,choices,element('strong','Color'),grid,picker,actions);
  body.append(form);
  form.onsubmit=event=>{
    event.preventDefault();
    const existing=update(),name=existing || input.value.trim();
    if(!name || (existing && !attach))return;
    if(submit(name,custom.value,existing)===false)return;
    dialog.close();
  };
  update();
  input.focus();
}

// Keep the original From header for details, search and replies.
const mailBrandDomains = new Map([
  ['classmates.com','classmates'],
  ['menswearhouse.com','menswearhouse'],
  ['polymarket.com','polymarket'],
  ['petsmart.com','petsmart'],
  ['nytimes.com','nytimes'],
  ['trueclassic.com','trueclassic'],
  ['alphasignals.com','alphasignals'],
  ['express.com','express'],
  ['princetonreview.com','princetonreview'],
  ['linkedin.com','linkedin'],
  ['pacsun.com','pacsun'],
  ['netflix.com','netflix'],
  ['instacart.com','instacart'],
  ['alphasights.com','alphasights'],
  ['linkedinmail.com','linkedin'],
  ['trueclassictees.com','trueclassic'],
  ['netflix.net','netflix'],
  ['americanmarketnews.com','americanmarketnews'],
  ['anthropic.com','anthropic'],
  ['bananarepublicfactory.gapfactory.com','bananarepublicfactory'],
  ['capitalone.com','capitalone'],
  ['kalshi.com','kalshi'],
  ['newbalance.com','newbalance'],
  ['stocknews.com','stocknews'],
  ['tacobell.com','tacobell'],
  ['target.com','target'],
  ['tickertalk.com','tickertalk'],
  ['ubereats.com','ubereats'],
  ['zacks.com','zacks'],
  ['zillow.com','zillow'],

]);
const mailSiteIcons=[
  'register2park.com','gtalumni.org',
  'useorigin.com','photonengine.com','coinbase.com','splitwise.com','link.com','revolut.com',
  'austintexas.gov','cvs.com','godaddy.com','studocu.com','mercor.com','affirm.com',
  'abercrombie.com', 'adidas.com', 'airbnb.com', 'amazon.com', 'americanexpress.com',
  'apple.com', 'bankofamerica.com', 'bestbuy.com', 'chase.com', 'costco.com',
  'delta.com', 'doordash.com', 'ebay.com', 'facebook.com', 'fedex.com',
  'fidelity.com', 'gap.com', 'glassdoor.com', 'google.com', 'homedepot.com',
  'indeed.com', 'instagram.com', 'lyft.com', 'macys.com', 'microsoft.com',
  'nike.com', 'nordstrom.com', 'oldnavy.com', 'openai.com', 'paypal.com',
  'reddit.com', 'robinhood.com', 'schwab.com', 'spotify.com', 'supabase.com',
  'tiktok.com', 'uber.com', 'united.com', 'ups.com', 'usps.com',
  'venmo.com', 'walmart.com', 'x.com', 'youtube.com',
];
const mailProductIcons=new Map([
  'notion.so', 'airtable.com', 'miro.com', 'evernote.com', 'slack.com',
  'discord.com', 'intercom.com', 'zendesk.com', 'zoom.us', 'webex.com',
  'loom.com', 'calendly.com', 'doodle.com', 'dropbox.com', 'box.com',
  'wetransfer.com', 'figma.com', 'canva.com', 'framer.com', 'webflow.com',
  'unsplash.com', 'asana.com', 'trello.com', 'linear.app', 'atlassian.com',
  'clickup.com', 'monday.com', 'basecamp.com', 'todoist.com', 'typeform.com',
  'jotform.com', 'surveymonkey.com', 'shopify.com', 'stripe.com', 'squareup.com',
  'woocommerce.com', 'bigcommerce.com', 'github.com', 'gitlab.com', 'bitbucket.org',
  'postman.com', 'vercel.com', 'zapier.com', 'make.com', 'tableau.com',
].map(domain=>[domain.split('.')[0],domain]));
for(const domain of mailSiteIcons)mailBrandDomains.set(domain,domain.split('.')[0]);
for(const [brand,domain] of mailProductIcons)mailBrandDomains.set(domain,brand);
mailBrandDomains.set('supabase.io','supabase');
mailBrandDomains.set('bestbuy.ca','bestbuyca');
mailBrandDomains.set('coautilitiesemail.com','austintexas');
mailBrandDomains.set('coautilities.com','austintexas');

// Only use artwork for unambiguous homepages. A repository hosted on a
// shared site cannot supply the site's mail icon.
const mailCatalogIcons=new Map();
function registerMailCatalogIcons(){
  const candidates=new Map();
  if(typeof additionalPluginGroups!=='undefined' && typeof workspaceDirectoryIcons!=='undefined'){
    for(const [name,host,,url] of Object.values(additionalPluginGroups).flat()){
      const domain=host.replace(/^www\./,'');
      if(!URL.canParse(url))continue;
      const home=new URL(url);
      if(home.hostname.replace(/^www\./,'')!==domain || home.pathname!=='/' || home.search || home.hash)continue;
      candidates.set(domain,candidates.has(domain)?null:workspaceDirectoryIcons[name]);
    }
  }
  if(typeof workspaceAppIcons!=='undefined'){
    for(const [host,icon] of Object.entries(workspaceAppIcons)){
      if(/^[a-z0-9-]+\.[a-z]+$/.test(host))candidates.set(host,icon);
    }
  }
  for(const [domain,icon] of candidates){
    if(!icon || mailBrandDomains.has(domain) || !domain.includes('.'))continue;
    const id='catalog-'+domain.replaceAll('.','-');
    mailBrandDomains.set(domain,id);
    mailCatalogIcons.set(id,icon);
  }
}
registerMailCatalogIcons();

// Shared newsletter delivery domains cannot identify the publisher on their own.
const mailBrandNames=new Map([
  ['georgia tech alumni association','gtalumni'],
  ['origin financial','useorigin'],
  ['city of austin utilities','austintexas'],
  ['city of austin utilities do','austintexas'],
  ['best buy','bestbuyca'],
  ['alpha signals','alphasignals'],
  ['capital one','capitalone'],
  ['taco bell','tacobell'],
  ['american market news','americanmarketnews'],
  ['anthropic','anthropic'],
  ['banana republic factory','bananarepublicfactory'],
  ['capital one | quicksilver','capitalone'],
  ['kalshi','kalshi'],
  ['new balance','newbalance'],
  ['stocknews','stocknews'],
  ['taco bell rewards','tacobell'],
  ['target','target'],
  ['uber eats','ubereats'],
  ['zacks','zacks'],
  ['zillow','zillow'],
]);
function mailAddressBrand(address){
  let domain=mailProfileEmail(address).split('@')[1];
  if(!domain || domain.split('.').some(label=>!label || !/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(label)))return;
  while(domain?.includes('.')){
    if(mailBrandDomains.has(domain))return mailBrandDomains.get(domain);
    domain=domain.slice(domain.indexOf('.')+1);
  }
}
// Apostrophes stay inside a word (Macy’s → M). Skip standalone joiners.
function mailInitials(name){
  const words=name.replace(/@.*$/,'').match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || [];
  return Array.from(words.filter(word=>!/^and$/i.test(word)).slice(0,2)
    .map(word=>Array.from(word)[0]).join('').toUpperCase()).slice(0,2).join('') || '?';
}
const mailRoles=new Set(`
  account accounts security alert alerts news newsletter newsletters updates notifications offers
  deals order orders rewards support info sales billing team hello contact promotions receipt
  receipts dispatch digest invitation invitations inmail notify notice notices reminder reminders
  mail mailer email emails subscription subscriptions invoice invoices payment payments statement
  statements verification verify login auth customerservice feedback service careers career
  recruiting jobs job event events membership memberships marketing delivery shipping tracking
  confirmation booking bookings reservation reservations promo shop store donations donation welcome
  automated connect community press campaign campaigns insights daily weekly monthly announcement
  announcements benefits discount discounts partner partners success help talent recruitment
  applications hiring trips tickets concierge invite purchases returns confirmations noreplies
  donotreply infoletter reports messages webinars communications communicationsdesk
`.trim().split(/\s+/));
function mailRoleAddress(local){
  return mailRoles.has(local.toLowerCase().split(/[.+_-]/)[0]) ||
    /^(?:(?:do[._-]?)?no(?:t)?[._-]?reply|customer[._-]?care|messages-noreply)(?:[.+_-]|$)/i.test(local);
}
function mailCompanyProfile(address,name){
  const mailbox=address?.trim().match(/(?:^|<)([^<>@\s]+)@([\w.-]+)>?$/i);
  if(!mailbox)return;
  const [,local,host]=mailbox;
  const words=name.replace(/@.*$/,'').match(/[\p{L}\p{N}]+/gu);
  if(!words || /^(gmail|outlook|hotmail|icloud|yahoo|live|protonmail)\.com$/i.test(host))return;
  const key=words.join('').toLowerCase();
  const brand=mailAddressBrand(address);
  const shared=mailRoleAddress(local);
  // A compound name can use just its first part for both the mailbox and
  // domain. Require both matches so employees at that company stay personal.
  const domain=host.toLowerCase();
  const user=local.split('+')[0].replace(/[._-]/g,'').toLowerCase();
  const compound=name.match(/^(.+?)\s*(?:&|\band\b)\s*\S/i);
  const prefix=compound?.[1].toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const companyMailbox=prefix && user===prefix && domain.split('.').at(-2)?.replaceAll('-','')===prefix;
  const abercrombie=/(^|\.)abercrombie\.com$/.test(domain) &&
    /^(abercrombie(and)?fitch|abercrombiekids)$/.test(key);
  const brandWord=words[0].toLowerCase();
  const namedCompany=brandWord.length>=3 && domain.split('.').includes(brandWord) &&
    /^(extracare|utilities|support|team|billing|careers|jobs|reminders?|services|plus|rewards|security|pay|news|offers|store|delivery|travel|health|bank|inc|llc|club)$/i.test(words[1] || '');
  // Match compound brand names and product labels such as 'Acme Travel
  // Reservations' from acmetravel.com without assigning logos to employees.
  const brandLabel=domain.split('.').slice(0,-1).some(part=>{
    const label=part.replaceAll('-','');
    if(label.length<3 || /^(mail|email|news|info|team|support|alerts|updates)$/.test(label))return false;
    return key.startsWith(label) && mailRoles.has(key.slice(label.length)) ||
      key.endsWith(label) && /^(team|support|careers|jobs|news|updates)(from|at)?$/.test(key.slice(0,-label.length));
  });
  const organization=mailProfileEmail(address)==='paramountcareers@noreply.jobs2web.com' || brandLabel || namedCompany || companyMailbox || abercrombie || domain.split('.').some(part=>part.replaceAll('-','')===key) ||
    (brand && (key===brand || (brand.length>1 && key.startsWith(brand) && user!==key) ||
      mailBrandNames.get(name.toLowerCase())===brand));
  // A work domain alone does not make an employee a corporate mailbox.
  if(!shared && !organization){
    if(user===key || user===words[0].toLowerCase() ||
      !/\b(newsletter|digest|weekly|bulletin|alerts|rewards|notifications|updates)\b/i.test(name))return;
  }
  return {brand};
}
function mailProfileEmail(address){
  return address?.trim().match(/(?:^|<)([^<>@\s]+@[\w.-]+)>?$/)?.[1].toLowerCase() || '';
}

// Only explicit Briq contact saves qualify. Workspace membership is not a save.
async function mailContactEmails(root){
  const workspace=currentMessagesWorkspace();
  const session=await collabRequest('session',{workspace});
  const user=session.user;
  if(!user)return new Set();
  const id=session.workspace || workspace;
  const key='briq.messageContacts.'+JSON.stringify([id,user]);
  const tokens=new Map();
  let synced=new Map(),generation=0;
  function savedContacts(){
    try{
      const saved=JSON.parse(workspaceStorage.getItem(key) || '[]');
      if(Array.isArray(saved))return saved.filter(person=>person?.id);
    }catch{}
    return [];
  }
  async function refresh(localOnly=false){
    const request=++generation;
    const remote=localOnly?null:await collabRequest('mail-matches',{workspace:id}).catch(()=>null);
    if(request!==generation)return root.mailContacts || new Set();
    const saved=savedContacts();
    const matches=new Map(remote?.entries || synced);
    if(localOnly)for(const person of saved)matches.delete(person.id);
    if(remote?.entries){
      const missing=saved.filter(person=>person.email && !matches.has(person.id));
      if(missing.length){
        const result=await syncMailMatches(id,user,missing).catch(()=>null);
        for(const [personId,token] of result?.entries || [])matches.set(personId,token);
      }
    }
    const people=new Map(saved.map(person=>[person.id,person.email]));
    for(const personId of matches.keys())people.delete(personId);
    const emails=new Set([...people.values()].map(mailProfileEmail).filter(Boolean));
    const remoteTokens=new Set([...matches.values()].filter(Boolean));
    const contacts={async has(email){
      if(emails.has(email))return true;
      if(!remoteTokens.size)return false;
      if(!tokens.has(email))tokens.set(email,mailContactToken(id,user,email).catch(()=>null));
      return remoteTokens.has(await tokens.get(email));
    }};
    if(generation===request){
      if(remote?.entries)synced=matches;
      root.mailContacts=contacts;
      for(const avatar of root.querySelectorAll('.mail-profile'))avatar.updateContactTone?.(contacts);
    }
    return contacts;
  }
  root.refreshMailContacts=changedKey=>{
    if(changedKey && changedKey!==key)return;
    void refresh(Boolean(changedKey)).catch(()=>{});
  };
  return refresh();
}

// Refresh only mounted avatars. Never remount the message or discard drafts.
function refreshMailAvatars(key){
  for(const root of document.querySelectorAll('.comm-connected-mail'))root.refreshMailContacts?.(key);
}
window.addEventListener('storage',event=>{
  if(event.key?.startsWith('briq.messageContacts.'))refreshMailAvatars(event.key);
});
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)refreshMailAvatars();
});

function mailProfileTone(email,name,company){
  const host=email.split('@')[1];
  // Group company delivery subdomains, but keep individual public inboxes distinct.
  const personal=/^(?:gmail|googlemail|hotmail|outlook|yahoo|icloud|live|protonmail|aol|me|msn)\.com$|^(?:proton\.me|pm\.me)$/;
  const domain=host?.replace(/^(?:(?:em\d*|mail|email|news|newsletter|marketing|alerts|notifications|updates|info|send)\.)+(?=[^.]+\.)/,'');
  const key=!domain?name.trim().toLowerCase():!company || personal.test(domain)?email:domain;
  // Vary pastel depth as well as hue so a hue collision needn't repeat a swatch.
  let hash=2166136261;
  for(const char of key)hash=Math.imul(hash^char.codePointAt(0),16777619)>>>0;
  return {hue:hash%360,saturation:76+(hash>>>12)%21,lightness:82+(hash>>>20)%8};
}

// Keep the bundled logos first. Only send company hosts to Briq.
const mailRemoteIcons=new Map();
// Sample once per decoded icon. Transparent marks keep the theme's backing.
function mailIconStyle(image){
  const style={backgroundSize:image.naturalHeight>image.naturalWidth?'auto 70%':'70% auto'};
  try{
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=32;
    const ctx=canvas.getContext('2d');
    ctx.drawImage(image,0,0,32,32);
    const pixels=ctx.getImageData(0,0,32,32).data;
    const edge=[];
    for(const i of [5,10,15,20,26]){
      for(const pos of [64+i,29*32+i,32*i+2,32*i+29]){
        if(pixels[pos*4+3]>240)edge.push(pixels.slice(pos*4,pos*4+3));
      }
    }
    const square=image.naturalWidth===image.naturalHeight;
    // Recognize a solid disc by its full inner ring and transparent corners.
    let ring=0,corners=0,radius=0,holes=0,light=0,opaque=0;
    for(let i=0;i<32*32;i++){
      const r=Math.hypot(i%32-15.5,Math.floor(i/32)-15.5);
      if(pixels[i*4+3]<128){
        if(r<13)holes++;
        continue;
      }
      opaque++;
      if(pixels[i*4]+pixels[i*4+1]+pixels[i*4+2]>665)light++;
      if(r>=13 && r<14)ring++;
      if(r>16.5)corners++;
    }
    if(!holes && square && ring>=74 && corners<=4)return {backgroundSize:'contain',backgroundColor:'transparent'};
    const backing=!holes && edge.find(color=>edge.filter(rgb=>rgb.every((v,i)=>Math.abs(v-color[i])<12)).length>=13);
    if(backing)style.backgroundColor='rgb('+backing.join(',')+')';
    if(holes)style.backgroundColor=light>opaque*0.6?'#20242a':'white';
    if(!holes && square && edge.length===20 && !backing)return {backgroundSize:'contain'};
    // Fit the farthest visible point inside the circle, preserving aspect ratio.
    const longest=Math.max(image.naturalWidth,image.naturalHeight);
    for(let i=0;i<32*32;i++){
      if(pixels[i*4+3]<64 || backing && backing.every((v,c)=>Math.abs(pixels[i*4+c]-v)<24))continue;
      const x=(Math.abs(i%32-15.5)+0.5)*image.naturalWidth/longest;
      const y=(Math.abs(Math.floor(i/32)-15.5)+0.5)*image.naturalHeight/longest;
      radius=Math.max(radius,Math.hypot(x,y));
    }
    const size=radius?Math.min(100,Math.floor(1320/radius)):70;
    style.backgroundSize=image.naturalHeight>image.naturalWidth?'auto '+size+'%':size+'% auto';
  }catch{/* Canvas access is optional. */}
  return style;
}

async function loadMailIcon(profile,domain,currentPixels=0){
  if(!domain || typeof collabRequest!=='function')return;
  let entry=mailRemoteIcons.get(domain);
  if(!entry || entry.expires<Date.now()){
    if(mailRemoteIcons.size>=256)mailRemoteIcons.delete(mailRemoteIcons.keys().next().value);
    const value=collabRequest('mail-icon',{domain},undefined,AbortSignal.timeout(8500))
      .then(async ({icon})=>{
        if(!/^data:image\/(?:png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(icon))return;
        const image=new Image();
        image.src=icon;
        await image.decode();
        return {icon,style:mailIconStyle(image),pixels:Math.min(image.naturalWidth,image.naturalHeight)};
      }).catch(()=>null);
    entry={value,expires:Date.now()+300000};
    mailRemoteIcons.set(domain,entry);
    value.then(result=>{entry.expires=Date.now()+(result?86400000:15000);});
  }
  const result=await entry.value;
  if(!result || result.pixels<=currentPixels)return;
  const {icon,style}=result;
  // An upgraded logo can have a different background from its bundled version.
  profile.style.removeProperty('background-color');
  Object.assign(profile.style,style);
  delete profile.dataset.tone;
  profile.dataset.siteIcon='';
  profile.style.backgroundImage='url("'+icon+'")';
  profile.textContent='';
}

const mailLogoChecks=new Map();
function checkMailLogo(profile,brand){
  if(!mailLogoChecks.has(brand)){
    const check=new Promise(resolve=>requestAnimationFrame(()=>{
      const probe=profile.cloneNode(false);
      probe.style.display='none';
      document.body.append(probe);
      const url=getComputedStyle(probe).backgroundImage.match(/^url\("(data:image\/[^"]+)"\)$/)?.[1];
      probe.remove();
      if(!url)return resolve(false);
      const image=new Image();
      image.onload=()=>resolve(image.naturalWidth>0 && image.naturalHeight>0 && {
        style:mailIconStyle(image),
        pixels:url.startsWith('data:image/svg+xml')?Infinity:Math.min(image.naturalWidth,image.naturalHeight)
      });
      image.onerror=()=>resolve(false);
      image.src=url;
    }));
    mailLogoChecks.set(brand,check);
    check.then(ok=>{if(!ok)mailLogoChecks.delete(brand);});
  }
  return mailLogoChecks.get(brand);
}

function mailProfile(address,name,contacts){
  const company=mailCompanyProfile(address,name);
  const profile=element('span',mailInitials(name),'mail-profile');
  profile.setAttribute('aria-hidden','true');
  if(company?.brand){
    const product=mailProductIcons.get(company.brand);
    const icon=mailCatalogIcons.get(company.brand) || (product && typeof workspaceAppIcons!=='undefined' && workspaceAppIcons[product]);
    if(!product || icon){
      profile.dataset.brand=company.brand;
      if(icon || mailSiteIcons.some(domain=>domain.split('.')[0]===company.brand))profile.dataset.siteIcon='';
      if(icon)profile.style.backgroundImage='url("'+icon+'")';
      profile.textContent='';
      checkMailLogo(profile,company.brand).then(asset=>{
        if(asset){
          Object.assign(profile.style,asset.style);
          // Keep vectors and sharp artwork local. Show the original while upgrading.
          if(asset.pixels<96){
            const host=mailProfileEmail(address).split('@')[1];
            const domain=mailSiteIcons.find(site=>site.split('.')[0]===company.brand) || host;
            loadMailIcon(profile,domain,asset.pixels);
          }
          return;
        }
        delete profile.dataset.brand;
        delete profile.dataset.siteIcon;
        profile.style.removeProperty('background-image');
        profile.textContent=mailInitials(name);
        applyInitials();
      });
      return profile;
    }
  }
  applyInitials();
  return profile;

  function applyInitials(){
    const email=mailProfileEmail(address);
    const {hue,saturation,lightness}=mailProfileTone(email,name,company);
    profile.style.setProperty('--mail-saturation',saturation+'%');
    profile.style.setProperty('--mail-lightness',lightness+'%');
    let version=0;
    async function setTone(saved){
      const request=++version;
      const contact=saved && await saved.has(email);
      if(request!==version)return;
      if(contact){
        delete profile.dataset.tone;
        profile.style.removeProperty('--company-hue');
      }else{
        profile.dataset.tone=hue;
        profile.style.setProperty('--company-hue',hue);
      }
    }
    setTone();
    if(company){
      const host=email==='paramountcareers@noreply.jobs2web.com'?'paramount.com':email.split('@')[1];
      loadMailIcon(profile,host);
    }
    if(!company && email && contacts){
      profile.updateContactTone=setTone;
      contacts().then(setTone);
    }
  }
}

function mailSenderLabel(item,message={}) {
  const raw=(item.from || message.details?.from || message.from || '').trim();
  const display=raw.replace(/\s*<[^>]+>.*$/, '').trim();
  let name=(item.fromName?.trim() || display || message.fromName?.trim() || raw).replace(/^"|"$/g,'').trim();
  // LinkedIn invitation notifications often put the inviter in the display name.
  if(mailAddressBrand(raw)==='linkedin' && !/^LinkedIn\b/i.test(name) &&
    (/(?:^|<)(?:invitations?|messages-noreply|notifications?|updates?|jobs?-noreply|news|noreply|no-reply|inmail)@/i.test(raw) ||
      /\bvia LinkedIn$/i.test(name) || /@(?:[\w.-]+\.)?linkedinmail\.com>?$/i.test(raw)))return 'LinkedIn';
  // A spaced @ separates a sender's name from their organization.
  name=name.replace(/\s+@\s+[^@]+$/u,'');
  if(/^ASOS\s+Sale$/i.test(name))return 'ASOS';
  const short=name.replace(/\s+[-–—|]\s*(?:careers|recruiting|recruitment|talent acquisition|jobs)(?: team)?$/i,'');
  name=short || name;
  const mailbox=name.match(/^<?([^@\s<>]+)@([^@\s<>]+)>?$/);
  if(mailbox){
    const [,local,domain]=mailbox;
    name=/^(?:no[._-]?reply|notifications?|news(?:letter)?|info|support|hello|marketing|updates?|alerts?|sales|contact|mail|team)$/i.test(local)
      ? domain.replace(/^(?:mail|news|email|alerts)\./i,'').split('.')[0]
      : local.split('+')[0].replace(/[._-]+/g,' ');
    name=name.replace(/(^|\s)\p{Ll}/gu,c=>c.toUpperCase());
  }
  // A leading domain can be followed by a newsletter tagline.
  return name.replace(/^(?:https?:\/\/)?(?:www\.)?([\p{L}\p{M}\p{N}_.-]+)\.com(?![\p{L}\p{N}_]).*/iu,'$1')
    .replace(/\.com(?![\p{L}\p{N}_])/giu,'').trim() || 'Unknown';
}

// Keep the toolbar layout fixed while the open menu expands over its trigger.
// Stage account changes while the popover is open. A refresh can replace its trigger.
function accountPicker(panel,read,apply){
  let selected,changed=false;
  function paintChoice(item){
    const keys=JSON.parse(item.dataset.accountKey);
    const checked=keys.length ? keys.every(key=>selected.has(key)) : !selected.size;
    item.setAttribute('aria-pressed',String(checked));
  }
  function paint(){
    panel.querySelectorAll('button[data-account-key]').forEach(paintChoice);
  }
  panel.addEventListener('beforetoggle',event=>{
    if(event.newState==='open'){
      selected=new Set(read());
      changed=false;
      paint();
    }
  });
  panel.addEventListener('toggle',event=>{
    if(event.newState!=='closed' || !changed || !panel.isConnected)return;
    changed=false;
    apply(selected);
  });
  return (item,keys)=>{
    item.type='button';
    item.dataset.accountKey=JSON.stringify(keys);
    if(panel.matches(':popover-open') && selected)paintChoice(item);
    item.addEventListener('click',()=>{
      if(!keys.length)selected.clear();
      else {
        const remove=keys.every(key=>selected.has(key));
        for(const key of keys)remove ? selected.delete(key) : selected.add(key);
      }
      changed=true;
      paint();
    });
    return item;
  };
}

// Sidebar filters and account popovers share their final action.
function addSourceAction(menu,page){
  const actions={
    Mail:['Add email',()=>openMailConnections()],
    Calendar:['Add calendar',()=>calendarAccounts()],
    Space:['Add drive',()=>openWorkspaceSettings('connections')],
    Messages:['Add messages',()=>showSourceApps('Add messages',messageProviders.map(([,domain])=>domain))],
    Meetings:['Add meetings',()=>calendarAccounts()],
    Tasks:['Add tasks',()=>showSourceApps('Add tasks',taskAccounts.map(([, ,domain])=>domain))]
  };
  const [label,open]=actions[page];
  if(menu.item)return menu.item(label,'plus',open);
  const action=button(label,()=>{
    menu.hidePopover();
    open();
  });
  action.prepend(outlineIcon('plus'));
  menu.append(action);
  return action;
}

function mailToolbarMenu(label,icon,align,onHeading){
  const {trigger,panel}=libraryPopup(label==='New'?'New email options':label,icon,align);
  trigger.classList.add('mail-toolbar-menu-trigger');
  trigger.removeAttribute('title');
  trigger.append(element('span',label),outlineIcon('chevronDown'));
  panel.classList.add('mail-toolbar-menu');
  const heading=button(label,()=>{
    panel.hidePopover();
    onHeading?.();
  },'mail-menu-heading');
  heading.ariaLabel=onHeading?'Show all inboxes':'Close '+label+' menu';
  heading.prepend(outlineIcon(icon));
  heading.append(outlineIcon('next'));
  panel.append(heading);
  panel.addEventListener('beforetoggle',event=>{
    if(event.newState!=='open')return;
    const rect=trigger.getBoundingClientRect();
    const width=Math.min(align==='start'?248:198,window.innerWidth-16);
    panel.style.width=width+'px';
    panel.style.left=Math.max(8,Math.min(align==='start'?rect.left:rect.right-width,window.innerWidth-width-8))+'px';
    const top=Math.max(8,Math.min(rect.top,window.innerHeight-196));
    panel.style.top=top+'px';
    panel.style.bottom='auto';
    panel.style.maxHeight=window.innerHeight-top-8+'px';
    panel.scrollTop=0;
  });
  return {trigger,panel};
}

function mailNewMenu(refresh){
  const create=mailToolbarMenu('New','plus','end');
  create.trigger.classList.add('messages-new');
  for (const [label, action] of mailCreateActions(refresh)) {
    const item=button(label,()=>{
      create.panel.hidePopover();
      action();
    });
    item.prepend(outlineIcon({Email:'mail',Schedule:'calendar',Draft:'draft',Tag:'tag'}[label]));
    create.panel.append(item);
  }
  return create;
}

// Tag assignments predate the directory. Read them by mailbox and message ID
// so that renames and deletion also reach disconnected accounts.
function mailTagAssignments(){
  const prefix='briq.mail.messageTags.';
  const entries=[];
  const keys=typeof mailTagStorage.keys==='function'?mailTagStorage.keys():Object.keys(mailTagStorage);
  for(const key of keys){
    if(!key?.startsWith(prefix))continue;
    const [box,id]=JSON.parse(key.slice(prefix.length));
    entries.push({key,box,id,tags:JSON.parse(mailTagStorage.getItem(key))});
  }
  return entries;
}
function saveMailTag(original,name,color){
  const names=readMailTags();
  if(original && original!==name){
    mailTagCriteria.move(original,name);
    for(const entry of mailTagAssignments()){
      if(!entry.tags.includes(original))continue;
      const tags=entry.tags.map(tag=>tag===original?name:tag).filter(Boolean);
      mailTagStorage.setItem(entry.key,JSON.stringify(tags));
    }
    mailTagStorage.removeItem('briq.mail.tagColor.'+original);
    mailTagStorage.removeItem('briq.mail.tagUpdated.'+original);
  }
  if(name){
    mailTagStorage.setItem('briq.mail.tagColor.'+name,color);
    mailTagStorage.setItem('briq.mail.tagUpdated.'+name,new Date().toISOString());
  }
  const next=original?names.map(tag=>tag===original?name:tag).filter(Boolean):[...names,name];
  mailTagStorage.setItem('briq.mail.tags',JSON.stringify(next));
  document.querySelectorAll('.mail-tags-list').forEach(list=>list.dispatchEvent(new Event('mail-tags-changed')));
}

function renderMailTags(root,search,sources,newButton,open){
  const list=element('div','','mail-tags-list');
  const boxes=new Set(sources.map(mailBoxKey));
  const columns=new ResizeObserver(()=>{
    const link=list.querySelector('.mail-tag-name');
    if(!link || !link.offsetWidth)return;
    const width=link.getBoundingClientRect().right-newButton.getBoundingClientRect().left;
    list.style.setProperty('--tag-count-width',Math.max(0,width)+'px');
  });
  function draw(){
    columns.disconnect();
    const query=search.querySelector('input').value.trim().toLowerCase();
    const tags=readMailTags().filter(name=>name.toLowerCase().includes(query));
    list.replaceChildren();
    if(!tags.length){
      list.append(communicationEmpty('tag',query?'No matching tags':'No tags yet',
        query?'Try another name.':'Choose New → Tag to create your first tag.'));
      return;
    }
    const counts=new Map();
    for(const {box,tags} of mailTagAssignments()){
      if(boxes.has(box))for(const tag of tags)counts.set(tag,(counts.get(tag)||0)+1);
    }
    for(const name of tags){
      const row=element('div','','mail-tag-row');
      const link=button('',()=>open(name),'mail-tag-name');
      link.ariaLabel='View emails tagged '+name;
      showMailTagColor(link,name);
      const count=counts.get(name)||0;
      const title=element('span',name,'mail-tag-label');
      const rule=mailTagCriteria.read(name);
      if(rule)title.append(element('span',rule.conditions.length+(rule.conditions.length===1?' condition':' conditions'),'mail-rule-count'));
      link.append(title,element('span',count+(count===1?' email':' emails'),'mail-tag-count'));
      const [more,menu]=toolbarMore('Actions for '+name,[
        ['View emails',()=>open(name)],
        ['Criteria',()=>mailTagCriteria.open(name)],
        ['Edit tag',()=>openMailTagDialog(null,name)],
        ['Delete tag',async()=>{
          if(await workspaceConfirm('Delete “'+name+'” from all emails? The emails will be kept.','Delete tag'))saveMailTag(name,null);
        }]
      ]);
      row.append(link,more,menu);
      list.append(row);
    }
    columns.observe(list.querySelector('.mail-tag-name'));
    columns.observe(newButton.parentElement);
  }
  list.addEventListener('mail-tags-changed',draw);
  list.addEventListener('mail-criteria-applied',draw);
  search.addEventListener('input',draw);
  root.append(list);
  draw();
}

async function renderMailbox(provider, host, tag=null, folder=selectedMailFolder) {
  const directory=folder==='tags' && !tag;
  const root = element('section', '', 'comm-page account-workspace comm-connected-mail');
  function mailboxReady(){
    if(!root.isConnected || root.hasAttribute('data-mail-ready'))return;
    root.dataset.mailReady='';
    root.dispatchEvent(new Event('mail-ready',{bubbles:true}));
  }
  // A call can act on the first ready row. Wait for the account check
  // before exposing rows, including after a disconnect or reconnection.
  const inScoutCall=window.frameElement?.hasAttribute('data-scout-mail');
  const known = inScoutCall ? null : mailSession.accounts;
  host.append(root);
  const accounts = known || await getMailAccounts();
  if (!root.isConnected) return;
  if (!known) root.replaceChildren();
  else getMailAccounts().then(next => {
    if (!root.isConnected || next.some(account => account.error)) return;
    if (mailAccountStamp(next) !== mailAccountStamp(known)) render();
  });
  const connection = activeMailConnection;
  const mailboxKey=account=>account.connectionId || account.provider;
  const sources=accounts.filter(account=>account.connected && (provider
    ? account.provider===provider && (!connection || account.connectionId===connection)
    : mailAccountFilter.size ? mailAccountFilter.has(mailboxKey(account)) : !hiddenMailProviders.has(account.provider)));

  const initialContacts=sources.length && !directory ? mailContactEmails(root).catch(()=>new Set()) : null;
  const contacts=initialContacts && (()=>root.mailContacts?Promise.resolve(root.mailContacts):initialContacts);
  const tools = element('div', '', 'comm-tools');
  const display = element('div', '', 'comm-display');
  const folders = accountSelect('Mail folder', provider ? mailFolders : {...mailFolders, inbox:'All inboxes'}, folder, value => openMailFolder(value, provider));
  const mailboxes = [];
  const gmailAccounts = accounts.filter(account => account.connected && account.provider === 'gmail' && account.connectionId);
  if (gmailAccounts.length > 1) mailboxes.push({key:'gmail', label:'All Gmail', provider:'gmail', connection:null});
  for (const account of accounts) {
    if (account.connected || account.provider === provider) mailboxes.push({key:account.connectionId || account.provider, label:account.email || cloudApps[account.provider], provider:account.provider, connection:account.connectionId || null});
  }
  const accountMenu=mailToolbarMenu('Accounts','mail','start');
  const pickMailbox=accountPicker(accountMenu.panel,
    ()=>provider?sources.map(mailboxKey):mailAccountFilter,selection=>{
      mailAccountFilter=selection;
      selectedMailMessage=null;
      if(provider){openMailFolder(folder);return;}
      root.remove();
      renderMailbox(null,host,tag,folder);
    });
  for(const choice of mailboxes){
    const keys=choice.key==='gmail' && gmailAccounts.length>1 ? gmailAccounts.map(mailboxKey) : [choice.key];
    const item=pickMailbox(element('button',choice.label),keys);
    if(choice.provider){
      const logo=element('img');logo.alt='';logo.src=workspaceAppIcons[choice.provider==='gmail'?'mail.google.com':'outlook.cloud.microsoft'];
      item.classList.add('mail-account-choice');item.replaceChildren(logo,element('span',choice.label));
    }
    accountMenu.panel.append(item);
  }
  addSourceAction(accountMenu.panel,'Mail');
  const folderSetting=element('label','Folder','mail-location-setting');
  folderSetting.append(folders);
  display.append(folderSetting);
  const list = element('div', '', 'account-results comm-mail-list');
  const split = element('section', '', 'comm-mail-surface');
  const reader = element('article', '', 'comm-reader');
  let term = '', readFilter = 0, sortOrder = 0, selected = null, request = 0, loading = false;
  const deviceDrafts=[];
  let messages = new Map(), cursors = new Map(), listErrors = new Map();
  let visibleThreads = [], wakeTimer;
  reader.tabIndex = -1;
  function currentThreadIndex() {
    return visibleThreads.findIndex(item => selected && item.provider === selected.provider && (item.connectionId || '') === (selected.connectionId || '') &&
      (item.id === selected.id || (folder !== 'drafts' && item.threadId && item.threadId === selected.threadId)));
  }
  function stepThread(offset) {
    const index = currentThreadIndex();
    const target = index < 0 ? null : visibleThreads[index + offset];
    if (!target) return false;
    openMessage(target);
    reader.focus({preventScroll:true});
    reader.scrollTop = 0;
    return true;
  }
  reader.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        event.target.closest('input,textarea,select,[contenteditable],form,dialog,[popover]')) return;
    const offset = event.key === 'j' ? 1 : event.key === 'k' ? -1 : 0;
    if (offset && stepThread(offset)) event.preventDefault();
  });

  let currentMail=null,limited=false,refreshOnBack=false;
  function resetReader() {
    currentMail=null;
    selected = null;
    split.classList.remove('drill');
    reader.replaceChildren(communicationEmpty('mail', 'Select an email', 'Choose a message to read it here.'));
  }
  if(tag)reader.addEventListener('mail-tag-removed',event=>{
    if(event.detail===tag && selected)messages.delete(selected.provider+'/'+(selected.connectionId || '')+'/'+selected.id);
  });
  let inboxScrollTop = 0;
  function openMessage(item,preview=false) {
    if (item.record) return editRecord(item.record);
    if (item.recovery) return composeCloudMail(item.provider,item.recovery,render,null,item.connectionId);
    if (!split.classList.contains('drill')) inboxScrollTop = split.scrollTop;
    selected = item;
    currentMail=null;
    limited=false;
    selectedMailMessage = {provider:item.provider,id:item.id,connectionId:item.connectionId};
    workspaceNavigation.changed();
    for (const row of list.querySelectorAll('[data-id]')) {
      row.setAttribute('aria-pressed', String(row.dataset.id === item.id && row.dataset.provider === item.provider && (row.dataset.connection || '') === (item.connectionId || '')));
    }
    split.classList.add('drill');
    const back = ribbonTool('Back to messages', 'back', () => {
      selectedMailMessage=null;workspaceNavigation.changed();
      resetReader();draw(false,inboxScrollTop);
      if(refreshOnBack){refreshOnBack=false;void load();}
      split.scrollTop = inboxScrollTop;
      Array.from(list.querySelectorAll('.mailbox-row')).find(row=>row.dataset.id===item.id && row.dataset.provider===item.provider && (row.dataset.connection || '') === (item.connectionId || ''))?.focus({preventScroll:true});
    });
    back.classList.add('comm-back');
    const head = element('header', '', 'comm-reader-actions');
    const title=element('div','','mail-reader-title');
    title.append(element('h1',item.subject || 'No subject'),mailTimestamp(item));
    head.append(back,mailProfile(item.from,mailSenderLabel(item),contacts),title);
    const account=sources.find(a=>a.provider===item.provider && (!item.connectionId || a.connectionId===item.connectionId));
    const content = element('section', '', 'mail-detail');
    reader.replaceChildren(head,content);
    workspaceNavigation.scroller().scrollTop = 0;
    split.scrollTop = 0;
    reader.scrollTop = 0;
    if(!preview)reader.focus({preventScroll:true});
    return readCloudMail(item.provider, item, () => load(), content, {
      // Refreshes can restore the same selected ID after the chat saves.
      // Never mark a message read automatically inside a call.
      preview:preview || !!root.scoutMailbox,
      onLoaded:root.scoutMailbox?data=>{if(selected===item)currentMail=data;}:null,
      onLimited:root.scoutMailbox?()=>{if(selected===item)limited=true;}:null,
      connectionId:item.connectionId || sources.find(source=>source.provider===item.provider)?.connectionId, folder,
      toolbar:head,account,contacts,
      onPin(pinned){
        if(folder==='pinned' && !pinned)back.click();
        if(folder==='pinned')load();else draw();
      },
      onDelete(){
        selectedMailMessage=null;
        workspaceNavigation.changed();
        load();
      },
      onSnooze(until){
        if(until && folder==='inbox'){
          back.click();
          const feedback=element('div','','mail-undo');
          feedback.setAttribute('role','status');
          feedback.dataset.snoozedUntil=String(until);
          feedback.append(element('span','Snoozed until '+new Date(until).toLocaleString()),button('Undo',()=>{
            setMailSnooze(account,item.id,0);
            feedback.remove();
            draw();
          }));
          root.querySelector('.mail-undo')?.remove();
          root.prepend(feedback);
        }else draw();
      },
      heading:reader.querySelector('h1'),
      onReadState(id,unread) {
        const account=sources.find(a=>a.provider===item.provider && (!item.connectionId || a.connectionId===item.connectionId));
        if (!account) return;
        const row=messages.get(account.provider+'/'+(account.connectionId || '')+'/'+id);
        if (row) row.unread=unread;
        const pins=pinnedMail(account);
        const pin=pins.find(entry=>entry.id===id);
        if (pin && pin.unread!==unread) {
          pin.unread=unread;
          workspaceStorage.setItem(pinStore(account),JSON.stringify(pins));
        }
        if (!selected && root.isConnected) draw();
      },
      onArchive:showArchiveUndo, onStar:value=>{
        item.starred=value;
        if(folder==='starred' && !value)back.click();
        else draw();
      }
    });
  }
  function showArchiveUndo(undo) {
    selectedMailMessage=null;
    workspaceNavigation.changed();
    const feedback=element('div','','mail-undo');
    feedback.setAttribute('role','status');
    feedback.append(element('span','Email archived'),button('Undo',async()=>{
      try {await undo();feedback.remove();load();} catch(error){feedback.replaceChildren(element('span',error.message));}
    }));
    root.querySelector('.mail-undo')?.remove();root.prepend(feedback);load();
  }
  function visibleMail() {
    clearTimeout(wakeTimer);
    const snoozed=new Map();
    if(folder==='inbox' && !term)for(const account of sources){
      snoozed.set(mailBoxKey(account),mailSnoozes(account));
    }
    const now=Date.now();
    const notice=root.querySelector('.mail-undo[data-snoozed-until]');
    if(notice && Number(notice.dataset.snoozedUntil)<=now)notice.remove();
    let wake=Infinity;
    const visible=[...messages.values(),...deviceDrafts].filter(item=>{
      if((item.recovery || item.record) && term && ![item.to,item.subject,item.body].some(value=>
        (value || '').toLowerCase().includes(term.toLowerCase()))) return false;
      if(folder==='starred' && item.starred===false)return false;
      const until=snoozed.get(mailBoxKey({provider:item.provider,connectionId:item.connectionId,email:item.accountEmail}))?.[item.id];
      if(until>now){wake=Math.min(wake,until);return false;}
      return !readFilter || Boolean(item.unread)===(readFilter===1);
    });
    if(Number.isFinite(wake))wakeTimer=setTimeout(()=>{if(root.isConnected)draw()},Math.min(wake-now,2147483647));
    if (sortOrder) return visible.sort((a,b) => (sortOrder === 1 ? 1 : -1) * libraryCollator.compare(a.subject || '', b.subject || ''));
    return visible.sort((a,b) => (Date.parse(b.date) || 0) - (Date.parse(a.date) || 0));
  }
  // Measure against the actual column widths without changing the DOM between
  // measurements. Keep the same whole-word truncation as the message reader.
  const measure=document.createElement('canvas').getContext('2d');
  function fitMailWords(label,width,font) {
    measure.font=font;
    const full=label.dataset.fullText;
    let fitted=full,used=measure.measureText(full).width;
    if(used>width){
      const suffix=label.classList.contains('mail-sender-name')?'':'…';
      const words=full.split(/\s+/u);
      let low=0,high=words.length-1;
      while(low<high){
        const count=Math.ceil((low+high)/2);
        if(measure.measureText(words.slice(0,count).join(' ')+suffix).width<=width)low=count;
        else high=count-1;
      }
      // Leave an oversized first word intact for CSS to truncate within its column.
      if(low)fitted=words.slice(0,low).join(' ')+suffix;
      if(low && !suffix)fitted=fitted.replace(/(?:\s+[&|–—-]|,)+$/u,'') || fitted;
      used=measure.measureText(fitted).width;
    }
    if(label.firstChild.data!==fitted)label.firstChild.data=fitted;
    return used;
  }
  function fitLabels(entries){
    const work=[];
    for(const {target,contentRect} of entries){
      if(!target.isConnected || !contentRect.width)continue;
      const summary=target.classList.contains('mail-summary');
      if(!summary && !target.classList.contains('mail-sender-name'))continue;
      const label=summary?target.firstElementChild:target;
      if(!label.dataset.fullText)continue;
      const snippet=summary && target.children[1];
      const snippetStyle=snippet && getComputedStyle(snippet);
      work.push({label,width:contentRect.width,font:getComputedStyle(label).font,snippet,
        snippetFont:snippetStyle?.font,gap:snippet && (parseFloat(getComputedStyle(target).columnGap)+parseFloat(snippetStyle.marginInlineEnd))});
    }
    for(const {label,width,font,snippet,snippetFont,gap} of work){
      const subjectWidth=snippet && !document.documentElement.classList.contains('hide-snippets') ? width*0.6 : width;
      const used=fitMailWords(label,subjectWidth,font);
      if(snippet)fitMailWords(snippet,width-Math.min(used,subjectWidth)-gap,snippetFont);
    }
  }
  const labelObserver=new ResizeObserver(entries=>{
    if(entries.some(({target})=>target===list || target===create.trigger || target.tagName==='TIME')){
      const time=list.querySelector('.mail-list-item > time');
      if(time && create.trigger.offsetWidth){
        const offset=create.trigger.getBoundingClientRect().left-time.getBoundingClientRect().left;
        list.style.setProperty('--mail-time-offset',offset+'px');
      }
    }
    fitLabels(entries);
  });
  if(document.fonts.status==='loading')document.fonts.ready.then(()=>{
    if(list.isConnected)fitLabels(Array.from(list.querySelectorAll('.mail-summary,.mail-sender-name'),
      target=>({target,contentRect:target.getBoundingClientRect()})));
  });
  // List rows have a uniform height at each viewport width. Keep real rows
  // around the viewport and reserve the exact grid space for the rest.
  const mounted=new Map();
  const before=element('div'),after=element('div');
  for(const spacer of [before,after])spacer.setAttribute('aria-hidden','true');
  let stride=0,gap=0,start=0,end=0,measuredRow;
  const dateText=new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric'});
  const timeText=new Intl.DateTimeFormat(undefined,{hour:'numeric',minute:'2-digit'});
  function mailTimestamp(item){
    const time = element('time');
    if (item.date && Number.isFinite(Date.parse(item.date))) {
      const date = new Date(item.date);
      time.dateTime = date.toISOString();
      time.title = date.toLocaleString();
      time.append(element('span', date.toDateString() === new Date().toDateString()
        ? timeText.format(date) : dateText.format(date)));
    }
    return time;
  }
  const rowSize=new ResizeObserver(([entry])=>{
    if(!entry.target.isConnected || !entry.borderBoxSize[0]?.blockSize || list.classList.contains('record-grid'))return;
    if(!stride)gap=parseFloat(getComputedStyle(list).rowGap)||0;
    const next=entry.borderBoxSize[0].blockSize+gap;
    if(stride!==next){
      stride=next;
      renderRows(split.scrollTop);
    }
  });
  let viewHeight=0;
  const viewportObserver=new ResizeObserver(([entry])=>{
    if(!selected && entry.contentRect.height && viewHeight!==entry.contentRect.height){
      viewHeight=entry.contentRect.height;
      renderRows(split.scrollTop);
    }
  });
  viewportObserver.observe(split);
  function renderRows(scrollTop){
    const total=visibleThreads.length;
    const windowed=!list.classList.contains('record-grid') && total>60;
    const size=stride || 40;
    const count=Math.ceil(viewHeight/size)+28;
    start=windowed ? Math.max(0,Math.min(total-count,Math.floor(scrollTop/size)-14)) : 0;
    end=windowed ? Math.min(total,start+count) : total;
    const range=visibleThreads.slice(start,end);
    const keep=new Set(range);
    for(const [item,wrap] of mounted){
      if(keep.has(item))continue;
      for(const label of wrap.querySelectorAll('.mail-summary,.mail-sender-name,time'))labelObserver.unobserve(label);
      wrap.remove();
      mounted.delete(item);
    }
    function reserve(spacer,n){
      spacer.hidden=!n;
      spacer.style.height=Math.max(0,n*size-gap)+'px';
    }
    if(before.parentNode!==list)list.prepend(before,after);
    reserve(before,start);
    reserve(after,total-end);
    const pinsByAccount=new Map();
    let anchor=before;
    for(const item of range){
      let wrap=mounted.get(item);
      if(!wrap){
        wrap=makeRow(item,pinsByAccount);
        mounted.set(item,wrap);
      }
      if(anchor.nextSibling!==wrap)anchor.after(wrap);
      anchor=wrap;
    }
    if(!measuredRow?.isConnected){
      rowSize.disconnect();
      measuredRow=mounted.get(range[0]);
      if(measuredRow){
        rowSize.observe(measuredRow);
        labelObserver.observe(measuredRow.querySelector('time'));
      }
    }
  }
  split.addEventListener('scroll',()=>{
    if(!stride || selected || list.classList.contains('record-grid'))return;
    const top=split.scrollTop;
    if((start && top<(start+7)*stride) ||
       (end<visibleThreads.length && top+viewHeight>(end-7)*stride))renderRows(top);
  },{passive:true});
  function makeRow(item,pinsByAccount){
    const row = button('', () => openMessage(item), 'mailbox-row');
    row.dataset.id = item.id;
    row.dataset.provider = item.provider;
    row.dataset.connection = item.connectionId || '';
    row.setAttribute('aria-pressed', String(selected?.id === item.id && selected.provider === item.provider && (selected.connectionId || '') === (item.connectionId || '')));
    row.classList.toggle('unread-message', !!item.unread);
    row.classList.toggle('read-message',(item.unread===false || folder==='drafts') && folder!=='sent');
    const address = folder === 'sent' || folder === 'drafts' ? item.to : item.from;
    const displayAddress = (address || '').replace(/\s*<[^>]+>.*$/, '').replace(/^"|"$/g, '').trim();
    const sender = element('span', '', 'mail-sender');
    const labelName = folder === 'sent' || folder === 'drafts'
      ? displayAddress || address || (folder==='drafts' ? 'No recipient' : 'Unknown')
      : mailSenderLabel(item);
    sender.append(element('span', labelName, 'mail-sender-name'));
    if (sources.length > 1 && item.accountEmail) sender.append(element('small', item.accountEmail, 'mail-account'));
    sender.title = [address, item.accountEmail].filter(Boolean).join(' · ');
    const summary = element('span','','mail-summary');
    summary.append(element('strong',(item.subject || 'No subject').replace(/[\s\u200b\ufeff]+/gu,' ').trim()));
    const snippet = (plainMail(item).trim() || item.preview || '').replace(/[\u00ad\u034f\u2060]/gu,'').replace(/(?:^|\s)[\u200c\u200d]+(?=\s|$)/gu,' ').replace(/[\s\u200b\ufeff]+/gu,' ').trim().replace(/\s+(…|\.{3})$/u,'$1');
    if (snippet) summary.append(element('span',snippet,'mail-snippet'));
    for (const label of [sender.firstElementChild,...summary.children]) {
      if (!label.textContent) continue;
      label.dataset.fullText = label.textContent;
      label.title = label === sender.firstElementChild && address ? sender.title : label.textContent;
      if (label === sender.firstElementChild) labelObserver.observe(label);
    }
    labelObserver.observe(summary);
    row.append(sender,summary,mailProfile(address,labelName,contacts));
    const wrap=element('div','','mail-list-item');
    wrap.append(row);
    const time=mailTimestamp(item);
    if (folder === 'drafts') {
      const options=[['Open',()=>openMessage(item)]];
      if(item.record) options.push(['Create linked task',()=>sourceTaskDialog({kind:'record',id:item.record.id,name:item.subject||'Untitled draft'})]);
      if(item.recovery) options.push(['Discard',async()=>{
        if (!await workspaceConfirm('Discard this recovery copy?', 'Discard')) return;
        try {await clearMailRecovery(item.recovery.id);render();}
        catch {listErrors.set(item.provider,'Could not discard this draft.');draw();}
      }]);
      const quick=element('div','','mail-row-actions');
      const [more,menu]=toolbarMore('More email actions',options);
      quick.append(more);
      wrap.append(quick,menu);
    } else {
      const quick=element('div','','mail-row-actions'), connectionId=item.connectionId || sources.find(a=>a.provider===item.provider)?.connectionId;
      const account=sources.find(a=>item.connectionId ? a.connectionId===item.connectionId : a.provider===item.provider);
      if(!pinsByAccount.has(account))pinsByAccount.set(account,new Set(pinnedMail(account).map(pin=>pin.id)));
      const pinned=pinsByAccount.get(account).has(item.id);
      const options = [];
      options.push([pinned?'Unpin':'Pin',()=>{
        setMailPin(account,item,!pinned);
        if(folder==='pinned')load();else draw();
      }]);
      options.push([item.starred?'Unstar':'Star',async()=>{
        try {
        await setMailStar(account,item.id,!item.starred);
        item.starred=!item.starred;draw();
        if (selected?.id===item.id && selected.provider===item.provider) openMessage(item);
        } catch(error) {listErrors.set(item.provider,error.message);draw();}
      }]);
      options.push(['Open', () => openMessage(item)]);
      if(folder==='inbox') options.push(['Archive',async()=>{
        try {
        const moved=await accountRequest(item.provider,'archive',{id:item.id,undo:false,connectionId});
        showArchiveUndo(()=>accountRequest(item.provider,'archive',{id:moved.id,undo:true,connectionId}));
        } catch(error) {listErrors.set(item.provider,error.message);draw();}
      }]);
      if(folder!=='trash') options.push(['Delete',async()=>{
        try {
          await trashMail(account,item.id);
          await load();
        } catch(error) {listErrors.set(item.provider,error.message);draw();}
      }]);
      const {read,set}=messageTags(account,item.id);
      function updateDots(){
        const anchor=time.firstElementChild || time;
        anchor.querySelector('.mail-inbox-tags')?.remove();
        const names=tag?[tag]:read();
        const states=[];
        if(pinned)states.push('Pin');
        if(item.starred)states.push('Star');
        if(!names.length && !states.length)return;
        const dots=element('span','','mail-inbox-tags');
        dots.title=[...states,...names].join(', ');
        dots.setAttribute('role','img');
        dots.ariaLabel=[...states,names.length?'Tags: '+names.join(', '):''].filter(Boolean).join(', ');
        wrap.style.setProperty('--mail-dots',names.length);
        wrap.style.setProperty('--mail-icons',states.length);
        for(const name of names.slice().reverse())showMailTagColor(dots,name);
        dots.prepend(...states.map(state=>outlineIcon(state.toLowerCase())));
        anchor.prepend(dots);
      }
      updateDots();
      const {trigger:more,panel:menu}=libraryPopup('More email actions','more');
      menu.addEventListener('beforetoggle',event=>{
        if(event.newState!=='open')return;

        const choices=element('div','','mail-row-tags');
        choices.hidden=true;
        const toggle=button('Tag',()=>{
          choices.hidden=!choices.hidden;
          toggle.ariaExpanded=String(!choices.hidden);
          if(choices.hidden)return;
          const applied=new Set(read());
          choices.replaceChildren();
          for(const name of readMailTags()){
            const assigned=applied.has(name);
            const choice=button('',()=>{
              set(name,!assigned);
              updateDots();
              menu.hidePopover();
              if(assigned && tag===name){
                messages.delete(item.provider+'/'+(item.connectionId || '')+'/'+item.id);
                draw();
              }
            });
            choice.append(element('span',name));
            showMailTagColor(choice,name);
            choice.setAttribute('aria-pressed',String(assigned));
            choices.append(choice);
          }
          const add=button('New tag',()=>{
            menu.hidePopover();
            openMailTagDialog(name=>{set(name,true);updateDots()},null,true);
          });
          add.prepend(outlineIcon('plus'));
          choices.append(add);
        },'mail-tag-toggle');
        toggle.ariaExpanded='false';
        toggle.append(outlineIcon('chevronDown'));
        menu.replaceChildren(toggle,choices);
        for(const [title,run] of options)menu.append(button(title,()=>{menu.hidePopover();run();}));
      });
      quick.append(more);
      wrap.append(quick,menu);
    }
    row.after(time);
    return wrap;
  }
  let pageObserver;
  function draw(appendOnly=false, scrollTop) {
    pageObserver?.disconnect();
    const threadKeys=new Set();
    const visible=visibleMail().filter(item=>{
      if (tag || folder==='drafts' || folder==='pinned' || folder==='starred' || !item.threadId) return true;
      const key=item.provider+'/'+(item.connectionId || '')+'/'+item.threadId;
      if (threadKeys.has(key)) return false;
      threadKeys.add(key);
      return true;
    });
    scrollTop ??= split.classList.contains('drill') ? inboxScrollTop : split.scrollTop;
    visibleThreads=visible;
    list.querySelector('.mail-page-end')?.remove();
    if(!appendOnly || !mounted.size || !visible.length){
      labelObserver.disconnect();
      mounted.clear();
      list.replaceChildren();
    }
    renderRows(scrollTop);
    labelObserver.observe(list);
    labelObserver.observe(create.trigger);

    if (!visible.length && !loading && !listErrors.size) {
      const plain=!messages.size && !deviceDrafts.length && !term && !tag && !readFilter && !cursors.size;
      if(plain && folder==='inbox')list.append(emptyPanel('mail','No emails yet','New mail will appear in your inbox.'));
      else if(plain && folder==='drafts')list.append(emptyPanel('draft','No drafts yet','Emails you save as drafts will appear here.'));
      else list.append(element('p',cursors.size?'No matches in loaded messages.':'No messages found.'));
    }
    accountMenu.panel.querySelectorAll('.mail-sync-note').forEach(node=>node.remove());
    for (const [source, message] of listErrors) {
      const account = sources.find(item => item.provider+'/'+(item.connectionId || '') === source);
      const note = element('p', (account?.email || cloudApps[account?.provider] || 'Mail') + ' · ' + message);
      note.setAttribute('role', 'status');
      if (account && visible.length) {
        note.className='mail-sync-note';
        accountMenu.panel.append(note);
      } else list.append(note);
    }
    if(!loading || visible.length)mailboxReady();
    list.setAttribute('aria-busy',String(loading));
    if (!loading && [...cursors.keys()].some(key=>!listErrors.has(key))) {
      const end = element('div','','mail-page-end');
      end.setAttribute('aria-hidden','true');
      list.append(end);
      pageObserver = new IntersectionObserver(entries => {
        if (end.isConnected && entries.some(entry => entry.isIntersecting)) load(true,true);
      }, {root:split,rootMargin:!term && folder==='inbox' && !readFilter ? '0px 0px 6800px' : '0px 0px 2000px'});
      pageObserver.observe(end);
    }
  }
  function addPage(account,page) {
    const source=account.provider+'/'+(account.connectionId || '');
    for (const item of page.items) messages.set(source+'/'+item.id,{
      ...item,provider:account.provider,connectionId:account.connectionId,accountEmail:account.email
    });
  }
  let refreshTimer;
  function retryPages() {
    if (!root.isConnected || !listErrors.size) return;
    if (selected || loading) refreshTimer=setTimeout(retryPages,3000);
    else load(true,false,true);
  }
  async function load(more = false, automatic = false, failedOnly = false) {
    if(directory)return;
    if (more && (loading || !cursors.size)) return;
    if (!automatic) clearTimeout(refreshTimer);
    const generation = ++request;
    const writes=sources.flatMap(account=>Array.from(mailBoxCache(account).starWrites || []));
    if(writes.length){
      await Promise.allSettled(writes);
      if(!root.isConnected || generation!==request)return;
    }
    if (!more) {
      messages.clear(); listErrors.clear(); resetReader();
      if (!term && folder!=='pinned') for (const account of sources) {
        const cached=mailBoxCache(account).pages.get(folder);
        if (cached) addPage(account,cached);
      }
      cursors = new Map(sources.map(account => [account.provider+'/'+(account.connectionId || ''), '']));
    }
    if(tag){
      cursors.clear();
      const boxes=new Map(sources.map(account=>[mailBoxKey(account),account]));
      const queue=mailTagAssignments().filter(entry=>entry.tags.includes(tag) && boxes.has(entry.box));
      loading=true;
      draw();
      let failed=0;
      async function worker(){
        while(queue.length && root.isConnected && generation===request){
          const {box,id}=queue.pop();
          const account=boxes.get(box);
          try{
            const item=await mailBodyRead(account,id);
            if(!root.isConnected || generation!==request)return;
            if(!term || [item.from,item.subject,item.to,item.preview,plainMail(item)].join(' ').toLowerCase().includes(term.toLowerCase())){
              addPage(account,{items:[item]});
              if(messages.size===1 || messages.size%10===0)draw();
            }
          }catch{failed++}
        }
      }
      await Promise.all(Array.from({length:Math.min(queue.length,4)},worker));
      if(!root.isConnected || generation!==request)return;
      loading=false;
      draw();
      if(failed)list.append(element('p',failed+' tagged message(s) unavailable.'));
      return;
    }
    if(folder==='pinned'){
      cursors.clear();
      for(const account of sources)for(const pin of pinnedMail(account)){
        if([pin.subject,pin.from,pin.to,account.email].join(' ').toLowerCase().includes(term.toLowerCase()))
          messages.set(account.provider+'/'+(account.connectionId || '')+'/'+pin.id,{...pin,provider:account.provider,connectionId:account.connectionId,accountEmail:account.email});
      }
      draw();
      return;
    }
    loading = true;
    if (more) {
      pageObserver?.disconnect();
      list.setAttribute('aria-busy','true');
    } else draw();
    await Promise.all([...cursors].map(async ([source, cursor]) => {
      if (automatic && listErrors.has(source)) return;
      if (failedOnly && !listErrors.has(source)) return;
      const account = sources.find(item => item.provider+'/'+(item.connectionId || '') === source);
      try {
        const box=mailBoxCache(account);
        const page=await mailPage(account,folder,term,cursor);
        const cached=!term && box.pages.get(folder);
        if (generation !== request || !root.isConnected) return;
        if (!cursor) {
          for (const key of messages.keys()) if (key.startsWith(source+'/')) messages.delete(key);
          if (!term && folder==='inbox') {
            if (cached && page.next && cached.items.length >= page.items.length &&
                page.items.every((item,i)=>item.id===cached.items[i].id)) {
              page.items.push(...cached.items.slice(page.items.length));
              page.next=cached.next;
            }
            void warmInbox(account,page);
          } else if (!term) rememberMail(box.pages,folder,page,12);
        } else if (folder==='inbox' && cached && cached.next===cursor && cached.items.length+page.items.length<=inboxSummaryLimit) {
          cached.items.push(...page.items);
          cached.next=page.next;
        }
        addPage(account,page);
        listErrors.delete(source);
        if (page.next) cursors.set(source,page.next);
        else cursors.delete(source);
        if (sources.length>1 && !more) draw();
      } catch (error) {
        if (generation !== request || !root.isConnected) return;
        const reconnect=[401,403].includes(error.status);
        const hasRows=Array.from(messages.keys()).some(key=>key.startsWith(source+'/'));
        listErrors.set(source,reconnect ? 'Check your connection in Accounts.' :
          hasRows ? 'Showing saved mail.' : 'Mail is temporarily unavailable.');
        if (!reconnect && (!error.status || error.status>=500 || error.status===429)) {
          clearTimeout(refreshTimer);
          refreshTimer=setTimeout(retryPages,15000);
        }
      }
    }));
    if (generation !== request || !root.isConnected) return;
    loading = false;
    draw(more && automatic && !listErrors.size);
    if (!more && !selected && selectedMailMessage && sources.some(source=>source.provider===selectedMailMessage.provider && (!selectedMailMessage.connectionId || source.connectionId===selectedMailMessage.connectionId))) {
      const ref=selectedMailMessage;
      openMessage(messages.get(ref.provider+'/'+(ref.connectionId || '')+'/'+ref.id) || {...ref, accountEmail:sources.find(source=>source.connectionId && source.connectionId===ref.connectionId)?.email});
    }
  }

  const search = accountSearch(directory?'Search tags':folder==='drafts'?'Search drafts':'Search ' + (provider ? cloudApps[provider] : 'mail'), value => {
    if(directory){search.dispatchEvent(new Event('input'));return;}
    term=value;
    if(sources.length)load();
  });
  const filter = accountSelect('Filter email', {0:'All messages',1:'Unread',2:'Read'}, '0', value => {readFilter = Number(value); draw();});
  const sort = accountSelect('Sort email', {0:'Newest first',1:'Subject A–Z',2:'Subject Z–A'}, '0', value => {sortOrder = Number(value); draw();});
  if (!directory && sources.length) {
    for (const [label, field] of [['Filter', filter], ['Sort', sort]]) {
      const setting = element('label', label);setting.append(field);display.append(setting);
    }
    const layouts = element('div', '', 'comm-layouts');
    for (const control of recordViewButtons('Email', list)) {control.append(control.title.split(' ')[0]);layouts.append(control);}
    display.append(layouts);

  }
  const actions = [['Refresh mailbox', () => render()], ['Manage accounts', () => openWorkspaceSettings('connections')]];
  if (!directory && sources.length) actions.splice(1, 0, ['Export loaded list', () => chartExportCsv(mailFolders[folder], [
    ['Account', 'Subject', 'From', 'To', 'Date'], ...visibleMail().map(m => [cloudApps[m.provider], m.subject, m.from, m.to, m.date])
  ])]);
  const [more, menu] = toolbarMore('More email actions', actions);
  const imported = emailImportButton(mail => composeMail(mail, () => load()), !!sources.length);
  const extra = [];
  imported.className = '';
  imported.textContent = 'Import email';
  if (provider && sources.length === 1) extra.push(disconnectAccount(provider, root, render, sources[0].connectionId));
  for (const action of extra) {
    action.classList.remove('ribbon-tool');
    action.append(action.title);
    action.addEventListener('click', () => menu.hidePopover());
    menu.append(action);
  }
  menu.prepend(display);
  const create = mailNewMenu(load);
  imported.addEventListener('click', () => menu.hidePopover());
  if (!directory && sources.length) menu.append(imported);
  const header=element('header','','comm-header messages-toolbar mail-toolbar');
  const locations=element('div','','comm-tabs');
  locations.append(accountMenu.trigger);
  if(tag){
    const back=button('',()=>openMailFolder('tags',provider),'mail-tag-back');
    back.ariaLabel='Back to tags';
    back.append(outlineIcon('back'));
    const label=element('span',tag,'mail-tag-label');
    showMailTagColor(label,tag);
    locations.prepend(back);locations.append(label);
  }
  tools.append(create.trigger,create.panel,pageSearchToggle(search),more,menu);
  header.append(locations,accountMenu.panel,tools);
  root.append(header,search);
  if(folder==='tags')mailTagCriteria.sync(sources,true);
  if(directory){
    renderMailTags(root,search,sources,create.trigger,name=>{
      root.remove();
      renderMailbox(provider,host,name);
    });
    mailboxReady();
    return;
  }
  list.addEventListener('mail-criteria-applied',({detail})=>{
    if(!tag && folder!=='inbox')return;
    // Merge arriving summaries without resetting the reader, page or search.
    if(!term)for(const {account,item,names} of detail){
      if(tag && !names.includes(tag))continue;
      if(!sources.some(source=>mailBoxKey(source)===mailBoxKey(account)))continue;
      const key=account.provider+'/'+(account.connectionId || '')+'/'+item.id;
      if(!messages.has(key))addPage(account,{items:[item]});
    }
    if(!selected && !loading && !list.querySelector(':popover-open'))draw();
  });
  root.addEventListener('scout-mail-refresh',({detail})=>{
    const {provider,connectionId,operation,id}=detail;
    if(!sources.some(a=>a.provider===provider && (!connectionId || a.connectionId===connectionId)))return;
    if(operation==='draft' && folder!=='drafts')return;
    if(['send','send-status'].includes(operation) && !['sent','drafts','all'].includes(folder))return;
    if((operation==='mark' || operation==='star') && !loading && folder!=='starred'){
      for(const item of messages.values()){
        if(item.provider!==provider || item.id!==id || (connectionId && item.connectionId!==connectionId))continue;
        if(operation==='mark')item.unread=detail.unread;
        else item.starred=detail.starred;
      }
      draw();
      return;
    }
    // Do not close a message or replace a reply in progress on a remote save.
    if(selected){refreshOnBack=true;return;}
    void load();
  });
  // Only the call's own Mail frame exposes navigation. Resolve against the
  // same filtered, threaded and virtualized rows the person actually sees.
  if(inScoutCall){
    root.scoutMailbox={
      folder,sources,split,reader,
      get messages(){return visibleThreads;},
      get selected(){return selected;},
      get current(){return currentMail;},
      get limited(){return limited;},
      get busy(){return loading || !root.hasAttribute('data-mail-ready');},
      get filtered(){return !!(readFilter || sortOrder || term);},
      get failed(){return listErrors.size>0 || accounts.some(a=>a.error);},
      get more(){return [...cursors.keys()].some(key=>!listErrors.has(key));},
      loadMore:()=>load(true,true),
      back:()=>reader.querySelector('.comm-back')?.click(),
      row(item){
        const index=visibleThreads.indexOf(item);
        if(index<0)return;
        if(!mounted.has(item))renderRows(index*(stride || 40));
        return mounted.get(item)?.querySelector('.mailbox-row');
      },
      sortBy(value){
        sort.value=String(value);
        sort.onchange();
      },
      async search(value,filterValue=0){
        if(!sources.length)return;
        selectedMailMessage=null;
        filter.value=String(readFilter=filterValue);
        sort.value=String(sortOrder=0);
        search.querySelector('input').value=term=value;
        search.hidden=!value;
        root.querySelector('[aria-controls="'+search.id+'"]')?.setAttribute('aria-expanded',String(!!value));
        split.scrollTop=0;
        await load();
      },
      preview(item){
        if(visibleThreads.includes(item))return openMessage(item,true);
      },
      async apply(item,action){
        const account=sources.find(a=>a.provider===item.provider && a.connectionId===item.connectionId);
        if(!account || !root.isConnected || !visibleThreads.includes(item))throw Error('Message changed');
        const ref={id:item.id,connectionId:item.connectionId};
        switch(action){
          case 'star':case 'unstar':await setMailStar(account,item.id,action==='star');break;
          case 'pin':case 'unpin':setMailPin(account,item,action==='pin');break;
          case 'archive':case 'unarchive':await accountRequest(item.provider,'archive',{...ref,undo:action==='unarchive'});break;
          case 'mark read':case 'mark unread':await accountRequest(item.provider,'mark',{...ref,unread:action==='mark unread'});break;
          case 'delete':await trashMail(account,item.id);break;
          default:throw Error('Unknown action');
        }
        if(root.isConnected){
          selectedMailMessage=null;
          await load();
        }
      }
    };
  }
  if (!sources.length) {
    mailboxReady();
    if(!provider && accounts.some(account=>account.connected)){
      root.append(communicationEmpty('mail','No inboxes selected','Select a connected provider under All inboxes.'));
      return;
    }
    root.append(disconnectedInbox(provider ? accounts.filter(account => account.provider === provider) : accounts));
    return;
  }
  list.addEventListener('record-layout', () => {
    split.classList.toggle('grid-mail', list.classList.contains('record-grid'));
    split.classList.remove('drill');
    draw();
  });
  split.classList.toggle('grid-mail', list.classList.contains('record-grid'));
  if (folder === 'drafts') {
    if (!provider) {
      function localDrafts(){
        for(let i=deviceDrafts.length-1;i>=0;i--)if(deviceDrafts[i].record)deviceDrafts.splice(i,1);
        for(const record of localRecordsFor('Drafts'))deviceDrafts.push({
          id:'record:'+record.id, record, provider:'local', to:record.recipient,
          subject:record.title, body:record.body, date:record.draftUpdatedAt, unread:false
        });
      }
      localDrafts();
      root.addEventListener('scout-local-drafts',()=>{localDrafts();draw();});
    }
    for (const account of sources.filter(source => source.connectionId)) {
      try {
        const drafts = await loadMailRecoveries(account.connectionId);
        if (!root.isConnected) return;
        for (const draft of drafts) {
          deviceDrafts.push({
            id:'device:'+draft.id, recovery:draft, provider:account.provider,
            connectionId:account.connectionId, accountEmail:account.email,
            to:draft.to, subject:draft.subject, body:draft.body,
            date:new Date(draft.updated).toISOString(), unread:false
          });
        }
      } catch {root.append(element('p','Device drafts could not be loaded.'));}
    }
  }
  split.append(list, reader);
  root.append(split);
  load();
}
function mailDialog(title) {
  const dialog=$('file-action-dialog');
  $('file-action-title').textContent=title;
  const body=element('div','','mail-detail');$('file-action-body').replaceChildren(body);
  if (!dialog.open) dialog.showModal();
  return {dialog,body};
}
function plainMail(message) {
  if (!message.html) return message.body || '';
  const template=document.createElement('template'); template.innerHTML=message.body || '';
  template.content.querySelectorAll('style,script,template,iframe').forEach(node=>node.remove());
  template.content.querySelectorAll('br,p,div,tr,li').forEach(node=>node.append(document.createTextNode('\n')));
  return template.content.textContent.trim();
}
async function mailImageSource(source,message,account) {
  const box=mailBoxCache(account);
  const inline=source.startsWith('cid:');
  const key=inline ? message.id+'/'+source : source;
  if (box.images.has(key)) {
    const cached=box.images.get(key);
    box.images.delete(key);
    box.images.set(key,cached);
    return cached;
  }
  const pendingKey='image:'+key;
  if(box.pending.has(pendingKey))return box.pending.get(pendingKey);
  const request=fetchMailImage(source,message,account).then(url=>{
    // Bound the per-mailbox data URL cache by total size, including large banners.
    if(url && url.length<=5_000_000){
      rememberMail(box.images,key,url,80);
      let size=0;
      for(const image of box.images.values())size+=image.length;
      while(size>20_000_000){
        const oldest=box.images.keys().next().value;
        size-=box.images.get(oldest).length;
        box.images.delete(oldest);
      }
    }
    return url;
  }).finally(()=>box.pending.delete(pendingKey));
  box.pending.set(pendingKey,request);
  return request;
}
async function fetchMailImage(source,message,account) {
  const inline=source.startsWith('cid:');
  const {provider,connectionId}=account;
  let url;
  if (inline) {
    const cid=decodeURIComponent(source.slice(4));
    const file=message.attachments?.find(part=>part.cid===cid);
    if (!file || !/^image\/(png|gif|jpeg|webp|avif)$/i.test(file.type)) return;
    const params=new URLSearchParams({message:message.id,...(file.id?{id:file.id}:{part:file.part})});
    if (connectionId) params.set('connection',connectionId);
    const response=await fetch(cloudEndpoint(provider,'attachment?'+params),{signal:AbortSignal.timeout(12000)});
    if (!response.ok) return;
    const blob=await response.blob();
    url=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reject;
      reader.readAsDataURL(blob.slice(0,blob.size,file.type));
    });
  } else {
    const image=await accountRequest(provider,'image',{url:source,connectionId},AbortSignal.timeout(12000));
    url='data:'+image.type+';base64,'+image.data;
  }
  return url;
}
// Sample small header graphics only. A black wordmark on white or transparent
// pixels needs light ink on the dark canvas. Leave photos and color art alone.
function mailWordmark(image) {
  if (!image.naturalWidth || image.naturalHeight>400 || image.naturalWidth<32) return false;
  const canvas=document.createElement('canvas');
  canvas.width=64;canvas.height=32;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(image,0,0,64,32);
  const pixels=ctx.getImageData(0,0,64,32).data;
  let ink=0,light=0,mid=0;
  for(let i=0;i<pixels.length;i+=4){
    if(pixels[i+3]<32)continue;
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2];
    if(Math.max(r,g,b)-Math.min(r,g,b)>20)return false;
    if(r<60)ink++;
    else if(r>230)light++;
    else mid++;
  }
  return ink>0 && ink<1024 && mid<400 && (light>1024 || ink+mid+light<1024);
}

function styleMailDocument(doc,reader) {
  const original=new Map();
  let images=new WeakSet();
  const dark=()=>document.documentElement.dataset.theme!=='light';
  function set(node,property,value){
    if(!original.has(node))original.set(node,new Map());
    const properties=original.get(node);
    if(!properties.has(property))properties.set(property,[node.style.getPropertyValue(property),node.style.getPropertyPriority(property)]);
    node.style.setProperty(property,value,'important');
  }
  function adaptImage(image){
    if(dark() && images.has(image) && mailWordmark(image))set(image,'filter','invert(1)');
  }
  function apply(){
    for(const [node,properties] of original){
      for(const [name,[value,priority]] of properties)node.style.setProperty(name,value,priority);
    }
    original.clear();
    const night=dark();
    if(!night && !reader)return;
    const canvas=reader && getComputedStyle(reader).getPropertyValue('--bg').trim();
    // Read computed styles before writing so nested tables, legacy bgcolor
    // attributes and sender stylesheets all resolve against the original.
    const changes=[];
    images=new WeakSet();
    const branded=new WeakSet();
    const blue=([r,g,b,a=1])=>a>0 && b-r>16 && b>g && g>=r;
    const ink=night?'#ededed':'#242424';
    for(const node of doc.querySelectorAll('html,body,body *')){
      const style=doc.defaultView.getComputedStyle(node);
      const bg=style.backgroundColor.match(/[\d.]+/g)?.map(Number);
      const fg=style.color.match(/[\d.]+/g)?.map(Number);
      if(!bg || !fg)continue;
      const opaque=(bg[3]??1)>0.4;
      const light=opaque && Math.min(...bg.slice(0,3))>=180;
      // Blend neutral layout tables into the opened reader in either theme.
      const neutral=opaque && Math.max(...bg.slice(0,3))-Math.min(...bg.slice(0,3))<=12;
      const layout=node.matches('html,body,table,tbody,tr,td,th,center,div,section,article,main');
      const paper=canvas && layout && neutral && (light || (night && Math.max(...bg.slice(0,3))<=80));
      if(canvas && node.matches('html,body'))changes.push([node,'padding','0'],[node,'margin','0']);
      if(paper)changes.push([node,'background-color',canvas]);
      // Preserve sender text and logos on colored backgrounds that stay intact,
      // including pale panels and their transparent descendants.
      const preserveColor=night ? (light ? canvas && !neutral : Math.max(...bg.slice(0,3))>80) : !paper;
      if(opaque ? preserveColor : branded.has(node.parentElement)){
        if(opaque)changes.push([node,'color',style.color]);
        branded.add(node);
        continue;
      }
      // Neutralize blue text and linked button outlines only on the reader canvas.
      if(reader && blue(fg))changes.push([node,'color',ink]);
      if(reader && node.matches('a')){
        for(const edge of ['top','right','bottom','left']){
          const prop='border-'+edge+'-color';
          if(style.getPropertyValue('border-'+edge+'-style')!=='none' &&
             blue(style.getPropertyValue(prop).match(/[\d.]+/g)?.map(Number) || [])){
            changes.push([node,prop,night?'#555':'#aaa']);
          }
        }
      }
      if(!night)continue;
      // Drop decorative frames without moving the content or hiding
      // one-sided dividers, linked buttons and keyboard focus indicators.
      const container=node.matches('div,section,article,main,header,footer,center,table,td,th,img');
      if(container){
        if(style.borderTopStyle!=='none' && style.borderRightStyle!=='none' &&
           style.borderBottomStyle!=='none' && style.borderLeftStyle!=='none')
          changes.push([node,'border-color','transparent']);
        if(style.boxShadow!=='none')changes.push([node,'box-shadow','none']);
        if(style.outlineStyle!=='none' && !node.matches(':focus'))changes.push([node,'outline','none']);
      }
      if(light && !paper && !(canvas && !neutral)){
        // Match white panels and layout tables to the message canvas. Keep pale badges distinct.
        const wrapper=node.matches('table,tbody,tr,td,th,center') && node.childElementCount;
        changes.push([node,'background-color',wrapper || Math.min(...bg.slice(0,3))>=247?'#191919':'#2b2b2b']);
      }
      if((fg[3]??1)>0 && fg[0]*.213+fg[1]*.715+fg[2]*.072<128)
        changes.push([node,'color',!reader && node.closest('a')?'#91bdff':ink]);
      if(node.localName==='img')images.add(node);
    }
    for(const change of changes)set(...change);
    for(const image of doc.images)if(image.naturalWidth)adaptImage(image);
  }
  doc.addEventListener('load',event=>{
    if(event.target.localName==='img')adaptImage(event.target);
  },true);
  apply();
  window.addEventListener('synchronous-theme',apply);
  doc.defaultView.addEventListener('pagehide',()=>window.removeEventListener('synchronous-theme',apply),{once:true});
}

function mailImageURL(value){
  return (value || '').trim().replace(/^(?:http:)?\/\//i,'https://').replace(/^cid:/i,'cid:');
}
function emailBody(message,text,account,reader=false) {
  if (!message.html) return element('p',text,'mail-text');
  const template=document.createElement('template');
  template.innerHTML=message.body;
  const tags=new Set('style div p span a img table thead tbody tfoot tr td th col colgroup center h1 h2 h3 h4 h5 h6 br hr ul ol li b strong i em u s small blockquote pre code font sub sup section header footer article main'.split(' '));
  const attrs=new Set('style class id dir lang width height align valign bgcolor border cellpadding cellspacing colspan rowspan color face size alt title'.split(' '));
  const sources=[];
  for(const node of template.content.querySelectorAll('*')){
    if(node.namespaceURI!=='http://www.w3.org/1999/xhtml' || !tags.has(node.localName)){
      node.remove();continue;
    }
    const source=mailImageURL(node.getAttribute('src'));
    const background=reader && mailImageURL(node.getAttribute('background'));
    const alternatives=reader && node.localName==='img' ? [
      node.getAttribute('data-src'),node.getAttribute('data-original'),
      ...(node.getAttribute('srcset') || '').split(/,\s+/).map(entry=>entry.trim().split(/\s+/)[0])
    ].map(mailImageURL).filter(url=>/^(https:\/\/|cid:)/i.test(url)) : [];
    for(const attr of [...node.attributes]){
      if(attrs.has(attr.name))continue;
      if(node.localName==='a' && attr.name==='href' && /^https?:\/\//i.test(attr.value))continue;
      node.removeAttribute(attr.name);
    }
    if(node.localName==='a'){node.target='_blank';node.rel='noopener noreferrer';}
    if(background && /^(https:\/\/|cid:)/i.test(background) && node.matches('table,td,th,div,section,center')){
      node.dataset.mailBackground=String(sources.push(background)-1);
    }
    if(node.localName==='img'){
      if(node.width===1 || node.height===1){node.remove();continue;}
      if (/^data:image\/(png|jpeg|gif|webp|avif);base64,/i.test(source)) node.src=source;
      else {
        if(/^(https:\/\/|cid:)/i.test(source))alternatives.unshift(source);
        if(alternatives.length)node.dataset.image=String(sources.push([...new Set(alternatives)].slice(0,4))-1);
        else if(!node.alt.trim())node.remove();
      }
    }
  }
  const pending=new Map();
  function resolveImage(source){
    if(!pending.has(source))pending.set(source,mailImageSource(source,message,account).catch(()=>null));
    return pending.get(source);
  }
  // Only start remote loads after the user opens a message. Start the first
  // banner before the sandbox loads, then share the request with its renderer.
  if(reader){
    for(const node of template.content.querySelectorAll('[data-mail-background],[style]')){
      const match=node.style.backgroundImage.match(/^url\("(.+)"\)$/);
      const source=match?mailImageURL(match[1]):sources[node.dataset.mailBackground];
      if(source && /^(https:\/\/|cid:)/i.test(source))void resolveImage(source);
      if(pending.size>=2)break;
    }
  }
  const frame=element('iframe','','mail-html-body');
  frame.style.visibility='hidden';
  frame.title=message.subject || 'Email body';
  // Parent can measure and style the document. Scripts, forms and network
  // requests inside the email remain disabled.
  frame.setAttribute('sandbox','allow-same-origin allow-popups');
  frame.referrerPolicy='no-referrer';
  frame.addEventListener('load',()=>{
    const doc=frame.contentDocument;
    if (!doc?.body || !frame.isConnected) return;
    const resize=new ResizeObserver(()=>{
      frame.style.height=Math.ceil(doc.body.getBoundingClientRect().height)+'px';
    });
    resize.observe(doc.body);
    frame.contentWindow.addEventListener('pagehide',()=>resize.disconnect(),{once:true});
    try { styleMailDocument(doc,frame.closest('.comm-connected-mail .comm-mail-surface.drill>.comm-reader')); }
    finally { frame.style.visibility='visible'; }
    // Some templates set the logo cell's font size to zero, hiding native alt text.
    function showAlt(image){
      if(!image.alt.trim()){image.remove();return;}
      const label=doc.createElement('span');
      label.textContent=image.alt;
      label.style.cssText='display:block;text-align:center;font:600 16px/1.4 sans-serif;color:inherit';
      image.replaceWith(label);
    }
    for(const image of doc.querySelectorAll('img:not([data-image])')){
      if(image.complete && !image.naturalWidth)showAlt(image);
      else image.onerror=()=>showAlt(image);
    }
    const jobs=[];
    const backgrounds=[];
    for(const image of doc.querySelectorAll('img[data-image]')){
      jobs.push(async()=>{
        for(const source of sources[image.dataset.image]){
          try{
            const url=await resolveImage(source);
            if(!url)continue;
            image.src=url;
            await image.decode();
            return;
          }catch{ /* Try the next sender-provided size. */ }
        }
        showAlt(image);
      });
    }
    // Remote backgrounds must use the same proxy as inline images. The
    // sandbox continues to block direct requests to sender domains.
    if(reader){
      for(const node of doc.querySelectorAll('body,body *')){
        const css=doc.defaultView.getComputedStyle(node).backgroundImage;
        const match=css.match(/^url\("(.+)"\)$/);
        const source=match?mailImageURL(match[1]):sources[node.dataset.mailBackground];
        if(!source || !/^(https:\/\/|cid:)/i.test(source))continue;
        backgrounds.push(async()=>{
          try{
            const url=await resolveImage(source);
            if(url)node.style.setProperty('background-image','url("'+url+'")','important');
          }catch{ /* Retain the template's fallback color. */ }
        });
      }
    }
    async function fillImages(queue){
      while(frame.isConnected && queue.length)await queue.shift()();
    }
    for(let i=0;i<2;i++)void fillImages(backgrounds);
    for(let i=0;i<4;i++)void fillImages(jobs);
  },{once:true});
  frame.srcdoc=`<!doctype html><meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"><style>html,body{scrollbar-width:none!important}html{background:white;color:#222}body{display:flow-root;margin:0;overflow-wrap:anywhere}img,table{max-width:100%!important}img{height:auto}a{color:#508fea}</style><body>`+template.innerHTML;
  return frame;
}
function mailAddressHeader(message,account,item) {
  const details=message.details || {};
  const from=details.from || message.from;
  const to=details.to || message.to;
  const profile=workspaceStorage.getItem(displayNameKey) || window.briqIdentity?.name;
  const owner=window.briqIdentity?.email || window.betaAccount?.email || account.email;
  function names(value,fallback) {
    if (!value) return fallback || 'Undisclosed recipients';
    try {
      const entries=PostalMimeLibrary.addressParser(value,{flatten:true});
      return entries.map(({name,address})=>{
        if (profile && address && address.toLowerCase()===owner?.toLowerCase()) return profile.trim();
        if (name && !name.includes('@')) return name;
        return fallback || address || value;
      }).join(', ') || value;
    } catch {return value;}
  }
  const header=element('div','','mail-address-header');
  const line=element('div','','mail-address-line');
  const sender=element('strong',mailSenderLabel(item,message));
  const {trigger,panel}=libraryPopup('Message details','chevronDown','start');
  trigger.className='mail-address-trigger';
  trigger.prepend(element('span',names(to)));
  panel.classList.add('mail-address-panel');
  panel.addEventListener('beforetoggle',event=>{
    if (event.newState!=='open') return;
    const width=Math.min(440,window.innerWidth-16);
    const rect=trigger.getBoundingClientRect();
    panel.style.width=width+'px';
    panel.style.left=Math.max(8,Math.min(rect.left,window.innerWidth-width-8))+'px';
  });
  const rows=element('dl');
  function row(label,value) {
    if (!value) return;
    const field=element('dd');
    field.append(value);
    rows.append(element('dt',label+':'),field);
  }
  function link(text,url) {
    const anchor=element('a',text);
    anchor.href=url;
    anchor.target='_blank';
    anchor.rel='noopener noreferrer';
    return anchor;
  }
  row('From',from);
  row('Reply-to',details.replyTo);
  row('To',to || 'Undisclosed recipients');
  row('Cc',details.cc);
  row('Bcc',details.bcc);
  if (message.date && Number.isFinite(Date.parse(message.date))) {
    row('Date',new Date(message.date).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'}));
  }
  row('Subject',message.subject);
  row('Mailed-by',details.mailedBy);
  row('Signed-by',details.signedBy);
  if (/^(https:\/\/|mailto:)/i.test(details.unsubscribe || '')) {
    row('Unsubscribe',link('Unsubscribe from this sender',details.unsubscribe));
  }
  const security=element('span',details.tlsReported?'TLS reported in headers · ':'Encryption details unavailable · ');
  security.append(link('Learn more','https://support.google.com/mail/answer/7039474'));
  row('Security',security);
  panel.append(rows);
  line.append(sender,element('span','·'),trigger);
  header.append(line,panel);
  return header;
}
async function saveMailAttachment(file) {
  const ext=file.name.split('.').pop().toLowerCase();
  const type=ext==='pdf'?'PDF':Object.hasOwn(officeExtensions,ext)?officeExtensions[ext]:null;
  if(type){
    if(type==='PDF' && !(await file.slice(0,1024).text()).includes('%PDF-'))throw Error('Invalid PDF.');
    const record=create(type,file.name.replace(/\.[^.]+$/,'') || file.name);
    if(type==='PDF')record.content={annotations:[]};
    await commitOfficeBlob({...record,officeExtension:ext,parent:null},undefined,file,{background:true});
  }else{
    // Space notes can carry the original bytes of formats without an editor.
    const note=create('Note',file.name,'Saved from Mail');
    note.parent=null;
    note.mailAttachmentKey=crypto.randomUUID();
    note.mailAttachmentName=file.name;
    await writeOfficeRevision(note.mailAttachmentKey,file);
    if(!save([...files,note],{background:true})){
      await removeUnusedOfficeBlob(note.mailAttachmentKey);
      throw Error('Could not save the attachment.');
    }
  }
  if(window.betaAccount)await betaFlush();
}

async function mailAttachmentPreview(item,target,full=false) {
  const file=await item.load();
  if(!target.isConnected)return;
  if(item.kind==='picture'){
    const image=element('img');
    image.alt=file.name;
    const url=URL.createObjectURL(file);
    try{
      image.src=url;
      await image.decode();
      target.replaceChildren(image);
    }finally{URL.revokeObjectURL(url)}
    return;
  }
  if(item.kind==='text'){
    target.replaceChildren(element('pre',await file.slice(0,full?file.size:2048).text()));
    return;
  }
  if(item.kind==='office' && !full){
    const archive=await readOfficeArchive(file);
    const thumb=await archive.read('docProps/thumbnail.jpeg',1000000) || await archive.read('Thumbnails/thumbnail.png',1000000);
    if(thumb)return mailAttachmentPreview({kind:'picture',load:()=>thumb},target);
    const path=['word/document.xml','ppt/slides/slide1.xml','xl/sharedStrings.xml','content.xml'].find(p=>archive.names.includes(p));
    const xml=path && await archive.read(path,2000000);
    if(!xml)return;
    const doc=new DOMParser().parseFromString(await xml.text(),'application/xml');
    const text=Array.from(doc.getElementsByTagNameNS('*','t')).slice(0,80).map(n=>n.textContent).join(' ');
    if(text)target.replaceChildren(element('pre',text));
    return;
  }
  const pdf=item.kind==='office'?await officePreviewPdf(file,item.ext,AbortSignal.timeout(60000)):file;
  const engine=await pdfEngine();
  const task=engine.getDocument({data:await pdf.arrayBuffer(),isEvalSupported:false});
  try{
    const doc=await task.promise;
    if(!target.isConnected)return;
    const n=Math.min(full?item.page:1,doc.numPages);
    const page=await doc.getPage(n);
    const size=page.getViewport({scale:1});
    const viewport=page.getViewport({scale:Math.min((full?1560:480)/size.width,3200/size.height)});
    const canvas=element('canvas');
    canvas.width=viewport.width;canvas.height=viewport.height;
    await page.render({canvasContext:canvas.getContext('2d'),viewport}).promise;
    target.replaceChildren(canvas);
    if(full && doc.numPages>1){
      const pages=element('div','','mail-file-pages');
      for(const step of [-1,1]){
        const control=button(step===1?'Next page':'Previous page',()=>{
          item.page=n+step;
          pages.remove();
          mailAttachmentPreview({...item,kind:'pdf',load:()=>pdf},target,true).catch(()=>{target.textContent='Page unavailable.'});
        });
        control.disabled=n+step<1 || n+step>doc.numPages;
        pages.append(control);
        if(step<0)pages.append(element('span',n+' / '+doc.numPages));
      }
      target.append(pages);
    }
  }finally{await task.destroy()}
}

function mailAttachmentCards(message,account) {
  const parts=(message.attachments || []).filter(p=>!(p.cid && message.html && message.body.includes('cid:'+p.cid)));
  return attachmentCards(parts,async part=>{
    const params=new URLSearchParams({message:message.id,...(part.id?{id:part.id}:{part:part.part})});
    if(account.connectionId)params.set('connection',account.connectionId);
    const response=await fetch(cloudEndpoint(account.provider,'attachment?'+params),{cache:'no-store'});
    if(!response.ok)throw Error((await response.json().catch(()=>null))?.error || 'Download failed.');
    return response.blob();
  });
}

function attachmentCards(parts,loadBlob) {
  if(!parts.length)return;
  const section=element('section','','mail-files');
  const head=element('div','','mail-files-head');
  const grid=element('div','','mail-files-grid');
  const status=element('div','','mail-files-status');
  status.setAttribute('role','status');
  section.append(head,grid,status);
  const items=parts.map(part=>{
    const name=(part.name || 'Attachment').replace(/[\\/\x00-\x1f]/g,'_').replace(/^\.+$/,'Attachment');
    const ext=name.split('.').pop().toLowerCase();
    const kind=/^(png|jpe?g|webp|gif|avif|bmp)$/i.test(ext) || /^image\/(png|jpeg|webp|gif|avif|bmp)$/i.test(part.type)?'picture':
      ext==='pdf'||part.type==='application/pdf'?'pdf':Object.hasOwn(officeExtensions,ext)?'office':/^(txt|md|csv)$/.test(ext)?'text':'file';
    let pending;
    async function fetchFile(){
      return new File([await loadBlob(part)],name,{type:part.type || 'application/octet-stream'});
    }
    return {name,ext,kind,type:part.type,page:1,size:part.size,load:()=>pending??=fetchFile().catch(error=>{pending=null;throw error})};
  });
  function action(label,glyph,run,show=false,output=status){
    const control=button('',async()=>{
      control.disabled=true;
      output.textContent='';
      try{await run()}catch(error){output.textContent=error.message}finally{control.disabled=false}
    },'mail-file-action');
    control.title=label;
    control.setAttribute('aria-label',label);
    control.append(glyph==='folder'?creationIcon('folder'):outlineIcon(glyph));
    if(show)control.append(label);
    return control;
  }
  async function download(item){
    downloadFile(item.name,'application/octet-stream',await item.load());
  }
  async function saveItems(selection,output=status){
    for(const item of selection){
      if(!item.saving)item.saving=item.load().then(saveMailAttachment).catch(error=>{item.saving=null;throw error});
      await item.saving;
    }
    output.textContent='Saved to Space';
  }
  async function downloadAll(){
    const entries=Object.create(null);
    let total=0;
    for(const item of items){
      const file=await item.load();
      total+=file.size;
      if(total>100*1024*1024)throw Error('Download files individually above 100 MB.');
      let name=item.name;
      for(let n=2;Object.hasOwn(entries,name);n++)name=n+'-'+item.name;
      entries[name]=new Uint8Array(await file.arrayBuffer());
    }
    downloadFile('Attachments.zip','application/zip',writeStoredZip(entries,'application/zip'));
  }
  function openPreview(index){
    const dialog=element('dialog','','mail-file-viewer');
    dialog.setAttribute('aria-label','Attachment preview');
    document.body.append(dialog);
    function render(next){
      index=(next+items.length)%items.length;
      const item=items[index];
      const bar=element('div','','mail-files-head');
      const notice=element('div','','mail-files-status');
      notice.setAttribute('role','status');
      const target=element('div','Loading preview…','mail-file-stage');
      bar.append(element('strong',item.name),element('span',(index+1)+' / '+items.length),
        action('Download','export',()=>download(item),false,notice),
        action('Save to Space','folder',()=>saveItems([item],notice),false,notice),
        action('Close preview','close',()=>dialog.close(),false,notice));
      dialog.replaceChildren(bar,notice,target);
      if(items.length>1)dialog.append(action('Previous attachment','back',()=>render(index-1)),action('Next attachment','arrowLine',()=>render(index+1)));
      target.tabIndex=0;
      target.focus();
      if(item.kind==='file')target.textContent='Download this file to open it.';
      else mailAttachmentPreview(item,target,true).catch(()=>{target.textContent='Preview unavailable. Download the original to open it.'});
    }
    dialog.onkeydown=e=>{
      if(e.key==='ArrowLeft'||e.key==='ArrowRight'){e.preventDefault();render(index+(e.key==='ArrowRight'?1:-1))}
    };
    dialog.onclose=()=>dialog.remove();
    dialog.showModal();
    render(index);
  }
  head.append(element('strong',items.length+(items.length===1?' attachment':' attachments')));
  head.append(items.length>1 ? action('Download all','export',downloadAll,true) : action('Download','export',()=>download(items[0]),true));
  head.append(action(items.length>1?'Save all':'Save','folder',()=>saveItems(items),true));
  items.forEach((item,index)=>{
    const card=scoutAttachmentViews.fileCard(item,{open:()=>openPreview(index),tools:true});
    card.classList.add('mail-file-card');
    card.querySelector('.scout-file-open').classList.add('mail-file-open');
    const tools=element('div','','mail-file-tools');
    const more=libraryPopup('More actions for '+item.name,'more');
    more.panel.append(button('Preview',()=>openPreview(index)),button('Copy filename',async()=>{
      try{await navigator.clipboard.writeText(item.name)}catch{status.textContent='Could not copy filename.'}
    }));
    more.panel.addEventListener('click',()=>more.panel.hidePopover());
    tools.append(action('Download '+item.name,'export',()=>download(item)),action('Save '+item.name+' to Space','folder',()=>saveItems([item])),more.trigger,more.panel);
    card.append(tools);
    grid.append(card);
  });
  return section;
}

function mailThreadFiles(n){
  const badge=element('span',String(n),'mail-thread-files');
  badge.prepend(outlineIcon('paperclip'));
  badge.title=n===1?'1 attachment':n+' attachments';
  return badge;
}

function mailThreadDate(item){
  const date=new Date(item.date);
  const stamp=element('time',Number.isFinite(+date)?date.toLocaleDateString(undefined,{month:'short',day:'numeric'}):'');
  if(Number.isFinite(+date))stamp.title=date.toLocaleString();
  return stamp;
}

function mailThreadAvatar(item,contacts){
  const avatar=mailProfile(item.from,mailSenderLabel(item),contacts);
  avatar.classList.add('mail-thread-avatar');
  return avatar;
}

function mailThreadSummary(item,contacts){
  const summary=element('summary');
  const arrow=outlineIcon('chevronDown');
  arrow.classList.add('mail-thread-arrow');
  const name=element('strong',mailSenderLabel(item),'mail-thread-name');
  const snippet=element('span',item.preview || '','mail-thread-preview');
  const stamp=mailThreadDate(item);
  const avatar=mailThreadAvatar(item,contacts);
  const info=element('span','','mail-thread-info');
  info.append(name,snippet);
  summary.append(avatar,info);
  const n=item.attachments?.filter(a=>!a.cid).length;
  if(n)summary.append(mailThreadFiles(n));
  summary.append(stamp,arrow);
  return summary;
}

function showMailThread(history,thread,message,account,refresh,options,extra){
  const relatives=thread.items.filter(m=>m.id!==message.id).sort((a,b)=>Date.parse(a.date)-Date.parse(b.date));
  if(!relatives.length)return;
  const count=element('span','','mail-thread-count');
  options.heading?.append(count);
  const entries=()=>Array.from(history.children).filter(row=>row.tagName==='DETAILS');
  const current=element('div','','mail-thread-current');
  if(options.toolbar){
    current.append(mailThreadAvatar(message,options.contacts),mailAddressHeader(message,account,message),mailThreadDate(message));
    history.after(current);
  }
  const expand=button('Expand all',()=>{
    for(const row of entries())row.open=true;
    pump();
  });
  const collapse=button('Collapse all',()=>{
    for(const row of entries())row.open=false;
  });
  extra.panel.prepend(expand,collapse);
  function updateCount(){
    const n=entries().length;
    if(!n){
      count.remove();current.remove();expand.remove();collapse.remove();
      return;
    }
    count.textContent=(n+1)+(thread.partial?'+':'')+' messages';
  }
  // Limit simultaneous body requests when expanding a long conversation.
  let loading=0;
  function pump(){
    if(history.hidden)return;
    for(const row of history.querySelectorAll(':scope > details[open]')){
      if(loading>=3)return;
      const load=loaders.get(row);
      if(!load)continue;
      loaders.delete(row);
      loading++;
      load().finally(()=>{loading--;if(history.isConnected)pump()});
    }
  }
  const loaders=new Map();
  for(const relative of relatives){
    const detail=element('details');
    const title=mailThreadSummary(relative,options.contacts);
    const content=element('section','','mail-detail');
    detail.append(title,content);
    loaders.set(detail,()=>readCloudMail(account.provider,relative,refresh,content,{
      ...options,toolbar:null,heading:null,child:true,threadTitle:title,onThreadDelete:updateCount
    }));
    detail.addEventListener('toggle',pump);
    history.append(detail);
  }
  if(thread.partial)history.append(element('small','Showing up to 100 messages. Open the original for the full conversation.'));
  updateCount();
}

async function readCloudMail(key,item,refresh,inlineBody,options={}) {
  const {dialog,body}=inlineBody?{dialog:null,body:inlineBody}:mailDialog(item.subject);
  const status=element('p');status.setAttribute('role','status');body.append(status);
  body.setAttribute('aria-busy','true');
  try {
    const account={provider:key,connectionId:options.connectionId,email:item.accountEmail};
    const message=await mailBodyRead(account,item.id,!!item.draftId);
    if (typeof item.starred==='boolean') message.starred=item.starred;
    if (typeof item.unread==='boolean') message.unread=item.unread;
    if (!body.isConnected || (dialog && !dialog.open)) return;
    if (typeof message.id!=='string' || typeof message.from!=='string') throw Error('The provider returned an incomplete message.');
    if(options.toolbar && !mailProfileEmail(item.from) && mailProfileEmail(message.from)){
      options.toolbar.querySelector(':scope > .mail-profile')?.replaceWith(
        mailProfile(message.from,mailSenderLabel(message),options.contacts));
    }
    if (options.heading) options.heading.textContent=message.subject || 'No subject';
    const text=plainMail(message);
    body.replaceChildren(mailAddressHeader(message,account,item),emailBody(message,text,account,!!options.toolbar || !!options.child),status);
    status.textContent='';
    if (!options.child && message.threadId && !item.draftId) {
      const history=element('section','','mail-thread-history');
      body.prepend(history);
      const threadQuery=new URLSearchParams({id:message.threadId});
      if (options.connectionId) threadQuery.set('connection', options.connectionId);
      accountRequest(key,'thread?'+threadQuery).then(thread=>{
        if (!history.isConnected) return;
        showMailThread(history,thread,message,account,refresh,options,extra);
      }).catch(()=>{if(history.isConnected)history.append(element('small','Earlier messages could not be loaded.'));});
    }
    const cards=mailAttachmentCards(message,account);
    if(cards)body.append(cards);
    const actions=element('div','','actions mail-message-actions');
    const extra=libraryPopup('More message actions','more');
    const subject=message.subject || item.subject || 'Email';
    const task=button('Add to tasks',()=>sourceTaskDialog({kind:'mail',provider:key,id:item.id,name:subject}));
    if (item.draftId) {
      const send=button('Send saved draft',async()=>{
        if (!await workspaceConfirm('Send this saved draft to '+(message.to || 'its recipients')+'?', 'Send')) return;
        send.disabled=true;
        try {await accountRequest(key,'send',{id:item.draftId,connectionId:options.connectionId});dialog?.close();refresh();}
        catch(error) {status.textContent=error.message+' Check Sent and Drafts before trying again.';}
      });
      actions.append(send,button('Use as new draft',()=>composeCloudMail(key,{to:message.to,subject:message.subject,body:text},refresh,null,options.connectionId)));
    } else {
      const replyTo=message.from.match(/<([^<>]+)>\s*$/)?.[1] || message.from;
      const reply=element('section','','mail-inline-reply');
      // Keep each draft mounted so switching actions preserves recipients, files and formatting.
      function inlineAction(label,initial){
        const sheet=element('section','','mail-inline-compose');
        sheet.hidden=true;
        sheet.setAttribute('aria-label',label);
        reply.append(sheet);
        let pending;
        const action=button(label,async()=>{
          for(const sibling of reply.children)sibling.hidden=sibling!==sheet;
          if(!sheet.querySelector('form') && !pending){
            pending=composeCloudMail(key,initial,refresh,sheet,options.connectionId)
              .finally(()=>{pending=null;});
          }
          await pending;
          if(sheet.hidden || !sheet.isConnected)return;
          const target=sheet.querySelector(initial.replyTo?'.compose-editor':'input[aria-label="To"]');
          target?.focus({preventScroll:true});
          sheet.scrollIntoView({block:'start'});
        });
        return action;
      }
      const trigger=inlineAction('Reply',{to:replyTo,subject:/^re:/i.test(subject)?subject:'Re: '+subject,replyTo:item.id});
      const forward=inlineAction('Forward',{
        subject:/^fwd:/i.test(subject)?subject:'Fwd: '+subject,
        body:'\n\n---------- Forwarded message ----------\nFrom: '+message.from+'\nSubject: '+message.subject+'\nTo: '+message.to+'\n\n'+text
      });
      trigger.prepend(outlineIcon('reply'));
      forward.prepend(outlineIcon('forward'));
      actions.append(trigger,forward);
      if(cards && options.toolbar){
        const bottom=element('div','','actions mail-message-actions mail-file-replies');
        for(const [label,glyph,source] of [['Reply','reply',trigger],['Forward','forward',forward]]){
          const control=button(label,()=>source.click());
          control.prepend(outlineIcon(glyph));
          bottom.append(control);
        }
        const more=element('button');
        more.type='button';
        more.className='mail-reader-more';
        more.setAttribute('aria-label','More message actions');
        more.append(outlineIcon('more'));
        more.popoverTargetElement=extra.panel;
        bottom.append(more);
        body.append(bottom);
      }
      body.append(reply);
    }
    function showReadState(unread) {
      message.unread=unread;
      item.unread=unread;
      mark.textContent=unread?'Mark as read':'Mark as unread';
      options.onReadState?.(item.id,unread);
    }
    async function changeReadState(unread,automatic=false) {
      const previous=message.unread;
      mark.disabled=true;
      showReadState(unread);
      try {
        await accountRequest(key,'mark',{id:item.id,unread,connectionId:options.connectionId});
        if (!automatic && body.isConnected) {
          dialog?.close();
          if (options.toolbar) options.toolbar.querySelector('.comm-back').click();
          else if (!options.child) refresh();
        }
      } catch(error) {
        showReadState(previous);
        if (!automatic) status.textContent=error.message;
      } finally {
        mark.disabled=false;
      }
    }
    const mark=button(message.unread?'Mark as read':'Mark as unread',()=>changeReadState(!message.unread));
    if (!options.preview && message.unread && !item.draftId && options.onReadState && options.folder!=='drafts') {
      void changeReadState(false,true);
    }
    extra.panel.addEventListener('click',()=>extra.panel.hidePopover());
    extra.trigger.classList.add('mail-reader-more');
    actions.append(extra.trigger,extra.panel);
    if (!item.draftId) {
      const mailbox=options.account || account;
      const pin=button('',()=>{
        const pinned=!pinnedMail(mailbox).some(entry=>entry.id===item.id);
        setMailPin(mailbox,{...message,...item,subject,starred:message.starred},pinned);
        pin.textContent=pinned?'Unpin':'Pin';
        if(!options.child)options.onPin?.(pinned);
      });
      pin.textContent=pinnedMail(mailbox).some(entry=>entry.id===item.id)?'Unpin':'Pin';
      extra.panel.append(pin);
      const star=button(message.starred?'Unstar':'Star',async()=>{
        star.disabled=true;
        try {await setMailStar(mailbox,item.id,!message.starred);message.starred=!message.starred;star.textContent=message.starred?'Unstar':'Star';if(!options.child) options.onStar?.(message.starred);}
        catch(error){status.textContent=error.message;} finally {star.disabled=false;}
      });
      star.classList.add('mail-star');
      extra.panel.append(star);
      if (options.folder==='inbox' && options.onArchive && !options.child) {
        const archive=button('Archive',async()=>{
          archive.disabled=true;
          try {const moved=await accountRequest(key,'archive',{id:item.id,undo:false,connectionId:options.connectionId});
            options.onArchive(()=>accountRequest(key,'archive',{id:moved.id,undo:true,connectionId:options.connectionId}));}
          catch(error){status.textContent=error.message;archive.disabled=false;}
        });
        extra.panel.append(archive);
      }
      const addTag=mailTagEditor(mailbox,item.id,body.querySelector('.mail-address-header'));
      const snooze=button('Snooze',()=>{
        const apply=until=>{
          setMailSnooze(mailbox,item.id,until);
          if(!options.child)options.onSnooze?.(until);
        };
        if(mailSnoozes(mailbox)[item.id]>Date.now())apply(0);
        else snoozeMail(apply);
      });
      extra.panel.addEventListener('beforetoggle',()=>{
        snooze.textContent=mailSnoozes(mailbox)[item.id]>Date.now()?'Unsnooze':'Snooze';
      });
      extra.panel.append(button('Create event',()=>calendarNewEvent(new Date(),null,false,subject)),task);
      if(!['trash','spam'].includes(options.folder))extra.panel.append(snooze);
      if(options.toolbar){
        const tag=button('Add tag',addTag,'mail-reader-tag');
        tag.prepend(outlineIcon('tag'));
        actions.prepend(tag);
      }
      extra.panel.append(button('Add tag',addTag));
      if(options.folder!=='trash'){
        const remove=button('Delete',async()=>{
          remove.disabled=true;
          try{
            await trashMail(mailbox,item.id);
            if(options.child){body.closest('details')?.remove();options.onThreadDelete?.();}
            else if(options.onDelete)options.onDelete();
            else {dialog?.close();refresh();}
          }catch(error){status.textContent=error.message;remove.disabled=false;}
        });
        extra.panel.append(remove);
      }
    }else extra.panel.append(task);
    extra.panel.append(mark);
    const link=providerLink(message.web,'Open original');if(link)extra.panel.append(link);
    if (options.toolbar) {
      if (!item.draftId) {
        for (const action of actions.querySelectorAll(':scope > button:not(.mail-reader-more)')) {
          const label=action.textContent;
          action.title=label;
          action.setAttribute('aria-label',label);
          action.lastChild.replaceWith(element('span',label,'mail-action-label'));
        }
        options.toolbar.append(body.querySelector(':scope > .mail-address-header'));
      }
      options.toolbar.append(actions);
    }
    else if(options.threadTitle){
      const title=options.threadTitle;
      const address=body.querySelector(':scope > .mail-address-header');
      title.querySelector('.mail-thread-name').after(address);
      const n=cards?.querySelectorAll('.mail-file-card').length;
      title.querySelector('.mail-thread-files')?.remove();
      if(n)title.querySelector('time').before(mailThreadFiles(n));
    }
    if(!options.toolbar)body.insertBefore(actions,body.querySelector(':scope > .mail-inline-reply'));
    options.onLoaded?.({text,subject,from:message.from});
    if(options.preview)return {text,subject,from:message.from};
  } catch(error) {
    if(error.status===429 && body.isConnected)options.onLimited?.();
    status.textContent=[401,403].includes(error.status) ? 'Check your mail connection in Accounts.' : 'This message is currently unavailable.';
    if (item.preview) status.before(element('p',item.preview,'mail-text'));
  }
  finally {body.removeAttribute('aria-busy');}
}
function composeFields(form,to,subject,message,initial,copies,persistRecovery,before=null) {
    for(const input of [to,subject]){input.placeholder=input.getAttribute('aria-label');input.parentNode.firstChild.remove();}
    const row=element('div','','compose-to');
    form.insertBefore(row,to.parentElement);row.append(to.parentElement);
    for(const name of ['Cc','Bcc']){
      const key=name.toLowerCase();
      const input=field(name,'input',initial[key] || '',form);
      copies[key]=input;input.type='email';input.multiple=true;input.placeholder=name;
      const label=input.parentElement;
      label.firstChild.remove();
      const wrapper=element('div','','compose-to compose-copy-row');
      form.insertBefore(wrapper,subject.parentElement);
      wrapper.hidden=!input.value;
      const show=button(name,()=>{wrapper.hidden=false;show.hidden=true;input.focus();});
      const remove=button('×',()=>{
        if(input.readOnly)return;
        input.value='';
        wrapper.hidden=true;
        show.hidden=false;
        show.focus();
        persistRecovery();
      });
      remove.setAttribute('aria-label','Remove '+name);
      wrapper.append(label,remove);
      show.hidden=!!input.value;
      row.append(show);
    }
    message.parentElement.hidden=true;
    const editor=composeRichText('Message',message.value,text=>{message.value=text;});
    form.insertBefore(editor.rich,before);
    form.insertBefore(editor.bar,before);
    return editor;
}

function composeRichText(label,text,onInput,{compact=false}={}) {
    const rich=element('div',text,'compose-editor');
    rich.contentEditable='true';
    rich.setAttribute('role','textbox');
    rich.setAttribute('aria-label',label);
    rich.setAttribute('aria-multiline','true');
    rich.onpaste=e=>{e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'));};
    rich.ondrop=e=>e.preventDefault();
    if(onInput)rich.oninput=()=>onInput(rich.innerText);
    const bar=element('div','','compose-format');bar.setAttribute('aria-label','Formatting');
    let selection;
    function remember(){
      const current=window.getSelection();
      if(current.rangeCount && rich.contains(current.anchorNode) && rich.contains(current.focusNode))selection=current.getRangeAt(0).cloneRange();
    }
    rich.onkeyup=rich.onmouseup=rich.onblur=remember;
    function format(command,value){
      rich.focus();
      if(selection && rich.contains(selection.commonAncestorContainer)){
        const current=window.getSelection();current.removeAllRanges();current.addRange(selection);
      }
      document.execCommand(command,false,value);remember();
    }
    function picker(label,options,apply){
      const select=element('select');select.title=label;select.setAttribute('aria-label',label);
      for(const [text,value] of options)select.add(new Option(text,value));
      select.onchange=()=>apply(select.value);
      if(compact){
        const wrapper=element('span','','compose-format-picker');
        wrapper.append(select,outlineIcon('chevronDown'));
        bar.append(wrapper);
      }else bar.append(select);
    }
    function tool(label,glyph,apply,container=bar){
      const control=button(glyph,apply);control.title=label;control.setAttribute('aria-label',label);
      control.onmousedown=e=>e.preventDefault();
      const icon={Bold:'bold',Italic:'italic',Underline:'underline','Numbered list':'numbered',
        'Bulleted list':'bullets','Decrease indent':'outdent','Increase indent':'indent',
        Strikethrough:'strike','Clear formatting':'clear',Undo:'undo'}[label];
      if(icon)control.replaceChildren(outlineIcon(icon));
      container.append(control);
    }
    picker('Font',[['Sans serif','sans-serif'],['Serif','serif'],['Monospace','monospace'],
      ...[...officeFontFamilies].sort().map(name=>[name,name])],v=>format('fontName',v));
    picker('Text size',[['16','3'],['10','1'],['13','2'],['18','4'],['24','5'],['32','6'],['48','7']],v=>format('fontSize',v));
    for(const [name,glyph] of [['Bold','B'],['Italic','𝘐'],['Underline','U̲']])tool(name,glyph,()=>format(name.toLowerCase()));
    const colors=element('div','','compose-colors');
    colors.popover='auto';
    colors.setAttribute('role','group');
    colors.setAttribute('aria-label','Text color palette');
    const colorButton=button('A',()=>{},'compose-color-trigger');
    colorButton.setAttribute('aria-label','Text color');
    colorButton.popoverTargetElement=colors;
    colors.addEventListener('beforetoggle',event=>{
      if(event.newState!=='open')return;
      const anchor=colorButton.getBoundingClientRect();
      const width=Math.min(356,innerWidth-16);
      colors.style.width=width+'px';
      colors.style.left=Math.max(8,Math.min(anchor.left,innerWidth-width-8))+'px';
      colors.style.bottom=Math.max(8,innerHeight-anchor.top+6)+'px';
      colors.style.maxHeight=Math.max(80,anchor.top-14)+'px';
    });
    const swatches=element('div','','compose-color-grid');
    function applyColor(value){
      colors.hidePopover();
      format('foreColor',value);
      colorButton.style.setProperty('--selected-color',value);
      for(const swatch of swatches.children)swatch.setAttribute('aria-pressed',String(swatch.dataset.color===value));
    }
    function swatch(value){
      const control=button('',()=>applyColor(value));
      control.dataset.color=value;
      control.title=value;
      control.setAttribute('aria-label','Text color '+value);
      control.setAttribute('aria-pressed','false');
      control.style.backgroundColor=value;
      swatches.append(control);
    }
    composePalette(swatch);
    const customLabel=element('label','Custom color');
    const custom=element('input');
    custom.type='color';
    custom.onchange=()=>applyColor(custom.value);
    customLabel.append(custom);
    colors.append(swatches,customLabel);
    bar.append(colorButton,colors);
    const alignments=[['left','justifyLeft'],['center','justifyCenter'],['right','justifyRight'],['justify','justifyFull']];
    const alignment=button('',()=>{
      remember();
      const current=alignments.findIndex(([,command])=>document.queryCommandState(command));
      const [icon,command]=alignments[(Math.max(current,0)+1)%alignments.length];
      format(command);
      alignment.replaceChildren(outlineIcon(icon));
    });
    alignment.title='Cycle text alignment';
    alignment.setAttribute('aria-label',alignment.title);
    alignment.onmousedown=event=>event.preventDefault();
    alignment.append(outlineIcon('left'));
    bar.append(alignment);
    let extra=bar;
    if(compact){
      tool('Bulleted list','☷',()=>format('insertUnorderedList'));
      const more=libraryPopup('More formatting','more');
      more.trigger.onmousedown=e=>e.preventDefault();
      more.panel.classList.add('compose-format-menu');
      bar.append(more.trigger,more.panel);
      extra=more.panel;
    }
    for(const [name,glyph,cmd,value] of [['Numbered list','≣¹','insertOrderedList'],['Bulleted list','☷','insertUnorderedList'],['Decrease indent','⇤','outdent'],['Increase indent','⇥','indent'],['Quote','❞','formatBlock','blockquote'],['Strikethrough','S̶','strikeThrough'],['Clear formatting','T̸','removeFormat'],['Undo','↶','undo']]){
      if(compact && name==='Bulleted list')continue;
      tool(name,glyph,()=>{
        if(compact)extra.hidePopover();
        format(cmd,value);
      },extra);
    }
    return {rich,bar,format,hasSelection:()=>selection && !selection.collapsed};
}

function composeSpacePicker(add,status,setBusy){
  const workspace=element('select');workspace.setAttribute('aria-label','Attach workspace file');
  workspace.add(new Option('Attach workspace file…',''));
  for(const f of files.filter(f=>!f.trash && !isContainer(f)))workspace.add(new Option(f.name+' · '+f.type,f.id));
  workspace.onchange=async()=>{
    const f=files.find(f=>f.id===workspace.value);workspace.value='';if(!f)return;
    workspace.disabled=true;setBusy(true);
    try {
      let blob,ext;
      if(f.officeBlob){blob=await savedOfficeBlob(f);ext=f.officeExtension;}
      else if(nativeExport[f.type]){const format=nativeExport[f.type];blob=format[3](f);ext=format[1];}
      else {const format=exportFormat(f);blob=new Blob([format[3]],{type:format[2]});ext=format[1];}
      await add([new File([blob],f.name.replace(/[/\\]/g,'_')+'.'+ext)]);
    } catch(e){status.textContent=e.message;} finally{workspace.disabled=false;setBusy(false);}
  };
  return workspace;
}

function composeTools(form,actions,editor,attach,workspace,signatureKey,more){
    const {format}=editor;
    const panel=element('div','','compose-tools-panel');
    panel.hidden=true;form.insertBefore(panel,actions);
    function showPanel(name,...children){
      const closing=!panel.hidden && panel.dataset.tool===name;
      panel.replaceChildren(...children);panel.dataset.tool=name;panel.hidden=closing;
      if(!closing) panel.querySelector('input,textarea,select,button')?.focus();
    }
    function actionIcon(label,icon,run){
      const control=button('',run);control.title=label;control.setAttribute('aria-label',label);
      control.append(outlineIcon(icon));actions.append(control);return control;
    }
    attach.hidden=true;
    if(workspace)workspace.hidden=true;
    actionIcon('Attach files','paperclip',()=>attach.click());
    actionIcon('Insert link','link',()=>{
      const url=element('input');url.type='url';url.placeholder='https://';url.setAttribute('aria-label','Link URL');
      const insert=button('Insert link',()=>{
        if(!/^https?:\/\//i.test(url.value) || !url.reportValidity()){url.focus();return;}
        panel.hidden=true;
        if(editor.hasSelection())format('createLink',url.value);
        else {const anchor=element('a',url.value);anchor.href=url.value;format('insertHTML',anchor.outerHTML);}
      });
      showPanel('link',url,insert);
    });
    if(workspace)actionIcon('Insert from Space','folder',()=>{workspace.hidden=false;showPanel('space',workspace);});
    if(signatureKey!=null)actionIcon('Insert signature','signaturePen',()=>{
      const input=element('textarea');input.placeholder='Signature';input.setAttribute('aria-label','Signature');
      input.value=workspaceStorage.getItem('mail-signature-'+signatureKey) || '';
      showPanel('signature',input,button('Insert signature',()=>{
        if(!input.value.trim())return;
        workspaceStorage.setItem('mail-signature-'+signatureKey,input.value);
        panel.hidden=true;format('insertText','\n'+input.value);
      }));
    });
    if(!more)return;
    if(form.closest('.draft-sheet')){
      const menu=element('div','','draft-options');
      menu.popover='auto';
      menu.append(...more);
      form.append(menu);
      const trigger=actionIcon('More options','more',()=>{
        panel.hidden=true;
        const rect=trigger.getBoundingClientRect();
        menu.style.left=Math.max(8,Math.min(rect.left,innerWidth-204))+'px';
        menu.style.bottom=(innerHeight-rect.top+5)+'px';
        menu.style.maxHeight=Math.max(80,rect.top-14)+'px';
      });
      trigger.popoverTargetElement=menu;
    }else actionIcon('More options','more',()=>showPanel('more',...more));
}

const composeAttachmentLimit='Choose up to eight files, 2 MiB total, with filenames under 201 characters.';
function validComposeAttachments(current,added) {
  return !added.some(f=>!f.name || f.name.length>200 || /[\x00-\x1f\x7f/\\]/.test(f.name)) &&
    current.length+added.length<=8 && [...current,...added].reduce((size,file)=>size+file.size,0)<=2*1024*1024;
}

async function composeCloudMail(key,initial,refresh,container=null,connectionId=null) {
  const accounts = await getMailAccounts();
  if (!accounts.some(account => account.connected && account.provider === key)) return openMailConnections();
  if (container && !container.isConnected) return;
  const body=container || mailDialog('New email').body;
  if (container) {
    connectionId ||= accounts.find(account=>account.connected && account.provider===key).connectionId;
    const title=element('h3',initial.replyTo?'Reply':'Forward');
    const close=button('×',()=>{container.hidden=true;});
    close.setAttribute('aria-label','Close '+title.textContent.toLowerCase());
    title.append(close);
    container.replaceChildren(title);
  }
  const recoveryId=initial.id || crypto.randomUUID();
  let uncertain=!!initial.uncertain;
  const form=element('form');body.append(form);
  const to=field('To','input',initial.to || '',form);to.type='email';to.multiple=true;
  const subject=field('Subject','input',initial.subject || '',form);
  const message=field('Message','textarea',initial.body || '',form);
  const attachments=[];
  let trackChanges=false;
  const attachmentsUI=element('div','','mail-attachments');
  const upload=element('input');upload.type='file';upload.multiple=true;upload.hidden=true;upload.setAttribute('aria-label','Attachment files');
  const attach=button('Attach files',()=>upload.click());
  const list=element('div');
  function drawAttachments() {
    list.replaceChildren(...attachments.map((file,index)=>scoutAttachmentViews.fileChip(file,()=>{
      attachments.splice(index,1);drawAttachments();persistRecovery();
    })));
  }
  function add(files) {
    if(!validComposeAttachments(attachments,files)) {
      status.textContent=composeAttachmentLimit;return;
    }
    attachments.push(...files);status.textContent='';drawAttachments();if(trackChanges)persistRecovery();
  }
  upload.onchange=()=>{add([...upload.files]);upload.value='';};
  const status=element('p');status.setAttribute('role','status');
  const workspace=composeSpacePicker(add,status,busy=>{save.disabled=send.disabled=busy;});
  attachmentsUI.append(attach,upload,workspace,list);form.append(attachmentsUI);
  const actions=element('div','','actions');
  const save=button('Save to drafts',()=>submit(false));
  const send=button('Send message',()=>submit(true),'primary');
  form.onsubmit=e=>e.preventDefault();
  actions.append(save,send);form.append(actions,status);
  let rich;
  const copies={};
  {
    body.classList.add('compose-sheet');
    const editor=composeFields(form,to,subject,message,initial,copies,persistRecovery,attachmentsUI);
    rich=editor.rich;
    // Preserve plain-text line breaks when the inline forward is delivered as HTML.
    if(container && initial.body)rich.innerText=initial.body;
    send.textContent='Send';
    const split=element('div','','compose-send-group');
    const menu=element('div','','compose-send-menu');menu.hidden=true;
    const toggle=button('',()=>{menu.hidden=!menu.hidden;toggle.setAttribute('aria-expanded',String(!menu.hidden));});toggle.append(outlineIcon('chevronDown'));toggle.setAttribute('aria-label','Send options');toggle.setAttribute('aria-expanded','false');
    let day=new Date();
    day.setDate(day.getDate()+1);
    const date=element('input');
    date.placeholder='YYYY-MM-DD';
    date.autocomplete='off';
    date.value=localDayKey(day);
    date.setAttribute('aria-label','Send date');
    const time=element('input');
    time.placeholder='HH:MM or H:MM AM';
    time.autocomplete='off';
    time.value='09:00';
    time.setAttribute('aria-label','Send time');
    const scheduleChoice=button('Schedule send',()=>{
      const calendar=element('section','','mini-month');
      function drawCalendar(){
        renderMiniMonth(calendar,day,selected=>{
          day=selected;
          date.value=localDayKey(selected);
        });
      }
      function typedDate(){
        const value=date.value.trim();
        if(!/^\d{4}-\d{2}-\d{2}$/.test(value))return null;
        const parsed=new Date(value+'T12:00');
        return localDayKey(parsed)===value ? parsed : null;
      }
      date.onchange=()=>{
        const parsed=typedDate();
        if(parsed){day=parsed;drawCalendar();}
      };
      drawCalendar();
      const notice=element('small');
      notice.setAttribute('role','status');
      notice.hidden=true;
      const confirmTime=button('Schedule send',()=>{
        const when=typedDate();
        const match=time.value.trim().match(/^(\d{1,2}):(\d{2})(?:\s*(am|pm))?$/i);
        let hours=Number(match?.[1]);
        const minutes=Number(match?.[2]);
        const period=match?.[3]?.toLowerCase();
        const validHours=period ? hours>=1 && hours<=12 : hours>=0 && hours<=23;
        if(period)hours=hours%12+(period==='pm'?12:0);
        when?.setHours(hours,minutes,0,0);
        if(!when || !validHours || minutes>59 || when<=new Date() || when.getHours()!==hours){
          notice.hidden=false;
          notice.textContent='Enter a future date (YYYY-MM-DD) and time (HH:MM or H:MM AM/PM).';
          return;
        }
        submit(false,when);
      });
      confirmTime.classList.add('compose-confirm-schedule');
      for(const input of [date,time])input.onkeydown=event=>{
        if(event.key==='Enter'){
          event.preventDefault();
          confirmTime.click();
        }
      };
      const dateField=element('label','Date','compose-schedule-field');
      const timeField=element('label','Time','compose-schedule-field');
      dateField.append(date);
      timeField.append(time);
      menu.replaceChildren(calendar,dateField,timeField,notice,confirmTime);
      menu.scrollIntoView({block:'nearest'});
    });
    toggle.addEventListener('click',()=>{
      menu.replaceChildren(scheduleChoice);
      if(!menu.hidden) menu.scrollIntoView({block:'nearest'});
    });
    split.append(send,toggle,menu);actions.prepend(split);
    save.remove();
    composeTools(form,actions,editor,attach,workspace,connectionId || key,[save]);
    if(!container)to.focus();
    if(initial.schedule){toggle.click();scheduleChoice.click();}
  }
  if (initial.attachments?.length) add(initial.attachments);
  trackChanges=true;
  const recoveryStatus=element('small',initial.id?'Recovered on this device.':'','mail-draft-status');
  recoveryStatus.setAttribute('role','status');form.append(recoveryStatus);
  let revision=0, frozen=false;
  if(window.frameElement?.hasAttribute('data-scout-mail')){
    // An approval is bound to this exact native form, including rich text,
    // copies, attachments, reply and sending account. Never send on dictation.
    form.scoutDraft={
      to,subject,rich,...copies,
      get fileSummary(){return attachments.length?' · '+attachments.map(f=>f.name).join(', '):'';},
      async attachSpaceFile(name){
        const matches=files.filter(f=>!f.trash && !f.assistantChat && !isContainer(f) && f.name.toLowerCase()===name.toLowerCase());
        if(matches.length!==1 || workspace.disabled || frozen)return false;
        const before=attachments.length;
        workspace.value=matches[0].id;
        if(!workspace.value)return false;
        await workspace.onchange();
        return attachments.length>before;
      },
      sender:accounts.find(a=>a.provider===key && a.connectionId===connectionId)?.email || cloudApps[key],
      snapshot(){
        if(frozen || send.disabled || save.disabled || !form.isConnected)return null;
        return JSON.stringify([to.value,copies.cc.value,copies.bcc.value,subject.value,rich.innerHTML,
          revision,attachments.map(file=>[file.name,file.size,file.lastModified])]);
      },
      commit(version,deliver){
        if(!version || this.snapshot()!==version || !form.getClientRects().length)return false;
        return submit(deliver);
      }
    };
  }
  function persistRecovery() {
    if (!trackChanges || frozen) return;
    if (!connectionId) {recoveryStatus.textContent='Save to drafts before leaving.';return;}
    const version=++revision;
    const value={id:recoveryId,updated:Date.now(),uncertain,to:to.value,cc:copies.cc?.value,bcc:copies.bcc?.value,subject:subject.value,
      body:message.value,replyTo:initial.replyTo,attachments:[...attachments]};
    recoveryStatus.textContent='Saving on this device…';
    saveMailRecovery(connectionId,value).then(()=>{
      if(version===revision) recoveryStatus.textContent='Saved on this device · '+cloudApps[key]+' drafts';
    },()=>{if(version===revision) recoveryStatus.textContent='Device storage unavailable. This tab holds your draft. Save to the mailbox before closing it.';});
  }
  form.addEventListener('input',persistRecovery);
  if (initial.attachments?.length && !initial.id) persistRecovery();
  function reviewPreviousAttempt() {
    save.disabled=send.disabled=true;
    to.readOnly=subject.readOnly=message.readOnly=true;
    attach.disabled=workspace.disabled=true;
    for (const control of list.querySelectorAll('button'))control.disabled=true;
    const visit=folder=>{if(!container)$('file-action-dialog').close();openMailFolder(folder,key);};
    actions.replaceChildren(button('Check provider drafts',()=>visit('drafts')),button('Check sent mail',()=>visit('sent')));
  }
  if(uncertain) {
    status.textContent='A previous submission could have reached the mailbox. Check Drafts and Sent before starting another.';
    reviewPreviousAttempt();
  }
  async function submit(deliver,schedule=false) {
    if (save.disabled || send.disabled) return;
    to.required=!!(deliver || schedule) && !Object.values(copies).some(input=>input.value.trim());
    if (!form.reportValidity()) return;
    save.disabled=send.disabled=true;to.readOnly=subject.readOnly=message.readOnly=true;
    frozen=true; attach.disabled=workspace.disabled=true;
    for(const control of list.querySelectorAll('button'))control.disabled=true;
    try {
      const recipients=input=>input.value.split(',').map(v=>v.trim()).filter(Boolean);
      const fields={connectionId,to:recipients(to),cc:recipients(copies.cc),bcc:recipients(copies.bcc),
        subject:subject.value,body:rich ? rich.innerHTML : message.value,html:!!rich,replyTo:initial.replyTo};
      const parts=await Promise.all(attachments.map(async file=>({name:file.name,base64:await fileBase64(file)})));
      const draft=await accountRequest(key,'draft',{...fields,attachments:parts});
      if (typeof draft.id!=='string' || !draft.id) throw Error('The provider did not confirm the draft.');
      if (deliver) {
        const result=await accountRequest(key,'send',{id:draft.id,connectionId});
        if(result.ok!==true) throw Error('The provider did not confirm delivery.');
        briqPreferences.notify('mail','Message sent.',undefined,{type:'Email',provider:key,connectionId,folder:'sent'});
      }
      if (connectionId) await clearMailRecovery(recoveryId).catch(()=>{});
      // A late confirmation must not replace a new composer or navigate
      // away from a different message the user has since opened.
      if(form.scoutDraft && !schedule && !form.isConnected)return true;
      const showResult=form.scoutDraft && !schedule && form.getClientRects().length;
      if(form.isConnected) body.replaceChildren(element('p',deliver?'Message sent.':'Draft saved in '+cloudApps[key]+'.'));
      if(schedule){
        const info=element('p','Scheduled for '+schedule.toLocaleString()+'. Keep this tab open and online.');
        let timer;
        const cancel=button('Cancel scheduled send',()=>{
          clearTimeout(timer);
          info.textContent='Cancelled. Message saved in Drafts.';
          cancel.remove();
        });
        body.replaceChildren(info,cancel);
        async function deliverDraft(){
          const delay=schedule.getTime()-Date.now();
          if(delay>0){
            timer=setTimeout(deliverDraft,Math.min(delay,2147483647));
            return;
          }
          cancel.remove();
          try {
            const result=await accountRequest(key,'send',{id:draft.id,connectionId});
            if(!result.ok)throw Error();
            info.textContent='Message sent.';
            briqPreferences.notify('mail','Scheduled message sent.',undefined,{type:'Email',provider:key,connectionId,folder:'sent'});
          } catch {
            info.textContent='Delivery unconfirmed. Check Drafts and Sent.';
            if(!info.isConnected)window.alert(info.textContent);
          }
        }
        deliverDraft();
      }
      if(showResult){
        // The provider has confirmed this write. A navigation failure must
        // never record it as uncertain or prompt a second submission.
        try{
          body.closest('dialog[open]')?.close();
          openMailFolder(deliver?'sent':'drafts',key,null,connectionId);
        }catch(error){console.warn('Could not open the updated mail folder.',error);}
      }else refresh();
      return true;
    } catch(error) {
      status.textContent=error.message+' Check Drafts and Sent before retrying.';
      uncertain=true;frozen=false;persistRecovery();frozen=true;
      reviewPreviousAttempt();
    }
  }
}

// Keep the small, synchronous workspace store for normal saves. If the file
// manifest (which includes Scout conversations) outgrows it, move that one
// account's manifest to IndexedDB. All file readers still see the same JSON.
const fileStorageWarning='Your browser couldn’t save these changes. Keep this tab open, free up storage and try again.';
function isStorageQuota(error){
  return error?.name==='QuotaExceededError' || error?.code===22 ||
    /(?:exceeded the quota|quota.*exceeded|NS_ERROR_DOM_QUOTA_REACHED)/i.test(error?.message || error);
}
function fileSnapshotStore(key){
  const channel=typeof BroadcastChannel==='function' ? new BroadcastChannel('briq.files.'+key) : null;
  let db, snapshot=null, confirmed=null, pending, version, failed=false;
  const readLocal=()=>localStorage.getItem(key);
  let local=readLocal()!==null;
  const conflict=()=>Error('Files changed in another tab. Reopen the latest version before saving.');
  function database(){
    if(!db)db=new Promise((resolve,reject)=>{
      const request=indexedDB.open('briq.workspace-files',1);
      request.onupgradeneeded=()=>request.result.createObjectStore('snapshots');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>resolve(request.result);
    }).catch(error=>{db=null;throw error});
    return db;
  }
  async function refresh(initial=false){
    if(pending || readLocal()!==null)return;
    const connection=await database();
    const row=await new Promise((resolve,reject)=>{
      const request=connection.transaction('snapshots').objectStore('snapshots').get(key);
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    if(pending || readLocal()!==null || !row || version===row.version)return;
    const previous=snapshot;
    snapshot=confirmed=row.data;
    version=row.version;
    failed=false;
    if(!initial)notify(previous,snapshot);
  }
  function notify(oldValue,newValue){
    window.dispatchEvent(new StorageEvent('storage',{key:'synchronous.files',oldValue,newValue,url:location.href}));
  }
  function warn(){
    workspaceAlert(fileStorageWarning);
  }
  // Compare revisions inside the write transaction. A delayed save must
  // never replace another tab's newer manifest.
  async function commit(data,base){
    const connection=await database();
    const next=crypto.randomUUID();
    await new Promise((resolve,reject)=>{
      const tx=connection.transaction('snapshots','readwrite');
      const store=tx.objectStore('snapshots');
      const read=store.get(key);
      read.onsuccess=()=>{
        if(read.result?.version!==version || readLocal()!==base){
          tx.abort();
          reject(conflict());
          return;
        }
        store.put({version:next,data},key);
      };
      tx.oncomplete=resolve;
      tx.onabort=()=>reject(tx.error || Error(fileStorageWarning));
    });
    // Retire the old copy only after the replacement is durable.
    if(readLocal()!==base)throw conflict();
    if(base!==null)localStorage.removeItem(key);
    local=false;
    confirmed=data;
    version=next;
    channel?.postMessage(next);
  }
  function set(data){
    const base=readLocal();
    if(!pending && !version){
      // Another tab may have migrated this workspace before its storage
      // event arrived. Do not recreate the stale local copy.
      if(local && base===null){refresh().catch(warn);throw conflict();}
      if(data===null){localStorage.removeItem(key);local=false;return;}
      try{localStorage.setItem(key,data);local=true;return;}
      catch(error){if(!isStorageQuota(error))throw error;}
    }
    snapshot=data;
    const write=(pending || Promise.resolve()).then(()=>commit(data,version ? null : base));
    pending=write;
    write.then(()=>{
      if(pending===write)pending=null;
    },()=>{
      if(pending!==write)return;
      pending=null;
      const unsaved=snapshot;
      snapshot=confirmed;
      warn();
      notify(unsaved,readLocal() ?? snapshot);
      refresh().catch(warn);
    });
  }
  if(channel)channel.onmessage=()=>refresh().catch(warn);
  window.addEventListener('focus',()=>{if(version)refresh().catch(warn);});
  window.addEventListener('beforeunload',event=>{
    if(pending){event.preventDefault();event.returnValue='';}
  });
  const ready=local ? null : refresh(true).catch(()=>{failed=true;warn();});
  return {
    ready,
    get:()=>pending?snapshot:readLocal() ?? snapshot,
    set(data){
      if(failed)throw Error(fileStorageWarning);
      set(data);
    },
    flush:()=>pending,
    refresh:()=>refresh().catch(warn)
  };
}

function accountStorage(id){
  const prefix=id?'briq.user.'+id+'.':'';
  const fileKey='synchronous.files';
  const manifest=fileSnapshotStore(prefix+fileKey);
  function keys(){
    const result=Object.keys(localStorage).filter(key=>key.startsWith(prefix));
    if(!result.includes(prefix+fileKey) && manifest.get()!==null)result.push(prefix+fileKey);
    return result;
  }
  // Existing workspace listeners expect logical keys for changes from other tabs.
  window.addEventListener('storage',event=>{
    if(!event.isTrusted || event.storageArea!==localStorage)return;
    if(event.key===prefix+fileKey && event.newValue===null)manifest.refresh();
    if(prefix && event.key?.startsWith(prefix)){
      event.stopImmediatePropagation();
      window.dispatchEvent(new StorageEvent('storage',{key:event.key.slice(prefix.length),oldValue:event.oldValue,newValue:event.newValue,storageArea:localStorage,url:event.url}));
    }
  },true);
  return {
    filesReady:manifest.ready,
    flushFiles:manifest.flush,
    getItem:key=>key===fileKey?manifest.get():localStorage.getItem(prefix+key),
    setItem:(key,value)=>key===fileKey?manifest.set(String(value)):localStorage.setItem(prefix+key,value),
    removeItem:key=>key===fileKey?manifest.set(null):localStorage.removeItem(prefix+key),
    keys:()=>keys().map(key=>key.slice(prefix.length)),
    key:index=>keys()[index]?.slice(prefix.length) ?? null,
    get length(){return keys().length;}
  };
}
// Tabs keep independent workspace choices. A switch reloads app modules so
// account caches and editor state never get reused under another identity.
const workspaceChoiceKey='briq.activeWorkspace.'+window.briqIdentity?.id;
const activeOrganization=(()=>{
  if(!window.briqIdentity || window.betaStore)return null;
  try{
    const id=sessionStorage.getItem(workspaceChoiceKey);
    if(/^[a-f0-9-]{36}$/i.test(id))return {id,name:'',members:[]};
  }catch{}
  return null;
})();
const workspaceAccountKey=activeOrganization?window.briqIdentity.id+':org:'+activeOrganization.id:window.briqIdentity?.id;
async function switchBriqWorkspace(id,path='/'){
  if(!window.briqIdentity)return;
  if(!closeEditor(()=>switchBriqWorkspace(id,path)))return;
  try{
    await workspaceStorage.flushFiles?.();
    if(id){
      const rows=await window.briqOrganizations('list',null,'');
      if(!rows.some(row=>row.id===id && row.accepted))throw Error('Membership required');
      sessionStorage.setItem(workspaceChoiceKey,id);
    }else sessionStorage.removeItem(workspaceChoiceKey);
    window.top.location.assign(path);
  }catch{workspaceAlert('Could not switch workspaces. Check your connection and membership, then try again.');}
}
async function readOrganization(){
  const rows=await window.briqOrganizations('list',activeOrganization.id,'');
  const group=rows.find(row=>row.id===activeOrganization.id&&row.accepted);
  if(!group)throw Error('Membership required');
  return group;
}
const workspaceAppKeys={
  Tasks:'folders',Folder:'folders',Folders:'folders',Projects:'folders',Shared:'files',Calendar:'events',
  Meetings:'meetings',Messages:'messages',CRM:'crm',Drafts:'Email',Scheduled:'events',Mail:'Email',
  Chat:'Scout',Chats:'Scout',Code:'Snippet',Snippets:'Snippet',Skills:'Agents',Bots:'Agents',
  Docs:'Doc',Sheets:'Sheet',Slides:'Slide',Charts:'Chart',Forms:'Form',Databases:'Database',
  Notes:'Note',Drawings:'Drawing',PDFs:'PDF',event:'events',meeting:'meetings',draft:'Email'
};
function workspaceAccess(app){
  const permissions=activeOrganization?.permissions;
  if(!permissions)return 2;
  const key=workspaceAppKeys[app]||app;
  return Object.hasOwn(permissions,key)?permissions[key]:2;
}
function requireWorkspaceEdit(app){
  if(workspaceAccess(app)===2)return true;
  workspaceAlert(workspaceAccess(app)?'Your role allows viewing only.':'Your role does not include this app.');
  return false;
}
function organizationStore(local,org){
  const collections={'synchronous.files':'folders','synchronous.records':'events','briq.org.crm':'crm'};
  const fileKey='synchronous.files';
  const shared=(key,row)=>key===fileKey?row.type==='Folder':key==='synchronous.records'?
    ['event','meeting'].includes(row.type)&&!row.provider&&!row.private&&!row.personalMeeting:true;
  const project=(key,rows)=>rows.filter(row=>shared(key,row)).map(row=>{
    if(key!=='synchronous.records')return row;
    const {meetingArchiveAccess,meetingStats,provider,personalMeeting,...event}=row;
    return event;
  });
  const values=new Map();
  let writes=Promise.resolve(),pending=0,failed=false,epoch=0,ready=false;
  const read=key=>values.get(key)??local.getItem(key);
  const visible=(key,r)=>key==='briq.org.crm'||workspaceAccess(r.type)>0;
  function apply(remote,notify){
    if(remote.permissions){
      const changed=Object.keys(remote.permissions).some(key=>org.permissions?.[key]!==remote.permissions[key]);
      org.permissions=remote.permissions;
      if(notify&&changed){location.reload();return;}
    }
    for(const [key,collection] of Object.entries(collections)){
      const oldValue=read(key);
      const privateRows=JSON.parse(local.getItem(key)||'[]');
      const secrets=new Map(privateRows.filter(r=>r.meetingArchiveAccess||r.meetingStats).map(r=>[r.id,r]));
      const rows=(remote[collection]||[]).map(r=>{
        const own=secrets.get(r.id);
        if(key!=='synchronous.records'||!own||own.url!==r.url)return r;
        return {...r,meetingArchiveAccess:own.meetingArchiveAccess,meetingStats:own.meetingStats};
      });
      const newValue=JSON.stringify([...privateRows.filter(r=>!shared(key,r)&&visible(key,r)),...rows]);
      values.set(key,newValue);
      if(notify && oldValue!==newValue)window.dispatchEvent(new StorageEvent('storage',{key,oldValue,newValue,storageArea:localStorage}));
    }
  }
  function exit(){
    sessionStorage.removeItem(workspaceChoiceKey);
    window.top.location.replace('/organizations');
  }
  function problem(error){
    if(error.code==='42501')return exit();
    failed=true;
    const notice=document.createElement('div');
    notice.className='pref-toast';notice.role='alert';
    notice.textContent=error.code==='40001'?'Someone else changed this record. Your latest edit is not shared. Copy it before reloading.':'Workspace sync failed. Copy unsaved edits before reloading.';
    (document.getElementById('workspace-alert-stack')||document.body).append(notice);
  }
  function write(key,value){
    if(!Object.hasOwn(collections,key))return value===null?local.removeItem(key):local.setItem(key,value);
    if(!ready || failed)throw Error('Workspace is not ready for edits.');
    const rows=JSON.parse(value||'[]');
    const prior=new Map(project(key,JSON.parse(read(key)||'[]')).map(r=>[r.id,r]));
    const next=new Map(project(key,rows).map(r=>[r.id,r]));
    const changes=[];
    for(const id of new Set([...prior.keys(),...next.keys()])){
      const before=prior.get(id),after=next.get(id);
      if(JSON.stringify(before)!==JSON.stringify(after))changes.push({collection:collections[key],id,before,after});
    }
    for(const {collection,before,after} of changes){
      for(const record of [before,after]){
        if(record&&workspaceAccess(collection==='events'?record.type:collection)!==2)
          throw Error('You do not have permission to edit these records.');
      }
    }
    if(rows.some(r=>!visible(key,r)))throw Error('This app is unavailable in your workspace.');
    if(key!=='briq.org.crm'){
      // Only the organizer keeps private meeting access. Never sync mail drafts.
      const personal=rows.filter(r=>!shared(key,r)||r.meetingArchiveAccess||r.meetingStats);
      // Keep hidden device files and meeting credentials when saving another app.
      personal.push(...JSON.parse(local.getItem(key)||'[]').filter(r=>!visible(key,r)));
      local.setItem(key,JSON.stringify(personal));
    }
    values.set(key,value||'[]');
    if(!changes.length)return;
    pending++;epoch++;
    writes=writes.then(async()=>{
      if(!failed)await window.briqWorkspaceRecords(org.id,changes);
    }).catch(problem).finally(()=>{pending--;});
  }
  // Raw storage notifications contain only the local portion of each collection.
  window.addEventListener('storage',event=>{
    if(!ready || !Object.hasOwn(collections,event.key) || event.newValue===values.get(event.key))return;
    event.stopImmediatePropagation();
    if(!pending&&!failed)refresh();
  },true);
  async function refresh(){
    const generation=epoch;
    try{
      const remote=await window.briqWorkspaceRecords(org.id);
      if(!pending&&!failed&&generation===epoch)apply(remote,true);
    }catch(error){if(error.code==='42501')exit();}
  }
  async function initialize(){
    await local.filesReady;
    if(!window.briqOrganizations)await new Promise(resolve=>{
      window.addEventListener('briq-organizations-ready',resolve,{once:true});
      setTimeout(resolve,8000);
    });
    const rows=await window.briqOrganizations('list',null,'');
    window.briqOrganizationDirectory=rows.filter(r=>r.accepted).map(({name,id})=>({name,id}));
    const membership=rows.find(r=>r.id===org.id&&r.accepted);
    if(!membership){exit();return new Promise(()=>{});}
    Object.assign(org,membership);
    apply(await window.briqWorkspaceRecords(org.id),false);
    ready=true;
    setInterval(()=>{if(!document.hidden&&!pending&&!failed&&!document.querySelector('dialog[open]')&&!activeEditor)refresh();},20000);
  }
  const filesReady=initialize().catch(error=>{
    if(error.code==='42501')exit();
    else{
      const panel=document.createElement('main');
      panel.append('Could not open this workspace. ',button('Retry',()=>location.reload()),button('Return to personal workspace',exit));
      document.body.replaceChildren(panel);
    }
    return new Promise(()=>{});
  });
  window.addEventListener('beforeunload',event=>{if(pending||failed){event.preventDefault();event.returnValue='';}});
  return {...local,filesReady,getItem:read,setItem:(key,value)=>write(key,String(value)),removeItem:key=>write(key,null),
    get length(){return local.length;},
    async flushFiles(){await local.flushFiles();await writes;if(failed)throw Error('Unsaved organization changes');}};
}
const deviceWorkspace=window.betaStore || accountStorage(workspaceAccountKey);
const workspaceStorage=activeOrganization?organizationStore(deviceWorkspace,activeOrganization):deviceWorkspace;

const workspaceStaticPreview = window.synchronousStaticPreview === true;
const workspaceHasServer = !workspaceStaticPreview && location.protocol !== 'file:';
const workspaceHasProviderAPI=!activeOrganization && (workspaceHasServer || workspaceStaticPreview);

function scoutEndpoint(action='',query=''){
  if(workspaceStaticPreview) return '/api/collab?space=files&action=scout'+(action?'-'+action:'')+(query?'&'+query:'');
  return '/api/assistant'+(action?'/'+action:'')+(query?'?'+query:'');
}

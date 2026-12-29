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
const workspaceStorage = window.betaStore || accountStorage(window.briqIdentity?.id);
const workspaceStaticPreview = window.synchronousStaticPreview === true;
const workspaceHasServer = !workspaceStaticPreview && location.protocol !== 'file:';
const workspaceHasProviderAPI=workspaceHasServer || workspaceStaticPreview;

function scoutEndpoint(action='',query=''){
  if(workspaceStaticPreview) return '/api/collab?space=files&action=scout'+(action?'-'+action:'')+(query?'&'+query:'');
  return '/api/assistant'+(action?'/'+action:'')+(query?'?'+query:'');
}

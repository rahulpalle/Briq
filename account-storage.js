// Local workspaces use browser storage. Hosted pages receive a private per-account store before this script.
function accountStorage(id){
  const prefix='briq.user.'+id+'.';
  const keys=()=>Object.keys(localStorage).filter(key=>key.startsWith(prefix));
  // Existing workspace listeners expect logical keys for changes from other tabs.
  window.addEventListener('storage',event=>{
    if(!event.isTrusted || event.storageArea!==localStorage)return;
    if(event.key?.startsWith(prefix)){
      event.stopImmediatePropagation();
      window.dispatchEvent(new StorageEvent('storage',{key:event.key.slice(prefix.length),oldValue:event.oldValue,newValue:event.newValue,storageArea:localStorage,url:event.url}));
    }
  },true);
  return {
    getItem:key=>localStorage.getItem(prefix+key),
    setItem:(key,value)=>localStorage.setItem(prefix+key,value),
    removeItem:key=>localStorage.removeItem(prefix+key),
    keys:()=>keys().map(key=>key.slice(prefix.length)),
    key:index=>keys()[index]?.slice(prefix.length) ?? null,
    get length(){return keys().length;}
  };
}
const workspaceStorage = window.betaStore || (window.briqIdentity ? accountStorage(window.briqIdentity.id) : window.localStorage);
const workspaceStaticPreview = window.synchronousStaticPreview === true;
const workspaceHasServer = !workspaceStaticPreview && location.protocol !== 'file:';
const workspaceHasProviderAPI=workspaceHasServer || workspaceStaticPreview;

function scoutEndpoint(action='',query=''){
  if(workspaceStaticPreview) return '/api/collab?space=files&action=scout'+(action?'-'+action:'')+(query?'&'+query:'');
  return '/api/assistant'+(action?'/'+action:'')+(query?'?'+query:'');
}

function canPreloadWorkspace() {
  // A Scout call can mount four workspaces at once. Only the host should
  // warm idle Office engines. Opening an editor still loads it on demand.
  if(window.frameElement?.hasAttribute('data-scout-view'))return false;
  const network=navigator.connection;
  return !document.hidden && location.protocol!=='file:' && !network?.saveData &&
    !['slow-2g','2g'].includes(network?.effectiveType);
}

// Chrome can skip large entries in its HTTP cache. Keep only the two public,
// versioned runtime assets in Cache Storage. Never cache document requests.
async function storeOfficeAsset(cache,key,response,wasm) {
  // Fetch has already decompressed ~261 MB. Compress the storage copy only.
  if (typeof CompressionStream==='function' && typeof DecompressionStream==='function') {
    const packed=await new Response(response.body.pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    response=new Response(packed,{
      headers:{'Content-Type':response.headers.get('Content-Type'),'X-Briq-Compression':'gzip'}
    });
  }
  await cache.put(key,response);
  // Keep both palettes and one data package across updates.
  const entries=(await cache.keys()).filter(request=>new URL(request.url).pathname.endsWith(wasm?'.wasm':'.data'));
  for (const entry of entries.slice(0,wasm?-2:-1)) await cache.delete(entry);
}

async function officeRuntimeAsset(url,signal,progress,download=fetch) {
  const path=new URL(url,location.href);
  const wasm=path.pathname.endsWith('.wasm');
  const key=new URL(path);
  if (path.pathname==='/office/runtime/soffice.data') key.search='?v=9d3c1cf3c904ce57';
  let cache;
  try {
    if (path.origin===location.origin && /^\/office\/runtime\/soffice(?:\.[a-f0-9]{16}\.(?:wasm|data)|\.(?:light|dark)\.wasm\?v=[a-f0-9]+|\.data\?v=[a-f0-9]+)$/.test(key.pathname+key.search)) {
      cache=await caches.open('briq-office-runtime-v1');
      const hit=await cache.match(key);
      if (hit) {
        progress.cached=true;
        if (hit.headers.get('X-Briq-Compression')==='gzip') {
          return new Response(hit.body.pipeThrough(new DecompressionStream('gzip')),{headers:hit.headers});
        }
        return hit;
      }
    }
  } catch {progress.cached=false;} // Private browsing and storage restrictions must not prevent opening.
  signal.throwIfAborted();
  const response=await download(url,{signal});
  if (!response.ok || !response.body || response.redirected) return response;
  if (cache && response.status===200 && response.headers.get('content-type')?.startsWith(wasm?'application/wasm':'application/octet-stream')) {
    void storeOfficeAsset(cache,key,response.clone(),wasm).catch(e=>console.debug('Office cache unavailable',e.message));
  }
  // Fetch exposes decoded bytes, whereas Content-Length describes Brotli bytes.
  const stream=response.body.pipeThrough(new TransformStream({
    transform(chunk,controller) {
      progress.bytes+=chunk.byteLength;
      controller.enqueue(chunk);
    }
  }));
  return new Response(stream,{headers:response.headers});
}

// Concurrent frames can otherwise download the same 16 MB data package
// again before the browser finishes writing its compressed cache copy.
// Share only public engine data. Each runtime receives its own mutable bytes.
let pendingOfficeData;
async function officeDataBytes(url,signal,progress,download) {
  const load=async()=>{
    const response=await officeRuntimeAsset(url,signal,progress,download);
    if(!response.ok)throw Error('Could not download the Office data package.');
    return response.arrayBuffer();
  };
  if(officePreloadLimit===1 || !canPreloadWorkspace())return load();
  const current=pendingOfficeData;
  if(current?.url===url){
    try{
      const bytes=await current.bytes;
      signal.throwIfAborted();
      progress.cached=true;
      return bytes.slice(0);
    }catch{
      // A speculative owner may have closed while the foreground frame waited.
      signal.throwIfAborted();
      return load();
    }
  }
  const entry={url,bytes:load()};
  pendingOfficeData=entry;
  const release=()=>{if(pendingOfficeData===entry)pendingOfficeData=undefined;};
  try{
    const bytes=await entry.bytes;
    setTimeout(release,15000);
    return bytes.slice(0);
  }catch(error){release();throw error;}
}

// Reuse compiled code across frames. Document memory, workers and files stay isolated.
let officeRuntime;
function officeRuntimeHost() {
  try {
    if (window.top !== window && typeof window.top.acquireOfficeRuntime === 'function') return window.top;
  } catch {}
  return window;
}
function acquireOfficeRuntime(url) {
  const host = officeRuntimeHost();
  if (host !== window) return host.acquireOfficeRuntime(url);
  if (officeRuntime?.url!==url) {
    const controller=new AbortController();
    const entry={url,controller,users:0,progress:{bytes:0}};
    entry.module=officeRuntimeAsset(url,controller.signal,entry.progress).then(response=>{
      if (!response.ok) throw Error('Could not download the Office runtime.');
      return WebAssembly.compileStreaming && response.headers.get('content-type')?.split(';')[0]==='application/wasm'
        ? WebAssembly.compileStreaming(response) : response.arrayBuffer().then(bytes=>WebAssembly.compile(bytes));
    }).then(module=>{entry.compiled=true;return module;}).catch(error=>{
      if (officeRuntime===entry) officeRuntime=undefined;
      throw error;
    });
    officeRuntime=entry;
  }
  const entry=officeRuntime;
  entry.users++;
  let released=false;
  return {module:entry.module,progress:entry.progress,release(){
    if (released) return;
    released=true;
    if (--entry.users===0 && !entry.compiled) {
      if (officeRuntime===entry) officeRuntime=undefined;
      entry.controller.abort();
    }
  }};
}

// Start the largest download while the remaining workspace scripts are being evaluated.
if (!window.betaAccount && window.crossOriginIsolated && typeof WebAssembly==='object' && canPreloadWorkspace()) {
  const runtimePath=document.documentElement.dataset.theme==='light'
    ? document.currentScript.dataset.lightwasm || '/office/runtime/soffice.light.wasm?v=f8bdcff2288b'
    : document.currentScript.dataset.wasm || '/office/runtime/soffice.dark.wasm?v=232e5d6b0039';
  const lease=acquireOfficeRuntime(new URL(runtimePath,document.baseURI).href);
  const release=()=>{window.removeEventListener('pagehide',release);lease.release();};
  window.addEventListener('pagehide',release,{once:true});
  lease.module.then(release,release);
}

let preloadScheduled=false;
function scheduleWorkspacePreload() {
  if (preloadScheduled || activeEditor || !canPreloadWorkspace()) return;
  preloadScheduled=true;
  requestAnimationFrame(()=>{
    const run=()=>{
      preloadScheduled=false;
      if (activeEditor || !canPreloadWorkspace()) return;
      prepareOfficeEngine();
      void prepareVisibleOfficeFiles();
      // Warm shared tools once, without opening a file, contacting a provider, or changing focus.
      const warmCharts=()=>{
        chartLibrary('plot','low').catch(()=>{});
        chartLibrary('workbook','low').catch(()=>{});
      };
      if (window.requestIdleCallback) window.requestIdleCallback(warmCharts,{timeout:1200});
      else setTimeout(warmCharts,50);
    };
    requestAnimationFrame(run);
  });
}

// A blank template belongs to its editor type. A saved file belongs to one exact revision.
function officeTarget(file,blank=false) {
  return blank ? {type:file.type,blank:true} :
    {type:file.type,id:file.id,key:file.officeBlob,updated:file.updated};
}

function sameOfficeTarget(a,b) {
  return a && b && a.sharedId===b.sharedId && a.type===b.type && a.blank===b.blank && a.id===b.id && a.key===b.key && a.updated===b.updated;
}

function canPrepareOfficeFile(file) {
  return officeDefaults[file?.type] && !window.betaAccount && !file.trash && !file.responseSourceForm &&
    !file.sharedDocument && (!file.id || (!sharedEditingSessions.has(file.id) && !existingSharedId(file)));
}

// Track actual visibility, including clipping inside the search dialog and scrolling panels.
const visibleOfficeControls=new Map();
const observedOfficeControls=new WeakMap();
let officeIntent,officePlanVersion=0;
const officeVisibility=new IntersectionObserver(entries=>{
  for (const {target,isIntersecting} of entries) {
    const file=observedOfficeControls.get(target);
    if (isIntersecting && file) visibleOfficeControls.set(target,file);
    else visibleOfficeControls.delete(target);
    if (!target.isConnected) officeVisibility.unobserve(target);
  }
  scheduleWorkspacePreload();
});
// A Shared list entry has a link ID, whereas a working copy has a local ID.
// Keep that distinction out of the persisted file format.
const sharedOfficeRows=new WeakMap();
const authorizedOfficeSources=new WeakMap();
function warmOfficeOnIntent(control,file,sharedId) {
  if (!officeDefaults[file?.type] || window.betaAccount || !canRunOffice) return;
  if(sharedId)sharedOfficeRows.set(file,sharedId);
  if (file.id) {
    observedOfficeControls.set(control,file);
    officeVisibility.observe(control);
  }
  let timer;
  function prepare() {
    clearTimeout(timer);
    officeIntent={control,file};
    if (canPreloadWorkspace() && !activeEditor) void prepareVisibleOfficeFiles();
  }
  function leave() {
    clearTimeout(timer);
    if (officeIntent?.control===control && !control.matches(':hover,:focus-within')) {
      officeIntent=undefined;
      scheduleWorkspacePreload();
    }
  }
  control.addEventListener('pointerenter',()=>{timer=setTimeout(prepare,100);});
  control.addEventListener('pointerleave',leave);
  control.addEventListener('focusin',prepare);
  control.addEventListener('focusout',()=>queueMicrotask(leave));
}

const recentOfficeKey='synchronous.lastLocalOfficeFile';
let libraryOfficeCandidate;
function rememberLocalOfficeFile(file) {
  if (!canPrepareOfficeFile(file)) return;
  try {sessionStorage.setItem(recentOfficeKey,file.id);} catch {}
  try {localStorage.setItem(recentOfficeKey,file.id);} catch {}
}

// Only small, current local revisions can occupy a background worker. Never read a
// large stored binary just to discover its size while the user scrolls through files.
const officeSizes=new WeakMap();
const skippedOfficeFiles=new WeakMap();
function smallOfficeRevision(file) {
  if (!file.officeBlob) return true;
  let size=officeSizes.get(file);
  if (size?.key!==file.officeBlob) {
    const valid=officeStore('readonly',store=>store.get('size:'+file.officeBlob))
      .then(index=>index && index.bytes<=2*1024*1024).catch(()=>false);
    size={key:file.officeBlob,valid};
    officeSizes.set(file,size);
  }
  return size.valid;
}
async function prepareVisibleOfficeFiles() {
  if (window.betaAccount || !canRunOffice || activeEditor || !canPreloadWorkspace()) return;
  const version=++officePlanVersion;
  const modal=document.querySelector('dialog:modal');
  const inView=control=>control?.isConnected && (!modal || modal.contains(control));
  const intent=inView(officeIntent?.control) && officeIntent.control.matches(':hover,:focus-within') && officeIntent.file;
  const visible=[...visibleOfficeControls.entries()].filter(([el])=>inView(el));
  visible.sort(([a],[b])=>{
    if (a===b) return 0;
    return a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1;
  });
  let recent;
  if (!modal && !libraryOfficeCandidate && view==='Home' && !folder) {
    try {
      const id=sessionStorage.getItem(recentOfficeKey) || localStorage.getItem(recentOfficeKey);
      recent=files.find(file=>file.id===id);
    } catch {}
  }
  const candidates=[intent,...visible.map(([,file])=>file),!modal && libraryOfficeCandidate,recent];
  const priorities=[];
  let next;
  for (const file of candidates) {
    if (!file || file.trash || !officeDefaults[file.type] || file.responseSourceForm || file.sharedDocument)continue;
    const sharedId=sharedOfficeRows.get(file) || (file.id && hasFileRoles(file) && existingSharedId(file));
    if(sharedId && file.role==='viewer')continue;
    if (!sharedId && !canPrepareOfficeFile(file))continue;
    const target=sharedId ? {type:file.type,sharedId} : officeTarget(file,!file.id);
    if (priorities.some(t=>sameOfficeTarget(t,target)) || sameOfficeTarget(skippedOfficeFiles.get(file),target)
        || (!sharedId && !(await smallOfficeRevision(file)))) continue;
    if (version!==officePlanVersion || activeEditor || !canPreloadWorkspace()) return;
    priorities.push(target);
    if (!preparedOfficeEngine(target)) next ??={file,target};
    if (priorities.length===officePreloadLimit) break;
  }
  if (version!==officePlanVersion || activeEditor || !canPreloadWorkspace()) return;
  if (!next) {
    // With just one visible file, keep the spare engine ready for a different file or import.
    if (priorities.length && [...idleOfficeEngines].every(engine=>engine.snapshot))
      prepareOfficeEngine(true);
    return;
  }
  // Import serially and let a newly visible or explicitly targeted file replace an obsolete candidate.
  if ([...idleOfficeEngines].some(idle=>!idle.snapshot && priorities.some(t=>sameOfficeTarget(t,engineTarget(idle))))) return;
  prepareOfficeSession(next.file,next.target,priorities);
}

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
// Bind edits to the revision already authorized for this mount. Never use
// truncated library excerpts or OCR as a source of editable content.
async function progressiveOfficePage(file,blob,extension,blank) {
  const root=element('div','','office-progressive');
  const records=new Map();
  let active;
  const read=node=>node.innerText.replace(/\r\n?/g,'\n');
  const changed=new Set();
  function editable(node,original,target){
    node.contentEditable='plaintext-only';
    node.textContent=original;
    node.setAttribute('aria-label',target.address || (file.type+' text'));
    const record={...target,original,value:original,edits:[]};
    records.set(node,record);
    node.addEventListener('focus',()=>{active=node;});
    node.addEventListener('input',()=>{
      const before=record.value,after=read(node);
      // Keep separate edits separate so untouched formatted runs survive.
      let start=0,end=0;
      while(start<before.length && before[start]===after[start])start++;
      while(end<Math.min(before.length,after.length)-start && before[before.length-end-1]===after[after.length-end-1])end++;
      if(start && /[\uD800-\uDBFF]/.test(before[start-1]))start--;
      if(end && /[\uDC00-\uDFFF]/.test(before[before.length-end]))end--;
      record.edits.push({start,remove:before.slice(start,before.length-end),insert:after.slice(start,after.length-end)});
      record.value=after;
      if(original===after){record.edits=[];changed.delete(record);}
      else changed.add(record);
    });
    return node;
  }
  const session={
    root,
    focus(){
      const node=active || records.keys().next().value;
      node?.focus({preventScroll:true});
    },
    get changed(){return changed.size>0;},
    changes(){
      const items=[...changed];
      const current=records.get(active);
      if(current && file.type==='Doc'){
        const selection=getSelection();
        if(selection.rangeCount && active.contains(selection.focusNode)){
          const range=document.createRange();
          range.selectNodeContents(active);
          range.setEnd(selection.focusNode,selection.focusOffset);
          current.caret=range.toString().length;
        }
      }
      // Apply the active target last so focus follows the last edit.
      if(current && changed.has(current)){
        items.splice(items.indexOf(current),1);
        items.push(current);
      }
      return items;
    }
  };
  if(file.type==='Sheet'){
    let sheets;
    if(!blob)sheets=blank?[{name:'',rows:[]}]:workbookSheets(file.content);
    else{
      const engine=await chartLibrary('workbook');
      const book=engine.read(await blob.arrayBuffer(),{type:'array',sheetRows:500,cellHTML:false});
      sheets=book.SheetNames.flatMap((name,i)=>{
        if(book.Workbook?.Sheets?.[i]?.Hidden)return [];
        const sheet=book.Sheets[name];
        const end=engine.utils.decode_range(sheet['!ref'] || 'A1').e;
        return [{name,rows:Array.from({length:Math.min(end.r+1,500)},(_,r)=>
          Array.from({length:Math.min(end.c+1,64)},(_,c)=>{
            const cell=sheet[engine.utils.encode_cell({r,c})];
            return cell?.f?'='+cell.f:String(cell?.v ?? '');
          }))}];
      });
    }
    const tabs=element('div','','early-tabs'),grid=element('div');
    root.append(tabs,grid);
    const column=c=>(c>=26?column(Math.floor(c/26)-1):'')+String.fromCharCode(65+c%26);
    for(const {name,rows} of sheets){
      const table=element('table');
      table.hidden=grid.childElementCount>0;
      grid.append(table);
      const show=button(name || 'Sheet 1',()=>{
        for(const child of grid.children)child.hidden=child!==table;
        render();
        table.querySelector('td')?.focus();
      });
      tabs.append(show);
      function render(){
        if(table.rows.length)return;
        const width=Math.min(64,Math.max(12,...rows.slice(0,500).map(r=>r?.length || 0)));
        const header=table.insertRow();
        header.append(element('th'));
        for(let c=0;c<width;c++)header.append(element('th',column(c)));
        let row=0;
        function more(){
          const stop=Math.min(row+50,Math.max(50,Math.min(500,rows.length+10)));
          for(;row<stop;row++){
            const tr=table.insertRow();
            tr.append(element('th',String(row+1)));
            for(let c=0;c<width;c++){
              const address=column(c)+(row+1);
              const cell=editable(tr.insertCell(),String(rows[row]?.[c] ?? ''),{sheet:name,row,col:c,address});
              cell.addEventListener('keydown',event=>{
                if(event.isComposing || !['Enter','Tab'].includes(event.key))return;
                const delta=event.shiftKey?-1:1;
                const target=table.rows[tr.rowIndex+(event.key==='Enter'?delta:0)]?.cells[cell.cellIndex+(event.key==='Tab'?delta:0)];
                if(target?.tagName==='TD'){event.preventDefault();target.focus();}
              });
            }
          }
        }
        more();
        root.addEventListener('scroll',()=>{if(!table.hidden && root.scrollTop+root.clientHeight>=root.scrollHeight-200)more();});
      }
      if(!table.hidden)render();
    }
    return session;
  }
  const nodes=(node,name)=>Array.from(node?.getElementsByTagNameNS('*',name) || []);
  if(file.type==='Doc'){
    let text='';
    if(!blank){
      if(!blob && typeof file.content==='string')text=file.content;
      else{
        const archive=await readOfficeArchive(blob || wordPackage(file));
        const odf=await officeArchiveXml(archive,'content.xml');
        const xml=odf || await officeArchiveXml(archive,'word/document.xml');
        if(!xml)throw Error('Full import required');
        const body=nodes(xml,odf?'text':'body')[0];
        if(!body)throw Error('Missing body');
        if(odf){
          for(const sp of nodes(body,'s'))sp.textContent=' '.repeat(Math.min(1000,Number(sp.getAttribute('text:c'))||1));
          for(const tab of nodes(body,'tab'))tab.textContent='\t';
          text=nodes(body,'*').filter(n=>['p','h'].includes(n.localName)).map(n=>n.textContent).join('\n');
        }else text=nodes(body,'p').map(p=>nodes(p,'*').map(n=>{
          if(n.localName==='t')return n.textContent;
          if(n.localName==='tab')return '\t';
          if(n.localName==='br')return '\n';
          return '';
        }).join('')).join('\n');
      }
    }
    root.append(editable(element('div','','early-paper'),text,{}));
    return session;
  }
  const drawing=file.type==='Drawing';
  function scene(page,ratio){
    const surface=element('div','','early-scene');
    surface.style.aspectRatio=ratio;
    root.append(surface);
    function box(text,x,y,width,index){
      const field=editable(element('div'),text,{page,index,x,y});
      Object.assign(field.style,{left:x*100+'%',top:y*100+'%',width:Math.min(width,1-x)*100+'%'});
      surface.append(field);
      return field;
    }
    surface.addEventListener('click',event=>{
      if(event.target!==surface || root.inert || !root.querySelector('[contenteditable=plaintext-only]'))return;
      const rect=surface.getBoundingClientRect();
      box('',(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height,0.55,null).focus();
    });
    return {box,surface};
  }
  if(blank || (!blob && drawing)){
    const {surface,box}=scene(0,drawing?1.4:16/9);
    if(drawing && file.content?.length)surface.append(drawingSvg(file.content));
    box('',0.08,0.1,0.8,null);
    return session;
  }
  const archive=await readOfficeArchive(blob || powerpointPackage(file));
  const odf=await officeArchiveXml(archive,'content.xml');
  const presentation=odf || await officeArchiveXml(archive,'ppt/presentation.xml');
  if(!presentation)throw Error('Full import required');
  const size=nodes(presentation,'sldSz')[0];
  const unit=v=>parseFloat(v)*({cm:10,mm:1,in:25.4,pt:25.4/72}[v?.slice(-2)] || 1);
  const layout=odf && nodes(await officeArchiveXml(archive,'styles.xml'),'page-layout-properties')[0];
  const width=odf?unit(layout?.getAttribute('fo:page-width')) || 280:Number(size?.getAttribute('cx')) || 12192000;
  const height=odf?unit(layout?.getAttribute('fo:page-height')) || 158:Number(size?.getAttribute('cy')) || 6858000;
  const rels=odf?null:await officeArchiveXml(archive,'ppt/_rels/presentation.xml.rels');
  const pages=nodes(presentation,odf?'page':'sldId');
  for(const [page,part] of pages.slice(0,100).entries()){
    const path=odf?null:libraryPreviews.relatedPath('ppt/presentation.xml',rels,part.getAttributeNS(officeRelationships,'id'));
    const tree=odf?part:nodes(await officeArchiveXml(archive,path),'spTree')[0];
    if(!tree)throw Error('Slide unavailable');
    const {box,surface}=scene(page,width/height);
    if(drawing && page===0){
      const strokes=await libraryPreviews.openDrawing(archive);
      if(strokes)surface.append(strokes);
    }
    let count=0,images;
    for(const shape of tree.children){
      if(!odf && shape.localName==='pic'){
        const id=nodes(shape,'blip')[0]?.getAttributeNS(officeRelationships,'embed');
        const split=path.lastIndexOf('/')+1;
        images ??=await officeArchiveXml(archive,path.slice(0,split)+'_rels/'+path.slice(split)+'.rels');
        const src=libraryPreviews.relatedPath(path,images,id);
        const off=nodes(shape,'off')[0],ext=nodes(shape,'ext')[0];
        if(src && off && ext)libraryPreviews.picture(archive,src,2097152).then(img=>{
          if(!img)return;
          Object.assign(img.style,{left:off.getAttribute('x')/width*100+'%',top:off.getAttribute('y')/height*100+'%',
            width:ext.getAttribute('cx')/width*100+'%',height:ext.getAttribute('cy')/height*100+'%'});
          surface.prepend(img);
        }).catch(()=>{});
        continue;
      }
      if(!odf && shape.localName!=='sp' || odf && shape.localName==='notes')continue;
      const text=nodes(shape,'p').map(p=>p.textContent).join('\n');
      if(!text)continue;
      const off=nodes(shape,'off')[0],ext=nodes(shape,'ext')[0];
      const x=odf?unit(shape.getAttribute('svg:x')):Number(off?.getAttribute('x'));
      const y=odf?unit(shape.getAttribute('svg:y')):Number(off?.getAttribute('y'));
      const w=odf?unit(shape.getAttribute('svg:width')):Number(ext?.getAttribute('cx'));
      box(text,Number.isFinite(x)?x/width:0.08,Number.isFinite(y)?y/height:0.08+count*0.15,w/width || 0.8,count++);
    }
    if(!count)box('',0.08,0.1,0.8,null);
  }
  if(!root.childElementCount)throw Error('Missing pages');
  return session;
}

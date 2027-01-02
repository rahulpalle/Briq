function choosePdfImport(){
  const picker=element('input');picker.type='file';picker.accept='application/pdf,.pdf';
  const destination=folder;
  picker.onchange=()=>{if(picker.files.length && closeEditor(()=>importWorkspaceSelection([...picker.files],destination,false)))void importWorkspaceSelection([...picker.files],destination,false);};
  picker.click();
}
// The PDF remains an immutable binary. Page notes and highlights travel with the Briq file.
let pdfLibrary;
async function pdfEngine(){
  if(!pdfLibrary)pdfLibrary=import('./vendor/pdf/pdf.min.mjs').then(engine=>{
    engine.GlobalWorkerOptions.workerSrc=new URL('/vendor/pdf/pdf.worker.min.mjs',location.origin).href;
    return engine;
  }).catch(error=>{pdfLibrary=undefined;throw error;});
  return pdfLibrary;
}
function validPdfMarks(content){
  return Array.isArray(content?.annotations) && content.annotations.every(mark=>
    typeof mark?.id==='string' && Number.isInteger(mark.page) && mark.page>0 &&
    ['note','highlight'].includes(mark.kind) && typeof mark.text==='string' &&
    Array.isArray(mark.rects) && mark.rects.every(rect=>Array.isArray(rect) && rect.length===4 && rect.every(v=>Number.isFinite(v)&&v>=0&&v<=1))
  );
}
function openPdfReader(file,surface,form){
  surface.classList.add('pdf-reader');
  const toolbar=element('div','','app-ribbon pdf-tools');
  toolbar.ariaLabel='PDF controls';
  const sheet=element('section','','pdf-document'),board=element('div','','pdf-sheet'),notice=element('p','','pdf-notice');
  notice.setAttribute('role','status');
  const notes=element('section','','pdf-notes');notes.hidden=true;notes.ariaLabel='PDF annotations';
  surface.append(toolbar,notice,sheet,notes);sheet.append(board);
  const annotations=structuredClone(file.content?.annotations || []);
  const params=window.workspaceRoute?.paramsFromLocation(location) || new URL(location.href).searchParams;
  const initialPage=params.get('file')===file.id?Number(params.get('pdfPage')):1;
  surface.dataset.page=String(initialPage || 1);
  let doc,loader,engine,renderJob,textJob,disposed=false,version=0,page=1,lastWidth=-1,textLayer,marks,selection,ready=false;
  const previous=ribbonTool('Previous page','previous',()=>go(page-1)),next=ribbonTool('Next page','next',()=>go(page+1));
  const number=element('input');number.type='number';number.min='1';number.value='1';number.ariaLabel='Page number';
  number.onchange=()=>go(Number(number.value));number.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();go(Number(number.value));number.select();}};
  const pages=element('span','/ …','pdf-page-count');
  const annotate=ribbonTool('Highlight selected text','drawing',addHighlight);
  annotate.onpointerdown=e=>e.preventDefault();
  const add=ribbonTool('Add page note','note',addNote),toggle=ribbonTool('Annotations','message',()=>showNotes(notes.hidden));
  const copy=ribbonTool('Copy page location','link',async()=>{
    const url=new URL(window.workspaceRoute?.hrefFromParams({file:file.id,pdfPage:String(page)}) || ('/?file='+encodeURIComponent(file.id)+'&pdfPage='+page), location.origin);
    try{await navigator.clipboard.writeText(url.href);notice.textContent='Page location copied.';notice.hidden=false;}
    catch{await workspaceDialog('Page location',{value:url.href,action:'Done'});}
  });
  toolbar.append(previous,number,pages,next,annotate,add,toggle,copy);
  const find=ribbonTool('Find in PDF','find',()=>setFindOpen(findBar.hidden));
  const findBar=element('div','','pdf-find'),query=element('input'),found=element('span');
  found.setAttribute('role','status');query.type='search';query.ariaLabel='Find in PDF';query.placeholder='Find in PDF';
  const backHit=ribbonTool('Previous matching page','previous',()=>stepResult(-1)),nextHit=ribbonTool('Next matching page','next',()=>stepResult(1));
  findBar.append(query,found,backHit,nextHit,ribbonTool('Close PDF search','close',()=>setFindOpen(false)));findBar.hidden=true;
  toolbar.prepend(find);toolbar.after(findBar);
  const pageTexts=new Map();let hits=[],queryToken=0,findTimer,returnFocus;
  function setFindOpen(open){
    findBar.hidden=!open;find.setAttribute('aria-expanded',String(open));
    if(open){if(!findBar.contains(document.activeElement))returnFocus=document.activeElement;query.focus();query.select();}
    else {++queryToken;clearTimeout(findTimer);query.value='';hits=[];found.textContent='';paintSearch();(returnFocus?.isConnected?returnFocus:find).focus({preventScroll:true});}
  }
  function findShortcut(event){
    if((event.metaKey || event.ctrlKey) && event.key.toLowerCase()==='f'){
      event.preventDefault();event.stopPropagation();setFindOpen(findBar.hidden);
    }else if(event.key==='Escape' && !findBar.hidden && findBar.contains(event.target)){event.preventDefault();setFindOpen(false);}
  }
  document.addEventListener('keydown',findShortcut,true);
  query.oninput=()=>{clearTimeout(findTimer);const token=++queryToken;findTimer=setTimeout(()=>findText(token),120);};
  query.onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();stepResult(event.shiftKey?-1:1);}};
  function stepResult(dir){
    if(!hits.length)return;
    const i=hits.indexOf(page);go(hits[(i<0?(dir>0?0:hits.length-1):i+dir+hits.length)%hits.length]);paintSearch();
  }
  function paintSearch(){
    const term=query.value.trim().toLocaleLowerCase();
    if(textLayer)for(const node of textLayer.querySelectorAll('span'))node.classList.toggle('pdf-find-hit',Boolean(term && !findBar.hidden && node.textContent.toLocaleLowerCase().includes(term)));
    backHit.disabled=nextHit.disabled=hits.length<2;
  }
  async function findText(token){
    const term=query.value.trim().toLocaleLowerCase();hits=[];found.textContent='';
    if(!doc || !term){paintSearch();return;}
    found.textContent='Searching…';
    try{
      for(let n=1;n<=doc.numPages;n++){
        if(!pageTexts.has(n)){
          const p=await doc.getPage(n),content=await p.getTextContent();
          if(disposed || token!==queryToken)return;
          pageTexts.set(n,content.items.map(item=>item.str || '').join(' ').replace(/\s+/g,' ').toLocaleLowerCase());
        }
        if(pageTexts.get(n).includes(term))hits.push(n);
      }
      if(disposed || token!==queryToken)return;
      found.textContent=hits.length===1?'1 page':hits.length+' pages';
      if(hits.length && !hits.includes(page))go(hits[0]);paintSearch();
    }catch(error){if(!disposed && token===queryToken)found.textContent='Search unavailable';}
  }
  function showNotes(open){notes.hidden=!open;toggle.setAttribute('aria-expanded',String(open));}
  showNotes(false);
  function state(){
    previous.disabled=!doc || page<=1;next.disabled=!doc || page>=doc.numPages;
    number.disabled=!doc;copy.disabled=!doc;number.value=String(page);number.max=String(doc?.numPages || 1);
    pages.textContent='/ '+(doc?.numPages || '…');annotate.disabled=!ready || !selection;add.disabled=!ready;
    toggle.title=annotations.length+' annotations';
  }
  surface.goToPage=go;
  function go(value){
    if(!doc || !Number.isInteger(value)){number.value=String(page);return;}
    const target=Math.max(1,Math.min(doc.numPages,value));
    number.value=String(target);if(target===page)return;
    page=target;surface.dataset.page=String(page);workspaceNavigation.changed();selection=null;sheet.scrollTop=0;draw();
  }
  function markChanged(){
    form.dispatchEvent(new Event('input',{bubbles:true}));paintMarks();drawNotes();state();
  }
  function drawNotes(){
    notes.replaceChildren();
    const head=element('header');head.append(element('h3','Annotations'),ribbonTool('Close annotations','close',()=>showNotes(false)));notes.append(head);
    if(!annotations.length)notes.append(element('p','No annotations yet.'));
    for(const mark of annotations.slice().sort((a,b)=>a.page-b.page)){
      const row=element('div','','pdf-note-row');
      const open=button('Page '+mark.page,()=>go(mark.page));open.title='Go to page '+mark.page;
      row.append(open,element('span',mark.text),ribbonTool('Remove annotation','trash',()=>{
        const i=annotations.findIndex(item=>item.id===mark.id);if(i>=0){annotations.splice(i,1);markChanged();}
      }));notes.append(row);
    }
  }
  function paintMarks(){
    if(!marks)return;marks.replaceChildren();
    for(const mark of annotations.filter(item=>item.page===page))for(const [x,y,w,h] of mark.rects){
      const rect=element('span');rect.style.cssText='left:'+x*100+'%;top:'+y*100+'%;width:'+w*100+'%;height:'+h*100+'%';marks.append(rect);
    }
  }
  function captureSelection(){
    const selected=document.getSelection();selection=null;
    if(ready && selected?.rangeCount && !selected.isCollapsed){
      const range=selected.getRangeAt(0);
      if(textLayer?.contains(range.commonAncestorContainer)){
        const bounds=board.getBoundingClientRect(),text=selected.toString().trim();
        const rects=Array.from(range.getClientRects()).filter(r=>r.width>0 && r.height>0).map(r=>{
          const clamp=v=>Math.max(0,Math.min(1,v));
          const x=clamp((r.left-bounds.left)/bounds.width),y=clamp((r.top-bounds.top)/bounds.height);
          return [x,y,Math.min(1-x,clamp(r.width/bounds.width)),Math.min(1-y,clamp(r.height/bounds.height))];
        }).filter((r,i,a)=>r[2]>0 && r[3]>0 && a.findIndex(s=>s.every((v,k)=>Math.abs(v-r[k])<.0001))===i);
        if(text && rects.length)selection={text,rects};
      }
    }
    state();
  }
  function addHighlight(){
    if(!selection)return;
    annotations.push({id:crypto.randomUUID(),page,kind:'highlight',...selection});
    document.getSelection()?.removeAllRanges();selection=null;showNotes(true);markChanged();
  }
  async function addNote(){
    const target=page,note=await workspaceDialog('Page note',{value:'',action:'Add note',cancel:true});
    if(!disposed && note?.trim()){annotations.push({id:crypto.randomUUID(),page:target,kind:'note',text:note.trim(),rects:[]});showNotes(true);markChanged();}
  }
  async function draw(){
    if(!doc || !sheet.clientWidth || disposed)return;
    const seq=++version;ready=false;selection=null;state();renderJob?.cancel();textJob?.cancel();
    try{
      const pageObject=await doc.getPage(page);if(seq!==version || disposed)return;
      const base=pageObject.getViewport({scale:1}),scale=Math.min(2,Math.max(1,Math.min(860,sheet.clientWidth-24))/base.width);
      const viewport=pageObject.getViewport({scale}),canvas=element('canvas'),dpr=Math.min(2,devicePixelRatio||1);
      canvas.width=Math.ceil(viewport.width*dpr);canvas.height=Math.ceil(viewport.height*dpr);
      board.style.width=viewport.width+'px';board.style.height=viewport.height+'px';
      board.style.setProperty('--total-scale-factor',scale*pageObject.userUnit);
      textLayer=element('div','','pdf-text');marks=element('div','','pdf-marks');marks.ariaHidden='true';
      board.replaceChildren(canvas,marks,textLayer);
      renderJob=pageObject.render({canvasContext:canvas.getContext('2d'),viewport,transform:[dpr,0,0,dpr,0,0]});
      textJob=new engine.TextLayer({textContentSource:pageObject.streamTextContent(),container:textLayer,viewport});
      const paint=renderJob.promise.then(()=>{if(seq===version && !disposed)notice.hidden=true;});
      await Promise.all([paint,textJob.render()]);
      if(seq!==version || disposed)return;notice.hidden=true;ready=true;paintMarks();paintSearch();state();
    }catch(error){if(seq===version && !disposed){notice.hidden=false;notice.textContent='Could not display this page. '+error.message;}}
  }
  const size=new ResizeObserver(()=>{if(sheet.clientWidth!==lastWidth){lastWidth=sheet.clientWidth;draw();}});size.observe(sheet);
  document.addEventListener('selectionchange',captureSelection);state();drawNotes();showOfficeOpening(notice,'Opening PDF…');
  (async()=>{
    try{
      const [reader,bytes]=await Promise.all([pdfEngine(),savedOfficeBlob(file).then(blob=>blob.arrayBuffer())]);
      if(disposed)return;
      engine=reader;
      notice.textContent='Preparing PDF…';
      const root=new URL('/vendor/pdf/',location.origin).href;
      loader=engine.getDocument({data:bytes,cMapUrl:root+'cmaps/',cMapPacked:true,standardFontDataUrl:root+'standard_fonts/',wasmUrl:root+'wasm/',iccUrl:root+'iccs/',isEvalSupported:false});
      loader.onPassword=async(update,reason)=>{const value=await workspaceDialog(reason===2?'Incorrect PDF password. Try again.':'PDF password',{value:'',inputType:'password',cancel:true});if(!disposed){if(value!==null)update(value);else {notice.textContent='This PDF is locked.';await loader.destroy();}}};
      doc=await loader.promise;if(disposed)return;page=Math.min(doc.numPages,Math.max(1,Number.isInteger(initialPage)?initialPage:1));await draw();
    }catch(error){if(!disposed)notice.textContent='Could not open this PDF. '+error.message;}
  })();
  return {content:()=>({annotations}),dispose:()=>{disposed=true;++version;size.disconnect();clearTimeout(findTimer);++queryToken;document.removeEventListener('keydown',findShortcut,true);document.removeEventListener('selectionchange',captureSelection);renderJob?.cancel();textJob?.cancel();loader?.destroy().catch(()=>{});}};
}

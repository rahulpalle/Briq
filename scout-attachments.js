// Scout previews never turn a cached download back into a model input.
// Workspace files resolve against current access. Uploads live only in this
// browser, keyed by account, chat, turn and position (never by filename).
const scoutAttachmentViews=(()=>{
  const account=window.briqIdentity?.id || window.betaAccount?.id || 'local';
  let database;
  function store(mode){
    database??=new Promise((resolve,reject)=>{
      const open=indexedDB.open('briq.scout-uploads.'+account,1);
      open.onupgradeneeded=()=>open.result.createObjectStore('files').createIndex('age',['at','size']);
      open.onerror=()=>reject(open.error);
      open.onsuccess=()=>resolve(open.result);
    });
    return database.then(db=>db.transaction('files',mode).objectStore('files'));
  }
  const recent=new Map();
  const retention=30*86400000;
  function remember(thread,id,sources){
    const uploads=[];
    sources.forEach(({original:blob},i)=>{
      if(!blob)return;
      const key=[thread,id,i];
      uploads.push({key,blob});
      recent.set(JSON.stringify(key),blob);
      if(recent.size>4)recent.delete(recent.keys().next().value);
    });
    if(!uploads.length)return;
    store('readwrite').then(files=>{
      const at=Date.now();
      for(const {blob,key} of uploads)files.put({blob,at,size:blob.size},key);
      files.transaction.oncomplete=()=>{
        for(const {key} of uploads)recent.delete(JSON.stringify(key));
      };
      // Bound the cache without reading the bodies of old files.
      let total=0;
      files.index('age').openKeyCursor(null,'prev').onsuccess=event=>{
        const cursor=event.target.result;
        if(!cursor)return;
        total+=cursor.key[1];
        if(total>256*1024*1024 || cursor.key[0]<at-retention)files.delete(cursor.primaryKey);
        cursor.continue();
      };
    }).catch(()=>{}); // A failed cache write leaves the most recent uploads in memory.
  }
  function forget(thread){
    for(const key of recent.keys())if(JSON.parse(key)[0]===thread)recent.delete(key);
    store('readwrite').then(files=>files.delete(IDBKeyRange.bound([thread],[thread,[]]))).catch(()=>{});
  }
  async function uploaded(key){
    const blob=recent.get(JSON.stringify(key));
    if(blob)return blob;
    const files=await store('readonly');
    return new Promise((resolve,reject)=>{
      const request=files.get(key);
      request.onsuccess=()=>resolve(request.result?.at>=Date.now()-retention?request.result.blob:null);
      request.onerror=()=>reject(request.error);
    });
  }

  function info(s){
    if(s.plugin)return null;
    const media=s.original?.type.split('/')[0];
    const type=s.file?.type || s.fileType || (s.matrix?'Sheet':media==='image'?'Image':media==='video'?'Video':'Text');
    return {type,size:s.original?.size};
  }
  function versions(messages){
    return messages.flatMap(m=>Array.isArray(m.attachmentInfo)?m.attachmentInfo.map((item,i)=>{
      const id=m.sources?.[i]?.fileId;
      const file=id && scoutStoredFile(id);
      return file && [file.name,file.updated,file.officeBlob];
    }):[]);
  }

  function describe(item){
    const format={Sheet:'Spreadsheet',Doc:'Document',Slide:'Presentation',PDF:'PDF',Image:item.ext.toUpperCase()+' image',
      Video:'Video',Text:'Text file',Snippet:'Markdown'}[item.type] || item.type;
    const bytes=item.size;
    if(item.missing)return format+' · Preview only';
    if(!Number.isFinite(bytes))return format;
    const size=bytes<1024?bytes+' B':bytes<1048576?Math.round(bytes/1024)+' KB':(bytes/1048576).toFixed(1)+' MB';
    return format+' · '+size;
  }
  function fileIcon(type){
    if(type==='PDF')return element('span','PDF','scout-pdf-icon');
    if(type==='Image'){
      const icon=outlineIcon('picture');
      icon.classList.add('scout-image-icon');
      return icon;
    }
    return workspaceAppIcon(types[type]?.[0] || (type==='Video'?'video':'doc'));
  }
  function current(item){
    const file=scoutStoredFile(item.source.fileId);
    if(!file || file.updated!==item.updated)throw Error('File unavailable');
    return file;
  }
  function attachment(source,metadata,key){
    const {name,fileId}=source;
    const file=fileId && scoutStoredFile(fileId);
    const ext=file?.officeExtension || name.split('.').pop().toLowerCase();
    return {...metadata,name,ext,key,source,updated:file?.updated};
  }
  async function original(item){
    if(item.source.fileId){
      const file=current(item);
      if(file.sharedDocument || existingSharedId(file))return;
      if(file.officeBlob)return savedOfficeBlob(file);
      if(file.responseSourceForm)return buildResponseWorkbook(await linkedFormRows(file));
      const format=nativeExport[file.type];
      if(format)return format[3](file);
      const [,,mime,data]=exportFormat(file);
      if(data!=null)return new Blob([data],{type:mime});
      return;
    }
    return item.key?uploaded(item.key):item.source.original;
  }
  function download(item){
    const control=iconButton('Download '+item.name,'export',async()=>{
      control.disabled=true;
      try{
        const data=await original(item);
        if(!data)throw Error('Unavailable');
        let name=item.name;
        if(item.source.fileId){
          const file=current(item);
          const ext=file.officeExtension || nativeExport[file.type]?.[1] || exportFormat(file)[1];
          if(!name.toLowerCase().endsWith('.'+ext))name+='.'+ext;
        }
        downloadFile(name,data.type || 'application/octet-stream',data);
      }catch{
        $('assistant-status').textContent='The original file is unavailable on this device.';
      }finally{control.disabled=false;}
    });
    control.classList.add('scout-file-download');
    return control;
  }

  // Read formatted values only for the visible part of the first visible sheet.
  async function worksheet(item,file,blob,full){
    const rows=full?100:8,cols=full?24:5;
    let values=item.source.matrix || [],styles,grid,range;
    if(blob && ['xlsx','xls','ods'].includes(item.ext)){
      const lib=await chartLibrary('workbook');
      const book=lib.read(await blob.arrayBuffer(),{type:'array',cellStyles:true,sheetRows:rows});
      const name=book.SheetNames.find((_,i)=>!book.Workbook?.Sheets?.[i]?.Hidden);
      grid=book.Sheets[name];
      if(!grid)throw Error('No visible worksheet');
      if(grid['!ref'])range=lib.utils.decode_range(grid['!ref']).e;
    }else if(file){
      values=file.responseSourceForm?await linkedFormRows(file):libraryPreviews.sheetPreviewValues(file,rows,cols);
      if(!file.officeBlob && file.content)styles=workbookSheets(file.content).find(sheet=>!sheet.hidden)?.styles;
    }
    const height=Math.min(rows,Math.max(full?8:6,range?range.r+1:values.length));
    const width=Math.min(cols,Math.max(4,range?range.c+1:Math.max(0,...values.slice(0,rows).map(row=>row?.length || 0))));
    const table=element('span','','scout-worksheet');
    table.style.setProperty('--cols',width);
    table.style.setProperty('--rows',height);
    for(let r=-1;r<height;r++){
      for(let c=-1;c<width;c++){
        if(r<0 || c<0){
          table.append(element('span',c<0?(r<0?'':String(r+1)):columnName(c),'scout-axis'));
          continue;
        }
        const address=columnName(c)+(r+1),cell=grid?.[address],style=styles?.[address];
        const value=grid?cell?.w ?? cell?.v ?? (cell?.f?'='+cell.f:''):values[r]?.[c];
        const node=element('span',String(value ?? '').slice(0,256));
        const fill=style?.fill || (cell?.s?.fgColor?.rgb && '#'+cell.s.fgColor.rgb.slice(-6));
        if(/^#[0-9a-f]{6}$/i.test(fill))node.style.backgroundColor=fill;
        if(/^#[0-9a-f]{6}$/i.test(style?.color))node.style.color=style.color;
        if(style?.bold || r===0)node.style.fontWeight='650';
        if(style?.italic)node.style.fontStyle='italic';
        if(style?.align)node.style.textAlign=style.align;
        else if(cell?.t==='n' || /^-?[$€£]?\d[\d.,%]*$/.test(value))node.style.textAlign='right';
        table.append(node);
      }
    }
    return table;
  }

  async function paint(item,target,full=false){
    const {source,type,ext}=item;
    const file=source.fileId && current(item);
    const shared=file && (file.sharedDocument || existingSharedId(file));
    let blob,preview;
    if(!shared && (!file || file.officeBlob)){
      blob=await original(item).catch(()=>null);
      if(blob)item.size=blob.size;
      else if(!file){
        item.missing=true;
        target.closest('.scout-file-card,.scout-file-viewer')?.querySelector('.scout-file-download')?.remove();
        if(!source.text && !source.matrix)throw Error('Missing original');
      }
    }
    if(!target.isConnected)return;
    const signal=AbortSignal.timeout(30000);
    if(shared){
      preview=await libraryPreviews.load(file,signal,true);
    }else if(type==='Sheet'){
      preview=await worksheet(item,file,blob,full);
    }else if(blob && (type==='PDF' || type==='Image')){
      return mailAttachmentPreview({name:item.name,kind:type==='PDF'?'pdf':'picture',page:1,load:()=>blob},target,full);
    }else if(blob && type==='Video'){
      const video=element('video');
      video.controls=full;
      video.muted=true;
      video.playsInline=true;
      video.preload='metadata';
      video.src=URL.createObjectURL(blob);
      target.replaceChildren(video);
      return;
    }else if(blob && file?.officeBlob){
      preview=await libraryPreviews.packagePage(blob,file,signal,true);
    }else if(file){
      preview=await libraryPreviews.load(file,signal,true);
    }else if(blob && Object.hasOwn(scoutOfficeUploads,ext)){
      preview=await libraryPreviews.packagePage(blob,{type,ext},signal,false);
    }else if(blob && type==='Text' && !['sync','syncfile'].includes(ext)){
      preview=element('pre',await blob.slice(0,full?blob.size:1800).text());
    }
    if(!preview && source.text && !source.reattach && !source.fileId && !['Image','Video'].includes(type))
      preview=element('pre',source.text);
    if(!preview)throw Error('No preview');
    target.replaceChildren(preview);
  }
  function clearMedia(root){
    for(const video of root.querySelectorAll('.scout-file-preview video')){
      URL.revokeObjectURL(video.src);
      video.removeAttribute('src');
      video.load();
    }
  }
  function surface(item){
    const preview=element('span','','scout-file-preview library-card-preview');
    preview.dataset.type=item.type;
    preview.append(fileIcon(item.type));
    return preview;
  }
  function render(item,target,full=false){
    return paint(item,target,full).catch(()=>{
      target.replaceChildren(element('span',item.missing?'Original unavailable on this device':'Preview unavailable','scout-file-unavailable'));
    });
  }
  function iconButton(label,icon,run){
    const control=button('',run,'scout-file-action');
    control.title=label;
    control.setAttribute('aria-label',label);
    control.append(outlineIcon(icon));
    return control;
  }
  function header(item){
    const bar=element('div','','scout-file-head');
    const title=element('strong',item.name);
    title.title=item.name;
    bar.append(fileIcon(item.type),title);
    return bar;
  }
  function canDownload(item){
    if(!item.source.fileId)return !item.missing && !!(item.key || item.source.original);
    const file=scoutStoredFile(item.source.fileId);
    return file && !file.sharedDocument && !existingSharedId(file);
  }
  function expand(item){
    closePopover();
    const dialog=element('dialog','','scout-file-viewer');
    dialog.setAttribute('aria-label','Preview '+item.name);
    const bar=header(item),target=surface(item);
    if(canDownload(item))bar.append(download(item));
    bar.append(iconButton('Close preview','close',()=>dialog.close()));
    dialog.append(bar,target);
    document.body.append(dialog);
    dialog.addEventListener('close',()=>{clearMedia(dialog);dialog.remove();},{once:true});
    dialog.addEventListener('click',event=>{
      if(event.target!==dialog)return;
      const rect=dialog.getBoundingClientRect();
      if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom)dialog.close();
    });
    dialog.showModal();
    void render(item,target,true);
  }

  let popover;
  function closePopover(){
    if(!popover)return;
    const {panel,anchor,controller}=popover;
    popover=null;
    controller.abort();
    anchor.setAttribute('aria-expanded','false');
    clearMedia(panel);
    panel.remove();
  }
  function peek(anchor,item){
    const same=popover?.anchor===anchor;
    closePopover();
    if(same)return;
    const rect=anchor.closest('.assistant-context-tab').getBoundingClientRect();
    if(rect.top<165)return expand(item);
    const panel=element('div','','scout-file-peek');
    const controller=new AbortController();
    popover={panel,anchor,controller};
    const bar=header(item),target=surface(item);
    bar.append(iconButton('Expand preview','expandPreview',()=>expand(item)),
      iconButton('Close preview','close',()=>{closePopover();anchor.focus({preventScroll:true});}));
    panel.append(bar,target);
    panel.popover='manual';
    panel.setAttribute('role','dialog');
    panel.setAttribute('aria-label','Preview '+item.name);
    panel.style.bottom=(innerHeight-rect.top+8)+'px';
    panel.style.maxHeight=(rect.top-16)+'px';
    document.body.append(panel);
    panel.showPopover();
    panel.style.left=Math.max(8,Math.min(rect.left,innerWidth-panel.offsetWidth-8))+'px';
    anchor.setAttribute('aria-expanded','true');
    const {signal}=controller;
    const outside=event=>{
      if(!panel.contains(event.target) && !anchor.contains(event.target))closePopover();
    };
    document.addEventListener('pointerdown',outside,{capture:true,signal});
    document.addEventListener('focusin',outside,{signal});
    document.addEventListener('keydown',event=>{
      if(event.key==='Escape'){
        event.stopPropagation();
        closePopover();
        anchor.focus({preventScroll:true});
      }
    },{capture:true,signal});
    window.addEventListener('resize',closePopover,{signal});
    $('assistant-attachments').addEventListener('scroll',closePopover,{signal});
    bar.querySelector('button').focus({preventScroll:true});
    void render(item,target);
  }
  function chip(source){
    const item=attachment({...source,fileId:source.file?.id},info(source));
    const control=button('',()=>peek(control,item),'scout-file-chip');
    control.setAttribute('aria-label','Preview '+item.name);
    control.setAttribute('aria-expanded','false');
    control.setAttribute('aria-haspopup','dialog');
    control.title=item.name;
    if(source.image){
      const thumb=element('img');
      thumb.src=source.image;
      thumb.alt='';
      control.append(thumb);
    }else control.append(fileIcon(item.type));
    control.append(element('span',item.name));
    return control;
  }

  // Rebuilding the conversation can replace many cards at once. Only read
  // visible files and limit simultaneous PDF and workbook decoding.
  const waiting=new WeakMap(),queue=[];
  let active=0;
  function drain(){
    while(queue.length && active<2){
      const target=queue.shift();
      if(!target.isConnected)continue;
      const {item,detail}=waiting.get(target);
      active++;
      render(item,target).finally(()=>{
        detail.textContent=describe(item);
        active--;
        drain();
      });
    }
  }
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries)if(isIntersecting){
      observer.unobserve(target);
      queue.push(target);
    }
    drain();
  },{rootMargin:'100px'});
  function reset(){
    observer.disconnect();
    queue.length=0;
    clearMedia($('assistant-thread'));
  }
  function cards(entry,thread,message,names){
    if(!Array.isArray(message.attachmentInfo))return names;
    const grid=element('div','','scout-file-grid');
    const labels=names.filter((name,index)=>{
      const metadata=message.attachmentInfo[index],source=message.sources?.[index];
      if(typeof name!=='string' || !metadata || !source || source.plugin || source.name!==name || index>=4)return true;
      const item=attachment(source,metadata,[thread,message.id,index]);
      const card=element('div','','scout-file-card');
      const open=button('',()=>expand(item),'scout-file-open');
      open.setAttribute('aria-label','Preview '+name);
      open.title=name;
      const target=surface(item);
      target.setAttribute('aria-hidden','true');
      const icon=element('span','','scout-file-expand');
      icon.append(outlineIcon('expandPreview'));
      const footer=element('span','','scout-file-footer');
      const detail=element('span',describe(item));
      const label=element('span');
      label.append(element('strong',name),detail);
      footer.append(fileIcon(item.type),label);
      open.append(target,icon,footer);
      card.append(open);
      if(canDownload(item))card.append(download(item));
      grid.append(card);
      waiting.set(target,{item,detail});
      observer.observe(target);
      return false;
    });
    if(grid.childElementCount)entry.prepend(grid);
    return labels;
  }
  return {info,versions,remember,forget,chip,closePopover,cards,reset};
})();

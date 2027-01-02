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
  const readPreviews=new Map();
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
    return store('readwrite').then(files=>{
      const at=Date.now(),saved=Promise.withResolvers();
      for(const {blob,key} of uploads)files.put({blob,at,size:blob.size},key);
      files.transaction.oncomplete=()=>{
        for(const {key} of uploads)recent.delete(JSON.stringify(key));
        saved.resolve(true);
      };
      files.transaction.onabort=()=>saved.resolve(false);
      // Bound the cache without reading the bodies of old files.
      let total=0;
      files.index('age').openKeyCursor(null,'prev').onsuccess=event=>{
        const cursor=event.target.result;
        if(!cursor)return;
        total+=cursor.key[1];
        if(total>256*1024*1024 || cursor.key[0]<at-retention)files.delete(cursor.primaryKey);
        cursor.continue();
      };
      return saved.promise;
    }).catch(()=>false); // A failed cache write leaves the most recent uploads in memory.
  }
  function forget(thread){
    for(const key of recent.keys())if(JSON.parse(key)[0]===thread)recent.delete(key);
    for(const [key,preview] of readPreviews)if(preview.thread===thread)readPreviews.delete(key);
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
    const ids=new Set();
    const track=refs=>{
      if(Array.isArray(refs))for(const ref of refs)if(ref?.fileId)ids.add(ref.fileId);
    };
    for(const message of messages){
      if(Array.isArray(message.attachmentNames))message.attachmentNames.forEach((_,i)=>ids.add(message.sources?.[i]?.fileId));
      track(message.activity?.views);
      if(Array.isArray(message.worklog?.steps))for(const step of message.worklog.steps)track(step?.views);
    }
    return [...ids].map(id=>{
      const file=id && scoutStoredFile(id);
      return file && [file.name,file.updated,file.officeBlob];
    });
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
    if(item.snapshot)return item.snapshot;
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
    if(item.snapshot||item.source.fileId){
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
    if(item.source.load)return item.source.load();
    return item.key?uploaded(item.key):item.source.original;
  }
  function download(item){
    const control=iconButton('Download '+item.name,'export',async()=>{
      control.disabled=true;
      try{
        const data=await original(item);
        if(!data)throw Error('Unavailable');
        let name=item.name;
        if(item.snapshot||item.source.fileId){
          const file=current(item);
          const ext=file.officeExtension || nativeExport[file.type]?.[1] || exportFormat(file)[1];
          if(!name.toLowerCase().endsWith('.'+ext))name+='.'+ext;
        }
        downloadFile(name,data.type || 'application/octet-stream',data);
      }catch{
        control.title='The original file is unavailable on this device.';
        if(item.key)$('assistant-status').textContent=control.title;
      }finally{control.disabled=false;}
    });
    control.classList.add('scout-file-download');
    return control;
  }

  // Read formatted values only for the visible part of the first visible sheet.
  async function worksheet(item,file,blob,full){
    const rows=full?100:8,cols=full?24:5;
    let values=item.source.matrix || [],styles,grid,range;
    if(blob && !values.length && ['csv','tsv'].includes(item.ext)){
      values=parseCSV(await blob.slice(0,512*1024).text(),item.ext==='tsv'?'\t':',').slice(0,rows);
    }else if(blob && ['xlsx','xls','ods'].includes(item.ext)){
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
    return attachmentCardsUI.worksheet({values,grid,range,styles,rows,cols});
  }

  async function paint(item,target,full=false){
    const {source,type,ext}=item;
    const file=item.snapshot || source.fileId && current(item);
    const shared=file && (file.sharedDocument || existingSharedId(file));
    let blob,preview;
    if(!shared && (!file || file.officeBlob)){
      blob=await original(item).catch(()=>null);
      if(blob)item.size=blob.size;
      else if(source.load)throw Error('Preview unavailable');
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
    }else if(blob && (type==='PDF' || type==='Image' || type==='Chart' && blob.type==='image/png')){
      return mailAttachmentPreview({name:item.name,kind:type==='PDF'?'pdf':'picture',page:1,load:()=>blob},target,full);
    }else if(blob && type==='Video'){
      const video=element('video');
      video.controls=full;
      video.muted=true;
      video.playsInline=true;
      video.preload='metadata';
      video.src=URL.createObjectURL(blob);
      const release=()=>URL.revokeObjectURL(video.src);
      video.addEventListener('loadedmetadata',release,{once:true});
      video.addEventListener('error',release,{once:true});
      target.replaceChildren(video);
      return;
    }else if(blob && file?.officeBlob){
      preview=await libraryPreviews.packagePage(blob,file,signal,true);
    }else if(file){
      preview=await libraryPreviews.load(file,signal,true);
    }else if(blob && Object.hasOwn(scoutOfficeUploads,ext)){
      preview=await libraryPreviews.packagePage(blob,{type,ext},signal,false);
    }else if(blob && type==='Text' && !['sync','syncfile'].includes(ext)){
      preview=element('pre',await blob.slice(0,full?Math.min(blob.size,512*1024):1800).text());
    }
    if(!preview && source.text && !source.reattach && !source.fileId && !['Image','Video'].includes(type))
      preview=element('pre',source.text);
    if(!preview)throw Error('No preview');
    if(type==='Slide')attachmentCardsUI.themeSlide(preview);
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
  // The plot is an SVG snapshot with theme-specific axes. Repaint only
  // chart previews that have already been loaded, including an open viewer.
  const chartPreviews=new WeakMap();
  window.addEventListener('synchronous-theme',()=>{
    for(const target of document.querySelectorAll('.scout-file-preview[data-type="Chart"]')){
      const cached=chartPreviews.get(target);
      if(cached)void render(cached.item,target,cached.full);
    }
  });
  function render(item,target,full=false){
    if(item.type==='Chart')chartPreviews.set(target,{item,full});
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
    if(item.excerpt)return false;
    if(item.snapshot)return true;
    if(!item.source.fileId)return !item.missing && !!(item.key || item.source.original || item.source.load);
    const file=scoutStoredFile(item.source.fileId);
    return file && !file.sharedDocument && !existingSharedId(file);
  }
  function expand(item,openFile){
    closePopover();
    const dialog=element('dialog','','scout-file-viewer');
    dialog.setAttribute('aria-label','Preview '+item.name);
    const bar=header(item),target=surface(item);
    if(openFile)bar.append(openInIcon(button('Open in editor',()=>{dialog.close();openFile();})));
    if(canDownload(item))bar.append(download(item));
    const close=iconButton('Close preview','close',()=>dialog.close());
    close.autofocus=true;
    bar.append(close);
    dialog.append(bar,target);
    document.body.append(dialog);
    // The download control can disappear during preview loading, leaving
    // focus on the document. Keep Escape with the modal, ahead of the drawer.
    const dismiss=event=>{
      if(!dialog.open||event.key!=='Escape'||event.defaultPrevented||event.isComposing)return;
      const owner=event.target.closest?.('dialog');
      if(owner!==dialog && !(event.target===document.body && document.querySelectorAll('dialog:modal').length===1))return;
      event.preventDefault();
      event.stopPropagation();
      dialog.close();
    };
    dialog.addEventListener('close',()=>{
      window.removeEventListener('keydown',dismiss,true);
      clearMedia(dialog);
      dialog.remove();
    },{once:true});
    dialog.addEventListener('click',event=>{
      if(event.target!==dialog)return;
      const rect=dialog.getBoundingClientRect();
      if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom)dialog.close();
    });
    dialog.showModal();
    window.addEventListener('keydown',dismiss,true);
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
    const rect=anchor.closest('.assistant-context-tab,.attachment-chip').getBoundingClientRect();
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
    const parent=anchor.closest('dialog[open]') || document.body;
    parent.append(panel);
    if(parent!==document.body)parent.addEventListener('close',closePopover,{signal:controller.signal});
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
        // Keep the browser from also dismissing the draft dialog underneath.
        event.preventDefault();
        event.stopPropagation();
        closePopover();
        anchor.focus({preventScroll:true});
      }
    },{capture:true,signal});
    window.addEventListener('resize',closePopover,{signal});
    $('assistant-attachments')?.addEventListener('scroll',closePopover,{signal});
    bar.querySelector('button').focus({preventScroll:true});
    void render(item,target);
  }
  function chip(source){
    const item=attachment({...source,fileId:source.file?.id},info(source));
    return previewButton(item);
  }
  function previewButton(item){
    const {source}=item;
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

  function reset(){
    clearMedia($('assistant-thread'));
  }
  function makeCard(item,{open,openFile,label,href,tools=false}={}){
    let save;
    if(href){
      save=element('a','','scout-file-action scout-file-download');
      save.href=href;
      save.download=item.name;
      save.title='Download '+item.name;
      save.setAttribute('aria-label',item.name);
      save.append(outlineIcon('export'));
    }else if(!tools && canDownload(item))save=download(item);
    const card=attachmentCardsUI.card(item,{open:open || (()=>expand(item,openFile)),openFile,label,download:save,
      icon:fileIcon(item.type),expand:outlineIcon('expandPreview'),render:item.size>20*1024*1024?null:render});
    if(item.source.fileId)enableScoutFileDrag(card,scoutStoredFile(item.source.fileId));
    else if(item.key || item.source.original || item.source.load){
      enableScoutChatDrag(card,()=>({name:item.name,readAttachment:async()=>{
        const blob=await original(item);
        if(!blob)throw Error('Original unavailable on this device.');
        const file=new File([blob],item.name,{type:blob.type});
        const source=item.type==='Chart' && item.source.matrix
          ? {matrix:item.source.matrix,text:item.source.text,fileType:'Chart'}
          : await readScoutUpload(file);
        return {...source,original:file};
      }}));
    }
    return card;
  }
  function fromPart(part){
    const file=part.file;
    const name=part.name || file?.name || 'Attachment';
    const type=file?.type || attachmentCardsUI.kind(name,part.type);
    return attachment({name,fileId:file?.id,load:part.load,original:part instanceof Blob?part:undefined},{type,size:part.size});
  }
  // Archived meeting snapshots are already native, but need no local workspace
  // entry until the organizer chooses to edit one.
  function snapshotCard(file,options){
    const item=attachment({name:file.name},{type:file.type});
    return makeCard({...item,snapshot:file},options);
  }
  function fileCard(part,options){
    return makeCard(fromPart(part),options);
  }
  // Calendar entries, drafts and projects are live workspace items. Reuse the
  // attachment layout without treating them as downloadable files.
  function schedulePreview(record){
    const {start,date,time}=scheduleTimeParts(record);
    const page=element('span','','scout-schedule-preview');
    const week=element('span','','scout-schedule-week');
    const offset=(start.getDay()-Number(briqPreferences.get('weekStart') || 0)+7)%7;
    for(let i=0;i<7;i++){
      const day=new Date(start);
      day.setDate(start.getDate()+i-offset);
      const cell=element('span','',i===offset?'scout-schedule-selected':'');
      cell.append(element('span',day.toLocaleDateString(undefined,{weekday:'short'})),element('span',day.getDate()));
      week.append(cell);
    }
    page.append(element('span',date,'scout-result-heading'),week,element('span',time,'scout-schedule-time'));
    return {page,label:date+' · '+time};
  }
  function resultCard(target,link,open,preview=open){
    if(!link.record && !isContainer(target))return fileCard({file:target},{openFile:open});
    let name=target.title || target.name,type,icon,label;
    let page=element('span','','scout-result-page');
    if(link.record && target.type!=='draft'){
      const meeting=target.type==='meeting';
      type=meeting?'Meeting':'Calendar event';
      if(target.provider)type+=' · '+calendarNames[target.provider];
      icon=meeting?'video':'calendar';
      ({page,label}=schedulePreview(target));
    }else if(link.record){
      type='Email draft';
      icon='mail';
      page.append(element('span',target.recipient?'To '+target.recipient:'No recipient','scout-result-heading'),
        element('span',target.body?.slice(0,320) || 'No message','scout-result-body'));
    }else{
      const tasks=target.tasks || [];
      const task=link.taskId && tasks.find(t=>t.id===link.taskId);
      if(task){
        type='Task · '+target.name;
        icon='form';
        name=task.title;
        page.append(element('span',task.status || 'To do','scout-result-heading'));
        if(task.assignee)page.append(element('span',task.assignee));
        if(task.due)page.append(element('span','Due '+calendarDate(task.due).toLocaleDateString(undefined,{dateStyle:'medium'})));
      }else{
        type=target.type;
        icon=types[type][0];
        if(tasks.length){
          const done=tasks.filter(t=>t.status==='Done').length;
          page.append(element('span',tasks.length===1?(done?'Task complete':'To do'):done+' of '+tasks.length+' tasks complete','scout-result-heading'));
          for(const task of tasks.slice(0,3))page.append(element('span',(task.status==='Done'?'✓ ':'○ ')+task.title));
        }else{
          const children=files.filter(f=>f.parent===target.id && !f.trash);
          page.append(element('span',children.length?children.length+(children.length===1?' item':' items'):'Empty folder','scout-result-heading'));
          for(const file of children.slice(0,3))page.append(element('span',file.name));
        }
      }
    }
    const card=attachmentCardsUI.card({name,type},{open:preview,openFile:open,openTitle:'Open '+name,
      icon:workspaceAppIcon(icon),expand:outlineIcon('expandPreview')});
    card.querySelector('.scout-file-preview').replaceChildren(page);
    if(label)card.querySelector('.scout-file-open').setAttribute('aria-description',label);
    return card;
  }
  function fileChip(part,remove){
    const item=fromPart(part);
    const chip=element('span','','attachment-chip');
    chip.append(previewButton(item));
    if(remove)chip.append(iconButton('Remove '+item.name,'close',remove));
    return chip;
  }
  function messageItem(thread,message,index){
    const name=message.attachmentNames?.[index],source=message.sources?.[index];
    if(typeof name!=='string'||!source||source.plugin||source.name!==name)return;
    // Older conversations may have a saved file ID or excerpt but no upload cache.
    const stored=message.attachmentInfo?.[index];
    const metadata=stored || {type:scoutStoredFile(source.fileId)?.type || source.fileType ||
      (source.matrix?'Sheet':attachmentCardsUI.kind(name)),missing:!source.fileId};
    return attachment(source,metadata,stored?[thread,message.id,index]:undefined);
  }
  function cards(entry,thread,message,names){
    if(!names.length)return names;
    const grid=element('div','','scout-file-grid');
    const labels=names.filter((name,index)=>{
      const item=messageItem(thread,message,index);
      if(!item||item.name!==name)return true;
      grid.append(makeCard(item));
      return false;
    });
    if(grid.childElementCount)entry.prepend(grid);
    return labels;
  }
  // Save references only. Never copy file contents, URLs or upload bytes into the work log.
  function viewRefs(request,sources){
    if(!request.promptId||request.submission?.voice)return;
    const refs=[];
    for(const source of sources){
      if(source.plugin||source.liveEdits)continue;
      const file=source.file;
      if(file){
        if(request.scopeEditor?.routeFile?.id===file.id&&request.scopeEditor?.dirty?.())continue;
        if(!isContainer(file)&&!file.assistantChat&&file.updated!=null)
          refs.push({fileId:file.id,updated:file.updated});
      }else{
        const ref=request.uploadRefs?.get(source.previewId);
        if(ref)refs.push(ref);
      }
    }
    if(refs.length)return refs;
  }
  // Rendered pages and authorized cloud excerpts are already in memory.
  // Keep them session-only and never repeat a provider read to paint a thumbnail.
  function rememberRead(request,{name,image,text,file,handle}){
    const step=request.timeline?.steps.at(-1);
    if(!step||!request.promptId||!request.thread||request.submission?.voice||(!image&&!text))return;
    const key=crypto.randomUUID();
    const blob=image?new Blob([Uint8Array.from(atob(image.split(',')[1]),c=>c.charCodeAt(0))],{type:'image/jpeg'}):
      new Blob([text],{type:'text/plain'});
    const {app,account}=handle||{};
    readPreviews.set(key,{name,thread:request.thread.id,prompt:request.promptId,blob,app,account});
    if(readPreviews.size>32)readPreviews.delete(readPreviews.keys().next().value);
    step.views=[{preview:key,...(file&&{fileId:file.id,updated:file.updated})}];
  }
  function readPreview(ref,threadId,promptId){
    const preview=readPreviews.get(ref.preview);
    if(!preview||preview.thread!==threadId||preview.prompt!==promptId)return;
    if(ref.fileId&&scoutStoredFile(ref.fileId)?.updated!==ref.updated)return;
    if(preview.app&&(!pluginAccounts[preview.app]?.connected||pluginAccounts[preview.app]?.email!==preview.account))return;
    return preview;
  }
  function viewedItems(refs,thread,promptId){
    if(!thread||!promptId||!Array.isArray(refs))return [];
    const items=new Map();
    for(const ref of refs){
      if(ref?.preview){
        const threadId=thread.id;
        const preview=readPreview(ref,threadId,promptId);
        if(!preview)continue;
        const load=async()=>readPreview(ref,threadId,promptId)?.blob;
        const type=preview.blob.type==='image/jpeg'?'Image':'Text';
        items.set(ref.preview,attachment({name:preview.name,load},{type,excerpt:true}));
      }else if(ref?.fileId){
        const file=scoutStoredFile(ref.fileId);
        if(!file||file.updated!==ref.updated||isContainer(file)||file.assistantChat)continue;
        items.set(file.id,fromPart({file}));
      }else if(Number.isSafeInteger(ref?.index)&&ref.index>=0){
        const message=thread.content.find(m=>m.id===ref.messageId&&m.role==='user'&&
          (m.id===promptId||m.directionFor===promptId));
        if(!message?.attachmentInfo?.[ref.index]||message.sources?.[ref.index]?.fileId)continue;
        const item=messageItem(thread.id,message,ref.index);
        if(item)items.set(JSON.stringify(item.key),item);
      }
    }
    return [...items.values()];
  }
  function previewStrip(items){
    const strip=element('div','','st-previews');
    for(const item of items){
      const control=button('',()=>expand(item),'st-preview');
      control.title=item.name;
      control.setAttribute('aria-label','Preview '+item.name);
      control.setAttribute('aria-haspopup','dialog');
      const target=surface(item);
      target.setAttribute('aria-hidden','true');
      const caption=element('span','','st-preview-caption');
      caption.append(fileIcon(item.type),element('span',item.name));
      control.append(target,caption);
      strip.append(control);
      if(item.size>20*1024*1024)continue;
      attachmentCardsUI.observe(item,target,render);
    }
    return strip;
  }
  return {info,versions,remember,forget,chip,closePopover,cards,reset,fileChip,fileCard,snapshotCard,resultCard,
    viewRefs,viewedItems,previewStrip,rememberRead};
})();

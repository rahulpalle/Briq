// Private links identify files. The browser's workspace identity determines access.
const roleFileTypes=new Set(['Doc','Sheet','Slide','Drawing','Chart','Form','Note','Chat']);
function hasFileRoles(file){return (window.betaAccount || window.synchronousStaticPreview) && roleFileTypes.has(file.type) && !file.responseSourceForm;}
function fileAccountRequest(id,action,query={},data){
  // The file ID fixes the account namespace. A handle registered in a new
  // database must never inherit access to an older account's file.
  return collabRequest(action,{...query,...(!id || id[14]==='7'?{space:'files'}:{})},data);
}
function fileIdentity(id){
  if(id && id[14]!=='7')return fileAccountRequest(id,'session');
  const identify=()=>fileAccountRequest(id,'file-guest',{},{});
  return navigator.locks?navigator.locks.request('synchronous-guest-files',identify):identify();
}
async function roleRequest(action,id,data){
  if(!window.betaAccount)return fileAccountRequest(id,action,id?{id}:{},data);
  const url='/beta/shared-files?'+new URLSearchParams({action,...(id?{id}:{})});
  return (await betaRequest(url,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})).json();
}
function renderSharedLibrary(target){
  const section=element('section','','shared-drive');
  const status=element('div','','home-empty');
  status.setAttribute('role','status');
  const list=element('div','','shared-library-list');
  const toolbar=element('div','','library-toolbar file-library-toolbar');
  toolbar.setAttribute('role','group');
  toolbar.setAttribute('aria-label','Shared file controls');
  const search=element('input');
  search.type='search';
  search.placeholder='Search shared files';
  search.setAttribute('aria-label',search.placeholder);
  let items=[], role='', scope='', descending=false, layout=libraryView(), loading=false, guestId='';
  const [options,menu]=toolbarMore('View options',[['Refresh shared files',load]]);
  const fields=element('div','','drive-view-options');
  function chooseLayout(kind){
    layout=kind;
    workspaceStorage.setItem('synchronous.libraryView.Shared',kind);
    draw();
    if(menu.matches(':popover-open'))menu.hidePopover();
  }
  const quickLayout=collectionLayoutSwitch(()=>layout,chooseLayout);
  const layouts=['list','grid'].map(kind=>{
    const label=kind==='list'?'List view':'Grid view';
    const item=ribbonTool(label,kind==='list'?'libraryList':'libraryGrid',()=>chooseLayout(kind),true);
    item.classList.remove('toolbar-group-start');fields.append(item);return item;
  });
  function selectField(title,choices,change){
    const label=element('label',title,'drive-view-field'),select=element('select');
    select.setAttribute('aria-label',title);
    for(const [value,text] of choices)select.add(new Option(text,value));
    select.onchange=()=>{change(select.value);draw()};label.append(select);fields.append(label);
  }
  selectField('Shared files',[['','All shared files'],['received','Shared with you'],['owned','Shared by you']],value=>{scope=value});
  selectField('Role',[['','All roles'],['owner','Owner'],['editor','Editor'],['viewer','Viewer']],value=>{role=value});
  selectField('Sort shared files',[['asc','Name A–Z'],['desc','Name Z–A']],value=>{descending=value==='desc'});
  menu.prepend(fields);menu.classList.add('drive-options-menu');
  const copyGuest=button('Copy guest ID',async()=>{
    menu.hidePopover();
    try{await navigator.clipboard.writeText(guestId);status.textContent='Guest ID copied.';}
    catch{status.textContent=guestId;}
    status.hidden=false;
  });
  copyGuest.hidden=true;menu.append(copyGuest);
  const searchRow=toolbarSearch(search);
  toolbar.classList.add('drive-controls');
  toolbar.append(pageSearchToggle(searchRow));
  const shareable=()=>files.filter(file=>!file.trash&&!file.responseSourceForm&&(workspaceHasServer||hasFileRoles(file)));
  if(shareable().length)toolbar.append(ribbonTool('Share a file','link',()=>chooseLibraryItem('Share a file',shareable(),manageShare)));
  toolbar.append(quickLayout.group,options,menu);
  section.append(status,list);
  $('collection-actions').replaceChildren(toolbar);
  target.append(searchRow,section);
  search.oninput=draw;
  let indexedFiles,workingCopies;
  function draw(){
    if(indexedFiles!==files){
      indexedFiles=files;workingCopies=new Map();
      for(const file of files)if(!file.trash){
        const id=existingSharedId(file);
        if(id)workingCopies.set(id,file);
      }
    }
    const query=search.value.trim().toLowerCase();
    const matches=items.filter(item=>(!role || item.role===role) && (!scope || (scope==='owned'?item.role==='owner':['viewer','editor'].includes(item.role))) && item.name.toLowerCase().includes(query))
      .sort((a,b)=>libraryCollator.compare(a.name,b.name)*(descending?-1:1));
    quickLayout.sync();
    list.classList.toggle('shared-library-grid',layout==='grid');
    layouts.forEach((control,i)=>control.setAttribute('aria-pressed',String(layout===(i?'grid':'list'))));
    list.replaceChildren(...matches.map(item=>{
      const row=button('',()=>showFileAccess(null,item.id,true),'drive-shared-row');
      const title=element('span',item.name,'drive-shared-title');
      const local=workingCopies.get(item.id);
      const details=[driveFileKind(item),item.role==='owner'?'Shared by you':item.owner?'From '+item.owner:'',local?driveFolderPath(local.parent):''].filter(Boolean);
      title.append(element('small',details.join(' · ')));
      row.append(outlineIcon(types[item.type]?.[0] || 'doc'),title,element('small',item.role?item.role[0].toUpperCase()+item.role.slice(1):'Working copy'));
      return row;
    }));
    status.textContent=loading?'Loading shared files…':matches.length?'':items.length?'No matching shared files.':'No shared files yet.';
    status.hidden=!status.textContent;
    if(!loading && !matches.length){
      status.replaceChildren(driveEmptyState('link',items.length?'No matching shared files':'No shared files yet',items.length?'Try a different name or role.':'Files shared with your account appear here.'));
      if(guestId && !copyGuest.hidden)status.firstChild.append(button('Copy guest ID',()=>copyGuest.click()));
    }
  }
  async function load(){
    if(loading)return;
    loading=true;draw();
    try{
      if(!workspaceStaticPreview && !window.betaAccount){
        items=files.filter(f=>!f.trash && existingSharedId(f)).map(f=>({id:existingSharedId(f),name:f.name,type:f.type}));
        loading=false;draw();return;
      }
      const account=await fileIdentity(null);
      copyGuest.hidden=!account.guest;
      guestId=account.user;
      let after='';
      const loaded=[];
      do{
        const page=await fileAccountRequest(null,'file-list',{after});
        if(!section.isConnected)return;
        loaded.push(...page.items);
        after=page.next;
      }while(after);
      items=loaded;loading=false;draw();
    }catch(error){status.hidden=false;status.textContent=error.message;}
    finally{loading=false;}
  }
  void load();
}
function workingLink(file,user){
  if(!file)return null;
  return JSON.parse(workspaceStorage.getItem('synchronous.file-link.'+(window.betaAccount?.id || user)+'.'+file.id) || 'null');
}
function rememberWorkingLink(file,user,result,merged=false){
  const ancestor={type:file.type,name:file.name,content:file.officeBlob?undefined:file.content,note:file.note,
    officeBlob:file.officeBlob,officeExtension:file.officeExtension,...(!file.officeBlob && officeDefaults[file.type]?file:{})};
  workspaceStorage.setItem('synchronous.file-link.'+(window.betaAccount?.id || user)+'.'+file.id,JSON.stringify({id:result.id,version:result.contentVersion,ancestor,merged}));
  workspaceStorage.setItem('synchronous.shared-id.'+file.id,result.id);
}
function existingSharedId(file){
  if(!file)return null;
  const known=workspaceStorage.getItem('synchronous.shared-id.'+file.id);
  if(known)return known;
  if(window.betaAccount)return workingLink(file,window.betaAccount.email)?.id;
  // Older working copies predate the per-file index.
  const suffix='.'+file.id;
  for(let i=0;i<workspaceStorage.length;i++){
    const key=workspaceStorage.key(i);
    if(key?.startsWith('synchronous.file-link.') && key.endsWith(suffix))return JSON.parse(workspaceStorage.getItem(key))?.id;
  }
  return null;
}
async function portableFile(file){
  const base={name:file.name,type:file.type};
  if(officeDefaults[file.type]){
    const blob=file.officeBlob?await savedOfficeBlob(file):nativeExport[file.type][3](file);
    if(blob.size>2*1024*1024)throw Error('Choose a document of 2 MiB or less for a restricted link.');
    return {...base,ext:file.officeExtension || nativeExport[file.type][1],bytes:await fileBase64(blob)};
  }
  if(file.type==='Note')return {...base,content:file.content,note:portableNote(file.note)};
  if(file.type==='Chat')return {...base,content:file.content.map(messageText)};
  if(file.type==='Form')return {...base,content:portableForm(file.content)};
  if(file.type==='Chart')return {...base,content:portableReport(file.content)};
  throw Error('This file type cannot be shared.');
}
function portableNote(note){
  const {labels=[],items=[],sketch=[]}=note || {};
  return {labels,items:items.map(({id,text,done})=>({id,text,done:!!done})),sketch};
}
function portableReport(report){
  // Credentials, private source URLs and local file references stay with the publisher.
  const result={...report,source:{name:'Shared dataset'},refreshSeconds:0};
  delete result.prepBase;delete result.preparation;
  return result;
}
function portableForm(form){
  const {description='',questions=[],fields,brand}=form;
  return {description,questions,...(fields?{fields}:{}),...(brand?{brand}:{})};
}
function sharedOfficeBytes(item){
  return new Blob([Uint8Array.from(atob(item.bytes),c=>c.charCodeAt(0))],{type:'application/octet-stream'});
}
function sharedWorkingRecord(item,old){
  const draft=old?{...old,name:item.name,updated:Date.now()}:create(item.type,item.name);
  if(old && old.type!==item.type)throw Error('The working copy has a different file type.');
  if(officeDefaults[item.type]){
    if(officeExtensions[item.ext]!==item.type)throw Error('Unsupported document extension.');
    return {...draft,officeExtension:item.ext,officeExcerpt:'',officeSheetPreview:undefined};
  }
  if(item.type==='Note')Object.assign(draft,{content:item.content,note:{...draft.note,...portableNote(item.note)}});
  else if(item.type==='Form')draft.content={...draft.content,...portableForm(item.content)};
  else if(item.type==='Chat')draft.content=item.content.map(String);
  else if(item.type==='Chart')draft.content=portableReport(item.content);
  else throw Error('Unknown shared file type.');
  validateArchive({id:crypto.randomUUID(),created:new Date().toISOString(),files:[draft],records:[],apps:[],blobs:[]});
  return draft;
}
async function showFileAccess(local=null,linkId=null,openFromLibrary=false,fromUrl=false){
  linkId ||= existingSharedId(local);
  const box=element('dialog','','office-file-dialog access-dialog'),title=element('h2','Share file');
  const area=element('div','','access-controls'),status=element('p'),cancel=new AbortController();
  status.setAttribute('role','status');
  box.append(title,area,status,button('Close',()=>box.close()));document.body.append(box);
  box.addEventListener('close',()=>{cancel.abort();box.remove();},{once:true});box.showModal();
  if ((openFromLibrary || fromUrl) && linkId) {
    box.dataset.routeShared=linkId;
    box.dataset.routeMode=openFromLibrary?'shared':'sharedFile';
    workspaceNavigation.changed();
    box.addEventListener('close',workspaceNavigation.changed,{once:true});
  }
  let current,user,guest=false,conflict=false;
  function action(label,fn,host=area){
    const b=button(label,async()=>{
      if(area.inert)return;
      area.inert=true;status.textContent='';
      try{await fn();}catch(e){if(e.mergeConflict){conflict=true;draw();}status.textContent=e.message;}finally{area.inert=false;}
    });
    host.append(b);return b;
  }
  const live=()=>files.find(f=>f.id===local?.id && !f.trash);
  function checkedLocal(){
    const file=live();
    if(!file || activeEditor?.readFile?.()?.id===file.id && activeEditor.dirty())throw Error('Save your open edits first.');
    return file;
  }
  async function reload(){
    current=await roleRequest('file-open',linkId);
    if(!live())local=files.find(f=>!f.trash && workingLink(f,user)?.id===linkId);
    draw();
  }
  async function openWorkingCopy(){
    const existing=live(),base=workingLink(existing,user);
    if(existing && base?.ancestor){
      checkedLocal();
      const payload=await portableFile(existing),ancestor=await portableFile(base.ancestor);
      if(!sharedEqual(ancestor,payload)){
        const updated=await publishSharedEdits(existing,user,linkId,current);
        current=updated.saved;
      }
      if(sharedEqual(payload,current.file)){
        if(!box.open)return;
        rememberWorkingLink(existing,user,current);box.close();startSharedEdit(existing,user,current);return;
      }
    }else if(existing && base?.version===current.contentVersion){box.close();startSharedEdit(existing,user,current);return;}
    if(existing && !base?.ancestor && !await workspaceConfirm('Replace this local working copy with the latest shared version?', 'Use shared version'))return;
    if(existing && (!sharedEqual(checkedLocal(),existing) || sharedEditingSessions.get(existing.id)?.running))throw Error('Your working copy changed. Reopen the latest shared version.');
    if(!box.open)return;
    const record=sharedWorkingRecord(current.file,existing);
    if(existing)sharedEditingSessions.delete(existing.id);
    let saved;
    if(officeDefaults[record.type])saved=await commitOfficeBlob(record,existing,sharedOfficeBytes(current.file));
    else{
      if(!save(existing?files.map(f=>f.id===existing.id?record:f):[...files,record]))throw Error('Could not save the working copy.');
      saved=record;
    }
    rememberWorkingLink(saved,user,current);
    if(!box.open)return;
    box.close();startSharedEdit(saved,user,current);
  }
  function draw(){
    if(!box.open)return;
    area.replaceChildren();title.textContent=current?.file.name || local?.name || 'Shared file';
    if(!current){
      area.append(element('p','Only people you invite can open this link.'));
      action('Create restricted link',async()=>{
        const file=checkedLocal();
        current=await roleRequest('file-create',null,{file:await portableFile(file)});
        linkId=current.id;rememberWorkingLink(file,user,current);attachSharedSession(file,user,current);draw();
      });
      if(workspaceHasServer)action('Publish a snapshot',()=>{box.close();managePublishedShare(checkedLocal());});
      accountActions();
      return;
    }
    area.append(element('p',[current.role[0].toUpperCase()+current.role.slice(1),'Version '+current.contentVersion,current.role!=='owner'&&current.owner?'Shared by '+current.owner:''].filter(Boolean).join(' · ')));
    const url=new URL(location.pathname,location.origin);url.searchParams.set('sharedFile',linkId);
    const link=field('Restricted link','input',url.href,area);link.readOnly=true;
    action('Copy link',async()=>{await navigator.clipboard.writeText(url.href);status.textContent='Link copied.';});
    if(current.role==='owner'){
      const list=element('div','','access-members');area.append(list);
      list.append(element('p',current.owner+' · Owner'));
      for(const [member,role] of Object.entries(current.members)){
        const row=element('div','','access-member'),select=element('select');select.setAttribute('aria-label','Role for '+member);
        for(const value of ['viewer','editor'])select.append(new Option(value==='viewer'?'Viewer':'Editor',value));
        select.value=role;row.append(element('span',member),select);
        action('Update',()=>change(member,select.value),row);action('Remove',()=>change(member,'remove'),row);list.append(row);
      }
      const userField=field(window.betaAccount?'Member email':'Username or guest ID','input','',area);
      const roleField=field('Access','select','',area);roleField.append(new Option('Viewer','viewer'),new Option('Editor','editor'));
      action('Grant access',()=>change(userField.value,roleField.value));
    }
    if(current.role!=='viewer'){
      action(live() && workingLink(live(),user)?.version!==current.contentVersion?'Open latest shared version':'Open in editor',openWorkingCopy);
      if(live())action('Save changes to shared file',async()=>{
        const file=checkedLocal();
        current=(await publishSharedEdits(file,user,linkId,current)).saved;
        draw();status.textContent='Saved shared version '+current.contentVersion+'.';
      });
    }
    if(conflict && live() && current.role!=='viewer')action('Keep a local copy and open shared changes',async()=>{
      const file=checkedLocal();
      const localCopy={...file,id:crypto.randomUUID(),name:file.name+' (my edits)',updated:Date.now()};
      const latest=await roleRequest('file-open',linkId);
      if(latest.role==='viewer' || !sharedEqual(checkedLocal(),file))throw Error('Access or local edits changed. Reload the file.');
      if(!save([...files,localCopy],{background:true}))throw Error('Could not save a separate copy.');
      current=latest;
      const record=sharedWorkingRecord(current.file,file);
      sharedEditingSessions.delete(file.id);
      const saved=officeDefaults[file.type]?await commitOfficeBlob(record,file,sharedOfficeBytes(current.file)):
        save(files.map(f=>f.id===file.id?record:f)) && record;
      if(!saved)throw Error('Your edits were retained in the separate local copy.');
      rememberWorkingLink(saved,user,current);box.close();startSharedEdit(saved,user,current);
    });
    action('View file',async()=>{
      const item=current.file;
      if(officeDefaults[item.type]){
        status.textContent='Preparing preview…';
        const pdf=await officePreviewPdf(sharedOfficeBytes(item),item.ext,cancel.signal);
        if(box.open){showOfficePrintPreview(pdf,item.name);status.textContent='';}
      }else{
        const draft=sharedWorkingRecord(item);
        const preview=element('pre',item.type==='Chart'?chartReportText(draft.content):item.type==='Form'?[draft.content.description,...draft.content.questions].join('\n'):
          item.type==='Note'?[draft.content,...draft.note.items.map(v=>(v.done?'☑ ':'☐ ')+v.text)].join('\n'):draft.content.join('\n'));
        area.querySelector('pre')?.remove();area.append(preview);
      }
    });
    action('Reload shared version',reload);
    accountActions();
  }
  function accountActions(){
    if(window.betaAccount || linkId && linkId[14]!=='7')return;
    if(guest){
      action('Copy guest ID',async()=>{try{await navigator.clipboard.writeText(user);status.textContent='Guest ID copied.';}catch{status.textContent=user;}});
      action('Sign in with a username',()=>{guest=false;current=null;return start(null);});
      return;
    }
    action('Sign out @'+user,async()=>{
      await fileAccountRequest(linkId,'logout',{},{});
      for(const [id,session] of sharedEditingSessions)if(session.user===user && session.id[14]==='7'){
        sharedEditStatus(id,'Shared · Signed out');sharedEditingSessions.delete(id);
      }
      current=null;user=null;await start(null);
    });
  }
  async function change(member,role){
    current=await roleRequest('file-access',linkId,{revision:current.revision,member,role});draw();status.textContent='Access updated.';
  }
  async function start(account){
    try{
      user=account;
      if(!box.open)return;
      if(!user){collabLogin(area,start,linkId && linkId[14]!=='7'?'Workspace account':'File sharing account',
        (action,query,data)=>fileAccountRequest(linkId,action,query,data));return;}
      linkId ||= workingLink(local,user)?.id;
      if(linkId){
        await reload();
        if(box.open && openFromLibrary && current.role!=='viewer')await openWorkingCopy();
      }else draw();
    }catch(e){area.replaceChildren();status.textContent=e.message;if(guest)accountActions();}
  }
  try{
    const identity=window.betaAccount?{user:window.betaAccount.email}:await fileIdentity(linkId);
    guest=identity.guest===true;await start(identity.user);
  }catch(e){status.textContent=e.message;}
}
function manageShare(file){
  if(hasFileRoles(file))return showFileAccess(file);
  return managePublishedShare(file);
}

const sharedEditingSessions=new Map();
function sharedEditStatus(id,message){
  const session=sharedEditingSessions.get(id);
  if(!session)return;
  session.status=message;
  const badge=document.querySelector('.shared-save-state');
  if(badge?.dataset.file===id){badge.textContent=message;badge.title=session.error || message;}
}
async function publishSharedEdits(file,user,id,first){
  const link=workingLink(file,user),local=await portableFile(file);
  const ancestor=link?.ancestor?await portableFile(link.ancestor):null;
  for(let attempt=0;attempt<5;attempt++){
    const current=attempt===0 && first?first:await roleRequest('file-open',id);
    if(current.user!==user)throw Error('The signed-in account changed. Reopen the shared link.');
    if(current.role==='viewer')throw Error('Your file access is now view only.');
    const stale=link?.merged || link?.version!==current.contentVersion;
    if(stale && !ancestor)throw Error('Open the latest shared version before publishing this legacy working copy.');
    const fileData=stale?await mergeSharedCopies(ancestor,local,current.file):local;
    try{
      const saved=sharedEqual(fileData,current.file)?current:await roleRequest('file-save',id,{revision:current.revision,file:fileData});
      const merged=!sharedEqual(local,saved.file);
      rememberWorkingLink(file,user,saved,merged);
      if(window.betaAccount)await betaFlush();
      return {saved,merged};
    }catch(e){if(e.status!==409 || attempt===4)throw e;}
  }
}
async function flushSharedEdit(id,session){
  if(session.running)return;
  session.running=true;
  try{
    while(session.pending && sharedEditingSessions.get(id)===session){
      const file=session.pending;
      const {merged}=await publishSharedEdits(file,session.user,session.id);
      if(session.pending===file)session.pending=null;
      session.error='';
      if(!session.pending)sharedEditStatus(id,merged?'Shared · Merged changes':'Shared · Saved');
    }
  }catch(e){
    session.error=e.message;
    sharedEditStatus(id,navigator.onLine?'Local copy saved · Share needs attention':'Saved locally · Waiting for connection');
  }finally{session.running=false;}
}
window.addEventListener('online',()=>{
  for(const [id,session] of sharedEditingSessions)if(session.pending)void flushSharedEdit(id,session);
});
async function checkOpenSharedFile(){
  if(document.hidden || !navigator.onLine || document.querySelector('dialog[open]'))return;
  const id=document.querySelector('.shared-save-state')?.dataset.file,session=sharedEditingSessions.get(id);
  if(!session || session.running || session.pending || session.checking || activeEditor?.dirty())return;
  session.checking=true;
  try{
    const file=files.find(f=>f.id===id),link=workingLink(file,session.user),editor=activeEditor;
    if(!file || !link)return;
    if(!window.betaAccount && session.id[14]==='7'){
      const head=await roleRequest('file-head',session.id);
      if(session!==sharedEditingSessions.get(id) || editor!==activeEditor)return;
      if(head.role==='viewer'){sharedEditStatus(id,'Shared · View only');return;}
      if(!link.merged && head.contentVersion===link.version)return;
    }
    const current=await roleRequest('file-open',session.id);
    if(editor!==activeEditor || session!==sharedEditingSessions.get(id) || !sharedEqual(file,files.find(f=>f.id===id)) ||
       session.running || session.pending || editor.dirty() || document.querySelector('dialog[open]'))return;
    if(current.role==='viewer'){sharedEditStatus(id,'Shared · View only');return;}
    if(!link.merged && current.contentVersion===link.version)return;
    if(!sharedEqual(link,workingLink(file,session.user)))return;
    if(officeDefaults[file.type] && editor.prepareQueryRefresh){
      sharedEditStatus(id,'Shared · Open latest changes');
      const next=sharedWorkingRecord(current.file,file);
      // Suppress only this incoming save. A user's edit during asynchronous disk
      // I/O must still go through the normal publish path.
      const saved=await commitOfficeBlob(next,file,sharedOfficeBytes(current.file),{background:true,sharedRefresh:true});
      rememberWorkingLink(saved,session.user,current);sharedEditStatus(id,'Shared · Up to date');return;
    }
    if(file.type!=='Note' || !sharedEqual(portableNote(file.note),current.file.note)){
      sharedEditStatus(id,'Shared · Open latest changes');return;
    }
    const next=sharedWorkingRecord(current.file,file),area=document.querySelector('.note-writing-area');
    const selection=area && [area.selectionStart,area.selectionEnd,area.selectionDirection];
    session.applyingRemote=true;
    if(!save(files.map(f=>f.id===id?next:f),{background:true}))return;
    editor.acceptAssistantFile(next);
    if(selection)area.setSelectionRange(...selection);
    rememberWorkingLink(next,session.user,current);sharedEditStatus(id,'Shared · Up to date');
  }catch(e){if(e.status===404 || e.status===403)sharedEditStatus(id,'Shared access removed');}
  finally{session.checking=false;session.applyingRemote=false;}
}
window.addEventListener('focus',checkOpenSharedFile);
document.addEventListener('visibilitychange',checkOpenSharedFile);
setInterval(checkOpenSharedFile,5000);
function trackSharedEdit(previous,next){
  const session=sharedEditingSessions.get(next.id);
  if(!session || session.applyingRemote || !previous || !(previous.name!==next.name || previous.officeBlob!==next.officeBlob ||
    JSON.stringify([previous.content,previous.note])!==JSON.stringify([next.content,next.note])))return;
  session.pending=next;sharedEditStatus(next.id,'Saving shared changes…');
  void flushSharedEdit(next.id,session);
}
function attachSharedSession(file,user,remote){
  let session=sharedEditingSessions.get(file.id);
  if(session?.user!==user || session.id!==remote.id){
    session={user,id:remote.id,status:'Shared · '+(remote.role==='owner'?'Owner':'Editor')};
    sharedEditingSessions.set(file.id,session);
  }
  if(activeEditor?.readFile?.()?.id===file.id)showSharedBadge(file,session);
}
function showSharedBadge(file,session){
  const path=$('file-path');
  if(path.querySelector('.shared-save-state'))return;
  const badge=button(session.status,()=>showFileAccess(files.find(f=>f.id===file.id),session.id,
    session.status==='Shared · Open latest changes'),'shared-save-state');
  badge.dataset.file=file.id;badge.title=session.error || session.status;
  badge.setAttribute('aria-live','polite');path.append(badge);
}
function startSharedEdit(file,user,remote){
  attachSharedSession(file,user,remote);
  openWorkspaceFile(file,false,{sharedReady:true});
}

function scoutGrantCommand(prompt){
  // A grant needs an explicit file, recipient and role. Free-form instructions never supply defaults.
  const match=/(?:^\s*(?:please\s+)?|\b(?:and|then)\s+)share\s+(.+?)\s+with\s+(\S+)\s+as\s+(?:an?\s+)?(viewer|editor)[.?!]?\s*$/i.exec(prompt);
  if(!match)return null;
  return {target:match[1].trim().replace(/^["“]|["”]$/g,''),member:match[2].replace(/^@/,'').toLowerCase(),role:match[3].toLowerCase()};
}
async function scoutGrantFile(file,grant,signal){
  if(!hasFileRoles(file))throw Error('Restricted sharing requires a signed-in workspace.');
  const user=window.betaAccount?.email || (await fileIdentity(existingSharedId(file))).user;
  if(!user)throw Error('Sign in through Share on the file, then ask Scout to grant access.');
  const local=files.find(f=>f.id===file.id && !f.trash);
  if(!local || local.updated!==file.updated)throw Error('The file changed. Review the latest version before sharing.');
  signal.throwIfAborted();
  const link=workingLink(file,user);
  let shared;
  if(link){
    const current=await roleRequest('file-open',link.id);
    if(current.role!=='owner')throw Error('Only the file owner can grant access.');
    if(link.version!==current.contentVersion)throw Error('Open the latest shared version before granting access through Scout.');
    signal.throwIfAborted();
    shared=await roleRequest('file-access',link.id,{revision:current.revision,member:grant.member,role:grant.role});
  }else{
    const item=await portableFile(file);
    signal.throwIfAborted();
    shared=await roleRequest('file-create',null,{file:item,member:grant.member,role:grant.role});
    rememberWorkingLink(file,user,shared);
    attachSharedSession(file,user,shared);
  }
  return shared;
}
async function runScoutGrant(grant,scope,attached,request,id){
  if(!assistantActionsEnabled())throw Error('Enable workspace actions in Scout settings.');
  const candidates=new Map([...(scope?.items || []),scope?.item,...attached.map(a=>a.file)].filter(f=>f && !f.trash && roleFileTypes.has(f.type)).map(f=>[f.id,f]));
  const target=grant.target.toLowerCase().replace(/^the /,'');
  let matches=[...candidates.values()].filter(f=>f.name.toLowerCase()===target);
  if(!matches.length && ['latest board snapshot','board snapshot'].includes(target)){
    matches=[...candidates.values()].filter(f=>f.planningSnapshotOf).sort((a,b)=>b.updated-a.updated).slice(0,1);
  }
  if(!matches.length && ['this file','this'].includes(target))matches=attached.some(a=>a.file)?attached.filter(a=>a.file).map(a=>a.file):[scope?.item].filter(Boolean);
  if(matches.length!==1)throw Error('Name one file in the reading scope, or attach it and say “Share this file with @username as viewer”.');
  const file=matches[0];
  if(!await workspaceConfirm('Grant '+grant.member+' '+grant.role+' access to the shared version of '+file.name+'?', 'Grant access'))return;
  request.signal.throwIfAborted();
  if(!assistantActionsEnabled())throw Error('Workspace actions were turned off.');
  request.committing=true;syncAssistantConversation();
  const shared=await scoutGrantFile(file,grant,request.signal);
  const latest=assistantConversation(id);
  if(latest)writeAssistantMessage(latest,'assistant','Granted '+grant.member+' '+grant.role+' access to '+file.name+'.',
    {links:[{id:file.id,name:file.name}],sharedFileId:shared.id});
}

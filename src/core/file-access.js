// Private links identify files. The browser's workspace identity determines access.
const roleFileTypes=new Set(['Doc','Sheet','Slide','Drawing','Chart','Form','Note','Chat']);
function hasFileRoles(file){return (window.betaAccount || window.synchronousStaticPreview || workspaceHasServer) && roleFileTypes.has(file.type) && !file.responseSourceForm;}
function fileAccountRequest(id,action,query={},data,signal){
  // The file ID fixes the account namespace. A handle registered in a new
  // database must never inherit access to an older account's file.
  const hosted=Boolean(window.synchronousStaticPreview || window.betaAccount);
  return collabRequest(action,{...query,...(hosted && (!id || id[14]==='7')?{space:'files'}:{})},data,signal);
}
async function fileShareUser(){
  if(window.betaAccount?.email)return window.betaAccount.email;
  if(window.briqIdentity?.id)return window.briqIdentity.id;
  if(workspaceHasServer && typeof ensureLocalMessagesSession==='function'){
    const session=await ensureLocalMessagesSession();
    if(session?.user)return session.user;
  }
  return null;
}
function fileInviteLabel(){
  if(window.betaAccount)return 'Member email';
  if(window.synchronousStaticPreview)return 'Username or guest ID';
  return 'Username';
}
function fileInvitePlaceholder(){
  if(window.betaAccount)return 'Email';
  if(window.synchronousStaticPreview)return 'Username or email';
  return 'Username or email';
}
function shareContactList(){
  const seen=new Set(),items=[];
  const add=(name,value,detail)=>{
    const key=String(value || '').trim().toLowerCase();
    if(!key || seen.has(key))return;
    seen.add(key);items.push({name:name || value,value:key,detail:detail || value});
  };
  try{
    for(let i=0;i<workspaceStorage.length;i++){
      const key=workspaceStorage.key(i);
      if(!key?.startsWith('briq.messageContacts.'))continue;
      for(const person of JSON.parse(workspaceStorage.getItem(key) || '[]')){
        add(person.name,person.email || person.id,person.email || person.id);
      }
    }
  }catch{}
  try{
    if(typeof crmRead==='function'){
      for(const record of crmRead()){
        if(record.kind==='person' && record.email)add(record.name,record.email,record.email);
      }
    }
  }catch{}
  return items.sort((a,b)=>a.name.localeCompare(b.name));
}
async function roleRequest(action,id,data,query={},signal){
  if(!window.betaAccount)return fileAccountRequest(id,action,{...(id?{id}:{}),...query},data,signal);
  const url='/beta/shared-files?'+new URLSearchParams({action,...(id?{id}:{}),...query});
  return (await betaRequest(url,data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),signal}:{signal})).json();
}
const sharedActivityKey='synchronous.shared-activity';
function updateSharedActivity(items,openedId){
  if(window!==top){
    try{window.parent.updateSharedActivity?.(items,openedId);}catch{}
    return;
  }
  let previous;
  try{previous=JSON.parse(workspaceStorage.getItem(sharedActivityKey) || 'null');}catch{}
  const old=previous && typeof previous==='object' && !Array.isArray(previous)?previous:null;
  const current=items?Object.fromEntries(items.filter(file=>['viewer','editor'].includes(file.role)).map(file=>
    [file.id,old && !Object.hasOwn(old,file.id)?false:old?.[file.id]!==false])):{...old};
  if(openedId && Object.hasOwn(current,openedId))current[openedId]=true;
  try{workspaceStorage.setItem(sharedActivityKey,JSON.stringify(current));}catch{}
  briqPreferences.setActivity('Space','files',Object.values(current).filter(seen=>!seen).length);
  if(!old || !items)return;
  for(const item of items)if(current[item.id]===false && !Object.hasOwn(old,item.id))
    briqPreferences.activityNotice('shared:'+item.id,'File shared with you',item.name,{type:'Space',sharedFileId:item.id,label:item.name});
}
let checkingSharedActivity=false;
async function checkSharedActivity(){
  if(activeOrganization)return;
  if(window!==top || document.hidden || checkingSharedActivity || !workspaceHasProviderAPI ||
     !(window.briqIdentity || window.betaAccount))return;
  checkingSharedActivity=true;
  try{
    const loaded=[];
    let after='';
    do{
      const page=await fileAccountRequest(null,'file-list',{after});
      if(!Array.isArray(page.items) || page.next && page.next===after)return;
      loaded.push(...page.items);
      after=page.next;
    }while(after);
    updateSharedActivity(loaded);
  }catch{/* Shared files remain available through the existing library. */}
  finally{checkingSharedActivity=false;}
}
if(window===top){
  window.addEventListener('load',()=>{
    void checkSharedActivity();
    setInterval(()=>void checkSharedActivity(),120000);
  });
  window.addEventListener('focus',()=>void checkSharedActivity());
}
function renderSharedLibrary(target){
  if(activeOrganization)return renderOrganizationDrive(target);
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
  let items=[], role='', scope='', descending=false, layout=libraryView(), loading=false;
  const [options,menu]=toolbarMore('More file actions',[['Refresh shared files',load]]);
  const fields=element('div','','drive-view-options');
  function chooseLayout(kind){
    layout=kind;
    workspaceStorage.setItem('synchronous.libraryView.Shared',kind);
    draw();
    if(menu.matches(':popover-open'))menu.hidePopover();
  }
  const viewChoices=element('div','','drive-view-options');
  const layouts=['list','grid'].map(kind=>{
    const label=kind==='list'?'List view':'Grid view';
    const item=ribbonTool(label,kind==='list'?'libraryList':'libraryGrid',()=>chooseLayout(kind),true);
    item.classList.remove('toolbar-group-start');viewChoices.append(item);return item;
  });
  function selectField(title,choices,change){
    const label=element('label',title,'drive-view-field'),select=element('select');
    select.setAttribute('aria-label',title);
    for(const [value,text] of choices)select.add(new Option(text,value));
    select.onchange=()=>{change(select.value);draw()};label.append(select);fields.append(label);
    return select;
  }
  selectField('Shared files',[['','All shared files'],['received','Shared with you'],['owned','Shared by you']],value=>{scope=value});
  selectField('Role',[['','All roles'],['owner','Owner'],['editor','Editor'],['viewer','Viewer']],value=>{role=value});
  selectField('Sort shared files',[['asc','Name A–Z'],['desc','Name Z–A']],value=>{descending=value==='desc'}).dataset.spaceSort='';
  menu.classList.add('drive-options-menu');
  const searchRow=toolbarSearch(search);
  toolbar.classList.add('drive-controls');

  const shareable=()=>files.filter(file=>!file.trash&&!file.responseSourceForm&&(workspaceHasServer||hasFileRoles(file)));
  if(shareable().length)menu.append(ribbonTool('Share a file','link',()=>chooseLibraryItem('Share a file',shareable(),manageShare)));
  spaceToolbarMenus(toolbar,pageSearchToggle(searchRow),options,menu,fields,viewChoices);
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
    list.classList.toggle('shared-library-grid',layout==='grid');
    list.classList.toggle('space-file-list',layout==='list');
    layouts.forEach((control,i)=>control.setAttribute('aria-pressed',String(layout===(i?'grid':'list'))));
    list.replaceChildren(...matches.map(item=>{
      const open=()=>openSharedFile(item.id);
      const local=workingCopies.get(item.id);
      if(layout==='list'){
        const [trigger,panel]=spaceFileOptions(item.name,[button('Open shared file',open)]);
        const {row}=spaceFileRow({...item,tags:local?.tags ?? item.tags},open,{actions:trigger,stamp:item.updated ?? local?.updated});
        row.append(panel);
        return row;
      }
      const row=button('',open,'drive-shared-row');
      const title=element('span',item.name,'drive-shared-title');
      const details=[driveFileKind(item),item.role==='owner'?'Shared by you':item.owner?'From '+item.owner:'',local?driveFolderPath(local.parent):''].filter(Boolean);
      title.append(element('small',details.join(' · ')));
      row.append(workspaceFileIcon(item.type),title,element('small',item.role?item.role[0].toUpperCase()+item.role.slice(1):'Working copy'));
      return row;
    }));
    status.textContent=loading?'Loading shared files…':matches.length?'':items.length?'No matching shared files.':'No shared files yet.';
    status.hidden=!status.textContent;
    if(!loading && !matches.length){
      status.replaceChildren(driveEmptyState('link',items.length?'No matching shared files':'No shared files yet',items.length?'Try a different name or role.':'Files shared with your account appear here.'));
    }
  }
  async function load(){
    if(loading)return;
    loading=true;draw();
    try{
      if(!window.betaAccount)await fileShareUser();
      let after='';
      const loaded=[];
      do{
        const page=await fileAccountRequest(null,'file-list',{after});
        if(!section.isConnected)return;
        loaded.push(...page.items);
        after=page.next;
      }while(after);
      items=loaded;loading=false;draw();
      updateSharedActivity(loaded);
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
function collaboratorFileUrl(id){
  return new URL(window.workspaceRoute?.hrefFromParams({sharedFile:id}) || ('/?sharedFile='+encodeURIComponent(id)),location.origin).href;
}
async function showFileAccess(local=null,linkId=null,openFromLibrary=false,fromUrl=false,focus=''){
  linkId ||= existingSharedId(local);
  if(openFromLibrary && linkId)return openSharedFile(linkId);
  const box=element('dialog','','office-file-dialog access-dialog'),top=element('div','','access-top');
  const heading=element('div'),title=element('h2','Share'),subtitle=element('p');
  const close=button('×',()=>box.close(),'access-close');close.setAttribute('aria-label','Close');
  heading.append(title,subtitle);top.append(heading,close);
  const area=element('div','','access-controls'),status=element('p'),cancel=new AbortController();
  status.setAttribute('role','status');
  box.append(top,area,status);document.body.append(box);
  box.addEventListener('close',()=>{cancel.abort();box.remove();},{once:true});box.showModal();
  if ((openFromLibrary || fromUrl) && linkId) {
    box.dataset.routeShared=linkId;
    box.dataset.routeMode=openFromLibrary?'shared':'sharedFile';
    workspaceNavigation.changed();
    box.addEventListener('close',workspaceNavigation.changed,{once:true});
  }
  let current,user,conflict=false;
  function action(label,fn,host=area,className){
    const b=button(label,async()=>{
      if(area.inert)return;
      area.inert=true;status.textContent='';
      try{await fn();}catch(e){
        if(e.mergeConflict){
          conflict=true;
          const file=live(),session=sharedEditingSessions.get(file?.id);
          if(session)showSharedConflict(file.id,session);
          draw();
        }else status.textContent=e.message;
      }finally{area.inert=false;}
    },className);
    host.append(b);return b;
  }
  function section(titleText){
    const wrap=element('section','','access-section');
    wrap.append(element('h3',titleText));
    area.append(wrap);return wrap;
  }
  async function publishedShare(file){
    const key=shareKey(file);
    let keys=JSON.parse(workspaceStorage.getItem(key) || 'null');
    if(!keys){
      keys={id:crypto.randomUUID(),owner:crypto.randomUUID()};
      workspaceStorage.setItem(key,JSON.stringify(keys));
    }
    try{return await shareRequest(keys);}
    catch(error){
      if(error.status!==404)throw error;
      await shareRequest(keys,'PUT',await publishedFile(file));
      window.dispatchEvent(new Event('workspace-share-change'));
      return shareRequest(keys);
    }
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
    conflict=Boolean(sharedEditingSessions.get(live()?.id)?.mergeConflict);
    draw();
  }
  async function openWorkingCopy(){
    const opened=await openSharedWorkingCopy(user,current);
    if(opened && box.open)box.close();
  }
  function draw(){
    if(!box.open)return;
    area.replaceChildren();
    title.textContent='Share '+(current?.file.name || local?.name || 'file');
    subtitle.textContent=current?(current.role[0].toUpperCase()+current.role.slice(1)+(current.role!=='owner' && (window.betaAccount || current.owner)?' · Shared by '+current.owner:'')):(user?'Sharing as '+user:'');
    if(!current){
      area.append(element('p','Preparing sharing…'));
      return;
    }
    const people=(current.people || []).filter(person=>person.user!==user);
    if(people.length)area.append(element('p',people.map(person=>person.name+' · '+(person.role==='owner'?'Owner':person.role==='editor'?'Editor':'Viewer')).join(', ')+' in this file now.','access-presence'));
    const url=new URL(collaboratorFileUrl(linkId));
    if(current.role==='owner'){
      const invite=section('Add people');
      const row=element('div','','access-invite');
      const userField=element('input');userField.setAttribute('aria-label',fileInviteLabel());userField.placeholder=fileInvitePlaceholder();
      const roleField=element('select');roleField.setAttribute('aria-label','Access');
      roleField.append(new Option('Viewer','viewer'),new Option('Editor','editor'));roleField.value='editor';
      row.append(userField,roleField);invite.append(row);
      const inviteButton=action('Invite',()=>change(userField.value,roleField.value),row,'access-primary');
      userField.addEventListener('keydown',event=>{
        if(event.key==='Enter'){event.preventDefault();inviteButton.click();}
      });
      const contacts=shareContactList().filter(contact=>contact.value!==String(user).toLowerCase() && !Object.values(current.memberLabels || {}).includes(contact.value) && !Object.hasOwn(current.members,contact.value));
      if(contacts.length){
        const list=element('div','','access-contacts');
        for(const contact of contacts.slice(0,8)){
          const item=element('div','','access-contact'),copy=element('span');
          copy.append(element('strong',contact.name),element('small',contact.detail));
          item.append(copy);list.append(item);
          action('Invite',()=>change(contact.value,roleField.value),item,'access-quiet');
        }
        invite.append(list);
      }
      const members=section('People with access');
      const list=element('div','','access-members');members.append(list);
      const ownerRow=element('div','','access-member'),ownerCopy=element('span');
      ownerCopy.append(element('strong','You'),element('small',user));ownerRow.append(ownerCopy,element('small','Owner'));list.append(ownerRow);
      for(const [member,role] of Object.entries(current.members)){
        const label=current.memberLabels?.[member] || (/^guest-[a-f0-9]{24}$/.test(member)?'Previous collaborator':member);
        const item=element('div','','access-member'),copy=element('span'),select=element('select');
        copy.append(element('strong',label),element('small',label===member?'Collaborator':member));
        select.setAttribute('aria-label','Role for '+label);
        for(const value of ['viewer','editor'])select.append(new Option(value==='viewer'?'Viewer':'Editor',value));
        select.value=role;item.append(copy,select);list.append(item);
        select.onchange=()=>change(member,select.value);
        action('Remove',()=>change(member,'remove'),item,'access-quiet');
      }
    }
    const links=section(current.role==='owner'?'General access':'Link');
    if(current.role==='owner')links.append(element('p','Only people added above can open this collaborator link.','access-note'));
    const restricted=element('div','','access-link');
    const link=element('input');link.readOnly=true;link.value=url.href;link.setAttribute('aria-label','Restricted link');
    link.onclick=()=>link.select();
    restricted.append(link);links.append(restricted);
    action('Copy link',async()=>{await navigator.clipboard.writeText(url.href);status.textContent='Link copied.';},restricted);
    if(['localhost','127.0.0.1'].includes(url.hostname))links.append(element('p','This collaborator link opens on this computer. The other person needs this same address and their own account.','access-note'));
    if(current.role==='owner' && live() && workspaceHasServer){
      const external=element('div','','access-choice');
      const anyone=element('label'),anyoneBox=element('input');anyoneBox.type='checkbox';anyoneBox.setAttribute('aria-label','Anyone with the link');
      const copy=element('span');copy.append(document.createTextNode('Anyone with the link'),element('small','They can open a snapshot without being invited. Live editing stays with the people above.'));
      anyone.append(anyoneBox,copy);external.append(anyone);links.append(external);
      anyoneBox.onchange=async()=>{
        if(!anyoneBox.checked)return;
        anyoneBox.disabled=true;
        try{
          const published=await publishedShare(checkedLocal());
          const view=published.viewUrl || published.url;
          const line=element('div','','access-link'),fieldLink=element('input');
          fieldLink.readOnly=true;fieldLink.value=view;fieldLink.setAttribute('aria-label','View link');
          fieldLink.onclick=()=>fieldLink.select();
          line.append(fieldLink);external.append(line);
          action('Copy view link',async()=>{await navigator.clipboard.writeText(view);status.textContent='View link copied.';},line);
          const viewFile=element('a','Open public view','access-quiet');
          viewFile.href=view;viewFile.target='_blank';viewFile.rel='noopener noreferrer';
          external.append(viewFile);
          if(typeof composeMail==='function')action('Email link',async()=>{
            box.close();
            await composeMail({subject:'Shared: '+(current.file.name || local?.name || 'file'),body:view});
          },external,'access-quiet');
          if(['localhost','127.0.0.1'].includes(new URL(view).hostname))external.append(element('p','This view link also opens on this computer until the workspace is hosted.','access-note'));
        }catch(error){anyoneBox.checked=false;status.textContent=error.message;}
        finally{anyoneBox.disabled=false;}
      };
      if(workspaceStorage.getItem(shareKey(live()))){anyoneBox.checked=true;void anyoneBox.onchange();}
    }
    const more=element('div','','access-more');area.append(more);
    if(current.role!=='viewer' && !conflict){
      if(live() && workingLink(live(),user)?.version!==current.contentVersion)
        action('Open latest shared version',openWorkingCopy,more,'access-quiet');
      else openInIcon(action('Open in editor',openWorkingCopy,more));
    }
    if(conflict)more.append(element('p',sharedConflictMessage,'access-note'));
    if(conflict && live() && current.role!=='viewer')action('Keep a local copy and open shared changes',async()=>{
      const file=checkedLocal();
      const localCopy={...file,id:crypto.randomUUID(),name:file.name+' (my edits)',updated:Date.now()};
      const latest=await roleRequest('file-open',linkId);
      if(latest.role==='viewer' || !sharedEqual(checkedLocal(),file))throw Error('Access or local edits changed. Reload the file.');
      if(!save([...files,localCopy],{background:true}))throw Error('Could not save a separate copy.');
      current=latest;
      const record=sharedWorkingRecord(current.file,file);
      const saved=officeDefaults[file.type]?await commitOfficeBlob(record,file,sharedOfficeBytes(current.file),{sharedRefresh:true,checkBeforeSave:checkedLocal}):
        save(files.map(f=>f.id===file.id?record:f),{sharedRefresh:true}) && record;
      if(!saved)throw Error('Your edits were retained in the separate local copy.');
      sharedEditingSessions.delete(file.id);
      rememberWorkingLink(saved,user,current);startSharedEdit(saved,user,current);box.close();
    },more,'access-quiet');
    const viewFile=action('View file',async()=>{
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
        preview.tabIndex=-1;preview.focus();
      }
    },more,'access-quiet');
    action('Reload shared version',reload,more,'access-quiet');
    if(focus==='view')viewFile.click();
    if(focus==='invite')area.querySelector('.access-invite input')?.focus();
    if(focus==='public')area.querySelector('.access-choice input')?.focus();
    focus='';
  }
  async function change(member,role){
    current=await roleRequest('file-access',linkId,{revision:current.revision,member,role});
    const file=live(),session=sharedEditingSessions.get(file?.id);
    if(session)updateSharedParticipants(file.id,session,current);
    draw();status.textContent='Access updated.';
  }
  async function start(account){
    try{
      user=account || await fileShareUser();
      if(!box.open)return;
      if(!user)throw Error('Choose a username for this workspace, then share again.');
      linkId ||= workingLink(local,user)?.id;
      if(linkId){
        await reload();
        if(box.open && openFromLibrary)await openWorkingCopy();
      }else if(local){
        const file=checkedLocal();
        current=await roleRequest('file-create',null,{file:await portableFile(file)});
        linkId=current.id;rememberWorkingLink(file,user,current);attachSharedSession(file,user,current);draw();
      }else draw();
    }catch(e){area.replaceChildren();status.textContent=e.message;if(!box.open)workspaceAlert(e.message);}
  }
  try{
    await start(window.briqIdentity?.id || window.betaAccount?.email);
  }catch(e){status.textContent=e.message;}
}
function manageShare(file){
  if(hasFileRoles(file))return showFileAccess(file);
  return managePublishedShare(file);
}

const sharedEditingSessions=new Map();
const sharedConflictMessage='The shared version also changed. Your local edits are saved.';
function showSharedConflict(id,session,{pause=true}={}){
  session.mergeConflict=true;
  session.error=sharedConflictMessage;
  // A conflict pauses edits, but the open document still participates in the roster.
  if(pause)session.liveHold=true;
  sharedEditStatus(id,'Local edits saved');
}
function sharedEditStatus(id,message){
  const session=sharedEditingSessions.get(id);
  if(!session)return;
  session.status=message;
  const badge=document.querySelector('.shared-save-state');
  if(badge?.dataset.file!==id)return;
  badge.textContent=message;
  const latest=badge.parentElement.querySelector('.shared-open-latest');
  if(latest)latest.hidden=message!=='Shared · Open latest changes';
  const warning=badge.parentElement.querySelector('.shared-menu-warning');
  const resolve=badge.parentElement.querySelector('.shared-resolve-conflict');
  if(resolve)resolve.hidden=!session.mergeConflict;
  const hint=badge.closest('.editor-file-actions').querySelector('.shared-conflict-hint');
  if(hint)hint.hidden=!session.mergeConflict;
  if(warning)warning.textContent=session.error || (message==='Shared access removed'?message:'');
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
      if(typeof checkpointLiveSession==='function')await checkpointLiveSession(file,saved);
      return {saved,merged};
    }catch(e){if(e.status!==409 || attempt===4)throw e;}
  }
}
async function flushSharedEdit(id,session){
  if(session.running || session.mergeConflict && session.liveHold)return;
  session.running=true;
  try{
    while(session.pending && sharedEditingSessions.get(id)===session){
      const file=session.pending;
      const {merged}=await publishSharedEdits(file,session.user,session.id);
      if(session.pending===file)session.pending=null;
      session.error='';
      session.mergeConflict=false;
      if(merged && typeof alignLiveSession==='function')alignLiveSession(id);
      if(!session.pending){
        session.liveHold=false;
        sharedEditStatus(id,merged?'Shared · Merged changes':'Shared · Saved');
      }
    }
  }catch(e){
    if(e.mergeConflict){
      // The live editor can still converge through its operation log.
      const live=session.live;
      showSharedConflict(id,session,{pause:!navigator.onLine || session.liveHold || !live?.ready || live.closed || live.failed});
      return;
    }
    session.error=e.message;
    if(!navigator.onLine)session.liveHold=true;
    sharedEditStatus(id,navigator.onLine?'Local copy saved · Share needs attention':'Saved locally · Waiting for connection');
  }finally{session.running=false;}
}
window.addEventListener('offline',()=>{
  for(const session of sharedEditingSessions.values())session.liveHold=true;
});
window.addEventListener('online',()=>{
  for(const [id,session] of sharedEditingSessions){
    if(session.mergeConflict)continue;
    if(session.pending){session.liveHold=true;void flushSharedEdit(id,session);}
    else session.liveHold=false;
  }
});
async function checkOpenSharedFile(){
  if(document.hidden || !navigator.onLine || document.querySelector('dialog[open]'))return;
  const id=document.querySelector('.shared-save-state')?.dataset.file,session=sharedEditingSessions.get(id);
  if(!session || session.mergeConflict || session.running || session.pending || session.checking)return;
  if(activeEditor?.dirty() && !session.live)return;
  session.checking=true;
  try{
    const file=files.find(f=>f.id===id),link=workingLink(file,session.user),editor=activeEditor;
    if(!file || !link)return;
    if(!window.betaAccount){
      const head=await roleRequest('file-head',session.id);
      if(session!==sharedEditingSessions.get(id) || editor!==activeEditor)return;
      session.role=head.role;
      updateSharedParticipants(id,session,session.live && !session.live.closed && !session.live.failed?{memberCount:head.memberCount}:head);
      if(head.role==='viewer')sharedEditStatus(id,'Shared · View only');
      if(!link.merged && head.contentVersion===link.version)return;
    }
    const current=await roleRequest('file-open',session.id);
    if(editor!==activeEditor || session!==sharedEditingSessions.get(id) || !sharedEqual(file,files.find(f=>f.id===id)) ||
       session.running || session.pending || editor.dirty() || document.querySelector('dialog[open]'))return;
    session.role=current.role;
    updateSharedParticipants(id,session,session.live && !session.live.closed && !session.live.failed?{memberCount:current.memberCount}:current);
    if(current.role==='viewer')sharedEditStatus(id,'Shared · View only');
    if(!link.merged && current.contentVersion===link.version)return;
    if(session.live && !session.live.closed && !session.live.failed){
      const localNow=files.find(f=>f.id===id);
      const noteCaughtUp=file.type==='Note' && localNow?.content===current.file.content;
      if(noteCaughtUp){
        rememberWorkingLink(localNow,session.user,current);
        sharedEditStatus(id,current.role==='viewer'?'Shared · View only':'Shared · Up to date');
      }
      return;
    }
    if(!sharedEqual(link,workingLink(file,session.user)))return;
    if(officeDefaults[file.type] && editor.prepareQueryRefresh){
      sharedEditStatus(id,'Shared · Open latest changes');
      const next=sharedWorkingRecord(current.file,file);
      // Suppress only this incoming save. A user's edit during asynchronous disk
      // I/O must still go through the normal publish path.
      const saved=await commitOfficeBlob(next,file,sharedOfficeBytes(current.file),{background:true,sharedRefresh:true});
      rememberWorkingLink(saved,session.user,current);sharedEditStatus(id,current.role==='viewer'?'Shared · View only':'Shared · Up to date');return;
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
    rememberWorkingLink(next,session.user,current);sharedEditStatus(id,current.role==='viewer'?'Shared · View only':'Shared · Up to date');
  }catch(e){if(e.status===404 || e.status===403)sharedEditStatus(id,'Shared access removed');}
  finally{session.checking=false;session.applyingRemote=false;}
}
window.addEventListener('focus',checkOpenSharedFile);
document.addEventListener('visibilitychange',checkOpenSharedFile);
setInterval(checkOpenSharedFile,1200);
function trackSharedEdit(previous,next){
  const session=sharedEditingSessions.get(next.id);
  if(!session || session.applyingRemote || !previous || !(previous.name!==next.name || previous.officeBlob!==next.officeBlob ||
    JSON.stringify([previous.content,previous.note])!==JSON.stringify([next.content,next.note])))return;
    session.pending=next;
    if(session.mergeConflict && session.liveHold)return;
    sharedEditStatus(next.id,'Saving shared changes…');
    if(!navigator.onLine)session.liveHold=true;
    void flushSharedEdit(next.id,session);
}
function attachSharedSession(file,user,remote){
  let session=sharedEditingSessions.get(file.id);
  if(session?.user!==user || session.id!==remote.id){
    session={user,id:remote.id,status:'Shared · '+(remote.role==='owner'?'Owner':remote.role==='viewer'?'View only':'Editor')};
    sharedEditingSessions.set(file.id,session);
  }
  session.role=remote.role;
  updateSharedParticipants(file.id,session,remote);
  if(activeEditor?.routeFile?.id===file.id && !activeEditor.closing){
    showSharedFileControls(file,session,document.querySelector('.topbar > .editor-file-actions'));
    startMountedSharedLive(file);
  }
}
function showSharedFileControls(file,session,actions){
  const options=actions?.querySelector('.editor-file-menu');
  if(!options || actions.querySelector('.editor-share-trigger'))return;
  const {trigger,panel}=libraryPopup('Share','chevronDown');
  trigger.classList.add('editor-share-trigger');
  trigger.prepend(element('span','Share'));
  panel.classList.add('editor-command-menu','editor-share-menu');
  const currentFile=()=>files.find(f=>f.id===file.id && !f.trash);
  function openAccess(focus){
    panel.hidePopover();
    void showFileAccess(currentFile(),session.id,false,false,focus);
  }
  const status=element('span',session.status,'sr-only shared-save-state');
  status.dataset.file=file.id;
  status.setAttribute('role','status');
  const people=element('div','','shared-active-people');
  const members=element('span','','shared-member-count');
  const saveState=element('div','','shared-editor-save');
  const localStatus=actions.querySelector('.editor-save-state');
  const autosave=options.popoverTargetElement?.querySelector('.autosave-switch');
  const conflictHint=element('span','Local edits saved','shared-conflict-hint');
  conflictHint.hidden=!session.mergeConflict;
  saveState.append(conflictHint);
  if(localStatus)saveState.append(localStatus);
  if(autosave)saveState.append(autosave);
  const feedback=element('p','','shared-menu-feedback');
  feedback.setAttribute('role','status');
  const warning=element('p',session.error || '','shared-menu-warning');
  const invite=button('Add people',()=>openAccess('invite'));
  const copy=button('Copy link',async()=>{
    try{
      await navigator.clipboard.writeText(collaboratorFileUrl(session.id));
      feedback.textContent='Private link copied.';
    }catch{openAccess('');}
  });
  const publicView=button('Manage public view',()=>openAccess('public'));
  const publicHint=element('p','','shared-public-hint');
  const latest=button('Open latest changes',()=>{
    panel.hidePopover();
    void openSharedFile(session.id);
  },'shared-open-latest');
  latest.hidden=session.status!=='Shared · Open latest changes';
  const resolve=button('Resolve sync conflict',()=>openAccess(''),'shared-resolve-conflict');
  resolve.hidden=!session.mergeConflict;
  panel.append(resolve,warning,invite,element('p','Private link','shared-menu-heading'),copy,
    button('View file',()=>openAccess('view')),element('p','Public view','shared-menu-heading'),
    publicView,publicHint,latest,status,feedback);
  panel.addEventListener('beforetoggle',event=>{
    if(event.newState!=='open')return;
    if(panel.style.top!=='auto'){
      const bottom=actions.getBoundingClientRect().bottom;
      panel.style.top=(bottom+5)+'px';
      panel.style.maxHeight=Math.max(64,innerHeight-bottom-13)+'px';
    }
    const owner=session.role==='owner';
    invite.disabled=!owner;
    invite.title=owner?'':'Only the owner can add people.';
    publicView.disabled=!owner || !workspaceHasServer;
    publicHint.textContent=!workspaceHasServer?'Public view is unavailable in this workspace.':
      !owner?'Only the owner can manage public links.':'';
    feedback.textContent='';
  });
  options.before(people,trigger,members);
  actions.append(saveState,panel);
  renderSharedParticipants(actions,session);
}
function renderSharedParticipants(actions,session){
  const members=actions.querySelector('.shared-member-count');
  const people=actions.querySelector('.shared-active-people');
  if(!members || !people)return;
  const count=session.memberCount;
  members.hidden=!Number.isInteger(count);
  if(!members.hidden && members.dataset.count!==String(count)){
    members.dataset.count=String(count);
    members.replaceChildren(outlineIcon('people'),element('span',String(count)));
    members.title=count===1?'1 member':count+' members';
    members.setAttribute('aria-label',members.title);
  }
  const account=window.briqIdentity || window.betaAccount;
  const ownName=workspaceStorage.getItem(displayNameKey) || account?.name || account?.email?.split('@')[0] || session.user;
  const active=new Map((session.people || []).map(person=>[person.user,person]));
  const list=[
    {user:session.user,name:ownName,typing:active.get(session.user)?.typing},
    ...Array.from(active.values()).filter(person=>person.user!==session.user)
  ];
  const visible=list.slice(0,3).map(({name,user,color,typing,view})=>({name,user,color,typing,range:view?.range}));
  if(list.length>visible.length)visible.push({user:'',name:list.slice(visible.length).map(member=>member.name).join(', '),initials:'+'+(list.length-visible.length)});
  const key=JSON.stringify(visible);
  if(people.dataset.rendered===key)return;
  people.dataset.rendered=key;

  const previous=new Map(Array.from(people.children,avatar=>[avatar.dataset.user,avatar]));
  visible.forEach((member,index)=>{
    const avatar=previous.get(member.user) || element('span','','shared-active-avatar');
    previous.delete(member.user);
    avatar.dataset.user=member.user;
    avatar.textContent=member.initials || taskAssigneeInitials(member.name);
    avatar.title=avatar.ariaLabel=member.name+(member.typing?' is typing':member.range?' · '+member.range:'');
    if(member.color)applyLiveColor(avatar,member.color);
    if(people.children[index]!==avatar)people.insertBefore(avatar,people.children[index] || null);
  });
  for(const avatar of previous.values())avatar.remove();
}
function updateSharedParticipants(id,session,remote){
  if(sharedEditingSessions.get(id)!==session)return;
  if(remote.role)session.role=remote.role;
  if(Number.isInteger(remote.memberCount))session.memberCount=remote.memberCount;
  else if(remote.members)session.memberCount=1+Object.keys(remote.members).length;
  if(Array.isArray(remote.people))session.people=remote.people;
  const badge=document.querySelector('.shared-save-state');
  if(badge?.dataset.file===id)renderSharedParticipants(badge.closest('.editor-file-actions'),session);
}
function startMountedSharedLive(file){
  const session=sharedEditingSessions.get(file.id);
  if(session && (!session.live || session.live.closed) && typeof startLiveSession==='function'){
    startLiveSession(file,session.user,session);
  }
}
function startSharedEdit(file,user,remote){
  attachSharedSession(file,user,remote);
  openWorkspaceFile(file,false,{sharedReady:true});
}
let openingSharedFile=null;
async function openSharedWorkingCopy(user,current){
  const linkId=current.id;
  const existing=files.find(file=>!file.trash && workingLink(file,user)?.id===linkId);
  const base=workingLink(existing,user);
  function checkedLocal(){
    if(!existing || activeEditor?.readFile?.()?.id===existing.id && activeEditor.dirty())throw Error('Save your open edits first.');
    return existing;
  }
  function openSavedCopy(){
    attachSharedSession(existing,user,current);
    showSharedConflict(existing.id,sharedEditingSessions.get(existing.id));
    openWorkspaceFile(existing,false,{sharedReady:true});
    return true;
  }
  if(existing && sharedEditingSessions.get(existing.id)?.mergeConflict)return openSavedCopy();
  if(existing && base?.ancestor){
    checkedLocal();
    const payload=await portableFile(existing),ancestor=await portableFile(base.ancestor);
    if(!sharedEqual(ancestor,payload)){
      if(current.role==='viewer')throw Error('Your file access is now view only.');
      try{
        const updated=await publishSharedEdits(existing,user,linkId,current);
        current=updated.saved;
      }catch(error){
        if(error.mergeConflict)return openSavedCopy();
        throw error;
      }
    }
    if(sharedEqual(payload,current.file)){
      rememberWorkingLink(existing,user,current);startSharedEdit(existing,user,current);return true;
    }
  }else if(existing && base?.version===current.contentVersion){startSharedEdit(existing,user,current);return true;}
  if(existing && !base?.ancestor)return openSavedCopy();
  if(existing && (!sharedEqual(checkedLocal(),existing) || sharedEditingSessions.get(existing.id)?.running))throw Error('Your working copy changed. Reopen the latest shared version.');
  const record=sharedWorkingRecord(current.file,existing);
  if(existing)sharedEditingSessions.delete(existing.id);
  let saved;
  if(officeDefaults[record.type])saved=await commitOfficeBlob(record,existing,sharedOfficeBytes(current.file));
  else{
    if(!save(existing?files.map(file=>file.id===existing.id?record:file):[...files,record]))throw Error('Could not save the working copy.');
    saved=record;
  }
  rememberWorkingLink(saved,user,current);
  startSharedEdit(saved,user,current);
  return true;
}
async function openSharedFile(linkId){
  if(!linkId)return;
  const currentEditor=activeEditor?.routeFile;
  if(currentEditor && !activeEditor.closing && sharedEditingSessions.get(currentEditor.id)?.id===linkId)return;
  if(openingSharedFile===linkId)return;
  openingSharedFile=linkId;
  try{
    const user=window.briqIdentity?.id || window.betaAccount?.email || await fileShareUser();
    if(!user)throw Error('Choose a username for this workspace, then share again.');
    const current=await roleRequest('file-open',linkId);
    if(current.user && current.user!==user)throw Error('The signed-in account changed. Reopen the shared link.');
    if(!await openSharedWorkingCopy(user,current))return;
    updateSharedActivity(null,linkId);
  }catch(error){workspaceAlert(error.message);}
  finally{if(openingSharedFile===linkId)openingSharedFile=null;}
}

function scoutGrantCommand(prompt){
  // A grant needs an explicit file, recipient and role. Free-form instructions never supply defaults.
  const match=/(?:^\s*(?:please\s+)?|\b(?:and|then)\s+)share\s+(.+?)\s+with\s+(\S+)\s+as\s+(?:an?\s+)?(viewer|editor)[.?!]?\s*$/i.exec(prompt);
  if(!match)return null;
  return {target:match[1].trim().replace(/^["“]|["”]$/g,''),member:match[2].replace(/^@/,'').toLowerCase(),role:match[3].toLowerCase()};
}
async function scoutGrantFile(file,grant,signal){
  if(!hasFileRoles(file))throw Error('This file type cannot be shared with other people.');
  const user=await fileShareUser();
  if(!user)throw Error('Choose a username for this workspace, then share again.');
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
  if(matches.length!==1)throw Error('Name one file in the reading scope, or attach it and say “Share this file with name@example.com as viewer”.');
  const file=matches[0];
  await scoutApprove(request,'Grant '+grant.member+' '+grant.role+' access to the shared version of '+file.name+'?', 'Grant access',{
    label:'Share file',fields:[['To',grant.member],['File',file.name],['Access',grant.role],['Link','Restricted to people with access']]
  });
  request.signal.throwIfAborted();
  if(!assistantActionsEnabled())throw Error('Workspace actions were turned off.');
  request.committing=true;syncAssistantConversation();
  const shared=await scoutGrantFile(file,grant,request.signal);
  const latest=assistantConversation(id);
  if(latest)writeAssistantMessage(latest,'assistant','I gave '+grant.member+' '+grant.role+' access to **'+file.name+'**.',
    {links:[{id:file.id,name:file.name}],sharedFileId:shared.id});
}

function renderOrganizationDrive(target){
  const org=activeOrganization;
  const section=element('section','','shared-drive');
  const list=element('div','','shared-library-list space-file-list');
  const status=element('div','','home-empty');status.role='status';
  const search=element('input');search.type='search';search.placeholder=search.ariaLabel='Search shared files';
  const searchRow=toolbarSearch(search);
  const toolbar=element('div','','library-toolbar file-library-toolbar drive-controls');
  const upload=element('input');upload.type='file';upload.hidden=true;upload.ariaLabel='Choose file';
  const add=pageCreate('Upload file','plus',()=>upload.click());
  if(workspaceAccess("files")===2)toolbar.append(add);
  toolbar.append(ribbonTool('Refresh','refresh',()=>load()),pageSearchToggle(searchRow));
  $('collection-actions').replaceChildren(toolbar);
  section.append(upload,status,list);target.append(searchRow,section);
  let group;
  async function load(operation='list',args=''){
    try{
      const rows=await window.briqOrganizations(operation,org.id,args);
      if(!section.isConnected)return;
      group=rows.find(row=>row.id===org.id&&row.accepted);
      if(!group)return switchBriqWorkspace(null);
      draw();
    }catch{status.textContent='Could not update shared files. Try again.';}
  }
  function draw(){
    list.replaceChildren();
    const items=group.items.filter(i=>i.kind==='file'&&i.title.toLowerCase().includes(search.value.trim().toLowerCase()));
    status.replaceChildren();
    if(!items.length)status.append(driveEmptyState('folder',search.value?'No matching files':'No shared files yet','Upload files up to 2 MB to share with everyone in '+org.name+'.'));
    for(const item of items){
      const download=async()=>{
        try{
          const data=await window.briqOrganizations('download',org.id,JSON.stringify({id:item.id}));
          downloadFile(item.title,'application/octet-stream',Uint8Array.from(atob(data),c=>c.charCodeAt(0)));
        }catch{workspaceAlert('Could not download this file.');}
      };
      const actions=[button('Download',download)];
      const ext=item.title.split('.').at(-1).toLowerCase();
      if(canRunOffice && Object.hasOwn(officeExtensions,ext)&&workspaceAccess(officeExtensions[ext]))actions.unshift(button('Edit a copy',async()=>{
        try{
          const data=await window.briqOrganizations('download',org.id,JSON.stringify({id:item.id}));
          const copy=create(officeExtensions[ext],item.title.slice(0,-ext.length-1)||'Untitled');
          copy.officeExtension=ext;
          const saved=await commitOfficeBlob(copy,undefined,new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))]));
          openWorkspaceFile(saved);
        }catch{workspaceAlert('Could not open this copy.');}
      }));
      if(workspaceAccess('files')===2&&(group.owner||group.admin||item.author===window.briqIdentity.id))actions.push(button('Delete',async()=>{
        if(await workspaceConfirm('Delete '+item.title+' for everyone?','Delete'))load('delete',JSON.stringify({id:item.id}));
      }));
      const [trigger,panel]=spaceFileOptions(item.title,actions);
      const {row}=spaceFileRow({id:item.id,name:item.title,type:'File'},download,{actions:trigger,stamp:Date.parse(item.time),kind:Math.ceil(item.size/1024)+' KB'});
      row.append(panel);list.append(row);
    }
  }
  upload.onchange=()=>{
    const file=upload.files[0];upload.value='';
    if(!file)return;
    if(file.size>2097152)return workspaceAlert('Choose a file up to 2 MB.');
    const reader=new FileReader();
    reader.onload=()=>load('file',JSON.stringify({title:file.name,data:reader.result.split(',')[1]}));
    reader.onerror=()=>workspaceAlert('Could not read this file.');
    reader.readAsDataURL(file);
  };
  search.oninput=()=>{if(group)draw();};
  load();
}

async function publishOrganizationCopy(file){
  if(!requireWorkspaceEdit('files'))return;
  if(!await workspaceConfirm('Everyone in '+activeOrganization.name+' can download this copy. Later edits stay on this device.','Share copy'))return;
  try{
    const blob=await savedOfficeBlob(file);
    if(blob.size>2097152)return workspaceAlert('Choose a file up to 2 MB.');
    const data=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result.split(',')[1]);
      reader.onerror=reject;
      reader.readAsDataURL(blob);
    });
    await window.briqOrganizations('file',activeOrganization.id,JSON.stringify({title:file.name+'.'+file.officeExtension,data}));
    if(await workspaceConfirm('Copy added to Shared.','Open Shared'))navigate('Shared');
  }catch{workspaceAlert('Could not share this copy. Please try again.');}
}

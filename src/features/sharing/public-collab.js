const messagesWorkspaceKey='briq.messages.workspace';
// Scope the match to one account and workspace. Never send a contact name,
// email address, or phone number to the avatar-matching endpoint.
async function mailContactToken(workspace,user,email){
  if(!email)return '';
  const bytes=new TextEncoder().encode(JSON.stringify([workspace,user,email.trim().toLowerCase()]));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
}
async function syncMailMatches(workspace,owner,people,edit=false){
  const entries=await Promise.all(people.map(async person=>[
    person.id,await mailContactToken(workspace,owner,person.email)
  ]));
  return collabRequest('mail-matches',{workspace},{owner,entries,edit});
}
function currentMessagesWorkspace(){
  try{return localStorage.getItem(messagesWorkspaceKey) || 'default';}catch{return 'default';}
}
function setMessagesWorkspace(id){
  try{localStorage.setItem(messagesWorkspaceKey,id || 'default');}catch{}
}
function openMessagesOrganization(id){
  if(!id)return;
  setMessagesWorkspace(id);
  window.dispatchEvent(new CustomEvent('briq-organization-changed',{detail:{id}}));
}
function createMessagesOrganization(){
  const host=window.parent!==window ? window.parent.document : document;
  const dialog=host.createElement('dialog');
  dialog.className='workspace-dialog organization-dialog';
  dialog.setAttribute('aria-label','New organization');
  const form=host.createElement('form');
  form.method='dialog';
  const title=host.createElement('h2');
  title.textContent='New organization';
  const copy=host.createElement('p');
  copy.textContent='A shared place for the people you talk with.';
  const label=host.createElement('label');
  label.textContent='Name';
  const input=host.createElement('input');
  input.name='name';
  input.required=true;
  input.maxLength=80;
  input.setAttribute('aria-label','Organization name');
  label.append(input);
  const actions=host.createElement('div');
  const cancel=host.createElement('button');
  cancel.type='button';
  cancel.textContent='Cancel';
  cancel.onclick=()=>dialog.close();
  const create=host.createElement('button');
  create.type='submit';
  create.textContent='Create organization';
  create.value='accept';
  actions.append(cancel,create);
  form.append(title,copy,label,actions);
  dialog.append(form);
  host.body.append(dialog);
  dialog.addEventListener('close',async()=>{
    const name=input.value.trim();
    dialog.remove();
    if(dialog.returnValue!=='accept' || !name)return;
    try{
      await ensureLocalMessagesSession();
      const created=await collabRequest('workspace-create',{}, {name});
      openMessagesOrganization(created.id);
    }catch(error){
      if(typeof workspaceAlert==='function')workspaceAlert(error.message);
      else if(window.parent!==window && typeof window.parent.workspaceAlert==='function')window.parent.workspaceAlert(error.message);
    }
  },{once:true});
  dialog.showModal();
  input.focus();
}
function messagesHandleFrom(value){
  let handle=String(value || '').trim().toLowerCase().replace(/[^a-z0-9_-]+/g,'');
  handle=handle.replace(/^[^a-z]+/,'');
  if(handle.length<3)handle=(handle+'user').replace(/^[^a-z]+/,'') || 'localuser';
  if(handle.length<3)handle='localuser';
  return handle.slice(0,32);
}
function localMessagesIdentity(){
  if(window.synchronousStaticPreview)return null;
  let prefs={};
  try{prefs=JSON.parse(localStorage.getItem('briq.preferences.local') || '{}') || {};}catch{}
  const store=typeof workspaceStorage!=='undefined'?workspaceStorage:localStorage;
  const display=String(store.getItem('synchronous.displayName') || '').trim();
  const handle=messagesHandleFrom(prefs.handle || display || 'localuser');
  const email=String(window.briqIdentity?.email || window.betaAccount?.email || prefs.email || '').trim().toLowerCase();
  return {user:handle,name:display || prefs.handle || 'Local user',...(email?{email}:{})};
}
async function ensureLocalMessagesSession(request=collabRequest){
  let lastError;
  for(let attempt=0;attempt<3;attempt++){
    try{
      let session;
      try{session=await request('session');}
      catch(error){
        if(error.status!==400 && error.status!==403)throw error;
        setMessagesWorkspace('default');
        session=await request('session');
      }
      if(session.user){
        if(session.workspaces?.length && !session.workspaces.some(item=>item.id===currentMessagesWorkspace())){
          setMessagesWorkspace(session.workspaces.find(item=>item.id==='default')?.id || session.workspaces[0].id);
          session=await request('session');
        }
        return session;
      }
      const identity=localMessagesIdentity();
      if(!identity)return session;
      await request('enter',{},identity);
      return request('session');
    }catch(error){
      lastError=error;
      if(error.status===401 || error.name==='AbortError' || attempt===2)throw error;
      await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
    }
  }
  throw lastError;
}
async function loadMessagesBootstrap(request=collabRequest,room=''){
  let lastError;
  for(let attempt=0;attempt<3;attempt++){
    try{
      try{return await request('bootstrap',room?{room}:{});}
      catch(error){
        if(error.status!==400 && error.status!==403)throw error;
        setMessagesWorkspace('default');
        return await request('bootstrap',room?{room}:{});
      }
    }catch(error){
      lastError=error;
      if(error.status===401 || error.name==='AbortError' || attempt===2)throw error;
      await new Promise(resolve=>setTimeout(resolve,250*(attempt+1)));
    }
  }
  throw lastError;
}
function collabUrl(action,query={}) {
  const params=new URLSearchParams({action,workspace:query.workspace || currentMessagesWorkspace()});
  for(const [key,value] of Object.entries(query))if(key!=='workspace' && value!=null)params.set(key,value);
  return '/api/collab?'+params;
}
async function collabRequest(action,query={},data,signal) {
  const sending=action==='send' || action==='send-status';
  const workspace=sending && (query.workspace || currentMessagesWorkspace());
  const response=await fetch(collabUrl(action,query),{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',signal,
    keepalive:action==='message-ack',
    headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
  if(!response.headers.get('content-type')?.includes('application/json')){
    const expired=response.status===401 || (response.redirected && new URL(response.url).pathname==='/sign-in.html');
    throw Object.assign(Error(expired?'Please sign in to Briq again.':'Unable to connect. Please try again.'),{status:response.status});
  }
  const result=await response.json();
  if(!response.ok)throw Object.assign(Error(result.error || 'Request failed.'),{status:response.status});
  if(sending && result.ok===true && (action==='send' || result.id))
    window.scoutDataChanged?.({app:'Messages',workspace});
  return result;
}
// Only acknowledge data that reached a Messages client. Search, Scout and cached
// results must not generate receipts. Retry failed acknowledgements on refresh.
const messageAcknowledgements=new Map();
function acknowledgeBatch(scope,ids,seen,send){
  const state=seen?2:1;
  const pending=ids.filter(id=>{
    const key=scope+'/'+id;
    if(messageAcknowledgements.get(key)>=state)return false;
    messageAcknowledgements.set(key,state);
    if(messageAcknowledgements.size>2048)messageAcknowledgements.delete(messageAcknowledgements.keys().next().value);
    return true;
  });
  for(let i=0;i<pending.length;i+=16){
    const batch=pending.slice(i,i+16);
    async function confirm(attempt){
      const active=batch.filter(id=>messageAcknowledgements.get(scope+'/'+id)===state);
      if(!active.length)return;
      try{await send(active);}
      catch(error){
        // A private unread cursor may have advanced already. Retry the
        // actual receipt independently, only for this signed-in client.
        if(attempt<2 && (!error.status || error.status>=500 || error.status===408)){
          setTimeout(()=>void confirm(attempt+1),attempt?2000:500);
          return;
        }
        for(const id of active){
          const key=scope+'/'+id;
          if(messageAcknowledgements.get(key)===state)messageAcknowledgements.delete(key);
        }
      }
    }
    void confirm(0);
  }
}
function acknowledgeMessages(workspace,room,ids,seen=false){
  const owner=window.briqIdentity?.id;
  const scope=[owner,workspace,room].join('/');
  acknowledgeBatch(scope,ids,seen,batch=>{
    if(window.briqIdentity?.id!==owner)throw Object.assign(Error('Account changed.'),{status:401});
    return collabRequest('message-ack',{workspace,room},
      batch.length===1?{messageId:batch[0],seen}:{messageIds:batch,seen},AbortSignal.timeout(10000));
  });
}
function acknowledgeInbox(workspace,rooms){
  for(const room of rooms)if(room.deliveryId)acknowledgeMessages(workspace,room.id,[room.deliveryId]);
}
function messageReceiptText(receipt){
  if(receipt?.readAt)return 'Read · '+messageTime.format(receipt.readAt);
  return receipt?.deliveredAt?'Delivered':'Sent';
}
function watchMessageVisibility(root,signal,inspect){
  let timer;
  function schedule(){
    clearTimeout(timer);
    timer=setTimeout(()=>{
      if(signal.aborted || !root.isConnected || document.hidden || !document.hasFocus() ||
         document.querySelector('dialog[open]') || window.frameElement?.hidden ||
         (window.frameElement && parent.document.querySelector('dialog[open]')))return;
      inspect();
    },200);
  }
  root.addEventListener('scroll',schedule,{signal,capture:true});
  window.addEventListener('focus',schedule,{signal});
  window.addEventListener('resize',schedule,{signal});
  document.addEventListener('visibilitychange',schedule,{signal});
  signal.addEventListener('abort',()=>clearTimeout(timer));
  return schedule;
}
function messageVisible(bubble,bounds){
  const rect=bubble.getBoundingClientRect();
  const top=Math.max(0,rect.top,bounds.top),bottom=Math.min(innerHeight,rect.bottom,bounds.bottom);
  if(!rect.height || bottom-top<Math.min(24,rect.height/2))return false;
  const x=rect.left+rect.width/2,y=(top+bottom)/2;
  if(!bubble.contains(document.elementFromPoint(x,y)))return false;
  const frame=window.frameElement;
  if(!frame)return true;
  const box=frame.getBoundingClientRect();
  return parent.document.elementFromPoint(box.left+x,box.top+y)===frame;
}
// Both Messages and approved Scout drafts use the same room-private upload plan.
async function uploadMessageFiles(room,id,files,{signal,workspace=currentMessagesWorkspace(),onUpload}={}){
  if(files.length>8 || files.reduce((total,f)=>total+f.size,0)>64*1024*1024)
    throw Error('Choose up to eight files totaling 64 MB.');
  const descriptors=[];
  for(const f of files){
    const hash=await crypto.subtle.digest('SHA-256',await f.arrayBuffer());
    descriptors.push({name:f.name,size:f.size,digest:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')});
  }
  const {uploads}=await collabRequest('prepare-files',{room,workspace},{id,files:descriptors},signal);
  if(uploads?.length!==files.length)throw Error('The file upload could not be prepared.');
  for(const [index,upload] of uploads.entries())if(!upload.ready){
    const f=files[index];
    onUpload?.(f);
    if(upload.local){
      const response=await fetch(collabUrl('upload',{workspace,room,key:upload.key}),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream'},body:f,signal});
      if(!response.ok)throw Error('The file could not be uploaded.');
    }else{
      const {put}=await import('/upload-client.js');
      await put(upload.pathname,f,{access:'private',token:upload.token,contentType:'application/octet-stream',multipart:f.size>8*1024*1024,abortSignal:signal});
    }
  }
}

function collabLogin(host,done,title='Messages account',request=collabRequest,mode) {
  const local=!window.synchronousStaticPreview;
  const form=element('form','','messages-compose collab-auth');
  form.append(element('h2',local?'Join this workspace':title));
  const user=field(local?'Username':'Username','input','',form);
  user.autocomplete='username';user.required=true;
  const password=local?null:field('Password','input','',form);
  if(password){password.autocomplete='current-password';password.type='password';password.required=true;}
  const status=element('p','','messages-status');status.setAttribute('role','status');
  const actions=element('div','','messages-compose-actions');
  if(local){
    const enter=element('button','Continue');enter.value='enter';actions.append(enter);
  }else{
    const login=element('button','Sign in'),signup=element('button','Create account');
    signup.value='signup';login.value='login';
    if(mode==='signup'){signup.textContent='Sign up';password.autocomplete='new-password';actions.append(signup);}
    else if(mode==='login'){login.textContent='Log in';actions.append(login);}
    else actions.append(login,signup);
  }
  form.append(actions,status);host.replaceChildren(form);
  form.onsubmit=async e=>{
    e.preventDefault();
    for(const control of actions.querySelectorAll('button'))control.disabled=true;
    try{
      const action=local?'enter':(e.submitter?.value || mode || 'login');
      const result=await request(action,{}, local?{user:user.value,name:user.value}:{user:user.value,password:password.value});
      if(form.isConnected)done(result.user,result);
    }catch(error){status.textContent=error.message;}
    finally{for(const control of actions.querySelectorAll('button'))control.disabled=false;}
  };
}
function collabRoomForm(host,kind,complete,cancel) {
  const form=element('form','','messages-compose collab-auth'),group=kind!=='direct';
  form.append(element('h2',kind==='board'?'New whiteboard':group?'New channel':'New message'));
  const name=group?field(kind==='board'?'Board name':'Channel name','input','',form):null;
  if(name){name.required=true;name.maxLength=100;}
  const manager=kind==='group'?field('Group manager','select','',form):null;
  if(manager){manager.add(new Option('Group creator','creator'));manager.add(new Option('Chosen by member vote','vote'));}
  const members=field(group?'Member usernames':'Recipient username','input','',form);
  members.placeholder=group?'alex, sam':'alex';members.required=kind!=='board';
  const status=element('p');status.setAttribute('role','status');
  const submit=element('button',kind==='board'?'Create board':group?'Create channel':'Open conversation'),actions=element('div','','messages-compose-actions');
  actions.append(button('Cancel',cancel),submit);form.append(actions,status);host.replaceChildren(form);
  const id=crypto.randomUUID();
  form.onsubmit=async e=>{e.preventDefault();submit.disabled=true;
    try{const room=await collabRequest('create',{}, {id,kind:kind==='group'?'channel':kind,visibility:'private',name:name?.value,manager:manager?.value,members:members.value.split(/[\s,;]+/).filter(Boolean)});
      if(form.isConnected)complete(room);}
    catch(error){status.textContent=error.message;}finally{submit.disabled=false;}
  };
}
function slackMarkdown(text){
  const escaped=String(text || '').replace(/[&<>]/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[ch]));
  return escaped
    .replace(/`([^`]+)`/g,'<code>$1</code>')
    .replace(/\*([^*]+)\*/g,'<strong>$1</strong>')
    .replace(/_([^_]+)_/g,'<em>$1</em>')
    .replace(/(https?:\/\/[^\s<]+)/g,'<a href="$1" target="_blank" rel="noreferrer">$1</a>')
    .replace(/@([a-z0-9._-]{2,80}|channel|here)/gi,'<span class="slack-mention">@$1</span>');
}
// A second workspace tab renders inside a narrower frame. Use the visible
// shell's button centers even when the two viewports have different breakpoints.
function alignConversationHeader(main,signal){
  const frame=window.name==='briq-split-tab'?window.frameElement:null;
  const nav=(frame?.ownerDocument || document).querySelector('.global-tab-bar');
  const back=nav?.querySelector('.home-tab-navigation button'),menus=nav?.querySelectorAll('.toolbar-more');
  if(!back || !menus?.length)return;
  const observer=new ResizeObserver(()=>{
    if(!main.offsetWidth || !back.offsetWidth)return;
    const bounds=main.getBoundingClientRect(),offset=frame?.getBoundingClientRect().left || 0;
    const toggle=nav.querySelector(':scope > .preview-sections');
    const first=(toggle?.offsetWidth?toggle:back).getBoundingClientRect();
    const start=first.left+first.width/2-offset-bounds.left;
    const end=Array.from(menus).filter(menu=>menu.offsetWidth).map(menu=>{
      const last=menu.getBoundingClientRect();
      return bounds.right+offset-last.right+last.width/2;
    }).find(distance=>distance>0 && distance<96);
    for(const [side,center] of [['start',start],['end',end]]){
      // A split pane can have one of the global buttons outside its bounds.
      const key='--message-'+side;
      if(center>0 && center<96)main.style.setProperty(key,center+'px');
      else main.style.removeProperty(key);
    }
  });
  for(const target of [main,back,...menus,nav.querySelector('.preview-sections')])if(target)observer.observe(target);
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
}

function renderPublicMessages(host,openLogin=false,initialKind=null){
  const lifetime=new AbortController(),signal=lifetime.signal;
  const surface=element('section','','comm-page slack-messages');
  const callCards=watchMessageCalls(signal);
  const webLink=messageWebLinks(signal);
  const status=element('p','','messages-status');status.setAttribute('role','status');
  host.append(surface);
  let user,profile={},rooms=[],people=[],channels=[],mode='loading',room=null,timer,query='',pane='channel';
  let threadRoot=null,threadPaint,directory={members:[]},historySince=0,workspaces=[],workspaceId=currentMessagesWorkspace();
  let inspectVisible;
  const queueVisibilityCheck=watchMessageVisibility(surface,signal,()=>inspectVisible?.());
  let scoutThinking=false,scoutThinkingThread=false;
  let showSection,disconnected=false,bootError=null,listsReady=false,deferNetwork=false,returnSection='Feed';
  const drafts=new Map();
  let returnList=null;
  const messageEmoji=['👍','🎉','❤️','😂','😮'];
  // Other inboxes are read separately. Never put their rooms in the active workspace cache.
  let messageAccounts=null, otherRooms=[], inboxRevision=0, pendingConversation=null, pickMessageAccount;
  let accountsMenu, activeTag='',activeContact=null,startingCall=false;
  let contactDetailId=null,contactScroll=0,contactClockTimer;
  signal.addEventListener('abort',()=>clearTimeout(contactClockTimer));
  let stopDictation;
  signal.addEventListener('abort',()=>stopDictation?.());
  const saved=workspaceNavigation.restoringPosition?.messages;
  let resume=saved?.publicRoom ? saved : null;
  captureMessagePosition=()=>resume || {publicRoom:true,thread:mode==='thread',email:room?.id,name:room?.name,kind:room?.kind,anchor:threadRoot,query};
  function changed(){if(!signal.aborted && !resume)workspaceNavigation.changed();}
  messageCleanup=()=>{clearTimeout(timer);lifetime.abort();};
  const request=(action,params,data)=>collabRequest(action,params,data,signal);
  function errorText(error){if(!signal.aborted && error.name!=='AbortError')status.textContent=error.message;}
  function initials(name){
    const words=String(name || '').trim().split(/\s+/).slice(0,2);
    return words.map(word=>Array.from(word)[0] || '').join('').toUpperCase() || '?';
  }
  function displayName(id){return id==='scout'?'Scout':directory.members.find(m=>m.id===id)?.name || (id===user?(profile.name || user):id);}
  function showGate(message,action){
    surface.replaceChildren();
    const empty=communicationEmpty('message','Sign in to Messages',message,action?[button(action.label,action.run)]:[]);
    surface.append(empty,status);
  }
  function inboxHost(){
    return surface.querySelector('.slack-inbox-list') || surface.querySelector('.slack-inbox-pane') || surface.querySelector('.slack-main');
  }
  function conversationHost(){
    return surface.querySelector('.slack-main');
  }
  function listSectionOpen(){
    return messageSections.some(([label])=>label===pane);
  }
  function closeConversation(){
    stopDictation?.();
    surface.classList.remove('chat-conversation','conversation-open');
    conversationHost()?.replaceChildren();
    const thread=surface.querySelector('.slack-thread');
    thread.hidden=true;
    thread.replaceChildren();
    room=null;
    threadRoot=null;
    threadPaint=null;
    inspectVisible=null;
    scoutThinking=false;
    delete surface.dataset.room;
  }
  function applyBootstrap(data){
    if(!data?.user)return;
    disconnected=false;bootError=null;
    user=data.user;profile={name:data.name || data.user,email:data.email || ''};
    workspaces=data.workspaces || workspaces;
    workspaceId=data.workspace || workspaceId;
    rooms=(data.rooms || []).filter(r=>r.kind!=='board');
    acknowledgeInbox(workspaceId,rooms);
    briqPreferences.updateMessageActivity(workspaceId,rooms);
    listsReady=true;
    saveInboxCache();
    updateMessageNavigation();paintSidebar();
    if(mode==='thread' && room && data.history){
      if(listSectionOpen())paintSection();
      if(data.history.room?.id===room.id)threadPaint?.(data.history);
    }else if(mode==='thread' && room){
      if(listSectionOpen())paintSection();
      void sync();
    }else if(mode==='section')paintSection();
    else if(mode==='inbox')inbox();
    void refreshExtras();
  }
  function contactPresenceKey(){
    return 'briq.messagePresence.'+user;
  }
  function doNotDisturb(){
    return workspaceStorage.getItem(contactPresenceKey())==='dnd';
  }
  function sendPresence(){
    return request('presence',{}, {state:doNotDisturb()?'dnd':document.hidden?'away':'active'});
  }
  function startLiveUpdates(){
    (window.name==='briq-split-tab'?window.parent:window).startIncomingCalls?.();
    void sync();
    const beat=()=>sendPresence().catch(()=>{});
    beat();const presenceTimer=setInterval(beat,20000);
    document.addEventListener('visibilitychange',beat,{signal});
    const previous=messageCleanup;
    messageCleanup=()=>{clearInterval(presenceTimer);previous();};
  }
  async function boot(){
    const pendingRoom=resume?.thread ? resume.email : '';
    try{
      if(window.synchronousStaticPreview && window.briqIdentity?.id){
        deferNetwork=true;
        enter(window.briqIdentity.id,{name:window.briqIdentity.name,email:window.briqIdentity.email});
        deferNetwork=false;
        try{applyBootstrap(await loadMessagesBootstrap(request,pendingRoom));}
        finally{if(!signal.aborted)startLiveUpdates();}
        return;
      }
      const session=await ensureLocalMessagesSession(request);
      if(session.user){
        disconnected=false;bootError=null;
        enter(session.user,session);
        try{applyBootstrap(await loadMessagesBootstrap(request,pendingRoom));}catch{}
        return;
      }
      if(window.synchronousStaticPreview && window.briqIdentity){
        disconnected=true;
        bootError=Error('Unable to connect. Please try again.');
        enter(window.briqIdentity.id,{name:window.briqIdentity.name,email:window.briqIdentity.email});
        status.textContent=bootError.message;
        return;
      }
      if(window.synchronousStaticPreview){
        showGate('Sign in to Briq to use channels and direct messages.',{label:'Sign in',run:()=>location.href='/sign-in.html'});
        return;
      }
      surface.replaceChildren();
      const panel=element('section','','messages-workspace');
      surface.append(panel,status);
      collabLogin(panel,enter);
    }catch(error){
      if(error.status===401 && window.synchronousStaticPreview)showGate('Sign in to Briq to use channels and direct messages.',{label:'Sign in',run:()=>location.href='/sign-in.html'});
      else if(!signal.aborted){
        disconnected=true;
        bootError=error;
        if(!user)enter(window.briqIdentity?.id);
        status.textContent=error.message;
      }
    }
  }
  async function reconnect(){
    const session=await ensureLocalMessagesSession(request);
    if(!session.user)throw bootError || Error('Unable to connect. Please try again.');
    disconnected=false;bootError=null;
    user=session.user;profile={name:session.name || session.user,email:session.email || ''};
    workspaces=session.workspaces || [];
    workspaceId=session.workspace || currentMessagesWorkspace();
    void sync();
    return session;
  }
  function enter(handle,session={}){
    user=handle;profile={name:session.name || handle,email:session.email || ''};
    workspaces=session.workspaces || [];
    workspaceId=session.workspace || currentMessagesWorkspace();
    listsReady=false;rooms=[];
    restoreInboxCache();
    surface.replaceChildren();
    const toolbar=element('header','','comm-header messages-toolbar');
    const tabs=element('nav','','comm-tabs'),tools=element('div','','comm-tools');
    const search=element('input');search.type='search';search.placeholder='Search messages';search.setAttribute('aria-label','Search messages');
    const searchRow=toolbarSearch(search);
    search.oninput=()=>{query=search.value.trim();if(query.length>=2)void runSearch();else if(room)open(room);else inbox();};
    const more=libraryPopup('More message actions','more');
    const invite=button('Invite',invitePerson);invite.dataset.invite='';
    more.panel.append(button('Browse channels',showBrowse),invite,button('Mentions',showMentions),button('Local drafts',()=>localMessages(false)));
    const presenceAction=button('',async()=>{
      const previous=doNotDisturb();
      workspaceStorage.setItem(contactPresenceKey(),previous?'active':'dnd');
      try{await sendPresence();}catch(error){
        workspaceStorage.setItem(contactPresenceKey(),previous?'dnd':'active');
        errorText(error);
      }
    });
    presenceAction.classList.add('message-presence-action');
    more.panel.append(presenceAction);
    more.panel.addEventListener('beforetoggle',event=>{
      if(event.newState!=='open')return;
      presenceAction.hidden=pane!=='Contacts';
      presenceAction.textContent=doNotDisturb()?'Turn off Do not disturb':'Turn on Do not disturb';
    });
    more.panel.addEventListener('click',e=>{if(e.target.closest('button'))more.panel.hidePopover();});
    accountsMenu=mailToolbarMenu('Accounts','message','start');
    pickMessageAccount=accountPicker(accountsMenu.panel,()=>messageAccounts || [],selection=>{
      messageAccounts=selection.size?selection:null;
      otherRooms=[];
      if(mode==='section' || (mode==='thread' && listSectionOpen()))paintSection();
      void loadOtherInboxes();
    });
    paintMessageAccounts();
    messagesToolbar(tabs,tools,searchRow,more,null,()=>compose('direct'),()=>compose('channel'),accountsMenu);
    showSection=(label,position=null)=>{
      closeConversation();
      returnList=null;
      query=search.value='';
      mode='section';pane=label;sectionKey=null;activeTag=position?.tag || '';
      contactDetailId=position?.contactId || null;contactScroll=0;
      updateMessageNavigation();paintSection();
      restoreConversationList(inboxHost().querySelector('.message-conversation-list'),position);
      changed();
    };
    toolbar.append(tabs,tools);
    const shell=element('div','','slack-shell');
    const inboxPane=element('aside','','slack-inbox-pane');
    const inboxList=element('div','','slack-inbox-list');
    const main=element('section','','slack-main');
    const thread=element('aside','','slack-thread');thread.hidden=true;
    inboxPane.append(toolbar,searchRow,inboxList);
    shell.append(inboxPane,main,thread);surface.append(shell,status);
    alignConversationHeader(main,signal);
    registerMessageNavigation({
      refreshProviders:()=>{
        for(const domain of hiddenMessageProviders())messageAccounts?.delete(domain);
        if(!messageAccounts?.size)messageAccounts=null;
        paintMessageAccounts();
        if(mode==='section' || (mode==='thread' && listSectionOpen()))paintSection();
      },
      all:()=>{inbox();void refreshLists().catch(errorText);},
      compose:()=>compose('direct'),
      channel:()=>compose('channel'),
      contact:()=>compose('contact'),
      section:showSection,
      thread:row=>{
        if(row.contactId)return showSection('Contacts',row);
        const target=rooms.find(item=>item.id===row.id) || row.room;
        if(target)open(target);
      },
      state:()=>({section:mode==='section'?pane:null,current:room?.id, composing:mode==='compose', rows:rooms.map(item=>({id:item.id,name:item.name,room:item}))})
    });
    if(initialKind){compose(initialKind==='group'?'channel':initialKind);initialKind=null;}
    else if(!disconnected && resume?.thread && resume.email)open({id:resume.email,name:resume.name || resume.email,kind:resume.kind || 'channel',members:[]});
    else inbox();
    resume=null;
    if(disconnected || deferNetwork)return;
    startLiveUpdates();
  }
  function inboxCacheKey(){
    return 'briq.messages.inbox.'+JSON.stringify([user || '',workspaceId || 'default']);
  }
  function saveInboxCache(){
    try{sessionStorage.setItem(inboxCacheKey(),JSON.stringify({rooms,at:Date.now()}));}catch{}
  }
  function restoreInboxCache(){
    try{
      const cached=JSON.parse(sessionStorage.getItem(inboxCacheKey()) || 'null');
      if(Array.isArray(cached?.rooms)){rooms=cached.rooms;listsReady=true;}
    }catch{}
  }
  function historyCacheKey(id){
    return 'briq.messages.history.'+JSON.stringify([user,workspaceId,id]);
  }
  function saveHistoryCache(id,page){
    // Only display a read time after checking the recipient's current setting.
    try{sessionStorage.setItem(historyCacheKey(id),JSON.stringify(page,(key,value)=>key==='receipt'?undefined:value));}catch{}
  }
  function restoreHistoryCache(id){
    try{return JSON.parse(sessionStorage.getItem(historyCacheKey(id)) || 'null');}catch{return null;}
  }
  function contactsKey(){
    return 'briq.messageContacts.'+JSON.stringify([workspaceId,user]);
  }
  function savedContacts(){
    return JSON.parse(workspaceStorage.getItem(contactsKey()) || '[]');
  }
  function directContactId(item){
    return item.kind==='direct'?item.members?.find(id=>id!==user && id!==profile.handle):null;
  }
  function conversationName(item){
    const peer=directContactId(item);
    return (peer && savedContacts().find(person=>person.id===peer)?.name) || item.name || item.id;
  }
  async function conversationContact(item){
    const contact=await request('conversation-contact',{room:item.id});
    const saved=savedContacts().find(person=>person.id===contact.id);
    const person=people.find(member=>member.id===contact.id);
    return {...contact,email:person?.email || '',phone:person?.phone,timeZone:person?.timeZone,...saved,blocked:contact.blocked,id:contact.id};
  }
  function conversationPreferences(){
    return JSON.parse(workspaceStorage.getItem(messageBookmarksKey) || '{}');
  }
  function focusContactRow(id){
    const row=inboxHost().querySelector('[data-contact-id="'+CSS.escape(id)+'"]');
    row?.focus({preventScroll:true});
    row?.scrollIntoView({block:'nearest'});
  }
  function showConversationContact(contact){
    activeContact=contact;
    showSection('Contacts');
    focusContactRow(contact.id);
  }
  function contactConversation(person){
    return rooms.find(item=>item.kind==='direct' && item.members?.includes(person.id));
  }
  function messageContact(person){
    const existing=contactConversation(person);
    if(existing)return open(existing);
    compose('direct',person.id);
  }
  function contactStatus(person){
    switch(person.presence){
      case 'active': return ['online','Online'];
      case 'away': return ['away','Away'];
      case 'offline': return ['offline','Offline'];
      case 'dnd': return ['dnd','Do not disturb'];
      default: return [null,'—'];
    }
  }
  function contactTeams(person){
    return rooms.filter(item=>['group','channel','dm'].includes(item.kind) && item.members?.includes(person.id));
  }
  async function callContact(person,media){
    if(startingCall)return;
    if(meetingCallOpen())throw Error('Leave your current meeting before starting another.');
    let conversation=contactConversation(person);
    if(!conversation){
      if(disconnected)await reconnect();
      conversation=await request('create',{}, {id:crypto.randomUUID(),kind:'direct',members:[person.id]});
      if(signal.aborted || contactDetailId!==person.id)return;
    }
    open(conversation);
    await startConversationCall(conversation,media);
  }
  async function loadContactSharedFiles(view,body,person){
    try{
      const files=[];
      const visited=new Set();
      let after='';
      do{
        const page=await fileAccountRequest(null,'file-list',{after},undefined,signal);
        if(!view.isConnected)return;
        if(!Array.isArray(page.items) || page.next && visited.has(page.next))throw Error('Shared files unavailable.');
        files.push(...page.items.filter(item=>item.owner===person.id && ['viewer','editor'].includes(item.role)));
        after=page.next;
        visited.add(after);
      }while(after);
      if(!files.length){body.textContent='No files shared with you';return;}
      body.replaceChildren(...files.map(file=>{
        const row=button('',()=>void openSharedFile(file.id).catch(errorText),'message-contact-related-row');
        row.append(element('span',file.name));
        return row;
      }));
    }catch{
      if(view.isConnected)body.textContent='Shared files couldn’t be loaded.';
    }
  }
  function paintContactDetail(main,person){
    const view=element('section','','message-contact-detail');
    const toolbar=element('header','','message-contact-header');
    const back=button('',()=>{
      contactDetailId=null;
      paintSection();
      focusContactRow(person.id);
    },'library-button chat-header-back');
    back.ariaLabel='Back to Contacts';
    back.append(outlineIcon('back'));
    const title=element('h2',person.name || person.id,'message-contact-profile-name');
    title.tabIndex=-1;

    const actions=element('div','','message-contact-actions');
    const create=libraryPopup('New','plus');
    create.trigger.classList.add('message-contact-new');
    create.trigger.append(element('span','New'),outlineIcon('chevronDown'));
    const addAction=(menu,label,glyph,run)=>{
      const control=button('',()=>{
        menu.panel.hidePopover();
        void Promise.resolve().then(run).catch(errorText);
      });
      control.append(outlineIcon(glyph),element('span',label));
      menu.panel.append(control);
    };
    const emailContact=()=>composeMail({to:person.email},()=>{});
    addAction(create,'Message','message',()=>messageContact(person));
    if(person.email)addAction(create,'Email','mail',emailContact);
    const call=button('',()=>void callContact(person,'audio').catch(errorText),'library-button');
    call.ariaLabel='Call';
    call.title='Call';
    call.append(outlineIcon('phone'));
    const more=libraryPopup('More contact actions','more');
    addAction(more,'Edit contact','editLayer',()=>editConversationContact(person));
    addAction(more,'Video call','video',()=>callContact(person,'video'));
    if(person.email && navigator.clipboard)addAction(more,'Copy email address','copy',()=>navigator.clipboard.writeText(person.email));
    actions.append(create.trigger,create.panel,call,more.trigger,more.panel);
    const identity=element('div','','message-contact-identity');
    const avatar=element('span',initials(title.textContent),'comm-avatar');
    avatar.setAttribute('aria-hidden','true');
    const [presence,statusLabel]=contactStatus(person);
    const statusText=element('span',presence?statusLabel:'Status unavailable','message-contact-status message-contact-presence');
    if(presence)statusText.dataset.status=presence;
    title.title=title.textContent;
    identity.append(avatar,title,statusText);
    toolbar.append(back,identity,actions);

    const body=element('div','','message-contact-profile');
    const info=element('section','','message-contact-profile-section');
    const fields=element('dl','','message-contact-fields');
    const copied=element('span','','sr-only');
    copied.setAttribute('role','status');
    function addField(label,glyph,value,action){
      const field=element('div','','message-contact-field');
      field.append(outlineIcon(glyph),element('dt',label));
      const detail=element('dd');
      if(value && action)detail.append(button(value,()=>void Promise.resolve().then(action).catch(errorText),'message-contact-field-action'));
      else detail.textContent=value || '—';
      field.append(detail);
      fields.append(field);
      return detail;
    }
    function copyableField(label,glyph,value,copyLabel,action){
      const detail=addField(label,glyph,value,action);
      if(!value || !navigator.clipboard?.writeText)return;
      const valueNode=detail.firstElementChild || element('span',value);
      const copyIcon=outlineIcon('copy');
      const feedbackIcon=outlineIcon('checkmark');
      let reset;
      const copy=button('',async()=>{
        try{
          await navigator.clipboard.writeText(value);
          clearTimeout(reset);
          copy.replaceChildren(feedbackIcon);
          copy.title='Copied';
          copied.textContent=label+' copied.';
          reset=setTimeout(()=>{
            copy.replaceChildren(copyIcon);
            copy.title=copyLabel;
            copied.textContent='';
          },1800);
        }catch(error){errorText(error);}
      },'message-contact-copy');
      copy.title=copyLabel;
      copy.ariaLabel=copyLabel;
      copy.append(copyIcon);
      detail.classList.add('message-contact-copyable');
      detail.replaceChildren(valueNode,copy);
    }
    copyableField('Email','mail',person.email,'Copy email address',emailContact);
    copyableField('Phone','phone',person.phone,'Copy phone number');
    copyableField('Work phone','phone',person.workPhone,'Copy work phone number');
    addField('Time zone','worldMap',person.timeZone);
    const localTime=addField('Local time','scheduledMail');
    if(person.timeZone)try{
      const formatter=new Intl.DateTimeFormat(undefined,{timeZone:person.timeZone,hour:'numeric',minute:'2-digit'});
      const clock=element('time');
      localTime.replaceChildren(clock);
      const update=()=>{
        if(!view.isConnected)return;
        const now=new Date();
        clock.textContent=formatter.format(now);
        clock.dateTime=now.toISOString();
        contactClockTimer=setTimeout(update,60000-now.getTime()%60000);
      };
      queueMicrotask(update);
    }catch(error){if(!(error instanceof RangeError))throw error;}
    const current=workspaces.find(item=>item.id===workspaceId && item.kind!=='personal');
    addField('Organization','building',current && organizationContact(person)?current.name:'None in common');
    const groups=contactTeams(person);
    function addConversations(label,glyph,items){
      const detail=addField(label,glyph,items.length?null:'None in common');
      if(items.length)detail.replaceChildren(...items.map(item=>
        button(item.name || item.id,()=>open(item),'message-contact-related-row')));
    }
    addConversations('Teams','people',groups.filter(item=>item.kind!=='channel'));
    addConversations('Channels','channelHash',groups.filter(item=>item.kind==='channel'));
    const shared=addField('Shared','folder','Loading…');
    info.append(element('h3','Contact information'),fields,copied);
    body.append(info);
    view.append(toolbar,body);
    const previous=main.querySelector('.message-contact-detail');
    const scrollTop=previous?.scrollTop;
    main.replaceChildren(view);
    if(previous)view.scrollTop=scrollTop;
    else title.focus({preventScroll:true});
    void loadContactSharedFiles(view,shared,person);
  }
  function organizationContact(person){
    return people.some(member=>member.id===person.id);
  }
  function paintContacts(main,contacts){
    clearTimeout(contactClockTimer);
    const selected=contacts.find(person=>person.id===contactDetailId);
    if(selected){paintContactDetail(main,selected);return;}
    const previous=main.querySelector('.message-contact-list');
    const focused=previous?.contains(document.activeElement)?document.activeElement.dataset.contactId:null;
    if(previous)contactScroll=previous.scrollTop;
    const list=element('section','','slack-inbox message-contact-list');
    list.setAttribute('aria-label','Contacts');
    list.append(element('h2','Contacts'));
    const clocks=[];
    for(const person of contacts){
      const name=person.name || person.id;
      const entry=element('div','','message-contact-entry');
      const openContact=()=>{
        contactScroll=list.scrollTop;
        contactDetailId=person.id;
        paintSection();
      };
      const row=button('',openContact,'message-section-row message-contact-row');
      row.dataset.contactId=person.id;
      const icon=element('span','','message-contact-icon');
      icon.append(outlineIcon('profile'));
      icon.setAttribute('aria-hidden','true');
      const [state,statusLabel]=contactStatus(person);
      const presence=element('span',statusLabel,'message-contact-presence');
      if(state)presence.dataset.status=state;
      const email=element('span',person.email || '—','message-contact-email');
      const phone=element('span',person.phone || '—','message-contact-phone');
      const zone=element('span','','message-contact-zone');
      const zoneName=element('span',person.timeZone || '—');
      const zoneLabel=element('span','','message-contact-zone-label');
      zoneLabel.append(zoneName);
      zone.append(zoneLabel);
      if(person.timeZone){
        zone.title=person.timeZone;
        zoneLabel.prepend(outlineIcon('worldMap'));
        try{
          const formatter=new Intl.DateTimeFormat(undefined,{timeZone:person.timeZone,hour:'numeric',minute:'2-digit'});
          const label=new Intl.DateTimeFormat(undefined,{timeZone:person.timeZone,timeZoneName:'longGeneric'})
            .formatToParts().find(part=>part.type==='timeZoneName');
          if(label)zoneName.textContent=label.value;
          const clock=element('time','','message-contact-time');
          const localTime=element('span','','message-contact-clock');
          localTime.append(clock);
          zone.append(localTime);
          const localHour=new Intl.DateTimeFormat('en-US',{timeZone:person.timeZone,hour:'numeric',hourCycle:'h23'});
          clocks.push({clock,formatter,localTime,localHour});
        }catch(error){
          if(!(error instanceof RangeError))throw error;
        }
      }
      if(person.email)email.title=person.email;
      if(person.phone)phone.title=person.phone;
      row.append(icon,element('strong',name),email,phone,presence,zone);
      const actions=[['Open contact',openContact],['Message',()=>messageContact(person)],['Edit contact',()=>editConversationContact(person)]];
      if(person.email)actions.splice(2,0,['Compose email',()=>void composeMail({to:person.email},()=>{}).catch(errorText)]);
      entry.append(row,...toolbarMore('More actions for '+name,actions));
      list.append(entry);
    }
    main.replaceChildren(list);
    list.scrollTop=contactScroll;
    if(clocks.length){
      const updateTimes=()=>{
        if(!list.isConnected)return;
        const now=new Date();
        for(const {clock,formatter,localTime,localHour} of clocks){
          const hour=Number(localHour.format(now));
          const icon=hour>=6 && hour<18?'sun':'moon';
          if(localTime.dataset.daylight!==icon){
            localTime.querySelector('svg')?.remove();
            localTime.prepend(outlineIcon(icon));
            localTime.dataset.daylight=icon;
          }
          clock.textContent=formatter.format(now);
          clock.dateTime=now.toISOString();
        }
        contactClockTimer=setTimeout(updateTimes,60000-now.getTime()%60000);
      };
      updateTimes();
    }
    if(focused)focusContactRow(focused);
  }
  function editConversationContact(contact){
    const {dialog,body}=mailDialog('Edit contact');
    const form=element('form','','message-contact-edit');
    const name=field('Name','input',contact.name,form);
    name.required=true;name.maxLength=100;
    const email=field('Email','input',contact.email || '',form);
    email.type='email';email.maxLength=254;
    const phone=field('Phone','input',contact.phone || '',form);
    phone.type='tel';phone.maxLength=50;
    const workPhone=field('Work phone','input',contact.workPhone || '',form);
    workPhone.type='tel';workPhone.maxLength=50;
    const zone=field('Time zone','input',contact.timeZone || '',form);
    zone.placeholder='e.g. America/New_York';zone.maxLength=80;
    zone.oninput=()=>zone.setCustomValidity('');
    const save=element('button','Save');save.type='submit';
    form.append(save);body.append(form);name.focus();
    form.onsubmit=event=>{
      event.preventDefault();
      const label=name.value.trim();
      if(!label){name.value='';name.reportValidity();return;}
      const timeZone=zone.value.trim();
      if(timeZone)try{
        new Intl.DateTimeFormat(undefined,{timeZone});
      }catch{
        zone.setCustomValidity('Enter a time zone such as America/New_York or UTC.');
        zone.reportValidity();return;
      }
      const updated={id:contact.id,name:label,email:email.value.trim().toLowerCase(),phone:phone.value.trim(),workPhone:workPhone.value.trim(),timeZone};
      workspaceStorage.setItem(contactsKey(),JSON.stringify([...savedContacts().filter(person=>person.id!==updated.id),updated]));
      dialog.close();
      void syncMailMatches(workspaceId,user,[updated],true).catch(errorText);
      activeContact=updated;
      if(room?.kind==='direct' && directContactId(room)===contact.id)open(room);
      else if(listSectionOpen())paintSection();
    };
  }
  function editChannelTopic(item){
    const {dialog,body}=mailDialog('Edit channel topic');
    const form=element('form','','message-contact-edit');
    const input=field('Topic','input',item.topic || '',form);input.maxLength=250;
    const feedback=element('p');feedback.role='status';
    const save=element('button','Save');save.type='submit';
    form.append(save,feedback);body.append(form);input.focus();
    form.onsubmit=async event=>{
      event.preventDefault();save.disabled=true;
      try{
        const updated=await request('topic',{room:item.id},{topic:input.value.trim()});
        dialog.close();if(room?.id===item.id)open({...item,...updated});
        void refreshLists().catch(errorText);
      }catch(error){feedback.textContent=error.message;save.disabled=false;}
    };
  }
  async function startConversationCall(item,media){
    if(startingCall)return;
    if(meetingCallOpen())throw Error('Leave your current meeting before starting another.');
    startingCall=true;
    try{
      if(item.kind==='direct' && (await conversationContact(item)).blocked)throw Error('Unblock this contact before starting a call.');
      const link=await createSynchronousRoom();
      const call={url:link};
      await reserveScheduledRoom(call,signal);
      if(signal.aborted || room?.id!==item.id || meetingCallOpen())return;
      const invitation={workspace:workspaceId,conversation:item.id,id:crypto.randomUUID(),media,room:meetingRoomId(link)};
      if(!openNativeMeeting(organizerMeetingLink(call),undefined,{messageCall:media,invitation,directJoin:true}))
        throw Error('Could not start the call.');
    }finally{startingCall=false;}
  }
  function populateConversationMenu(menu,item){
    const {panel}=menu;
    panel.classList.add('message-conversation-actions');
    const action=(label,icon,run)=>{
      const text=document.createTextNode(label);
      const control=button('',async()=>{
        panel.hidePopover();
        try{await run();}catch(error){errorText(error);}
      });
      control.append(outlineIcon(icon),text);panel.append(control);
      return {control,text};
    };
    const call=media=>{
      if(room?.id!==item.id)open(item);
      return startConversationCall(item,media);
    };
    action('Call','phone',()=>call('audio'));
    if(item.kind==='direct'){
      action('Show in Contacts','profile',async()=>showConversationContact(await conversationContact(item)));
      const block=action('Block','close',async()=>{
        const contact=await conversationContact(item);
        const next=!contact.blocked;
        if(next && !await workspaceConfirm('Block '+contact.name+'? This stops new direct messages between you.','Block'))return;
        const {blocked}=await request('conversation-block',{room:item.id},{blocked:next});
        block.text.textContent=blocked?'Unblock':'Block';
        status.textContent=blocked?'Contact blocked.':'Contact unblocked.';
      });
      panel.addEventListener('beforetoggle',event=>{
        if(event.newState==='open')void conversationContact(item).then(contact=>{
          block.text.textContent=contact.blocked?'Unblock':'Block';
        }).catch(()=>{});
      });
    }
    action('Video call','video',()=>call('video'));
    if(item.kind==='direct')action('Mail','mail',async()=>{
      const contact=await conversationContact(item);
      if(!contact.email)throw Error('Add an email address in Edit before composing mail to this contact.');
      await composeMail({to:contact.email},()=>{});
    });
    const isMuted=()=>Boolean(conversationPreferences()[item.id]?.muted);
    const mute=action(isMuted()?'Unmute':'Mute','bell',()=>{
      const saved=conversationPreferences(),muted=!Boolean(saved[item.id]?.muted);
      saved[item.id]={...saved[item.id],muted};
      workspaceStorage.setItem(messageBookmarksKey,JSON.stringify(saved));
      mute.text.textContent=muted?'Unmute':'Mute';
      mute.control.setAttribute('aria-pressed',String(muted));
      status.textContent=muted?'Conversation muted.':'Conversation unmuted.';
      briqPreferences.updateMessageActivity(workspaceId,rooms);
    });
    mute.control.setAttribute('aria-pressed',String(isMuted()));
    if(item.kind==='direct')action('Edit','editLayer',async()=>editConversationContact(await conversationContact(item)));
    else if(item.owner===user)action('Edit','editLayer',()=>editChannelTopic(item));
    panel.append(...messageBookmarks(item.id,()=>{
      if(listSectionOpen()){sectionKey=null;paintSection();}
    },{icons:true}));
  }
  function compose(kind,recipient=''){
    const channel=kind==='channel',contact=kind==='contact';
    const {dialog,body}=mailDialog(channel?'New channel':contact?'New contact':'New message');
    body.classList.add('compose-sheet','message-sheet');
    const form=element('form');
    body.append(form);
    function input(label,placeholder,tag='input'){
      const node=element(tag);
      node.setAttribute('aria-label',label);
      node.placeholder=placeholder;
      form.append(node);
      return node;
    }
    const name=channel || contact ? input(channel?'Channel name':'Name',channel?'Channel name':'Name'):null;
    if(name){name.required=true;name.maxLength=100;name.pattern='.*\\S.*';}
    const members=input(contact?'Email':channel?'People':'Recipient',
      contact?'Email':channel?'Add people (optional)':'To (username or email)');
    if(contact)members.type='email';
    members.value=recipient;
    members.required=!channel;
    const visibility=channel?input('Visibility','','select'):null;
    if(visibility){visibility.add(new Option('Public','public'));visibility.add(new Option('Private','private'));}
    const text=contact?null:input(channel?'Topic':'Message',channel?'Channel topic (optional)':'Write a message…','textarea');
    if(text)text.maxLength=channel?200:4000;
    const feedback=element('p');feedback.setAttribute('role','status');
    const submit=element('button',channel?'Create':contact?'Save':'Send');
    if(!channel && text)text.required=true;
    form.append(feedback,submit);
    (name || members).focus();
    const key=contactsKey(),id=crypto.randomUUID();
    form.onsubmit=async e=>{
      e.preventDefault();
      submit.disabled=true;
      try{
        const names=members.value.split(/[\s,;]+/).filter(Boolean);
        if(disconnected && !contact)await reconnect();
        if(contact){
          const email=members.value.trim().toLowerCase();
          const saved=savedContacts();
          if(saved.some(item=>item.id===email))throw Error('This email is already in Contacts.');
          workspaceStorage.setItem(key,JSON.stringify([...saved,{id:email,email,name:name.value.trim()}]));
          dialog.close();showSection('Contacts');return;
        }
        if(!channel && !names.length)throw Error('Enter a recipient.');
        if(!channel && !text.value.trim())throw Error('Enter a message.');
        const roomKind=kind==='direct' && names.length>1?'dm':kind;
        const created=await request('create',{}, {id,kind:roomKind,visibility:visibility?.value,name:name?.value,topic:channel?text.value:undefined,members:names});
        if(!channel && text.value.trim())await request('send',{room:created.id},{id:sendId,message:text.value});
        if(!dialog.open || !form.isConnected)return;
        dialog.close();open(created);void refreshLists().catch(errorText);
      }catch(error){feedback.textContent=error.message;submit.disabled=false;}
    };
    const sendId=crypto.randomUUID();
  }
  async function refreshExtras(){
    try{
      const requestedWorkspace=workspaceId;
      const [dir,browse,listed]=await Promise.all([
        request('directory'),
        request('channels'),
        request('workspaces').catch(()=>null)
      ]);
      if(requestedWorkspace!==workspaceId || signal.aborted)return;
      directory=dir || {members:[]};people=directory.members || [];channels=browse.channels || [];
      if(listed){
        workspaces=listed.workspaces || workspaces;
        workspaceId=listed.workspace || workspaceId;
      }
      updateMessageNavigation();paintSidebar();
      if(mode==='section' || (mode==='thread' && listSectionOpen()))paintSection();
    }catch{}
  }
  async function loadOtherInboxes(){
    const revision=++inboxRevision;
    if(!messageAccounts || signal.aborted)return;
    const others=workspaces.filter(w=>w.id!==workspaceId && messageAccounts.has(w.id));
    const pages=await Promise.all(others.map(async w=>{
      try{
        const page=await request('inbox',{workspace:w.id});
        if(page.workspace && page.workspace!==w.id)throw Error('Workspace mismatch');
        acknowledgeInbox(w.id,page.rooms || []);
        return (page.rooms || []).filter(item=>item.kind!=='board').map(item=>({...item,inboxWorkspace:w.id,inboxLabel:w.name}));
      }catch{
        if(!signal.aborted && revision===inboxRevision)status.textContent='Could not load messages from '+w.name+'.';
        return [];
      }
    }));
    if(signal.aborted || revision!==inboxRevision)return;
    otherRooms=pages.flat();
    if(mode==='section' || (mode==='thread' && listSectionOpen()))paintSection();
  }
  let listRevision=0;
  async function refreshLists(){
    const requested=workspaceId,revision=++listRevision;
    const inboxPage=await collabRequest('inbox',{workspace:requested},undefined,AbortSignal.any([signal,AbortSignal.timeout(15000)]));
    if(requested!==workspaceId || signal.aborted || revision!==listRevision)return;
    rooms=(inboxPage.rooms || []).filter(r=>r.kind!=='board');
    acknowledgeInbox(requested,rooms);
    briqPreferences.updateMessageActivity(workspaceId,rooms);
    listsReady=true;
    saveInboxCache();
    updateMessageNavigation();paintSidebar();
    if(mode==='section' || (mode==='thread' && listSectionOpen()))paintSection();
    else if(pane==='mentions')void showMentions();
    else if(mode==='inbox')inbox();
    void refreshExtras();
    if(messageAccounts)void loadOtherInboxes();
  }
  function paintSidebar(){
    const current=workspaces.find(item=>item.id===workspaceId);
    const detail={workspaces,workspaceId,name:current?.name || 'Messages',kind:current?.kind || ''};
    const key=JSON.stringify(detail);
    window.briqOrganization=detail;
    if(window.briqOrganizationKey!==key){
      window.briqOrganizationKey=key;
      window.dispatchEvent(new CustomEvent('briq-organizations-updated',{detail}));
      if(window.parent!==window)window.parent.dispatchEvent(new CustomEvent('briq-organizations-updated',{detail}));
    }
    paintMessageAccounts();
    const invite=surface.querySelector('button[data-invite]');
    if(invite)invite.hidden=current?.kind==='personal' || String(workspaceId).startsWith('personal-');
  }
  function paintMessageAccounts(){
    const identity=String(profile.email || profile.name || user || 'Briq').trim();
    const accountLabel=/^work$/i.test(identity)?'Briq':identity;
    const hidden=hiddenMessageProviders();
    const menuKey=JSON.stringify([workspaces,workspaceId,accountLabel,...hidden]);
    const menu=accountsMenu?.panel;
    if(menu && menu.dataset.options!==menuKey){
      menu.dataset.options=menuKey;
      // Personal and the default Work inbox belong to the same Briq login.
      // Keep separately named shared inboxes available without exposing Work.
      const nativeIds=workspaces.filter(w=>w.id==='default' || w.kind==='personal' ||
        w.kind==='work' || /^work$/i.test(w.name?.trim())).map(w=>w.id);
      const account=pickMessageAccount(element('button','','mail-account-choice'),nativeIds.length?nativeIds:[workspaceId]);
      account.append(outlineIcon('profile'),element('span',accountLabel));
      menu.replaceChildren(menu.firstElementChild,account);
      for(const w of workspaces){
        if(nativeIds.includes(w.id))continue;
        const option=pickMessageAccount(element('button',w.name),[w.id]);
        option.prepend(outlineIcon('conversationStack'));
        menu.append(option);
      }
      for(const [name,domain] of messageProviders){
        if(hidden.has(domain))continue;
        const option=pickMessageAccount(element('button','','mail-account-choice'),[domain]);
        const logo=element('img');
        logo.src=workspaceAppIcons[domain];
        logo.alt='';
        option.append(logo,element('span',name));
        menu.append(option);
      }
      addSourceAction(menu,'Messages');
    }
  }
  let sectionKey=null;
  const tagNames=item=>(Array.isArray(item.tags)?item.tags:[])
    .map(tag=>typeof tag==='string'?tag:tag?.name).filter(Boolean);

  function restoreConversationList(list,position){
    if(!list || !position)return;
    list.scrollTop=position.top;
    if(position.id)list.querySelector('[data-conversation-id="'+CSS.escape(position.id)+'"]')?.focus({preventScroll:true});
  }

  function paintSection(){
    const section=messageSections.find(([label])=>label===pane);
    if(!section)return;
    const main=inboxHost();
    const contacts=pane==='Contacts';
    const contactRows=new Map();
    if(contacts)for(const person of [...people,...(activeContact?[activeContact]:[]),...savedContacts()]){
      contactRows.set(person.id,{...contactRows.get(person.id),...person});
    }
    let rows=contacts?[...contactRows.values()].sort((a,b)=>(a.name || a.id).localeCompare(b.name || b.id)):
      messageSectionRows(pane,[...rooms,...otherRooms],messageAccounts,workspaceId);
    if(pane==='Invites'){
      const personal=String(workspaceId).startsWith('personal-') || workspaces.find(item=>item.id===workspaceId)?.kind==='personal';
      main.replaceChildren(communicationEmpty('people','Invites',personal
        ? 'Switch to a shared organization to invite teammates.'
        : 'Invite teammates to this organization.',personal?[]:[button('Invite teammate',invitePerson)]));
      return;
    }
    const tags=pane==='Tags'?[...new Set(rows.flatMap(tagNames))].sort():[];
    if(pane==='Tags')rows=rows.filter(item=>activeTag?tagNames(item).includes(activeTag):tagNames(item).length);
    const feed=pane==='Feed';
    const useConversationRows=['Feed','Pinned','Starred','Recents','Channels','Groups','Texts','Archived','Trash','Tags'].includes(pane);
    const hasConversations=rows.length>0;
    const now=new Date();
    const bookmarks=useConversationRows?JSON.parse(workspaceStorage.getItem(messageBookmarksKey) || '{}'):{};
    const renderedRows=contacts?rows.filter(person=>!contactDetailId || person.id===contactDetailId)
      .map(({id,name,email,phone,workPhone,presence,timeZone})=>[id,name,email,phone,workPhone,presence,timeZone]):rows;
    const detail=contacts && rows.find(person=>person.id===contactDetailId);
    const contactContext=detail?[contactTeams(detail).map(item=>[item.id,item.name,item.kind]),workspaceId,
      workspaces.find(item=>item.id===workspaceId)?.name,organizationContact(detail)]:null;
    const key=JSON.stringify([pane,contacts?contactDetailId:null,contactContext,renderedRows,hasConversations,disconnected,listsReady,bookmarks,activeTag,tags,room?.id || '',useConversationRows?now.toDateString():null,contacts?[]:savedContacts()]);
    if(key===sectionKey)return;
    sectionKey=key;
    if(!listsReady && !disconnected){
      const empty=messagesStartEmpty(()=>compose('direct'),()=>localMessages(true),true);
      empty.classList.add('messages-loading');
      empty.classList.remove('messages-start-empty');
      empty.querySelector('h2').textContent='Loading messages';
      empty.querySelector('p').textContent='Your conversations will show up here.';
      main.replaceChildren(empty);
      return;
    }
    if(!rows.length){
      const empty=messagesStartEmpty(()=>compose('direct'),()=>localMessages(true),!disconnected && !hasConversations && feed);
      if(disconnected){
        empty.querySelector('h2').textContent='Start a conversation';
        empty.querySelector('p').textContent='Write a message or import a conversation.';
        const notice=element('p','Conversations couldn’t load. ');
        notice.setAttribute('role','status');
        notice.append(button('Retry',()=>boot()));
        empty.append(notice);
      }else if(!feed){
        empty.querySelector('h2').textContent='No '+section[2]+' yet';
        empty.querySelector('p').remove();
      }
      main.replaceChildren(empty);
      return;
    }
    if(contacts){paintContacts(main,rows);return;}
    const list=element('section','','slack-inbox message-section');
    if(useConversationRows){
      list.classList.add('message-conversation-list');
      list.dataset.section=pane;
    }
    else list.append(element('h2',pane));
    if(tags.length){
      const filters=element('nav','','message-tag-filters comm-tabs');
      filters.ariaLabel='Conversation tags';
      for(const name of ['',...tags]){
        const filter=button(name || 'All tags',()=>{activeTag=name;paintSection();});
        filter.setAttribute('aria-pressed',String(name===activeTag));
        filters.append(filter);
      }
      list.append(filters);
    }
    for(const item of rows){
      const row=button('',()=>open(item),'message-section-row');
      const name=item.inboxWorkspace ? item.inboxLabel+' · '+(item.name || item.id) : conversationName(item);
      row.setAttribute('aria-label',name);
      if(room && item.id===room.id)row.setAttribute('aria-current','true');
      if(useConversationRows){
        row.dataset.conversationId=item.id;
        if(item.unread)row.setAttribute('aria-description','Unread conversation');
      }
      const channel=item.kind==='channel'||item.kind==='group';
      if(useConversationRows){
        const avatar=element('span',initials(name),'comm-avatar');
        avatar.setAttribute('aria-hidden','true');
        row.append(avatar);
      }else row.append(outlineIcon(channel?'channelHash':'chat'));
      row.append(element('strong',name),
        element('span',item.last || item.topic || ''));
      if(useConversationRows){
        const entry=element('div','','message-list-entry');
        entry.toggleAttribute('data-unread',Boolean(item.unread));
        if(room && item.id===room.id)entry.classList.add('is-open');
        const meta=element('span','','message-list-meta');
        const markers=element('span','','message-list-markers');
        for(const [label,glyph] of [['Pinned','pin'],['Starred','star']]){
          if(!bookmarks[item.id]?.[label])continue;
          const mark=element('span');
          mark.title=mark.ariaLabel=label;
          mark.setAttribute('role','img');
          mark.append(outlineIcon(glyph));
          markers.append(mark);
        }
        for(const tag of (Array.isArray(item.tags)?item.tags:[]).slice(0,3)){
          const name=typeof tag==='string'?tag:tag?.name;
          if(!name)continue;
          const dot=element('span','','mail-tag-dot');
          dot.title=dot.ariaLabel=name;
          dot.setAttribute('role','img');
          if(tag?.color)dot.style.backgroundColor=tag.color;
          markers.append(dot);
        }
        meta.append(markers);
        if(Number.isFinite(item.updated)){
          const time=element('time',messageListTimestamp(item.updated,now));
          time.title=messageDate.format(item.updated);
          time.dateTime=new Date(item.updated).toISOString();
          meta.append(time);
        }
        row.append(meta);
        const menu=libraryPopup('Actions for '+name,'more');
        const repaint=()=>queueMicrotask(()=>{sectionKey=null;paintSection();});
        menu.panel.append(button('Open conversation',()=>open(item)));
        if(!item.inboxWorkspace){
          populateConversationMenu(menu,item);
          menu.panel.append(...messageFolderActions(item.id,repaint));
        }
        menu.panel.addEventListener('click',event=>{
          if(event.target.closest('button') && menu.panel.matches(':popover-open'))menu.panel.hidePopover();
        });
        entry.append(row,menu.trigger,menu.panel);
        list.append(entry);
      }else{
        if(item.unread)row.append(element('strong',String(item.unread)));
        list.append(row);
      }
    }
    const previous=main.querySelector('.message-conversation-list');
    const position=mode==='section' && list.dataset.section && previous?.dataset.section===list.dataset.section
      ? {top:previous.scrollTop,id:previous.contains(document.activeElement)?document.activeElement.dataset.conversationId:null}
      : null;
    main.replaceChildren(list);
    restoreConversationList(list,position);
  }
  function localMessages(importing){
    disposeMessages();host.replaceChildren();renderMessages(host,true,importing);
  }
  async function showMentions(){
    closeConversation();
    mode=pane='mentions';updateMessageNavigation();
    try{
      const {mentions}=await request('mentions');
      if(mode!=='mentions' || signal.aborted)return;
      const main=inboxHost();
      const list=element('div','','slack-inbox');list.append(element('h2','Mentions'));
      for(const item of mentions)list.append(button((item.roomName || 'Conversation')+' · '+item.message,()=>open(rooms.find(r=>r.id===item.room) || {id:item.room,name:item.roomName,kind:'channel',members:[]}),'messages-conversation'));
      if(!mentions.length)list.append(element('p','No mentions yet.'));
      main.replaceChildren(list);
    }catch(error){errorText(error);}
  }
  async function showBrowse(){
    closeConversation();
    mode=pane='browse';updateMessageNavigation();
    await refreshLists();
    try{
      const browse=await request('channels');
      channels=browse.channels || [];
    }catch(error){errorText(error);}
    if(mode!=='browse' || signal.aborted)return;
    const main=inboxHost();
    const list=element('div','','slack-inbox');list.append(element('h2','Browse channels'));
    for(const channel of channels){
      const row=element('div','','slack-browse-row');
      row.append(element('strong','# '+channel.name),element('span',channel.topic || channel.members+' members'));
      row.append(channel.joined?button('Open',()=>open(rooms.find(r=>r.id===channel.id) || channel)):button('Join',async()=>{await request('join',{room:channel.id},{});await refreshLists();open(rooms.find(r=>r.id===channel.id) || channel);}));
      list.append(row);
    }
    main.replaceChildren(list);
  }
  function invitePerson(){
    const email=prompt('Invite a teammate by email or username');
    if(!email)return;
    request('invite',{}, {email:email.trim()}).then(()=>refreshLists()).catch(errorText);
  }
  async function runSearch(){
    closeConversation();
    mode=pane='search';updateMessageNavigation();
    try{
      const term=query;
      const {matches}=await request('search',{q:term});
      if(mode!=='search' || query!==term || signal.aborted)return;
      const main=inboxHost();
      const list=element('div','','slack-inbox');list.append(element('h2','Search'));
      for(const item of matches)list.append(button(item.name+' · '+item.message,()=>open(rooms.find(r=>r.id===item.room) || {id:item.room,name:item.name,kind:'channel',members:[]}),'messages-conversation'));
      if(!matches.length)list.append(element('p','No matching messages.'));
      main.replaceChildren(list);
    }catch(error){errorText(error);}
  }
  function inbox(){
    showSection('Feed');
  }
  function open(item){
    if(item.inboxWorkspace && item.inboxWorkspace!==workspaceId){
      pendingConversation={workspace:item.inboxWorkspace,id:item.id};
      openMessagesOrganization(item.inboxWorkspace);
      return;
    }
    stopDictation?.();
    if(mode==='section'){
      returnSection=pane;
      const list=inboxHost().querySelector('.message-conversation-list');
      returnList=list?{top:list.scrollTop,id:item.id,tag:activeTag}:null;
    }
    const chatLayout=['direct','channel'].includes(item.kind);
    const name=conversationName(item);
    surface.classList.add('conversation-open');
    surface.classList.toggle('chat-conversation',chatLayout);
    mode='thread';room=item;threadRoot=null;historySince=0;surface.dataset.room=item.id;updateMessageNavigation();changed();
    const main=conversationHost(),thread=surface.querySelector('.slack-thread');
    thread.hidden=true;thread.replaceChildren();
    const heading=element('header','','slack-header');
    const identity=element('div','','slack-header-copy');
    const back=button('',()=>showSection(returnSection,returnList),'library-button chat-header-back');
    back.ariaLabel='Back to conversations';
    back.append(outlineIcon('back'));
    identity.append(back);
    if(chatLayout){
      const avatar=element('span',initials(name),'comm-avatar');
      avatar.setAttribute('aria-hidden','true');
      identity.append(avatar);
    }
    const label=element('div');
    label.append(element('h2',(item.kind==='channel'||item.kind==='group'?'# ':'')+(name || 'Conversation')));
    const topic=element('p',item.topic || item.members?.map(displayName).join(', ') || '','messages-note');
    if(!chatLayout)label.append(topic);
    identity.append(label);
    const history=element('div','','messages-history slack-history'),log=element('ol','','messages-log slack-log');log.setAttribute('role','log');
    const finder=conversationFind(log);
    const tools=element('div','','slack-header-tools');
    const shortcuts=element('div','','message-conversation-shortcuts');
    const memberCount=element('span',((item.members?.length || 0)===1?'1 member':(item.members?.length || 0)+' members'),'messages-note');
    const members=button('Members',()=>showMembers(room || item));
    const leave=button('Leave',async()=>{await request('leave',{room:item.id},{});await refreshLists();inbox();});
    const call=ribbonTool('Call','phone',()=>startConversationCall(room || item,'audio').catch(errorText));
    const menu=libraryPopup('Conversation options','more');
    populateConversationMenu(menu,item);
    if(chatLayout){
      members.replaceChildren(memberCount);
      members.ariaLabel='Members';
      menu.panel.append(element('hr'),members,button('Find',()=>finder.trigger.click()));
      if(item.kind==='channel')menu.panel.append(leave);
      menu.panel.addEventListener('click',event=>{
        if(event.target.closest('button'))menu.panel.hidePopover();
      });
    }else{
      tools.append(memberCount,members);
      if(item.kind==='group' || item.kind==='dm')tools.append(leave);
    }
    shortcuts.append(call,finder.trigger,menu.trigger,menu.panel);
    tools.append(shortcuts);
    heading.append(identity,tools);
    const typing=element('div','','slack-typing-row');
    typing.hidden=true;
    typing.setAttribute('role','status');
    const writer=element('span','','comm-avatar');
    const dots=element('div','','slack-typing');
    writer.setAttribute('aria-hidden','true');
    dots.setAttribute('aria-hidden','true');
    for(let i=0;i<3;i++)dots.append(element('span'));
    typing.append(writer,dots);
    const rows=new Map();let painted='',since=0,paintThread=null;
    const draft=drafts.get(item.id) || {text:'',files:[],reply:null,id:crypto.randomUUID()};drafts.set(item.id,draft);
    const form=composer(item,draft,()=>sync());
    main.replaceChildren(heading,...(chatLayout?[]:[topic]),finder.bar,history,form);
    // Keep typing in the scroll flow, outside the searchable list of messages.
    history.append(log,typing);
    let marked=0;
    const received=new Set();
    const receiptTargets=new Set();
    const eligible=m=>['direct','dm','group'].includes(item.kind) && !m.deleted && !m.call && !m.scout && m.author!=='scout';
    inspectVisible=()=>{
      if(!log.isConnected || room?.id!==item.id || mode!=='thread')return;
      let at=0,seenThread;
      const seen=[];
      for(const viewport of [history,threadRoot && thread.querySelector('.slack-log')]){
        if(!viewport || !viewport.getClientRects().length)continue;
        const bounds=viewport.getBoundingClientRect();
        for(const li of viewport.querySelectorAll('.slack-message[data-source-message]')){
          const m=rows.get(li.dataset.sourceMessage);
          if(!m || !received.has(m.id) || m.author===user)continue;
          const bubble=li.querySelector('.slack-message-content,.attachment-group') || li;
          if(!messageVisible(bubble,bounds))continue;
          if(receiptTargets.has(m.id))seen.push(m.id);
          at=Math.max(at,m.sent);
          if(m.threadId)seenThread=m.threadId;
        }
      }
      if(seen.length)acknowledgeMessages(workspaceId,item.id,seen,true);
      if(at>marked){
        marked=at;
        request('read',{room:item.id},{at,thread:seenThread}).catch(()=>{if(marked===at)marked=0;});
      }
    };
    function channelItems(items){return items.filter(m=>!m.threadId);}
    function threadItems(items){return items.filter(m=>m.id===threadRoot || m.threadId===threadRoot);}
    function paint(target,items,inThread){
      const sorted=(inThread?threadItems(items):channelItems(items)).sort((a,b)=>a.sent-b.sent || a.id.localeCompare(b.id));
      const viewport=inThread?target:history;
      const atBottom=viewport.scrollHeight-viewport.scrollTop-viewport.clientHeight<48;
      const entries=[];
      for(const [index,m] of sorted.entries()){
        const previous=sorted[index-1];
        const date=new Date(m.sent);
        const gap=previous ? m.sent-previous.sent : 0;
        const activityBreak=previous && gap>=6*60*60*1000;
        if(chatLayout && activityBreak){
          const separator=element('li','','slack-activity-time');
          const label=date.toDateString()===new Date().toDateString()
            ? messageTime.format(date)
            : messageListTimestamp(m.sent)+' · '+messageTime.format(date);
          const time=element('time',label);
          time.dateTime=date.toISOString();
          separator.append(time);
          entries.push(separator);
        }
        const continuation=previous?.author===m.author && gap<5*60000;
        const row=messageRow(item,m,inThread,continuation);
        if(item.kind==='direct' && index===sorted.length-1 && m.author===user && eligible(m) &&
            (!inThread || m.threadId) && !m.id.endsWith('-preview')){
          const receipt=element('span',messageReceiptText(m.receipt),'message-receipt');
          receipt.setAttribute('role','status');
          row.querySelector('.slack-message-body').append(receipt);
        }
        entries.push(row);
      }
      if(scoutThinking && !!inThread===scoutThinkingThread){
        const thinking=element('li','Thinking','scout-thinking');
        thinking.setAttribute('role','status');
        entries.push(thinking);
      }
      target.replaceChildren(...entries);
      for(const control of target.querySelectorAll('.message-call-join'))callCards.observe(control);
      if(target===log){
        if(!finder.bar.hidden)finder.refresh();
        else if(chatLayout && atBottom)history.scrollTop=history.scrollHeight;
      }else if(inThread && atBottom && target.lastElementChild?.querySelector('.message-link-quote')){
        target.scrollTop=target.scrollHeight;
      }
    }
    window.showMessagesScoutTurn=(field,turn)=>{
      if(!field?.closest?.('.slack-messages') || !room || !turn)return false;
      scoutThinking=!!turn.pending;
      const inThread=!!field.closest('.slack-thread');
      scoutThinkingThread=inThread;
      const target=inThread?thread.querySelector('.slack-log'):log;
      if(target){
        target.querySelector('.scout-thinking')?.remove();
        if(scoutThinking){
          const thinking=element('li','Thinking','scout-thinking');
          thinking.setAttribute('role','status');
          target.append(thinking);
        }
        if(chatLayout && !inThread)history.scrollTop=history.scrollHeight;
      }
      return true;
    };
    window.beginMessagesScoutAsk=async(field,question)=>{
      if(!surface.contains(field) || room?.id!==item.id)throw Error('Open the conversation again to ask Scout.');
      const inThread=!!field.closest('.slack-thread');
      const replyTo=inThread?threadRoot:null,workspace=workspaceId,author=user;
      if(inThread && !replyTo)throw Error('Reopen the thread to ask Scout.');
      const destination={workspace,room:item.id};
      const active=()=>!signal.aborted && surface.contains(field) && user===author &&
        workspaceId===workspace && room?.id===item.id && (!inThread || threadRoot===replyTo);
      // Only include messages visible to this audience. Never snapshot the active tab.
      const recent=(inThread?threadItems:channelItems)([...rows.values()]);
      const page={label:name,text:recent.slice(-30).map(m=>m.author+': '+(m.message || '')).join('\n').slice(-14000)};
      await request('send',destination,{id:crypto.randomUUID(),message:question,replyTo});
      if(active()){
        scoutThinking=true;
        scoutThinkingThread=inThread;
        paint(inThread?thread.querySelector('.slack-log'):log,[...rows.values()],inThread);
        void sync().catch(()=>{});
      }
      // The UI may have navigated and aborted its polling by delivery time.
      // Keep the original destination and let the server check room access again.
      return {page,async finish(answer){
        try{
          const session=await collabRequest('session',{workspace});
          if(session.user!==author || (session.workspace && session.workspace!==workspace))
            throw Error('The Messages account changed. Ask Scout again in the original conversation.');
          await collabRequest('send',destination,{id:crypto.randomUUID(),message:answer,scout:true,replyTo});
        }finally{
          if(active()){
            scoutThinking=false;
            (inThread?thread:log).querySelector('.scout-thinking')?.remove();
            void sync().catch(()=>{});
          }
        }
      }};
    };
    function messageRow(conversation,m,inThread,continuation){
      const li=element('li','','slack-message');li.dataset.sourceMessage=m.id;
      const scout=m.scout===true || m.author==='scout';
      const own=!scout && m.author===user;
      li.classList.toggle('own-message',own);
      li.classList.toggle('scout-reply',scout);
      li.classList.toggle('message-continuation',continuation);
      const authorName=m.author===directContactId(conversation)?name:displayName(m.author);
      const avatar=element('span',scout?'S':initials(authorName),'comm-avatar');
      avatar.setAttribute('aria-hidden','true');
      const body=element('div','','slack-message-body');
      const meta=element('div','','messages-bubble-meta');
      const stamp=element('time',chatLayout?messageTime.format(m.sent):messageDate.format(m.sent));
      stamp.dateTime=new Date(m.sent).toISOString();
      meta.append(element('strong',authorName),stamp);
      if(chatLayout)li.tabIndex=0;
      if(m.edited)meta.append(element('small','edited'));
      const bubble=element('div','','slack-message-content');
      if(m.quote){
        const author=displayName(m.quote.author);
        bubble.append(messageLinkQuote(author,m.quote,webLink,conversation.id,workspaceId) ||
          element('blockquote',author+' · '+m.quote.message,'messages-quote'));
      }
      if(m.deleted)bubble.append(element('p','This message was deleted.','messages-note'));
      else if(m.call && meetingLinks.encode(m.call.room))bubble.append(messageCallCard(m.call,own,displayName(m.author),m.id));
      else if(m.message){
        const card=messageMeetingInvite(m.message,own?'You':authorName) || webLink(m,conversation.id,workspaceId);
        if(card)bubble.append(card);
        else{
          const p=element('p');
          // Shared Scout replies use the read-only layout. Keep the channel's
          // bare URL handling when the answer has no structured content.
          if(scout && typeof scoutMath!=='undefined' &&
             (scoutFormat.literal(m.message)||scoutMath.formulas(m.message).length||
              scoutInline.rich(m.message)||!/\bhttps?:\/\//i.test(m.message)||m.message.includes('](')))
            scoutMath.show(p,m.message,appendScoutMarkdown);
          else p.innerHTML=slackMarkdown(m.message);
          bubble.append(p);
        }
      }
      const attachments=element('div','','attachment-group');
      if(!m.deleted)for(const f of m.files || (m.file?[m.file]:[])){
        const href=collabUrl('file',{room:conversation.id,key:f.key,name:f.name});
        const load=async()=>{
          const response=await fetch(href,{credentials:'same-origin',cache:'no-store',signal});
          if(!response.ok)throw Error('Attachment unavailable');
          return response.blob();
        };
        attachments.append(scoutAttachmentViews.fileCard({...f,load},{href}));
      }
      const reactions=element('div','','slack-reactions');
      for(const [emoji,authors] of Object.entries(m.reactions || {})){
        reactions.append(button(emoji+' '+authors.length,()=>request('react',{room:conversation.id},{id:crypto.randomUUID(),target:m.id,emoji,remove:authors.includes(user)}).then(sync)));
      }
      const actions=element('div','','slack-message-actions');
      if(!chatLayout)actions.append(button('Reply',()=>openThread(m)),button('React',()=>request('react',{room:conversation.id},{id:crypto.randomUUID(),target:m.id,emoji:'👍'}).then(sync)));
      if(!chatLayout && own && !m.deleted && !m.call){
        if(eligible(m))actions.append(button('Message info',async()=>{
          try{
            const {recipients}=await request('message-receipts',{room:conversation.id,messageId:m.id});
            if(!li.isConnected)return;
            const dialog=element('dialog','','workspace-dialog message-info');
            dialog.setAttribute('aria-label','Message info');
            const heading=element('header'),close=button('',()=>dialog.close(),'library-button');
            close.ariaLabel='Close';
            close.append(outlineIcon('close'));
            heading.append(element('strong','Message info'),close);
            dialog.append(heading);
            for(const person of recipients){
              const entry=element('div');
              entry.append(element('span',displayName(person.id)),element('span',messageReceiptText(person),'message-receipt'));
              dialog.append(entry);
            }
            if(!recipients.length)dialog.append(element('p','No other members.'));
            dialog.addEventListener('close',()=>dialog.remove(),{once:true});
            surface.append(dialog);
            dialog.showModal();
          }catch(error){errorText(error);}
        }));
        actions.append(button('Edit',async()=>{const next=prompt('Edit message',m.message);if(next!=null){await request('edit',{room:conversation.id},{id:crypto.randomUUID(),target:m.id,message:next});await sync();}}));
        actions.append(button('Delete',async()=>{await request('delete',{room:conversation.id},{id:crypto.randomUUID(),target:m.id});await sync();}));
      }
      const replies=[...rows.values()].filter(row=>row.threadId===(m.threadId || m.id) && row.id!==m.id).length;
      if(!inThread && replies)actions.append(button(replies===1?'1 reply':replies+' replies',()=>openThread(m)));
      if(chatLayout)actions.classList.add('slack-existing-replies');
      if(chatLayout && !m.deleted){
        const menu=libraryPopup('Message options','more',own?'end':'start');
        menu.trigger.setAttribute('aria-haspopup','true');
        menu.trigger.classList.add('message-options-trigger');
        const files=m.files || (m.file?[m.file]:[]);
        const text=[m.call?meetingLinks.invite(m.call.room):m.message,...files.map(file=>file.name)].filter(Boolean).join('\n');
        function option(label,action){
          return button(label,async()=>{
            menu.panel.hidePopover();
            try{await action();}catch(error){errorText(error);}
          });
        }
        const copy=option('Copy',()=>navigator.clipboard.writeText(text));
        const save=option('Save',()=>{
          const documentText=displayName(m.author)+' · '+messageDate.format(m.sent)+'\n\n'+text;
          const url=URL.createObjectURL(new Blob([documentText],{type:'text/plain;charset=utf-8'}));
          const link=element('a');
          link.href=url;
          link.download='message.txt';
          link.click();
          setTimeout(()=>URL.revokeObjectURL(url),1000);
        });
        save.title='Download a text copy of the message';
        const remove=option('Delete',async()=>{
          if(!await workspaceConfirm('Delete this message?','Delete'))return;
          await request('delete',{room:conversation.id},{id:crypto.randomUUID(),target:m.id});
          await sync();
        });
        remove.disabled=!own;
        if(!own)remove.title='Only the sender can delete this message';
        const reply=option('Reply',()=>openThread(m));
        const react=button('React',()=>{
          const picker=element('div','','message-reaction-options');
          for(const emoji of messageEmoji){
            const selected=m.reactions?.[emoji]?.includes(user) || false;
            const choice=option(emoji,()=>request('react',{room:conversation.id},{
              id:crypto.randomUUID(),target:m.id,emoji,remove:selected
            }).then(sync));
            choice.setAttribute('aria-pressed',String(selected));
            picker.append(choice);
          }
          menu.panel.replaceChildren(picker);
          picker.querySelector('button').focus();
        });
        const options=[copy,save,remove,reply,react];
        menu.panel.addEventListener('beforetoggle',event=>{
          if(event.newState==='open')menu.panel.replaceChildren(...options);
        });
        meta.append(menu.trigger,menu.panel);
      }
      if(attachments.childElementCount)body.append(attachments);
      if(bubble.childElementCount)body.append(bubble);
      if(reactions.childElementCount)body.append(reactions);
      if(actions.childElementCount)body.append(actions);
      if(conversation.kind==='direct' && !own)li.append(meta);
      else body.prepend(meta);
      li.append(avatar,body);
      return li;
    }
    function openThread(message){
      threadRoot=message.threadId || message.id;thread.hidden=false;changed();
      const head=element('header','','slack-header');
      const tools=element('div','','slack-header-tools');
      const close=button('',()=>{threadRoot=null;thread.hidden=true;thread.replaceChildren();paint(log,[...rows.values()],false);},'library-button');
      close.ariaLabel=close.title='Close';
      close.append(outlineIcon('close'));
      tools.append(close);
      head.append(element('h2','Thread'),tools);
      const threadLog=element('ol','','messages-log slack-log');
      const threadDraft=drafts.get(item.id+':'+threadRoot) || {text:'',files:[],reply:message,id:crypto.randomUUID()};
      thread.replaceChildren(head,threadLog,composer(item,threadDraft,()=>sync(),threadRoot));
      paint(threadLog,[...rows.values()],true);
      paintThread=()=>{paint(threadLog,[...rows.values()],true);};
      queueVisibilityCheck();
    }
    threadPaint=(page,cached=false)=>{
      if(!page || (page.room && page.room.id!==item.id))return;
      if(page.room){
        // A restored tab may only know the room ID. Use the verified
        // conversation kind for both painting and acknowledging messages.
        if(page.room.kind && page.room.kind!==item.kind){item={...item,...page.room};painted=null;}
        room={...item,...page.room};
        topic.textContent=page.room.topic || page.room.members.map(displayName).join(', ');
        memberCount.textContent=(page.room.members?.length || 0)===1?'1 member':(page.room.members?.length || 0)+' members';
      }
      for(const row of page.items)rows.set(row.id,row);
      // A refresh can confirm a send even if the original response was lost.
      for(const pending of surface.querySelectorAll('.message-pending')){
        if(rows.has(pending.dataset.requestId))pending.remove();
      }
      since=page.since || since;historySince=since;
      const key=JSON.stringify([...rows.values()].map(row=>[row.id,row.message,row.edited,row.deleted,row.reactions,row.threadId]));
      if(key!==painted){painted=key;paint(log,[...rows.values()],false);if(threadRoot)paintThread?.();}
      else for(const label of surface.querySelectorAll('.slack-message .message-receipt')){
        const m=rows.get(label.closest('[data-source-message]').dataset.sourceMessage);
        const next=messageReceiptText(m?.receipt);
        if(next!==label.textContent)label.textContent=next;
      }
      const writers=(page.typing || []).filter(id=>id!==user).map(id=>id===directContactId(item)?name:displayName(id));
      const showTyping=writers.length>0;
      if(showTyping){
        const label=writers.join(', ')+(writers.length===1?' is typing':' are typing');
        if(typing.title!==label){
          writer.textContent=initials(writers[0]);
          typing.title=label;
          typing.setAttribute('aria-label',label);
        }
      }
      if(typing.hidden===showTyping){
        const follow=finder.bar.hidden && history.scrollHeight-history.scrollTop-history.clientHeight<2;
        typing.hidden=!showTyping;
        if(follow)history.scrollTop=history.scrollHeight;
      }
      if(!cached){
        saveHistoryCache(item.id,page);
        for(const m of page.items)received.add(m.id);
        // Direct chats show a status only on the last bubble in each view.
        // Groups also support individual lookups on older messages.
        const targets=item.kind==='direct'
          ? [page.items.findLast(m=>!m.threadId),threadRoot && page.items.findLast(m=>m.threadId===threadRoot)]
          : page.items;
        receiptTargets.clear();
        for(const m of targets)if(m && eligible(m) && m.author!==user)receiptTargets.add(m.id);
        if(receiptTargets.size)acknowledgeMessages(workspaceId,item.id,[...receiptTargets]);
        queueVisibilityCheck();
      }
    };
    const cached=restoreHistoryCache(item.id);
    if(cached?.items)threadPaint({...cached,typing:[]},true);
    else if(item.last)paint(log,[{id:item.id+'-preview',author:item.members?.find(member=>member!==user) || user,message:item.last,sent:item.updated || Date.now()}],false);
    paintSidebar();
    if(!listSectionOpen()){
      pane=returnSection || 'Feed';
      sectionKey=null;
    }
    if(listSectionOpen()){
      sectionKey=null;
      paintSection();
    }
    if(!deferNetwork)void sync();
  }
  function composer(item,draft,after,replyTo=null){
    const form=element('form','','messages-compose slack-composer');
    const content=field('Message','textarea',draft.text,form);content.maxLength=4000;content.placeholder=replyTo?'Reply in thread':'Message '+(item.kind==='channel'?'#'+(item.name || ''):item.name || '');
    const file=field('Attach files (64 MB total)','input','',form);file.type='file';file.multiple=true;file.classList.add('slack-file');
    const fileInfo=element('span'),submit=element('button','Send'),actions=element('div','','messages-compose-actions');
    const marks=messageEmoji;
    const suggest=element('div','','slack-suggest');suggest.hidden=true;
    submit.type='submit';
    let pending;
    function showPending(failed){
      if(item.kind!=='direct' || !form.isConnected)return;
      const viewport=form.previousElementSibling;
      const id=user+'-'+draft.id;
      if(viewport.querySelector('[data-source-message="'+id+'"]'))return;
      pending?.remove();
      pending=element(replyTo?'li':'div','','own-message message-pending');
      pending.dataset.requestId=id;
      const text=draft.text.trim() || draft.files.map(f=>f.name).join(', ');
      const label=element('span',failed?'Not delivered · ':'Sending…','message-receipt');
      label.setAttribute('role','status');
      if(failed){
        label.classList.add('message-send-error');
        label.append(button('Retry',()=>form.requestSubmit(),'message-retry'));
      }
      pending.append(element('div',text,'slack-message-content'),label);
      viewport.append(pending);
      viewport.scrollTop=viewport.scrollHeight;
    }
    function updateAttachments(){
      pending?.remove();
      fileInfo.replaceChildren(...draft.files.map((part,index)=>scoutAttachmentViews.fileChip(part,()=>{
        if(submit.disabled)return;
        draft.files.splice(index,1);
        draft.id=crypto.randomUUID();
        updateAttachments();
      })));
      form.toggleAttribute('data-files',draft.files.length>0);
    }
    if(['direct','channel'].includes(item.kind)){
      form.classList.add('message-chat-composer');
      const picker=libraryPopup('Emoji','smile','start');
      picker.panel.classList.add('message-emoji-picker');
      file.tabIndex=-1;
      file.setAttribute('aria-hidden','true');
      for(const mark of marks){
        picker.panel.append(button(mark,()=>{
          const start=content.selectionStart,end=content.selectionEnd;
          if(content.value.length-(end-start)+mark.length>content.maxLength)return;
          content.setRangeText(mark,start,end,'end');
          picker.panel.hidePopover();
          content.focus();
          content.dispatchEvent(new Event('input',{bubbles:true}));
        }));
      }
      const add=libraryPopup('Attach files','plus','start');
      const menu=add.panel;
      menu.classList.add('message-add-menu');
      function upload(accept){
        menu.hidePopover();
        file.accept=accept;
        file.click();
      }
      function choose(title,entries,onSelect){
        const back=button('‹  '+title,showAdd);
        menu.replaceChildren(back);
        if(!entries.length)menu.append(element('span','No items available'));
        for(const entry of entries)menu.append(button(entry.name,()=>onSelect(entry)));
        menu.scrollTop=0;
        back.focus();
      }
      function insertName(entry){
        const {selectionStart:start,selectionEnd:end}=content;
        if(content.value.length-(end-start)+entry.name.length>content.maxLength){
          status.textContent='There is no room left for this name.';
          return;
        }
        menu.hidePopover();
        content.setRangeText(entry.name,start,end,'end');
        content.dispatchEvent(new Event('input',{bubbles:true}));
        content.focus();
      }
      const available=()=>files.filter(f=>!f.trash && !f.assistantChat && !f.responseSourceForm);
      async function attachSaved(entry){
        menu.hidePopover();
        const {updated,name,officeBlob}=entry;
        submit.disabled=true;
        add.trigger.disabled=true;
        try{
          const part=await workspaceMessageAttachment(entry,()=>{
            const current=available().find(f=>f.id===entry.id);
            if(!current || current.updated!==updated || current.name!==name || current.officeBlob!==officeBlob ||
              scoutEditors().some(({editor})=>editor.routeFile?.id===entry.id && editor.dirty()))
              throw Error('Save and review the latest version before attaching this file.');
          }).export();
          if(form.isConnected)addFiles([part]);
        }catch(error){errorText(error);}
        finally{submit.disabled=false;add.trigger.disabled=false;}
      }
      function browse(folder){
        choose(folder.name,available().filter(f=>f.parent===folder.id),f=>isContainer(f)?browse(f):attachSaved(f));
      }
      function showAdd(){
        menu.replaceChildren(element('span','Add'));
        for(const [label,icon,action] of [
          ['Upload','import',()=>upload('')],
          ['Image','picture',()=>upload('image/*')],
          ['Video','video',()=>upload('video/*')],
          ['File','doc',()=>choose('File',available().filter(f=>!isContainer(f)),attachSaved)],
          ['Folder','folder',()=>choose('Folder',available().filter(isContainer),browse)],
          ['Skill','skill',()=>choose('Insert skill name',scoutSkills(),insertName)],
          ['Plugins','plug',()=>choose('Insert plugin name',pluginApps.filter(app=>addedPlugins.has(app.name)),insertName)]
        ]){
          const row=button(label,()=>{try{action();}catch(error){menu.hidePopover();errorText(error);}});
          row.prepend(outlineIcon(icon));
          menu.append(row);
        }
      }
      menu.addEventListener('beforetoggle',event=>{
        if(event.newState!=='open')return;
        showAdd();
        const rect=form.getBoundingClientRect();
        Object.assign(menu.style,{width:rect.width+'px',left:rect.left+'px',top:'auto',
          bottom:innerHeight-rect.top+6+'px',maxHeight:Math.max(64,rect.top-14)+'px'});
      });
      submit.replaceChildren(outlineIcon('send'));
      submit.ariaLabel=submit.title='Send';
      const mic=button('',()=>{
        if(mic.getAttribute('aria-pressed')==='true'){stopDictation?.();return;}
        stopDictation?.();
        const Recognition=window.SpeechRecognition || window.webkitSpeechRecognition;
        if(!Recognition){status.textContent='Voice typing is unavailable in this browser.';return;}
        const speech=new Recognition();
        speech.lang=navigator.language;
        const stop=()=>{
          if(stopDictation!==stop)return;
          stopDictation=undefined;
          mic.setAttribute('aria-pressed','false');
          speech.abort();
        };
        speech.onresult=event=>{
          if(stopDictation!==stop || !form.isConnected)return;
          const transcript=event.results[0][0].transcript;
          content.value=[content.value.trimEnd(),transcript].filter(Boolean).join(' ').slice(0,content.maxLength);
          content.dispatchEvent(new Event('input',{bubbles:true}));
          content.focus();
        };
        speech.onerror=()=>{
          if(stopDictation===stop)status.textContent='Voice typing failed. Check microphone access and try again.';
        };
        speech.onend=()=>{
          if(stopDictation!==stop)return;
          stopDictation=undefined;
          mic.setAttribute('aria-pressed','false');
        };
        try{
          speech.start();
          status.textContent='';
          stopDictation=stop;
          mic.setAttribute('aria-pressed','true');
        }catch{status.textContent='Could not start voice typing.';}
      });
      mic.ariaLabel=mic.title='Dictate message';
      mic.setAttribute('aria-pressed','false');
      mic.append(outlineIcon('microphone'));
      actions.append(add.trigger,picker.trigger,element('span'),mic,submit,picker.panel,menu);
      form.append(suggest,actions);
    }else{
      const emoji=element('div','','slack-emoji');
      for(const mark of marks)emoji.append(button(mark,()=>{content.value+=mark;draft.text=content.value;}));
      actions.append(button('Attach',()=>file.click()),element('span'),submit);
      form.append(emoji,suggest,actions);
    }
    fileInfo.className='message-file-chips';
    form.prepend(fileInfo);
    updateAttachments();
    function addFiles(parts){
      const next=form.classList.contains('message-chat-composer')?[...draft.files,...parts]:[...parts];
      if(next.length>8 || next.reduce((sum,f)=>sum+f.size,0)>64*1024*1024){
        status.textContent='Choose up to eight files totaling 64 MB.';
        return;
      }
      draft.files=next;
      draft.id=crypto.randomUUID();
      updateAttachments();
    }
    file.onchange=()=>{
      if(file.files.length)addFiles(file.files);
      file.value='';
    };
    content.oninput=()=>{
      pending?.remove();
      draft.text=content.value;draft.id=crypto.randomUUID();
      request('typing',{room:item.id},{active:!!draft.text.trim()}).catch(()=>{});
      const at=content.value.split(/\s/).at(-1);
      if(at?.startsWith('@')){
        const term=at.slice(1).toLowerCase();
        const hits=[{id:'scout',name:'Scout'},{id:'channel',name:'channel'},{id:'here',name:'here'},...people].filter(person=>person.name.toLowerCase().includes(term) || person.id.includes(term)).slice(0,6);
        suggest.hidden=!hits.length;suggest.replaceChildren(...hits.map(person=>button('@'+(person.name || person.id),()=>{
          content.value=content.value.replace(/@\S*$/,'@'+(person.id==='scout'?'scout':person.id==='channel'||person.id==='here'?person.id:person.id)+' ');
          draft.text=content.value;suggest.hidden=true;content.focus();
          content.dispatchEvent(new Event('input',{bubbles:true}));
        })));
      }else suggest.hidden=true;
    };
    content.addEventListener('keydown',event=>{if(event.key==='Enter' && !event.shiftKey && !event.isComposing){event.preventDefault();form.requestSubmit();}});
    form.onsubmit=async event=>{
      event.preventDefault();if(submit.disabled)return;
      if(!draft.text.trim()&&!draft.files.length){content.focus();return;}
      if(draft.files.length>8 || draft.files.reduce((sum,f)=>sum+f.size,0)>64*1024*1024){status.textContent='Choose up to eight files totaling 64 MB.';return;}
      stopDictation?.();
      submit.disabled=content.disabled=file.disabled=true;
      pending?.remove();
      const slowSend=setTimeout(()=>showPending(false),1000);
      try{
        let payload={};
        if(draft.files.length){
          await uploadMessageFiles(item.id,draft.id,draft.files,{signal,onUpload:f=>{fileInfo.textContent='Uploading '+f.name;}});
          payload={uploaded:true};
        }
        await request('send',{room:item.id},{id:draft.id,message:draft.text,...payload,replyTo:replyTo || draft.reply?.id || null});
      }catch(e){
        updateAttachments();
        if(!signal.aborted)showPending(true);
        errorText(e);
        return;
      }finally{
        clearTimeout(slowSend);
        submit.disabled=content.disabled=file.disabled=false;
      }
      Object.assign(draft,{text:'',files:[],reply:null,id:crypto.randomUUID()});content.value=file.value='';updateAttachments();
      status.textContent='';
      await after();
    };
    return form;
  }
  function showMembers(item){
    const current=room && room.id===item.id?room:item;
    const main=surface.querySelector('.slack-main');
    const box=element('div','','slack-inbox');
    box.append(element('h2','Members'),button('Back',()=>open(current)));
    const manager=current.owner===user || current.createdBy===user;
    for(const member of current.members || []){
      const person=people.find(p=>p.id===member) || directory.self;
      const row=element('div','','slack-browse-row');
      row.append(element('p',displayName(member)+(person?.presence==='active' || member===user?' · online':' · away')));
      if(manager && member!==user)row.append(button('Remove',async()=>{
        try{const next=await request('member',{room:current.id},{id:crypto.randomUUID(),member,change:'remove'});open(next);}
        catch(error){errorText(error);}
      }));
      box.append(row);
    }
    if(manager){
      const form=element('form'),name=field('Add member','input','',form);form.append(element('button','Add'));
      form.onsubmit=async e=>{e.preventDefault();try{const next=await request('member',{room:current.id},{id:crypto.randomUUID(),member:name.value,change:'add'});open(next);}catch(error){errorText(error);}};
      box.append(form);
    }
    main.replaceChildren(box);
  }
  let syncIndex=0,listSync;
  // A read that began before the send cannot confirm the new inbox.
  // Fetch a fresh list without tearing down the current thread or draft.
  window.addEventListener('scout-data-changed',({detail})=>{
    if(detail.app!=='Messages' || detail.workspace!==workspaceId || !user)return;
    listSync=null;
    void sync();
  },{signal});
  const resumeSync=()=>{clearTimeout(timer);if(!document.hidden && user)void sync();};
  document.addEventListener('visibilitychange',resumeSync,{signal});
  window.addEventListener('online',resumeSync,{signal});
  window.addEventListener('pageshow',event=>{if(event.persisted)resumeSync();},{signal});
  window.addEventListener('briq-organization-changed',async event=>{
    const next=event.detail?.id;
    if(!user || !next || next===workspaceId)return;
    const pending=pendingConversation;
    pendingConversation=null;
    if(pending?.workspace!==next)messageAccounts=null;
    inboxRevision++;
    otherRooms=[];
    setMessagesWorkspace(next);
    workspaceId=next;room=null;threadRoot=null;activeContact=null;mode='inbox';pane='inbox';
    rooms=[];people=[];listsReady=false;restoreInboxCache();
    if(listsReady)inbox();
    try{
      await refreshLists();
      if(pending?.workspace===next && workspaceId===next && !signal.aborted){
        const target=rooms.find(item=>item.id===pending.id);
        if(target)open(target);
      }
    }catch(error){errorText(error);}
  },{signal});
  window.addEventListener('briq-call-invited',()=>{if(user)void sync();},{signal});
  async function sync(){
    clearTimeout(timer);if(!user)return;
    const ticket=++syncIndex,workspace=workspaceId,paint=threadPaint;
    // A slow inbox must never block the conversation or its next poll.
    if(!listSync || listSync.workspace!==workspace){
      const pending=refreshLists().catch(error=>{
        if(!signal.aborted && error.status===401 && mode!=='thread')void boot();
        else errorText(error);
      }).finally(()=>{
        if(listSync?.pending===pending)listSync=null;
      });
      listSync={workspace,pending};
    }
    try{
      if(mode!=='thread' || !room)return await listSync.pending;
      callCards.refresh();
      const page=await collabRequest('history',{workspace,room:room.id,thread:threadRoot,...(historySince?{since:historySince}:{})},
        undefined,AbortSignal.any([signal,AbortSignal.timeout(15000)]));
      if(!signal.aborted && workspace===workspaceId && ticket===syncIndex && paint===threadPaint)paint?.(page);
    }catch(e){if(!signal.aborted && ticket===syncIndex){if(e.status===401)void boot();else errorText(e);}}
    finally{if(ticket===syncIndex && !signal.aborted && !document.hidden && user)timer=setTimeout(sync,mode==='thread'?2500:6000);}
  }
  boot();
}

// Send only after the parent has received the matching live-session event.
async function sendMessageCall({workspace,conversation,id,room,media}){
  try{
    await collabRequest('send',{workspace,room:conversation},{id,call:{room,media}});
    for(const target of [window,...Array.from(document.querySelectorAll('iframe.live-tab-body'),f=>f.contentWindow)])
      target?.dispatchEvent(new Event('briq-call-invited'));
  }catch{
    workspaceAlert('Your call opened, but the invitation could not be confirmed. Check Messages before calling again.');
  }
}

function callWorkspace(){
  return window.name==='briq-split-tab'?window.parent:window;
}
async function callIsLive(room,signal){
  if(!meetingLinks.encode(room))return false;
  const timeout=AbortSignal.timeout(5000);
  const response=await fetch('/api/meetings/'+room+'/role',{cache:'no-store',signal:signal?AbortSignal.any([signal,timeout]):timeout});
  const count=response.ok?(await response.json()).participants:null;
  if(!Number.isInteger(count) || count<0)throw Error('Could not check this call. Try again.');
  return count>0;
}

// Check visible invitations as they scroll into view, then on the usual Messages sync.
function watchMessageCalls(signal){
  const nextCheck=new Map(),pending=new Map();
  async function check(control){
    if(signal.aborted || document.hidden || !control.isConnected)return;
    const room=control.dataset.room;
    if(!pending.has(room))pending.set(room,callIsLive(room,signal).finally(()=>pending.delete(room)));
    try{
      const live=await pending.get(room);
      if(signal.aborted || !control.isConnected || !nextCheck.has(control))return;
      // Back off on historical invitations, but allow a host to reopen the room.
      nextCheck.set(control,live?0:performance.now()+15000);
      const label=live?'Join':'Ended';
      if(control.textContent!==label){
        control.textContent=label;
        control.disabled=!live;
      }
    }catch{
      // Preserve the last confirmed status until the next successful check.
      if(!signal.aborted && control.textContent==='Checking…')control.textContent='Unavailable';
    }
  }
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(isIntersecting && target.isConnected){
        nextCheck.set(target,0);
        void check(target);
      }else{
        nextCheck.delete(target);
        if(!target.isConnected)observer.unobserve(target);
      }
    }
  });
  signal.addEventListener('abort',()=>{observer.disconnect();nextCheck.clear();},{once:true});
  return {
    observe:control=>observer.observe(control),
    refresh(){
      const now=performance.now();
      for(const [control,due] of nextCheck)if(now>=due)void check(control);
    }
  };
}
async function joinMessageCall(call,control){
  const host=callWorkspace();
  const current=host.document.querySelector('#meeting-call-stage:not([hidden])');
  if(current){
    if(current.dataset.room===call.room)return host.expandMeetingCall();
    return workspaceAlert('Leave your current meeting before joining another.');
  }
  control.disabled=true;
  try{
    if(!await callIsLive(call.room)){
      control.textContent='Ended';
      host.incomingCalls?.stop(call.id);
      return;
    }
    if(!control.isConnected || meetingCallOpen())return;
    host.incomingCalls?.answer(call.id);
    const link=new URL('/call.html#'+call.room,location.origin).href;
    openNativeMeeting(link,undefined,{directJoin:true});
  }catch(error){workspaceAlert(error.message);}
  finally{if(control.textContent!=='Ended')control.disabled=false;}
}
function messageCallDetails(icon,title,subtitle){
  const glyph=element('span','','message-call-glyph');
  glyph.append(outlineIcon(icon));
  const copy=element('div');
  copy.append(element('strong',title),element('span',subtitle));
  return [glyph,copy];
}
function messageWebLinks(signal){
  // Render immediately. Only ask Briq for metadata as a saved message enters
  // view, and reuse that work when the conversation repaints or opens a thread.
  const cache=new Map(),pending=new WeakMap();
  const monochrome=new Set(['notion.so','intercom.com','zendesk.com','wetransfer.com','framer.com',
    'penpot.app','unsplash.com','squareup.com','bigcommerce.com','github.com','vercel.com']);
  const googleTools=new Map([['spreadsheets','sheets.google.com'],['presentation','slides.google.com'],['forms','forms.google.com']]);
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(!isIntersecting && target.isConnected)continue;
      observer.unobserve(target);
      if(isIntersecting && target.isConnected)pending.get(target)?.();
      pending.delete(target);
    }
  });
  signal.addEventListener('abort',()=>{observer.disconnect();cache.clear();},{once:true});
  return (message,room,workspace)=>{
    const href=message.message.trim();
    if(!/^https?:\/\/[^\s<>"\\]+$/i.test(href))return null;
    let url;
    try{url=new URL(href);}catch{return null;}
    const host=url.hostname.replace(/^www\./,'');
    if(url.username || url.password || !host || host==='meet.briq.sh' ||
        host==='briq.sh' && url.pathname.startsWith('/join/'))return null;
    const domain=url.host.replace(/^www\./,'');

    const card=element('a','','message-call-card message-web-link');
    card.href=href;
    card.target='_blank';
    card.rel='noreferrer';
    const [disc,copy]=messageCallDetails('globe',domain,'');
    const arrow=outlineIcon('arrowUpRight');
    arrow.classList.add('web-link-arrow');
    card.append(disc,copy,arrow);
    const product=host==='docs.google.com'?googleTools.get(url.pathname.split('/')[1]) || host:host;
    const bundled=host==='briq.sh'?'/vendor/briq-tab.svg?v=8':
      typeof workspaceAppIcons!=='undefined' && Object.hasOwn(workspaceAppIcons,product) && workspaceAppIcons[product];
    function showIcon(src){
      const img=element('img');
      img.alt='';
      img.classList.toggle('web-link-mono',monochrome.has(product));
      img.onerror=()=>img.replaceWith(outlineIcon('globe'));
      img.src=src;
      disc.replaceChildren(img);
    }
    if(bundled)showIcon(bundled);
    function display({title,icon}){
      if(title && title!==domain){
        copy.firstChild.textContent=title;
        copy.lastChild.textContent=domain;
      }
      if(!bundled && /^data:image\/(?:png|jpeg);base64,[a-zA-Z0-9+/]+=*$/.test(icon))showIcon(icon);
    }
    const key=workspace+'|'+url.href;
    const cached=cache.get(key);
    if(cached && cached.expires>Date.now())cached.value.then(display);
    else if(host!=='briq.sh' && message.id && !message.id.endsWith('-preview')){
      pending.set(card,()=>{
        let entry=cache.get(key);
        if(!entry || entry.expires<=Date.now()){
          if(cache.size>=256)cache.delete(cache.keys().next().value);
          const value=collabRequest('message-link',{workspace,room},
            {messageId:message.editId || message.id,icon:!bundled},AbortSignal.any([signal,AbortSignal.timeout(12000)])).catch(()=>({}));
          entry={value,expires:Date.now()+300000};
          cache.set(key,entry);
        }
        entry.value.then(display);
      });
      observer.observe(card);
    }
    return card;
  };
}
function messageLinkQuote(author,quote,webLink,room,workspace){
  if(!quote.message)return null;
  const link=messageMeetingInvite(quote.message,author,true) || webLink(quote,room,workspace);
  if(!link)return null;
  const block=element('blockquote','','messages-quote message-link-quote');
  block.append(element('span',author,'message-quote-author'),link);
  return block;
}
function messageMeetingInvite(text,sender,quoted=false){
  // Only standalone Briq invites get a card. Keep the original message for Copy
  // and use the lobby link even when nobody has joined the meeting yet.
  const href=text.trim();
  const match=/^https:\/\/(?:(?:www\.)?briq\.sh\/join\/|meet\.briq\.sh\/)([\w-]{22})$/.exec(href);
  if(!match || !meetingLinks.decode(match[1]))return null;
  const card=element('a','','message-call-card message-meeting-link');
  card.href=href;
  card.target='_blank';
  card.rel='noreferrer';
  card.ariaLabel='Join Briq meeting shared by '+sender;
  const subtitle=quoted?card.hostname.replace(/^www\./,''):sender;
  card.append(...messageCallDetails('video','Briq meeting',subtitle),element('span','Join','invite-action'));
  return card;
}
function messageCallCard(call,own,author,id){
  const card=element('div','','message-call-card');
  const video=call.media==='video';
  const details=messageCallDetails(video?'video':'phone',video?'Video call':'Audio call',own?'You started a call':author);
  const join=button('Checking…',()=>joinMessageCall({...call,id},join),'message-call-join');
  join.dataset.room=call.room;
  join.disabled=true;
  card.append(...details,join);
  return card;
}

// The top workspace owns the ring even when Messages is in a split pane.
function startIncomingCalls(){
  if(window!==top || window.incomingCalls || !workspaceHasProviderAPI)return;
  let current,card,timer,ringTimer,expiry,audio,busy=false;
  let handled;
  function stop(id){
    if(!current || current.id!==id)return;
    clearInterval(ringTimer);
    clearTimeout(expiry);
    card?.remove();
    current=card=null;
    if(audio){audio.close().catch(()=>{});audio=null;}
  }
  function answer(id){
    if(!id)return;
    handled=id;
    stop(id);
    void collabRequest('answer-call',{},{id}).catch(()=>{});
  }
  window.incomingCalls={stop,answer};
  // A short alert tone only. Browsers may block playback until interaction.
  function ring(){
    try{
      audio ||= new AudioContext();
      if(audio.state==='suspended'){
        void audio.resume().catch(()=>{});
        return;
      }
      const now=audio.currentTime;
      const tone=audio.createOscillator(),level=audio.createGain();
      tone.frequency.value=480;
      level.gain.setValueAtTime(0,now);
      level.gain.linearRampToValueAtTime(.075,now+.025);
      level.gain.setValueAtTime(.075,now+.38);
      level.gain.linearRampToValueAtTime(0,now+.48);
      tone.connect(level).connect(audio.destination);
      tone.start();tone.stop(now+.5);
    }catch{}
  }
  function show(call){
    current=call;
    card=element('section','','incoming-call');
    card.setAttribute('role','region');
    card.setAttribute('aria-label','Incoming call');
    card.setAttribute('aria-live','polite');
    const avatar=element('span',call.name.trim().split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase(),'comm-avatar');
    const description=element('div');
    const kind=element('span',call.media==='video'?'Incoming video call':'Incoming audio call');
    kind.prepend(outlineIcon(call.media==='video'?'video':'phone'));
    description.append(element('strong',call.name),kind);
    const decline=button('Decline',()=>answer(call.id),'message-call-decline');
    const join=button('Join',()=>joinMessageCall(call,join),'message-call-join');
    card.append(avatar,description,decline,join);
    $('workspace-alert-stack').prepend(card);
    ring();
    ringTimer=setInterval(ring,2700);
    expiry=setTimeout(()=>stop(call.id),Math.min(35000,call.remaining));
  }
  async function check(){
    if(busy)return;
    busy=true;
    clearTimeout(timer);
    const workspace=currentMessagesWorkspace();
    try{
      if(meetingCallOpen() || briqPreferences.get('alerts')?.messages==='Off'){
        stop(current?.id);
        return;
      }
      const {call}=await collabRequest('incoming-call',{workspace},null,AbortSignal.timeout(5000));
      if(current && current.id!==call?.id)stop(current.id);
      if(!call || handled===call.id || workspace!==currentMessagesWorkspace())return;
      const muted=JSON.parse(workspaceStorage.getItem(messageBookmarksKey) || '{}');
      if(muted[call.conversation]?.muted || workspaceStorage.getItem('briq.messagePresence.'+call.recipient)==='dnd' ||
        !await callIsLive(call.room) || meetingCallOpen()){
        stop(call.id);
        return;
      }
      if(!current && handled!==call.id && workspace===currentMessagesWorkspace())show(call);
    }catch(error){
      if([401,403,404].includes(error.status))stop(current?.id);
    }finally{
      busy=false;
      timer=setTimeout(check,current?2300:4500);
    }
  }
  window.addEventListener('pagehide',()=>{clearTimeout(timer);stop(current?.id);});
  window.addEventListener('focus',check);
  window.addEventListener('briq-organization-changed',check);
  void check();
}
if(window===top && (window.briqIdentity || window.betaAccount))window.addEventListener('load',startIncomingCalls);

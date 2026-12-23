const messagesWorkspaceKey='briq.messages.workspace';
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
  return {user:handle,name:display || prefs.handle || 'Local user'};
}
async function ensureLocalMessagesSession(request=collabRequest){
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
}
function collabUrl(action,query={}) {
  const params=new URLSearchParams({action,workspace:query.workspace || currentMessagesWorkspace()});
  for(const [key,value] of Object.entries(query))if(key!=='workspace' && value!=null)params.set(key,value);
  return '/api/collab?'+params;
}
async function collabRequest(action,query={},data,signal) {
  const response=await fetch(collabUrl(action,query),{method:data?'POST':'GET',credentials:'same-origin',cache:'no-store',signal,
    headers:data?{'Content-Type':'application/json'}:{},body:data?JSON.stringify(data):undefined});
  if(!response.headers.get('content-type')?.includes('application/json')){
    const expired=response.status===401 || (response.redirected && new URL(response.url).pathname==='/sign-in.html');
    throw Object.assign(Error(expired?'Please sign in to Briq again.':'Unable to connect. Please try again.'),{status:response.status});
  }
  const result=await response.json();
  if(!response.ok)throw Object.assign(Error(result.error || 'Request failed.'),{status:response.status});
  return result;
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
function renderPublicMessages(host,openLogin=false,initialKind=null){
  const lifetime=new AbortController(),signal=lifetime.signal;
  const surface=element('section','','comm-page slack-messages');
  const status=element('p','','messages-status');status.setAttribute('role','status');
  host.append(surface);
  let user,profile={},rooms=[],people=[],channels=[],mode='loading',room=null,timer,generation=0,query='',pane='channel';
  let threadRoot=null,threadPaint,directory={members:[]},historySince=0,workspaces=[],workspaceId=currentMessagesWorkspace();
  const drafts=new Map();
  const saved=workspaceNavigation.restoringPosition?.messages;
  let resume=saved?.publicRoom ? saved : null;
  captureMessagePosition=()=>resume || {publicRoom:true,thread:mode==='thread',email:room?.id,name:room?.name,kind:room?.kind,anchor:threadRoot,query};
  function changed(){if(!signal.aborted && !resume)workspaceNavigation.changed();}
  messageCleanup=()=>{clearTimeout(timer);lifetime.abort();};
  const request=(action,params,data)=>collabRequest(action,params,data,signal);
  function errorText(error){if(!signal.aborted && error.name!=='AbortError')status.textContent=error.message;}
  function displayName(id){return directory.members.find(m=>m.id===id)?.name || (id===user?(profile.name || user):id);}
  function showGate(message,action){
    surface.replaceChildren();
    const empty=communicationEmpty('message','Sign in to Messages',message,action?[button(action.label,action.run)]:[]);
    surface.append(empty,status);
  }
  async function boot(){
    try{
      const session=await ensureLocalMessagesSession(request);
      if(session.user)return enter(session.user,session);
      if(window.synchronousStaticPreview && window.briqIdentity)return enter(window.briqIdentity.id,{name:window.briqIdentity.name,email:window.briqIdentity.email});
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
      else{
        surface.replaceChildren();
        const empty=communicationEmpty('message','Messages unavailable',error.status===404?'Restart the local workspace server, then reload this page.':'Unable to load conversations.',[button('Reload',()=>location.reload())]);
        surface.append(empty,status);
        errorText(error);
      }
    }
  }
  function enter(handle,session={}){
    user=handle;profile={name:session.name || handle,email:session.email || ''};
    workspaces=session.workspaces || [];
    workspaceId=session.workspace || currentMessagesWorkspace();
    surface.replaceChildren();
    const toolbar=element('header','','slack-toolbar');
    const search=element('input');search.type='search';search.placeholder='Search messages';search.setAttribute('aria-label','Search messages');
    search.oninput=()=>{query=search.value.trim();if(query.length>=2)void runSearch();else if(room)open(room);else inbox();};
    const tools=element('div','','slack-toolbar-actions');
    const invite=button('Invite',invitePerson);invite.dataset.invite='';
    tools.append(button('New channel',()=>compose('channel')),button('New message',()=>compose('direct')),button('Browse channels',showBrowse),invite,button('Mentions',showMentions),button('Local drafts',()=>{disposeMessages();host.replaceChildren();renderMessages(host,true);}));
    toolbar.append(search,tools);
    const shell=element('div','','slack-shell');
    const main=element('section','','slack-main');
    const thread=element('aside','','slack-thread');thread.hidden=true;
    shell.append(main,thread);surface.append(toolbar,shell,status);
    registerMessageNavigation({
      all:()=>{room=null;mode='inbox';pane='inbox';void refreshLists();},
      compose:()=>compose('direct'),
      channel:()=>compose('channel'),
      contacts:()=>compose('direct'),
      thread:row=>{
        const target=rooms.find(item=>item.id===row.id) || row.room;
        if(target)open(target);
      },
      state:()=>({current:room?.id, composing:mode==='compose', rows:rooms.map(item=>({id:item.id,name:item.name,room:item}))})
    });
    if(initialKind){compose(initialKind==='group'?'channel':initialKind);initialKind=null;}
    else if(resume?.thread && resume.email)open({id:resume.email,name:resume.name || resume.email,kind:resume.kind || 'channel',members:[]});
    else inbox();
    resume=null;
    void sync();
    const beat=()=>request('presence',{}, {state:document.hidden?'away':'active'}).catch(()=>{});
    beat();const presenceTimer=setInterval(beat,20000);
    const previous=messageCleanup;
    messageCleanup=()=>{clearInterval(presenceTimer);previous();};
  }
  function compose(kind){
    mode='compose';pane='compose';threadRoot=null;
    const main=surface.querySelector('.slack-main');
    const form=element('form','','messages-compose slack-compose-card');
    form.append(element('h2',kind==='channel'?'Create a channel':kind==='dm'?'New group message':'New message'));
    const name=kind==='channel'?field('Channel name','input','',form):null;
    if(name){name.required=true;name.maxLength=100;}
    const visibility=kind==='channel'?field('Visibility','select','',form):null;
    if(visibility){visibility.add(new Option('Public','public'));visibility.add(new Option('Private','private'));}
    const members=field(kind==='direct'?'Recipient':'People','input','',form);
    members.placeholder=kind==='direct'?'alex, or alex, sam for a group':'alex, sam';
    members.required=kind!=='channel';
    queueMicrotask(()=>(name || members).focus());
    const topic=kind==='channel'?field('Topic','input','',form):null;
    const feedback=element('p');feedback.setAttribute('role','status');
    const actions=element('div','','messages-compose-actions');
    actions.append(button('Cancel',inbox),element('button',kind==='channel'?'Create channel':'Open conversation'));
    form.append(actions,feedback);main.replaceChildren(form);
    form.onsubmit=async e=>{
      e.preventDefault();
      try{
        const names=members.value.split(/[\s,;]+/).filter(Boolean);
        const roomKind=kind==='direct' && names.length>1?'dm':kind;
        const created=await request('create',{}, {id:crypto.randomUUID(),kind:roomKind,visibility:visibility?.value,name:name?.value,topic:topic?.value,members:names});
        await refreshLists();open(created);
      }catch(error){feedback.textContent=error.message;}
    };
  }
  async function refreshLists(){
    const [inboxPage,dir,browse]=await Promise.all([request('inbox'),request('directory'),request('channels')]);
    rooms=(inboxPage.rooms || []).filter(r=>r.kind!=='board');
    directory=dir || {members:[]};people=directory.members || [];channels=browse.channels || [];
    try{
      const listed=await request('workspaces');
      workspaces=listed.workspaces || workspaces;
      workspaceId=listed.workspace || workspaceId;
    }catch{}
    updateMessageNavigation();paintSidebar();
    if(pane==='unreads')paintUnreads();
    else if(pane==='mentions')void showMentions();
    else if(!room && pane==='inbox' && mode==='inbox'){
      const next=rooms.find(item=>item.kind==='channel' && item.name==='general') || rooms[0];
      if(next)open(next);
    }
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
    const invite=surface.querySelector('.slack-toolbar-actions button[data-invite]');
    if(invite)invite.hidden=current?.kind==='personal' || String(workspaceId).startsWith('personal-');
  }
  function paintUnreads(){
    const main=surface.querySelector('.slack-main');
    const list=element('div','','slack-inbox');
    list.append(element('h2','Unreads'));
    for(const item of rooms.filter(r=>r.unread))list.append(button(item.name+' · '+item.last,()=>open(item),'messages-conversation'));
    if(!rooms.some(r=>r.unread))list.append(element('p','You are caught up.'));
    main.replaceChildren(list);
  }
  async function showMentions(){
    pane='mentions';
    try{
      const {mentions}=await request('mentions');
      const main=surface.querySelector('.slack-main');
      const list=element('div','','slack-inbox');list.append(element('h2','Mentions'));
      for(const item of mentions)list.append(button((item.roomName || 'Conversation')+' · '+item.message,()=>open(rooms.find(r=>r.id===item.room) || {id:item.room,name:item.roomName,kind:'channel',members:[]}),'messages-conversation'));
      if(!mentions.length)list.append(element('p','No mentions yet.'));
      main.replaceChildren(list);
    }catch(error){errorText(error);}
  }
  async function showBrowse(){
    pane='browse';
    await refreshLists();
    const main=surface.querySelector('.slack-main');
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
    try{
      const {matches}=await request('search',{q:query});
      const main=surface.querySelector('.slack-main');
      const list=element('div','','slack-inbox');list.append(element('h2','Search'));
      for(const item of matches)list.append(button(item.name+' · '+item.message,()=>open(rooms.find(r=>r.id===item.room) || {id:item.room,name:item.name,kind:'channel',members:[]}),'messages-conversation'));
      if(!matches.length)list.append(element('p','No matching messages.'));
      main.replaceChildren(list);
    }catch(error){errorText(error);}
  }
  function inbox(){
    mode='inbox';pane='inbox';room=null;threadRoot=null;
    surface.querySelector('.slack-thread')?.replaceChildren();
    if(surface.querySelector('.slack-thread'))surface.querySelector('.slack-thread').hidden=true;
    const main=surface.querySelector('.slack-main');
    if(main && !rooms.length)main.replaceChildren(communicationEmpty('message','Messages','Choose a channel or start a direct message.',[button('New message',()=>compose('direct')),button('New channel',()=>compose('channel'))]));
    else if(main)main.replaceChildren();
    paintSidebar();changed();
  }
  function open(item){
    mode='thread';pane='channel';room=item;threadRoot=null;historySince=0;updateMessageNavigation();changed();
    const main=surface.querySelector('.slack-main'),thread=surface.querySelector('.slack-thread');
    thread.hidden=true;thread.replaceChildren();
    const heading=element('header','','slack-header');
    const identity=element('div','','slack-header-copy');
    identity.append(element('h2',(item.kind==='channel'||item.kind==='group'?'# ':'')+(item.name || 'Conversation')));
    const topic=element('p',item.topic || item.members?.map(displayName).join(', ') || '','messages-note');
    identity.append(topic);
    const tools=element('div','','slack-header-tools');
    const memberCount=element('span',((item.members?.length || 0)===1?'1 member':(item.members?.length || 0)+' members'),'messages-note');
    tools.append(memberCount,button('Members',()=>showMembers(room || item)),button('Find',()=>finder.bar.hidden=!finder.bar.hidden));
    if(item.kind==='channel' || item.kind==='group' || item.kind==='dm')tools.append(button('Leave',async()=>{await request('leave',{room:item.id},{});await refreshLists();inbox();}));
    heading.append(identity,tools);
    const history=element('div','','messages-history slack-history'),log=element('ol','','messages-log slack-log');log.setAttribute('role','log');
    const finder=conversationFind(log);
    const typing=element('p','','slack-typing');typing.hidden=true;
    const rows=new Map();let painted='',since=0,paintThread=null;
    const draft=drafts.get(item.id) || {text:'',files:[],reply:null,id:crypto.randomUUID()};drafts.set(item.id,draft);
    const form=composer(item,draft,()=>sync());
    main.replaceChildren(heading,topic,finder.bar,history,typing,form);
    history.append(log);
    function channelItems(items){return items.filter(m=>!m.threadId);}
    function threadItems(items){return items.filter(m=>m.id===threadRoot || m.threadId===threadRoot);}
    function paint(target,items,inThread){
      const sorted=(inThread?threadItems(items):channelItems(items)).sort((a,b)=>a.sent-b.sent || a.id.localeCompare(b.id));
      target.replaceChildren(...sorted.map(m=>messageRow(item,m,inThread)));
    }
    function messageRow(conversation,m,inThread){
      const li=element('li','','slack-message');li.dataset.sourceMessage=m.id;
      const avatar=element('span',(displayName(m.author) || '?').slice(0,1).toUpperCase(),'comm-avatar');
      const body=element('div','','slack-message-body');
      const meta=element('div','','messages-bubble-meta');
      meta.append(element('strong',displayName(m.author)),element('time',messageDate.format(m.sent)));
      if(m.edited)meta.append(element('small','edited'));
      body.append(meta);
      if(m.quote)body.append(element('blockquote',displayName(m.quote.author)+' · '+m.quote.message,'messages-quote'));
      if(m.deleted)body.append(element('p','This message was deleted.','messages-note'));
      else if(m.message){const p=element('p');p.innerHTML=slackMarkdown(m.message);body.append(p);}
      for(const f of m.files || (m.file?[m.file]:[])){const a=element('a',f.name);a.href=collabUrl('file',{room:conversation.id,key:f.key,name:f.name});a.download=f.name;body.append(a);}
      const reactions=element('div','','slack-reactions');
      for(const [emoji,authors] of Object.entries(m.reactions || {})){
        reactions.append(button(emoji+' '+authors.length,()=>request('react',{room:conversation.id},{id:crypto.randomUUID(),target:m.id,emoji,remove:authors.includes(user)}).then(sync)));
      }
      const actions=element('div','','slack-message-actions');
      actions.append(button('Reply',()=>openThread(m)),button('React',()=>request('react',{room:conversation.id},{id:crypto.randomUUID(),target:m.id,emoji:'👍'}).then(sync)));
      if(m.author===user && !m.deleted){
        actions.append(button('Edit',async()=>{const next=prompt('Edit message',m.message);if(next!=null){await request('edit',{room:conversation.id},{id:crypto.randomUUID(),target:m.id,message:next});await sync();}}));
        actions.append(button('Delete',async()=>{await request('delete',{room:conversation.id},{id:crypto.randomUUID(),target:m.id});await sync();}));
      }
      const replies=[...rows.values()].filter(row=>row.threadId===(m.threadId || m.id) && row.id!==m.id).length;
      if(!inThread && replies)actions.append(button(replies===1?'1 reply':replies+' replies',()=>openThread(m)));
      body.append(reactions,actions);li.append(avatar,body);return li;
    }
    function openThread(message){
      threadRoot=message.threadId || message.id;thread.hidden=false;changed();
      const head=element('header','','slack-header');
      head.append(element('h2','Thread'),button('Close',()=>{threadRoot=null;thread.hidden=true;thread.replaceChildren();paint(log,[...rows.values()],false);}));
      const threadLog=element('ol','','messages-log slack-log');
      const threadDraft=drafts.get(item.id+':'+threadRoot) || {text:'',files:[],reply:message,id:crypto.randomUUID()};
      thread.replaceChildren(head,threadLog,composer(item,threadDraft,()=>sync(),threadRoot));
      paint(threadLog,[...rows.values()],true);
      paintThread=()=>paint(threadLog,[...rows.values()],true);
      request('read',{room:item.id},{at:Date.now(),thread:threadRoot}).catch(()=>{});
    }
    threadPaint=page=>{
      if(!page)return;
      if(page.room){
        room={...item,...page.room};
        topic.textContent=page.room.topic || page.room.members.map(displayName).join(', ');
        memberCount.textContent=(page.room.members?.length || 0)===1?'1 member':(page.room.members?.length || 0)+' members';
      }
      for(const row of page.items)rows.set(row.id,row);
      since=page.since || since;historySince=since;
      const key=JSON.stringify([...rows.values()].map(row=>[row.id,row.message,row.edited,row.deleted,row.reactions,row.threadId]));
      if(key!==painted){painted=key;paint(log,[...rows.values()],false);if(threadRoot)paintThread?.();}
      typing.hidden=!page.typing?.filter(name=>name!==user).length;
      typing.textContent=typing.hidden?'':page.typing.filter(name=>name!==user).map(displayName).join(', ')+' is typing';
      request('read',{room:item.id},{at:Date.now(),thread:threadRoot || undefined}).catch(()=>{});
    };
    paintSidebar();
    sync();
  }
  function composer(item,draft,after,replyTo=null){
    const form=element('form','','messages-compose slack-composer');
    const content=field('Message','textarea',draft.text,form);content.maxLength=4000;content.placeholder=replyTo?'Reply in thread':'Message '+(item.kind==='channel'?'#'+(item.name || ''):item.name || '');
    const file=field('Attach files (64 MB total)','input','',form);file.type='file';file.multiple=true;file.classList.add('slack-file');
    const fileInfo=element('span'),submit=element('button','Send'),attach=button('Attach',()=>file.click()),actions=element('div','','messages-compose-actions');
    const emoji=element('div','','slack-emoji');
    for(const mark of ['👍','🎉','❤️','😂','😮'])emoji.append(button(mark,()=>{content.value+=mark;draft.text=content.value;}));
    const suggest=element('div','','slack-suggest');suggest.hidden=true;
    actions.append(attach,fileInfo,submit);form.append(emoji,suggest,actions);
    file.onchange=()=>{draft.files=[...file.files];draft.id=crypto.randomUUID();fileInfo.textContent=draft.files.map(f=>f.name).join(', ');};
    content.oninput=()=>{
      draft.text=content.value;draft.id=crypto.randomUUID();
      request('typing',{room:item.id},{}).catch(()=>{});
      const at=content.value.split(/\s/).at(-1);
      if(at?.startsWith('@')){
        const term=at.slice(1).toLowerCase();
        const hits=[{id:'channel',name:'channel'},{id:'here',name:'here'},...people].filter(person=>person.name.toLowerCase().includes(term) || person.id.includes(term)).slice(0,6);
        suggest.hidden=!hits.length;suggest.replaceChildren(...hits.map(person=>button('@'+(person.name || person.id),()=>{
          content.value=content.value.replace(/@\S*$/,'@'+(person.id==='channel'||person.id==='here'?person.id:person.id)+' ');
          draft.text=content.value;suggest.hidden=true;content.focus();
        })));
      }else suggest.hidden=true;
    };
    content.addEventListener('keydown',event=>{if(event.key==='Enter' && !event.shiftKey && !event.isComposing){event.preventDefault();form.requestSubmit();}});
    form.onsubmit=async event=>{
      event.preventDefault();if(submit.disabled)return;
      if(!draft.text.trim()&&!draft.files.length){content.focus();return;}
      if(draft.files.length>8 || draft.files.reduce((sum,f)=>sum+f.size,0)>64*1024*1024){status.textContent='Choose up to eight files totaling 64 MB.';return;}
      submit.disabled=content.disabled=file.disabled=true;
      try{
        let payload={};
        if(draft.files.length){
          const descriptors=[];
          for(const f of draft.files){const hash=await crypto.subtle.digest('SHA-256',await f.arrayBuffer());
            descriptors.push({name:f.name,size:f.size,digest:Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')});}
          const {uploads}=await request('prepare-files',{room:item.id},{id:draft.id,files:descriptors});
          for(const [index,upload] of uploads.entries())if(!upload.ready){
            const f=draft.files[index];fileInfo.textContent='Uploading '+f.name;
            if(upload.local){
              const response=await fetch(collabUrl('upload',{room:item.id,key:upload.key}),{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/octet-stream'},body:f,signal});
              if(!response.ok)throw Error('The file could not be uploaded.');
            }else{
              const {put}=await import('/upload-client.js');
              await put(upload.pathname,f,{access:'private',token:upload.token,contentType:'application/octet-stream',multipart:f.size>8*1024*1024,abortSignal:signal});
            }
          }
          payload={uploaded:true};
        }
        await request('send',{room:item.id},{id:draft.id,message:draft.text,...payload,replyTo:replyTo || draft.reply?.id || null});
        Object.assign(draft,{text:'',files:[],reply:null,id:crypto.randomUUID()});content.value=file.value=fileInfo.textContent='';
        await after();
      }catch(e){errorText(e);}finally{submit.disabled=content.disabled=file.disabled=false;}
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
  let syncIndex=0,lastUnread=0;
  document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden && user)void sync();},{signal});
  window.addEventListener('briq-organization-changed',async event=>{
    const next=event.detail?.id;
    if(!user || !next || next===workspaceId)return;
    setMessagesWorkspace(next);
    workspaceId=next;room=null;threadRoot=null;mode='inbox';pane='inbox';
    try{await refreshLists();}catch(error){errorText(error);}
  },{signal});
  async function sync(){
    clearTimeout(timer);if(!user)return;
    const version=generation,ticket=++syncIndex;
    try{
      await refreshLists();
      if(mode==='thread' && room){
        const page=await request('history',{room:room.id,...(historySince?{since:historySince}:{})});
        if(version===generation && ticket===syncIndex)threadPaint?.(page);
      }
      const unread=rooms.reduce((sum,item)=>sum+(item.unread || 0),0);
      if(unread>lastUnread && window.briqPreferences)briqPreferences.notify?.('messages','You have unread messages.',undefined,{type:'Messages'});
      lastUnread=unread;
    }catch(e){if(e.status===401)boot();else errorText(e);}
    finally{if(!signal.aborted && !document.hidden && user)timer=setTimeout(sync,mode==='thread'?2500:6000);}
  }
  boot();
}

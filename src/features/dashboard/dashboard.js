// The browser tab owns a dashboard until the user opens its URL/search field.
const workspaceDashboard=(()=>{
  const widgets={
    Calendar:['calendar','Calendar','#f5a342'],Mail:['mail','Email','#68b4fa'],
    Messages:['message','Messages','#65c993'],Meetings:['video','Meetings','#ef91b8'],
    Tasks:['form','Tasks','#b897ed'],Review:['review','Tasks'],Drafts:['draft','Drafts'],Scheduled:['scheduled','Scheduled'],
    Recents:['recent','Recent'],Activity:['activity','Activity'],Plugins:['plug','Plugins'],Shared:['link','Shared'],
    Usage:['chart','usage','#72bfee'],Notes:['note','Notes','#f6b275'],
    Checklist:['form',null,'#79cdb5'],Deadlines:['deadline','Tasks','#efae84'],
    Starred:['star','Starred'],Folders:['folder','Folders'],Chats:['composeChat','Chats'],
    Docs:['doc','Docs'],Sheets:['sheet','Sheets'],Slides:['slide','Slides'],
    Drawings:['drawing','Drawings'],Charts:['chart','Charts'],Forms:['form','Forms'],
    PDFs:['doc','PDFs','#f28079'],Databases:['sheet','Databases','#67c8bf'],Code:['code','Code','#80adff'],
    Simulations:['simulation','Simulations','#82bfff'],Bots:['agents','Agents','#92d6bc'],
    Skills:['skill','Agents','#e5b670'],Workflows:['workflow','Agents','#bf9cff'],
    CRM:['people','CRM','#7dbaff'],Organizations:['building','Organizations','#ebb669'],
    Contacts:['profile','CRM','#8cd1ab'],Calls:['phone','CRM','#68c6e1']
  };
  const defaults=Object.keys(widgets).slice(0,12),layoutKey='synchronous.dashboardLayout.v2';
  function widgetIcon(id){
    const [glyph,page]=widgets[id];
    if(id==='PDFs'||id==='Databases'||Object.hasOwn(toolSections,id)){
      const icon=workspaceTabIcon(id==='PDFs'?'PDF':id==='Databases'?'Database':page,glyph);
      icon.style.color=widgets[id][2];
      return icon;
    }
    if(!['Calendar','Mail','Messages','Meetings','Tasks'].includes(id)){
      const icon=workspaceAppIcon(glyph);
      if(id==='Starred')icon.style.cssText='fill:#f3c563;color:#f3c563';
      return icon;
    }
    return workspaceTabIcon(page,glyph);
  }
  const filters={Hub:'libraryGrid',Pinned:'pin',Starred:'star',Today:'sun',Upcoming:'calendar',Overdue:'recent',Read:'message',Unread:'mail'};
  const accountChoices=()=>[['local','Briq'],...accounts.map(a=>[accountId(a),a.email||a.provider])];
  function hubAccounts(){
    const {trigger,panel}=mailToolbarMenu('Accounts','home','start');
    const add=addSourceAction(panel,'Mail');
    panel.addEventListener('beforetoggle',event=>{if(event.newState==='open')refresh();});
    const pick=accountPicker(panel,()=>accountChoices().map(([key])=>key).filter(enabled),selection=>{
      sources=selection.size===accountChoices().length?new Set():selection;
      draw();
      notify();
    });
    function refresh(){
      const rows=accountChoices().map(([key,label])=>{
        const row=pick(element('button','','mail-account-choice'),[key]);
        row.append(outlineIcon(key==='local'?'profile':'mail'),element('span',label));
        return row;
      });
      panel.replaceChildren(panel.firstElementChild,...rows,add);
    }
    return {trigger,panel,refresh};
  }
  let active,filter='Hub',layout,editing=false,accounts=[],sources=new Set();
  const enabled=id=>!sources.size || sources.has(id);
  const accountId=a=>a.provider+':'+(a.connectionId||a.email||'');
  const stamp=value=>new Date(value).getTime()||0;
  const time=value=>new Date(value).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'});
  const date=value=>new Date(value).toLocaleDateString([],{month:'short',day:'numeric'});
  const when=value=>localDayKey(new Date(value))===localDayKey(new Date())?time(value):date(value);
  const notify=()=>window.dispatchEvent(new CustomEvent('section-navigation-changed'));
  function settings(){
    try{
      const ids=JSON.parse(workspaceStorage.getItem(layoutKey));
      if(Array.isArray(ids))return [...new Set(ids.filter(id=>Object.hasOwn(widgets,id)))];
    }catch{}
    return [...defaults];
  }
  function setLayout(next){
    const addedUsage=next.includes('Usage')&&!layout.includes('Usage');
    layout=next;
    try{workspaceStorage.setItem(layoutKey,JSON.stringify(layout));}
    catch{workspaceAlert('Could not save dashboard layout.');}
    if(addedUsage)reload();else draw();
  }
  function move(id,to){
    const {grid}=active;
    const before=new Map([...grid.querySelectorAll('.hub-card:not([hidden])')].map(card=>[card.dataset.widget,card.getBoundingClientRect()]));
    const next=layout.filter(key=>key!==id);
    next.splice(to,0,id);
    if(layout.indexOf(id)===to)draw();
    else setLayout(next);
    if(matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    for(const card of grid.children){
      const from=before.get(card.dataset.widget);
      if(!from || card.hidden)continue;
      const end=card.getBoundingClientRect(),x=from.left-end.left,y=from.top-end.top;
      if(Math.abs(x)+Math.abs(y)<.5)continue;
      card.animate([{translate:x+'px '+y+'px'},{translate:'0 0'}],
        {id:'widget-slide',duration:180,easing:'cubic-bezier(.2,.75,.25,1)'});
    }
  }
  function beginWidgetDrag(event){
    if(!editing || !event.isPrimary || event.button!==0 || active.cancelDrag)return;
    const card=event.target.closest('.hub-card');
    if(!card || event.target.closest('input,select,textarea,.icon-button,[contenteditable]'))return;
    const state=active,{grid,root}=state,host=root.parentElement;
    const {pointerId,clientX:startX,clientY:startY}=event;
    const listeners=new AbortController(),options={signal:listeners.signal};
    let slots,source,target,x,y,frame,origin;
    const cancel=()=>finish(false);
    state.cancelDrag=cancel;
    function finish(commit){
      listeners.abort();
      cancelAnimationFrame(frame);
      state.cancelDrag=null;
      if(!slots)return;
      if(grid.hasPointerCapture(pointerId))grid.releasePointerCapture(pointerId);
      state.dragging=false;
      if(state!==active)return;
      const destination=slots[commit?target:source].node.dataset.widget;
      move(card.dataset.widget,layout.indexOf(destination));
    }
    function track(e){
      if(e.pointerId!==pointerId)return;
      x=e.clientX;y=e.clientY;
      if(!slots){
        if(Math.hypot(x-startX,y-startY)<5)return;
        if(!card.isConnected || card.hidden || !editing)return cancel();
        grid.setPointerCapture(pointerId);
        state.dragging=true;
        const nodes=[...grid.querySelectorAll('.hub-card:not([hidden])')];
        for(const node of nodes)for(const a of node.getAnimations())if(a.id==='widget-slide')a.cancel();
        // Use the original grid slots for hit testing, independent of moving cards.
        origin=grid.getBoundingClientRect();
        slots=nodes.map(node=>({node,box:node.getBoundingClientRect()}));
        source=target=nodes.indexOf(card);
        card.classList.add('hub-dragging');
      }
      if(!frame)frame=requestAnimationFrame(position);
    }
    function position(){
      frame=0;
      const viewport=host.getBoundingClientRect(),bounds=grid.getBoundingClientRect();
      const box=slots[source].box;
      if(bounds.width!==origin.width || bounds.height!==origin.height)return cancel();
      const left=Math.max(bounds.left,Math.min(bounds.right-box.width,x-startX+box.left));
      const top=Math.max(bounds.top,Math.min(bounds.bottom-box.height,y-startY+box.top));
      const dx=left-bounds.left+origin.left-box.left,dy=top-bounds.top+origin.top-box.top;
      card.style.translate=dx+'px '+dy+'px';
      let nearest=source,distance=Infinity;
      slots.forEach(({box:slot},i)=>{
        const d=(box.left+dx-slot.left)**2+(box.top+dy-slot.top)**2;
        if(d<distance){nearest=i;distance=d;}
      });
      if(nearest!==target){
        target=nearest;
        const order=slots.slice();
        order.splice(target,0,...order.splice(source,1));
        order.forEach(({node,box},i)=>{
          if(node===card)return;
          const next=slots[i].box;
          node.style.translate=(next.left-box.left)+'px '+(next.top-box.top)+'px';
        });
      }
      const edge=Math.min(54,viewport.height/5);
      const scroll=y<viewport.top+edge ? Math.max(-1,(y-viewport.top)/edge-1)
        : Math.min(1,Math.max(0,1-(viewport.bottom-y)/edge));
      if(scroll){
        const start=host.scrollTop;
        host.scrollTop+=scroll*12;
        if(host.scrollTop!==start)frame=requestAnimationFrame(position);
      }
    }
    window.addEventListener('pointermove',track,options);
    window.addEventListener('pointerup',e=>{
      if(e.pointerId!==pointerId)return;
      if(slots){
        x=e.clientX;y=e.clientY;
        cancelAnimationFrame(frame);
        position();
      }
      if(state.cancelDrag)finish(true);
    },options);
    window.addEventListener('pointercancel',e=>{if(e.pointerId===pointerId)cancel();},options);
    grid.addEventListener('lostpointercapture',e=>{if(e.target===grid && e.pointerId===pointerId)cancel();},options);
    window.addEventListener('blur',cancel,options);
    window.addEventListener('resize',cancel,options);
    window.addEventListener('keydown',e=>{
      if(e.key==='Escape' && slots){e.preventDefault();e.stopPropagation();cancel();}
    },{...options,capture:true});
  }
  function chooseWidget(){
    const dialog=element('dialog','','hub-picker');
    const top=element('header');
    dialog.setAttribute('aria-label','Customize Home');
    top.append(element('strong','Customize Home'),iconButton('Close','close',()=>dialog.close()));
    dialog.append(top);
    for(const id of Object.keys(widgets)){
      const row=element('label'),toggle=element('input');
      toggle.type='checkbox';toggle.checked=layout.includes(id);
      toggle.onchange=()=>setLayout(toggle.checked?[...layout,id]:layout.filter(key=>key!==id));
      row.append(widgetIcon(id),element('span',id),toggle);
      dialog.append(row);
    }
    dialog.onclose=()=>dialog.remove();
    document.body.append(dialog);dialog.showModal();
  }
  const actions=[['Widget','libraryGrid',chooseWidget],['Task','form',()=>sourceTaskDialog()],['Event','calendar',()=>calendarNewEvent()],['Meeting','video',()=>editRecord({type:'meeting',title:'',when:calendarTime(new Date(),false)})]];
  function navigation(ui){
    const menu=ui.disclosure('New','plus');
    for(const action of actions)menu.item(...action).parentElement.classList.add('sidebar-create-menu');
    const picker=ui.disclosure('All accounts','profile');
    const choices=accountChoices();
    const rows=[];
    for(const [key,label] of choices){
      const input=picker.checkbox(label,'',enabled(key),checked=>{
        if(!sources.size)sources=new Set(choices.map(([id])=>id));
        if(checked)sources.add(key);else if(sources.size>1)sources.delete(key);
        if(!sources.size || sources.size===choices.length)sources.clear();
        for(const [id,box] of rows)box.checked=enabled(id);
        draw();
      });
      input.parentElement.querySelector('img').replaceWith(outlineIcon(key==='local'?'profile':'mail'));
      rows.push([key,input]);
    }
    shortcuts(ui,showHubFilter,filter);
  }
  function shortcuts(ui,open,selected){
    for(const [label,glyph] of Object.entries(filters)){
      const row=ui.item(label,glyph,()=>open(label),selected===label);
      if(label==='Hub' && selected)row.style.marginTop='12px';
    }
    for(const [label,glyph] of [['Archived','archive'],['Deleted','trash'],['Tags','tag']]){
      const row=ui.item(label,glyph,()=>open(label));
      if(label==='Archived')row.style.marginBlockStart='var(--sidebar-group-gap,12px)';
    }
  }
  function showHubFilter(label){
    if(!active)return;
    if(active.root.hidden)active.returnToHub();
    if(!Object.hasOwn(filters,label)){
      const glyph={Archived:'archive',Deleted:'trash',Tags:'tag'}[label];
      if(glyph)active.visit({name:label,glyph,open:()=>openSpaceSection(label.toLowerCase())});
      return;
    }
    filter=label;
    active.root.parentElement.scrollTop=0;
    draw();
    notify();
  }
  window.showHubFilter=showHubFilter;
  function iconButton(label,glyph,run){
    const b=button('',run,'icon-button');b.title=b.ariaLabel=label;b.append(outlineIcon(glyph));return b;
  }
  function mount(host,dialog,focus,visit,visible,returnToHub){
    const root=element('div','','workspace-hub'),grid=element('div','','hub-grid');
    grid.addEventListener('pointerdown',beginWidgetDrag);
    grid.addEventListener('dragstart',e=>{if(editing)e.preventDefault();});
    const head=element('header','','hub-head'),accountMenu=hubAccounts();
    const create=libraryPopup('New','plus');
    create.trigger.classList.add('hub-new');
    create.trigger.append(element('span','New'),outlineIcon('chevronDown'));
    for(const [name,glyph,run] of actions){
      const option=button(name,()=>{create.panel.hidePopover();run();});
      option.prepend(name==='Widget'?outlineIcon(glyph):workspaceTabIcon('Page',glyph));create.panel.append(option);
    }
    const customize=button('',chooseWidget,'hub-customize');
    customize.ariaLabel=customize.title='Customize';
    customize.append(outlineIcon('plus'),element('span','Customize'),outlineIcon('chevronDown'));
    customize.setAttribute('aria-haspopup','dialog');
    const reorder=iconButton('Rearrange widgets','grid',()=>{editing=!editing;draw();});
    const grip=reorder.firstChild;
    grip.replaceChildren();
    for(const x of [8,16])for(const y of [4,12,20]){
      const dot=document.createElementNS(grip.namespaceURI,'circle');
      dot.setAttribute('cx',x);dot.setAttribute('cy',y);dot.setAttribute('r',1.6);
      dot.setAttribute('fill','currentColor');dot.setAttribute('stroke','none');grip.append(dot);
    }
    const [more,options]=toolbarMore('Home options',[['Refresh Home',reload],['Reset layout',()=>setLayout([...defaults])]]);
    const toolbar=element('div','','hub-toolbar'),input=element('input');
    input.type='search';
    input.placeholder='Search Home';
    input.setAttribute('aria-label',input.placeholder);
    const searchRow=toolbarSearch(input),find=pageSearchToggle(searchRow);
    find.classList.add('icon-button');
    const empty=element('p','No matches on Home','hub-empty');
    empty.setAttribute('role','status');
    function filterWidgets(){
      const query=input.value.trim().toLowerCase();
      let found=false;
      for(const card of grid.querySelectorAll('.hub-card')){
        const match=!query || [...card.querySelectorAll('.hub-title,.hub-content,.hub-line,.hub-plugins button')]
          .some(part=>(part.title || part.textContent).toLowerCase().includes(query));
        card.hidden=!match;
        if(match)found=true;
      }
      empty.hidden=!query || found || !grid.querySelector('.hub-card');
    }
    input.oninput=()=>{filterWidgets();host.scrollTop=0;};
    head.append(accountMenu.trigger,accountMenu.panel,create.trigger,customize,reorder,find,more,create.panel,options);
    toolbar.append(head,searchRow);
    root.append(toolbar,grid,empty);host.prepend(root);
    active={root,grid,dialog,accountMenu,reorder,find,filterWidgets,focus,visit,returnToHub,rooms:[],mail:[],drafts:[],shared:[],events:[],pending:true};
    root.hidden=!visible;dialog.classList.toggle('hub-resting',visible);
    // A single widget opened by Scout is local to this call frame. Do not
    // read or persist a change to the user's regular Home arrangement.
    const widget=window.frameElement?.dataset.scoutWidget;
    if(['Review','Deadlines','Checklist','Usage'].includes(widget)){
      root.classList.add('scout-widget');
      active.singleWidget=widget;
      head.replaceChildren();
    }
    layout=active.singleWidget?[active.singleWidget]:settings();
    $('file-action-dialog')?.addEventListener('close',reload);
    active.timer=setInterval(()=>{if(!document.hidden && root.getClientRects().length && !editing && !root.querySelector(".hub-add-item:focus-within") && !root.querySelector(':popover-open'))reload();},120000);
    reload();
  }
  function unmount(){
    if(!active)return;
    active.cancelDrag?.();
    active.stopHeatmap?.();
    clearInterval(active.timer);
    $('file-action-dialog')?.removeEventListener('close',reload);
    active.root.remove();active.dialog.classList.remove('hub-resting');active=null;editing=false;
  }
  function search(){
    if(!active)return;
    active.root.hidden=true;active.dialog.classList.remove('hub-resting');active.focus();
  }
  function hideSearch(){
    if(!active || !active.root.hidden)return false;
    active.root.hidden=false;active.dialog.classList.add('hub-resting');active.find.focus({preventScroll:true,focusVisible:false});return true;
  }
  // Call panes share the underlying files but connected widgets have
  // independent snapshots. Refresh only the affected cards after a save.
  const affected={
    Calendar:['Calendar','Scheduled','Meetings','Drafts'],
    Mail:['Mail','Drafts'],Messages:['Messages'],
    Files:['Tasks','Review','Deadlines','Recents','Starred','Folders','Chats','Notes','Docs','Sheets','Slides','Drawings','Charts','Forms','PDFs','Databases','Code']
  };
  function refresh(key){
    const state=active;
    if(!state || !affected[key])return;
    state.timers??={};
    clearTimeout(state.timers[key]);
    state.timers[key]=setTimeout(()=>{
      if(state!==active)return;
      if(key==='Files')redrawCards(affected[key]);
      else void reload(key);
    },60);
  }
  async function reload(only){
    // The regular reload is also a DOM event listener.
    if(typeof only!=='string')only=null;
    const state=active;
    if(!state)return;
    if(!only){
      state.token=Symbol();
      state.reads=new Map();
      state.failures=new Set();
      state.pending=true;
      state.events=localRecordsFor('Scheduled').filter(visibleCalendarRecord);
      draw();
    }
    const {token,failures}=state;
    const current=()=>state===active && state.token===token;
    async function load(key,fetchData,update){
      if(only && only!==key)return;
      const ticket=Symbol();
      state.reads.set(key,ticket);
      const latest=()=>current() && state.reads.get(key)===ticket;
      try{
        const data=await fetchData();
        if(!latest())return;
        failures.delete(key);
        update(data);
      }catch{if(latest())failures.add(key);}
      if(latest()){
        if(only)redrawCards(affected[key]);
        else draw();
      }
    }
    await Promise.all([
      load('Shared',async()=>{
        if(!window.betaAccount && !window.briqIdentity)return files.filter(f=>!f.trash).map(f=>({...f,id:f.sharedDocument||existingSharedId(f)})).filter(f=>f.id);
        return (await fileAccountRequest(null,'file-list',{after:''})).items;
      },items=>{state.shared=items;}),
      load('Mail',async()=>{
        const boxes=(await getMailAccounts()).filter(a=>a.connected);
        async function readFolder(folder){
          const pages=await Promise.allSettled(boxes.map(async a=>{
            const pins=folder==='inbox'?pinnedMail(a):[];
            const {items}=await mailPage(a,folder,'');
            return items.map(item=>({...item,account:a,pinned:pins.some(pin=>pin.id===item.id)}));
          }));
          return {failed:pages.some(p=>p.status==='rejected'),items:pages.flatMap(p=>p.value||[]).sort((a,b)=>stamp(b.date)-stamp(a.date))};
        }
        const [mail,drafts]=await Promise.all([readFolder('inbox'),readFolder('drafts')]);
        return {boxes,mail,drafts};
      },data=>{accounts=data.boxes;
        sources=new Set(accountChoices().map(([key])=>key).filter(key=>sources.has(key)));
        if(state.accountMenu.panel.matches(':popover-open'))state.accountMenu.refresh();
        if(data.mail.failed)failures.add('Mail');
        if(data.drafts.failed)failures.add('Drafts');else failures.delete('Drafts');
        state.mail=data.mail.items;state.drafts=data.drafts.items;notify();}),
      load('Messages',()=>collabRequest('inbox'),data=>{
        state.rooms=(data.rooms||[]).filter(r=>r.kind!=='board'&&!r.archived&&!r.trash).sort((a,b)=>stamp(b.updated)-stamp(a.updated));
        acknowledgeInbox(currentMessagesWorkspace(),state.rooms);
      }),
      load('Calendar',async()=>calendarUpcoming('all',await getCalendarAccounts()),data=>{state.events=data.events;}),
      layout.includes('Usage')&&load('Storage',()=>workspaceStorageSummary(),data=>{state.storage=data;}),
      layout.includes('Usage')&&load('Usage',()=>workspaceUsageSummary(7),data=>{state.usage=data;})
    ]);
    if(current() && !only){state.pending=false;draw();}
  }
  function matches(item,day){
    switch(filter){
      case 'Today':return day===localDayKey(new Date());
      case 'Upcoming':return day>=localDayKey(new Date()) && item.status!=='Done';
      case 'Overdue':return day && day<localDayKey(new Date()) && item.status!=='Done';
      case 'Pinned':return item.pinned || item.tabPinned;
      case 'Starred':return item.starred;
      case 'Read':return !item.unread;
      case 'Unread':return item.unread;
      default:return true;
    }
  }
  function line(title,detail,meta,run){
    const row=button('',run,'hub-line'),copy=element('span','','hub-copy');
    copy.append(element('span',title));
    if(detail)copy.append(element('small',detail));
    row.append(copy);
    if(meta)row.append(element('small',meta));
    row.title=[title,detail].filter(Boolean).join(' · ');
    return row;
  }
  const quickCreate={Drawings:'Drawing',Charts:'Chart',Forms:'Form',Databases:'Database',Code:'Snippet'};
  const toolSections={Simulations:'runs',Bots:'agents',Skills:'skills',Workflows:'',CRM:'deal',Contacts:'person',Calls:'call',Organizations:'company',Code:''};
  function openTool(id,item){
    const [glyph,page]=widgets[id];
    active.visit({name:id,glyph,open:()=>{
      if(page==='CRM')return crmNavigate(toolSections[id],item?.id);
      if(item && id==='Skills')return agentTools.openSkill(item);
      if(item && id==='Workflows')return agentTools.openWorkflow(item);
      const section=item && id==='Bots'?'agent':item?.kind==='scenario'?'scenario':toolSections[id];
      navigate(page,null,null,null,{section,id:item?.id});
    }});
  }
  function renderRecords(body,id){
    let rows;
    if(id==='Simulations'){
      const records=simulations.store.read();
      rows=records.filter(r=>r.kind==='run');
      if(!rows.length)rows=records.filter(r=>r.kind==='scenario');
    }else if(id==='Skills')rows=scoutSkills();
    else if(id==='Workflows')rows=agentTools.tool.store.read();
    else if(id==='Bots')rows=toolRecords('agents').read().filter(item=>!item.agentState);
    else rows=crmRead().filter(r=>r.kind===toolSections[id]);
    const timestamp=r=>stamp(r.when||r.updated||r.created);
    const items=rows.filter(r=>!r.trash&&!r.archived&&matches(r,timestamp(r)?localDayKey(new Date(timestamp(r))):null));
    for(const item of items.sort((a,b)=>timestamp(b)-timestamp(a)).slice(0,3)){
      const detail=id==='Simulations'?(item.kind==='run'?'Completed':'Scenario'):
        item.email||item.domain||item.stage||item.description||'';
      const preview=id==='Bots'?detail||item.task||item.instructions:detail;
      const row=line(item.name,preview,timestamp(item)?when(timestamp(item)):'',()=>openTool(id,item));
      if(id==='Bots'){
        body.classList.add('hub-bots');
        row.prepend(agentTools.face(item));
      }
      body.append(row);
    }
  }
  function openPage(id){
    if(Object.hasOwn(toolSections,id))return openTool(id);
    const [glyph,page]=widgets[id];
    if(id==='Checklist')return active.grid.querySelector('.hub-add-item input')?.focus();
    if(id==='Usage')return openWorkspaceSettings('usage');
    active.visit({name:id,glyph,open:()=>window.showTabRoute(page)});
  }
  function fillCard(body,id,now){
    renderWidget(body,id,now);
    if(!body.childElementCount)body.append(element('p',active.failures.has(id)?'Could not load '+id.toLowerCase():active.pending?'Loading…':filter==='Hub'?({Review:'No tasks to review',Shared:'No shared files yet',Scheduled:'Nothing scheduled'}[id]||'No '+id.toLowerCase()+' yet'):'No matching items','hub-empty'));
  }
  function redrawCards(ids){
    const now=new Date();
    for(const body of active.grid.querySelectorAll('.hub-content')){
      if(!ids.includes(body.dataset.card))continue;
      body.replaceChildren();
      fillCard(body,body.dataset.card,now);
    }
    active.filterWidgets();
  }
  function draw(){
    if(!active || active.dragging)return;
    const {grid,reorder}=active;
    const now=new Date();
    reorder.setAttribute('aria-pressed',String(editing));
    grid.classList.toggle('reordering',editing);
    const visible=layout.filter(id=>{
      if(!enabled('local') && !['Mail','Drafts'].includes(id))return false;
      if(filter==='Hub')return true;
      if(filter==='Overdue')return id==='Tasks'||id==='Deadlines';
      if(filter==='Read'||filter==='Unread')return ['Mail','Messages'].includes(id);
      if(filter==='Upcoming')return ['Calendar','Meetings','Tasks','Scheduled','Review','Deadlines'].includes(id);
      return !['Activity','Usage','Plugins','Checklist'].includes(id);
    });
    active.stopHeatmap?.();
    active.stopHeatmap=null;
    grid.replaceChildren();
    for(const id of visible){
      const [,,color]=widgets[id];
      const card=element('section','','hub-card'),header=element('header'),title=button(id,()=>openPage(id),'hub-title');
      title.prepend(widgetIcon(id));if(color)card.style.setProperty('--tone',color);
      header.append(title);
      if(editing){
        card.dataset.widget=id;
        const shift=(label,icon,step)=>{
          const target=layout.indexOf(visible[visible.indexOf(id)+step]);
          const b=iconButton(label+' '+id,icon,()=>move(id,target));b.disabled=target<0;return b;
        };
        header.append(shift('Move earlier','previous',-1),shift('Move later','next',1));
      }else{
        const [more,menu]=toolbarMore(id+' options',[[id==='Checklist'?'Add item':'Open '+id,()=>openPage(id)],['Rearrange widgets',()=>{editing=true;draw();}],['Remove widget',()=>setLayout(layout.filter(key=>key!==id))]]);
        header.append(more,menu);
      }
      const body=element('div','','hub-content');
      body.dataset.card=id;
      card.append(header,body);grid.append(card);
      fillCard(body,id,now);
    }
    active.filterWidgets();
    if(!visible.length)grid.append(button(layout.length?'No matching widgets · Show Hub':'Add a widget',()=>{if(!layout.length)return chooseWidget();filter='Hub';sources.clear();notify();draw();},'hub-empty'));
  }
  function renderChecklist(body){
    const key='synchronous.dashboardChecklist';
    let items=[];
    try{
      const saved=JSON.parse(workspaceStorage.getItem(key));
      if(Array.isArray(saved))items=saved.filter(item=>typeof item?.text==='string');
    }catch{}
    const list=element('div','','hub-items'),form=element('form','','hub-add-item');
    const input=element('input'),add=iconButton('Add checklist item','plus');
    input.placeholder=input.ariaLabel='Add an item';
    input.maxLength=180;
    input.value=active.checklistDraft||'';
    input.oninput=()=>{active.checklistDraft=input.value;};
    add.type='submit';
    form.append(input,add);
    body.append(list,form);
    function saveItems(next){
      try{workspaceStorage.setItem(key,JSON.stringify(next));}
      catch{workspaceAlert('Could not save checklist.');return false;}
      items=next;
      return true;
    }
    function renderItems(){
      list.replaceChildren();
      for(const item of items){
        const row=element('div','','hub-task'),label=element('label'),box=element('input');
        box.type='checkbox';box.checked=item.done;
        box.onchange=()=>{
          item.done=box.checked;
          if(!saveItems(items))item.done=box.checked=!box.checked;
        };
        label.append(box,element('span',item.text));
        row.append(label,iconButton('Remove '+item.text,'close',()=>{
          if(saveItems(items.filter(entry=>entry!==item)))row.remove();
        }));
        list.append(row);
      }
    }
    form.onsubmit=event=>{
      event.preventDefault();
      const text=input.value.trim();
      if(text&&saveItems([...items,{text,done:false}])){
        active.checklistDraft=input.value='';
        renderItems();list.scrollTop=list.scrollHeight;
      }
      input.focus();
    };
    renderItems();
  }
  function draftNames(value){
    const recipients=String(value||'').match(/(?:"[^"]*"|[^,;"]+)+/g)||[];
    return recipients.map(raw=>{
      const name=raw.replace(/<[^>]*>/g,'').trim().replace(/^"|"$/g,'');
      if(name && !name.includes('@'))return name;
      const label=mailSenderLabel({from:raw});
      return label.includes('@')?'':label;
    }).filter(Boolean).join(', ');
  }
  function renderWidget(body,id,now){
    const {events,rooms,mail,storage,usage,visit}=active;
    const today=localDayKey(now);
    function meter(label,value,ratio){
      const row=element('div','','hub-meter');
      row.append(element('span',label),element('small',value));
      if(Number.isFinite(ratio)){
        const track=element('div'),fill=element('div');
        fill.style.width=Math.max(0,Math.min(100,ratio*100))+'%';
        track.append(fill);row.append(track);
      }
      body.append(row);
    }
    if(id==='Calendar' || id==='Meetings'){
      const meetings=id==='Meetings';
      const list=events.filter(e=>(!meetings||e.type==='meeting') && matches(e,localDayKey(calendarDate(e.when))));
      if(!meetings){
        const week=element('div','','hub-week');
        for(let i=0;i<7;i++){
          const d=new Date(now);d.setDate(d.getDate()-(now.getDay()+6)%7+i);
          const day=button('',()=>{calendarState.date=d;openPage('Calendar');});
          day.append(element('small',d.toLocaleDateString([],{weekday:'short'})),element('span',d.getDate()));
          day.ariaLabel=d.toDateString();
          if(localDayKey(d)===today)day.setAttribute('aria-current','date');
          week.append(day);
        }
        body.append(week);
      }else if(list.length)body.append(element('small','Up next'));
      for(const e of list.slice(0,meetings?2:3)){
        const start=calendarDate(e.when);
        const timing=e.allDay?date(start):when(start);
        const row=line(e.title||'Untitled',meetings?timing:'',meetings?'':timing,()=>openScheduledItem(e));
        const url=e.join||e.url;
        if(meetings && safeMeetingUrl(url)){
          const group=element('div','','hub-call');
          group.append(row,meetingAnchor('Join',url));body.append(group);
        }else body.append(row);
      }
      if(!list.length)body.append(element('p',active.pending?'Loading…':meetings?'No upcoming meetings':'No matching events','hub-empty'));
      if(meetings && filter==='Hub'){
        const recordings=button('Recordings',()=>{
          openPage('Meetings');
          $('local-workspace').querySelector('.call-hub')?.navigation?.period('recordings');
        },'hub-recordings');
        recordings.prepend(outlineIcon('play'));body.append(recordings);
      }
    }else if(id==='Plugins'){
      const names=['Google Drive','Notion','GitHub','Slack','Figma','Gmail','Google Calendar','Zoom','Dropbox','Canva','Microsoft Teams','Microsoft OneDrive','Microsoft Outlook','Airtable','Miro'];
      const apps=new Set([...pluginApps.filter(app=>addedPlugins.has(app.name)),
        ...names.map(name=>pluginApps.find(app=>app.name===name)),...pluginApps]);
      const grid=element('div','','home-plugin-row hub-plugins');
      for(const app of apps){
        if(!app || !pluginLogo(app))continue;
        const link=button('',()=>visit({name:'Plugins',glyph:'plug',open:()=>openPluginDetail(app)}));
        link.title=link.ariaLabel=app.name;
        link.append(pluginIcon(app));grid.append(link);
        if(grid.childElementCount===15)break;
      }
      body.append(grid);
    }else if(id==='Shared'){
      for(const item of active.shared.filter(f=>matches(f,localDayKey(new Date(f.updated)))).slice(0,4)){
        const row=line(item.name,'',item.role||'',()=>visit({name:item.name,glyph:'link',open:()=>openSharedFile(item.id)}));
        row.prepend(workspaceTabIcon(item.type,types[item.type]?.[0]||'doc'));body.append(row);
      }
    }else if(id==='Scheduled'){
      for(const e of events.filter(e=>matches(e,localDayKey(calendarDate(e.when)))).slice(0,4)){
        body.append(line(e.title||'Untitled','',e.allDay?date(calendarDate(e.when)):when(calendarDate(e.when)),()=>openScheduledItem(e)));
      }
    }else if(id==='Drafts'){
      for(const m of active.drafts.filter(m=>enabled(accountId(m.account))&&matches(m,localDayKey(new Date(m.date)))).slice(0,3)){
        const {provider,connectionId}=m.account;
        body.append(line(m.subject||'(No subject)',draftNames(m.to)||'No recipient',m.date?when(m.date):'',()=>visit({
          name:'Drafts',glyph:'draft',open:()=>openMailFolder('drafts',provider,{id:m.id,provider,connectionId},connectionId)
        })));
      }
      if(enabled('local'))for(const draft of localRecordsFor('Drafts').filter(d=>matches(d,localDayKey(new Date(d.updated)))).slice(0,3-body.childElementCount)){
        body.append(line(draft.title||'Untitled draft',draftNames(draft.recipient),'',()=>editRecord(draft)));
      }
    }else if(id==='Mail'){
      for(const m of mail.filter(m=>enabled(accountId(m.account)) && matches(m,localDayKey(new Date(m.date)))).slice(0,3)){
        const {provider,connectionId}=m.account;
        body.append(line(mailSenderLabel(m)||'Unknown sender',m.subject||'(No subject)',when(m.date),()=>visit({
          name:'Mail',glyph:'mail',open:()=>openMailFolder('inbox',provider,{id:m.id,provider,connectionId},connectionId||null)
        })));
      }
    }else if(id==='Messages'){
      for(const r of rooms.filter(r=>matches(r,localDayKey(new Date(r.updated)))).slice(0,3)){
        const row=line(r.name,r.last,when(r.updated),()=>visit({name:'Messages',glyph:'message',open:()=>openMessageSearchResult({id:r.id,room:r})}));
        row.prepend(element('span',taskAssigneeInitials(r.name||'?'),'hub-avatar'));body.append(row);
      }
    }else if(id==='Checklist'){
      renderChecklist(body);
    }else if(id==='Tasks'||id==='Review'||id==='Deadlines'){
      body.classList.add('hub-checklist');
      const isReview=t=>t.status!=='Done' && (/\breview\b/i.test(t.title)||Array.isArray(t.tags)&&t.tags.some(tag=>/^review$/i.test(tag)));
      const include=t=>id==='Tasks'||(id==='Review'?isReview(t):t.due&&t.status!=='Done');
      const tasks=files.filter(p=>p.type==='Folder'&&!p.trash).flatMap(project=>(project.tasks||[]).filter(t=>!t.trash&&!t.archived&&include(t)&&matches(t,t.due)).map(task=>({task,project})));
      tasks.sort((a,b)=>(a.task.due||'9999').localeCompare(b.task.due||'9999'));
      for(const {task,project} of tasks.slice(0,4)){
        const row=element('div','','hub-task');
        const link=line(task.title,'',id==='Deadlines'?date(task.due+'T12:00:00'):'',()=>projectTaskDialog(project,task,draw));
        if(task.status==='Done')link.classList.add('is-done');
        if(id==='Deadlines'){
          const box=element('input');
          box.type='checkbox';box.checked=task.status==='Done';box.ariaLabel='Complete '+task.title;
          box.onchange=()=>{
            const current=files.find(f=>f.id===project.id&&!f.trash);
            if(!current)return draw();
            const updated=current.tasks.map(t=>t.id===task.id?{...t,status:box.checked?'Done':'To do',workedAt:Date.now()}:t);
            save(files.map(f=>f===current?{...f,tasks:updated,updated:Date.now()}:f),{background:true,userInitiated:true});draw();
          };
          row.append(box);
        }
        row.append(link);
        body.append(row);
      }
      const done=tasks.filter(({task})=>task.status==='Done').length;
      if(id==='Tasks'&&tasks.length)meter('',done+' of '+tasks.length+' complete',done/tasks.length);
    }else if(['Recents','Starred','Folders','Chats','Notes','Docs','Sheets','Slides','Drawings','Charts','Forms','PDFs','Databases','Code'].includes(id)){
      const last=f=>Math.max(f.updated||0,libraryPreviews.openedTime(f.id));
      const include=f=>id==='Recents'?!['Folder','Chat'].includes(f.type):id==='Starred'?f.starred:id==='Code'?f.type==='Snippet':types[f.type][1]===id;
      const recent=files.filter(f=>!f.trash&&!f.archived&&types[f.type]&&include(f)&&matches(f,localDayKey(new Date(last(f)))));
      if(!recent.length && filter==='Hub' && quickCreate[id]){
        const type=quickCreate[id];
        if(nativeExport[type] && !canRunOffice){
          body.append(line('Open '+id,'View your '+id.toLowerCase(),'',
            ()=>openPage(id)));
          return;
        }
        const add=line('New '+type.toLowerCase(),'','',()=>{
          const file=create(type);
          visit({name:file.name,file,glyph:types[type][0],open:()=>openWorkspaceFile(file,true)});
        });
        add.prepend(outlineIcon('plus'));
        body.append(add);
      }else if(!recent.length && filter==='Hub' && id==='PDFs'){
        body.append(line('Open PDFs','View your PDF library','',()=>openPage(id)));
      }
      for(const f of recent.sort((a,b)=>last(b)-last(a)).slice(0,4)){
        const minutes=Math.max(0,Math.floor((now-last(f))/60000));
        const age=minutes<1?'Now':minutes<60?minutes+'m ago':minutes<1440?Math.floor(minutes/60)+'h ago':date(last(f));
        const row=line(f.name,'',age,()=>visit({name:f.name,file:f,glyph:types[f.type][0],open:()=>openWorkspaceFile(f)}));
        row.prepend(workspaceTabIcon(f.type));body.append(row);
      }
    }else if(Object.hasOwn(toolSections,id)){
      try{renderRecords(body,id);}
      catch{body.replaceChildren(element('p','Could not load '+id.toLowerCase(),'hub-empty'));}
    }else if(id==='Activity'){
      const footer=element('div','','hub-activity-summary');
      active.stopHeatmap=renderActivityHeatmap(body,(total,start,end)=>{
        footer.replaceChildren(element('span',total.toLocaleString()+(total===1?' action':' actions')),
          element('small',date(start)+' – '+date(end)));
      });
      body.append(footer);
    }else if(id==='Usage'){
      body.classList.add('hub-usage');
      const size=n=>n>=1e9?(n/1e9).toFixed(1)+' GB':n>=1e6?(n/1e6).toFixed(1)+' MB':Math.round(n/1000)+' KB';
      const pending=active.pending?'Loading…':'Unavailable';
      meter('Storage',Number.isFinite(storage?.used)?size(storage.used)+(storage.quota?' of '+size(storage.quota):''):pending,storage?.quota?storage.used/storage.quota:null);
      const left=usage?.weeklyRemainingFraction;
      meter('Scout',Number.isFinite(left)?Math.round((1-left)*100)+'% used':usage?usage.rows.reduce((sum,r)=>sum+r.requests,0)+' requests this week':pending,Number.isFinite(left)?1-left:null);
      meter('Credits',Number.isFinite(usage?.credits)?usage.credits.toLocaleString():pending);
    }
  }
  return {mount,unmount,navigation,shortcuts,search,hideSearch,refresh};
})();

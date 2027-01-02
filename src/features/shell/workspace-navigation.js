function workspaceViewLabel(view){return view==='Home'?'Chat':view==='Agents'?'Bots':view;}

// Keep the workspace location in the URL. Per-entry list settings and scroll
// belong to browser history, so copying a file link doesn't copy private searches.
const workspaceRoute = (() => {
  const keys = ['view','homeFolder','folder','plugin','file','new','edit','shared','sharedFile','chat','mailFolder','mailAccount','mailConnection','mailMessage','mailMessageProvider','mailMessageConnection','calendarSource','crmKind','crmRecord','toolSection','toolItem','spaceSection','pdfPage','calendar','date','docTab','splitSearch'];
  const viewSlugs = {Chats:'chats',Email:'mail',Messages:'messages',Calendar:'calendar',Scheduled:'scheduled',Meetings:'meetings',Recent:'recent',Starred:'starred',Folders:'folders',Docs:'docs',Sheets:'sheets',Slides:'slides',Notes:'notes',Forms:'forms',Drawings:'drawings',Charts:'charts',Databases:'databases',Snippets:'snippets',PDFs:'pdfs',Tasks:'tasks',CRM:'crm',Code:'code',Organizations:'organizations',Simulations:'simulations',Agents:'agents',Activity:'activity',Plugins:'plugins',Trash:'trash'};
  const slugViews = Object.fromEntries(Object.entries(viewSlugs).map(([view,slug])=>[slug,view]));
  const mailFolders = new Set(['inbox','pinned','sent','drafts','trash','starred','scheduled','important','shared','archive','all','spam','tags']);
  const mailProviders = new Set(['gmail','outlook']);
  const decode = value => { try { return decodeURIComponent(value); } catch { return value; } };
  const encode = value => encodeURIComponent(value);

  function leftover(params, used) {
    const next = new URLSearchParams();
    for (const [name,value] of params) if (!used.has(name) && value) next.set(name,value);
    return next;
  }

  function paramsFromPath(url) {
    const params = new URLSearchParams(url.search);
    const parts = url.pathname.split('/').filter(Boolean).map(decode);
    if (!parts.length || parts[0]==='index.html') return params;
    const [first,second,third,fourth] = parts;
    if(first==='meetings' && !third && meetingLinks.decode(second))params.set('meetingCode',second);
    if (first==='settings') { params.set('settings','1'); return params; }
    if (first==='call' && !second) { params.set('calls','1'); return params; }
    if (first==='browser' || (first==='home' && !second)) { params.set('splitSearch', params.get('q') || ''); params.delete('q'); return params; }
    if(first==='space' && spaceSections.has(second)){
      params.set('view',spaceSectionView(second));
      params.set('spaceSection',second);
      if(second==='archived')params.set('toolSection','archived');
      return params;
    }
    if (first==='space' && second==='shared') { params.set('view','Shared'); return params; }
    if (first==='home' && second) { params.set('homeFolder', second); return params; }
    if (first==='folder' && second) { params.set('folder', second); return params; }
    if (first==='file' && second) { params.set('file', second); if (third==='page' && fourth) params.set('pdfPage', fourth); return params; }
    if (first==='new' && second==='Chat') { params.set('chat','new'); return params; }
    if (first==='new' && second) { params.set('new', second); return params; }
    if (first==='chat' && second) { params.set('chat', second); return params; }
    if (first==='plugin' && second) { params.set('plugin', parts.slice(1).join('/')); return params; }
    if (first==='share' && second) { params.set(third==='file'?'sharedFile':'shared', second); return params; }
    if (first==='edit' && second) { params.set('edit', second); return params; }
    if (first==='mail') {
      if (second==='drafts' && !third) { params.set('view','Drafts'); return params; }
      params.set('view','Email');
      if (second && mailFolders.has(second)) params.set('mailFolder', second);
      else if (second && mailProviders.has(second)) params.set('mailAccount', second);
      if (third && mailProviders.has(third)) params.set('mailMessageProvider', third);
      if (fourth) params.set('mailMessage', fourth);
      else if (third && !mailProviders.has(third) && second && mailFolders.has(second)) params.set('mailMessage', third);
      return params;
    }
    if (first==='calendar') {
      params.set('view','Calendar');
      if (second) params.set('calendar', second);
      if (third) params.set('date', third);
      return params;
    }
    if (['code','organizations','simulations','agents','trash'].includes(first)) {
      params.set('view',slugViews[first]);
      if(second)params.set('toolSection',second);
      if(third)params.set('toolItem',third);
      return params;
    }
    if (first==='crm') {
      params.set('view','CRM');
      if (second) params.set('crmKind', second);
      if (third) params.set('crmRecord', third);
      return params;
    }
    if (first==='plugins' && second) { params.set('plugin', parts.slice(1).join('/')); return params; }
    if (slugViews[first]) params.set('view', slugViews[first]);
    return params;
  }

  function paramsFromLocation(input=location) {
    const url = input instanceof URL ? input : new URL(input.href || input, location.origin);
    if (url.hash.startsWith('#workspace?')) return new URLSearchParams(url.hash.slice('#workspace?'.length));
    const legacy = url.pathname==='/' || url.pathname==='/index.html';
    if (legacy && keys.some(name => url.searchParams.has(name))) return new URLSearchParams(url.search);
    const params = paramsFromPath(url);
    for (const [name,value] of url.searchParams) if (!params.has(name) && !(name==='q' && params.has('splitSearch'))) params.set(name,value);
    return params;
  }

  function pathFromParams(params) {
    if (params.has('settings')) return '/settings';
    if (params.has('calls')) return '/call';
    if (params.has('splitSearch')) return '/home';
    if (params.has('sharedFile')) return '/share/'+encode(params.get('sharedFile'))+'/file';
    if (params.has('shared')) return '/share/'+encode(params.get('shared'));
    if (params.has('edit')) return '/edit/'+encode(params.get('edit'));
    if (params.has('file')) return '/file/'+encode(params.get('file'))+(params.get('pdfPage') && params.get('pdfPage')!=='1' ? '/page/'+encode(params.get('pdfPage')) : '');
    if (params.has('new')) return '/new/'+encode(params.get('new'));
    if (params.has('folder')) return '/folder/'+encode(params.get('folder'));
    if (params.has('plugin')) return '/plugins/'+encode(params.get('plugin'));
    if (params.get('chat') && params.get('view')==null && !params.has('homeFolder')) return '/chat/'+encode(params.get('chat'));
    if (params.has('homeFolder')) return '/home/'+encode(params.get('homeFolder'));
    const view = params.get('view') || 'Home';
    if (view==='Drafts') return '/mail/drafts';
    if (view==='Email') {
      const folder = params.get('mailFolder') || 'inbox';
      const provider = params.get('mailMessageProvider') || '';
      const message = params.get('mailMessage') || '';
      if (message && provider) return '/mail/'+encode(folder)+'/'+encode(provider)+'/'+encode(message);
      return folder==='inbox' ? '/mail' : '/mail/'+encode(folder);
    }
    if (view==='Calendar') {
      const mode = params.get('calendar'), day = params.get('date');
      return '/calendar'+(mode ? '/'+encode(mode) : '')+(mode && day ? '/'+encode(day) : '');
    }
    if(spaceSections.has(params.get('spaceSection')))return '/space/'+params.get('spaceSection');
    if (params.get('toolSection') && (view==='Trash' || workspaceTools.has(view))) {
      return '/'+viewSlugs[view]+'/'+encode(params.get('toolSection'))+(params.get('toolItem')?'/'+encode(params.get('toolItem')):'');
    }
    if (view==='CRM' && (params.has('crmKind') || params.has('crmRecord'))) return '/crm/'+encode(params.get('crmKind') || 'deal')+(params.get('crmRecord') ? '/'+encode(params.get('crmRecord')) : '');
    if(view==='Meetings' && meetingLinks.decode(params.get('meetingCode')))return '/meetings/'+params.get('meetingCode');
    if (view==='Shared') return '/space/shared';
    if (view==='Plugins' && params.has('plugin')) return '/plugins/'+encode(params.get('plugin'));
    if (view!=='Home' && viewSlugs[view]) return '/'+viewSlugs[view];
    if (params.get('chat') && view==='Home') return '/chat/'+encode(params.get('chat'));
    return '/';
  }

  function hrefFromParams(params, base=location.href) {
    const source = params instanceof URLSearchParams ? params : new URLSearchParams(params);
    const url = new URL(base);
    if (url.protocol==='file:') {
      url.hash = source.size ? 'workspace?'+source : '';
      return url.href;
    }
    const used = new Set(['settings','calls','meetingCode']);
    const path = pathFromParams(source);
    url.pathname = path;
    url.hash = '';
    if (source.has('splitSearch')) {
      used.add('splitSearch');
      used.add('q');
    }
    for (const name of ['view','homeFolder','folder','plugin','file','new','edit','shared','sharedFile','mailFolder','mailMessage','mailMessageProvider','crmKind','crmRecord','toolSection','toolItem','spaceSection','pdfPage','calendar','date']) used.add(name);
    if (path.startsWith('/chat/')) used.add('chat');
    if (path.startsWith('/mail/') && source.get('mailMessage')) used.add('mailMessageProvider');
    const next = leftover(source, used);
    if (source.get('splitSearch')) next.set('q',source.get('splitSearch'));
    url.search = next.toString();
    return url.href;
  }

  return {keys, paramsFromLocation, pathFromParams, hrefFromParams};
})();
window.workspaceRoute = workspaceRoute;

const workspaceNavigation = (() => {
  const keys = workspaceRoute.keys.filter(name => !['calendar','date','docTab','splitSearch'].includes(name));
  let entry, restoring = false, scheduled = false, scrollTimer;
  const key = 'synchronousNavigation';

  function scroller() {
    return matchMedia('(max-width:840px)').matches ? document.querySelector('main') : document.scrollingElement;
  }

  // Async views can still be shorter than the saved offset on their first frame.
  function restoreScroll(top, target=scroller()) {
    if (!Number.isFinite(top)) return;
    const lifetime=new AbortController();
    const observer=new MutationObserver(apply);
    const resize=new ResizeObserver(apply);
    function stop(){
      observer.disconnect();
      resize.disconnect();
      lifetime.abort();
    }
    function apply(){
      target.scrollTop=top;
      if(Math.abs(target.scrollTop-top)<1)stop();
    }
    observer.observe(document.body,{childList:true,subtree:true});
    resize.observe(target);
    for(const event of ['pointerdown','wheel','keydown','touchstart','pagehide','popstate']){
      window.addEventListener(event,stop,{capture:true,passive:true,signal:lifetime.signal});
    }
    apply();
  }

  function baseParams() {
    const params = new URLSearchParams();
    if(view==='Home' && homeChatFolderId) params.set('homeFolder',homeChatFolderId);
    if (folder) params.set('folder',folder);
    else if (selectedPlugin) params.set('plugin',selectedPlugin.name);
    else if (view !== 'Home') params.set('view',view);
    const code=document.getElementById('meeting-call-stage')?.dataset.code;
    if(view==='Meetings' && code && !document.getElementById('meeting-call-stage')?.hidden)params.set('meetingCode',code);
    if(view==='Trash' && library.trashSection)params.set('toolSection',library.trashSection);
    if(library.spaceSection)params.set('spaceSection',library.spaceSection);
    if(workspaceTools.has(view) && !folder){
      const {section,id}=workspaceTools.selection(view);
      if(section)params.set('toolSection',section);
      if(id)params.set('toolItem',id);
    }
    if(view==='CRM' && !folder){
      const {kind,id}=crmSelection();
      if(kind!=='deal')params.set('crmKind',kind);
      if(id)params.set('crmRecord',id);
    }
    if (view === 'Email' && !folder) {
      const mail = getMailSelection();
      if (mail.folder !== 'inbox') params.set('mailFolder', mail.folder);
      if (mail.provider) params.set('mailAccount', mail.provider);
      if (mail.connection) params.set('mailConnection', mail.connection);
      if (selectedMailMessage) {
        params.set('mailMessage',selectedMailMessage.id);
        params.set('mailMessageProvider',selectedMailMessage.provider);
        if (mailConnectionId(selectedMailMessage.connectionId)) params.set('mailMessageConnection', selectedMailMessage.connectionId);
      }
    }
    if (view === 'Calendar' || view === 'Scheduled') {
      if (calendarState.source && calendarState.source !== 'all') params.set('calendarSource', calendarState.source);
      if (view === 'Calendar') {
        params.set('calendar', calendarState.view);
        if (calendarState.date) params.set('date', localDayKey(calendarState.date));
      }
    }
    return params;
  }

  function currentParams() {
    if (document.querySelector('.tab-search-page:not([hidden])')) {
      const query=workspaceSearch.tabQuery();
      return new URLSearchParams(query ? {splitSearch:query,submitted:'1'} : {splitSearch:''});
    }
    let params = baseParams();
    const shared = document.querySelector('dialog[open][data-route-shared]')?.dataset;
    const file = activeEditor?.routeFile;
    if (shared || file) {
      params = new URLSearchParams();
      if (shared) params.set(shared.routeMode,shared.routeShared);
      else if (file.sharedDocument) params.set('edit',file.sharedDocument);
      else if (sharedEditingSessions.has(file.id)) params.set('shared',sharedEditingSessions.get(file.id).id);
      else if (files.some(item=>item.id===file.id)) params.set('file',file.id);
      else params.set('new',file.type);
      if(file?.type==='PDF' && params.has('file')){
        const page=document.querySelector('.pdf-reader')?.dataset.page;
        if(Number(page)>1)params.set('pdfPage',page);
      }
    }
    if (!$('assistant-panel').inert && (!params.size || !isFullPageScout() || assistantConversation())) params.set('chat',assistantConversation() ? assistantThreadId : 'new');
    return params;
  }

  function routeParams(url) {
    return workspaceRoute.paramsFromLocation(url);
  }

  function address(params) {
    return workspaceRoute.hrefFromParams(params);
  }

  function snapshot() {
    return {base:baseParams().toString(),library:{...library},scroll:scroller().scrollTop,
      spaceSidebar:spaceSidebarState(),
      draftChat:assistantNewTabs.has(assistantThreadId) ? assistantThreadId : null,
      catalog:view==='Plugins' ? {query:$('plugin-search').value,category:pluginCategory,
        sort:pluginSort,limit:pluginPageLimit,resultsKey:pluginResultsKey} : null};
  }

  // Browser history is shared by all frames. Each workspace tab needs its own cursor.
  const trails=new Map();
  function trail(){
    const slot=window.workspaceHistorySlot?.() || 'main';
    if(!trails.has(slot))trails.set(slot,{pages:[],at:-1});
    return trails.get(slot);
  }
  // Save each cursor with its tab record. Slot IDs can change when tabs remount.
  function savedTrail(slot=window.workspaceHistorySlot()){
    const log=trails.get(slot);
    if(!log?.pages.length)return;
    return {at:log.at,pages:log.pages.map(page=>{
      if(!page.detail?.messages)return page;
      // Keep message drafts out of historical navigation records.
      return {...page,detail:{...page.detail,messages:{...page.detail.messages,body:''}}};
    })};
  }
  function restoreTrail(log,slot=window.workspaceHistorySlot()){
    if(!Array.isArray(log?.pages) || !Number.isInteger(log.at) || !log.pages[log.at] ||
        log.pages.length>100 || !log.pages.every(page=>typeof page?.url==='string' &&
          URL.canParse(page.url) && new URL(page.url).origin===location.origin))return;
    trails.set(slot,log);
    window.parent.refreshWorkspaceArrows?.();
  }
  // Keep in-tab details out of shared links.
  let restoringPosition;
  function position(){
    const search=workspaceSearch.tabPosition();
    if(search)return {search,key:search.category};
    if(activeEditor)return {};
    if(view==='Meetings'){
      const meeting=document.querySelector('.call-hub')?.navigation?.position();
      if(meeting)return {meeting,key:JSON.stringify([meeting.period,meeting.selected])};
    }
    if(view==='Messages'){
      const messages=captureMessagePosition?.();
      if(messages)return {messages,key:JSON.stringify([messages.category,messages.thread,messages.email,messages.anchor])};
    }
    if(view==='Calendar')return {calendarTop:calendarScrollArea()?.scrollTop};
    if(isFullPageScout())return {threadTop:$('assistant-thread').scrollTop};
    return {};
  }
  function rememberTab(){
    if(restoring || !window.workspaceHistorySlot)return;
    const log=trail(),page=log.pages[log.at];
    if(!page || page.settings || page.url!==address(currentParams()))return;
    const detail=position();
    if(detail.key===page.detail?.key)Object.assign(page,snapshot(),{detail});
  }
  // Calls shares the mounted route. Mark the page we are leaving, not a new
  // history step when the user opens Calls or starts a voice session.
  function rememberCalls(section,stepping=false){
    const log=trail(),page=log.pages[log.at];
    if(!page || restoring || page.settings)return;
    rememberTab();
    page.callsSection=section;
    // During browser Back/Forward, history.state already belongs to the destination.
    if(stepping)return;
    entry={...entry,callsSection:section};
    history.replaceState({...history.state,[key]:entry},'');
  }
  function recordPage(replace=false){
    if(!entry || restoring || !window.workspaceHistorySlot)return;
    const log=trail(), current=log.pages[log.at];
    const params=currentParams();
    const page={...entry,...snapshot(),detail:position(),url:address(params),draftId:params.has('new')?activeEditor?.routeFile?.id:null};
    if(current?.settings && window.parent.settingsVisibleFor?.(window))return;
    if(current && !current.settings && (replace || (current.callsSection==null && page.url===current.url && page.detail.key===current.detail?.key)))log.pages[log.at]=page;
    else appendPage(log,page);
    window.parent.refreshWorkspaceArrows?.();
  }
  function appendPage(log,page){
    log.pages.splice(++log.at,Infinity,page);
    if(log.pages.length>100){log.pages.shift();log.at--}
  }
  // The shell renders Settings over the mounted page. Its cursor still
  // belongs to this tab, even when another tab takes over the shell.
  function currentSettings(){
    const log=trail();
    return log.pages[log.at]?.settings;
  }
  function recordSettings(section,restore=false){
    const log=trail();
    if(restore && !currentSettings()){
      const adjacent=[log.at+1,log.at-1].find(i=>log.pages[i]?.settings===section);
      if(adjacent!==undefined)log.at=adjacent;
    }
    if(!currentSettings())rememberTab();
    if(currentSettings())log.pages[log.at].settings=section;
    else appendPage(log,{settings:section,url:address({settings:'1'})});
  }
  function leaveSettings(url,restore=false){
    const log=trail();
    if(!currentSettings())return false;
    const adjacent=[log.at-1,log.at+1].find(i=>log.pages[i]?.url===url);
    if(adjacent===undefined)return false;
    if(restore)step(adjacent-log.at);
    else log.at=adjacent;
    return true;
  }
  function canStep(delta){
    const log=trail();
    return !restoring && !!log.pages[log.at+delta];
  }
  function step(delta){
    if(!canStep(delta))return;
    const log=trail(),next=log.at+delta,page=log.pages[next];
    rememberTab();
    if(page.settings){
      log.at=next;
      window.parent.showSettingsPage({from:window.parent.location.href,section:page.settings},delta>0);
      return;
    }
    if(currentSettings()){
      const mounted=window.parent.hideSettingsPage();
      if(page.url===mounted && page.detail?.key===position().key){
        log.at=next;
        window.parent.refreshWorkspaceArrows();
        return;
      }
    }
    restore(page,false,null,()=>{log.at=next});
  }

  function remember() {
    rememberTab();
    if (!entry || restoring || scheduled || location.href!==entry.url) return;
    const next={...entry,...snapshot()};
    if (JSON.stringify(next)===JSON.stringify(entry)) return;
    entry=next;
    history.replaceState({...history.state,[key]:entry},'');
  }

  function commit(replace = false) {
    if(window===top && $('settings-dialog').open)return;
    const params = currentParams(), url = address(params);
    const prior = routeParams(new URL(entry.url));
    // The first save completes the current draft rather than opening a second file.
    const savedDraft = (prior.has('new') && (params.has('file') || params.has('folder'))) ||
      (entry.draftChat && params.get('chat')===entry.draftChat && (prior.get('chat')==='new' || (isFullPageScout()&&!prior.has('chat'))));
    // A frame and its parent share Chrome's session history. Only the
    // parent should push the destination when navigating out of Settings.
    // A transient call surface must not add entries to the outer tab's history.
    const callsVisible=!!document.querySelector('body > .scout-call-page');
    const push = !callsVisible && !window.frameElement?.hasAttribute('data-scout-view') && !replace && !savedDraft && (url!==entry.url || entry.callsSection!=null || !!history.state?.settingsPage) &&
      !(window!==top && currentSettings());
    const tabOwnsLocation = window.parent===window && document.querySelector('iframe.live-tab-body[data-nav-active]:not([hidden])');
    entry = {...snapshot(),searchReturn:!push && url===entry.url?entry.searchReturn:null,url:tabOwnsLocation?location.href:url,from:push ? entry.url : entry.from,index:entry.index + Number(push)};
    if (!tabOwnsLocation) history[push?'pushState':'replaceState']({...history.state,settingsPage:null,[key]:entry},'',callsVisible?address({calls:1}):url);
    if (window.parent!==window) window.parent.syncWorkspaceTabLocation?.(url, push, window.frameElement);
    if(!tabOwnsLocation)recordPage(replace || savedDraft);
    const fileName = activeEditor && $('file-path').querySelector('input')?.value;
    const chatName = params.has('chat') && (assistantConversation()?.name || 'New chat');
    // Home replaces the page in this slot, but the previous page's crumb stays mounted.
    // The page under Calls still owns the route, but Calls owns the visible title.
    if(!tabOwnsLocation && !callsVisible)document.title = (params.has('splitSearch') ? 'Home' :
      fileName || chatName || selectedPlugin?.name || $('crumb').textContent)+' — Briq';
  }

  function setSearchReturn(token){
    if(!entry||restoring)return;
    entry={...entry,searchReturn:token};
    history.replaceState({...history.state,[key]:entry},'');
  }

  function changed() {
    if (!entry || restoring || scheduled) return;
    scheduled = true;
    queueMicrotask(()=>{
      scheduled = false;
      if (!restoring) commit();
    });
  }

  function backToList(name) {
    const params = name ? new URLSearchParams({view:name}) : baseParams();
    if (!$('assistant-panel').inert) params.set('chat',assistantConversation() ? assistantThreadId : 'new');
    if (!entry?.from || entry.from!==address(params)) return false;
    history.back();
    return true;
  }

  function libraryName(name) {
    if(name==='Project'||name==='Projects')name='Folders';
    return Array.from($('nav').querySelectorAll('[data-view]'),b=>b.dataset.view).find(v=>v===name);
  }

  function baseView(params, fallback) {
    const parent = files.find(f=>f.id===params.get('folder') && !f.trash && isContainer(f));
    const plugin = pluginApps.find(app=>app.name===params.get('plugin'));
    view = libraryName(params.get('view')) || fallback;
    if (params.has('plugin')) view='Plugins';
    if (parent) view='Home';
    folder = parent?.id || null;
    homeChatFolderId=view==='Home' && !parent ? files.find(f=>f.id===params.get('homeFolder')&&isContainer(f)&&!f.trash)?.id || null:null;
    selectedPlugin = plugin;
    if(workspaceTools.has(view))workspaceTools.restore(view,{section:params.get('toolSection'),id:params.get('toolItem')});
    if(view==='CRM')restoreCrmSelection({kind:params.get('crmKind'),id:params.get('crmRecord')});
    if (view === 'Calendar' || view === 'Scheduled') {
      const source = params.get('calendarSource');
      calendarState.source = ['local','google','microsoft'].includes(source) ? source : 'all';
      if (view === 'Calendar' && Object.hasOwn(calendarViews, params.get('calendar'))) {
        calendarState.view = params.get('calendar');
        const day = params.get('date');
        if (day && /^\d{4}-\d{2}-\d{2}$/.test(day) && localDayKey(calendarDate(day)) === day) {
          calendarState.date = calendarDate(day);
        }
      }
    }
    const messageId=params.get('mailMessage'), messageProvider=params.get('mailMessageProvider');
    const messageConnection=mailConnectionId(params.get('mailMessageConnection'));
    const mailRef=messageId && messageId.length<=1024 && mailProviders.includes(messageProvider) ? {id:messageId,provider:messageProvider,...(messageConnection ? {connectionId:messageConnection} : {})} : null;
    if (view === 'Email' && !selectMailLocation(params.get('mailFolder') || 'inbox', params.get('mailAccount'),mailRef,params.get('mailConnection'))) {
      selectMailLocation('inbox', null);
    }
    return params.has('folder') && !parent || params.has('plugin') && !plugin;
  }

  function restore(state, initial = false, nativeParams = null, onStep = null) {
    const target = location.href, url = new URL(onStep ? state.url : target);
    const params = nativeParams ?? routeParams(url);
    const legacyView = linkedLibraries.get(url.hash);
    if (url.hash && !legacyView && !url.hash.startsWith('#workspace?')) {if(initial)render();return;}
    workspaceSearch.close();
    const previous = entry;
    restoring = true;
    const fileId=params.get('file'), chat=params.get('chat'), shared=params.get('shared') || params.get('sharedFile'), edit=params.get('edit');
    const spaceSidebar=state?.spaceSidebar ?? (initial ? window.frameElement?.briqRestore?.state?.spaceSidebar : undefined);
    const manage=!!params.get('sharedFile');
    const file=files.find(f=>f.id===fileId && !f.trash);
    const requestedType=params.get('new');
    const newType=requestedType==='Project'||requestedType==='Space'?'Folder':requestedType;
    const current=activeEditor?.routeFile;
    const sameEditor=current && !activeEditor.closing && ((fileId && current.id===fileId) || (edit && current.sharedDocument===edit) ||
      (!manage && shared && sharedEditingSessions.get(current.id)?.id===shared) ||
      (newType===current.type && !files.some(f=>f.id===current.id)));

    function stay() {
      if (location.href!==target) return;
      if(onStep){restoring=false;window.parent.refreshWorkspaceArrows?.();return}
      const distance=previous.index-state?.index;
      if (Number.isInteger(distance) && distance) history.go(distance);
      else {
        history.replaceState({...history.state,[key]:previous},'',previous.url);
        restoring=false;
      }
    }
    function apply() {
      if (location.href!==target){restoring=false;return}
      if(onStep){
        onStep();
        history.replaceState({...history.state,[key]:{...state,detail:undefined}},'',url.href);
      }
      const base = state && (fileId || newType || edit || shared) ? new URLSearchParams(state.base) : params;
      let fallback = 'Home';
      if (!state) {
        if (file) fallback=types[file.type][1];
        else if (shared && workspaceStaticPreview) fallback='Shared';
        else if (Object.hasOwn(types,newType)) fallback=types[newType][1];
        else if (initial) fallback=view;
      }
      if (restoreCalendarLink()) fallback='Calendar';
      let missing = baseView(base,legacyView || fallback);
      library = {...libraryDefaults(),...state?.library};
      if(view==='Trash')library.trashSection=trashViews.section(base.get('toolSection'));
      library.spaceSection=spaceSections.has(base.get('spaceSection')) ? base.get('spaceSection') : undefined;
      if(library.type==='Project')library.type='Folder';
      if (state?.catalog) {
        $('plugin-search').value=state.catalog.query;
        pluginCategory=state.catalog.category;pluginSort=state.catalog.sort;
        pluginResultsKey=state.catalog.resultsKey;pluginPageLimit=state.catalog.limit;
      }
      for (const dialog of document.querySelectorAll('dialog[open][data-route-shared]')) {
        if (dialog.dataset.routeShared!==shared || (dialog.dataset.routeMode==='sharedFile')!==manage) dialog.close();
      }
      restoringPosition=onStep ? state.detail : undefined;
      try{render();}finally{restoringPosition=undefined;}
      const stage=document.getElementById('meeting-call-stage');
      if(view==='Meetings'){
        const code=params.get('meetingCode') || stage?.dataset.code;
        const room=meetingLinks.decode(code);
        if(room && stage?.dataset.code!==code && !stage?.hasAttribute('data-active') && !(initial && reloadedMeeting?.room===room)){
          const record=workspaceRecords.find(item=>item.type==='meeting' && meetingRoomId(item.url)===room);
          const href=record?.meetingArchiveAccess?organizerMeetingLink(record):'/call.html#'+room;
          loadSynchronousMeetingOrigin().catch(()=>{}).then(()=>openNativeMeeting(href));
        }
        else if(!room && stage?.dataset.code && !stage.hasAttribute('data-active'))closeNativeMeeting();
      }
      window.syncMeetingCallStage?.();
      if(sameEditor && current.type==='PDF')document.querySelector('.pdf-reader')?.goToPage(Number(params.get('pdfPage')) || 1);
      if (!sameEditor) {
        if (shared && /^[a-f0-9-]{36}$/i.test(shared)) {
          if (manage) {
            if (!document.querySelector('dialog[open][data-route-shared]')) void showFileAccess(null,shared,false,true);
          } else void openSharedFile(shared);
        } else if (edit && window.betaAccount && /^[a-f0-9-]{36}$/i.test(edit)) {
          // The hosted service validates the current account before opening the editor.
          void betaFlush().then(()=>betaRequest('/beta/office/'+encodeURIComponent(edit)+'/info')).then(r=>r.json()).then(item=>{
            if (location.href!==url.href) return;
            if (!state?.base) navigate(types[item.type][1]);
            betaOpenShared(item);
          }).catch(error=>{if(location.href===target)workspaceAlert(error.message);});
        } else if (file) openWorkspaceFile(file,false,{nativeFileTab:true,spaceSidebar});
        else if (fileId || shared || edit) missing=true;
        else if (Object.hasOwn(types,newType)) {
          const draft=create(newType);
          if(onStep && state.draftId)draft.id=state.draftId;
          openWorkspaceFile(draft,true,{blank:true,nativeFileTab:true,spaceSidebar});
        }
      }
      if (chat==='new') {
        const draft=assistantNewTabs.has(state?.draftChat) ? state.draftChat : null;
        openAssistantThread(draft || (initial ? assistantThreadId : null));
      } else if (chat && assistantConversation(chat)) {
        if (initial && assistantNewTabs.delete(assistantThreadId)) assistantOpenTabs.delete(assistantThreadId);
        openAssistantThread(chat,false,null,{spaceSidebar});
      } else if(isFullPageScout() && !chat && !fileId && !newType && !edit && !shared) {
        const draft=assistantNewTabs.has(state?.draftChat)?state.draftChat:null;
        openAssistantThread(homeChatFolderId && assistantDraftParents.get(draft)!==homeChatFolderId ? null : draft || (assistantNewTabs.has(assistantThreadId)?assistantThreadId:null));
      } else {
        if (!$('assistant-panel').inert) toggleAssistant(false);
        if (chat) missing=true;
      }
      if(!initial && params.has('splitSearch') && (onStep || !document.querySelector('iframe.live-tab-body[data-nav-active]:not([hidden])')))
        window.restoreTabSearch?.(params,state?.detail?.search);
      window.dispatchEvent(new CustomEvent('workspace-route-restored'));
      const savedState={...state};
      delete savedState.detail;
      delete savedState.callsSection;
      entry = {...savedState,index:onStep?previous.index:state?.index ?? (initial?0:previous.index+1),url:onStep?url.href:target};
      restoring=false;
      // Browser mounts in preview-shell after navigation initializes. Keep
      // its URL until the launcher can take over from the Home shell.
      if(params.has('splitSearch') && !nativeParams)document.title='Home — Briq';
      if (nativeParams || params.has('splitSearch') || (edit && window.betaAccount && !sameEditor && !missing)) history.replaceState({...history.state,[key]:entry},'');
      else commit(true);
      if(onStep)window.parent.refreshWorkspaceArrows?.();
      restoreScroll(state?.scroll || 0);
      if(onStep){
        if(view==='Calendar')restoreCalendarScroll(state.detail?.calendarTop);
        if(isFullPageScout())restoreScroll(state.detail?.threadTop,$('assistant-thread'));
      }
      if(!missing && state?.searchReturn) workspaceSearch.restore(state.searchReturn);
      if(typeof state?.callsSection==='string' && !initial){
        window.parent.restoreCallsPage?.(window,state.callsSection);
        // commit() refreshes the mounted route. Keep the overlay in the
        // browser entry for another Back after a browser Forward.
        history.replaceState({...history.state,[key]:{...entry,callsSection:state.callsSection}},'');
      }
    }
    if (sameEditor || closeEditor(apply,stay)) apply();
  }

  // sessionStorage is browser-tab scoped. Keep one snapshot per account, not
  // a copy of every tab's history for each URL that has ever been refreshed.
  const layoutKey=()=>'briq.tabs.reload.'+(window.briqIdentity?.id || window.betaAccount?.id || 'guest');
  function readReloadLayout(){
    if(window.parent!==window || performance.getEntriesByType('navigation')[0]?.type!=='reload')return null;
    try{
      const layout=JSON.parse(sessionStorage.getItem(layoutKey()));
      return layout?.href===location.href && Array.isArray(layout.top) ? layout : null;
    }catch{return null}
  }
  const reloadLayout=readReloadLayout();
  // Only the dedicated Calls page owns /call. A floating call, a meeting
  // or a query parameter on another page must not change that page's route.
  const initialCalls=window===top && (location.protocol==='file:'
    ? routeParams(new URL(location.href)).has('calls')
    : location.pathname==='/call' || location.pathname==='/call/');
  const initialSettings=history.state?.settingsPage;

  function initialize() {
    const state=history.state?.[key];
    entry={url:location.href,index:state?.index || 0};
    history.scrollRestoration='manual';
    const route=routeParams(new URL(location.href));
    if(route.has('settings') && window===top){
      const under=history.state?.settingsPage?.from || address({splitSearch:''});
      history.replaceState({...history.state,settingsPage:null},'',under);
      entry.url=location.href;
    }
    const bareHome=location.pathname==='/' || location.pathname==='/index.html';
    // The address bar belongs to the selected frame. Restore the underlying
    // workspace from its own saved route before the tab strip mounts.
    const panes=reloadLayout?.panes;
    const native=(panes?.flat() || reloadLayout?.top)?.find(tab=>tab.native);
    const focused=reloadLayout?.focusedPane;
    const selected=panes?panes[focused]?.[reloadLayout.active[focused]]:reloadLayout?.top[reloadLayout.selected];
    // Restore the private workspace beneath Calls before the shell mounts.
    // A shared /call link starts on Brief with no prior tab or microphone.
    if(initialCalls){
      entry.url=address(new URLSearchParams(selected?.params || 'chat=new'));
      history.replaceState(history.state,'',entry.url);
    }
    // A focused split chat owns the URL, not the app in the native pane.
    // Restore that app before the shell rebuilds the two tab strips.
    if(native && native!==selected && (!panes || initialCalls || (selected && route.has('chat'))))
      restore(state,true,new URLSearchParams(native.params));
    else if (!state && !location.hash && !route.size && bareHome) {render();commit(true);}
    else restore(state,true);
    restoreMeetingExitNotice();
    window.addEventListener('popstate',event=>{
      window.parent.leaveCallsForHistory?.(window);
      if(window.restoreSettingsPage?.(event) || window.stepCallsFrame?.(event))return;
      const state=event.state?.[key],log=trail();
      // Keep the two history cursors together when Chrome traverses a Calls entry.
      if(state?.callsSection!=null || log.pages[log.at]?.callsSection!=null){
        const next=log.at+Math.sign(state?.index-entry.index);
        if(log.pages[next]?.url===location.href)log.at=next;
      }
      restore(state);
    });
    window.addEventListener('pagehide',remember);
    const rememberScroll=()=>{
      clearTimeout(scrollTimer);scrollTimer=setTimeout(remember,100);
    };
    window.addEventListener('scroll',rememberScroll,{passive:true});
    document.querySelector('main').addEventListener('scroll',rememberScroll,{passive:true});
    document.addEventListener('click',remember,true);
  }
  return {initialize,savedTrail,restoreTrail,rememberTab,rememberCalls,get restoringPosition(){return restoringPosition},initialSettings,initialCalls,recordPage,currentSettings,recordSettings,leaveSettings,step,canStep,layoutKey,reloadLayout,currentParams,setSearchReturn,remember,changed,backToList,scroller,restoreScroll};
})();

// Keep the workspace location in the URL. Per-entry list settings and scroll
// belong to browser history, so copying a file link doesn't copy private searches.
const workspaceNavigation = (() => {
  const keys = ['view','homeFolder','folder','plugin','file','new','edit','shared','sharedFile','chat','mailFolder','mailAccount','mailConnection','mailMessage','mailMessageProvider','mailMessageConnection','calendarSource','crmKind','crmRecord','pdfPage'];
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
    }
    if (!$('assistant-panel').inert && (!isFullPageScout() || assistantConversation())) params.set('chat',assistantConversation() ? assistantThreadId : 'new');
    return params;
  }

  function routeParams(url) {
    return url.hash.startsWith('#workspace?')
      ? new URLSearchParams(url.hash.slice('#workspace?'.length)) : url.searchParams;
  }

  function address(params) {
    const url = new URL(location.href);
    if (url.protocol==='file:') {
      url.hash = params.size ? 'workspace?'+params : '';
    } else {
      url.hash = '';
      for (const name of keys) url.searchParams.delete(name);
      if (view!=='Calendar') {
        url.searchParams.delete('calendar');
        url.searchParams.delete('date');
      }
      for (const [name,value] of params) url.searchParams.set(name,value);
    }
    return url.href;
  }

  function snapshot() {
    return {base:baseParams().toString(),library:{...library},scroll:scroller().scrollTop,
      draftChat:assistantNewTabs.has(assistantThreadId) ? assistantThreadId : null,
      catalog:view==='Plugins' ? {query:$('plugin-search').value,category:pluginCategory,
        sort:pluginSort,limit:pluginPageLimit,resultsKey:pluginResultsKey} : null};
  }

  function remember() {
    if (!entry || restoring || scheduled || location.href!==entry.url) return;
    const next={...entry,...snapshot()};
    if (JSON.stringify(next)===JSON.stringify(entry)) return;
    entry=next;
    history.replaceState({...history.state,[key]:entry},'');
  }

  function commit(replace = false) {
    const params = currentParams(), url = address(params);
    const prior = routeParams(new URL(entry.url));
    // The first save completes the current draft rather than opening a second file.
    const savedDraft = (prior.has('new') && (params.has('file') || params.has('folder'))) ||
      (entry.draftChat && params.get('chat')===entry.draftChat && (prior.get('chat')==='new' || (isFullPageScout()&&!prior.has('chat'))));
    const push = !replace && !savedDraft && url!==entry.url;
    entry = {...snapshot(),searchReturn:!push && url===entry.url?entry.searchReturn:null,url,from:push ? entry.url : entry.from,index:entry.index + Number(push)};
    history[push?'pushState':'replaceState']({...history.state,[key]:entry},'',url);
    const fileName = activeEditor && $('file-path').querySelector('input')?.value;
    const chatName = params.has('chat') && (assistantConversation()?.name || 'New chat');
    document.title = (fileName || chatName || selectedPlugin?.name || $('crumb').textContent)+' — Briq';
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

  function restore(state, initial = false) {
    const target = location.href, url = new URL(target);
    const params = routeParams(url);
    const legacyView = linkedLibraries.get(url.hash);
    if (url.hash && !legacyView && !url.hash.startsWith('#workspace?')) {if(initial)render();return;}
    workspaceSearch.close();
    const previous = entry;
    restoring = true;
    const fileId=params.get('file'), chat=params.get('chat'), shared=params.get('shared') || params.get('sharedFile'), edit=params.get('edit');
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
      const distance=previous.index-state?.index;
      if (Number.isInteger(distance) && distance) history.go(distance);
      else {
        history.replaceState({...history.state,[key]:previous},'',previous.url);
        restoring=false;
      }
    }
    function apply() {
      if (location.href!==target) return;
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
      if(library.type==='Project')library.type='Folder';
      if (state?.catalog) {
        $('plugin-search').value=state.catalog.query;
        pluginCategory=state.catalog.category;pluginSort=state.catalog.sort;
        pluginResultsKey=state.catalog.resultsKey;pluginPageLimit=state.catalog.limit;
      }
      for (const dialog of document.querySelectorAll('dialog[open][data-route-shared]')) {
        if (dialog.dataset.routeShared!==shared || (dialog.dataset.routeMode==='sharedFile')!==manage) dialog.close();
      }
      render();
      if (!sameEditor) {
        if (shared && /^[a-f0-9-]{36}$/i.test(shared)) {
          if (!document.querySelector('dialog[open][data-route-shared]')) void showFileAccess(null,shared,!manage,true);
        } else if (edit && window.betaAccount && /^[a-f0-9-]{36}$/i.test(edit)) {
          // The hosted service validates the current account before opening the editor.
          void betaFlush().then(()=>betaRequest('/beta/office/'+encodeURIComponent(edit)+'/info')).then(r=>r.json()).then(item=>{
            if (location.href!==target) return;
            if (!state?.base) navigate(types[item.type][1]);
            betaOpenShared(item);
          }).catch(error=>{if(location.href===target)workspaceAlert(error.message);});
        } else if (file) openWorkspaceFile(file);
        else if (fileId || shared || edit) missing=true;
        else if (Object.hasOwn(types,newType)) openWorkspaceFile(create(newType),true,{blank:true});
      }
      if (chat==='new') {
        const draft=assistantNewTabs.has(state?.draftChat) ? state.draftChat : null;
        openAssistantThread(draft || (initial ? assistantThreadId : null));
      } else if (chat && assistantConversation(chat)) {
        if (initial && assistantNewTabs.delete(assistantThreadId)) assistantOpenTabs.delete(assistantThreadId);
        openAssistantThread(chat);
      } else if(isFullPageScout() && !chat && !fileId && !newType && !edit && !shared) {
        const draft=assistantNewTabs.has(state?.draftChat)?state.draftChat:null;
        openAssistantThread(homeChatFolderId && assistantDraftParents.get(draft)!==homeChatFolderId ? null : draft || (assistantNewTabs.has(assistantThreadId)?assistantThreadId:null));
      } else {
        if (!$('assistant-panel').inert) toggleAssistant(false);
        if (chat) missing=true;
      }
      window.dispatchEvent(new CustomEvent('workspace-route-restored'));
      entry = {...state,index:state?.index ?? (initial?0:previous.index+1),url:target};
      restoring=false;
      if (edit && window.betaAccount && !sameEditor && !missing) history.replaceState({...history.state,[key]:entry},'');
      else commit(true);
      scroller().scrollTo(0,state?.scroll || 0);
      if(!missing && state?.searchReturn) workspaceSearch.restore(state.searchReturn);
    }
    if (sameEditor || closeEditor(apply,stay)) apply();
  }

  function initialize() {
    const state=history.state?.[key];
    entry={url:location.href,index:state?.index || 0};
    history.scrollRestoration='manual';
    const query=new URLSearchParams(location.search);
    if (!state && !location.hash && !keys.some(name=>query.has(name))) {render();commit(true);}
    else restore(state,true);
    window.addEventListener('popstate',event=>restore(event.state?.[key]));
    window.addEventListener('pagehide',remember);
    const rememberScroll=()=>{
      clearTimeout(scrollTimer);scrollTimer=setTimeout(remember,100);
    };
    window.addEventListener('scroll',rememberScroll,{passive:true});
    document.querySelector('main').addEventListener('scroll',rememberScroll,{passive:true});
    document.addEventListener('click',remember,true);
  }
  return {initialize,currentParams,setSearchReturn,remember,changed,backToList,scroller,restoreScroll};
})();

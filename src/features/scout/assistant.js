let assistantAttachments = new Map();
const assistantUploadQueues = new WeakMap();
const assistantSubmitting=new Map();
const assistantQueues=new Map();
const scoutWorkspaceDragType = 'application/x-synchronous-workspace-file';
let scoutDraggedFile;
let assistantThreadId = crypto.randomUUID();
let spaceChatOrigin;
const assistantOpenTabs = new Set([assistantThreadId]);
const assistantNewTabs = new Set([assistantThreadId]);
const assistantRequests = new Map();
const scoutPromptLimit=64000;
const scoutPromptLimitNotice='Split this request into parts of 64,000 characters or fewer.';
// A waiting card can yield the composer without resolving the approval.
// Keep the live editor and its original request in memory only.
const assistantHeldReviews = new Map();
const assistantDrafts = new Map();
const assistantScrollPositions = new Map();
const assistantProjects = new Map();
const assistantFolderReads = new Map();
const assistantDraftParents = new Map();
const assistantContextLimit = 36000;
const scoutOfficeUploads={docx:'Doc',odt:'Doc',pptx:'Slide',odp:'Slide',xlsx:'Sheet',ods:'Sheet'};
let assistantRecognition;

function assistantFileText(file) {
  if (file.officeExcerpt || file.officeBlob) return file.officeExcerpt || '';
  if (file.type === 'Doc') {
    const documentBody = documentContent(file);
    return Array.from(documentBody.childNodes, node => node.textContent).join('\n');
  }
  if (file.type === 'Chart') return chartReportText(file.content);
  if (file.type === 'Note') return noteText(file);
  if (file.type === 'Chat') return file.content.map(messageText).join('\n');
  if (file.type === 'Form' || file.type === 'Database') return scoutKnowledge.preview(file);
  if (isContainer(file)) return [scoutKnowledge.preview(file),...files.filter(f=>f.parent===file.id && !f.trash && !f.assistantChat).map(f=>f.name)].filter(Boolean).join('\n');
  if (file.type === 'Sheet') {
    const sheets=workbookSheets(file.content);
    return sheets.filter(sheet=>!sheet.hidden).map(sheet=>
      sheet.name + '\n' + evaluateSheet(sheet.rows,sheets,sheet.name).map(row => row.join('\t')).join('\n')).join('\n\n');
  }
  if (file.type === 'Slide') return file.content.map(([title, body, , right], i) =>
    'Slide ' + (i + 1) + ': ' + [title, body, right].filter(Boolean).join('\n')).join('\n\n');
  if (file.type === 'Drawing') return 'Drawing with ' + (file.content?.length ?? 0) + ' strokes.';
  return typeof file.content === 'string' ? file.content : JSON.stringify(file.content);
}

const assistantAgentRuns = new Map();
function assistantReadingMode() {
  const agentRun = assistantAgentRuns.get(assistantThreadId);
  if (agentRun && agentRun.preference===workspaceStorage.getItem('synchronous.assistantContext')) return agentRun.mode;
  if (agentRun) assistantAgentRuns.delete(assistantThreadId);
  const folderRead = assistantFolderReads.get(assistantThreadId);
  if (folderRead && assistantProjects.get(assistantThreadId) === folderRead && assistantProject(folderRead)) return 'folder';
  const value = workspacePreference('assistantContext');
  if(value==='selection' && !scoutCurrentEditor()?.readScoutSelection)return 'off';
  return value==='true' ? 'page' : value==='project' ? 'folder' : ['page','selection','tabs','folder','workspace'].includes(value) ? value : 'off';
}

const isScoutWorkspace=file=>!file.trash && file.type==='Folder';

function assistantProject(selection) {
  return files.find(file=>file.id===selection && isScoutWorkspace(file));
}

function assistantReadingContainer(selected, item) {
  const byId=new Map(files.filter(file=>!file.trash).map(file=>[file.id,file]));
  const seen=new Set();
  let current=selected || byId.get(item ? item.parent : folder);
  while(current && !seen.has(current.id)){
    if(current.type==='Folder')return current;
    seen.add(current.id);
    current=byId.get(current.parent);
  }
}

// Focus moves to the composer before send. Resolve the other pane by
// position, including layouts where both visible tabs are live frames.
function scoutSplitPage(host,includeText){
  const body=host.document.body;
  if(!body.classList.contains('tab-body-split') || !scoutIsChatPane(window))return;
  const self=window.frameElement;
  if(self && !self.matches('iframe.live-tab-body:not([hidden])'))return;
  const nativeSide=body.classList.contains('native-body-right')?'right':'left';
  const side=(self?.dataset.side || nativeSide)==='right'?'left':'right';
  const owner=scoutPageOwner();
  if(!owner?.tabNavigationController || owner===window || scoutIsChatPane(owner) ||
      owner.document.querySelector('#settings-dialog[open]'))return {label:'Current page',text:''};
  const file=owner.scoutEditorHere()?.readFile();
  const page=owner.currentAssistantPage(file,includeText,true);
  return {...page,label:'Briq split view · '+side+' pane · '+page.label};
}

function assistantActivePage(item,includeText,automatic=false){
  const host=scoutHost();
  if(host.document.querySelector('#settings-dialog[open]'))
    return withLiveMeetingContext(host.currentAssistantPage(null,includeText),includeText);
  const split=scoutSplitPage(host,includeText);
  if(split)return withLiveMeetingContext(split,includeText);
  const owner=scoutPageOwner();
  // A live pane may still be loading its app helpers, or closing mid-navigation.
  if(owner!==host && !owner?.tabNavigationController)return {label:'Current page',text:''};
  const page=item && !includeText ? {label:item.name || 'Untitled file',item} :
    owner?.currentAssistantPage?.(item,includeText,automatic) || {label:'Current page',text:''};
  return withLiveMeetingContext(page,includeText);
}

function assistantScope(selection = assistantProjects.get(assistantThreadId), mode = assistantReadingMode(), includeText=true) {
  if (mode==='off') return null;
  const project = assistantProject(selection);
  const item = scoutCurrentEditor()?.readFile();
  if(mode==='tabs'){
    const items=scoutEditors().map(({editor})=>editor.readFile()).filter(f=>f && !f.trash);
    return {mode,item,items,label:'Open files',text:includeText && item ? assistantFileText(item) : ''};
  }
  if(mode==='selection')return {mode,item,label:item?.name || 'Office selection',text:''};
  const scopedContainer = mode==='folder';
  const container = scopedContainer ? assistantReadingContainer(project,item) : null;
  if(scopedContainer && !container)return null;
  if (mode==='page') {
    const scoped=assistantActivePage(item,includeText);
    return {...scoped,mode:'page',parent:project?.id || scoped.parent};
  }
  const items = (container ? fileTree(container) : files).filter(file=>file.id!==container?.id && !file.trash && !file.assistantChat);
  const label = container?.name || 'Entire workspace';
  const agentRun = assistantAgentRuns.get(assistantThreadId)?.mode===mode;
  if(mode==='workspace' && !agentRun){
    // The manifest and search tools cover the workspace. Reserve the page
    // excerpt for the active pane, including unsaved edits in a new file.
    const page=assistantActivePage(item,includeText,true);
    return {...page,label,pageLabel:page.label,mode,items,parent:project?.id || page.parent,text:page.text || ''};
  }
  const active = items.some(file=>file.id===item?.id) ? item : undefined;
  return {label,mode,readRoot:container?.id,parent:project?.id || container?.id,item:active,items,
    text:includeText?[agentRun ? agentTools.overview(container,items,assistantAgentRuns.get(assistantThreadId).history) : container?.tasks?.length ? assistantFileText(container) : '',
      ...items.map(file=>file.name+' · '+file.type),active ? assistantFileText(active) : ''].filter(Boolean).join('\n'):''};
}

function liveMeetingAssistantContext(includeText=true) {
  const host=scoutHost();
  const stage=host.document.getElementById('meeting-call-stage');
  if(!stage || stage.hidden || stage.hasAttribute('data-outside-tab'))return null;
  const frame=stage.querySelector('iframe');
  let live=null;
  try{live=frame?.contentWindow?.meetingScoutContext?.() || null;}catch{}
  live=live || host.cachedMeetingScoutContext || null;
  if(!live)return {label:stage.querySelector('#meeting-call-title')?.value || 'Live meeting',text:''};
  return {label:live.label || 'Live meeting',text:includeText?String(live.text || '').slice(-14000):''};
}

function withLiveMeetingContext(page,includeText=true) {
  const live=liveMeetingAssistantContext(includeText);
  if(!live)return page;
  const host=scoutHost();
  const stage=host.document.getElementById('meeting-call-stage');
  const meetingFillsScreen=stage && !stage.classList.contains('meeting-call-compact') &&
    (page.label==='Meetings' || host.document.body?.dataset.route==='Meetings' || host.view==='Meetings');
  if(meetingFillsScreen)return {...page,label:live.label,text:live.text,pageSnapshot:undefined};
  if(!includeText)return page;
  return {...page,text:[page.text,live.text].filter(Boolean).join('\n\n').slice(0,14000)};
}

// Only the initial excerpt is sent by default. More passages can be read
// from the same snapshot, never by switching to a different tab mid-turn.
function scoutRenderedPage(label,text){
  const page={label,text:text.slice(0,14000)};
  if(text.length>page.text.length)page.pageSnapshot=text;
  return page;
}
function scoutVisibleText(root){
  const skip='[hidden],[inert],[aria-hidden=true],input,textarea,[role=textbox],[contenteditable]:not([contenteditable=false]),[data-scout-private],script,style';
  function read(node){
    if(node.nodeType===Node.TEXT_NODE)return node.textContent;
    if(node.nodeType!==Node.ELEMENT_NODE || node.matches(skip))return '';
    const style=getComputedStyle(node);
    if(style.display==='none' || style.visibility!=='visible')return '';
    if(style.display!=='contents' && !node.querySelector(skip))return node.getClientRects().length?node.innerText || '':'';
    return Array.from(node.childNodes,read).filter(Boolean).join('\n');
  }
  return read(root).trim();
}
function currentAssistantPage(item,includeText=true,automatic=false) {
  const settings=$('settings-dialog');
  if(settings.open){
    const section=settings.querySelector('[role=tab][aria-selected=true]')?.textContent || '';
    return {label:'Settings',text:section};
  }
  const hub=scoutVisibleHome();
  if(hub)return scoutRenderedPage('Home',includeText?scoutVisibleText(hub):'');
  if (item && !(automatic && (item.trash || item.assistantChat)))
    return { label: item.name || 'Untitled file', text: assistantFileText(item), item };
  const current = files.find(file => file.id === folder && !file.trash);
  const label = current?.name ?? workspaceViewLabel(view);
  // Conversation history is already supplied separately. Never copy the
  // contents of another chat or the bin into automatic workspace context.
  if(automatic && (isFullPageScout() || view==='Chats' || view==='Trash' || item?.trash || item?.assistantChat))
    return {label,text:''};
  if(isFullPageScout()){
    return {label:'Chat',text:includeText?$('assistant-thread').innerText.slice(-10000):''};
  }
  if(view==='Calendar' && includeText && calendarState.instance && $('workspace-content').querySelector('.calendar-grid')?.getClientRects().length){
    const calendar=calendarState.instance;
    const {activeStart,activeEnd,type,title}=calendar.view;
    const events=calendar.getEvents().filter(e=>e.start<activeEnd && (e.end || e.start)>=activeStart)
      .sort((a,b)=>a.start-b.start);
    const period=calendarViews[type]+' view · '+title;
    const agenda=events.map(e=>e.start.toLocaleDateString(undefined,{weekday:'short',month:'short',day:'numeric'})+' · '+
      (e.allDay?'All day':e.start.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}))+' · '+e.title);
    return scoutRenderedPage(label,[period,...(agenda.length?agenda:['No events shown in this view.'])].join('\n'));
  }
  // Personal instructions, prompt history and scoped memories stay out of automatic page context.
  if(view==='Agents')return {label,text:$('local-workspace').querySelector('.tool-header h2')?.textContent || ''};
  if(view==='Trash' && library.trashSection==='archived')
    return {label:'Archived',text:includeText?$('local-workspace').innerText.slice(0,14000):''};
  if(view==='Code'){
    const {section,id}=workspaceTools.selection(view);
    const snippet=id && ['snippet','review','preview'].includes(section) && scoutStoredFile(id);
    if(snippet?.type==='Snippet')return {label:snippet.name,item:snippet,text:includeText?assistantFileText(snippet):''};
  }
  if(connectors[view] || workspaceTools.has(view) || ['Messages','Calendar','Meetings','Email','Tasks','CRM','Activity'].includes(view)){
    // Use the rendered Briq view, never input values, the sidebar or hidden mailbox records.
    const content=$('workspace-content');
    const visible=includeText && content.getClientRects().length>0;
    let page=scoutRenderedPage(label,visible?scoutVisibleText(content):'');
    if(visible && view==='CRM'){
      const collection=content.querySelector('[aria-label="CRM collection"]')?.selectedOptions[0];
      if(collection){
        const records=['.crm-detail','.crm-list'].map(selector=>content.querySelector(selector))
          .filter(node=>node?.getClientRects().length).map(scoutVisibleText);
        page=scoutRenderedPage(label,[collection.text,...records].join('\n'));
      }
    }
    if(visible && view==='Simulations'){
      page.scenarioId=content.querySelector('.tool-page')?.dataset.scenarioId;
      page.scenarioIds=Array.from(content.querySelectorAll('[data-scenario-id]'),node=>node.dataset.scenarioId);
    }
    return page;
  }
  if (view === 'Plugins') {
    return { label, text: pluginApps.filter(app => addedPlugins.has(app.name)).map(app => app.name + ' · ' + app.description).join('\n') };
  }
  const items = files.filter(file => {
    if (view === 'Trash') return trashViews.matches(file);
    if (file.trash || (file.assistantChat && view!=='Chats')) return false;
    if (view === 'Starred') return file.starred;
    if (view === 'Recent' || (view === 'Home' && !current)) return true;
    if (current) return file.parent === current.id;
    return types[file.type][1] === view;
  }).sort((a, b) => b.updated - a.updated);
  const home = $('home-grid');
  const text = view==='Home' && !home.hidden ? [...home.querySelectorAll('.home-item')].map(node=>node.textContent).join('\n') :
    current?.type==='Folder' ? assistantFileText(current) : items.map(file=>file.name+' · '+file.type).join('\n');
  return { label, parent:current?.id || null, items, text };
}

function refreshAssistantContext() {
  if ($('assistant-panel').inert) return;
  updateAssistantSend();
  const list = $('assistant-workspace');
  const projects = files.filter(isScoutWorkspace)
    .sort((a,b)=>a.name.localeCompare(b.name));
  const choices = [...projects.map(file=>[file.id,file.name,file.type]),[':folder','New folder'],['current','No space selected']];
  const optionsKey = JSON.stringify(choices);
  if (list.dataset.choices !== optionsKey) {
    list.replaceChildren(...choices.flatMap(([id,name,type]) => {
      const option = button(name, () => chooseScoutProject(id));
      if(type)option.prepend(workspaceAppIcon('folder'));
      option.value = id;
      return id===':folder' && projects.length ? [element('hr','','scout-project-divider'),option] : [option];
    }));
    list.dataset.choices = optionsKey;
  }
  const project = projects.find(file=>file.id===assistantProjects.get(assistantThreadId));
  const selected = project?.id || 'current';
  assistantProjects.set(assistantThreadId,selected);
  for (const option of list.querySelectorAll('button')) {
    if (!option.value.startsWith(':')) option.setAttribute('aria-pressed',String(option.value===selected));
  }
  $('assistant-projects').dataset.scoped = String(Boolean(project));
  $('assistant-projects').title = project?.name || 'No space selected';
  renderAssistantContextTabs(project);
}

function assistantConversation(id = assistantThreadId) {
  return files.find(file => file.id === id && file.assistantChat && !file.trash);
}

const expandedAssistantHistorySections = new Set();

function revealScoutFolder(id) {
  const search=$('assistant-history-search');
  search.value='';
  expandedAssistantHistorySections.add('Folders');
  renderAssistantLinks();
  const item=Array.from($('assistant-history-list').querySelectorAll('details[data-container]'))
    .find(node=>node.dataset.container===id);
  if(!item)return;
  item.open=true;
  item.querySelector('summary').focus({preventScroll:true});
  item.scrollIntoView({block:'nearest'});
}

function renderAssistantLinks() {
  if ($('assistant-library').hidden) return;
  const list = $('assistant-history-list');
  const query = $('assistant-history-search').value.trim().toLowerCase();
  const threads = files.filter(file => file.assistantChat && !file.trash)
    .sort((a,b) => b.updated-a.updated);
  const containers = files.filter(file => !file.trash && file.type==='Folder')
    .sort((a,b)=>a.name.localeCompare(b.name));
  const byId = new Map(containers.map(file=>[file.id,file]));
  const grouped = new Map(containers.map(file=>[file.id,[]]));
  const searchMatches = [];
  for (const chat of threads) {
    const locations = new Set();
    let parent = byId.get(chat.parent);
    while (parent && !locations.has(parent)) {
      locations.add(parent);
      parent = byId.get(parent.parent);
    }
    if (!locations.size) {
      const scoped = byId.get(chat.content.findLast(message=>message.scopeId)?.scopeId);
      if (scoped) locations.add(scoped);
    }
    for (const location of locations) grouped.get(location.id).push(chat);
    if (query && chat.name.toLowerCase().includes(query)) searchMatches.push(chat);
  }
  const priorOpen = new Map([...list.querySelectorAll('details[data-container]')].map(node=>[node.dataset.container,node.open]));
  const sections = [];
  function section(title, glyph) {
    const disclosure = element('details','','scout-history-section history-disclosure');
    disclosure.open = Boolean(query) || expandedAssistantHistorySections.has(title);
    const summary = element('summary');
    summary.append(outlineIcon(glyph),element('span',title),outlineIcon('next'));
    const group = element('div');
    if (!query) disclosure.addEventListener('toggle', () => {
      if(!disclosure.isConnected)return;
      if (disclosure.open) expandedAssistantHistorySections.add(title);
      else expandedAssistantHistorySections.delete(title);
    });
    disclosure.append(summary,group);
    sections.push(disclosure);
    return group;
  }
  let allChatsSection;
  function addChats(group, chats, empty) {
    if (!chats.length && empty) group.append(element('p',empty));
    for (const chat of chats) {
      const link = button(chat.name,()=>openAssistantThread(chat.id),'scout-history-link');
      link.dataset.thread = chat.id;
      link.title = chat.name;
      link.setAttribute('aria-label','Resume '+chat.name);
      if (chat.id===assistantThreadId) link.setAttribute('aria-current','true');
      group.append(historyItemRow(chat,link));
    }
  }
  function favorites(title,icon,key){
    const group=section(title,icon);
    const folders=containers.filter(item=>item[key]);
    addChats(group,threads.filter(item=>item[key]),folders.length ? null : 'No '+title.toLowerCase()+' chats');
    for(const file of folders)group.append(historyItemRow(file,button(file.name,()=>revealScoutFolder(file.id),'scout-history-link')));
  }
  if (query) {
    if (searchMatches.length) addChats(section('Chats','draft'),searchMatches);
  } else {
    favorites('Pinned','pin','tabPinned');
    favorites('Starred','star','starred');
    const recent = section('Recents','recent');
    addChats(recent,threads.slice(0,5),'No recent chats');
    if (threads.length>5) recent.append(button('Show all chats',()=>{
      allChatsSection.open = true;
      allChatsSection.querySelector('summary').focus();
    },'scout-show-all'));
  }
  const members = containers.filter(file=>file.name.toLowerCase().includes(query));
  if (!query || members.length) {
    const group = section('Folders','folder');
    group.parentElement.classList.add('scout-history-folders');
    if (!members.length) group.append(element('p','No folders yet'));
    for (const file of members) {
      const chats = grouped.get(file.id);
      const details = element('details');
      details.dataset.container = file.id;
      details.open = query ? true : (priorOpen.get(file.id) ?? false);
      const summary = element('summary');
      summary.title = file.name;
      summary.append(element('span',file.name));
      const children = element('div','','scout-history-children');
      children.append(button('New chat',()=>openAssistantThread(null,false,file),'scout-history-link'));
      addChats(children,chats);
      details.append(summary,children);
      group.append(historyItemRow(file,details));
    }
  }
  if (!query) {
    const chats = section('Chats','draft');
    allChatsSection = chats.parentElement;
    addChats(chats,threads,'No chats yet');
  }
  if (!sections.length) sections.push(element('p','No matches'));
  list.replaceChildren(...sections);
}
function showAssistantHistory(open, focusNewChat = true) {
  $('assistant-library-new').parentElement.open=false;
  $('assistant-library').hidden = !open;
  $('assistant-history-toggle').setAttribute('aria-expanded', String(open));
  if (open) {
    expandedAssistantHistorySections.clear();
    $('assistant-history-list').replaceChildren();
    renderAssistantLinks();
    if (focusNewChat) $('assistant-library-new').focus({preventScroll:true});
  }
  else {
    $('assistant-history-search').value='';
    $('assistant-history-search').hidden=true;
    $('assistant-history-find').setAttribute('aria-expanded','false');
  }
}

function keepScoutTabVisible(bar) {
  if(bar.closest('.global-tab-bar')) return;
  const group = bar.querySelector('[aria-selected=true]')?.closest('.assistant-tab');
  if (!group || !bar.clientWidth) return;
  if (group.offsetLeft < bar.scrollLeft) bar.scrollLeft = group.offsetLeft;
  else if (group.offsetLeft + group.offsetWidth > bar.scrollLeft + bar.clientWidth)
    bar.scrollLeft = group.offsetLeft + group.offsetWidth - bar.clientWidth;
}

const assistantHomeTabs=new Set();

function assistantTabLabel(id){
  const conversation=assistantConversation(id);
  const agent=chatAgent(id);
  if(conversation)return {title:conversation.name || 'Chat',type:'Chat',glyph:'composeChat'};
  if(agent)return {title:agent.name,type:'Chat',glyph:'composeChat'};
  if(assistantHomeTabs.has(id))return {title:'Chat',type:'Page',glyph:'composeChat'};
  return {title:'Chat',type:'Chat',glyph:'composeChat'};
}

function renderAssistantTabs() {
  const bar = $('assistant-tabs');
  const tabs = [...assistantOpenTabs].map(id => {const {title,glyph}=assistantTabLabel(id);return [id,title,!!assistantConversation(id)?.tabPinned,glyph];}).sort((a,b)=>Number(b[2])-Number(a[2]));
  const signature = JSON.stringify([assistantThreadId,tabs]);
  if (bar.dataset.signature === signature) return;
  const focusedTab = bar.contains(document.activeElement);
  bar.dataset.signature = signature;
  bar.replaceChildren(...tabs.map(([id,title,pinned]) => {
    const selected = assistantThreadId === id;
    const group = element('div','','assistant-tab');
    group.setAttribute('role','presentation');
    const tab = button(title, () => openAssistantThread(id, true));
    tab.id = 'assistant-tab-'+id;
    const {type,glyph}=assistantTabLabel(id);
    labelWorkspaceTab(tab,type,glyph);
    if(pinned) tab.prepend(outlineIcon('pin'));
    tab.title = title;
    tab.setAttribute('role','tab');
    tab.setAttribute('aria-controls','assistant-chat');
    tab.setAttribute('aria-selected',String(selected));
    tab.tabIndex = selected ? 0 : -1;
    const close = button('', () => closeAssistantTab(id), 'icon-button assistant-tab-close');
    close.setAttribute('aria-label','Close tab: '+title);
    close.title = 'Close tab';
    close.tabIndex = -1;
    close.append(outlineIcon('close'));
    group.append(tab,close);
    return group;
  }));
  const active = bar.querySelector('[aria-selected=true]');
  bar.dispatchEvent(new Event('scout-tabs-changed'));
  if (!active) {
    $('assistant-chat').removeAttribute('aria-labelledby');
    return;
  }
  $('assistant-chat').setAttribute('aria-labelledby',active.id);
  if (focusedTab) active.focus({preventScroll:true});
  keepScoutTabVisible(bar);
}

async function closeAssistantTab(id) {
  const draft = id === assistantThreadId ? {prompt:$('assistant-prompt').value,attachments:assistantAttachments} : assistantDrafts.get(id);
  if ((assistantQueues.has(id) || assistantNewTabs.has(id) && (draft?.prompt.trim() || draft?.attachments.size || assistantUploadQueues.has(draft?.attachments) || chatSkills(id).length)) &&
      !await workspaceConfirm('Discard this unsent chat?', 'Discard')) return;
  if (!assistantOpenTabs.has(id)) return;
  const closing={id};
  $('assistant-tabs').dispatchEvent(new CustomEvent('workspace-chat-closing',{detail:closing}));
  const tabs = [...assistantOpenTabs];
  const replacement = tabs[tabs.indexOf(id)+1] || tabs[tabs.indexOf(id)-1];
  assistantOpenTabs.delete(id);
  assistantQueues.delete(id);
  saveScoutQueue(id);
  discardHeldReviews(id);
  assistantSubmitting.get(id)?.resume?.resolve();
  assistantHomeTabs.delete(id);
  assistantScrollPositions.delete(id);
  assistantFolderReads.delete(id);
  assistantAgentRuns.delete(id);
  if (!assistantOpenTabs.size) {
    if(closing.afterClose)renderAssistantTabs();
    else if(isFullPageScout())openAssistantThread(null);
    else {toggleAssistant(false);renderAssistantTabs()}
  }
  else if (id === assistantThreadId) openAssistantThread(replacement, true);
  else renderAssistantTabs();
  if (assistantNewTabs.delete(id)) {
    workspaceStorage.removeItem(scoutSkillRefsKey(id));
    workspaceStorage.removeItem(scoutAgentRefKey(id));
    assistantDrafts.delete(id);
    assistantDraftParents.delete(id);
    if (id === assistantThreadId) {
      $('assistant-prompt').value = '';
      assistantAttachments=new Map();
    }
  }
  closing.afterClose?.();
}

function appendScoutText(paragraph,text) {
  if(typeof scoutMath!=='undefined' && scoutMath.append(paragraph,text,appendScoutMarkdown))return;
  appendScoutMarkdown(paragraph,text);
}

function appendScoutMarkdown(paragraph,text) {
  scoutFormat.inline(paragraph,text,true);
}

function scoutWorkLabel(start,end) {
  if (!Number.isFinite(start) || !Number.isFinite(end) || end<start) return '';
  const seconds=Math.floor((end-start)/1000);
  if (!seconds) return 'Worked for <1s';
  const minutes=Math.floor(seconds/60);
  return 'Worked for '+(minutes?minutes+'m ':'')+seconds%60+'s';
}

function scoutCanvasReceipt(thread,message,panels){
  const focus=panels.at(-1);
  const title=focus.title && focus.title!=='Overview'?focus.title:focus.name;
  const names=[...new Set(panels.map(p=>p.name).filter(n=>n!==title && n!=='Visual'))];
  const receipt=element('button','','scout-canvas-receipt');
  receipt.type='button';
  receipt.ariaLabel='Open canvas · '+title;
  const icon=element('span','','canvas-receipt-icon'),info=element('span');
  const glyph={lab:'code',prototype:'sessionWindow',film:'video',app:'layout',map:'globe',
    matrix:'grid',practice:'doc',evidence:'documentSearch',text:'doc',steps:'doc'};
  icon.append(outlineIcon(glyph[focus.type] || 'chart'));
  const caption=panels.length>1?panels.length+' views':'Interactive canvas';
  info.append(element('b',title),element('small',[caption,...names].join(' · ')));
  receipt.append(icon,info,outlineIcon('expandPreview'));
  receipt.onclick=()=>{
    const current=assistantConversation(thread.id)?.content.find(m=>m.id===message.id);
    const valid=current?.role==='assistant' && current.visualScope===(assistantProjects.get(thread.id)||'current');
    const saved=valid && scoutVisuals.restore(current.visualPlan);
    if(!saved){
      $('assistant-status').textContent='This canvas is unavailable in the current chat scope.';
      return;
    }
    scoutLiveViews.review(current,saved);
  };
  return receipt;
}

// Combine only generated creation receipts. Keep narrative, errors and citations intact.
function scoutReplyBody(message) {
  const body=typeof message.text==='string'?message.text:'';
  if (!message.changes?.length || message.webCitations?.length) return body;
  const lines=body.split(/\n+/);
  if (lines.length<2) return body;
  if (!message.changes.every(item=>item.action==='Created' && item.name)) return body;
  const names=[...new Set(message.changes.map(item=>item.name))];
  const receipts=new Set(lines.map(line=>{
    const quoted=line.match(/^Created (?:\w+ )?“(.+)”\.$/);
    return quoted?.[1] ?? line.match(/^Created (.+)\.$/)?.[1];
  }));
  if (receipts.size!==names.length || !names.every(name=>receipts.has(name))) return body;
  return names.length>2?'Created '+names.length+' items.':
    'Created '+names.map(name=>'“'+name+'”').join(' and ')+'.';
}

function scoutResultTarget(link) {
  if(link.record)return workspaceRecords.find(r=>r.id===link.id && !r.trash);
  const file=scoutStoredFile(link.id);
  if(link.taskId && !file?.tasks?.some(task=>task.id===link.taskId))return null;
  return file;
}

// The same confirmed destinations and previews are available during a
// call and in saved chat. Minimize a live call before opening a result.
function scoutResultReceipts(message,addResult,host,leave){
  const add=card=>{
    if(!card)return;
    if(leave)card.addEventListener('click',leave,{capture:true});
    addResult(card);
  };
  if(message.agentReceipt?.id)add(scoutActivity.agentCard(message.agentReceipt));
  for(const item of Array.isArray(message.deliveries)?message.deliveries:[])add(scoutActivity.deliveryCard(item));
  if(message.agentDelivery?.preview)add(scoutActivity.deliveryCard(message.agentDelivery.preview));
  for(const event of Array.isArray(message.calendarReceipts)?message.calendarReceipts:[]){
    const open=()=>{
      const day=localDayKey(calendarDate(event.when));
      if(!scoutHost().showNotificationTarget?.({type:'Calendar',provider:event.provider,day},window))
        $('assistant-status').textContent='Unable to open this calendar.';
    };
    add(scoutAttachmentViews.resultCard(event,{record:true},open));
  }
  const target=message.appTarget;
  if(['Code','CRM','Simulations'].includes(target?.type)){
    host.append(openInIcon(button('Open in '+target.type,()=>{
      leave?.();
      if(!scoutHost().showNotificationTarget?.(target,window))$('assistant-status').textContent='Unable to open this result.';
    })));
  }
}

function scoutResultVersion(link) {
  const target=scoutResultTarget(link);
  if(!target)return null;
  if(link.record)return [target.type,target.title,target.when,target.end,target.allDay,target.recipient,
    target.type==='draft' && target.body?.slice(0,320)];
  const version=[target.name,target.updated,target.officeBlob];
  if(link.taskId){
    const task=target.tasks.find(t=>t.id===link.taskId);
    version.push(task.title,task.status,task.assignee,task.due);
  }else if(isContainer(target) && !target.tasks?.length){
    const children=files.filter(f=>f.parent===link.id && !f.trash);
    version.push(children.length,children.slice(0,3).map(f=>f.name));
  }
  return version;
}

function scoutResultLinks(message) {
  const links=new Map((message.links || []).map(link=>[link.id,link]));
  for(const change of message.changes || []){
    if(change.id && !links.has(change.id) && change.action!=='Removed')
      links.set(change.id,{id:change.id,record:['meeting','event','draft'].includes(change.type)});
  }
  return [...links.values()];
}

function scoutReplyFileIds(message){
  if(message?.role!=='assistant' || message.undone || message.scoutJob)return [];
  return scoutResultLinks(message).filter(link=>!link.record && link.id).map(link=>link.id);
}

// Keep the files shown together in a reply together. A one-word answer to a
// file clarification can refer back one turn, never to a workspace search.
function scoutFileFollowup(prompt,history,request){
  const isBoth=text=>/^both(?: of (?:them|those|these)| files| charts| graphs)?(?: please)?[.!]*$/i.test(text);
  const both=isBoth(prompt);
  // Older threads can end with a failed file lookup after the clarification.
  // Don't cross a cancellation, a delivery receipt or an unrelated request.
  const last=history.at(-1),failed=history.at(-2);
  if(last?.retryable && !last.notificationTarget && failed?.role==='user' &&
     !failed.attachmentNames?.length && (isBoth(failed.text) || failed.text===prompt) &&
     !scoutReplyFileIds(last).length)history=history.slice(0,-2);
  let reply=history.at(-1);
  if(reply?.role==='assistant' && !reply.notificationTarget && !scoutReplyFileIds(reply).length && !request?.chatCharts?.length &&
     /\b(?:which|both)\b.*\?/is.test(reply.text)){
    const previous=history.at(-2);
    if(previous?.role!=='user' || previous.attachmentNames?.length || (!both && previous.text!==prompt))return;
    prompt=previous.text;
    reply=history.at(-3);
  }else if(both){
    return;
  }
  // Handle both "send this chart to Aadi" and "send Aadi these charts".
  // Keep qualifiers and custom message bodies on the full agent path.
  const command=prompt.trim().replace(/^(?:(?:please|(?:can|could|would) (?:you|u))\s+)*(?:send|message|forward|share)\s+/i,'');
  if(command===prompt.trim())return;
  const direct=command.match(/^(.+?)\s+(?:over\s+)?to\s+(.+?)\s*[.!?]*$/i);
  const reversed=!direct && command.match(/^(.+?)\s+((?:it|them|these|those|both|this|that|the|all|charts?|graphs?)\b.*?)\s*[.!?]*$/i);
  const recipient=(direct?.[2] || reversed?.[1] || '').replace(/\s+please$/i,'');
  const target=(direct?.[1] || reversed?.[2] || '').replace(/\s+(?:that )?you (?:just )?(?:made|created|generated)$/i,'');
  if(!/^[\p{L}\p{M}'’-]+(?:\s+[\p{L}\p{M}'’-]+){0,3}$/u.test(recipient) ||
     /\b(?:and|or|with|via|except|without|instead|but|if|unless|on|in|as|to)\b/i.test(recipient))return;
  const chartsOnly=/^(?:(?:the|this|that|these|those|both|all|all the|both the) )?(?:(?:inline|visual|actual|line|bar) )?(?:charts?|graphs?|plots?)$/i.test(target);
  const filesOnly=/^(?:these|those|both|this|that) (?:files?|attachments?)$/i.test(target);
  if(!chartsOnly && !filesOnly && !/^(?:these|those|them|both|both of them|all of them|it|this|that)$/i.test(target))return;
  const ids=scoutReplyFileIds(reply);
  if(request && !filesOnly){
    if(reply!==last)request.chatCharts=scoutInlineChartFiles(reply,request);
    for(const chart of request.chatCharts || [])ids.push(chart.id);
  }
  if(!ids.length)return;
  const count=both || /^both\b/i.test(target)?2:/^(?:it|this|that)\b|\b(?:chart|graph|plot)$/i.test(target)?1:null;
  return {ids,recipient,count,chartsOnly};
}

async function scoutEditPrompt(threadId,text) {
  const prompt=$('assistant-prompt');
  if(assistantThreadId!==threadId)return;
  const draft=prompt.value;
  if(draft.trim() && draft!==text && !await workspaceConfirm('Replace the text in your current Scout draft?', 'Replace text'))return;
  if(assistantThreadId!==threadId || prompt.value!==draft)return;
  prompt.value=text;
  prompt.dispatchEvent(new Event('input',{bubbles:true}));
  prompt.focus();
  prompt.setSelectionRange(text.length,text.length);
}

function setScoutButtonIcon(control,label,icon){
  control.setAttribute('aria-label',label);
  control.title=label;
  control.replaceChildren(outlineIcon(icon));
}

function scoutIconButton(label,icon,click){
  const control=button('',click,'icon-button');
  setScoutButtonIcon(control,label,icon);
  return control;
}

async function scoutCopyText(control,value){
  if(value!=null)return scoutCopy(control,()=>navigator.clipboard.writeText(value));
}

async function scoutCopy(control,write){
  try{
    await write();
    const check=outlineIcon('checkmark');
    control.replaceChildren(check);
    setTimeout(()=>{
      if(control.firstChild===check)control.replaceChildren(outlineIcon('scoutCopy'));
    },1300);
  }catch{
    $('assistant-status').textContent=control.title==='Copy chart'?'Could not copy the chart. Allow clipboard access and try again.':'Could not copy. Select the text and copy it manually.';
  }
}

function scoutCopyButton(label,getText){
  const control=scoutIconButton(label,'scoutCopy',()=>scoutCopyText(control,getText()));
  return control;
}

function scoutMessageActions(threadId,message,text,role) {
  const actions=element('footer','','scout-message-actions');
  actions.setAttribute('role','group');
  actions.setAttribute('aria-label',role==='assistant'?'Scout response actions':'Your message actions');
  const time=new Date(message.at);
  const hasTime=message.at!=null && Number.isFinite(time.getTime());
  const edit=()=>scoutEditPrompt(threadId,text);
  const read=()=>speechSynthesis.speaking?speechSynthesis.cancel():briqPreferences.speak(scoutMath.speech(text));
  const canRead=role==='assistant' && text && 'speechSynthesis' in window;
  const control=scoutCopyButton('Copy',()=>text);
  const copy=value=>scoutCopyText(control,value);
  if(text)actions.append(control);
  if(role==='user' && text)actions.append(scoutIconButton('Edit message','scoutEdit',edit));
  if(role==='assistant' && text){
    const key=message.id?'synchronous.scout-feedback.'+message.id:null;
    let choice;
    try{if(key)choice=workspaceStorage.getItem(key);}catch{}
    const up=scoutIconButton('Thumbs up','scoutThumbUp',()=>vote('up'));
    const down=scoutIconButton('Thumbs down','scoutThumbDown',()=>vote('down'));
    function renderVote(){
      up.setAttribute('aria-pressed',String(choice==='up'));
      down.setAttribute('aria-pressed',String(choice==='down'));
    }
    function vote(value){
      choice=choice===value?null:value;
      try{
        if(key && choice)workspaceStorage.setItem(key,choice);
        if(key && !choice)workspaceStorage.removeItem(key);
      }catch{}
      renderVote();
    }
    renderVote();
    actions.append(up,down);
  }
  if(canRead){
    const speaker=scoutIconButton('Read aloud','scoutVolume',read);
    speaker.classList.add('scout-read');
    actions.append(speaker);
  }
  if(hasTime){
    const stamp=element('time',time.toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}));
    stamp.dateTime=time.toISOString();
    stamp.title=time.toLocaleString();
    actions.append(stamp);
  }
  if(text){
    const more=scoutIconButton('More message actions','more');
    bindWorksheetMenu(more,()=>[
      {label:'Copy text',action:()=>copy(text)},
      ...(hasTime?[{label:'Copy with timestamp',action:()=>copy(time.toLocaleString()+'\n'+text)}]:[]),
      ...(role==='user'?[{label:'Edit message',action:edit}]:[]),
      ...(canRead && briqPreferences.get('playback')!==false?[{label:'Read aloud',action:read}]:[])
    ],true,'Message actions',true);
    actions.append(more);
  }
  return actions;
}

function syncAssistantConversation() {
  if ($('assistant-panel').inert) return;
  for (const id of assistantOpenTabs) {
    if (!assistantNewTabs.has(id) && !assistantConversation(id)) {
      assistantOpenTabs.delete(id);
      assistantQueues.delete(id);
      saveScoutQueue(id);
      discardHeldReviews(id);
      assistantSubmitting.get(id)?.resume?.resolve();
    }
  }
  // A frame-only workspace has no native chat to restore during a background render.
  if (!assistantOpenTabs.size && document.querySelector('iframe.live-tab-body[data-nav-active]:not([hidden])')) return;
  if (!assistantOpenTabs.has(assistantThreadId)) {
    openAssistantThread([...assistantOpenTabs].at(-1) || null);
    return;
  }
  renderAssistantLinks();
  const thread = assistantConversation();
  renderAssistantTabs();
  const history = $('assistant-thread');
  const request = assistantRequests.get(assistantThreadId);
  // Each saved tool step updates the same reply. Show progress and approvals
  // until the final text and all changes can appear together.
  const content = thread?.content || [];
  const messages = content.filter(m=>!m.replyTo || (m.replyTo!==request?.promptId && !assistantHeldReviews.has(m.replyTo)));
  const signatureFor=rows=>JSON.stringify([assistantThreadId,assistantProjects.get(assistantThreadId),rows,
    scoutAttachmentViews.versions(rows),briqPreferences.get('weekStart'),
    rows.flatMap(m=>scoutResultLinks(m).map(scoutResultVersion))]);
  const signature=signatureFor(messages);
  if (history._signature !== signature) {
    const previous=history.dataset.renderedThread;
    if(previous && assistantOpenTabs.has(previous)){
      const atEnd=history.scrollHeight-history.scrollTop-history.clientHeight<4;
      assistantScrollPositions.set(previous,atEnd?null:history.scrollTop);
    }
    // Keep existing equations and message controls when only appending.
    // Edits, changed file versions and held reviews still need a full render.
    const count=history._messageCount;
    const reuse=previous===assistantThreadId && count>0 && messages.length>count &&
      !assistantHeldReviews.size && !request?.review &&
      history.children[count-1]?.matches('.assistant-message') &&
      history.children[count-1].dataset.messageId===messages[count-1].id &&
      history._signature===signatureFor(messages.slice(0,count));
    const offset=reuse?count:0;
    const questions=new Map(messages.filter(m=>m.role==='user').map(m=>[m.id,m]));
    const threadId=assistantThreadId;
    const added=messages.slice(offset).map((message,index) => {
      const role = message.role === 'assistant' ? 'assistant' : 'user';
      const entry = element('article','','assistant-message assistant-'+role);
      if(message.id)entry.dataset.messageId=message.id;
      const prior=messages[offset+index-1];
      const prompt=(message.replyTo&&questions.get(message.replyTo)?.text)||(prior?.role==='user'?prior.text:'');
      const raw=scoutReplyBody(message);
      const literal=role==='assistant' && (scoutFormat.literal(raw) || scoutFormat.exact(prompt));
      const preserve=literal||message.inlineKind==='draft'||/\b(?:links?|urls?|inline citations?|verbatim|exact (?:format|wording)|no (?:lists?|bullets?)|one (?:sentence|paragraph))\b/i.test(prompt);
      const citations=scoutTimeline.sources([
        ...(Array.isArray(message.webCitations)?message.webCitations:[]),
        ...(Array.isArray(message.worklog?.sources)?message.worklog.sources:[])
      ]);
      const text=role==='assistant'&&!literal?scoutInline.callText({text:raw,webCitations:message.webCitations},
        {tray:citations,keepLinks:preserve,showNamed:true,keepList:/\b(?:sources?|references?|bibliography|citations?)\b/i.test(prompt)}):raw;
      if (role === 'user') entry.setAttribute('aria-label','You');
      else {
        const question=message.replyTo?questions.get(message.replyTo):prior?.role==='user'?prior:null;
        const start=question?.at;
        const finish=message.agentFinishedAt || message.at;
        const elapsed=message.agentElapsedMs ?? (Number.isFinite(start)&&Number.isFinite(finish)?finish-start:undefined);
        const label=message.agentExpired?'Worker timed out':scoutWorkLabel(0,elapsed);
        if(message.backgroundId && !message.scoutJob){
          const progress=element('strong');
          scoutLiveClock(progress,()=>{
            const job=scoutPending().find(item=>item.id===message.backgroundId);
            return job?scoutBackgroundLabel(job):'';
          });
          entry.append(progress);
        }else if(message.activity && !message.worklog && !message.retryable && !message.checkpoint){
          if(citations.length||message.activity.steps?.length)entry.append(scoutTimeline.chatView({
            ms:message.activity.ms,completedSteps:message.activity.steps,stepDetails:message.activity.stepDetails,
            views:message.activity.views,sources:citations,title:message.activity.title
          },thread,message.replyTo,{prompt}));
        }else if((message.worklog||citations.length)&&!message.agentExpired){
          const work=message.worklog||{};
          const ms=work.ms??(Number.isFinite(elapsed)&&elapsed>=0?elapsed:undefined);
          if(citations.length||scoutTimeline.hasActivity(work))entry.append(scoutTimeline.chatView({...work,ms,sources:citations},thread,message.replyTo,
            {prompt,answer:literal?'':text}));
        }else if(label && (message.agentExpired || (message.scoutJob && elapsed>=3000)))
          entry.append(element('strong',label));
        // Older messages and workflow receipts can lack a timeline.
        if(citations.length&&!entry.querySelector('.scout-worklog'))
          entry.append(scoutTimeline.view({sources:citations}));
        // A direct answer has a duration, but no public steps to expand.
        // Older quick turns only have a timestamp on the question and reply.
        if(!entry.firstChild && raw && !message.retryable && !message.checkpoint && !message.scoutJob &&
            !question?.scoutCall && message.agentOrigin!=='voice'){
          const duration=scoutWorkLabel(0,message.worklog?.ms??message.activity?.ms??elapsed);
          if(duration){
            const receipt=element('div','','scout-worklog scout-chat-log');
            receipt.append(element('span',duration,'st-heading'));
            entry.append(receipt);
          }
        }
      }
      if(role==='assistant' && !message.worklog && !message.activity?.steps?.length && Array.isArray(message.milestones) && message.milestones.length>1)
        entry.append(scoutMilestones(message.milestones));
      const panels=role==='assistant' && message.visualPlan && scoutVisuals.restore(message.visualPlan);
      const transcript=panels&&!literal?scoutVisuals.transcript(text,panels):text;
      const lookup=role==='assistant' && citations.length && !preserve && !panels && !scoutInline.rich(text,message.inlineKind);
      const body=lookup?scoutFormat.lookup(text):transcript;
      const rich=role==='assistant' && !literal && scoutInline.rich(body,message.inlineKind);
      const paragraph=element(rich?'div':'p','',rich?'scout-rich-reply':'');
      if(role==='assistant' && citations.length)paragraph.classList.add('scout-sourced-reply');
      if(body!==transcript)paragraph.classList.add('scout-lookup-reply');
      paragraph.dir='auto';
      if(literal)paragraph.textContent=raw;
      else if(rich)scoutInline.append(paragraph,body,message.inlineKind,[],{
        prompt,citations,
        saveBody(before,after){
          const current=assistantConversation(threadId);
          const original=current?.content.find(m=>m.id===message.id);
          if(!original || !original.text.includes(before) || original.text.indexOf(before)!==original.text.lastIndexOf(before))
            throw Error('This draft changed. Reopen it before editing.');
          if(/^\s*\x60\x60\x60/m.test(after))throw Error('Remove the code fence from this message.');
          const content=current.content.map(m=>m===original?{...m,text:m.text.replace(before,()=>after)}:m);
          if(!save(files.map(f=>f===current?{...current,content,updated:Date.now()}:f)))throw Error('Could not save the draft.');
        }
      });
      else if(role==='assistant')appendScoutText(paragraph,scoutFormat.prose(scoutMath.answerText(body)));
      else scoutMath.prompt(paragraph,body);
      if(role==='assistant' && !preserve)scoutInline.citationPills(paragraph,citations,raw,message.webCitations);
      const bubble=role==='user'?element('div',null,'scout-user-bubble'):entry;
      if(bubble!==entry)entry.append(bubble);
      bubble.append(paragraph);
      if(panels && message.visualScope===(assistantProjects.get(thread.id)||'current') &&
          !(panels.length===1 && panels[0].type==='text' && panels[0].text===body))
        bubble.append(scoutCanvasReceipt(thread,message,panels));
      if(/^[0-9a-f-]{36}$/.test(message.sharedFileId)){
        const url=new URL(window.workspaceRoute?.hrefFromParams({sharedFile:message.sharedFileId}) || ('/?sharedFile='+encodeURIComponent(message.sharedFileId)), location.origin);
        const link=element('a','Open restricted link','assistant-file-link');link.href=url.href;bubble.append(link);
      }
      const names=Array.isArray(message.attachmentNames)?message.attachmentNames:[];
      const detail=[message.contextLabel==='Entire workspace'?'':message.contextLabel,
        ...(role==='user'||message.generatedMedia?scoutAttachmentViews.cards(entry,thread.id,message,names):names)].filter(Boolean);
      let results;
      function addResult(card){
        if(!results){
          results=element('div','','attachment-group');
          entry.append(results);
        }
        results.append(card);
      }
      for (const link of scoutResultLinks(message)) {
        const target=scoutResultTarget(link);
        if (target) {
          const openTarget=(preview=false)=>{
            const current=scoutResultTarget(link);
            if(!current)return;
            // Keep split chat visible when opening a result in the workspace.
            if(scoutHost().document.body.classList.contains('tab-body-split') ||
                window.frameElement?.id==='scout-chat-drawer' || link.taskId || link.showTasks){
              const destination=link.record?{recordId:link.id,preview}:
                {fileId:link.id,taskId:link.taskId,showTasks:link.showTasks};
              if(!scoutHost().showNotificationTarget?.(destination,window))
                $('assistant-status').textContent='I couldn’t open this item. Check that it’s still available.';
              return;
            }
            if(!link.record)return openWorkspaceFile(current);
            if(preview && current.type!=='draft')return openScheduledItem(current);
            editRecord(current);
          };
          const mailbox=target.type==='draft' && ['gmail','outlook'].includes(link.mailbox);
          const card=scoutAttachmentViews.resultCard(target,link,()=>{
            if(!mailbox)return openTarget();
            const draft=scoutResultTarget(link);
            if(draft)composeCloudMail(link.mailbox,{to:draft.recipient,subject:draft.title,body:draft.body},render);
          },()=>openTarget(true));
          card.querySelector('.scout-file-footer').dataset.scoutFile=link.id;
          if(mailbox)card.querySelector('.scout-file-footer').title='Open in '+cloudApps[link.mailbox];
          addResult(card);
        }
      }
      if(role==='assistant'){
        scoutResultReceipts(message,addResult,entry);
        if(message.audit)scoutFileAudit.result(entry,message,thread.id);
      }
      if(role==='assistant' && Array.isArray(message.changes) && message.changes.length)
        scoutChangeCard(entry,message,thread.id);
      if(role==='assistant' && message.scoutJob && message.proposal)scoutProposalButton(entry,message);
      if(detail.length) bubble.append(element('small',detail.join(' · '),'assistant-message-source'));
      else if(role==='user' && names.length && !body.trim())bubble.remove();
      const controls=scoutMessageActions(thread.id,message,transcript,role);
      if(role==='assistant' && paragraph.classList.contains('scout-math-reply'))
        scoutMath.work(paragraph,controls,scoutFormat.repeatedCalculation(body,prompt));
      entry.append(controls);
      return entry;
    });
    if(reuse)history.children[count-1].after(...added);
    else {
      scoutAttachmentViews.reset();
      history.replaceChildren(...added);
    }
    history.dataset.renderedThread=assistantThreadId;
    history._signature=signature;
    history._messageCount=messages.length;
    for(const held of assistantHeldReviews.values()){
      if(held.thread.id!==assistantThreadId)continue;
      const anchor=Array.from(history.children).find(el=>el.dataset.messageId===held.reviewAnchor);
      anchor?.after(held.review);
    }
    history.scrollTop = assistantScrollPositions.get(assistantThreadId) ?? history.scrollHeight;
  }
  renderAssistantProgress(history,request);
  renderAssistantQueue();
  updateAssistantSend();
}

function scoutHasInput(text,attachments=assistantAttachments){
  return !!(text.trim() || attachments.size || assistantUploadQueues.has(attachments));
}

function updateAssistantSend(){
  const request=assistantRequests.get(assistantThreadId);
  const ready=scoutHasInput($('assistant-prompt').value);
  const stopping=!!request && !ready;
  $('assistant-send').hidden=stopping;
  $('assistant-send').disabled=!ready;
  const control=$('assistant-stop');
  control.hidden=!stopping;
  control.disabled=!!(request?.committing || request?.run?.review || request?.signal.aborted);
  const mode=request?.review?'cancel':request?.pauseGate?'resume':'pause';
  if(control.dataset.mode!==mode){
    control.dataset.mode=mode;
    control.title=control.ariaLabel=mode==='cancel'?'Cancel review':mode==='pause'?'Pause response':'Resume response';
  }
  // Only one turn can commit or write a receipt at a time in this chat.
  const busy=!!(request && !request.review) || assistantSubmitting.has(assistantThreadId);
  for(const held of assistantHeldReviews.values()){
    if(held.thread.id===assistantThreadId)held.setReviewBusy(busy);
  }
}

function isScoutResumePrompt(text) {
  const words=String(text ?? '').toLowerCase().trim().replace(/[.!?]+$/,'').replace(/\s+/g,' ');
  return /^(?:please )?(?:try again|resume|continue|continue where you left off|retry|redo)$/.test(words) ||
    /^(?:please )?(?:finish|finsh|finh{1,3}|complete|retry|redo|continue|resume) (?:(?:the|my|this|that|previous|above|last) )*(?:task|request|prompt)(?: (?:above|again|from above))?$/.test(words) ||
    /^(?:please )?(?:finish|complete|continue) (?:it|that|what i asked(?: above)?)$/.test(words);
}

// A checkpoint is a receipt, never an executable queue. It lives on the chat
// reply written atomically with the files. Re-read every output on "continue".
async function scoutActionKeys(actions){
  return Promise.all(actions.map(async action=>{
    const canonical=JSON.stringify(Object.entries(action).filter(([k])=>k!=='continueTask').sort());
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical));
    return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('');
  }));
}
function scoutResumePoint(messages){
  const last=messages.findLast(m=>m.role==='user');
  const reply=last&&messages.find(m=>m.replyTo===last.id);
  const point=reply?.checkpoint;
  const original=point&&messages.find(m=>m.role==='user'&&m.id===point.prompt);
  if(original)return {original,point};
}
function scoutCheckOutputs(point,scope,request){
  scoutCheckRequest(request);
  if(!['folder','workspace'].includes(scope?.mode)||scope.mode!==point.mode||
     point.root!==(scope.readRoot||null)||request.project!==point.project||
     !Array.isArray(point.outputs)||!point.outputs.length||!Array.isArray(point.keys)||
     point.keys.length>96||request.model==='local')
    throw Error('Resume with a connected model in the original workspace or folder.');
  const allowed=scope.readRoot?new Set(fileTree(assistantProject(scope.readRoot)).map(f=>f.id)):null;
  return point.outputs.map(({id,updated})=>{
    const f=scoutStoredFile(id);
    if(!f || f.assistantChat || f.sharedDocument || existingSharedId(f) || f.updated!==updated ||
      (allowed&&!allowed.has(id)) || scoutEditors().some(({editor})=>editor.routeFile?.id===id&&editor.dirty()))
      throw Error('A saved output changed or is unavailable. Review the files before continuing.');
    return {id,name:f.name,type:f.type,updated:f.updated};
  });
}
function scoutEndCheckpoint(request){
  request.noResume=true;
  if(!request.checkpoint)return;
  // Invalidate before crossing a boundary where replay cannot be proven safe.
  const thread=assistantConversation(request.thread.id);
  if(thread?.content.some(m=>m.replyTo===request.promptId&&m.checkpoint)){
    const content=thread.content.map(m=>m.replyTo===request.promptId?{...m,checkpoint:undefined}:m);
    if(!save(files.map(f=>f.id===thread.id?{...thread,content}:f)))throw Error('Could not update assignment progress.');
  }
  request.checkpoint=null;
}

function unfinishedScoutMessage(messages) {
  return messages.slice(messages.findLastIndex(message=>message.role==='assistant' && !message.retryable)+1)
    .findLast(message=>message.role==='user' && !isScoutResumePrompt(message.text));
}

// Partial text is transient and scoped to the pending request. Only the
// validated final response will enter the conversation or its next prompt.
async function scoutStreamResult(response,request,signal){
  const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
  let pending='',answer='',frame;
  const paint=()=>{
    frame=null;
    if(signal.aborted || request.pauseGate || assistantReadingMode()!==request.scopeMode)return;
    const voice=request.submission?.voice;
    if(voice?.live && request.optionalViews && /\x60{3}scout-views\b/i.test(answer))return;
    if(voice?.live?.visual){
      // A complete short spoken lead is unambiguous at the fence. Never
      // display a partial data block or send its tokens to speech synthesis.
      const lead=/^\s*([^\x60{}\[\]<>]{1,300}?)\s*\n\s*\x60{3}scout-views\b/i.exec(answer)?.[1]?.trim();
      if(!lead || request.preview===lead || assistantRequests.get(assistantThreadId)!==request)return;
      request.preview=lead;
      voice.onPreview?.(lead,voice.live);
    }else{
      request.preview=answer;
      voice?.onPreview?.(answer,undefined,request.prompt);
    }
    if(assistantRequests.get(assistantThreadId)===request)renderAssistantProgress($('assistant-thread'),request);
  };
  try{
    for(;;){
      const {done,value}=await reader.read();
      if(done)throw Object.assign(Error('The response stopped early. Please try again.'),{status:502});
      signal.throwIfAborted();
      pending+=value;
      const lines=pending.split('\n');
      pending=lines.pop();
      for(const line of lines){
        const event=JSON.parse(line);
        if(event.status){
          if(event.status===502&&event.value?.rejectedTool)return event.value;
          if(event.status!==200){
            const error=Error(event.value?.error || 'The reply could not be completed.');
            if(!event.value?.verificationFailed && !event.value?.incomplete && event.value?.retryable!==false)error.status=event.status;
            throw error;
          }
          return event.value;
        }
        if(event.activity && assistantReadingMode()===request.scopeMode){
          const {kind,query,links}=event.activity;
          if(kind==='check'||kind==='checked')scoutCheckProgress(request,event.activity);
          if(kind==='search')setAssistantProgress(request,'Searching the web',{query});
          if(kind==='page')setAssistantProgress(request,'Reading the public page');
          if(kind==='app')setAssistantProgress(request,'Reading a connected app');
          if(kind==='sources'){
            scoutTimeline.finish(request,event.activity.failed?'Lookup':event.activity.label,!!event.activity.failed);
            scoutTimeline.cite(request,links);
            setAssistantProgress(request,'Preparing your answer');
          }
          if(kind==='read'){
            if(request.timeline?.steps.at(-1)?.queries)scoutTimeline.finish(request,'Searched the web');
            scoutTimeline.cite(request,links);
            const count=event.activity.opened;
            setAssistantProgress(request,'Reading web results',{detail:count+(count===1?' page opened':' pages opened'),source:links?.at(-1)?.url});
          }
          continue;
        }
        if(typeof event.delta!=='string')continue;
        answer+=event.delta;
        if(!frame)frame=requestAnimationFrame(paint);
      }
    }
  }finally{
    if(frame)cancelAnimationFrame(frame);
    reader.releaseLock();
    delete request.preview;
    if(assistantRequests.get(assistantThreadId)===request)renderAssistantProgress($('assistant-thread'),request);
  }
}

function scoutMilestones(steps){
  const details=element('details','','scout-milestones');
  const list=element('ol');
  for(const text of steps)list.append(element('li',text));
  details.append(element('summary',steps.length+(steps.length===1?' completed step':' completed steps')),list);
  return details;
}

function renderAssistantProgress(history,request) {
  // Model discovery and attachment reads can precede the actual request.
  // Reuse the live indicator without adding a step to the saved conversation.
  if(!request && history===$('assistant-thread')){
    const pending=assistantSubmitting.get(assistantThreadId);
    if(pending&&!pending.voice&&!pending.cancelled)
      request={timeline:{started:performance.timeOrigin+pending.dispatchAt,steps:[]}};
  }
  const running=scoutRuns.render(history,request);
  let work=history.querySelector(':scope > .scout-chat-work');
  let line=history.querySelector(':scope > .scout-live-answer');
  const review=request?.review;
  const previous=history.querySelector(':scope > .scout-review:not([data-held])');
  if(previous!==review)previous?.remove();
  if(review){
    work?.remove();
    line?.remove();
    if(previous!==review){
      history.append(review);
      history.scrollTop=history.scrollHeight;
    }
    return;
  }
  const paused=!!request?.pauseGate;
  const waiting=request?.timeline && !request.submission?.voice && !request.signal?.aborted && !request.outcome;
  const text=!running && (paused || request?.preview || request?.progress || request?.run || waiting);
  const keep=!running && !request?.run && request?.timeline?.steps.some(step=>step.queries || step.status);
  if(!text&&!keep){
    work?.remove();
    line?.remove();
    return;
  }
  const follow=history.scrollHeight-history.scrollTop-history.clientHeight<40;
  // Keep public activity above the existing streaming answer until it settles.
  const streaming=request.preview&&!paused;
  if(waiting||!streaming||scoutTimeline.hasActivity(request.timeline)){
    if(!work){
      work=element('div','','scout-worklog scout-chat-work');
      history.insertBefore(work,line);
    }
    scoutTimeline.render(work,paused?{...request.timeline,paused:request.run?.failed?'Interrupted · Resume to retry':'Paused'}:request.timeline,
      request.thread&&assistantConversation(request.thread.id),request.promptId,{prompt:request.prompt});
  }else work?.remove();
  if(streaming){
    if(!line){
      line=element('div','','assistant-progress scout-live-answer');
      line.setAttribute('aria-live','off');
      history.append(line);
    }
    if(line.scoutSource!==text)scoutMath.show(line,text,undefined,{streaming:true,prompt:request.prompt});
    if(request.firstPreviewAt===undefined && line.textContent.trim())request.firstPreviewAt=performance.now();
    line.scoutSource=text;
  }else line?.remove();
  if(follow)history.scrollTop=history.scrollHeight;
}

function setAssistantProgress(request,text,options){
  if(text)scoutTimeline.start(request,text,options);
  request.progress=text;
  if(assistantRequests.get(assistantThreadId)===request)renderAssistantProgress($('assistant-thread'),request);
}

function openScoutHome(id = null, options = {}) {
  if (!closeEditor(() => openScoutHome(id, options))) return;
  if (view !== 'Home' || folder) navigate('Home');
  openAssistantThread(id, false, null, options);
}

function openAssistantThread(id, focusTab = false, container = null, {readFolder = false, agent = null, run = null, spaceSidebar} = {}) {
  if(isFullPageScout()){if(id)homeChatFolderId=assistantConversation(id)?.parent || assistantDraftParents.get(id) || null;
    if(!container && homeChatFolderId)container=files.find(f=>f.id===homeChatFolderId && !f.trash);}
  workspaceNavigation.remember();
  if (id && !assistantNewTabs.has(id) && !assistantConversation(id)) return;
  if(isFullPageScout())spaceChatOrigin=spaceSidebar;
  if (id && assistantConversation(id)) libraryPreviews.recordOpen(id);
  if (!id) {
    id = crypto.randomUUID();
    assistantNewTabs.add(id);
    if (agent) bindChatAgent(id,agent);
    if (run) {
      assistantAgentRuns.set(id,{...run,preference:workspaceStorage.getItem('synchronous.assistantContext')});
      if (run.folder) assistantProjects.set(id,run.folder);
    }
    if (container) {
      assistantDraftParents.set(id,container.id);
      if (isScoutWorkspace(container)) {
        assistantProjects.set(id,container.id);
        if (readFolder) assistantFolderReads.set(id,container.id);
      }
    }
  }
  assistantOpenTabs.add(id);
  if (!assistantProjects.has(id)) assistantProjects.set(id,assistantConversation(id)?.content.findLast(message=>message.scopeId)?.scopeId || 'current');
  if (id !== assistantThreadId) {
    assistantDrafts.set(assistantThreadId,{prompt:$('assistant-prompt').value,attachments:assistantAttachments});
    const draft = assistantDrafts.get(id);
    assistantThreadId = id;
    assistantRecognition?.abort();
    assistantAttachments = draft?.attachments || new Map();
    refreshAssistantContext();
    $('assistant-prompt').value = draft?.prompt || '';
    $('assistant-status').textContent = '';
  }
  restoreScoutQueue(id);
  showAssistantHistory(false);
  toggleAssistant(true);
  assistantSubmitting.get(id)?.resume?.resolve();
  if(assistantQueues.get(id)?.some(item=>item.resumeOnOpen))sendQueuedTurn(id);
  if (focusTab) $('assistant-tab-'+id)?.focus({preventScroll:true});
}

function scoutTurnSources(attachments){
  return attachments.map(s=>s.file?{name:s.name,fileId:s.file.id}:
    s.image || s.matrix && JSON.stringify(s.matrix).length>24000?{name:s.name,reattach:true}:
    {name:s.name,text:s.text,matrix:s.matrix,fileType:s.fileType,plugin:s.plugin});
}

// In full-page Chat a turn can save the question, partial receipts and reply
// in the same frame. Persist each write immediately, but rebuild the Home
// navigation and inbox once, outside the path to the model request.
let scoutHomeFrame;
function refreshScoutHome(){
  syncAssistantConversation();
  refreshAssistantContext();
  if(scoutHomeFrame!==undefined)return;
  scoutHomeFrame=requestAnimationFrame(()=>{
    scoutHomeFrame=undefined;
    if(!isFullPageScout())return;
    window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Home'}));
    renderHome();
  });
}

function writeAssistantMessage(thread, role, text, {edits,finalAnswer,attachments,onAttachmentSave,...details} = {}) {
  const message = {id:crypto.randomUUID(),role,text,links:[],at:Date.now(),...details};
  const steps=role==='assistant' && !details.scoutJob && assistantRequests.get(thread.id)?.milestones;
  if(steps?.length>1)message.milestones=steps.slice();
  // Only files explicitly attached to this turn get cards. Context reused by Scout stays text-only.
  if(attachments?.some(s=>!s.plugin))message.attachmentInfo=attachments.map(scoutAttachmentViews.info);
  // A partial reply may already contain receipts for completed work. Keep the
  // direction above that reply, which Scout will continue updating in place.
  const replyIndex=details.directionFor?thread.content.findIndex(m=>m.replyTo===details.directionFor):-1;
  const updated = role==='assistant'?scoutReplyThread(thread,message,edits,finalAnswer):
    {...thread,updated:Date.now(),content:replyIndex<0?[...thread.content,message]:thread.content.toSpliced(replyIndex,0,message)};
  const next=files.some(f=>f.id===thread.id) ? files.map(f=>f.id===thread.id ? updated : f) : [...files,updated];
  const chatOnly=thread.id===assistantThreadId && isFullPageScout() && !$('assistant-panel').inert && !edits?.length;
  const saved=save(next,{background:chatOnly,userInitiated:true});
  if(saved && chatOnly)refreshScoutHome();
  if(saved && message.attachmentInfo){
    const request=role==='user'&&assistantRequests.get(thread.id);
    if(request)attachments.forEach((source,index)=>{
      if(source.previewId&&!source.plugin&&!source.file)
        (request.uploadRefs??=new Map()).set(source.previewId,{messageId:message.id,index});
    });
    const cached=scoutAttachmentViews.remember(thread.id,message.id,attachments);
    onAttachmentSave?.(cached);
  }
  if(saved && role==='user' && !details.directionFor)scoutRequestStarted(thread.id,message.id);
  return saved;
}

function acceptScoutDirection(request,entry){
  const id=request.thread.id;
  if(!scoutDirectionFits(entry,request,id))return false;
  const added=[...entry.attachments.values()];
  const thread=assistantConversation(id);
  if(!thread || !writeAssistantMessage(thread,'user',entry.prompt,{
    ...(entry.voice && {scoutCall:true}),
    directionFor:request.promptId,scopeId:entry.project,attachments:added,attachmentNames:added.map(s=>s.name),sources:scoutTurnSources(added)
  })){
    if(assistantThreadId===id)$('assistant-status').textContent='Could not save the direction. It is still queued.';
    return false;
  }
  return true;
}

// Keep a short, continuous exchange. Never forward workspace turns, connector
// results, a pending review, a different scope or a partial pair to loopback.
function scoutLocalHistory(request){
  const messages=request.thread.content;
  const history=[];
  let left=4000;
  for(let i=messages.length-1;i>0 && history.length<6;){
    const answer=messages[i--];
    if(answer.role!=='assistant' || answer.localExchange!==request.scopeMode ||
       !answer.replyTo || !answer.text || answer.retryable || answer.changes?.length ||
       answer.links?.length || answer.deliveries?.length || answer.attachmentInfo?.length ||
       !scoutAvailableHistory(answer))break;
    const directions=[];
    while(i>=0 && messages[i].directionFor===answer.replyTo)directions.unshift(messages[i--]);
    const question=messages[i--];
    if(question?.id!==answer.replyTo || question.scopeId!==request.scopeProject ||
       [question,...directions].some(m=>m.role!=='user' || !m.text || m.sources?.length ||
         m.attachmentNames?.length || !scoutAvailableHistory(m)))break;
    const content=[question,...directions].map(m=>m.text).join('\n\nAdditional direction: ');
    left-=content.length+answer.text.length;
    if(left<0)break;
    history.unshift({role:'user',content},{role:'assistant',content:answer.text});
  }
  return history;
}

// Local reasoning has no action permissions. A steer supersedes only the
// pending read-only completion, with the new direction saved in the same chat.
async function scoutLocalTurn(request,prompt){
  const id=request.thread.id;
  request.awaitingReply=true;
  request.localQuestion=true;
  setAssistantProgress(request,'Thinking locally');
  for(;;){
    await scoutRuns.checkpoint(request);
    for(const entry of request.directions){
      request.signal.throwIfAborted();
      request.directions.delete(entry);
      if(!assistantQueues.get(id)?.includes(entry))continue;
      const revised=prompt+'\n\nAdditional direction: '+entry.prompt;
      if(entry.attachments.size || revised.length>4000 || !acceptScoutDirection(request,entry)){
        if(assistantThreadId===id)renderAssistantQueue();
        continue;
      }
      prompt=revised;
      removeScoutTurn(id,entry);
      await workspaceStorage.flushFiles?.();
    }
    request.signal.throwIfAborted();
    const inference=new AbortController();
    request.steer=()=>inference.abort();
    try{
      const reply=await scoutReasonLocally(prompt,AbortSignal.any([request.signal,inference.signal]),scoutLocalHistory(request),request);
      await scoutWaitForVoice(request);
      await scoutRuns.checkpoint(request);
      request.signal.throwIfAborted();
      if(!inference.signal.aborted){
        request.awaitingReply=false;
        return reply;
      }
    }catch(error){
      if(!inference.signal.aborted || request.signal.aborted)throw error;
    }finally{
      delete request.steer;
    }
  }
}

function scoutCheckProgress(request,{kind,label,failed}){
  if(request.signal?.aborted||typeof label!=='string')return;
  if(kind==='check'){
    if(request.timeline?.steps.at(-1)?.queries)scoutTimeline.finish(request,'Searched the web');
    setAssistantProgress(request,label);
  }else if(kind==='checked'){
    scoutTimeline.finish(request,label,!!failed);
    request.progress='Preparing your answer';
    if(assistantRequests.get(assistantThreadId)===request)renderAssistantProgress($('assistant-thread'),request);
  }
}

async function scoutReasonLocally(prompt,signal,history=[],request){
  // Only replay a read-only local completion when a successful response
  // carried no usable payload. Never resend the surrounding workspace turn.
  const notes=request?scoutApplicableMemories(request.project,prompt,chatAgent(request.thread.id)?.id)
    .filter(item=>item.kind==='correction').slice(0,3).map(item=>item.text):[];
  const body=JSON.stringify({prompt,history,...(request?{liveActivity:true}:{}),...(notes.length?{corrections:notes}:{})});
  // The local server has a 75s inference deadline. Bound a stalled
  // transport as well, sharing one budget across both read-only attempts.
  const deadline=AbortSignal.timeout(80000);
  signal=signal?AbortSignal.any([signal,deadline]):deadline;
  const started=performance.now();
  for(let attempt=0;attempt<2;attempt++){
    signal?.throwIfAborted();
    const response=await fetch(scoutEndpoint('reason'),{method:'POST',headers:{'Content-Type':'application/json'},body,signal});
    let result;
    try{result=await response.json();}
    catch(error){
      signal?.throwIfAborted();
      if(!response.ok || !(error instanceof SyntaxError || error instanceof TypeError))throw error;
    }
    signal?.throwIfAborted();
    if(!response.ok)throw Error(result?.error || 'Local reasoning is unavailable.');
    if(request&&Array.isArray(result?.events))for(const event of result.events.slice(0,24))scoutCheckProgress(request,event);
    if(typeof result?.text==='string' && result.text.trim())return result.text;
    if(result?.error || performance.now()-started>5000)break;
  }
  throw Error('Scout received an empty or incomplete local reply. Please retry.');
}

// Keep the source sentence in a rewrite request out of workspace action
// parsing. A follow-up such as "move it" needs both an explicit request
// for revised wording and a matching draft in the permitted history.
function scoutLocalRewrite(text,request){
  if(text.length>4000)return false;
  const supplied=/^(?:please )?(?:rewrite|rephrase|reword) (?:this|the following)(?: sentence| text| message| request)? (?:as|into|in|to be) (?:an? )?(?:(?:more |less )?(?:polite|formal|friendly|professional|concise|direct|casual|clear|short|neutral|active|passive) ){0,2}(?:tone|voice|sentence|message|request|email|note)(?: (?:in )?(?:under |at most |fewer than )?\d{1,3} words)?[.:]\s+\S/i;
  if(supplied.test(text))return true;
  if(!/\b(?:just (?:give|show|return)|(?:give|show|return) only|only) (?:the )?(?:revised|updated|rewritten) (?:request|message|draft|text|sentence|wording|version|email|note)[.!]?$/i.test(text))return false;
  const earlier=scoutLocalHistory(request).at(-2);
  return earlier?.role==='user'&&supplied.test(earlier.content);
}

function scoutStandaloneQuestion(text){
  return localReasoningAvailable && text.length<=4000 &&
    !/^(?:(?:please|can you|could you|would you|scout)[, ]+)*(?:send|post|share|create|schedule|delete|archive|move|open|edit|update|cancel|approve|forward|invite|publish|upload|run|book|rename|save|call|email|message)\b/i.test(text) &&
    !/\b(?:my|our|current|this|that|selected) (?:page|workspace|account|inbox|files?|calendar|document|attachments?|messages?|tasks?|screen|contacts?|spreadsheet|emails?)\b/i.test(text);
}

// A story about money or inventory can contain business keywords. In a
// context-free question, keep the story out of workspace/report shortcuts.
function scoutQuantityStory(text){
  return /\d/.test(text) && /[.!]\s+(?:[^.!?]*\s)?(?:how (?:much|many|long|old|far|fast)|what(?:'s| is| was) (?:the )?(?:total|sum|difference|cost|price|amount|average|percentage))\b[^?]*\?\s*$/i.test(text) &&
    !/\b(?:our|my|your|attached|account|latest|current|live|lookup|look up|search|connected|website|workspace|inbox|spreadsheet|calendar|file|revenue report|shopify|stripe|hubspot)\b/i.test(text);
}

function localAssistantReply(prompt, scope, attachments) {
  const message = prompt.toLowerCase().replace(/[.!?,'’…\s]+$/u,'');
  const summary=!attachments.length && scoutBusinessSummary(message,scope);
  if(summary)return summary;
  if(/^(?:hi|hello|hey|good (?:morning|afternoon|evening))(?:[ ,]+scout)?$/.test(message))
    return 'Hi! How can I help you today?';
  if(/^(?:help|what can you do|how can you help(?: me)?|who are you)$/.test(message))
    return 'I’m Scout. In built-in mode I can summarize a file, organize tasks, and schedule meetings. Try “Create a note named Meeting prep” or attach a file and ask for a summary. For open-ended questions, choose a connected model in Settings → Chat.';
  if(/^(?:what(?:’s|'s| is) (?:the )?(?:current )?(?:time|date)(?: today| now)?|what (?:time|day) is it(?: today| now)?)$/.test(message))
    return new Date().toLocaleString(undefined,{dateStyle:'full',timeStyle:'short'});
  const fileQuery = /^(?:please )?(?:(list|show)(?: me)? (?:the |my |all )?files|(count) (?:the |my |all )?files|(how many) files(?: are there| do i have)?)(?: (?:here|in this folder|in this workspace))?$/.exec(message);
  if (fileQuery) {
    if (!scope?.items) return 'Select a folder or workspace under Context so I can see its files.';
    const available = scope.items.filter(file=>!file.trash && !file.assistantChat && !isContainer(file));
    if (!available.length) return 'I don’t see any files in '+scope.label+'.';
    const count = available.length+' '+(available.length===1 ? 'file' : 'files');
    return fileQuery[1] ? count+' in '+scope.label+'\n'+available.map(file=>'• '+file.name).join('\n') :
      'I found '+count+' in '+scope.label+'.';
  }
  if(/^(?:how are you|how are you doing|how's it going)$/.test(message))return 'I’m here and ready to help. What are you working on?';
  const read=/^(?:(?:please|can (?:you|u)|could you|would you)\s+)*(?:summari[sz]e\b|(?:give me )?(?:an? )?(?:summary|overview)\b|(?:read|describe|show me)\b.*\b(?:this|file|sheet|document|page|attachment|screen)\b|what(?: is|['’]s| do you see| can you see| does)\b.*\b(?:this|file|page|sheet|screen|attachment|document)\b)/i.test(prompt);
  if (!read) {
    throw Object.assign(Error('Scout needs a connected model for this question. '+(workspaceStaticPreview
      ? 'Check the available models in Settings → Chat, then retry.'
      : 'Connect a model in Settings → Chat, then retry.')),{code:'SCOUT_MODEL_REQUIRED'});
  }
  const sections = [];
  const pageName=scope?.pageLabel || scope?.label;
  if(!attachments.length && (scope?.mode==='page' || scope?.pageLabel) && !scope.text?.trim() && !scope.item)
    return 'You’re viewing '+pageName+'. There’s no other readable content on this page.';
  if(!scope && !attachments.length)return 'I can’t see the page with the current reading scope. Choose “This page” or attach the file you want me to read.';
  if (!attachments.length && scope?.item?.type === 'Sheet' && (!scope.item.officeExtension || scope.item.officeSheetPreview)) {
    const summary = analyze(scope.item);
    sections.push(pageName + '\n' + summary.shape + '\n' + summary.body);
  } else if (!attachments.length && scope) {
    const lines = scope.text.trim().split(/\n+|(?<=[.!?])\s+/).filter(Boolean);
    if (lines.length) sections.push(pageName + '\n' + lines.slice(0, 6).map(line => '• ' + line.slice(0, 380)).join('\n'));
  }
  for (const [label, content] of attachments) {
    if (content?.trim()) sections.push(label + '\n' + content.trim().slice(0, 650));
  }
  return sections.join('\n\n') || 'There is no content in the selected context yet.';
}

function scoutPivotPlan(prompt, sources) {
  if(!/^(?:(?:please|can you|could you)\s+)*(?:build|create|make|generate|insert|add)\b/i.test(prompt) ||
      !/\bpivot\s*(?:table|chart)/i.test(prompt) || !/\bcharts?\b/i.test(prompt))return;
  if(sources.length!==1 || !sources[0].matrix)
    throw Error('Attach one CSV or worksheet with a header row for the pivot charts.');
  const matrix=sources[0].matrix,headers=matrix[0]?.map(v=>String(v).trim());
  if(!headers?.length || headers.some(h=>!h) || new Set(headers.map(h=>h.toLowerCase())).size!==headers.length ||
      matrix.length<2 || matrix.length>10001 || headers.length>128 || matrix.some(row=>row.length!==headers.length))
    throw Error('Use a rectangular table with unique headers, up to 128 columns and 10,000 data rows.');
  const field=s=>headers.findIndex(h=>h.toLowerCase()===s.trim().replace(/^["“]|["”]$/g,'').toLowerCase());
  const group=prompt.match(/\bgroup(?:ed)? by\s+(.+?)(?=\s+and\s+(?:sum|aggregate)|[,.;\n]|$)/i);
  const sum=prompt.match(/\bsum\s+(.+?)(?=[.;\n]|$)/i);
  const dimension=group?field(group[1]):0;
  const measures=sum?sum[1].split(/\s*,\s*|\s+and\s+/i).filter(Boolean).map(field):headers.map((_,i)=>i).filter(i=>i!==dimension);
  if(dimension<0 || !measures.length || measures.includes(-1) || measures.includes(dimension) || new Set(measures).size!==measures.length)
    throw Error('Name a grouping column and the columns to sum using their exact headers.');
  if(/\b(?:average|median|count|minimum|maximum)\b/i.test(prompt))throw Error('This pivot chart action supports sums. Specify the columns to sum.');
  let chartWords=prompt.replace(/\bcolumn[ -]+(?:and|with)[ -]+line(?:\s+combination)?\b/gi,'combination');
  // Match chart names in the request, keeping the source header and update clauses separate.
  const typeClause=chartWords.match(/\b(?:create|add|insert|include|make|build)\s+([^.;\n]*?)\bcharts?\b/gi)?.at(-1) || chartWords;
  const families={Column:'Column',Bar:'Bar',Line:'Line',Pie:'Pie',Area:'Area',Radar:'NetLine',Combination:'ColumnWithLine',Scatter:'ScatterSymbol',Bubble:'Bubble',Stock:'StockLowHighClose'};
  const all=/\b(?:all|every)\s+(?:chart\s+(?:types|families)|(?:pivot\s*)?charts)\b/i.test(chartWords);
  const types=Object.keys(families).filter(n=>all || new RegExp('\\b'+n+'\\b','i').test(typeClause));
  if(!types.length)throw Error('Specify a chart type, for example pie, column, scatter, or all chart types.');
  if(types.includes('Stock') && (measures.length!==3 || !['high','low','close'].every(k=>measures.includes(field(k)))))throw Error('For a high–low–close stock chart, select the three measures High, Low and Close.');
  if(types.includes('Bubble') && measures.length<2)throw Error('A bubble chart needs a height measure and a size measure.');
  if(types.includes('Combination') && measures.length<2)throw Error('A combination chart needs at least two measures.');
  const decimal=/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  const rows=matrix.slice(1).map((r,i)=>r.map((raw,c)=>{
    const value=String(raw??'').trim();
    if(measures.includes(c) && value!=='' && (!decimal.test(value) || !Number.isFinite(Number(value))))throw Error('Expected a number in '+headers[c]+' on row '+(i+2)+'.');
    return decimal.test(value) && Number.isFinite(Number(value)) && (measures.includes(c) || !/^[+-]?0\d/.test(value))?Number(value):String(raw??'');
  }));
  const match=prompt.match(/\b(?:change|update|set)\s+(?:the\s+)?first\s+(.+?)\s+from\s+([-+\d.e]+)\s+to\s+([-+\d]+(?:\.\d+)?)/i);
  let change;
  if(match){
    const column=field(match[1]),from=Number(match[2]),to=Number(match[3]);
    if(!measures.includes(column) || !Number.isFinite(to) || rows[0][column]!==from)throw Error('The requested starting value does not match the first row of the selected measure.');
    change={column,from,to};
  }else if(/\b(?:change|update|set)\b/i.test(prompt))throw Error('Specify the source edit as “change the first High from 125 to 175”, using your field and values.');
  return {headers,rows,dimension,measures,types:types.map(n=>[n,families[n]]),change,download:/\b(?:export|download)\b/i.test(prompt)};
}

function assistantArtifactType(prompt) {
  const command=prompt.match(/^(?:(?:please|(?:can|could|would) (?:you|u)|help me)\s+)*(?:create|make|build|generate|draft|turn|convert|combine|merge|transform|prepare|write|put together)\b(?:\s+me\b)?(.+)/i);
  if (!command) return null;
  const request=command[1].split(/\b(?:into|as)\s+(?:an?\s+)?/i).at(-1).split(/\b(?:from|based on|using)\b/i)[0];
  if(/^\s*(?:an? |some |new )*(?:tasks?|projects?|folders?|events?|meetings?|emails?)\b/i.test(request))return null;
  const match=request.match(/\b(presentations?|slide deck|deck|slides|powerpoints?|document|doc|brief|memo|note|report|dashboard|charts?|form|survey|questionnaire|spreadsheet|workbook|sheet)\b/i);
  if (!match) return null;
  const name=match[0].toLowerCase();
  if (/presentation|deck|slides|powerpoint/.test(name)) return 'Slide';
  if (/report|dashboard|chart/.test(name)) return 'Chart';
  if (/form|survey|questionnaire/.test(name)) return 'Form';
  if (/spreadsheet|workbook|sheet/.test(name)) return 'Sheet';
  return name==='note'?'Note':'Doc';
}
function assistantSourceActivity(sources) {
  const files=sources.filter(source=>!source.plugin);
  const plugins=sources.filter(source=>source.plugin).map(source=>source.name);
  const fileLabel=files.length>2 ? files[0].name+' and '+(files.length-1)+' more files' :
    files.map(source=>source.name).join(' and ');
  if(!plugins.length)return files.length ? 'Reading '+fileLabel : '';
  const references=plugins.join(', ')+(plugins.length===1?' reference':' references');
  return 'Using '+references+(files.length?' with '+fileLabel:'');
}

async function assistantSources(prompt,scope,attached,request) {
  const sources=[...attached];
  function include(file) {
    if (!sources.some(source=>source.file?.id===file.id)) sources.push({name:file.name,file});
  }
  if (scope && scope.mode!=='page' && !sources.length) {
    const matching=(scope.items || []).filter(f=>f.id!==scope.item?.id && !f.trash && !f.assistantChat && !isContainer(f) && prompt.toLowerCase().includes(f.name.toLowerCase()));
    for (const file of matching.slice(0,4)) include(file);
  }
  if(scope?.item && !isContainer(scope.item)){
    include(scope.item);
    const current=sources.find(s=>s.file?.id===scope.item.id);
    current.file=scope.item;
    const editor=request.submission?.voice?.live && request.scopeMode==='workspace'?request.scopeEditor:scoutCurrentEditor();
    current.liveEdits=Boolean(editor?.dirty());
    current.text=assistantFileText(scope.item);
  }
  if(sources.length)setAssistantProgress(request,assistantSourceActivity(sources),{views:scoutAttachmentViews.viewRefs(request,sources)});
  // Read independent attachments in two lanes. Preserve input order and the
  // editor version checks used when applying a later change.
  await scoutUtilities.parallelReads(sources,async source=>{
    if(source.file && source.key && source.file.id!==scope?.item?.id){
      const latest=scoutStoredFile(source.file.id);
      if(!latest)throw Error('I can’t access “'+source.name+'” anymore. Choose an available file.');
      source.file=latest;
      source.text=assistantFileText(latest);
    }
    if(source.file && request.versions){
      const editor=scoutEditors().find(({editor})=>editor.routeFile?.id===source.file.id)?.editor;
      if(editor && source.file.id!==scope?.item?.id){
        await editor.requestContext?.();
        if(editor.routeFile?.id!==source.file.id)throw Error('The open file changed. Try again.');
        if(editor.scoutVersion)request.versions.set(source.file.id,{editor,version:editor.scoutVersion()});
        source.file=editor.readFile();
        source.text=assistantFileText(source.file);
        source.liveEdits=editor.dirty();
      }
    }
    if(source.file && source.text==null)source.text=assistantFileText(source.file);
    if(source.file?.type==='PDF' && source.file.officeBlob){
      source.text=(await scoutPdf(source.file,request.signal)).text;
      return;
    }
    let blob;
    if (!source.text && source.file?.officeBlob) {
      setAssistantProgress(request,'Reading '+source.name,{views:scoutAttachmentViews.viewRefs(request,[source])});
      blob=await savedOfficeBlob(source.file);
      const preview=await officeContext(blob,source.file.type);
      source.text=preview.officeExcerpt || '';
    }
    if(source.file?.type==='Sheet' && source.file.officeBlob && !source.liveEdits){
      blob??=await savedOfficeBlob(source.file);
      if(blob.size<=12*1024*1024){
        try{source.text=await scoutWorkbookExcerpt(blob,!!request.submission?.voice?.live);}
        catch(error){if(!source.text)throw error;}
      }
    }
  },request.signal);
  if(sources.length)scoutTimeline.finish(request,assistantSourceActivity(sources).replace(/^Reading /,'Read ').replace(/^Using /,'Used '));
  return sources;
}
// Search saved binaries only when a scoped search is requested. Keep their
// extracted text in this turn. The model receives matching excerpts only.
async function scoutSearchIndex(getFiles,request){
  scoutCheckReading(request);
  const originals=getFiles();
  const binary=originals.filter(f=>!f.trash&&!f.assistantChat&&f.officeBlob&&
    ['Doc','Slide','PDF','Sheet'].includes(f.type));
  if(!binary.length)return {current:originals,partial:0};
  const cache=request.searchExcerpts??=new Map();
  await scoutUtilities.parallelReads(binary,async file=>{
    const cached=cache.get(file.id);
    if(cached?.revision===file.officeBlob && cached.updated===file.updated)return;
    scoutCheckReading(request);
    const row={revision:file.officeBlob,updated:file.updated,partial:true,text:''};
    try{
      if(file.type!=='Sheet'&&file.type!=='PDF'&&file.officeExcerpt)row.text=file.officeExcerpt;
      else{
        // Skip unreadable or oversized binaries, preserving their names and any approved excerpts.
        const blob=await savedOfficeBlob(file);
        scoutCheckReading(request);
        if(blob.size<=12*1024*1024){
          if(file.type==='PDF'){
            const result=await scoutPdf(file,request.signal,true,blob,true);
            row.text=result.text;
            row.partial=result.partial;
          }else if(file.type==='Sheet')row.text=await scoutWorkbookExcerpt(blob);
          else row.text=(await officeContext(blob,file.type)).officeExcerpt||'';
        }
      }
    }catch{scoutCheckReading(request);}
    scoutCheckReading(request);
    cache.set(file.id,row);
  },request.signal);
  scoutCheckReading(request);
  let partial=0;
  const current=getFiles().map(file=>{
    if(!file.officeBlob)return file;
    const row=cache.get(file.id);
    if(!row||row.revision!==file.officeBlob||row.updated!==file.updated){
      partial++;
      return {...file,officeExcerpt:''};
    }
    if(row.partial)partial++;
    return {...file,officeExcerpt:row.text};
  });
  return {current,partial};
}
async function scoutWorkspaceSearch(getFiles,query,offset,request,index){
  const {current,partial}=await (index||scoutSearchIndex(getFiles,request));
  scoutCheckReading(request);
  const result=scoutKnowledge.search(current,query,offset);
  if(partial)result.coverage=partial+' saved file'+(partial===1?' was':'s were')+' searched by name and available excerpts only.';
  return result;
}

function assistantSampleFinancialReport() {
  const months=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const revenue=[84000,91000,95000,98000,104000,108000,106000,114000,121000,126000,132000,143000];
  const expenses=[69000,72000,75000,78000,80000,83000,85000,87000,91000,94000,97000,101000];
  let cash=92000,netAssets=190000;
  const matrix=[['Month','Revenue','Expenses','Operating profit','Revenue budget','Revenue forecast','Income tax','Net income',
    'Operating cash flow','Investing cash flow','Financing cash flow','Net cash movement','Closing cash','Total assets','Total liabilities','Total equity'],
    ...months.map((month,i)=>{
      const profit=revenue[i]-expenses[i],tax=Math.round(profit*.24),netIncome=profit-tax;
      const depreciation=2400,workingCapital=1700+i*100,capex=5200+(i%3)*1100;
      const operatingCash=netIncome+depreciation-workingCapital,investingCash=-capex,financingCash=-1800;
      const cashMovement=operatingCash+investingCash+financingCash;
      cash+=cashMovement;
      netAssets+=workingCapital+capex-depreciation;
      const assets=cash+netAssets,liabilities=112000-(i+1)*1800;
      return [month,revenue[i],expenses[i],profit,85000+i*5000,Math.round(revenue[i]*1.075),tax,netIncome,
        operatingCash,investingCash,financingCash,cashMovement,cash,assets,liabilities,assets-liabilities];
    })];
  const report=Object.assign(newChartReport(),chartDataset(matrix));
  report.source.name='Synthetic monthly financial data';
  const page=report.pages[0];
  page.name='Financial overview';
  for(const [kind,title,y] of [
    ['kpi','Total revenue','Revenue'],
    ['kpi','Total expenses','Expenses'],
    ['kpi','Operating profit','Operating profit'],
    ['line','Monthly revenue','Revenue'],
    ['column','Monthly expenses','Expenses'],
    ['line','Monthly operating profit','Operating profit'],
    ['column','Monthly revenue budget','Revenue budget']
  ]){
    page.visuals.push({...newReportVisual(report,kind),title,x:'Month',y,format:'USD'});
  }
  page.visuals.push({...newReportVisual(report,'table'),title:'Monthly revenue detail',format:'USD',wide:true});
  for(const [name,metrics] of [
    ['Revenue forecast',['Revenue','Revenue budget','Revenue forecast']],
    ['Income statement',['Revenue','Expenses','Operating profit','Income tax','Net income']],
    ['Balance sheet',['Total assets','Total liabilities','Total equity','Closing cash']],
    ['Cash flow',['Operating cash flow','Investing cash flow','Financing cash flow','Net cash movement','Closing cash']]
  ]){
    const detail=newChartPage(name);
    for(const metric of metrics)detail.visuals.push({...newReportVisual(report,'line'),title:metric,x:'Month',y:metric,format:'USD'});
    report.pages.push(detail);
  }
  return report;
}

function scoutReportWorkbook(report) {
  const worksheets=[],names=new Set(),measures=new Set(chartMeasures(report));
  function addSheet(name,columns,sourceRows) {
    const base=name.replace(/[\[\]:*?\/\\]/g,' ').trim().slice(0,31) || 'Sheet';
    let tab=base,suffix=2;
    while(names.has(tab.toLowerCase())){
      const ending=' '+suffix++;
      tab=base.slice(0,31-ending.length)+ending;
    }
    names.add(tab.toLowerCase());
    const indices=columns.map(name=>report.columns.indexOf(name));
    const rows=[columns,...sourceRows.map(row=>indices.map((index,i)=>{
      const value=row[index] ?? '';
      const number=measures.has(columns[i]) ? chartNumber(value) : null;
      return number===null ? String(value) : String(number);
    }))];
    const literalCells={};
    rows.forEach((row,r)=>row.forEach((value,c)=>{
      if(r===0 || !measures.has(columns[c]) || value.startsWith('='))literalCells[columnName(c)+(r+1)]=value;
    }));
    worksheets.push({name:tab,rows,literalCells});
  }
  addSheet('Source data',report.columns,report.rows);
  for(const page of report.pages){
    const fields=new Set(page.visuals.flatMap(visual=>[visual.x,visual.y,visual.series,visual.secondary]));
    const columns=report.columns.filter(name=>fields.has(name));
    addSheet(page.name,columns.length ? columns : report.columns,chartFilteredRows(report,page));
  }
  return {worksheets};
}

// Build a reconciled project from a named or attached table. Its generated files share one save.
async function scoutDataProject(prompt,source,parent,thread,request){
  if(!assistantActionsEnabled())throw Error('Enable workspace actions to build the folder.');
  const priorSource=source.file,sourceName=source.name;
  const named=prompt.match(/\b(?:folder|project)(?:\s+(?:called|named))?\s+["“]([^"”]+)["”]/i);
  const title=(named?.[1] || sourceName.replace(/\.csv$/i,'')+' review').trim();
  const parentId=parent || null;
  const prior=files.find(f=>!f.trash && f.type==='Folder' && f.parent===parentId && f.name===title);
  if(prior && (!prior.scoutData || prior.scoutData.source!==(priorSource?.id || sourceName)))throw Error('Choose a new folder name so existing work is preserved.');
  let matrix=source.matrix,tab;
  if(!matrix && priorSource?.type==='Sheet'){
    if(activeEditor?.readFile?.()?.id===priorSource.id && activeEditor.dirty())throw Error('Save the source worksheet before building the folder.');
    const workbook=await chartWorkbook(priorSource);
    tab=prompt.match(/(?:worksheet|tab)\s+["“]([^"”]+)["”]/i)?.[1] || prior?.scoutData.tab || workbook.names[0];
    if(!workbook.names.includes(tab))throw Error('The requested source tab is unavailable.');
    matrix=workbook.read(tab);
  }
  if(!matrix?.length)throw Error('Attach a CSV or a saved worksheet with headings and data.');
  const {columns,rows}=chartDataset(matrix);
  const lower=prompt.toLowerCase(),quoted=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  const group=columns.slice().sort((a,b)=>b.length-a.length).find(c=>new RegExp('\\bby\\s+["“]?'+quoted(c)+'(?=["”,.\\s]|$)','i').test(prompt)) || prior?.scoutData.group || columns.find((_,i)=>rows.some(r=>r[i] && chartNumber(r[i])===null));
  const candidates=columns.filter((c,i)=>c!==group && rows.some(r=>chartNumber(r[i])!==null));
  const metric=candidates.slice().sort((a,b)=>b.length-a.length).find(c=>lower.includes(c.toLowerCase())) || prior?.scoutData.metric || candidates[0];
  if(!columns.includes(group) || !columns.includes(metric))throw Error('Choose a category and numeric measure from the source. For example, ask for total Units by Station.');
  const g=columns.indexOf(group),m=columns.indexOf(metric),totals=new Map(),exceptions=[],accepted=[];
  for(const [i,row] of rows.entries()){
    const key=row[g].trim(),amount=chartNumber(row[m]);
    if(!key || amount===null){exceptions.push([i+1,row[g],row[m],!key?'Missing '+group:'Invalid '+metric]);continue;}
    const normalized=row.slice();normalized[g]=key;normalized[m]=amount;accepted.push(normalized);
    const entry=totals.get(key) || {amount:0,count:0};entry.amount+=amount;entry.count++;totals.set(key,entry);
  }
  if(!accepted.length)throw Error('No rows have both a category and a numeric measure.');
  const breakdown=[...totals].map(([key,v])=>[key,v.amount,v.count]).sort((a,b)=>b[1]-a[1]);
  const total=breakdown.reduce((sum,r)=>sum+r[1],0),fmt=n=>new Intl.NumberFormat(undefined,{maximumFractionDigits:4}).format(n);
  const summary=fmt(total)+' total '+metric+' from '+fmt(accepted.length)+' of '+fmt(rows.length)+' nonblank records. '+fmt(exceptions.length)+' need review.';
  const evidence=[[group,metric,'Records'],...breakdown],examples=breakdown.slice(0,8);
  const project=prior || {...create('Folder',title),parent:parentId};
  const fingerprint=await queryRowsHash([columns,...rows,...[[group,metric]]]);
  const previous=prior?.scoutData,outputs=[];
  const linkReply=(message,edits)=>{
    const links=[project,...outputs].map(({id,name})=>({id,name}));
    if(!writeAssistantMessage(assistantConversation(thread),'assistant',message,{links,edits}))throw Error('The folder was saved. Reopen it from Folders.');
  };
  if(previous){
    for(const item of previous.outputs){
      const f=files.find(v=>v.id===item.id && !v.trash && v.parent===project.id);
      if(!f || f.updated!==item.updated || (activeEditor?.readFile?.()?.id===f.id && activeEditor.dirty()))throw Error('A folder output has manual edits or was moved. Use a new folder name to preserve those changes.');
      outputs.push(f);
    }
    if(previous.fingerprint===fingerprint){linkReply('The saved folder already matches this source. '+summary);return;}
  }
  function asset(index,type,name,content){
    const f=outputs[index] || {...create(type,name),parent:project.id};
    return outputs[index]={...f,content,updated:Date.now()};
  }
  const book=asset(0,'Sheet',title+' · Analysis',{worksheets:[
    {name:'Accepted',rows:[columns,...accepted]}, {name:'Summary',rows:evidence},
    {name:'Exceptions',rows:[['Source record',group,metric,'Reason'],...exceptions]}]});
  for(const sheet of book.content.worksheets){
    // Preserve identifiers and literal strings from CSV when building the native workbook.
    sheet.literalCells={};
    for(const [r,row] of sheet.rows.entries())for(const [c,value] of row.entries()){
      if(typeof value==='string' && (value.startsWith('=') || /^-?[0-9.]+$/.test(value)))sheet.literalCells[columnName(c)+(r+1)]=value;
    }
  }
  const report=Object.assign(newChartReport(),chartDataset([columns,...accepted]),{source:{name:book.name,sheetId:book.id,tab:'Accepted',stamp:String(book.updated)},refreshSeconds:60});
  report.pages[0].name='Overview';
  for(const [kind,aggregate,y,label] of [['kpi','Sum',metric,'Total '+metric],['column','Sum',metric,metric+' by '+group],['bar','Count','','Contributing records by '+group]]){
    report.pages[0].visuals.push({...newReportVisual(report,kind),x:group,y,aggregate,title:label});
  }
  asset(1,'Chart',title+' · Dashboard',report);
  const table=[evidence[0],...examples].map(r=>'<tr>'+r.map(v=>'<td>'+xml(String(v))+'</td>').join('')+'</tr>').join('');
  const doc=asset(2,'Doc',title+' · Findings',{chapterPages:true,html:'<h1>'+xml(title)+'</h1><p>'+xml(summary)+'</p><h2>Largest groups</h2><table>'+table+'</table><h1>Reconciliation</h1><p>'+xml(sourceName+(tab?' / '+tab:''))+'</p><p>'+xml('Accepted and exception records together account for all '+rows.length+' nonblank records. The Exceptions worksheet lists each rejected record and reason.')+'</p>'});
  doc.documentPageColor='000000';
  const style={background:'000000',color:'F5F5F5',accent:'BDBDBD',font:'Arial'};
  const chart={kind:'column',title:metric+' by '+group,matrix:[[group,metric],...examples.map(([k,v])=>[k,v])],colors:['#B2C8E0'],format:'Number'};
  asset(3,'Slide',title+' · Review',[[title,summary,'cover','',style],[chart.title,'','standard','',{...style,composition:[{kind:'chart',name:chart.title,x:38,y:38,w:880,h:450,chart}],speakerNotes:'Largest eight groups by '+metric}],
    ['Data quality',accepted.length+' accepted\n'+exceptions.length+' require review\nSource: '+sourceName,'standard','',style]]);
  if(prior)await scoutApproveChange(request,'Update the workbook, dashboard, findings and review deck in “'+title+'”?');
  else scoutCheckRequest(request);
  if(previous && previous.outputs.some(item=>files.find(f=>f.id===item.id && !f.trash && f.parent===project.id)?.updated!==item.updated))
    throw Error('A folder output changed during review. Please check it and try again.');
  if(priorSource && files.find(v=>v.id===priorSource.id)?.updated!==priorSource.updated)throw Error('The source changed during the build. Run the request again.');
  if(prior && files.find(f=>f.id===prior.id)?.updated!==prior.updated)throw Error('The folder changed during the build. Run the request again.');
  const ids=new Set(outputs.map(f=>f.id)),updated={...project,updated:Date.now(),scoutData:{source:priorSource?.id || sourceName,tab,group,metric,fingerprint,outputs:outputs.map(({id,updated})=>({id,updated}))}};
  const edits=[updated,...outputs].map(after=>({before:scoutStoredFile(after.id),after}));
  request.committing=true;
  if(!save([...files.filter(f=>f.id!==project.id && !ids.has(f.id)),updated,...outputs]))throw Error('The workspace could not save the folder.');
  linkReply((prior?'Updated':'Built')+' the workbook, dashboard, findings and review deck. '+summary,edits);
}
async function assistantBuildArtifact(type, prompt, sources, parent, draft, id, sampleFinancialDashboard) {
  const charts=[],reports=[],tables=new Map();
  for (const source of sources) {
    const file=source.file;
    let matrix=source.matrix,tab=source.tab;
    if (file?.type==='Sheet' && !matrix) {
      if(file.officeSheetPreview && (!file.officeBlob || source.liveEdits)) matrix=file.officeSheetPreview;
      else {
        const book=await chartWorkbook(file);
        const named=prompt.match(/(?:tab|worksheet)\s+["“]([^"”]+)["”]/i)?.[1];
        tab=named?book.names.find(n=>n.toLowerCase()===named.toLowerCase()):book.names[0];
        if(!tab)throw Error('Choose a worksheet in '+file.name+': '+book.names.join(', '));
        matrix=book.read(tab);
      }
    }
    if (!matrix && /\.csv$/i.test(source.name)) matrix=parseCSV(source.text);
    if (!matrix && /\.tsv$/i.test(source.name)) matrix=source.text.trim().split(/\r?\n/).map(row=>row.split('\t'));
    if(matrix?.length) tables.set(source,matrix);
    let report=file?.type==='Chart' ? chartReportView(file.content) : null;
    if(matrix?.length>1 && ['Slide','Doc','Chart'].includes(type)) {
      report=Object.assign(newChartReport(),chartDataset(matrix));
      report.source={name:source.name,...(file?.id && tab?{sheetId:file.id,tab}:{})};
      report=scoutChartReport(report,{all:false});
    }
    if(report) {
      reports.push(report);
      for(const page of report.pages) for(const visual of page.visuals) {
        const points=chartGroups(report,visual,chartFilteredRows(report,page));
        if(points.length) charts.push(reportOfficeVisual(visual,points));
      }
    }
  }
  const base=sources[0]?.name || prompt.replace(/^(?:please )?(?:create|make|build|draft|write|generate) (?:an? )?/i,'').slice(0,90);
  const name=sampleFinancialDashboard ? 'Mock Financial Dashboard' :
    draft?.title || base+({Slide:' presentation',Chart:' report',Doc:' brief',Note:' notes',Form:' survey',Sheet:' workbook'})[type];
  const sections=draft?.sections?.length ? draft.sections : sources.filter(s=>s.text?.trim() || tables.has(s)).flatMap(source=>{
    if(source.file?.type==='Chart')return source.file.content.pages.map(page=>({heading:page.name,body:page.visuals.map(chartTitle).join('\n')}));
    if(tables.has(source)) {
      const matrix=tables.get(source);
      return [{heading:source.name,body:matrix ? (matrix.length-1)+' rows · '+matrix[0].length+' columns\n'+matrix[0].join(' · '):source.name}];
    }
    const chunks=source.text.slice(0,36000).split(/\n+/).map(t=>t.trim()).filter(Boolean);
    return chunks.reduce((acc,line)=>{
      const last=acc.at(-1);
      if(!last || last.body.length+line.length>850)acc.push({heading:source.name,body:line});
      else last.body+='\n'+line;
      return acc;
    },[]);
  });
  let content;
  if(sampleFinancialDashboard) content=assistantSampleFinancialReport();
  else if(type==='Chart') {
    if(!reports.length) throw Error('Attach a worksheet, CSV, or chart report to build a dashboard.');
    content=structuredClone(reports[0]);
    if(reports.length>1) throw Error('Choose one dataset for a dashboard. A presentation can combine multiple reports.');
  } else if(type==='Slide') content=[[name,sources.map(s=>s.name).join(' · '),'cover'],...sections.map(s=>[s.heading,s.body])];
  else if(type==='Form') {
    const questions=(draft ? sections.map(s=>s.heading) : sources.flatMap(s=>s.text.split(/\n+/))).map(q=>q.trim()).filter(Boolean);
    if(!questions.length) throw Error('Attach a list of questions or choose a configured model to draft a form.');
    content={description:name,questions,fields:questions.map(label=>({id:crypto.randomUUID(),label,type:'text',required:false,options:[]})),responses:[]};
  } else if(type==='Sheet') {
    if(!tables.size && !sections.length) throw Error('Attach a dataset or enter the material to put in the worksheet.');
    const lib=await chartLibrary('workbook'),book=lib.utils.book_new();
    for(const [source,rows] of tables){
      const base=source.name.replace(/[\[\]:*?\/\\]/g,' ').replace(/^'+|'+$/g,'').trim().slice(0,31) || 'Data';
      let tab=base,number=1;
      while(book.SheetNames.some(name=>name.toLowerCase()===tab.toLowerCase())){
        const suffix=' '+(++number);tab=base.slice(0,31-suffix.length)+suffix;
      }
      const cells=rows.map((row,i)=>i===0?row:row.map(value=>{
        if(typeof value==='string' && /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(value) && value.replace(/[^0-9]/g,'').length<=15)return Number(value);
        return value;
      }));
      lib.utils.book_append_sheet(book,lib.utils.aoa_to_sheet(cells),tab);
    }
    if(!tables.size)lib.utils.book_append_sheet(book,lib.utils.aoa_to_sheet([['Topic','Details'],...sections.map(s=>[s.heading,s.body])]),'Sheet 1');
    const record={...create(type,name),id,parent,officeExtension:'xlsx'};
    const result=await commitOfficeBlob(record,undefined,new Blob([lib.write(book,{type:'array',bookType:'xlsx'})]));
    if(window.betaAccount)await betaFlush();
    return result;
  } else content=sections.map(s=>[s.heading,s.body].join('\n')).join('\n\n');
  if(!sources.length && !draft && !sampleFinancialDashboard) throw Error('Attach a source file or open it with Context selected. A configured model can also draft from your instructions.');
  const record={...create(type,name,content),id,parent};
  if(charts.length && ['Slide','Doc'].includes(type))return saveReportArtifact(record,undefined,charts);
  if(!save([...files,record])) throw Error('Could not save the new file.');
  if(window.betaAccount) await betaFlush();
  return record;
}

// Opaque cursors and real connector IDs stay in this turn. Interleave accounts
// so a busy first inbox cannot hide all matches from the others.
async function scoutMailPage(app,term,page,request,unreadOnly=false,bulk=false){
  const pages=request.mailPages??=new Map(),key=JSON.stringify([app,term.trim().toLowerCase(),unreadOnly,bulk]);
  let state=pages.get(key);
  if(!state){
    if(page!==0)throw Error('Start a new mailbox search with page zero.');
    const account=(request.appAccounts || pluginAccounts)[app];
    if(!account?.connected)throw Error('That mailbox is not connected.');
    const boxes=(account.mailboxes||[]).filter(box=>mailConnectionId(box?.connectionId));
    state={page:0,seen:new Set(),boxes:(boxes.length?boxes:[account]).map(({email,connectionId})=>
      ({email,connectionId,rows:[],cursor:'',cursors:new Set(),done:false}))};
    pages.set(key,state);
  }
  if(page!==state.page || state.finished)throw Error('Use the next mailbox result page.');
  const selected=[],issues=new Set();
  const problem=(box,error)=>{
    scoutCheckReading(request);
    const reason=error.status===401 || error.status===403?'needs authorization':error.status===429?'rate limited':'could not finish reading';
    issues.add((box.email || cloudApps[app])+' — '+reason);
  };
  // Fetch independent lists two at a time. Apply cursors, deduplication and
  // errors in mailbox order, even if the second inbox responds first.
  const pending=state.boxes.filter(box=>!box.rows.length&&!box.done);
  const lists=await scoutUtilities.parallelReads(pending,async box=>{
    scoutCheckReading(request);
    const params=new URLSearchParams({q:term});
    if(unreadOnly)params.set('unread','1');
    if(box.connectionId)params.set('connection',box.connectionId);
    if(box.cursor)params.set('cursor',box.cursor);
    try{
      const data=await accountRequest(app,'list?'+params,undefined,AbortSignal.any([request.signal,AbortSignal.timeout(40000)]));
      return {box,data};
    }catch(error){scoutCheckReading(request);return {box,error};}
  },request.signal);
  scoutCheckReading(request);
  for(const {box,data,error} of lists){
    try{
      if(error)throw error;
      const {items,next}=data;
      if(!Array.isArray(items) || next && typeof next!=='string')throw Error('Incomplete mailbox page.');
      for(const item of items){
        if(!item?.id){issues.add('A message had no ID.');continue;}
        const ref=JSON.stringify([box.connectionId,item.id]);
        if(state.seen.has(ref) || unreadOnly && item.unread===false)continue;
        box.rows.push(item.id);
        state.seen.add(ref);
      }
      if(next && box.cursors.has(next))throw Error('Repeated mailbox page.');
      if(next)box.cursors.add(next);
      box.cursor=next;box.done=!next;
    }catch(error){
      problem(box,error);
      box.done=true;
    }
  }
  while(selected.length<5){
    const box=state.boxes.shift();
    state.boxes.push(box);
    if(box.rows.length)selected.push({box,remote:box.rows.shift()});
    else if(!state.boxes.some(b=>b.rows.length))break;
  }
  request.submission?.voice?.mailEvent?.({type:'search',provider:app,term,unreadOnly,page});
  const matches=await Promise.all(selected.map(async({box,remote})=>{
    const params=new URLSearchParams({id:remote});
    if(box.connectionId)params.set('connection',box.connectionId);
    let mail;
    try{
      mail=await accountRequest(app,'message?'+params,undefined,AbortSignal.any([request.signal,AbortSignal.timeout(35000)]));
      if(mail.subject==null && mail.body==null && mail.preview==null)throw Error('Incomplete message.');
    }catch(error){
      problem(box,error);
      if([401,403,429].includes(error.status)){box.done=true;box.rows.length=0;}
      return;
    }
    if(unreadOnly && mail.unread===false)return;
    const id=crypto.randomUUID();
    request.mailItems.set(id,{provider:app,id:remote,connectionId:box.connectionId,subject:mail.subject,from:mail.from});
    const text=plainMail(mail) || mail.preview || '';
    return {id,account:box.email,subject:mail.subject?.slice(0,500),from:mail.from?.slice(0,400),date:mail.date,unread:mail.unread,
      body:text.slice(0,1800),truncated:text.length>1800 || !mail.body};
  }));
  scoutCheckReading(request);
  state.page++;
  const more=state.boxes.some(b=>b.rows.length||!b.done);
  state.finished=!more;
  const hits=matches.filter(Boolean).map(hit=>request.mailItems.get(hit.id));
  if(hits.length)request.submission?.voice?.mailEvent?.({type:'hits',hits});
  return {matches:matches.filter(Boolean),next:more?state.page:null,more,issues:[...issues]};
}


async function scoutTestSnippet(file,{entry,tests},signal){
  if(file.type!=='Snippet'||typeof file.content!=='string'||file.content.length>64000)
    throw Error('Choose a saved JavaScript snippet of up to 64,000 characters.');
  if(typeof entry!=='string'||!/^[A-Za-z_$][\w$]{0,79}$/.test(entry)||!Array.isArray(tests)||!tests.length||tests.length>12)
    throw Error('Specify a JavaScript function name and 1–12 tests.');
  const cases=tests.map(({args,expected})=>{
    if(typeof args!=='string'||typeof expected!=='string'||args.length>16000||expected.length>4000)
      throw Error('Use small JSON inputs and expected results.');
    const input=JSON.parse(args),result=JSON.parse(expected);
    if(!Array.isArray(input))throw Error('Use a JSON array of arguments.');
    return {args:input,expected:result};
  });
  signal.throwIfAborted();
  const worker=new Worker('/vendor/scout/worker.js');
  try{
    return await new Promise((resolve,reject)=>{
      const stop=()=>finish(null,'Tests cancelled or exceeded the time limit.');
      const timer=setTimeout(stop,5000);
      const finish=(value,error)=>{
        clearTimeout(timer);signal.removeEventListener('abort',stop);
        if(error)reject(Error(error));else resolve(value);
      };
      signal.addEventListener('abort',stop,{once:true});
      worker.onmessage=({data})=>finish(data,data.error);
      worker.onerror=()=>finish(null,'The isolated test worker could not run.');
      worker.postMessage({source:file.content,entry,cases});
    });
  }finally{worker.terminate();}
}

// Check explicit completion claims against this turn's receipts. A plan,
// a draft preview and a conversation lookup are not delivery confirmations.
function scoutMissingReceipt(question,text,request){
  const response=text.replace(/^\x60{3}[^]*?^\x60{3}[ \t]*$/gm,'')
    .replace(/[*_\x60#]/g,'').replace(/^[\s>•✅-]+/gm,'').trim();
  const send=/^(?:(?:please|then|also|and|now|can you|could you|would you)\s+)*(?:send|forward|message|email|share|dm|text)\b|(?:,|\band|\bthen)\s+(?:send|forward|email|message|share)\b/i;
  const claim=/(?:^|[.!?\n]\s*)(?:done[.!,: —-]+\s*)?(?:(?:i|we)(?:['’]ve| have)?\s+)?(?:(?:already|successfully|just)\s+)*(?:(?:sent|forwarded|delivered|emailed|messaged|shared)\b|(?:(?:the|your|that) )?(?:message|email|file|draft|it)(?:['’]s)? (?:(?:was|is|has been|been|successfully|now) )*(?:sent|delivered|shared|forwarded)\b)/i;
  if(request.inlineKind!=='draft' && (send.test(question.trim()) || /\b(?:i|we)(?:['’]ve| have)? (?:just )?(?:sent|emailed|messaged)\b/i.test(response)) &&
    (claim.test(response) || /^(?:done|all set|delivered|sent successfully)[.! ]*$/i.test(response)))
    return {name:'Missing delivery receipt',detail:'Use only confirmed delivery receipts. Never repeat a delivery.',
      error:'I couldn’t verify a send in this turn. Check the conversation or Sent folder before retrying.'};
  if(!request.agentReceipt && !request.background && !request.inlineKind &&
    /\b(?:follow[- ]?up|remind|monitor|keep an eye|check back|agent|automation|watch for)\b/i.test(question) &&
    /\b(?:i(?:['’]ve| have)? (?:set up|scheduled|enabled|created) (?:a |the |your )?(?:new )?(?:agent|automation|reminder|follow[- ]?up|monitor)|i(?:['’]ll| will) (?:keep an eye|monitor|check back|follow up|remind you|watch for))\b/i.test(response))
    return {name:'Missing schedule receipt',detail:'No follow-up or monitor was scheduled. Use create_agent for an explicit timed check or event, or ask for missing details.',
      error:'I couldn’t verify a saved follow-up. Check Bots before relying on it.'};
  if(!request.outputs?.length && !request.artifactId && !request.inlineKind &&
    (assistantArtifactType(question) || /^(?:please )?(?:save|export|download)\b/i.test(question)) &&
    /(?:^|[.!?\n]\s*)(?:done[.!,: —-]+\s*)?(?:i(?:['’]ve| have)? (?:just )?)?(?:(?:successfully )?(?:saved|created|exported)\b|(?:the |your )?(?:file|document|spreadsheet|chart|deck|note) (?:was |is |has been )?(?:created|saved|ready)\b)/i.test(response))
    return {name:'Missing file receipt',detail:'No new file was saved in this turn.',
      error:'I couldn’t verify a saved file for this request. No new file was confirmed.'};
}

async function assistantModelReply({model,artifactType,history,scope,sources,request,selection}) {
  const visible=(scope?.item && scope.mode==='page' ? [scope.item] : scope?.items || [])
    .filter(f=>!f.trash && !f.assistantChat);
  let question=history.at(-1).content;
  const ranking=scoutKnowledge.rank(visible,question,{contents:false});
  const ranked=ranking.map(row=>row.file);
  const fileTargets=new Map();
  const included=new Map();
  let manifestLength=0;
  // A chat can refer back to its own file links even after its current page changes.
  const lastReplyIds=scoutReplyFileIds(request.thread?.content?.at(-1));
  const receipts=(scope?.mode==='workspace' || (scope?.mode==='page' && !scope.parent)) && !selection
    ? [...lastReplyIds,...(request.thread?.content || []).slice(0,-1).filter(m=>m.role==='assistant' && !m.undone)
      .flatMap(m=>(m.links || []).filter(l=>!l.record).map(l=>l.id)).reverse()] : [];
  const editors=scoutEditors();
  const openIds=new Set(editors.map(({editor})=>editor.routeFile?.id));
  const records=new Map(files.filter(f=>!f.trash).map(f=>[f.id,f]));
  for (const f of [...sources.map(s=>s.file),!selection && scope?.item,...receipts.map(id=>records.get(id)).filter(f=>!f?.assistantChat),...ranked]) {
    if(!f || included.has(f.id))continue;
    const editor=editors.find(({editor})=>editor.routeFile?.id===f.id)?.editor;
    if(editor?.isNew() && !records.has(f.id))records.set(f.id,editor.readFile());
    if(!records.has(f.id))continue;
    const row={id:f.id,type:f.type,name:f.name,current:scope?.item?.id===f.id,open:openIds.has(f.id)};
    manifestLength+=JSON.stringify(row).length+1;
    if(manifestLength>12000)break;
    included.set(f.id,row);
    if(scoutEditableFile(records.get(f.id)))fileTargets.set(f.id,records.get(f.id));
  }
  let allowActions=assistantActionsEnabled() && !request.inlineKind;
  const savedInstructions = savedAssistantInstructions();
  let {reasoningEffort}=request;
  const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  let clockZones;
  let webResearch='';
  // Search annotations carry offsets into their own answer. Keep those only
  // for verbatim final text. Earlier sources belong at the end of the reply.
  const rememberSources=(reply,final=false)=>{
    if(!reply.webCitations?.length)return;
    scoutTimeline.cite(request,reply.webCitations);
    const current=final?reply.webCitations:reply.webCitations.map(({url,title})=>({url,title}));
    const seen=new Set(current.map(cite=>cite.url));
    request.webCitations=[...current,...(request.webCitations || []).filter(cite=>!seen.has(cite.url))].slice(0,40);
    if(final)reply.webCitations=request.webCitations;
  };
  let hasReviewMaterial=false,confirmedCondition;
  const automatic=!selection && scope?.mode==='workspace' && !request.thread.agentRun;
  // Both read capabilities only. Check scope again before using either result.
  const [appSources,dataConnections]=await Promise.all([
    request.attachmentOnly?new Map():scoutDiscoverApps(sources,request,automatic),
    automatic&&!chatAgent(request.thread.id)?scoutReadSources(request,scoutRequestedData(request.prompt,sources)):[]
  ]);
  scoutCheckReading(request);
  const callSources=new Set();
  const searches=new Map(),mailReviews=[];
  let briefing=false;
  const memories=selection?[]:scoutRecall(request.project,history.at(-1).content,chatAgent(request.thread.id)?.id);
  // Keep successful receipts separate from the rolling window of raw tool data.
  const steps=[],completed=[],applied=new Set(),lookups=new Set(),evidence=new Set();
  const calculations=new Map();
  let finishCalculations=false;
  const scopedFiles=()=>{
    const current=new Map(files.filter(f=>!f.trash&&!f.assistantChat).map(f=>[f.id,f]));
    const root=scope?.readRoot && current.get(scope.readRoot);
    if(scope?.readRoot&&!root)throw Error('The selected folder is no longer available.');
    const allowed=root && new Set(fileTree(root).map(f=>f.id));
    return [...(root?[root]:[]),...visible.map(f=>current.get(f.id)).filter(f=>f&&(!allowed||allowed.has(f.id)))];
  };
  // A Mail or Messages attachment may come from this chat, a listed workspace file,
  // or an output created earlier in this run. Recheck the scope before upload.
  const messageFiles=()=>{
    const ids=new Set([...receipts,...sources.filter(s=>s.key && s.file).map(s=>s.file.id),...(request.outputs||[]).map(row=>row.id)]);
    for(const file of scopedFiles())if(included.has(file.id))ids.add(file.id);
    const uploads=sources.filter(s=>s.original).map(s=>({id:s.key,name:s.name,type:s.fileType,original:s.original}));
    return [...uploads,...(request.chatCharts || []),...files.filter(file=>!file.trash && ids.has(file.id))];
  };
  let reviewImage,plan=request.checkpoint?.plan;
  if(request.checkpoint){
    for(const row of request.outputs){
      included.set(row.id,row);
      const f=scoutStoredFile(row.id);
      if(scoutEditableFile(f))fileTargets.set(row.id,f);
      completed.push({action:'Reopened saved output',summary:JSON.stringify(row)});
    }
  }
  const adaptEffort=()=>{
    if($('settings-model').value===':auto' || workspacePreference('assistantEffortAuto')==='true')reasoningEffort=scoutUtilities.automaticEffort(reasoningLevelsByModel[model.replace(/^personal:/,'')]);
  };
  const milestone=text=>{
    const list=request.milestones??=[];
    if(list.length<12 && text!==list.at(-1))list.push(text);
    const last=request.timeline?.steps.at(-1);
    if(request.run)scoutTimeline.finish(request,text);
    else if(last?.label!==text||!last.status){
      if(!last||last.status)scoutTimeline.start(request,text);
      scoutTimeline.finish(request,text);
    }
  };
  const recordStep=(action,value,saved=false)=>{
    request.submission?.voice?.live?.step(action,value);
    if(request.run && action!=='Plan' && action!=='Unverified plan' && !value?.error)request.run.evidence=true;
    if(action==='Completed workspace actions')milestone('Saved workspace changes');
    if(action==='Completed edit')milestone('Saved the edit');
    if(action==='Mailbox page')milestone('Checked mail');
    if(request.submission?.voice){
      if(action?.source==='messages')milestone('Checked Messages');
      if(action?.source==='usage')milestone('Checked account usage');
      if(['calendar','google','microsoft'].includes(action?.source))milestone('Checked calendar');
      if(action?.source==='meeting_materials')milestone('Reviewed meeting materials');
    }
    const result=JSON.stringify(value);
    if(saved || (typeof action==='string' && action.startsWith('Completed '))){
      completed.push({action:typeof action==='string'?action:action.operation,summary:result.slice(0,450)});
      if(completed.length>12)completed.shift();
    }
    steps.push({action,result:result.length>12000?result.slice(0,12000)+' [truncated]':result});
    while(steps.length>1 && JSON.stringify(steps).length>27000)steps.shift();
  };
  // Only reuse text inside this invocation. A steer, different budget or
  // changed source must invalidate the excerpt before the next tool round.
  const excerpts=new WeakMap();
  function excerpt(source,max){
    const text=source.text||'';
    const saved=excerpts.get(source);
    if(saved&&saved.text===text&&saved.question===question&&saved.max===max)return saved.value;
    const value=scoutKnowledge.excerpt(text,question,max);
    excerpts.set(source,{text,question,max,value});
    return value;
  }
  const relevant=new Set(ranking.filter(row=>row.score>0).map(row=>row.file.id));
  function workspaceContext(usedSources){
    const standalone=history.length===1&&!steps.length&&!steerCount&&!sources.length&&!selection&&!receipts.length&&
      !request.run&&!request.checkpoint&&!savedInstructions&&!memories.length&&!completed.length&&!plan;
    const focused=standalone&&(scoutUtilities.literalTransform(question)||
      /^(?:what is|solve|evaluate|simplify|calculate|factor|differentiate|integrate)\s+(?=[^?]*\d)[\dxyz+\-*/×÷^=().,%? $]+$/i.test(question));
    const files=[...included.values()].filter(f=>!focused||f.open||f.current||relevant.has(f.id));
    const context={page:scope && {name:(scope.pageLabel || scope.label).slice(0,300),...(scope.pageSnapshot?{availableCharacters:scope.pageSnapshot.length}:{}),text:excerpt(scope,14000)},files,
      ...(request.chatCharts?.length?{lastReplyCharts:request.chatCharts.slice(0,8).map(({id,name})=>({id,name}))}:{}),
      ...(lastReplyIds.length && lastReplyIds.length<=8 && lastReplyIds.every(id=>included.has(id))?{lastReplyFileIds:lastReplyIds}:{}),
      ...(completed.length?{completed}:{}),
      ...(selection ? {selection:selection.kind==='text'?{text:selection.text}:{rows:selection.rows}} : {}),
      localDate:calendarTime(new Date(),true),attachments:[],steps,mailboxes:[...request.mailProviders],
      calendars:request.calendars,discoveryFailed:request.discoveryFailed || request.dataDiscoveryFailed,
      access:{scope:scope?.mode || 'off',connectedApps:[...appSources.keys()],
        ...(scope?.items?{fileCount:scoutWorkspaceCount(visible)}:{})},
      ...(mailReviews.length?{mailReviews}:{}),
      ...(memories.length?{memories}:{}),...(plan?{plan}:{}),
      ...(assistantAgentRuns.get(request.thread?.id)?.extra?{agentSources:assistantAgentRuns.get(request.thread.id).extra.slice(0,14000)}:{}),
      ...(savedInstructions ? {savedInstructions} : {})};
    if(scope?.liveOverdue)context.taskTotals=scoutCallTaskTotals(scope,context.localDate);
    while(context.page?.text && JSON.stringify(context).length>60000)context.page.text=context.page.text.slice(0,Math.floor(context.page.text.length*.8));
    // Preserve room for every source, even after a long chain of tool calls.
    while(context.files.length>1 && JSON.stringify(context).length>51000)context.files.pop();
    if(mailReviews.length){
      context.steps=steps.slice();
      while(context.steps.length>1 && JSON.stringify(context).length>59000)context.steps.shift();
    }
    const textSources=sources.filter(source=>source.text);
    let left=textSources.length;
    for(const source of sources){
      if(!source.text){if(source.image)usedSources.push(source);continue;}
      const budget=Math.max(0,64000-JSON.stringify(context).length);
      const max=Math.max(0,Math.min(12000,Math.floor(budget/left--)-source.name.length-100));
      const text=excerpt(source,max);
      const item={name:source.name,text,...(source.file?{id:source.file.id}:{})};
      while(item.text && JSON.stringify({...context,attachments:[...context.attachments,item]}).length>65000)item.text=item.text.slice(0,Math.floor(item.text.length*.8));
      if(item.text)context.attachments.push(item);
      if(item.text || source.image)usedSources.push(source);
    }
    return context;
  }
  async function query(allowRead,webQuery,signal=request.signal,digest){
    // Public searches and inbox summaries never receive the workspace.
    // Don't rescan large attachments for each of these requests.
    const usedSources=[];
    const context=webQuery||digest||briefing?null:workspaceContext(usedSources);
    // Tool follow-ups reuse the prepared attachments. Only announce the
    // initial read. New attachments are reported by assistantSources.
    const activity=(digest?'Summarizing email batches':briefing?'Preparing your inbox briefing':webQuery?'Searching the web':clockZones?'Checking the time':'') ||
      (!steps.length && assistantSourceActivity(usedSources)) ||
      (selection ? 'Reviewing the selection' : '');
    const views=usedSources.length&&activity===assistantSourceActivity(usedSources)?
      scoutAttachmentViews.viewRefs(request,usedSources):undefined;
    const thinking=!activity && !plan?.remaining.length;
    const immediate=request.run || (thinking && !request.submission?.voice);
    setAssistantProgress(request,activity || (immediate?'Thinking':''),{query:webQuery,views});
    const customAgent=!webQuery && !selection && !artifactType && request.thread?.id?chatAgent(request.thread.id):null;
    const pages=!webQuery && !selection && !digest && !briefing?
      [...(request.webCitations || []),...(assistantConversation(request.thread.id)?.content || []).slice(-20)
        .flatMap(message=>Array.isArray(message.webCitations)?message.webCitations:[]).reverse()]
        .map(cite=>cite?.url).filter(url=>typeof url==='string' && url.length<1000).slice(0,20):[];
    const readWeb=!request.attachmentOnly && (customAgent || (!webQuery && !selection && !digest && !briefing &&
      (dataConnections.length || pages.length || history.some(m=>m.role==='user' && /https?:\/\/|\bwww\.|(?<![@.\w-])(?:[\w-]+\.)+[a-z]{2,24}(?:\/|\b)/i.test(m.content)))));
    // Each attempt has its own deadline. A slow provider must not abort
    // the conversation or consume the next attempt's entire time budget.
    const budget=reasoningEffort || readWeb ? 95000 : 45000;
    const voiceTimer=thinking && request.submission?.voice ? setTimeout(()=>setAssistantProgress(request,'Thinking'),220) : null;
    try {
      const payload=digest || briefing?{
        model,timeZone,mailDigest:Boolean(digest),mailBrief:briefing,messages:[{role:'user',content:question}],
        context:JSON.stringify(digest || {mailReviews,localDate:calendarTime(new Date(),true),savedInstructions})
      }:
        {timeZone,clockFollowup:true,clockZones,webQuery,webResearch:webResearch || undefined,...(webQuery ?
        {model,messages:[{role:'user',content:webQuery}],context:''} :
        {model,reasoningEffort,artifactType,inlineKind:request.inlineKind,steerCount:steerCount || undefined,suiteAgent:!selection,pageRead:!selection && !!scope?.pageSnapshot,accountRead:automatic,businessRead:!selection && scope?.mode==='workspace',workspaceSearch:!selection && Boolean(visible.length||included.size),allowActions,allowRead,allowFileEdit:!selection && fileTargets.size>0,selectionKind:selection?.kind,messages:[...history],context:JSON.stringify(context),connectedApps:[...appSources.keys()],
          ...(readWeb?{agentTools:{apps:(customAgent?(Array.isArray(customAgent.apps)?customAgent.apps:[]):dataConnections).map(app=>app?.id).filter(Boolean),pages}}:{}),images:[reviewImage,...sources.map(source=>source.image)].filter(Boolean)})};
      if(request.attachmentOnly)Object.assign(payload,{
        attachmentOnly:true,allowActions:false,allowRead:false,allowFileEdit:false,workspaceSearch:false
      });
      if(payload.suiteAgent){
        if(finishCalculations)payload.finishCalculations=true;
        else{
          payload.batchCalculations=true;
          if(payload.workspaceSearch)payload.parallelChecks=true;
        }
      }
      if(request.submission?.voice)payload.voiceCall=true;
      if(request.automaticEffort&&!selection&&!digest&&!briefing&&!webQuery&&!readWeb&&!request.run&&
         !artifactType&&!request.inlineKind&&!webResearch&&!steps.length&&!sources.length&&!steerCount&&
         !savedInstructions&&!memories.length&&!context.page?.text&&!context.files.length&&history.length===1)
        payload.automaticEffort=true;
      // Web search receives only its public query and a fixed format hint,
      // never the private conversation or workspace context.
      if(request.submission?.voice?.live && !selection && !artifactType && !digest)
        payload.callFormat=request.submission.voice.live.visual?'visual':scoutInline.callFormat(question);
      // A speaker can describe a new activity without naming a UI or
      // using a particular language. Allow an optional read-only plan when
      // the local router has no specialized result format.
      if(request.submission?.voice?.live && !payload.callFormat && !artifactType && !selection &&
          !digest && !briefing && !webQuery && !request.inlineKind && !scoutLiveWorkflows.noScreens(question))
        payload.optionalViews=request.optionalViews=true;
      if(!digest && !selection && !webQuery && !readWeb && !(payload.voiceCall && scoutInline.needsMarketSources(question)) &&
         !(payload.callFormat==='visual' && (scoutVisuals.publicResearch(question) || /\b(?:live|current|today|latest|real[ -]?time|search the web|online|sources?|citations?|returns?|historical)\b/i.test(question))) &&
         (briefing || !allowActions &&
          !artifactType && (!request.inlineKind || request.inlineKind==='answer')))payload.previewText=true;
      if(allowActions&&!request.run&&!readWeb&&!artifactType&&!selection&&
         !digest&&!briefing&&!webQuery&&!webResearch&&!steps.length&&!sources.length&&!request.inlineKind&&
         !payload.callFormat&&!payload.optionalViews&&!(payload.voiceCall&&scoutInline.needsMarketSources(question))){
        payload.previewFinalText=true;
        // The ordinary transcript path paints captions only. Visual leads
        // and optional views retain their own complete-message policy.
        if(payload.voiceCall)payload.captionPreview=true;
      }
      payload.runMetrics=true;
      payload.liveActivity=true;
      let body=JSON.stringify(payload);
      let bytes=new Blob([body]).size;
      const originalCount=payload.messages.length;
      while(bytes>512000 && payload.messages.length>1+(payload.steerCount || 0)){
        bytes-=new Blob([JSON.stringify(payload.messages.shift())]).size+1;
      }
      if(bytes>512000)throw Error('The current request and its sources are too large. Split the request or remove an attachment.');
      // Retry only the model inference, never a tool, file write, or whole turn.
      if(payload.messages.length!==originalCount)body=JSON.stringify(payload);
      let response,result;
      for(let attempt=0;attempt<2;attempt++){
        if(request.pauseGate)await scoutRuns.checkpoint(request);
        signal.throwIfAborted();
        scoutCheckReading(request);
        if(attempt)request.agentRetries=(request.agentRetries || 0)+1;
        response=undefined;
        const deadline=new AbortController();
        const timeout=setTimeout(()=>deadline.abort(new DOMException('The model request timed out.','TimeoutError')),
          webQuery?(attempt?50000:100000):budget);
        const attemptSignal=AbortSignal.any([signal,deadline.signal]);
        try{
          response=await fetch(scoutEndpoint(),{method:'POST',headers:{'Content-Type':'application/json'},
            body:webQuery&&attempt?JSON.stringify({...payload,webRecovery:true}):body,signal:attemptSignal});
          if(response.status===401)throw Error('Sign in to Briq again to continue this chat.');
          if(response.headers.get('content-type')?.includes('application/x-ndjson')){
            result=await scoutStreamResult(response,request,attemptSignal);
            break;
          }
          if(attempt || ![408,502,503,504].includes(response.status)){
            result=await response.json().catch(()=>{
              attemptSignal.throwIfAborted();
              throw Error('Scout couldn’t read the server response. Please retry.');
            });
            break;
          }
          if(response.status===502){
            const problem=await response.clone().json().catch(()=>null);
            // The server has already checked and tried to correct the answer.
            // Replaying the same request can repeat both inference passes.
            if(problem?.rejectedTool || problem?.incomplete || problem?.verificationFailed || problem?.retryable===false){
              await response.body?.cancel();
              result=problem;
              break;
            }
          }
          const busy=response.status===503 && (await response.clone().json().catch(()=>null))?.modelBusy;
          if(busy && rounds===1 && !steps.length && !webQuery && request.fallbackModel &&
            $('settings-model').value===':auto' && [...$('settings-model').options].some(o=>!o.disabled&&o.value===request.fallbackModel)){
            scoutBusyUntil.set(model,Date.now()+60000);
            model=payload.model=request.model=request.fallbackModel;
            request.fallbackModel=undefined;
            body=JSON.stringify(payload);
          }
          await response.body?.cancel();
        }catch(error){
          signal.throwIfAborted();
          if(deadline.signal.aborted)error=Object.assign(Error('The model request timed out.'),{status:504});
          // A streaming error can arrive after headers with status 200.
          // Repeat only a read-only web lookup, never a tool or a write.
          const disconnected=error instanceof TypeError && (!response || webQuery);
          const retrySearch=webQuery && [408,502,503,504].includes(error.status);
          if(attempt || !(disconnected || retrySearch))throw error;
        }finally{
          clearTimeout(timeout);
        }
        setAssistantProgress(request,webQuery?'Checking sources':'Reconnecting');
        await new Promise(resolve=>setTimeout(resolve,450));
        signal.throwIfAborted();
      }
      signal.throwIfAborted();
      scoutCheckReading(request);
      if(response.ok && !webQuery && activity){
        scoutTimeline.finish(request,activity.replace(/^Reading /,'Read ').replace(/^Using /,'Used ')
          .replace(/^Checking /,'Checked ').replace(/^Reviewing /,'Reviewed ').replace(/^Summarizing /,'Summarized ')
          .replace(/^Preparing /,'Prepared '));
      }
      if(result?.runUsage){
        const {handlerMs,providerMs}=result.runUsage;
        if(Number.isSafeInteger(handlerMs) && handlerMs>=0 && Number.isSafeInteger(providerMs) && providerMs>=0){
          request.handlerMs=(request.handlerMs || 0)+handlerMs;
          request.providerMs=(request.providerMs || 0)+providerMs;
        }
        const totals=request.agentUsage ??= {requests:0,measured:0,tokens:0,input:0,cached:0,output:0};
        for(const key of Object.keys(totals)){
          const count=result.runUsage[key];
          if(Number.isSafeInteger(count) && count>=0)totals[key]+=count;
        }
        delete result.runUsage;
      }
      if(response.status===502 && result.rejectedTool && !selection && !webQuery)return result;
      if(!response.ok && result?.retryable===false)throw Error(result.error || 'The provider rejected this request.');
      if(!response.ok)throw Object.assign(Error(result.error || 'The model request failed.'),{status:response.status});
      if(digest || briefing){
        if(typeof result.text!=='string' || !result.text.trim())throw Error('Scout could not prepare the email summary. Please retry.');
        return {text:result.text};
      }
      if((result.actions || result.draft) && !allowActions && !artifactType)throw Error('Ask Scout directly to make this change.');
      return result;
    }finally{
      clearTimeout(voiceTimer);
      setAssistantProgress(request,'');
    }
  }
  async function reviewMail(providers,term,unreadOnly){
    const review=await scoutMailReview(providers,term,unreadOnly,request,async data=>
      (await query(false,undefined,request.signal,data)).text);
    if(review.count>0)hasReviewMaterial=true;
    milestone('Checked '+review.count+' email'+(review.count===1?'':'s'));
    mailReviews.push(review);
    for(const app of providers)appSources.delete(app);
    return review;
  }
  const readIds=new Set(sources.filter(source=>source.file).map(source=>source.file.id));
  const id=request.thread.id;
  request.canAddImages=added=>[...sources,...added].filter(s=>s.image).length+Number(!!reviewImage)<=4;
  let result;
  let rounds=0,corrections=0,extensions=0,steerCount=0;
  const rejected=new Set();
  let hasDeliveryReceipt=false;
  for(let remaining=5;;){
    await scoutRuns.checkpoint(request);
    if(request.run?.revision){
      const revision='Use my edited steps for this task. Keep all other constraints and permissions in place.\n'+request.run.revision;
      history.push({role:'user',content:revision});
      if(history.length>80)history.shift();
      delete request.run.revision;
    }
    // Directions selected during setup or a tool step go into this same run,
    // in click order, before we ask the model what to do next.
    for(const entry of request.directions){
      request.signal.throwIfAborted();
      request.directions.delete(entry);
      if(!assistantQueues.get(id)?.includes(entry))continue;
      if(!acceptScoutDirection(request,entry)){
        if(assistantThreadId===id)renderAssistantQueue();
        continue;
      }
      removeScoutTurn(id,entry);
      await workspaceStorage.flushFiles?.();
      request.signal.throwIfAborted();
      steerCount++;
      briefing=false;
      question=entry.prompt || 'Use the new attachment as reference material for the current question.';
      request.prompt+='\n'+question;
      history.push({role:'user',content:question});
      if(history.length>80)history.shift();
      if(entry.attachments.size){
        const added=await assistantSources(question,null,[...entry.attachments.values()],request);
        request.signal.throwIfAborted();
        for(const source of added){
          const file=source.file;
          if(!file)continue;
          included.set(file.id,{id:file.id,type:file.type,name:file.name});
          if(scoutEditableFile(file))fileTargets.set(file.id,file);
          readIds.add(file.id);
        }
        sources.push(...added);
      }
      // A direction can change pending work, but the model still needs
      // the reviewed plan and its verified progress to apply that change.
      plan=request.run?.plan;
      if(request.run){
        request.run.evidence=false;
      }
      if(entry.prompt){
        request.attachmentOnly=false;
        request.inlineKind=selection?null:request.submission?.voice?.live?scoutInline.callIntent(question,request.submission.voice.live):scoutInline.intent(question);
        allowActions=assistantActionsEnabled() && !request.inlineKind;
        artifactType=request.inlineKind?null:assistantArtifactType(question);
      }
      scoutEndCheckpoint(request);
      request.autoApprove=request.autoApprove && entry.autoApprove && scoutAutoApproval();
    }
    if(!rounds && !steerCount && !mailReviews.length && !selection){
      const providers=scoutUnreadBrief(question,appSources,history);
      if(providers){
        if(!automatic && !request.mailProviders.size)
          return {text:'Mailbox access is limited in this chat. Attach a mail account or choose Entire workspace and current page in Settings → Chat.'};
        const issue=scoutMailboxIssue(providers,appSources,request);
        if(issue)return {text:issue};
        const review=await reviewMail(providers,'',true);
        if(request.directions.size)continue;
        if(!review.count)return {text:review.issues.length?'I couldn’t finish checking unread mail. '+review.issues.join('. '):
          'No unread emails in the checked inboxes ('+providers.map(p=>cloudApps[p]).join(', ')+').'};
        briefing=true;
      }
    }
    if(++rounds>14){
      if(request.autoApprove && scoutAutoApproval()){
        if(++extensions>1 && !(extensions===2 && request.checkpoint && completed.length && plan?.remaining.length))
          throw Error('Scout reached its step limit. Review saved progress before continuing.');
      }else await scoutApprove(request,'Scout has used 14 steps. Continue this assignment for up to 14 more steps?'+(plan?'\n'+plan.remaining.join('\n'):''),'Continue');
      rounds=1;remaining=5;
    }
    if(steps.length && request.scopeMode!==assistantReadingMode())throw Error('Your reading scope changed. Retry with the new scope.');
    const canRead=remaining>0 && [...included.keys()].some(id=>!readIds.has(id));
    request.awaitingReply=true;
    if(rounds===10||request.checkpoint&&rounds===1)adaptEffort();
    // Only interrupt inference. Keep the verified files, tool receipts and replay guards
    // from this run, and never interrupt a write or retry an external action.
    const inference=new AbortController();
    const signal=AbortSignal.any([inference.signal,request.signal]);
    request.steer=()=>inference.abort();
    try{
      result=await query(canRead,undefined,signal);
      await scoutWaitForVoice(request);
      signal.throwIfAborted();
      await scoutRuns.checkpoint(request);
      signal.throwIfAborted();
      request.awaitingReply=false;
      if(request.scopeMode!==assistantReadingMode())throw Error('Your reading scope changed. Retry with the new scope.');
      if(request.submission?.voice?.live && Array.isArray(result.callSources)){
        for(const name of result.callSources)if(typeof name==='string')callSources.add(scoutSourceText(name));
      }
      rememberSources(result,!!result.text);
      if(result.webQuery && !webResearch){
        const answer=await query(false,result.webQuery,signal);
        if(request.timeline?.steps.at(-1)?.label==='Reading web results'){
          scoutTimeline.finish(request,'Reviewed web results');
        }else scoutTimeline.finish(request,'Searched the web');
        scoutTimeline.cite(request,answer.webCitations);
        await scoutWaitForVoice(request);
        signal.throwIfAborted();
        await scoutRuns.checkpoint(request);
        signal.throwIfAborted();
        if(request.run)request.run.evidence=true;
        const final=!result.continueTask && !artifactType && !selection && !(allowActions && scoutInline.mixedOutput(question));
        rememberSources(answer,final);
        if(final)return answer;
        webResearch=answer.text+'\n'+answer.webCitations.map(cite=>cite.title+' '+cite.url).join('\n');
        continue;
      }
    }catch(error){
      if(!inference.signal.aborted && !await scoutRuns.recover(request,error))throw error;
      rounds--;
      continue;
    }finally{
      delete request.steer;
    }
    // Preserve prerequisites across steering. A list of accounts, search
    // metadata or a successful calculation cannot attest to someone’s reply.
    const condition=request.prompt.replace(/"[^"]*"|“[^”]*”/g,'');
    const step=result.agentStep;
    const mutation=result.actions || result.fileEdit || result.draft ||
      result.external && result.external.operation!=='read_cloud_file' ||
      ['move_deal','workspace_app'].includes(step?.name) ||
      step?.name==='use_briq_control' && step.args.operation!=='list' ||
      step?.name==='plugin_directory' && !['search','details'].includes(step.args.operation);
    const conditional=mutation && /\b(?:if|when|once|unless|only after|as soon as|after)\b[^.!?\n]{0,100}\b(?:repl(?:y|ies|ied)|respond(?:s|ed)?|confirm(?:s|ed|ation)?|approv(?:e|es|ed|al)|accept(?:s|ed)?)\b/i.test(condition);
    // Reading a document is evidence for review, never automatic consent.
    if(conditional && !hasReviewMaterial && !sources.some(s=>!s.plugin && s.text?.trim())){
      result={error:'I need to verify that condition before making changes.',rejectedTool:{
        name:'conditional_action',hint:'First check the relevant source and establish that the condition holds. For a future check use create_agent with explicit timing or a supported event. Otherwise ask for the missing evidence. No changes were made.'}};
    }
    // A malformed populated file can be corrected before *any* part of
    // the batch reaches an approval, calendar reservation or other write.
    for(const action of result.actions || []){
      if(action.action!=='write_file')continue;
      try{JSON.parse(action.text);}
      catch{
        result={error:'Scout could not prepare valid file content.',rejectedTool:{
          name:'run_workspace_actions',hint:'Encode the write_file text as valid JSON for '+action.fileType+'. Resubmit the entire unexecuted batch.'}};
        break;
      }
    }
    // A model can still paste the Markdown values into a message body.
    // Give it a chance to correct that before displaying a send approval.
    if(request.chatCharts?.length && ['send_message','send_email'].includes(result.external?.operation) &&
       !request.outputs?.length && /\b(?:this|that|these|those|the|both|my|last|above|actual|visual|inline) (?:charts?|plots?|graphs?)\b/i.test(question) &&
       !/\b(?:data|table|numbers?|values?|csv|text only|without|instead|summary|summari[sz]e|describe)\b/i.test(question) &&
       (!String(result.external.attachment || '').trim() || /^\s*\|?\s*:?-{2,}:?\s*\|\s*:?-{2,}/m.test(result.external.body || ''))){
      result={error:'Scout couldn’t prepare the visual attachment. Review the chart and try again.',rejectedTool:{
        name:'connected_action',hint:'Attach the requested PNG IDs from lastReplyCharts in attachment. Do not paste the table into the message. Keep only the requested note.'}};
    }
    if(result.rejectedTool){
      const {name,hint}=result.rejectedTool;
      const key=JSON.stringify([name,hint]);
      if(rejected.has(key) || rejected.size>=2)throw Error(result.error);
      rejected.add(key);
      adaptEffort();
      recordStep('Rejected tool arguments',{name,hint,executed:false});
      continue;
    }
    if(conditional && confirmedCondition!==request.prompt){
      // New folders and similar creations normally need no review. Never
      // let the mere presence of a source satisfy a user's prerequisite.
      await scoutApprove(request,'Has the condition in this request been met?\n\n'+request.prompt,'Confirm condition');
      scoutCheckRequest(request);
      confirmedCondition=request.prompt;
    }
    reviewImage=undefined;
    if(result.agentStep){
      const {name,args}=result.agentStep;
      if(selection)throw Error('Choose a wider reading scope first.');
      if(name==='read_current_page'){
        const snapshot=scope?.pageSnapshot,offset=args.offset,term=args.query;
        if(!snapshot || !['page','workspace'].includes(scope.mode) || !Number.isSafeInteger(offset) || offset<0 ||
          offset>snapshot.length || typeof term!=='string' || term.length>160)throw Error('Choose a passage from the current page.');
        const key=JSON.stringify([name,offset,term]);
        if(lookups.has(key))throw Error('That passage was already checked. Try another search term.');
        lookups.add(key);
        setAssistantProgress(request,'Reading the current page');
        const match=term.trim()?snapshot.toLowerCase().indexOf(term.trim().toLowerCase(),offset):offset;
        const start=Math.max(offset,match-500),end=Math.min(snapshot.length,start+6000);
        recordStep(args,{page:scope.pageLabel || scope.label,match:match>=0,
          text:match>=0?snapshot.slice(start,end):'',next:match>=0 && end<snapshot.length?end:null});
        scoutTimeline.finish(request,'Checked the current page');
        continue;
      }
      if(name==='inspect_account' && automatic){
        const key='account:'+args.source;
        const prompts={usage:'how much usage do i have left',files:'how many files do i have',connections:'list connected apps'};
        if(!Object.hasOwn(prompts,args.source) || lookups.has(key))throw Error('Scout could not complete that account lookup.');
        lookups.add(key);
        setAssistantProgress(request,'Checking account '+args.source);
        const answer=args.source==='connections'?
          {connected:scoutConnectionNames(appSources,request),discoveryFailed:request.discoveryFailed}:
          await scoutAccountAnswer(prompts[args.source],scope,request);
        scoutTimeline.finish(request,'Checked account '+args.source);
        recordStep(args,answer);
        continue;
      }
      if(name==='search_and_check'){
        if(finishCalculations||request.attachmentOnly||(!visible.length&&!included.size)||
           !Array.isArray(args.queries)||!args.queries.length||args.queries.length>3||
           !Array.isArray(args.checks)||!args.checks.length||args.checks.length>4)throw Error('Invalid independent checks.');
        const keys=args.queries.map(query=>JSON.stringify(['search_workspace',null,query,null,0,completed.length]));
        if(keys.some(key=>lookups.has(key)))throw Error('Scout stopped a repeated lookup. Try a more specific query.');
        setAssistantProgress(request,'Searching files and checking calculations');
        // One shared snapshot of authorized files. The arithmetic runs while
        // the index is loading. Commit evidence only after both parts succeed.
        const index=scoutSearchIndex(scopedFiles,request);
        const [matches,results]=await Promise.all([
          Promise.all(args.queries.map(q=>scoutWorkspaceSearch(scopedFiles,q,0,request,index))),
          Promise.resolve().then(()=>args.checks.map(check=>scoutKnowledge.calculate(check)))
        ]);
        scoutCheckReading(request);
        const current=new Map(scopedFiles().map(f=>[f.id,f]));
        for(const found of matches)for(const {id,name,type,updated} of found.items){
          const file=current.get(id);
          if(!file||file.updated!==updated)throw Error('The workspace changed. Please retry.');
          included.set(id,{id,name,type});
          if(scoutEditableFile(file))fileTargets.set(id,file);
        }
        keys.forEach(key=>lookups.add(key));
        matches.forEach((found,i)=>recordStep({query:args.queries[i],offset:0},found));
        results.forEach((value,i)=>{
          const check=args.checks[i];
          calculations.set(JSON.stringify([check.operation,check.values]),value);
          recordStep('Calculated from supplied values',value);
        });
        scoutTimeline.finish(request,'Searched workspace files and checked calculations');
        continue;
      }
      if(name==='inspect_business'||name==='search_workspace'||name==='read_workspace_passage'){
        const {offset,fileId}=args;
        const key=JSON.stringify([name,args.source,args.query,fileId,offset,completed.length]);
        if(lookups.has(key))throw Error('Scout stopped a repeated lookup. Try a more specific query.');
        lookups.add(key);
        if(name==='inspect_business'){
          setAssistantProgress(request,'Checking workspace records');
          const report=scoutBusinessRecords(args,scope);
          if(args.source==='deals')for(const item of report.items)(request.deals??=new Map()).set(item.id,item);
          scoutTimeline.finish(request,'Checked workspace records');
          recordStep(args,report);
        }else if(name==='search_workspace'){
          setAssistantProgress(request,'Searching '+(scope?.label||'files'));
          const found=await scoutWorkspaceSearch(scopedFiles,args.query,offset,request);
          if(!offset&&!selection&&!request.thread.agentRun&&!chatAgent(request.thread.id)&&
              /\bworkspace\b/i.test(request.prompt)){
            const related=scoutWorkspaceTitles(args.query,scope);
            if(related.length)found.relatedTitles=related;
          }
          scoutCallPreview(request,'Workspace search',found.items.map(({name,type,excerpt})=>({name,text:[type,excerpt].filter(Boolean).join(' · ')})),
            found.next!=null?'More results available.':undefined,true);
          milestone('Searched workspace files');
          for(const {id,name,type} of found.items){
            const file=scoutStoredFile(id);
            if(!file)continue;
            included.set(id,{id,name,type});
            if(scoutEditableFile(file))fileTargets.set(id,file);
          }
          recordStep(args,found);
        }else{
          if(!Number.isSafeInteger(offset)||offset<0||!included.has(fileId))throw Error('Choose a listed file and a valid passage.');
          const authorized=()=>scopedFiles().some(f=>f.id===fileId)||sources.some(s=>s.key&&s.file?.id===fileId)||request.outputs?.some(f=>f.id===fileId);
          const file=scoutStoredFile(fileId);
          if(!file||!authorized())throw Error('That file is outside the selected context.');
          const [source]=await assistantSources('',null,[{name:file.name,file}],request);
          request.signal.throwIfAborted();
          if(!authorized() || scoutStoredFile(fileId)?.updated!==file.updated)throw Error('The file changed during the lookup.');
          const text=source.text||'',end=offset+8000;
          if(offset<text.length){
            evidence.add(fileId);
            if(text.slice(offset,end).trim())hasReviewMaterial=true;
          }
          request.submission?.voice?.live?.saved?.(file);
          recordStep(args,{id:fileId,name:file.name,offset,text:text.slice(offset,end),next:text.length>end?end:null});
        }
      }else if(name==='test_snippet'){
        const {fileId}=args;
        const authorized=()=>scopedFiles().some(f=>f.id===fileId)||sources.some(s=>s.key&&s.file?.id===fileId)||request.outputs?.some(f=>f.id===fileId);
        const file=scoutStoredFile(fileId);
        if(!file||!included.has(fileId)||!authorized())throw Error('Choose a snippet within the current scope.');
        setAssistantProgress(request,'Testing '+file.name);
        const report=await scoutTestSnippet(file,args,request.signal);
        if(!authorized()||scoutStoredFile(fileId)?.updated!==file.updated)throw Error('The snippet changed during verification.');
        scoutTimeline.finish(request,'Tested '+file.name+' · '+report.passed+' of '+report.total+' passed',report.passed!==report.total);
        if(report.passed!==report.total)adaptEffort();
        recordStep(args,report);
        evidence.add(fileId);
      }else if(name==='create_agent'&&allowActions){
        scoutEndCheckpoint(request);
        const saved=await agentTools.createReviewedAgent(request,scope,args);
        recordStep('Completed agent creation',saved);
        if(!saved.confirmed)return {text:'“'+saved.name+'” is saved in Bots. I couldn’t confirm the background schedule. Check Bots before relying on it.'};
      }else if(name==='move_deal'&&allowActions){
        scoutEndCheckpoint(request);
        recordStep('Completed CRM stage change',await scoutMoveDeal(args,request));
      }else if(name==='check_calculation'||name==='check_calculations'){
        // Only pure arithmetic shares a cache. Keep dependent steps and all
        // actions sequential, including after a steer.
        const checks=name==='check_calculation'?[args]:args.checks;
        if(!Array.isArray(checks)||!checks.length||checks.length>4)throw Error('Invalid calculation list.');
        const keys=checks.map(c=>JSON.stringify([c.operation,c.values]));
        const repeated=keys.every(key=>calculations.has(key));
        if(repeated&&finishCalculations)return {text:'I couldn’t verify every part of this question. Please retry the unfinished calculation.'};
        if(!repeated)setAssistantProgress(request,'Checking the calculation');
        const results=checks.map((check,i)=>{
          if(!calculations.has(keys[i]))calculations.set(keys[i],scoutKnowledge.calculate(check));
          return calculations.get(keys[i]);
        });
        if(repeated)finishCalculations=true;
        else scoutTimeline.finish(request,'Checked the calculation');
        for(const result of results)recordStep(repeated?'Reuse this verified calculation and finish every part of the answer':'Calculated from supplied numbers',result);
      }else if(name==='work_plan'){
        if(!Array.isArray(args.remaining) || args.remaining.length>20 || !args.remaining.every(v=>typeof v==='string' && v.length<200) || typeof args.check!=='string')
          throw Error('Invalid work plan.');
        plan={remaining:args.remaining.map(text=>text.trim()).filter(Boolean),check:args.check.slice(0,300)};
        scoutRuns.update(request,args,plan);
        // Record the steps the user actually accepted, including edits.
        if(request.run?.review)await scoutRuns.checkpoint(request);
        recordStep('Plan',plan);
      }else if(name==='review_page'){
        const file=included.has(args.fileId) && scoutStoredFile(args.fileId);
        if(!file || scope?.readRoot && !sources.some(s=>s.key && s.file?.id===file.id) &&
            !request.outputs?.some(f=>f.id===file.id) && !fileTree(scoutStoredFile(scope.readRoot)).some(f=>f.id===file.id))
          throw Error('Choose a saved file in the current reading scope.');
        setAssistantProgress(request,'Reviewing page '+args.page+' of '+file.name);
        const preview=await scoutRenderPage(file,args.page,request.signal);
        if(scoutStoredFile(file.id)?.updated!==file.updated)throw Error('This file changed during the review.');
        scoutAttachmentViews.rememberRead(request,{file,name:file.name+' · Page '+args.page,image:preview.image});
        scoutTimeline.finish(request,'Reviewed page '+args.page+' of '+file.name);
        reviewImage=preview.image;
        recordStep('Rendered page (first attached image)',preview.info);
      }else if(name==='plugin_directory' && allowActions){
        if(!['search','details'].includes(args.operation))scoutEndCheckpoint(request);
        setAssistantProgress(request,'Checking plugins');
        const result=await scoutPluginDirectory(args,request);
        scoutTimeline.finish(request,'Checked plugins',!!result?.error);
        recordStep(args,result);
      }else if(name==='workspace_app' && allowActions){
        const key=JSON.stringify([args.operation,args.name,args.inputs,args.notes]);
        if(applied.has(key))throw Error('Stopped before repeating an app action.');
        applied.add(key);
        scoutEndCheckpoint(request);
        setAssistantProgress(request,'Working in the connected app');
        const result=await scoutAppAction(args,request,scope);
        scoutTimeline.finish(request,'Connected app action',!!result?.error);
        recordStep(args,result,true);
      }else if(name==='use_briq_control' && allowActions){
        if(args.operation!=='list')scoutEndCheckpoint(request);
        recordStep(args,await scoutControl(args,request,scope));
      }else throw Error('Unavailable Scout step.');
      continue;
    }
    if(result.inspect){
      const name=({calendar:'calendar',google:'calendar',microsoft:'calendar',messages:'messages',
        meeting_materials:'meeting materials',usage:'account usage'})[result.inspect.source]||'workspace';
      setAssistantProgress(request,'Checking '+name);
      const value=await scoutInspect(result.inspect,request,scope);
      // Use the actual inspection result for both the timeline and its
      // milestone. No event titles or message contents go into the label.
      let label='Checked '+name;
      if(!request.submission?.voice&&!value?.error){
        if(name==='calendar'&&Array.isArray(value))
          label=value.length?'Reviewed '+value.length+(value.length===1?' event':' events'):'Found no events';
        if(name==='messages'&&Array.isArray(value)&&value.length&&value.every(row=>typeof row?.message==='string'))
          label='Reviewed '+value.length+(value.length===1?' message':' messages');
        if(name==='meeting materials')label='Reviewed meeting materials';
      }
      scoutTimeline.finish(request,label,!!value?.error);
      if(!request.submission?.voice&&!value?.error&&name!=='workspace')milestone(label);
      if(result.inspect.source==='messages' && Array.isArray(value) && value.some(row=>row.message?.trim?.()))hasReviewMaterial=true;
      if(result.inspect.source==='meeting_materials' && (value.transcript?.length || value.notes?.some(n=>n?.trim?.())))hasReviewMaterial=true;
      recordStep(result.inspect,value);
      continue;
    }
    if(result.external?.operation==='read_cloud_file' && !selection){
      const key='read_cloud_file:'+result.external.id;
      if(lookups.has(key))throw Error('This file was already read in this turn.');
      lookups.add(key);
      setAssistantProgress(request,'Reading a connected file');
      const {previewBook,...document}=await scoutFileConnector(result.external,request);
      scoutTimeline.finish(request,'Read '+document.name);
      scoutCheckReading(request);
      const handle=request.cloudFiles.get(result.external.id);
      if(!pluginAccounts[handle.app]?.connected || pluginAccounts[handle.app].email!==handle.account)
        throw Error('The account changed. Please search again.');
      scoutAttachmentViews.rememberRead(request,{handle,name:document.name+' · Excerpt',text:document.text});
      const live=request.submission?.voice?.live;
      if(live?.step && !request.thread?.agentRun){
        const title=document.name;
        const items=[{name:appSources.get(handle.app)?.name,text:document.text}];
        const note=document.truncated || driveService(handle.app)?'Read-only excerpt':'Read-only preview';
        live.step('preview',{title,items,note,previewBook});
      }
      if(document.text?.trim())hasReviewMaterial=true;
      recordStep('read_cloud_file',document);
      continue;
    }
    if(result.external || result.actions || result.fileEdit || result.draft){
      if(!allowActions || selection)throw Error('Workspace actions are disabled.');
      if(request.checkpoint)scoutCheckOutputs(request.checkpoint,scope,request);
    }
    if(result.external || result.fileEdit){
      const [key]=await scoutActionKeys([result.external || result.fileEdit]);
      if(applied.has(key))throw Error('Stopped before repeating an action.');
      applied.add(key);
    }
    if(result.external||result.fileEdit)scoutEndCheckpoint(request);
    if(result.external){
      if(['import_cloud_file','create_onenote'].includes(result.external.operation)){
        const {file,...summary}=await scoutFileConnector(result.external,request);
        request.committing=false;
        if(file){
          const row={id:file.id,name:file.name,type:file.type};
          included.set(file.id,row);summary.file=row;
          if(scoutEditableFile(file))fileTargets.set(file.id,file);
          (request.outputs ||= []).push(row);
        }
        if(summary.message)request.applied=true;
        if(!file && summary.message)scoutCallPreview(request,'Microsoft OneNote',[{text:summary.message}]);
        recordStep(result.external.operation,summary);
        if(summary.message && !result.external.continueTask)return file?{completed:true}:{text:summary.message};
        continue;
      }
      const text=await scoutExternal(result.external,request,included,messageFiles);
      if(['send_email','send_message'].includes(result.external.operation))hasDeliveryReceipt=true;
      request.committing=false;
      request.applied=true;
      if(!result.external.continueTask)return {text};
      if(!writeAssistantMessage(assistantConversation(request.thread.id),'assistant',text,{notificationTarget:request.notificationTarget}))throw Error('The action completed but the receipt was not saved.');
      delete request.notificationTarget;
      recordStep('Completed '+result.external.operation,text);
      continue;
    }
    const mixed=(result.actions || result.draft) && scoutInline.mixedOutput(question);
    if(mixed && !result.continueTask){
      // The follow-up may read the result but must not create another copy.
      result.continueTask=true;
      allowActions=false;
      request.inlineKind=scoutInline.intent('In chat only, '+question) || 'answer';
      artifactType=null;
    }
    if(result.actions || result.draft){
      // Check each write, including a repeated step inside a different batch.
      const keys=await scoutActionKeys(result.actions || [{fileType:result.artifactType,title:result.draft.title.trim(),sections:result.draft.sections}]);
      if(new Set(keys).size!==keys.length || keys.some(key=>request.checkpoint?.keys.includes(key) || applied.has(key)))
        throw Error('Stopped before repeating a saved action.');
      for(const key of keys)applied.add(key);
      request.continuing=result.continueTask?{keys,plan}:null;
      if(!request.continuing)scoutEndCheckpoint(request);
    }
    if(result.draft && result.continueTask){
      const file=await request.buildFile(result.artifactType,question,sources,result.draft,request.continuing);
      request.continuing=null;
      const row={id:file.id,name:file.name,type:file.type};
      included.set(file.id,row);
      if(scoutEditableFile(file))fileTargets.set(file.id,file);
      (request.outputs??=[]).push(row);
      recordStep('Completed workspace actions',{outputs:[row]});
      artifactType=null;
      continue;
    }
    if(result.actions && result.continueTask){
      const plan=await request.execute(result.actions);
      const outputs=[];
      for(const link of plan.links){
        const file=!link.record && scoutStoredFile(link.id);
        if(file){
          const row={id:file.id,name:file.name,type:file.type};
          included.set(file.id,row);outputs.push(row);
          if(scoutEditableFile(file))fileTargets.set(file.id,file);
        }
      }
      for(const event of plan.records.filter(r=>r.type!=='draft')){
        request.events.set(event.id,event);outputs.push(scoutEventRef(event));
      }
      request.outputs=[...(request.outputs || []),...outputs.filter(x=>x.name)];
      recordStep('Completed workspace actions',{text:plan.text,outputs});
      continue;
    }
    if(result.appSearch){
      const {app,query:raw,page=0}=result.appSearch;
      const source=appSources.get(app);
      if(!source || typeof raw!=='string')throw Error('That app is outside the selected context.');
      const mail=request.mailProviders.has(app);
      const unreadOnly=mail && (result.appSearch.unreadOnly===true || /(?:^|\s)is:unread\b/i.test(raw));
      const term=unreadOnly?raw.replace(/(?:^|\s)is:unread\b/gi,' ').trim():raw;
      const previous=searches.get(app) || new Set();
      const search=JSON.stringify([term.trim().toLowerCase(),page,unreadOnly]);
      if(previous.has(search))throw Error('Scout already searched this app for the same term.');
      setAssistantProgress(request,'Searching '+source.name);
      if(mail && result.appSearch.allPages===true && !page){
        await reviewMail([app],term,unreadOnly);
        continue;
      }
      const data=mail?await scoutMailPage(app,term,page,request,unreadOnly):await scoutCloudPage(app,term,page,request);
      scoutCheckReading(request);
      if(!mail)milestone('Searched '+source.name);
      else scoutTimeline.finish(request,'Searched '+source.name);
      if(!mail)scoutCallPreview(request,source.name,data.matches.map(item=>({name:item.name,
        text:[item.folder?'Folder':item.ext || item.kind,item.updated].filter(Boolean).join(' · ')})),
        data.next!=null?'More results available.':undefined);
      if(source.automatic && !sources.includes(source))sources.push(source);
      source.text=JSON.stringify({provider:source.name,query:term,page,unreadOnly,...data});
      if(mail && data.matches.length)hasReviewMaterial=true;
      if(mail)recordStep('Mailbox page',{page,query:term,issues:data.issues,subjects:data.matches.map(({id,subject,from})=>({id,subject,from}))});
      previous.add(search);
      searches.set(app,previous);
      // Keep normal lookups single-use. Planned workflows can refine a search.
      if(mail && !plan?.remaining.length && data.next==null && !source.automatic)appSources.delete(app);
      continue;
    }
    if(result.clockZones && !clockZones){
      clockZones=result.clockZones;
      continue;
    }
    if(result.fileEdit){
      const file=fileTargets.get(result.fileEdit.fileId);
      if(!allowActions || selection || !file || !result.fileEdit.edit)throw Error('Select an editable file in this conversation.');
      const root=sources.some(s=>s.file?.id===file.id && s.key)?null:scope?.readRoot;
      let updated;
      try{
        const edit=result.fileEdit.edit;
        if(file.type==='Sheet' && edit.operation==='insert_table')
          throw Error('For a spreadsheet use create_table with worksheet and range, not a document table.');
        updated=await scoutApplyEdit(file,edit,request,root);
      }catch(error){
        if(++corrections>2 || !/passage|occurs more than once|not found|column order|occurs exactly once|unique top-level paragraph|unique shape|unique question|choose a worksheet by name|inside the slide|match the database schema|use create_table|supply worksheet rows/i.test(error.message))throw error;
        adaptEffort();
        recordStep('Rejected edit',{reason:error.message,fileId:file.id});
        continue;
      }
      if(!result.fileEdit.continueTask)return {completed:true};
      fileTargets.set(file.id,updated);
      const text=(await assistantSources('',null,[{name:updated.name,file:updated}],request))[0].text;
      sources=sources.filter(s=>s.file?.id!==file.id);
      sources.unshift({file:updated,name:updated.name,text});
      if(scope?.item?.id===file.id)scope={...scope,item:updated,text};
      recordStep('Completed edit',{id:file.id,name:file.name});
      continue;
    }
    if(!result.readFiles){
      if(automatic && !briefing && !searches.size && !mailReviews.length && (!steps.length ||
          steps.length===1 && steps[0].action==='Verify access') && result.text &&
          scoutAccessDenial(result.text)){
        // Give the model one read-only recovery with current capabilities. Do
        // not infer a query, broaden permissions, or retry a previous write.
        if(!request.applied && !request.externalAttempt && !request.outputs?.length){
          if(steps.length){
            const apps=scoutConnectionNames(appSources,request);
            return {text:request.discoveryFailed?'I couldn’t verify connected accounts. Try again.':
              (apps.length?'I verified connections to '+apps.join(', ')+'. ':'')+'I couldn’t complete the lookup. No changes were made.'};
          }
          allowActions=false;
          recordStep('Verify access',{scope:scope.label,fileCount:scoutWorkspaceCount(visible),
            connected:scoutConnectionNames(appSources,request),discoveryFailed:request.discoveryFailed,
            check:'Use the matching search, inspection or read tool now. Do not infer access from earlier turns.'});
          continue;
        }
      }
      const missing=!selection && result.text && scoutMissingReceipt(question,result.text,request);
      if(missing){
        // The authoritative send receipts already appear in this turn.
        if(missing.name==='Missing delivery receipt' && hasDeliveryReceipt){
          result.text=result.text.split(/(?<=[.!?])\s+|\n/).filter(line=>
            !scoutMissingReceipt(question,line,request)).join('\n').trim();
          if(!result.text)return {completed:true};
          break;
        }
        if(request.externalAttempt || request.applied || rejected.has(missing.name))throw Error(missing.error);
        rejected.add(missing.name);
        recordStep(missing.name,{detail:missing.detail,check:'Perform only the requested action with the appropriate review or explain the blocker. Never repeat a completed action.'});
        continue;
      }
      if(request.run&&result.text&&!selection){
        const review=scoutRuns.reconcile(request,result.text,Boolean(completed.length||applied.size||hasDeliveryReceipt));
        if(review?.resume){
          recordStep('Unverified plan',{remaining:review.remaining,check:'The plan has no confirmed results. Continue the next permitted step once or state the blocker. Respect all approvals. Never repeat any completed action.'});
          continue;
        }
        if(review?.text)result.text=review.text;
      }
      // A chat answer alone cannot satisfy an explicit file + inline request.
      // Give a missed write one chance only before any action has run.
      if(allowActions && !selection && !request.inlineKind && result.text &&
          !request.applied && !request.externalAttempt && !request.outputs?.length &&
          !applied.size && !completed.length && scoutInline.mixedOutput(question) &&
          !/[?？]\s*$/.test(result.text)){
        if(!rejected.size){
          rejected.add('Missing file receipt');
          recordStep('Missing file receipt',{detail:'Only text was returned. No file was created.',
            check:'If the user requested a file and an inline answer, create the file once and continue for the answer. If information or permission is missing, explain what is needed.'});
          continue;
        }
        result.text+='\n\nNo new file was saved.';
      }
      if(request.checkpoint&&result.text)scoutCheckOutputs(request.checkpoint,scope,request);
      break;
    }
    if(!canRead || result.readFiles.every(id=>readIds.has(id)))throw Error('Scout could not find more files to read in the selected context.');
    remaining--;
    for(const id of new Set(result.readFiles)){
      if(!included.has(id))throw Error('That file is outside the selected context.');
      const file=scoutStoredFile(id) || (request.versions.get(id)?.editor.isNew()?request.versions.get(id).editor.readFile():null);
      if(!file)throw Error('A requested file is no longer available.');
      if(scope?.readRoot && !request.outputs?.some(f=>f.id===id)){
        const parent=files.find(f=>f.id===scope.readRoot && !f.trash);
        if(!parent || !fileTree(parent).some(f=>f.id===id))throw Error('A requested file moved outside the selected folder.');
      }
      if(!readIds.has(id)){
        const source=(await assistantSources('',null,[{name:file.name,file}],request))[0];
        scoutCheckReading(request);
        if(scoutStoredFile(id)?.updated===file.updated)request.submission?.voice?.live?.saved?.(file);
        sources.push(source);
        if(source.text)evidence.add(id);
        readIds.add(id);
        milestone('Read '+file.name);
      }
    }
    request.signal.throwIfAborted();
  }
  if(result.text && callSources.size && !/^\s*\x60{3}scout-views\b/im.test(result.text)){
    scoutCallPreview(request,'Connected apps',[{name:[...callSources].join(' · '),text:result.text}],'Scout summary');
  }
  if(result.text && mailReviews.length){
    const issues=mailReviews.flatMap(review=>review.issues);
    if(briefing && scoutAccessDenial(result.text) && mailReviews[0].overview)
      result.text='Top senders and sample subjects\n\n'+mailReviews[0].overview;
    const coverage=scoutMailCoverage(mailReviews);
    result.text=issues.length?'Partial results. '+coverage+' '+issues.join('. ')+'.\n\n'+result.text:result.text+'\n\n'+coverage;
  }
  if(result.text && evidence.size){
    request.evidenceLinks=scopedFiles().filter(f=>evidence.has(f.id)).slice(0,6).map(({id,name})=>({id,name}));
  }
  if(!result.text && !result.draft && !result.actions && !result.selectionEdit)throw Error('The model returned no answer or workspace action.');
  return result;
}

const internalScoutError=error=>error instanceof ReferenceError || error instanceof TypeError || error instanceof SyntaxError;
const scoutErrorMessage=error=>isStorageQuota(error)?fileStorageWarning:internalScoutError(error)?'Something went wrong. Try again.':error.message;

// Follow-ups live with their originating chat and keep their own attachments.
function captureScoutTurn(prompt,voice=null){
  const attachments=assistantAttachments;
  const entry={prompt,attachments,upload:assistantUploadQueues.get(attachments),
    autoApprove:scoutAutoApproval(),mode:assistantReadingMode(),
    editor:scoutCurrentEditor(),project:assistantProjects.get(assistantThreadId)};
  if(voice){
    entry.voice=voice;
    if(!entry.upload)entry.attachments=new Map(attachments);
    return entry;
  }
  assistantAttachments=new Map();
  if(attachments.size)refreshAssistantContext();
  return entry;
}

// Keep the queue across a refresh in this tab. Never persist capabilities,
// attachments, editor state, signed URLs, live approvals or a voice session.
function scoutQueueKey(id){return 'briq.scout.queue.'+(window.briqIdentity?.id || window.betaAccount?.id || window.betaAccount?.email || 'local')+'.'+id;}
function saveScoutQueue(id){
  try{
    const key=scoutQueueKey(id),items=[];
    for(const item of assistantQueues.get(id) || []){
      if(item.attachments.size || item.upload || item.inputError || item.editor || item.mode==='selection')continue;
      items.push({prompt:item.prompt,mode:item.mode,project:item.project});
    }
    if(items.length)sessionStorage.setItem(key,JSON.stringify({at:Date.now(),items}));
    else sessionStorage.removeItem(key);
  }catch{ /* The live queue still works with browser storage disabled. */ }
}
function restoreScoutQueue(id){
  if(assistantQueues.has(id) || !assistantConversation(id))return;
  try{
    const key=scoutQueueKey(id);
    const data=JSON.parse(sessionStorage.getItem(key));
    if(!data)return;
    if(!Array.isArray(data.items) || !(Date.now()-data.at<86400000)){
      sessionStorage.removeItem(key);
      return;
    }
    const queue=data.items.filter(item=>typeof item?.prompt==='string' && item.prompt.trim() && item.prompt.length<=scoutPromptLimit &&
        scoutApprovalIntent(item.prompt)!=='send')
      .map(({prompt,mode,project})=>({prompt,mode,project,editor:null,attachments:new Map(),autoApprove:false,recovered:true}));
    if(queue.length)assistantQueues.set(id,queue);
    if(queue.length!==data.items.length)saveScoutQueue(id);
  }catch{ /* Ignore unavailable tab storage. */ }
}
function queueScoutTurn(prompt,voiceEntry){
  const id=assistantThreadId;
  const queue=assistantQueues.get(id) || [];
  const entry=voiceEntry || captureScoutTurn(prompt);
  entry.queuedAt=performance.now();
  queue.push(entry);
  assistantQueues.set(id,queue);
  saveScoutQueue(id);
  if(!voiceEntry)$('assistant-prompt').value='';
  $('assistant-status').textContent='';
  updateAssistantSend();
  renderAssistantQueue();
  const panel=$('assistant-queue');
  panel.scrollTop=panel.scrollHeight;
  if(entry.upload)entry.upload.done.promise.then(error=>{
    entry.inputError=error;
    entry.upload=null;
    if(assistantThreadId===id)renderAssistantQueue();
  });
}

function removeScoutTurn(id,entry){
  const queue=assistantQueues.get(id);
  if(!queue?.includes(entry))return;
  (assistantRequests.get(id) || assistantSubmitting.get(id))?.directions.delete(entry);
  queue.splice(queue.indexOf(entry),1);
  if(!queue.length)assistantQueues.delete(id);
  saveScoutQueue(id);
  if(id===assistantThreadId)renderAssistantQueue();
}

function scoutDirectionFits(entry,pending,id){
  const {mode,project,editor}=pending.submission || pending;
  const fits=entry.mode===mode && entry.project===project && entry.project===assistantProjects.get(id) &&
    (!['page','selection','workspace'].includes(mode) || (entry.editor===editor && entry.editor===scoutCurrentEditor())) &&
    !(pending.localQuestion && entry.attachments.size) && !(mode==='selection' && entry.attachments.size) && ![...entry.attachments.values()].some(s=>s.plugin) &&
    (!pending.canAddImages || pending.canAddImages(entry.attachments.values()));
  if(!fits && assistantThreadId===id)$('assistant-status').textContent='This follow-up needs its own context. It will stay in the queue.';
  return fits;
}

function steerScoutTurn(id,entry){
  if(id!==assistantThreadId || !assistantQueues.get(id)?.includes(entry))return;
  const pending=assistantRequests.get(id) || assistantSubmitting.get(id);
  if(!pending)return;
  if(pending.signal?.aborted || entry.upload || entry.inputError || pending.directions.has(entry))return;
  if(pending.review){
    // A queued direction can revise a draft, never authorize an action.
    if(!entry.attachments.size && pending.respondToReview?.(entry.prompt,false))removeScoutTurn(id,entry);
    return;
  }
  if(!scoutDirectionFits(entry,pending,id))return;
  pending.directions.add(entry);
  // During a write, the receipt must settle before selected follow-ups run.
  if(!pending.committing)pending.steer?.();
  renderAssistantQueue();
}

function sendQueuedTurn(id,entry=assistantQueues.get(id)?.find(item=>!item.paused && !item.recovered),explicit=false){
  // A reload may have interrupted a previous write. Do not replay a recovered
  // instruction just because an unrelated turn in the same thread succeeded.
  if(!explicit && (entry?.paused || entry?.recovered || (entry?.waitForReview && assistantHeldReviews.has(entry.waitForReview))))return;
  if(!entry || !assistantOpenTabs.has(id) || assistantRequests.has(id) ||
    assistantSubmitting.has(id) || !assistantQueues.get(id)?.includes(entry))return;
  // Resolve the prompt and its reading scope only in the originating chat.
  if(id!==assistantThreadId){
    entry.resumeOnOpen=true;
    return;
  }
  delete entry.resumeOnOpen;
  removeScoutTurn(id,entry);
  if(entry.voice)return void entry.voice.start(entry);
  void sendAssistantMessage(entry.prompt,entry);
}

function moveScoutTurn(id,entry,index,focus=false){
  const queue=assistantQueues.get(id);
  const from=queue?.indexOf(entry)??-1;
  const pending=assistantRequests.get(id) || assistantSubmitting.get(id);
  if(id!==assistantThreadId || from<0 || index===from || index<0 || index>=queue.length || pending?.directions.has(entry))return;
  queue.splice(from,1);
  queue.splice(index,0,entry);
  saveScoutQueue(id);
  renderAssistantQueue();
  if(focus){
    const item=$('assistant-queue').querySelectorAll('.scout-queued-text')[index];
    item.focus({preventScroll:true});
    item.scrollIntoView({block:'nearest'});
  }
}

// Move the original row under the pointer. Only commit on release, so an
// incoming reply, tab switch, Escape or lost capture can safely cancel.
let cancelScoutQueueDrag;
function bindScoutQueueDrag(text,id,entry){
  text.setAttribute('aria-keyshortcuts','Alt+ArrowUp Alt+ArrowDown');
  text.setAttribute('aria-description','Click to edit. Drag or use Alt and the arrow keys to reorder.');
  text.addEventListener('keydown',e=>{
    if(!e.altKey || !['ArrowUp','ArrowDown'].includes(e.key))return;
    e.preventDefault();
    moveScoutTurn(id,entry,assistantQueues.get(id).indexOf(entry)+(e.key==='ArrowUp'?-1:1),true);
  });
  text.addEventListener('pointerdown',down=>{
    if(down.button!==0 || !down.isPrimary || cancelScoutQueueDrag)return;
    const panel=$('assistant-queue'),rows=Array.from(panel.querySelectorAll('.scout-queued'));
    if(rows.length<2)return;
    const row=text.parentElement,from=rows.indexOf(row),height=row.offsetHeight;
    const start=panel.scrollTop,bounds=panel.getBoundingClientRect();
    const events=new AbortController(),options={signal:events.signal};
    let active=false,target=from,y=down.clientY,frame;
    function paint(){
      cancelAnimationFrame(frame);
      const edge=y<bounds.top+15?-5:y>bounds.bottom-15?5:0;
      if(edge){
        const before=panel.scrollTop;
        panel.scrollTop+=edge;
        if(panel.scrollTop!==before)frame=requestAnimationFrame(paint);
      }
      const dy=Math.min((rows.length-1-from)*height,Math.max(-from*height,y-down.clientY+panel.scrollTop-start));
      target=from+Math.round(dy/height);
      rows.forEach((item,i)=>{
        const shift=i===from?dy:i>from && i<=target?-height:i<from && i>=target?height:0;
        item.style.transform='translateY('+shift+'px)';
      });
    }
    function finish(commit=false){
      events.abort();
      cancelAnimationFrame(frame);
      cancelScoutQueueDrag=null;
      if(text.hasPointerCapture(down.pointerId))text.releasePointerCapture(down.pointerId);
      if(!active)return;
      panel.classList.remove('is-sorting');
      row.classList.remove('is-dragging');
      for(const item of rows)item.style.removeProperty('transform');
      // A pointer release on the original button must never open the editor.
      const suppress=e=>{e.preventDefault();e.stopImmediatePropagation();};
      text.addEventListener('click',suppress,true);
      setTimeout(()=>text.removeEventListener('click',suppress,true),0);
      if(commit)moveScoutTurn(id,entry,target);
    }
    const cancel=()=>finish();
    cancelScoutQueueDrag=cancel;
    text.setPointerCapture(down.pointerId);
    text.addEventListener('pointermove',e=>{
      if(e.pointerId!==down.pointerId)return;
      y=e.clientY;
      if(!active && Math.abs(y-down.clientY)<5)return;
      active=true;
      panel.classList.add('is-sorting');
      row.classList.add('is-dragging');
      paint();
    },options);
    text.addEventListener('pointerup',e=>{
      if(e.pointerId===down.pointerId)finish(true);
    },options);
    text.addEventListener('pointercancel',cancel,options);
    text.addEventListener('lostpointercapture',cancel,options);
    window.addEventListener('blur',cancel,options);
    window.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();cancel();}},options);
  });
}

function renderAssistantQueue(){
  cancelScoutQueueDrag?.();
  const panel=$('assistant-queue'),id=assistantThreadId;
  const queue=assistantQueues.get(id);
  panel.hidden=!queue?.length;
  panel.replaceChildren();
  if(panel.hidden)return;
  const pending=assistantRequests.get(id) || assistantSubmitting.get(id);
  if(!pending && queue.some(entry=>entry.paused || entry.recovered)){
    const notice=element('div','Queue paused','scout-queue-paused');
    notice.setAttribute('role','status');
    if(queue.some(item=>item.paused && !item.recovered && !assistantHeldReviews.has(item.waitForReview)))
      notice.append(button('Resume queue',()=>{
        if(id!==assistantThreadId || assistantRequests.has(id) || assistantSubmitting.has(id))return;
        for(const item of queue)delete item.paused;
        sendQueuedTurn(id);
      }));
    panel.append(notice);
  }
  for(const entry of queue){
    const row=element('div','','scout-queued');
    const edit=()=>{
      if(id!==assistantThreadId || !queue.includes(entry))return;
      if($('assistant-prompt').value.trim() || assistantAttachments.size || assistantUploadQueues.has(assistantAttachments)){
        $('assistant-status').textContent='Finish or clear your current draft before editing a queued message.';
        return;
      }
      removeScoutTurn(id,entry);
      assistantAttachments=entry.attachments;
      refreshAssistantContext();
      scoutEditPrompt(id,entry.prompt);
    };
    const text=button('',edit,'scout-queued-text');
    if(queue.length>1 && !pending?.directions.has(entry))bindScoutQueueDrag(text,id,entry);
    const caption=entry.prompt || [...entry.attachments.values()].map(source=>source.name).join(', ') || 'Attachment';
    text.setAttribute('aria-label','Edit queued message: '+caption);
    text.append(outlineIcon('scoutQueued'));
    for(const source of [...entry.attachments.values()].slice(0,2)){
      if(source.image){
        const thumb=element('img');
        thumb.src=source.image;thumb.alt=source.name;thumb.draggable=false;
        text.append(thumb);
      }else{
        const icon=outlineIcon(types[source.file?.type || source.fileType]?.[0] || 'doc');
        icon.setAttribute('aria-label',source.name);
        text.append(icon);
      }
    }
    const label=element('span',caption);
    label.dir='auto';
    text.append(label);
    const steering=pending?.directions.has(entry);
    const steer=button(steering?'Steering…':pending?'Steer':'Run now',()=>{
      // A stale Steer control must never turn into a fresh submission.
      const live=assistantRequests.get(id) || assistantSubmitting.get(id);
      if(pending!==live)return renderAssistantQueue();
      if(pending)steerScoutTurn(id,entry);
      else sendQueuedTurn(id,entry,true);
    },'scout-steer');
    steer.prepend(outlineIcon(pending?'scoutSteer':'send'));
    steer.disabled=!!entry.upload || !!entry.inputError || !!pending && (steering || pending.signal?.aborted ||
      !!pending.review && (entry.attachments.size>0 || !pending.canRevise?.(entry.prompt)));
    steer.title=steering?'Applying after the current step':steer.disabled?'Waiting for a step that can take directions':pending?'Apply to the current response':'Run this queued prompt now';
    const discard=button('',()=>removeScoutTurn(id,entry));
    discard.ariaLabel=discard.title='Remove queued message';
    discard.append(outlineIcon('trash'));
    const actions=[['Edit message',edit]];
    if(queue[0]!==entry && !steering)actions.push(['Move to front',()=>moveScoutTurn(id,entry,0)]);
    row.append(text,steer,discard,...toolbarMore('Queued message options',actions));
    panel.append(row);
  }
}

function holdScoutReview(request){
  const id=request.thread.id;
  if(!request.review || !request.promptId || assistantRequests.get(id)!==request)return false;
  const anchor=assistantConversation(id)?.content.findLast(m=>m.id===request.promptId || m.directionFor===request.promptId);
  if(!anchor)return false;
  request.reviewAnchor=anchor.id;
  request.returnToReview=true;
  // Answering a side question must not release work scheduled after this draft.
  for(const entry of assistantQueues.get(id) || [])entry.waitForReview??=request.promptId;
  request.review.dataset.held='';
  assistantHeldReviews.set(request.promptId,request);
  assistantRequests.delete(id);
  return true;
}

// A side question can leave one draft available. Never fall back to an older
// card after another review, even if that newer action was cancelled.
function scoutHeldReview(id){
  const draft=[...assistantHeldReviews.values()].find(r=>r.thread.id===id && r.returnToReview);
  return draft?.review?.isConnected && !draft.signal.aborted?draft:null;
}

function resumeScoutReview(request){
  const id=request.thread.id;
  const current=assistantRequests.get(id);
  if(current===request)return true;
  if(assistantHeldReviews.get(request.promptId)!==request || assistantSubmitting.has(id) ||
     !assistantConversation(id)?.content.some(m=>m.id===request.promptId) ||
     (current && !holdScoutReview(current)))return false;
  assistantHeldReviews.delete(request.promptId);
  assistantRequests.set(id,request);
  delete request.review.dataset.held;
  return true;
}

function discardHeldReviews(id){
  for(const held of assistantHeldReviews.values())if(held.thread.id===id)held.abort();
  for(const [key,open] of scoutOpenProposals)if(open.threadId===id)scoutOpenProposals.delete(key);
}

// An unresolved user request must not be replayed as a new instruction, a
// retry candidate or an attachment source in a separate turn.
function scoutAvailableHistory(message){
  return !assistantHeldReviews.has(message.directionFor || message.replyTo || message.id);
}

function submitScoutPrompt(){
  const input=$('assistant-prompt'),text=input.value.trim();
  if(!scoutHasInput(text))return;
  if(text.length>scoutPromptLimit)return sendAssistantMessage(input.value);
  const submitting=assistantSubmitting.has(assistantThreadId);
  const active=assistantRequests.get(assistantThreadId);
  const control=scoutReviewCommand(text);
  const request=active || (!submitting && (control || scoutAsksAboutSend(text)) && scoutHeldReview(assistantThreadId));
  const attached=assistantAttachments.size || assistantUploadQueues.has(assistantAttachments);
  const approval=control==='send' || control==='approve';
  if(!attached && (request || submitting) && control==='incomplete'){
    $('assistant-status').textContent='What would you like to stop? Please name the task.';
    return;
  }
  if(!attached && !request?.review && (active || submitting) && scoutSendCheck(text)){
    $('assistant-status').textContent='I don’t have a confirmed send for this request yet.';
    input.value='';
    updateAssistantSend();
    return;
  }
  if(approval && request?.review && [...assistantHeldReviews.values()].some(other=>
      other!==request && other.thread.id===assistantThreadId)){
    $('assistant-status').textContent='More than one action is open. Confirm on the card you want.';
    return;
  }
  if(!attached && !request?.review && request?.run?.review){
    const plan=scoutRunReview(request.run);
    const action=scoutApprovalIntent(text,'Run plan');
    if(control==='hold'){
      input.value='';
      $('assistant-status').textContent='Paused for your review.';
      updateAssistantSend();
      return;
    }
    if(control==='cancel' || action){
      const button=control==='cancel'?plan?.cancel:plan?.approve;
      const feedback=scoutReviewFeedback(text,'Run plan',action);
      if(feedback || (control!=='cancel' && action!=='approve') || !plan?.ready ||
         !button?.isConnected || button.disabled || document.hidden){
        $('assistant-status').textContent=feedback || 'Review the current plan before confirming.';
        return;
      }
      input.value='';
      $('assistant-status').textContent='';
      button.click();
      updateAssistantSend();
      return;
    }
  }
  if(approval && (!request?.review || attached || request.committing)){
    $('assistant-status').textContent=attached?'Review your attachments before sending.':
      request?.committing?'Finishing the current change.':'There’s no matching action to approve.';
    if(!attached)input.value='';
    updateAssistantSend();
    return;
  }
  // Use the same complete-command decision as calls. A single “no”
  // outside a review can be an answer to a question, not a cancellation.
  if(active && !active.review && !active.run?.review && !attached &&
     (/^(?:please )?pause(?: (?:the )?(?:response|task|run))?[.!]?$/i.test(text) ||
      active.pauseGate && /^(?:please )?(?:resume|continue|play)(?: (?:the )?(?:response|task|run))?[.!]?$/i.test(text))){
    if(active.committing)return;
    input.value='';
    scoutRuns.pause(active,/\bpause\b/i.test(text));
    updateAssistantSend();
    return;
  }
  if(request && !request.review && !request.run?.review && !attached &&
     ['cancel','hold'].includes(control) && !/^(?:please )?no(?: please)?[.!]*$/i.test(text)){
    if(request.committing){
      $('assistant-status').textContent='Finishing the current change.';
      return;
    }
    input.value='';
    request.abort();
    updateAssistantSend();
    return;
  }
  // Only a fresh composer submission can approve a live draft. Queued text never authorizes a send.
  if(request?.respondToReview && !attached){
    $('assistant-status').textContent='';
    if(request.respondToReview(text,true)){
      input.value='';
      updateAssistantSend();
      return;
    }
    if(approval || (control && request.review?.querySelector('.scout-draft-fields[inert]'))){
      $('assistant-status').textContent=request.voiceReview()?.issue || 'Review the revised message before giving another direction.';
      return;
    }
  }
  if(active?.review && !holdScoutReview(active)){
    $('assistant-status').textContent='Finish reviewing the current action first.';
    return;
  }
  return sendAssistantMessage(input.value);
}

// Hangup ends audio, not submitted work. Release an unrevealed conversation
// once its last turn has settled. A revealed chat has its own tab lifetime.
function releaseScoutCallPane(){
  const session=window.frameElement?.scoutCallSession;
  if(session?.signal.aborted && !assistantSubmitting.size && !assistantRequests.size && !assistantHeldReviews.size)
    session.dispose();
}

// Keep the call bound to one conversation, even when a compact call loses focus.
// A spoken turn can use the chat's attachments without consuming its unsent draft.
function createScoutVoiceSession(signal,onReply,onPreview){
  const ownsCallPane=()=>window.frameElement?.scoutCallSession?.signal===signal;
  let id=ownsCallPane() || scoutChatVisible(assistantThreadId)?assistantThreadId:null;
  let promptId;
  const here=()=>id===assistantThreadId && assistantOpenTabs.has(id) && (ownsCallPane() || !window.frameElement?.hidden);
  const pending=()=>assistantRequests.get(id) || assistantSubmitting.get(id);
  const mine=req=>!!req && ((req.submission || req).voice?.signal===signal ||
    !(req.submission || req).voice || (req.submission || req).voice.signal.aborted);
  function listen(snapshot){
    const entry=snapshot.submission;
    if(!entry || !mine(snapshot.work) || snapshot.work.committing)return;
    const gates=entry.listening ||= new Set();
    const gate=Promise.withResolvers();
    gates.add(gate.promise);
    return ()=>{
      gates.delete(gate.promise);
      gate.resolve();
    };
  }
  function show(){
    if(!id){
      openAssistantThread(null);
      id=assistantThreadId;
    }else if(assistantConversation(id)){
      const host=scoutHost(),message=assistantRequests.get(id)?.promptId || promptId;
      if(!host.showScoutCallChat?.(window,id,message))host.showScoutReceipt(id,message);
    }else if(assistantNewTabs.has(id))openAssistantThread(id);
  }
  function status(){
    if(signal.aborted || (id && !here()))return {away:true};
    const work=pending(),run=work?.run;
    const parked=!work && scoutHeldReview(id);
    const owner=work || parked;
    const queue=assistantQueues.get(id) || [];
    let decision;
    if(mine(owner) && !owner.signal?.aborted && !owner.committing){
      decision=owner.voiceReview?.() || scoutRunReview(run);
    }
    return {work,decision,parked,queue,progress:work?.progress,held:!!owner?.review || !!run?.review};
  }
  function stop(){
    const work=pending();
    if(!mine(work) || work.committing)return;
    if(work.submission)work.abort();
    else if(work.voice)work.voice.cancelled=true;
    else work.cancelled=true;
  }
  signal.addEventListener('abort',()=>{
    // Ending audio is independent of stopping a submitted task. Keep pending
    // approvals in chat. The closed call can no longer speak, steer or approve.
    for(const entry of assistantQueues.get(id) || [])if(entry.voice?.signal===signal)delete entry.voice;
    releaseScoutCallPane();
  },{once:true});
  async function start(entry){
    if(signal.aborted)return;
    try{
      await sendAssistantMessage(entry.prompt,entry);
      if(signal.aborted || entry.voice.cancelled)return;
      promptId=entry.voice.promptId;
      let reply=promptId && assistantConversation(id)?.content.findLast(m=>m.replyTo===promptId);
      const live=entry.voice.live;
      // A read-only plan can have source file links. Keep its evidence and
      // the interactive answer together, while leaving write receipts alone.
      if(reply && live?.visual && !reply.retryable && !reply.generatedMedia && !reply.changes?.length &&
          (!reply.links?.length || live.presentation?.panels) && !reply.deliveries?.length){
        const presentation=live.presentation || scoutVisuals.prepare(entry.prompt,scoutInline.callText(reply));
        if(presentation.panels && (!live.presentation || presentation.text===reply.text))reply={...reply,presentation,spokenLead:live.spokenLead};
      }
      if(reply?.generatedMedia && live?.media && here()){
        const file=live.media.original;
        if(/^(?:image\/(?:png|jpeg|webp|gif)|video\/(?:webm|mp4))(?:;|$)/i.test(file?.type)){
          const name=file.type.startsWith('video/')?'Video':'Image';
          reply={...reply,presentation:{speech:reply.text,panels:[{type:'media',name,title:live.media.name,file}]}};
        }
      }
      if(here() && reply)live?.step('reply',reply);
      if(here())onReply((reply && entry.voice.mailDraft?.(reply)) || reply || {text:$('assistant-status').textContent || 'Check the chat for the status of this request.'});
    }catch{
      if(!signal.aborted)onReply({text:'I couldn’t finish that request. Please try again.'});
    }
  }
  function decide(snapshot,approve){
    const live=status().decision;
    if(!live || live.key!==snapshot?.key || live.version!==snapshot.version || live.action!==snapshot.action || live.detail!==snapshot.detail ||
      (approve && (!snapshot.ready || !live.ready || snapshot.issue!==live.issue)) || document.hidden)return 'Review the current action before confirming.';
    if(approve && live.issue)return live.issue;
    const control=approve?live.approve:live.cancel;
    if(!control?.isConnected || control.disabled)return 'This action is unavailable.';
    control.click();
    return '';
  }
  function send(text,atStart){
    if(signal.aborted)return;
    if(text.length>4000 && text.trim().length>scoutPromptLimit)return scoutPromptLimitNotice;
    if(!id)show();
    if(!here())return 'Return to the original chat to continue this call.';
    const {work,decision,held,parked,queue}=status();
    const command=text.trim().toLowerCase().replace(/[.!]+$/,'').replace(/\s+/g,' ').replace(/^(?:hey )?scout,? /,'').replace(/^please /,'').replace(/,? please$/,'');
    // The sound has already been interrupted at the start of speech. A
    // playback-only request must neither stop the job nor queue another turn.
    const playback=command.replace(/\?$/,'').replace(/^please[, ]+/,'')
      .replace(/^(?:can|could|would) you (?:please )?/,'').replace(/,? please$/,'');
    if(/^(?:(?:stop|pause) (?:talking|speaking|reading(?: aloud| out loud)?|(?:the )?(?:audio|playback))|quiet|be quiet)$/.test(playback))return '';
    // A bare “start” can be a misheard interruption. It has no target.
    if(atStart?.microphone && (work || held || decision) && /^start\??$/.test(command))
      return 'Did you want to stop or start something? Please repeat the request.';
    const question=command.replace(/\?$/,'').replace(/^(?:can|could|would) you (?:please )?/,'');
    const intent=scoutReviewCommand(command);
    if(intent==='incomplete')return 'What would you like to stop? Please name the task.';
    if(decision && /^(?:who (?:is|are) (?:this|that|it) (?:going|addressed) to|who(?:'s|’s| is) (?:the )?recipient|read (?:it|this|that|the (?:draft|message)) back(?: to me)?|what does (?:it|this|that) say)$/.test(question))return decision.detail;
    if(intent==='hold' && decision)return 'I’ll wait for your confirmation.';
    if(/^(what(?:'s|’s| is) (?:in (?:the |my )?queue|queued)|read (?:the |my )?queue)$/.test(question))
      return queue.length?queue.map(({prompt},i)=>(i+1)+'. '+prompt).join('\n'):'There’s nothing queued.';
    if((work || decision) && /^(what are you (?:doing|working on)|what(?:'s|’s| is) (?:the )?(?:status|progress))$/.test(question))
      return decision?decision.detail:work.pauseGate?'The run is paused.':work.progress || 'I’m working on your request.';
    if(decision && /^(?:repeat (?:that|it)|what(?:'s|’s| is) (?:the )?subject(?: line)?|read (?:me )?(?:it|that|the (?:message|email|draft|plan))(?:(?: back)?(?: again)?)|what am i approving|who (?:is|are) (?:it|you) (?:going|sending it) to)$/.test(question))return decision.detail;
    const queued=/^(remove|cancel|skip|steer with) (?:the )?(first|last|next) queued (?:task|question|message|prompt)$/.exec(command);
    if(queued){
      const entry=atStart?.queue?.at(queued[2]==='last'?-1:0);
      if(!entry || !assistantQueues.get(id)?.includes(entry))return 'That item is no longer queued.';
      const steer=queued[1]==='steer with';
      if(steer && (held || work?.committing || work!==atStart.work || !work))return 'Wait for a step that can take directions.';
      queueAction(entry,steer);
      return steer?'Applying your direction…':'Removed from the queue.';
    }
    const cancel=intent==='cancel' && (decision || command!=='no') || command==='stop working' ||
      intent==='hold' && !!work && !work.run && !/^pause(?: (?:the )?(?:response|task|run))?$/.test(command);
    const approval=scoutApprovalIntent(text,decision?.action);
    if(decision){
      if(cancel || command==='no')return decide(atStart?.decision,false);
      const feedback=scoutReviewFeedback(text,decision.action,approval);
      if(feedback)return feedback;
      if(approval==='send' || approval==='approve')return decide(atStart?.decision,true);
      const edit=text.replace(/^(?:actually|instead|no|wait)[, ]+/i,'');
      if(scoutReviewCommand(edit)==='revise'){
        if(!decision.ready || atStart?.decision?.key!==decision.key || atStart.decision.version!==decision.version)
          return 'Review the current draft before changing it.';
        return (work || parked).respondToReview?.(edit,false)?'Revising the draft…':'Edit this action in chat before confirming.';
      }
      if(/\b(?:don['’]?t|do not|hold off|not yet|wait|before (?:you|sending))\b/i.test(command))
        return 'I’ll leave this pending. Say “cancel” to discard it or tell me what to change.';
    }else if(atStart?.decision || ['send','approve','mismatch'].includes(approval)){
      return 'There’s no matching action to approve.';
    }
    if(!decision && scoutSendCheck(text))
      return work?'I don’t have a confirmed send for this request yet.':scoutSendStatus(assistantConversation(id)?.content || []);
    // A delayed transcript may arrive after the next queued request starts.
    // Never claim we stopped it or queue an old pause against the new work.
    if((cancel || intent==='hold') && (work || atStart?.work) &&
       (!mine(work) || (work.submission || work)!==atStart?.submission))
      return 'The request changed. Please repeat the instruction for the current task.';
    if(cancel){
      if(!work?.committing)stop();
      return work?.committing?'Finishing the current change.':intent==='hold'?'I stopped the current request. Say “continue” when you’re ready.':'';
    }
    if(work?.submission && !held && !decision && mine(work) && work===atStart?.work &&
       (intent==='hold' || /^(pause|resume|retry)( the)?( run| task| step| response)?$/.test(command))){
      scoutRuns.pause(work,intent==='hold' || command.startsWith('pause'));
      return '';
    }
    if(/^(?:resume|continue|restart) (?:the |my )?queue$/.test(command)){
      if(work || held || atStart?.work || atStart?.decision)return 'Finish the current step before resuming.';
      const paused=queue.filter(item=>item.paused && !item.recovered && atStart?.queue?.includes(item));
      if(!paused.length)return 'There’s no paused queue to resume.';
      for(const entry of paused)delete entry.paused;
      sendQueuedTurn(id);
      return 'Resuming the queue…';
    }
    const next=/^(?:please )?(?:queue(?! (?:this |the (?:current )?)?(?:scenario|simulation)\b)(?: up)?|next(?: question)?|afterwards?|after (?:that|this|you finish|you(?:’|')re done)|when you(?: finish|(?:’|')re done)|follow[- ]up)[, :]+/i;
    const later=next.test(text);
    const steer=/^(?:(?:can|could|would) you )?(?:please )?(?:steer|actually|instead|scratch that|rather than|also include|wait|correction|change (?:that|it)|no|i meant|make (?:that|it)|focus on|include|skip|use|don['’]?t|do not|only|add|remove|keep|shorten|revise|try|switch to|replace)\b/i;
    const sameWork=work && (work.submission || work)===atStart?.submission;
    const refinement=/^(?:(?:a (?:little|bit) )?(?:shorter|longer|simpler|clearer|briefer|more concise|more detail|less detail|more formal|less formal)|(?:as |in )?(?:a table|bullet points|bullets|one sentence)|in (?:english|spanish|french|german|hindi|tamil|urdu|japanese|chinese|italian|portuguese))$/i;
    const direction=sameWork && !held && !later && !work.committing &&
      (steer.test(command) || refinement.test(command));
    // A brief unaddressed microphone fragment during work is ambiguous.
    // Clarify before it can park a review or become a new task. Deliberate
    // directions, queue commands, questions and typed input bypass this check.
    if(atStart?.microphone && (work || held) && !later && !direction &&
       (command.split(' ').length<=4 && /[.।۔。]$/.test(text.trim()) || /^[\p{L}\p{M}]+$/u.test(command)) &&
       !/^(?:what|when|who|where|which|why|how|can|could|would|will|is|are|do|does|did|show|read|summari[sz]e|list|check|find|compare|search|draft|write|create|make|schedule|translate|explain|calculate|tell|send|open|start|review|repeat|again|continue|resume|retry|help|go|next|yes|no)\b/i.test(command) &&
       !/^(?:(?:hey )?scout|please)\b/i.test(text))
      return 'I’m not sure that was for me. Say “queue” followed by your request to add it.';
    const prompt=(!work && text.length>4000?text:text.replace(next,'').replace(/^steer[, :]+/i,'')).trim();
    if(!prompt)return 'What would you like me to do?';
    if(later && ['send','approve'].includes(scoutApprovalIntent(prompt)))return 'Confirm the action directly when the draft is ready.';
    if(parked && later && !resumeScoutReview(parked))return 'Confirm or cancel the current action first.';
    if(held && !later){
      if(!decision || !atStart?.decision || decision.key!==atStart.decision.key)
        return 'Review the current action before continuing.';
      if(!decision.ready)return 'Finish editing the draft before continuing.';
      if(work && !holdScoutReview(work))return 'Confirm or cancel the current action first.';
    }
    const entry=captureScoutTurn(prompt,{signal,start,onPreview,live:atStart?.live,mailEvent:atStart?.mailEvent,mailPage:atStart?.mailPage,mailDraft:atStart?.mailDraft});
    // Follow-ups inherit saved conversation context, not another copy of
    // attachments still sitting in the text composer.
    if(work || parked){entry.attachments=new Map();entry.upload=null;}
    if((work && !held) || (held && later)){
      queueScoutTurn(entry.prompt,entry);
      if(direction){
        steerScoutTurn(id,entry);
        if(work.directions.has(entry))return 'Updating the current request…';
      }
      return 'Queued';
    }
    void start(entry);
    return '';
  }
  function queueAction(entry,steer,expected=pending()){
    if(!here() || !assistantQueues.get(id)?.includes(entry))return;
    if(!steer)return removeScoutTurn(id,entry);
    if((expected || null)!==(pending() || null))return;
    if(expected)steerScoutTurn(id,entry);
    else sendQueuedTurn(id,entry,true);
  }
  function preview(host,reply,leave,activity){
    const question=reply.replyTo && assistantConversation(id)?.content.find(m=>m.id===reply.replyTo&&m.role==='user');
    const raw=scoutReplyBody(reply);
    const literal=scoutFormat.literal(raw) || scoutFormat.exact(question?.text);
    const citations=scoutTimeline.sources(reply.webCitations);
    const source=literal?raw:scoutInline.callText({...reply,text:raw},{
      showNamed:true,keepList:/\b(?:links?|sources?|references?|bibliography|citations?)\b/i.test(question?.text)
    });
    const body=!literal&&citations.length&&!scoutInline.rich(source,reply.inlineKind)?scoutFormat.lookup(source):source;
    if(reply.generatedMedia && Array.isArray(reply.attachmentNames))
      scoutAttachmentViews.cards(host,id,reply,reply.attachmentNames);
    const detailed=reply.inlineKind!=='draft' && !/^\s*\x60{3}draft\b/im.test(body) &&
      (body.length>=480 || scoutInline.rich(body,reply.inlineKind));
    if(literal){
      const content=element('div','','scout-rich-reply');
      const value=element('p',raw);
      value.dir='auto';
      value.style.whiteSpace='pre-wrap';
      content.append(value);
      host.append(content);
    }else if(detailed || scoutMath.formulas(body).length || scoutInline.isData(reply.inlineKind) || /^\s*(?:\x60\x60\x60(?:chart|bar|table)\b|\|.*\|)/m.test(body)){
      const content=element('div','','scout-rich-reply');
      scoutInline.append(content,body,reply.inlineKind,[],{citations});
      if(citations.length)scoutInline.citationPills(content,citations,raw,reply.webCitations);
      host.append(content);
      const answer=content.classList.contains('scout-math-reply')?content:content.querySelector(':scope > p.scout-math-reply:only-child');
      if(answer)scoutMath.work(answer,host);
    }
    const group=element('div','','attachment-group');
    for(const link of scoutResultLinks(reply)){
      const target=scoutResultTarget(link);
      if(!target)continue;
      const open=()=>{
        leave();
        const destination=link.record?{recordId:link.id,preview:true}:
          {fileId:link.id,taskId:link.taskId,showTasks:link.showTasks};
        if(!scoutHost().showNotificationTarget?.(destination,window))show();
      };
      group.append(scoutAttachmentViews.resultCard(target,link,open,open));
    }
    scoutResultReceipts(reply,card=>group.append(card),host,leave);
    if(group.childElementCount)host.append(group);
    if(citations.length&&!activity?.querySelector('.st-references'))
      host.prepend(scoutTimeline.view({sources:citations}));
  }
  function mailAccess(){
    if(signal.aborted || (id && !here()) || assistantReadingMode()!=='workspace' ||
       assistantAgentRuns.has(assistantThreadId) || assistantConversation()?.agentRun)return null;
    return {actions:assistantActionsEnabled()};
  }
  function visualHistory(){
    if(!id || !here() || !mailAccess())return [];
    const scope=assistantProjects.get(id) || 'current';
    const thread=assistantConversation(id);
    if(!thread || thread.trash)return [];
    return thread.content.filter(m=>m.role==='assistant' && m.visualPlan && m.visualScope===scope).slice(-20).reverse();
  }
  return {send,status,decide,queueAction,show,preview,listen,mailAccess,visualHistory};
}

// Local User Timing entries only. The duration covers dispatch through final
// UI sync, including upload waits. No identifiers, file names or chat content.
function measureScoutTurn(request){
  const start=request.submission.dispatchAt;
  if(!Number.isFinite(start))return;
  try{
    const name='scout.turn';
    if(performance.getEntriesByName(name,'measure').length>=200)performance.clearMeasures(name);
    const {queuedAt,voice,attachments}=request.submission;
    performance.measure(name,{start,detail:{
      mode:voice?'voice':'chat',attachments:attachments.size,
      outcome:request.outcome || (request.signal.aborted?'stopped':request.background?'background':'completed'),
      queueMs:Number.isFinite(queuedAt)?Math.round(start-queuedAt):null,
      firstPreviewMs:request.firstPreviewAt===undefined?null:Math.round(request.firstPreviewAt-start),
      providerMs:request.providerMs??null,handlerMs:request.handlerMs??null,
      providerCalls:request.agentUsage?.requests??null
    }});
  }catch{ /* Performance APIs can be unavailable. Never block the queue. */ }
}

async function sendAssistantMessage(value,queued=null) {
  $('assistant-model-menu').open=false;
  const thread=assistantThreadId;
  const selection=queued?.attachments ?? assistantAttachments;
  if(!scoutHasInput(value,selection) && !queued?.upload){
    if(queued?.inputError)$('assistant-status').textContent=queued.inputError;
    return;
  }
  if(value.trim().length>scoutPromptLimit){
    $('assistant-status').textContent=scoutPromptLimitNotice;
    return;
  }
  const pending=assistantRequests.get(thread) || assistantSubmitting.get(thread);
  if(pending){
    if(!queued && $('assistant-prompt').value.trim()===value.trim() && (pending.saved || pending.prompt!==value.trim() || !value.trim()))
      queueScoutTurn(value.trim());
    return;
  }
  const submission=queued || captureScoutTurn(value.trim());
  submission.dispatchAt=performance.now();
  const {mode:readingMode,editor,upload}=submission;
  submission.directions=new Set();
  assistantSubmitting.set(thread,submission);
  if(assistantQueues.has(thread))renderAssistantQueue();
  updateAssistantSend();
  try {
    if(!submission.voice)renderAssistantProgress($('assistant-thread'));
    let inputError=submission.inputError;
    if(upload){
      $('assistant-status').textContent='Reading your attachments before sending…';
      inputError=await upload.done.promise;
      if(submission.voice)submission.attachments=new Map(submission.attachments);
      if(!assistantOpenTabs.has(thread))return;
    }
    if(!value.trim() && !submission.attachments.size){
      if(assistantThreadId===thread)$('assistant-status').textContent=inputError || 'Choose a readable attachment and try again.';
      return;
    }
    // Another window can connect a model after this drawer loaded. Resolve Auto
    // before saving the turn and keep the submission if only the drawer closed.
    const discover=(workspaceHasServer || workspaceStaticPreview) &&
      $('settings-model').value===':auto' && resolvedAssistantModel()==='local';
    if(pendingAssistantModels || discover){
      await (pendingAssistantModels || loadAssistantModels());
    }
    // A different chat owns the composer after a tab switch. Keep this send
    // with the original chat until its scope can be resolved again.
    if(submission.cancelled || submission.voice?.cancelled)return;
    while(assistantThreadId!==thread && assistantOpenTabs.has(thread)){
      submission.resume=Promise.withResolvers();
      await submission.resume.promise;
    }
    if(!assistantOpenTabs.has(thread))return;
    const activeMode=assistantReadingMode();
    if(activeMode!==readingMode || submission.project!==assistantProjects.get(thread) || (['page','selection','workspace'].includes(readingMode) && editor!==scoutCurrentEditor()))
      inputError='The page or reading scope changed before I could start. Which file should I use?';
    assistantSubmitting.delete(thread);
    await runAssistantMessage(value,submission,inputError,!!queued);
  }
  catch(error){
    if(assistantThreadId===thread)$('assistant-status').textContent=scoutErrorMessage(error);
  }finally{
    if(assistantSubmitting.get(thread)===submission)assistantSubmitting.delete(thread);
    if(!submission.voice && thread===assistantThreadId && !assistantRequests.has(thread))
      renderAssistantProgress($('assistant-thread'));
    // Restore an unsaved submission without overwriting a newer draft.
    if(!submission.voice && !submission.saved && (submission.prompt || submission.attachments.size) && assistantOpenTabs.has(thread)){
      const here=assistantThreadId===thread;
      const draft=here?{prompt:$('assistant-prompt').value,attachments:assistantAttachments}:assistantDrafts.get(thread);
      if(!queued && draft?.prompt.trim()===submission.prompt && !draft.attachments.size && !assistantUploadQueues.has(draft.attachments)){
        for(const [key,source] of submission.attachments)draft.attachments.set(key,source);
        if(here)refreshAssistantContext();
      }else{
        assistantQueues.set(thread,[submission,...(assistantQueues.get(thread)||[])]);
        saveScoutQueue(thread);
        if(here)renderAssistantQueue();
      }
    }
    if(assistantThreadId===thread)updateAssistantSend();
    releaseScoutCallPane();
  }
}

async function runAssistantMessage(value,submission,inputError,queued) {
  const submittedPrompt = value.trim();
  const conversation=assistantConversation();
  const priorMessages=conversation?.content.filter(scoutAvailableHistory) || [];
  const resume=isScoutResumePrompt(submittedPrompt)&&scoutResumePoint(priorMessages);
  const unfinished=resume?.original || (isScoutResumePrompt(submittedPrompt) ? unfinishedScoutMessage(priorMessages) : null);
  // Keep the saved message captionless. Only inference needs a text turn.
  const attachmentOnly=(!submittedPrompt && submission.attachments.size>0) ||
    Boolean(unfinished && !unfinished.text && unfinished.sources?.length);
  const fullPrompt=attachmentOnly?'Review the attached material.':unfinished?.text || submittedPrompt;
  // Large pasted scripts can contain commands as data. Skip immediate command
  // shortcuts and deliver the complete turn as a user instruction to inference.
  const longInput=fullPrompt.length>4000;
  const prompt=longInput?'Read the full request.':fullPrompt;
  if (!fullPrompt) return;
  if (fullPrompt.length > scoutPromptLimit) {
    $('assistant-status').textContent = scoutPromptLimitNotice;
    return;
  }
  let contextEditor = scoutCurrentEditor();
  const readingMode = assistantReadingMode();
  const useSelection=!attachmentOnly && readingMode==='selection';
  let scope = attachmentOnly ? null : assistantScope();
  if(scope?.mode==='workspace' && submission.voice?.live){
    const page=submission.voice.live.context();
    if(page){
      // Never apply a call follow-up to an unrelated editor behind the call.
      // Re-resolve the visible file against this turn's allowed workspace.
      const {fileId,worksheet,...visible}=page;
      const item=fileId && scope.items?.find(f=>f.id===fileId);
      contextEditor=item && submission.voice.live.editor?.(item.id);
      scope={...scope,...visible,item:contextEditor?.readFile() || item,worksheet,pageSnapshot:undefined};
    }
  }
  if(scope?.mode==='workspace' && submission.voice?.mailPage){
    const page=submission.voice.mailPage();
    if(page)scope={...scope,...page};
  }
  const attached = [...submission.attachments.values()].map(source=>({...source}));
  if(unfinished?.sources?.length && !attached.length){
    for(const source of unfinished.sources){
      const file=source.fileId && files.find(file=>file.id===source.fileId && !file.trash);
      if(source.reattach || (source.fileId && !file)){
        inputError='Reattach '+source.name+' before retrying.';
        break;
      }
      attached.push({...source,key:file?.id || 'upload:'+source.name,file,text:file ? assistantFileText(file) : source.text});
    }
  }
  if(useSelection && attached.length){
    inputError='Remove the attachments to work on the Office selection.';
  }
  const selectedScope=assistantProjects.get(assistantThreadId) || 'current';
  const previous=priorMessages.at(-1);
  const prior=previous?.role==='assistant' && !previous.retryable && previous.replyTo &&
    priorMessages.findLast(m=>m.role==='user' && m.id===previous.replyTo && m.scopeId===selectedScope)?.text;
  const {model,fallbackModel,reasoningEffort,automatic:automaticEffort}=assistantRoute(fullPrompt,{attachmentCount:attached.length,prior,hasVisual:attached.some(item=>item.image)});
  const skills=chatSkills(assistantThreadId);
  const agent=chatAgent(assistantThreadId);
  const guided=Boolean(agent || skills.length);
  let modelPrompt=fullPrompt;
  if(agent) {
    if(model==='local')inputError='Choose a connected model to chat with '+agent.name+', or switch this chat to Scout for built-in actions.';
    modelPrompt=chatAgentPrompt(agent,skills,fullPrompt);
    if(modelPrompt.length>scoutPromptLimit)inputError='The request and this agent’s instructions exceed the model input limit. Shorten the instructions or detach a skill.';
  } else if(skills.length) {
    if(model==='local')inputError='Choose a connected model to use attached skills, or detach them for built-in actions.';
    modelPrompt=skillChatPrompt(skills,fullPrompt);
    if(modelPrompt.length>scoutPromptLimit)inputError='The request and attached skills exceed the model input limit. Shorten the instructions or detach a skill.';
  }
  const sheetFollowup=/^(?:(?:please|(?:can|could|would) (?:you|u))\s+)*(?:build|create|make|put|convert|export|move|do|rebuild)\s+(?:it|that|this|(?:the |that |this )?(?:dashboard|report))\s+(?:in|on|as|to|into)\s+(?:(?:a|an|the|google|synchronous|new)\s+)*(?:sheets?|spreadsheet|workbook|excel)(?:\s+(?:with|w\/?)\s+(?:multi[- ]?page|(?:multiple|separate|different)\s+(?:pages|tabs|worksheets|sheets)))?(?:\s+(?:instead|please))?[.!?]*$/i.test(prompt);
  const receipt=sheetFollowup && !useSelection && !attached.length &&
    priorMessages.findLast(message=>message.role==='assistant' && message.links?.some(link=>!link.record));
  const priorReports=(receipt?.links || []).filter(link=>!link.record).map(link=>
    files.find(file=>file.id===link.id && file.type==='Chart' && !file.trash)).filter(Boolean);
  const priorReport=priorReports.length===1 ? priorReports[0] : null;
  const refersToAttachment=/\b(?:attached (?:file|sheet|document|spreadsheet)|attachment|uploaded (?:file|sheet|document)|same file)\b/i.test(prompt);
  // Resolve "send it" against the visible answer before considering older
  // uploads. Take the snapshot before saving a new prompt redraws the plot.
  const latestReply=priorMessages.at(-1);
  const shareReply=!useSelection && !attached.length && !unfinished && !refersToAttachment &&
    /\b(?:send|forward|share|message|email|text|attach|both)\b/i.test(prompt);
  const chartImages=shareReply?scoutInline.chartImages(latestReply):[];
  const hasReplyFiles=chartImages.length || (shareReply && scoutReplyFileIds(latestReply).length);
  if(!hasReplyFiles && !priorReport && !useSelection && !attached.length && (refersToAttachment || (scope && scope.mode!=='page' && /\b(it|them|that|those|attached|previous|same)\b/i.test(prompt)))){
    const receipt=priorMessages.at(-1);
    if(model==='local' && scope && !scope.item && receipt?.role==='assistant' && !/\b(attached|previous|same)\b/i.test(prompt)){
      for(const link of (receipt.links || []).filter(l=>!l.record).slice(-4)){
        const file=scope?.items?.find(f=>f.id===link.id && !f.trash);
        if(file)attached.push({key:file.id,name:file.name,file,text:assistantFileText(file)});
      }
    }
    const previous=priorMessages.findLast(m=>m.role==='user' && m.scopeId===selectedScope && m.sources?.length);
    for(const source of attached.length?[]:(previous?.sources || [])) {
      if(source.fileId) {
        const file=refersToAttachment?scoutStoredFile(source.fileId):scope?.items?.find(f=>f.id===source.fileId && !f.trash);
        if(file && (refersToAttachment || model==='local'))attached.push({key:file.id,name:file.name,file,text:assistantFileText(file)});
      } else if(!source.reattach) attached.push({key:'upload:'+source.name,name:source.name,text:source.text,matrix:source.matrix,fileType:source.fileType,plugin:source.plugin});
      else if(model==='local')inputError='Reattach '+source.name+' to use its full dataset again.';
    }
  }
  const inlineKind=attachmentOnly?'answer':!useSelection && !resume && !guided ?
    (submission.voice?.live?scoutInline.callIntent(prompt,submission.voice.live):scoutInline.intent(prompt)):null;
  let artifactType = inlineKind?null:assistantArtifactType(prompt);
  const sampleFinancialDashboard = !inlineKind && model==='local' && !useSelection && !attached.length &&
    /^(?:(?:please|(?:can|could|would) (?:you|u)|help me)\s+)*(?:build|create|make|generate)(?: me)? (?:an? )?(?:(?:entire|full|complete) )?(?:mock|sample|demo) (?:financial|finance) dash?b(?:oa|ao)rd\b/i.test(prompt.replace(/\s+/g,' '));
  if(sampleFinancialDashboard)artifactType='Chart';
  if (model==='local' && attached.some(source=>source.image)) {
    inputError='Choose a connected model to read image or video attachments.';
  }
  const project=assistantProject(selectedScope);
  const parent=scope?.parent ?? project?.id ?? scope?.item?.parent ?? null;
  const draftParent = assistantDraftParents.get(assistantThreadId);
  const agentRun = assistantAgentRuns.get(assistantThreadId);
  const title=attachmentOnly ? attached[0]?.name || 'Attachment' : prompt;
  const thread = assistantConversation() || {...create('Chat',agentRun?.title || title.replace(/\s+/g,' ').slice(0,80)),id:assistantThreadId,assistantChat:true,
    ...(agentRun?{agentRun:'manual'}:{}),
    parent:files.some(file=>file.id===draftParent && isContainer(file) && !file.trash) ? draftParent : null};
  const id = thread.id;
  assistantThreadId = id;
  const request=new AbortController();
  request.thread=thread;
  scoutTimeline.trace(request);
  request.submission=submission;
  request.directions=submission.directions;
  request.prompt=submittedPrompt;
  request.attachmentOnly=attachmentOnly;
  request.autoApprove=!attachmentOnly && submission.autoApprove && scoutAutoApproval();
  request.model=model;
  request.fallbackModel=fallbackModel;
  request.reasoningEffort=reasoningEffort;
  request.automaticEffort=automaticEffort;
  request.scopeMode=readingMode;
  request.dataWorkspace=currentMessagesWorkspace();
  request.scopeProject=selectedScope;
  request.scopeEditor=contextEditor;
  request.project=project?.id || scope?.readRoot || null;
  request.destination=parent;
  request.versions=new Map();
  request.events=new Map();
  request.rooms=new Map();
  request.cloudEvents=new Map();
  request.mailItems=new Map();
  request.mailProviders=new Set();
  if(chartImages.length && !inlineKind)request.chatCharts=scoutInlineChartFiles(latestReply,request,chartImages);
  let committed=false,timeoutRecorded=false;
  assistantRequests.set(id,request);
  try {
    if (!writeAssistantMessage(thread,'user',submittedPrompt,{scopeId:selectedScope,contextLabel:scope?.mode==='workspace'?'':scope?.label || '',attachmentNames:attached.map(s=>s.name),
      ...(submission.voice && {scoutCall:true}),
      attachments:[...submission.attachments.values()],sources:scoutTurnSources(attached)})) {
      throw Error('Scout couldn’t save your message. Check workspace sync and try again.');
    }
    if(submission.voice)submission.voice.promptId=request.promptId;
    // Keep the draft until the overflow store confirms the write. No tools or
    // external actions should run for an unsaved request.
    const saving=workspaceStorage.flushFiles?.();
    if(saving){
      try{await saving;}
      catch{
        request.promptId=null;
        throw Error(fileStorageWarning);
      }
    }
    assistantNewTabs.delete(id);
    assistantHomeTabs.delete(id);
    assistantDraftParents.delete(id);
    const history=assistantConversation(id).content.filter(m=>!m.retryable && scoutAvailableHistory(m)).slice(-80).map((message,index,messages)=>{
      let text=messageText(message);
      if(index<messages.length-1 && message.attachmentNames?.length)text+='\nAttached: '+message.attachmentNames.join(', ');
      return {role:message.role==='assistant'?'assistant':'user',content:text.slice(0,message.role==='assistant'?12000:scoutPromptLimit)};
    });
    history.at(-1).content=modelPrompt;
    submission.saved=request.saved=true;
    if(assistantThreadId===id){
      if(!queued && $('assistant-prompt').value.trim()===submittedPrompt)$('assistant-prompt').value='';
      refreshAssistantContext();
      updateAssistantSend();
      $('assistant-status').textContent='';
    }else if(!queued && assistantDrafts.get(id)?.prompt.trim()===submittedPrompt)assistantDrafts.get(id).prompt='';
    request.signal.throwIfAborted();
    if(request.pauseGate)await scoutRuns.checkpoint(request);
    if(inputError)throw Error(inputError);
    if(!guided && !useSelection && !attached.length && !resume && scoutAsksAboutSend(fullPrompt)){
      if(!writeAssistantMessage(assistantConversation(id),'assistant',scoutSendStatus(priorMessages),{finalAnswer:true}))
        throw Error('Could not save the reply.');
      return;
    }
    request.inlineKind=inlineKind;
    // Use the same pure calculations in typed and spoken turns regardless of
    // the configured provider. Selections, files and guided work keep their context.
    const standalone=!guided && !useSelection && !attached.length && !unfinished && !resume;
    if(standalone){
      const directory=!agent ? scoutCatalog.answer(fullPrompt,pluginApps) : undefined;
      const computed=directory??scoutUtilities.answerTurn(fullPrompt,scoutLocalHistory(request));
      if(computed!==undefined){
        if(!writeAssistantMessage(assistantConversation(id),'assistant',computed,{finalAnswer:true,localExchange:readingMode}))throw Error('Could not save the reply.');
        return;
      }
    }
    // Quoted options, rewrite inputs and source code are data.
    if(model==='local' && standalone &&
       (scoutLocalRewrite(fullPrompt,request) ||
        /^(?:(?:give|show|return|what is) (?:the )?)?python repr(?:esentation)? of\s+/i.test(fullPrompt) ||
        /\n(?:choices|options):\s*\n\(A\) [\s\S]+\n\(B\) /i.test(fullPrompt) ||
        /^(?:please )?(?:(?:put|rewrite|change|convert) (?:this|the following)(?: sentence)? (?:in|into|to) (?:the )?(?:active|passive) voice(?:,? (?:keeping|preserving) the meaning)?|(?:edit|correct|fix) (?:only )?(?:the )?(?:verb(?: to agree with the subject)?|grammar|spelling|punctuation)):\s+\S/i.test(fullPrompt) ||
        /^(?:in (?:js|javascript),? )?what (?:does|will) this (?:javascript|js) (?:expression|snippet|code) (?:return|evaluate to)\?\s*\S/i.test(fullPrompt) ||
        /^what (?:does|will|would)\b[^\n]*\breturn\b[^\n]*\n\s*(?:\x60{3}(?:python|py)?\s*\n)?def [a-z_]\w*\(/i.test(fullPrompt) ||
        /^(?:predict|what is|what does|find)\b[^\n]*(?:output|return value|print)[\s\S]*\n/i.test(fullPrompt))){
      if(!localReasoningAvailable)throw Error('Choose a reasoning model in Settings → Chat to answer this question.');
      const literal=/^(?:(?:give|show|return|what is) (?:the )?)?python repr(?:esentation)? of\s+/i.test(fullPrompt);
      const answer=await scoutLocalTurn(request,literal?scoutUtilities.concise(fullPrompt):fullPrompt);
      if(!writeAssistantMessage(assistantConversation(id),'assistant',answer,{finalAnswer:true,localExchange:readingMode}))throw Error('Could not save the reply.');
      return;
    }
    const media=!submission.voice?.live?.visual && !guided && !useSelection && !attached.length && !unfinished && !resume && scoutMedia.intent(fullPrompt);
    if(media){
      setAssistantProgress(request,media.video?'Rendering video':'Drawing image');
      const output=media.provider?await scoutMedia.renderProvider(media,request):await scoutMedia.generate(media,model,request.signal);
      request.signal.throwIfAborted();
      if(request.pauseGate)await scoutRuns.checkpoint(request);
      const latest=assistantConversation(id);
      if(!latest)return;
      const caption=media.provider?(media.video?'Here’s your video.':'Here’s your image.'):
        media.video?'Here’s your silent animation.':'Here’s your illustration.';
      let cached;
      if(!writeAssistantMessage(latest,'assistant',caption,{generatedMedia:true,finalAnswer:true,
        onAttachmentSave:promise=>{cached=promise;},
        attachments:[output],attachmentNames:[output.name],sources:[{name:output.name,reattach:true}]}))
        throw Error('Could not save the graphic in this chat.');
      if(submission.voice?.live)submission.voice.live.media=output;
      // A reload as soon as the turn ends must not race the IndexedDB commit.
      // Bound the wait if the browser cannot open its local cache.
      let timer;
      try{
        const saved=await Promise.race([cached,new Promise(resolve=>{timer=setTimeout(()=>resolve(false),3000);})]);
        if(!saved && assistantThreadId===id)$('assistant-status').textContent='Download this file before reloading. Local storage hasn’t confirmed the save.';
      }finally{clearTimeout(timer);}
      return;
    }
    if(model==='local' && !guided && !useSelection && !attached.length && !resume){
      const answer=unfinished?scoutUtilities.answerTurn(fullPrompt,scoutLocalHistory(request)):undefined;
      const story=!answer && !unfinished && readingMode==='off' && scoutStandaloneQuestion(fullPrompt) && scoutQuantityStory(fullPrompt) && !scoutBackgroundAssignment(fullPrompt);
      if(answer || story){
        const result=answer ?? await scoutLocalTurn(request,fullPrompt);
        if(!writeAssistantMessage(assistantConversation(id),'assistant',result,{finalAnswer:true,localExchange:readingMode}))throw Error('Could not save the reply.');
        return;
      }
    }
    if(longInput && model==='local')throw Error('I saved the full request. Choose a connected model in Settings → Chat to work through a long script.');
    // A delegated assignment must not fall through to immediate send, edit or
    // calendar shortcuts because it happens to contain one of those verbs.
    if(!resume && !guided && scoutBackgroundAssignment(prompt)){
      const receipt=await scoutWorkCommand(prompt,request,scope,attached);
      if(request.pauseGate)await scoutRuns.checkpoint(request);
      if(!writeAssistantMessage(assistantConversation(id),'assistant',receipt))
        throw Error('The job was submitted but I couldn’t save its receipt.');
      return;
    }
    const dataOnly=attached.length && !useSelection && !resume && !guided && !unfinished &&
      model==='local' && scoutRequestedData(prompt,attached).length>0;
    if((!attached.length || dataOnly) && !useSelection && !resume && !guided){
      if(!attached.length && scoutFileAudit.matches(prompt)){
        await scoutFileAudit.scan(request,scope,prompt);
        return;
      }
      const answer=(!agent && !unfinished && await scoutReferenceAnswer(prompt,request,scope,model,priorMessages.at(-1))) ||
        (!attached.length && (await scoutAccountAnswer(prompt,scope,request) ||
          (model==='local' && await scoutLocalInbox(prompt,history,scope,request))));
      if(answer){
        if(request.pauseGate)await scoutRuns.checkpoint(request);
        if(!writeAssistantMessage(assistantConversation(id),'assistant',answer,{finalAnswer:true,referenceQuery:request.referenceQuery,referenceClarification:request.referenceClarification}))throw Error('Could not save the reply.');
        return;
      }
    }
    const projection=scoutInline.isData(inlineKind) && !attached.length && scoutInline.growth(prompt,inlineKind);
    if(projection){
      if(!writeAssistantMessage(assistantConversation(id),'assistant',projection,{inlineKind,finalAnswer:true}))throw Error('Could not save the reply.');
      return;
    }
    if(resume){
      request.outputs=scoutCheckOutputs(resume.point,scope,request);
      request.checkpoint=resume.point;
      history.at(-1).content+='\nResume the assignment. These files were verified in storage. Do not repeat finished steps. Use the completed receipts and verify remaining outputs.';
    }
    const actionsEnabled=assistantActionsEnabled();
    const directCommand=!inlineKind && !useSelection && !guided;
    const followup=directCommand && !attached.length && !unfinished && scoutFileFollowup(prompt,priorMessages,request);
    if(followup){
      const reply=await scoutSendReplyFiles(followup,request,scope);
      request.committing=false;
      request.applied=!!request.notificationTarget;
      if(!writeAssistantMessage(assistantConversation(id),'assistant',reply,{notificationTarget:request.notificationTarget}))
        throw Error('Could not save the reply. Check Messages before trying again.');
      return;
    }
    const email=directCommand && !attached.length && scoutSendEmailCommand(prompt);
    if(email){
      const reply=await scoutExternal(email,request);
      request.committing=false;
      request.applied=true;
      if(!writeAssistantMessage(assistantConversation(id),'assistant',reply,{notificationTarget:request.notificationTarget}))throw Error('The email was sent but the receipt was not saved.');
      return;
    }
    const invite=directCommand && scoutCalendarInvite(prompt);
    if(invite){
      scoutCheckRequest(request);
      const accounts=await getCalendarAccounts();
      const providers=Object.keys(calendarNames).filter(key=>accounts[key]?.connected);
      const provider=providers.includes(cloudCalendars.destination)?cloudCalendars.destination:providers.length===1?providers[0]:null;
      if(!provider)throw Error(providers.length?'Select a calendar in Create events in before inviting guests.':'Connect Google Calendar or Outlook to invite guests.');
      const reply=await scoutExternal({...invite,provider},request);
      request.committing=false;
      request.applied=true;
      if(!writeAssistantMessage(assistantConversation(id),'assistant',reply,{notificationTarget:request.notificationTarget}))throw Error('The event was created but the receipt was not saved.');
      return;
    }
    const appAction=directCommand && !attached.length && scoutAppCommand(prompt);
    if(appAction){
      const reply=await scoutAppAction(appAction,request,scope);
      if(!writeAssistantMessage(assistantConversation(id),'assistant',reply,{appTarget:request.appTarget}))throw Error('Could not save the reply.');
      return;
    }
    const memoryReply=!inlineKind && (await scoutMemoryCommand(prompt,request.project,request) ||
      await scoutMonitorCommand(prompt,request,scope) ||
      await scoutWorkCommand(prompt,request,scope,attached));
    if(memoryReply){
      writeAssistantMessage(assistantConversation(id),'assistant',memoryReply);
      return;
    }
    if(priorReport){
      if(!actionsEnabled)throw Error('Enable workspace actions in Settings to create a spreadsheet.');
      const source=priorReport,report=source.content;
      if(!report?.columns?.length || !report?.rows?.length)throw Error('This dashboard has no saved data to put in Sheets.');
      scoutCheckRequest(request);
      setAssistantProgress(request,'Building the spreadsheet');
      request.signal.throwIfAborted();
      request.committing=true;
      request.artifactId=crypto.randomUUID();
      syncAssistantConversation();
      const content=scoutReportWorkbook(report);
      const file={...create('Sheet',source.name+' Workbook',content),id:request.artifactId,parent};
      if(!save([...files,file]))throw Error('Could not save the spreadsheet.');
      committed=true;
      if(!writeAssistantMessage(assistantConversation(id),'assistant',
        'Created '+file.name+' with the source data and a worksheet for each dashboard page.',
        {links:[{id:file.id,name:file.name}],edits:[{after:file}]}))throw Error('The spreadsheet was saved. Open it from Sheets.');
      if(window.betaAccount)await betaFlush();
      return;
    }
    // Literal text in a note, draft or quoted title cannot request a folder import.
    const instruction=prompt.replace(/"[^"\n]*"|“[^”\n]*”/g,' ');
    if(!inlineKind && !useSelection && /\b(?:build|create|make|refresh|update|rebuild)\s+(?:(?!from\b|into\b|in\b|for\b|with\b)[\w-]+\s+){0,5}(?:folder|project)\b/i.test(instruction)){
      const sources=(await assistantSources(prompt,scope,attached,request)).filter(s=>s.matrix || s.file?.type==='Sheet');
      if(sources.length>1)throw Error('Choose one source worksheet or CSV for the folder.');
      if(sources.length){
        setAssistantProgress(request,'Building the folder from '+sources[0].name);
        await scoutDataProject(prompt,sources[0],parent,id,request);
        if(assistantThreadId===id)$('assistant-status').textContent='';
        return;
      }
    }
    if(!inlineKind && !useSelection && !attached.length && scoutFinanceIntent(prompt)){
      setAssistantProgress(request,'Building the financial folder');
      await buildScoutFinanceProject(prompt,parent,id,request);
      if(assistantThreadId===id)$('assistant-status').textContent='';
      return;
    }
    const grant=!inlineKind && scoutGrantCommand(prompt);
    const chartDeck=artifactType==='Slide' && /\bcharts?\b/i.test(prompt);
    if(chartDeck && !useSelection && contextEditor?.type==='Sheet' && scope?.item?.type==='Sheet' && !attached.length){
      if(!actionsEnabled)throw Error('Enable workspace actions in Settings to create a presentation.');
      const current=contextEditor.readFile();
      setAssistantProgress(request,'Reading charts in '+current.name,{views:scoutAttachmentViews.viewRefs(request,[{file:current}])});
      const source=contextEditor.dirty() || !current.officeBlob?await contextEditor.saveForInsertion():current;
      if(source.officeExtension==='xlsx'){
        const worksheet=prompt.match(/(?:tab|worksheet)\s+["“]([^"”]+)["”]/i)?.[1];
        const visuals=await workbookSlideCharts(await savedOfficeBlob(source),worksheet);
        if(visuals.length){
          scoutCheckRequest(request);
          setAssistantProgress(request,'Creating the slide deck');
          request.signal.throwIfAborted();
          if(!assistantConversation(id))return;
          if(!assistantActionsEnabled())throw Error('Workspace actions are turned off in Settings.');
          request.committing=true;request.artifactId=crypto.randomUUID();syncAssistantConversation();
          const name=source.name+' chart review', subtitle=visuals.length+' editable '+(visuals.length===1?'chart':'charts')+' from '+(worksheet || source.name);
          const record={...create('Slide',name,[[name,subtitle,'cover','',{background:'#000000',color:'#F3F3F3'}]]),id:request.artifactId,parent};
          const deck=await saveReportArtifact(record,undefined,visuals);
          committed=true;
          if(/\b(export|download)\b/i.test(prompt))downloadFile(deck.name+'.pptx',officeMime+nativeExport.Slide[2],await savedOfficeBlob(deck));
          const reply='Created “'+name+'” with a cover and '+visuals.length+' editable chart '+(visuals.length===1?'slide':'slides')+'.';
          if(!writeAssistantMessage(assistantConversation(id),'assistant',reply,{links:[{id:deck.id,name:deck.name}],edits:[{after:deck,detail:subtitle}]}))throw Error('Could not save the reply.');
          if(assistantThreadId===id)$('assistant-status').textContent='';
          return;
        }
      }
    }
    const pivotPlan=!inlineKind && !chartDeck && !useSelection && contextEditor?.type==='Sheet' && scoutPivotPlan(prompt,attached);
    if(pivotPlan){
      setAssistantProgress(request,'Building pivot charts');
      if(!actionsEnabled || !contextEditor.buildScoutPivot)throw Error('Enable workspace actions and open the workbook for editing to build pivot charts.');
      await scoutApproveChange(request,'Build pivot charts in “'+contextEditor.readFile().name+'”?');
      if(contextEditor!==scoutCurrentEditor())throw Error('Your active workbook changed. Try again.');
      request.committing=true;syncAssistantConversation();
      const before=scoutStoredFile(contextEditor.routeFile.id),unavailable=contextEditor.dirty() || !before;
      const {file,result}=await contextEditor.buildScoutPivot(pivotPlan);
      committed=true;
      const change=pivotPlan.change;
      const totals=change?' The '+pivotPlan.headers[change.column]+' total changed from '+result.before+' to '+result.after+'.':'';
      const reply='Built '+result.count+' pivot '+(result.count===1?'chart':'charts')+' in “'+file.name+'” and refreshed the PivotTable.'+totals+(pivotPlan.download?' Exported the XLSX workbook.':'');
      if(!writeAssistantMessage(assistantConversation(id),'assistant',reply,{links:[{id:file.id,name:file.name}],edits:[{before,after:file,detail:reply,unavailable}]}))throw Error('Could not save the reply.');
      if(assistantThreadId===id)$('assistant-status').textContent='';
      return;
    }
    if(!inlineKind && !useSelection && boardPackIntent(prompt)){
      await runScoutBoard({scope,attached,prompt,request,id,grant});
      return;
    }
    if(!useSelection && grant){
      await runScoutGrant(grant,scope,attached,request,id);
      return;
    }
    if(useSelection){
      if(!contextEditor?.readScoutSelection)throw Error('Open a supported Office editor and select the content you want Scout to work on.');
      setAssistantProgress(request,'Reading the selection');
      const target=await contextEditor.readScoutSelection(request.signal);
      const selectedData=target.kind==='text'?target.text:target.rows;
      if(JSON.stringify(selectedData).length>12000)throw Error('Select a smaller section to work on.');
      const literal=/^(?:please )?(replace (?:the )?selection with|set (?:the )?selected cells to)\s+([\s\S]+)$/i.exec(prompt);
      if(literal && /^set\b/i.test(literal[1]) && target.kind!=='cells')
        throw Error('Select cells in a spreadsheet to use that command.');
      let result;
      if(literal && (model==='local' || /^["“][\s\S]*["”]$/.test(literal[2]))){
        const value=literal[2].replace(/^["“]([\s\S]*)["”]$/,'$1');
        result={selectionEdit:{replacement:target.kind==='cells'?target.rows.map(row=>row.map(()=>value)):value}};
      }else if(model==='local'){
        result={text:'To make a direct edit, say “Replace selection with” followed by the text or cell value. Connect a model to ask Scout to rewrite or analyze what you selected.'};
      }else {
        result=await assistantModelReply({model,history,scope,sources:[],request,selection:target});
      }
      request.signal.throwIfAborted();
      const latest=assistantConversation(id);
      if(!latest)return;
      let reply=result.text,selectionChange;
      if(result.selectionEdit){
        if(!assistantActionsEnabled())throw Error('Enable workspace actions in Settings to edit the selection.');
        if(scoutCurrentEditor()!==contextEditor || assistantReadingMode()!=='selection')
          throw Error('The editor or context changed. Select the content again and retry.');
        const {replacement}=result.selectionEdit;
        if(target.kind==='cells' ? !Array.isArray(replacement) || replacement.length!==target.rows.length ||
          replacement.some((row,i)=>!Array.isArray(row) || row.length!==target.rows[i].length ||
            row.some(cell=>typeof cell!=='string' || cell.length>2000)) :
          typeof replacement!=='string' || !replacement.length || replacement.length>12000)
          throw Error('The replacement did not match the selected content.');
        await scoutApproveChange(request,'Replace the selection in “'+scope.label+'”?');
        if(contextEditor!==scoutCurrentEditor())throw Error('Your active file changed. Select the content again.');
        request.committing=true;
        syncAssistantConversation();
        const before=scoutStoredFile(contextEditor.routeFile.id),unavailable=contextEditor.dirty() || !before;
        await contextEditor.applyScoutSelection(target,replacement);
        if(scoutOwner(contextEditor.routeFile.id)!==window)scoutSyncFiles();
        const after=scoutStoredFile(contextEditor.routeFile.id);
        if(after)selectionChange={before,after,unavailable,detail:target.kind==='cells'?'Updated selected cells':'Replaced selected text'};
        committed=request.applied=true;
        reply='Updated and saved the selection in “'+scope.label+'”.';
      }
      const details=request.webCitations?{webCitations:request.webCitations}:{};
      const edited=result.selectionEdit && contextEditor.routeFile;
      if(edited?.id)details.links=[{id:edited.id,name:scope.label}];
      if(selectionChange)details.edits=[selectionChange];
      if(!writeAssistantMessage(assistantConversation(id) || latest,'assistant',reply,details))throw Error('Could not save the reply.');
      if(assistantThreadId===id)$('assistant-status').textContent='';
      return;
    }
    // Only local, versioned writes without connector effects qualify for resumption.
    function progressPoint(continuing,records,links){
      const keys=[...(request.checkpoint?.keys||[]),...(continuing?.keys||[])];
      if(continuing && ['workspace','folder'].includes(scope?.mode) && !guided && !attached.length &&
        !request.externalAttempt && !request.appEdits?.length && !request.noResume && links.length && keys.length<=96){
        const ids=new Set([...(request.checkpoint?.outputs||[]),...links].map(r=>r.id));
        const outputs=records.filter(f=>ids.has(f.id)).map(({id,updated})=>({id,updated}));
        if(outputs.length===ids.size && outputs.every(o=>Number.isFinite(o.updated)))
          return {prompt:request.checkpoint?.prompt||request.promptId,mode:scope.mode,root:scope.readRoot||null,
            project:request.project,keys,outputs,plan:continuing.plan};
      }
      request.noResume=true;
    }
    request.buildFile=async(type,instruction,inputs,draft,continuing)=>{
      scoutCheckRequest(request);
      if(parent && !isContainer(scoutStoredFile(parent) || {}))throw Error('The selected folder is no longer available.');
      setAssistantProgress(request,sampleFinancialDashboard?'Building the financial dashboard':
        ({Doc:'Creating the document',Slide:'Creating the slide deck',Sheet:'Building the spreadsheet',Chart:'Building the chart',Form:'Creating the form',Note:'Writing the note'})[type]);
      request.committing=true;
      syncAssistantConversation();
      request.artifactId=crypto.randomUUID();
      const result=await assistantBuildArtifact(type,instruction,inputs,parent,draft,request.artifactId,sampleFinancialDashboard);
      await workspaceStorage.flushFiles?.();
      setAssistantProgress(request,'Checking the saved file');
      const file=scoutStoredFile(request.artifactId);
      const saved=JSON.parse(workspaceStorage.getItem('synchronous.files') || '[]').find(row=>row.id===request.artifactId);
      if(!file || file.trash || file.type!==type || file.name!==result.name || file.updated!==result.updated || !sameScoutValue(saved,file)){
        if(!request.run)scoutTimeline.finish(request,'Saved file could not be verified',true);
        throw Error('Scout could not verify the saved file. Check the workspace before continuing.');
      }
      if(!request.run)scoutTimeline.finish(request,'Verified the saved file');
      submission.voice?.live?.saved?.(file);
      if(continuing){
        const links=[{id:file.id,name:file.name}];
        const checkpoint=progressPoint(continuing,files,links);
        if(!writeAssistantMessage(assistantConversation(id),'assistant','Created '+file.name+'.',{links,edits:[{after:file}],checkpoint}))
          throw Error('The file was saved but Scout could not record its progress.');
        request.checkpoint=checkpoint;
        request.applied=true;
        (request.createdIds??=new Set()).add(file.id);
        await workspaceStorage.flushFiles?.();
        request.committing=false;
        delete request.artifactId;
      }
      return file;
    };
    request.execute=async actions=>{
      scoutCheckRequest(request);
      if(actions.some(action=>action.action==='draft_email')){
        validateAssistantActions(actions);
        const reviewed=[];
        for(const action of actions){
          if(action.action!=='draft_email'){reviewed.push(action);continue;}
          const draft=scoutEmailDraft(action);
          const {to,subject,body}=await scoutApprove(request,draft.summary(draft.values),'Save draft',{draft,allowAuto:true});
          scoutCheckRequest(request);
          reviewed.push({...action,to,subject,body});
        }
        actions=reviewed;
      }
      const creation=actions.length===1 && ['write_file','create_file','create_note','create_folder'].includes(actions[0].action) ? actions[0] : null;
      setAssistantProgress(request,creation?'Creating '+creation.name:'Applying workspace changes');
      const attachMeetingRooms=(workspaceHasServer || window.briqNativeMeetings) && actions.some(action=>action.action==='schedule_meeting');
      if(attachMeetingRooms)await loadSynchronousMeetingOrigin(request.signal);
      request.signal.throwIfAborted();
      if(!assistantConversation(id))return;
      if(!assistantActionsEnabled())throw Error('Workspace actions are turned off in Settings.');
      const previous=priorMessages.findLast(m=>m.role==='assistant' && m.links?.some(l=>!l.record));
      const last=previous?.links.filter(l=>!l.record).at(-1)?.id;
      const planSnapshot=files,recordSnapshot=workspaceRecords;
      const visible=request.outputs?{...scope,items:[...(scope?.items || []),...request.outputs]}:scope;
      const prepare=()=>prepareAssistantActions(actions,visible || (project ? {parent:project.id} : null),attached,last,request.events,request);
      let plan=prepare();
      if(submission.voice?.live?.linkChart && actions.some(a=>a.action==='write_file' && a.fileType==='Chart')){
        await submission.voice.live.linkChart(plan);
        scoutCheckRequest(request);
        if(planSnapshot!==files || recordSnapshot!==workspaceRecords)plan=prepare();
      }
      if(plan.cancelled.length){
        await scoutApprove(request,plan.preview+'\nThis will not send cancellations.\n'+plan.cancelled.map(r=>r.title+' · '+r.when).join('\n'),'Remove');
        scoutCheckRequest(request);
        if(planSnapshot!==files || recordSnapshot!==workspaceRecords){
          // A background autosave can refresh files during calendar confirmation.
          // Only rebase pure cancellations, and only for exactly the reviewed events.
          if(actions.some(action=>action.action!=='cancel_event'))throw Error('The workspace changed. Try again.');
          const fresh=prepare();
          if(JSON.stringify(plan.cancelled)!==JSON.stringify(fresh.cancelled))throw Error('The event changed. Check your calendar again.');
          plan=fresh;
        }
      }else if(plan.editedIds.size){
        await scoutApproveChange(request,plan.preview,plan.summary);
        // A review can outlast an autosave. Never commit a stale file list or
        // silently retarget a reviewed command to a different file.
        if(planSnapshot!==files || recordSnapshot!==workspaceRecords){
          const fresh=prepare();
          const existingIds=new Set([...planSnapshot,...recordSnapshot].map(row=>row.id));
          const targets=p=>p.links.map(link=>existingIds.has(link.id)?link.id:null);
          if(fresh.preview!==plan.preview || JSON.stringify(targets(fresh))!==JSON.stringify(targets(plan)) ||
             fresh.editedIds.size!==plan.editedIds.size || [...fresh.editedIds].some(id=>!plan.editedIds.has(id)))
            throw Error('The items changed during review. Please check them and try again.');
          plan=fresh;
        }
      }
      const mailboxes=attached.filter(source=>source.plugin).map(source=>pluginAccountKeys.get(source.name))
        .filter(key=>['gmail','outlook'].includes(key) && pluginAccounts[key]?.connected);
      if(mailboxes.length===1){
        for(const link of plan.links){
          if(plan.records.some(record=>record.id===link.id && record.type==='draft'))link.mailbox=mailboxes[0];
        }
      }
      if(attachMeetingRooms){
        const beforeFiles=files,beforeRecords=workspaceRecords;
        for(const record of plan.records)if(record.type==='meeting'){
          record.url=newMeetingLink();
          await reserveScheduledRoom(record,request.signal);
        }
        request.signal.throwIfAborted();
        if(!assistantActionsEnabled())throw Error('Workspace actions are turned off in Settings.');
        if(files!==beforeFiles || workspaceRecords!==beforeRecords)throw Error('The workspace changed while preparing the meeting. Try again.');
      }
      if(request.submission?.listening?.size){
        const beforeFiles=files,beforeRecords=workspaceRecords;
        await scoutWaitForVoice(request);
        if(files!==beforeFiles || workspaceRecords!==beforeRecords)
          throw Error('The workspace changed during the interruption. Please check the latest version before retrying.');
      }
      scoutCheckRequest(request);
      const continuing=request.continuing;
      request.continuing=null;
      const checkpoint=progressPoint(continuing,plan.files,
        plan.records.length || plan.calendar.size || plan.openFile ? [] : plan.links);
      request.committing=true;
      commitAssistantActions(plan,assistantConversation(id),request.webCitations,checkpoint);
      request.submission?.voice?.live?.committed(plan);
      request.checkpoint=checkpoint;
      request.createdIds=plan.createdIds;
      for(const event of [...plan.records,...plan.calendar.values()]){
        if(event?.type==='meeting' || event?.type==='event')(request.changedEvents ||= new Set()).add(event.id);
      }
      request.applied=true;
      request.committing=false;
      if(window.betaAccount)await betaFlush();
      if(assistantThreadId===id){
        $('assistant-status').textContent='';
        const target=files.find(file=>file.id===plan.openFile && !file.trash);
        if(target && request.submission?.voice?.live?.handlesFile?.(target))return plan;
        if(target && window.frameElement?.id==='scout-chat-drawer')scoutHost().showNotificationTarget({fileId:target.id});
        else if(target)openWorkspaceFile(target);
        else if(plan.openFile===null)navigate('Home');
      }
      return plan;
    };
    for(const {editor} of scoutEditors()){
      const key=editor.routeFile?.id;
      if(key && editor.scoutVersion && (scope?.item?.id===key || scope?.items?.some(f=>f.id===key) || attached.some(a=>a.file?.id===key)))
        request.versions.set(key,{editor,version:editor.scoutVersion()});
    }
    const explicit=attached.filter(s=>s.file || s.matrix);
    const target=explicit.length===1?explicit[0].file:attached.length?null:scope?.item;
    const uploaded=explicit.length===1 && !target && explicit[0].matrix?explicit[0]:null;
    request.tableTarget=target?.id || uploaded?.uploadId;
    const clarification=!inlineKind && scoutTableAnswer(prompt,request.tableTarget,priorMessages.at(-1)?.tableQuestion);
    const callSheet=submission.voice?.live && target?.type==='Sheet' && scope?.item?.id===target.id && !attached.length;
    const literal=target && (clarification || !inlineKind && scoutLiteralEdit(prompt,target,callSheet?{cell:scope.selectedCell}:null));
    if(literal){
      if(target.type==='Sheet' && scope?.item?.id===target.id && scope.worksheet && !literal.worksheet)literal.worksheet=scope.worksheet;
      const file=scoutStoredFile(target.id) || (contextEditor?.isNew() && contextEditor.routeFile.id===target.id?target:null);
      if(!file)throw Error('Save the current file before editing.');
      setAssistantProgress(request,'Editing '+file.name);
      await scoutApplyEdit(file,literal,request,explicit.length?null:scope?.readRoot);
      committed=true;
      return;
    }
    const table=uploaded && (clarification || !inlineKind && scoutLiteralEdit(prompt,{type:'Sheet'}));
    if(table?.operation==='create_table'){
      scoutCheckRequest(request);
      const name=uploaded.name.replace(/\.[^.]+$/,'')+' table';
      const record={...create('Sheet',name,uploaded.matrix),parent,officeExtension:'xlsx'};
      const pkg=await editableOfficePackage(uploaded.workbook || excelPackage(record));
      const ref=await scoutSheetTable(pkg,table),blob=pkg.blob();
      const preview=await officeContext(blob,'Sheet');
      scoutCheckRequest(request);
      request.artifactId=record.id;
      const saved=await commitOfficeBlob({...record,...preview},undefined,blob,{background:true,checkBeforeSave:()=>scoutCheckRequest(request)});
      committed=true;
      if(!writeAssistantMessage(assistantConversation(id),'assistant','Created “'+name+'” with a table at '+ref+'. Your uploaded file is unchanged.',{links:[{id:saved.id,name}],edits:[{after:saved,detail:'Added table at '+ref}]}))
        throw Error('Open the new table from Sheets.');
      if(window.betaAccount)await betaFlush();
      return;
    }
    request.tableTarget=null;
    let localActions;
    try{
      if(model==='local' || /^\s*(?:(?:please|(?:can|could|would) (?:you|u))\s+)*(?:create|make|add)\s+(?:(?:me|a|an|new)\s+)*(?:blank|empty)\b/i.test(prompt)){
        localActions=inlineKind || model!=='local' && scoutInline.mixedOutput(prompt)?null:assistantLocalActions(prompt);
        if(model!=='local' && localActions?.some(a=>a.action==='append_note') && !/\bto (?:the |a )?note\b/i.test(prompt))localActions=null;
      }
    }catch(error){if(model==='local')throw error;}
    if(localActions?.some(a=>['reschedule_event','cancel_event','meeting_notes'].includes(a.action))){
      for(const a of localActions.filter(a=>a.event)){
        for(const r of workspaceRecords)if(['event','meeting'].includes(r.type) && r.title.toLowerCase()===a.event.toLowerCase())request.events.set(r.id,r);
      }
    }
    if(localActions)artifactType=null;
    if(model==='local' && !localActions && artifactType && /(?:\b(?:do not|don['’]t|never|unless|if|once|when|provided that|as soon as|instead of)\b|["“”])/i.test(prompt.replace(/"[^"\n]*"|“[^”\n]*”/g,'')))
      throw Error('Please clarify what to create. No changes were made.');
    if(!actionsEnabled && (localActions || artifactType))throw Error('Enable workspace actions in Settings to make this change.');
    // Start fresh capability discovery while preparing the question, before
    // parsing files or ranking the workspace. Never fetch account content
    // here or reuse a previous turn's permissions.
    if(model!=='local' && !localActions && !sampleFinancialDashboard && !attachmentOnly &&
       scope?.mode==='workspace' && !request.thread.agentRun && !submission.voice?.live?.visual)
      request.accountStatus=refreshPluginAccounts(request.signal);
    let chartSource;
    const linkedSheet=!guided && !artifactType && !attached.length && submission.voice?.live?.visual && inlineKind==='answer' && scoutVisuals.wholeSheet(prompt);
    if (!sampleFinancialDashboard && (linkedSheet || scoutInline.isData(inlineKind) || ['Slide','Chart'].includes(artifactType)) && !attached.length &&
        scope?.item?.type==='Sheet' && (contextEditor?.readChartWorksheet || scope.worksheet)) {
      setAssistantProgress(request,'Reading '+scope.item.name,{views:scoutAttachmentViews.viewRefs(request,[{file:scope.item}])});
      const worksheet=prompt.match(/(?:tab|worksheet)\s+["“]([^"”]+)["”]/i)?.[1];
      const tabName=worksheet || scope.worksheet;
      const {matrix,tab}=contextEditor?.readChartWorksheet?
        await contextEditor.readChartWorksheet(request.signal,tabName):
        {matrix:(await chartWorkbook(scope.item,undefined,scoutCallCalculate)).read(tabName),tab:tabName};
      const text=tab+'\n'+matrix.map(row=>row.join('\t')).join('\n').slice(0,12000);
      chartSource={file:scope.item,name:scope.item.name,text,matrix,tab};
      scope={...scope,text:[scope.parent ? scope.text : '',text].filter(Boolean).join('\n')};
    } else if (!sampleFinancialDashboard && scope?.item && contextEditor?.requestContext) {
      setAssistantProgress(request,'Reading '+scope.item.name,{views:scoutAttachmentViews.viewRefs(request,[{file:scope.item}])});
      await contextEditor.requestContext();
      if(submission.voice?.live && scope.mode==='workspace'){
        if(contextEditor!==submission.voice.live.editor(scope.item.id))throw Error('Your active file changed. Try again.');
        scope={...scope,item:contextEditor.readFile()};
      }else{
        if(contextEditor!==scoutCurrentEditor())throw Error('Your active file changed. Try again.');
        scope=assistantScope(selectedScope,readingMode);
      }
      // Office may deliver the last keystrokes while serving the context request.
      if(contextEditor.scoutVersion && scope?.item)request.versions.set(scope.item.id,{editor:contextEditor,version:contextEditor.scoutVersion()});
    }
    let sources=attached;
    if(chartSource)sources=[chartSource];
    else if(!sampleFinancialDashboard && (artifactType || model!=='local' || attached.length || scope?.item)){
      sources=await assistantSources(prompt,scope,attached,request);
    }
    if(attachmentOnly && !sources.some(source=>source.image || source.text?.trim()))
      throw Error('I couldn’t read any content. Attach a clearer copy or type your question.');
    request.signal.throwIfAborted();
    if(request.pauseGate)await scoutRuns.checkpoint(request);
    let reply, draft, artifact, actions=localActions;
    const localDisplay=submission.voice?.live?.visual && standalone && inlineKind==='answer';
    const canvas=localDisplay && scoutCanvas.local(prompt);
    const panels=canvas?[canvas]:localDisplay && scoutVisuals.localPlan(prompt);
    if(panels){
      const result=scoutVisuals.prepare(prompt,JSON.stringify(panels));
      if(result.panels){submission.voice.live.presentation=result;reply=result.text;}
    }
    if(linkedSheet && chartSource){
      const {file,matrix,tab}=chartSource;
      const result=scoutVisuals.fromSheet(matrix,file.name+' · '+tab,linkedSheet);
      if(result){
        if(!contextEditor && result.panels)result.sheet={id:file.id,tab,request:linkedSheet,stamp:file.officeBlob || file.updated};
        submission.voice.live.presentation=result;
        reply=result.text;
      }
    }
    if(submission.voice?.live && standalone && ['chart','bar'].includes(inlineKind)){
      const plot=scoutInline.replot(prompt,latestReply);
      if(plot){reply=plot.text;request.webCitations=plot.citations;}
    }
    // A plain request to plot the whole visible sheet needs no model round
    // trip. Leave filtering, aggregation and explicit file creation to tools.
    if(!reply && submission.voice?.live && chartSource && scoutInline.isData(inlineKind) && !guided && !artifactType &&
        /^(?:(?:please|(?:can|could|would) (?:you|u)) )*(?:(?:chart|plot|graph|visuali[sz]e) |(?:show|make|give|draw|create)(?: me)? (?:a )?(?:bar )?(?:chart|graph|table) (?:of|from|for) )(?:(?:this|the|my|that|current) )?(?:spreadsheet|worksheet|sheet|data|this|it)[.!?]*$/i.test(prompt.trim())){
      const [header,...rows]=chartSource.matrix;
      if(inlineKind==='table' || (header?.length>1 && header.length<=9 && rows.length>=2 && rows.length<=100 &&
          rows.every(row=>row.length===header.length && row.slice(1).every(v=>String(v).trim() && Number.isFinite(Number(v)))))){
        reply=scoutInline.fromSource(chartSource);
        if(reply && !contextEditor && inlineKind!=='table')
          submission.voice.live.previewSource?.(chartSource.file.id,chartSource.tab);
      }
    }
    if (!reply && model !== 'local' && !localActions && !sampleFinancialDashboard) {
      const result=await assistantModelReply({model,artifactType,history,scope,sources,request});
      if(result.completed){committed=true;return;}
      if(result.webCitations)request.webCitations=result.webCitations;
      reply=result.text;draft=result.draft;actions=result.actions;artifactType=draft?(result.artifactType || artifactType):null;
      const optionalView=submission.voice?.live && request.optionalViews && !actions && !draft && !request.applied && !request.externalAttempt &&
        !request.outputs?.length && !request.inlineKind && /^\s*\x60{3}scout-views\b/im.test(reply || '');
      if(optionalView){
        submission.voice.live.visual=true;
        request.inlineKind='answer';
      }
      if(submission.voice?.live?.visual && scoutVisuals.publicResearch(prompt) &&
          !scoutInline.callSources(request.webCitations).childElementCount &&
          /\x60{3}(?:scout-views|json)|^\s*\[\s*\{|^\s*#{1,3} |^\s*\|.+\|/im.test(reply || '')){
        reply='I couldn’t verify the requested public sources. Please try again or share the material you want to use.';
      }
      if(submission.voice?.live && request.inlineKind && !attached.length && !request.webCitations?.length &&
          scoutInline.needsMarketSources(prompt) && /\d/.test(reply || '')){
        reply='I couldn’t verify current market data from a public source. Please try again or provide a dated dataset.';
      }
    }
    request.signal.throwIfAborted();
    if(request.pauseGate)await scoutRuns.checkpoint(request);
    if(!assistantConversation(id))return;
    if((actions || artifactType) && !assistantActionsEnabled())throw Error('Workspace actions are turned off in Settings.');
    if(actions){
      await request.execute(actions);
      committed=true;
      return;
    }
    let taskLinks=request.evidenceLinks||[];
    const lookup=model==='local' && /^(?:(?:please|(?:can|could|would) (?:you|u))\s+)*(?:find|search|look up|show)(?: me)? (?:my |the |our |all )?(files|documents|docs|notes|workspace|chats|pdfs|spreadsheets|sheets|charts|slides|presentations|forms|databases|snippets|drawings|folders)(?: (?:for|mentioning|containing|related to|about|matching))\s+(.+?)[?.!]?$/i.exec(prompt);
    if(lookup && !artifactType && !useSelection){
      const term=lookup[2].replace(/^["“]|["”]$/g,'');
      const filter={documents:'Doc',docs:'Doc',notes:'Note',chats:'Chat',pdfs:'PDF',sheets:'Sheet',spreadsheets:'Sheet',
        slides:'Slide',presentations:'Slide',charts:'Chart',forms:'Form',databases:'Database',snippets:'Snippet',
        drawings:'Drawing',folders:'Folder'}[lookup[1].toLowerCase()];
      const pool=()=>{
        const root=scope?.readRoot&&scoutStoredFile(scope.readRoot);
        if(scope?.readRoot&&!root)throw Error('The selected folder is no longer available.');
        const current=new Map((root?fileTree(root):files).filter(f=>!f.trash&&!f.assistantChat).map(f=>[f.id,f]));
        const scoped=(scope?.items||[]).map(f=>current.get(f.id));
        if(scope?.item&&current.has(scope.item.id))scoped.push(scope.item);
        const items=[root,...scoped,...attached.map(s=>s.file&&scoutStoredFile(s.file.id))];
        return [...new Map(items.filter(f=>f?.id&&(!filter||f.type===filter)).map(f=>[f.id,f])).values()];
      };
      const {items,total,coverage}=await scoutWorkspaceSearch(pool,term,0,request);
      taskLinks=items.map(({id,name})=>({id,name}));
      reply=items.length?'Top matches ('+items.length+' of '+total+')\n'+items.map(f=>'• '+f.name+(f.excerpt?' — '+scoutKnowledge.excerpt(f.excerpt,term,200):'')).join('\n'):
        scope||attached.length?'No matches in the accessible file names and indexed text.':'Attach a file or select a folder or workspace to search.';
      if(coverage)reply+='\n'+coverage;
      if(lookup[1].toLowerCase()==='workspace'&&!request.thread.agentRun&&!guided){
        const sections=scoutWorkspaceTitles(term,scope);
        if(sections.length)reply+='\n'+sections.map(r=>r.unavailable?r.label+' unavailable':
          r.label+' ('+r.total+') · '+r.names.join(', ')).join('\n');
      }
    }else if(model==='local' && /\b(?:open|outstanding|remaining|pending|overdue|upcoming|past due|today)\b.*\btasks?\b|\btasks?\b.*\b(?:open|outstanding|remaining|pending|overdue|upcoming|past due|today|assigned to)\b/i.test(prompt)){
      const folders=[...(scope?.items||[]),...(scope?.readRoot?[scoutStoredFile(scope.readRoot)]:[]),scope?.item].filter(f=>f?.type==='Folder'&&!f.trash);
      const projects=[...new Map(folders.map(f=>[f.id,f])).values()];
      const entries=scoutKnowledge.taskReport(projects,prompt,calendarTime(new Date(),true));
      if(!scope)reply='Choose a folder or the entire workspace in Read to see outstanding tasks.';
      else if(!entries.length)reply='No matching open tasks in this context.';
      else if(entries.length>1 || scoutInline.isData(inlineKind))reply=scoutInline.markdown([['Project','Task','Assignee','Due'],
        ...entries.map(({p,t})=>[p.name,t.title,t.assignee || 'Unassigned',t.due || '—'])]);
      else reply=entries.map(({p,t})=>[p.name,t.title,t.assignee,t.due].filter(Boolean).join(' · ')).join('\n');
      taskLinks=[...new Map(entries.flatMap(({p,t})=>[{id:p.id},...(t.source?.kind==='record'?[{id:t.source.id,record:true}]:t.fileId?[{id:t.fileId}]:[])]).map(x=>[x.id,x])).values()];
    }else if(artifactType) {
      artifact=await request.buildFile(artifactType,prompt,sources,draft);
      reply='Created '+artifact.name+(sampleFinancialDashboard ? ' with 12 months of sample financial data and editable charts.' : '.');
    } else if(model==='local' && !submission.voice?.live?.presentation){
      request.awaitingReply=true;
      const reads=sources.filter(source=>source.key || source.file?.id===scope?.item?.id && !attached.length);
      const table=scoutInline.isData(inlineKind) && (chartSource || reads.length===1) && scoutInline.fromSource(chartSource || reads[0]);
      try{
        reply=table || localAssistantReply(attachmentOnly?'Summarize the attached material.':prompt,scope,reads.map(s=>[s.name,s.text]));
      }catch(error){
        if(error.code!=='SCOUT_MODEL_REQUIRED')throw error;
        const plain=!attached.length && !guided && !useSelection;
        const hint=plain && submission.voice && !agent && scope?.mode==='workspace' && scoutVoiceReadHint(prompt);
        if(hint)reply=hint;
        else if(plain && scoutStandaloneQuestion(prompt)){
          reply=await scoutLocalTurn(request,prompt);
        }else{
          // The loopback voice demo has a separate offline model for general questions.
          if(!submission.voice || workspaceStaticPreview || !window.scoutVoiceEnabled)throw error;
          const response=await fetch('/api/scout-voice',{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({turns:history}),signal:request.signal});
          reply=response.ok && (await response.json()).text;
          if(!reply)throw error;
        }
      }
      request.awaitingReply=false;
    }
    if(request.pauseGate)await scoutRuns.checkpoint(request);
    const latest = assistantConversation(id);
    const live=submission.voice?.live;
    if(live?.visual && request.inlineKind==='answer' && !artifact && !actions && typeof reply==='string'){
      const content=scoutInline.callText({text:reply,webCitations:request.webCitations});
      live.presentation??=scoutVisuals.prepare(prompt,content);
      reply=live.presentation.text;
      // Marker positions in the transport JSON aren't valid in the readable transcript.
      if(request.webCitations?.length)request.webCitations=request.webCitations.map(({url,title})=>({url,title,after:reply.length}));
    }
    const visualPlan=live?.presentation?.panels && scoutVisuals.plan(live.presentation.panels);
    if (latest && !writeAssistantMessage(latest,'assistant',reply,{...(visualPlan?{visualPlan,visualScope:selectedScope,visualLayout:live.layout?.()}:{}),...(request.localQuestion?{localExchange:readingMode}:{}),inlineKind:request.inlineKind || undefined,links:artifact?[{id:artifact.id,name:artifact.name}]:taskLinks,
      edits:artifact?[{after:scoutStoredFile(artifact.id) || artifact}]:[],finalAnswer:!artifact,appTarget:request.appTarget,notificationTarget:request.notificationTarget,
      ...(request.webCitations?{webCitations:request.webCitations}:{})})) throw Error('Could not save the reply.');
    if (assistantThreadId === id) $('assistant-status').textContent = '';
  } catch (error) {
    // A background review can be discarded when its tab closes. It must
    // never write to the new turn or change its composer.
    if(assistantRequests.get(id)!==request){
      request.outcome='stopped';
      return;
    }
    request.outcome=request.applied || request.externalAttempt || committed || request.artifactId && scoutStoredFile(request.artifactId)
      ? 'partial' : request.cancelled || (request.signal.aborted && request.signal.reason?.name!=='TimeoutError') ? 'stopped' : 'failed';
    const internal=internalScoutError(error);
    const message=scoutErrorMessage(error);
    // Keep a visible answer with the original question even if its drawer or tab
    // is no longer active when the server responds.
    const conversation=assistantConversation(id);
    if(request.botStop && conversation && request.outcome==='stopped'){
      writeAssistantMessage(conversation,'assistant','Stopped by you.',{replyTo:request.promptId,agentStopped:true});
      agentTools.runsChanged();
    }
    const inChat=request.promptId && conversation && (request.outcome!=='stopped' || request.cancelled && !request.botStop);
    if(inChat){
      if(assistantThreadId===id)$('assistant-status').textContent='';
      const partial=request.outcome==='partial';
      const explanation=partial?(request.externalAttempt?'Check the connected account before retrying. ':
        committed?'Changes are pending account sync. ':request.checkpoint?'Saved progress. Say “Continue” to resume after checking the files. ':'Some changes may have been saved. Check them before continuing. ')+message:
        request.signal.aborted?'Scout timed out before replying. Your question is saved here.':message;
      const tableQuestion=!partial && request.tableTarget && error.tableQuestion ?
        {...error.tableQuestion,target:request.tableTarget}:undefined;
      if(!writeAssistantMessage(conversation,'assistant',explanation,{retryable:!partial && !request.cancelled,tableQuestion,...(request.checkpoint?{checkpoint:request.checkpoint}:{})}))
        throw Error('Scout could not save the reply. Check workspace sync.');
      timeoutRecorded=request.outcome==='failed' && request.saved &&
        (request.signal.reason?.name==='TimeoutError' || error.name==='TimeoutError' || [408,504].includes(error.status));
    }
    const savedArtifact=request.artifactId && files.find(f=>f.id===request.artifactId);
    if(savedArtifact){
      const latest=assistantConversation(id);
      if(latest && !latest.content.some(m=>m.links?.some(l=>l.id===savedArtifact.id))){
        writeAssistantMessage(latest,'assistant','Created '+savedArtifact.name+'.',{links:[{id:savedArtifact.id,name:savedArtifact.name}],edits:[{after:savedArtifact}]});
      }
      if(!inChat && assistantThreadId===id)$('assistant-status').textContent=internal?'The file was created.':'The file was created. '+message;
      return;
    }
    if(committed){
      if(!inChat && assistantThreadId===id)$('assistant-status').textContent=internal?'Changes are pending account sync.':'Changes are pending account sync. '+message;
      return;
    }
    if(request.applied || request.externalAttempt){
      const detail=request.externalAttempt?'Check the connected account before retrying.':'Review the completed steps before continuing.';
      if(!inChat && assistantThreadId===id)$('assistant-status').textContent=message+' '+detail;
      return;
    }
    if(request.signal.aborted){
      if(assistantThreadId===id){
        const timedOut=request.signal.reason?.name==='TimeoutError';
        $('assistant-status').textContent=inChat?'':timedOut?'Scout timed out before replying.':'Stopped.';
        if(timedOut && !assistantQueues.has(id) && !$('assistant-prompt').value.trim() && !assistantAttachments.size && !assistantUploadQueues.has(assistantAttachments)){
          $('assistant-prompt').value=submittedPrompt;
          for(const source of attached)assistantAttachments.set(source.key,source);
          refreshAssistantContext();
        }
      }
      return;
    }
    if (assistantThreadId === id) {
      $('assistant-status').textContent = inChat || request.cancelled ? '' : error.name === 'TimeoutError' ? 'The model request timed out.' : message;
      if(request.saved && !assistantQueues.has(id) && !request.cancelled && !$('assistant-prompt').value.trim() && !assistantAttachments.size && !assistantUploadQueues.has(assistantAttachments)){
        if(request.awaitingReply)$('assistant-prompt').value ||= submittedPrompt;
        for (const source of attached) assistantAttachments.set(source.key,source);
      }
      refreshAssistantContext();
    } else if(request.saved && !request.cancelled && assistantOpenTabs.has(id) && !(timeoutRecorded && assistantQueues.has(id))){
      const draft=assistantDrafts.get(id);
      if(!draft?.prompt.trim() && !draft?.attachments.size && !assistantUploadQueues.has(draft?.attachments))
        assistantDrafts.set(id,{prompt:submittedPrompt,attachments:new Map(attached.map(s=>[s.key,s]))});
    }
  } finally {
    const saving=assistantRequests.get(id)===request && workspaceStorage.flushFiles?.();
    if(saving)try{await saving;}catch{
      timeoutRecorded=false;
      request.outcome ||= 'failed';
      if(assistantThreadId===id)$('assistant-status').textContent=fileStorageWarning;
    }
    const current=assistantRequests.get(id)===request;
    const advance=current && (timeoutRecorded || (!request.signal.aborted && !request.outcome && !request.cancelled));
    if(current){
      assistantRequests.delete(id);
      if(!advance)for(const item of assistantQueues.get(id) || [])item.paused=true;
    }
    scoutRequestFinished(request);
    syncAssistantConversation();
    measureScoutTurn(request);
    // A final write can complete without another model call. Keep selected
    // follow-ups first, in click order, with the receipt in chat history.
    // A saved timeout ends this turn. Stop, partial writes and sync failures pause the queue.
    if(advance){
      const queue=assistantQueues.get(id);
      if(queue && request.directions.size)
        assistantQueues.set(id,[...request.directions,...queue.filter(entry=>!request.directions.has(entry))]);
      saveScoutQueue(id);
      sendQueuedTurn(id);
    }
  }
}

function renderAssistantContextTabs(project) {
  const strip=$('assistant-attachments');
  const tabs=[...assistantAttachments.values()].map(({key,name,file,fileType,matrix,image,plugin,previewId})=>({
    key,name,previewId,icon:types[file?.type || fileType]?.[0] || (plugin?'plug':image?'picture':matrix?'sheet':'doc')
  }));
  for(const skill of chatSkills(assistantThreadId)) tabs.push({key:skill.id,name:skill.name,icon:'skill',detail:'Personal skill · '+skill.name,kind:'skill'});
  if(project)tabs.unshift({key:project.id,name:project.name,icon:'folder',kind:'project'});
  const agent=chatAgent(assistantThreadId);
  if(agent)tabs.unshift({key:agent.id,name:agent.name,icon:'agents',detail:'Custom agent · '+agent.name,kind:'agent'});
  $('assistant-prompt').placeholder=agent?'Work with '+agent.name:'Work with Scout';
  const signature=JSON.stringify(tabs);
  if(strip.dataset.signature===signature)return;
  scoutAttachmentViews.closePopover();
  scoutInline.renderPastePreviews($('assistant-form'),assistantAttachments.values());
  strip.dataset.signature=signature;
  strip.hidden=!tabs.length;
  strip.replaceChildren(...tabs.map(({key,name,icon,detail,kind})=>{
    const tab=element('div','','assistant-context-tab');
    const label=element('span',name);
    label.title=detail || name;
    const remove=button('',()=>{
      if(kind==='project'){
        assistantFolderReads.delete(assistantThreadId);
        assistantProjects.set(assistantThreadId,'current');
      }
      else if(kind==='agent') {
        try{detachChatAgent(assistantThreadId);}catch(error){$('assistant-status').textContent=error.message;}
      }
      else if(kind==='skill') {
        try{selectChatSkill(assistantThreadId,key,false);}catch(error){$('assistant-status').textContent=error.message;}
      }
      else assistantAttachments.delete(key);
      refreshAssistantContext();
      $('assistant-prompt').focus({preventScroll:true});
    },'assistant-context-remove');
    const description=kind==='agent'?'Switch from '+name+' to Scout':(kind==='project'?'Clear folder ':kind==='skill'?'Detach skill ':'Remove attachment ')+name;
    remove.setAttribute('aria-label',description);
    remove.title=description;
    remove.append(outlineIcon('close'));
    const app=icon==='plug' && pluginApps.find(app=>app.name===name);
    const source=!kind && assistantAttachments.get(key);
    if(source && !source.plugin)tab.append(scoutAttachmentViews.chip(source),remove);
    else tab.append(app?pluginIcon(app):workspaceAppIcon(icon),label,remove);
    return tab;
  }));
}
function addAssistantAttachment(name, text, {file,matrix,image,plugin,fileType,workbook,original}={}, target=assistantAttachments) {
  const key=file?.id || 'upload:'+name;
  let notice='';
  target.set(key,{key,name,text:text.slice(0,12000),file,matrix,image,plugin,fileType,workbook,original,previewId:crypto.randomUUID(),uploadId:matrix?crypto.randomUUID():undefined});
  if(text.length>12000)notice='Attached the first 12,000 characters of '+name+'.';
  if(target===assistantAttachments)refreshAssistantContext();
  if(notice && target===assistantAttachments)$('assistant-status').textContent=notice;
  return notice;
}

// Populate the real composer for review. Meeting evidence never becomes a command.
async function prepareScoutMeetingTurn({prompt,context,image}){
  const field=$('assistant-prompt');
  if(!field||!isFullPageScout()||field.value.trim()||assistantAttachments.size)
    throw Error('Finish your current Scout draft before adding another request.');
  if(context)addAssistantAttachment('Shared meeting context.txt',context.slice(-12000));
  field.value=prompt;
  field.dispatchEvent(new Event('input',{bubbles:true}));
  if(image){
    const frames=Array.isArray(image)?image:[image];
    if(!frames.length||frames.length>2)throw Error('Choose one or two snapshots.');
    const files=frames.map((blob,i)=>new File([blob],frames.length===1?'Meeting snapshot.jpg':'Meeting snapshot '+(i+1)+'.jpg',{type:'image/jpeg'}));
    const target=assistantAttachments;
    await attachScoutUploads(files);
    if(files.some(file=>!target.get('upload:'+file.name)?.image)){
      for(const file of files)target.delete('upload:'+file.name);
      if(target===assistantAttachments)refreshAssistantContext();
      throw Error('The snapshots could not be attached. Try a smaller view.');
    }
  }
  field.focus({preventScroll:true});
}
function isFullPageScout(){
  return view==='Home'&&!folder&&!activeEditor;
}
function toggleAssistant(open) {
  // The host drawer serves the active pane. Don't mount a second drawer inside it.
  if(open && !isFullPageScout() && window.name==='briq-split-tab' &&
    window.frameElement?.ownerDocument.body.classList.contains('tab-body-split'))return;
  // Restoring a non-chat tab can discard the startup chat placeholder.
  if(open)assistantOpenTabs.add(assistantThreadId);
  $('assistant-panel').inert = !open;
  document.body.classList.add('assistant-motion');
  document.body.classList.toggle('assistant-open', open);
  const drawerOpen=isFullPageScout()?!!document.querySelector('body > #scout-chat-drawer:not([hidden])'):open;
  $('assistant').setAttribute('aria-expanded', String(drawerOpen));
  $('assistant').setAttribute('aria-label',drawerOpen ? 'Close Scout' : 'Scout');
  $('assistant').title=drawerOpen ? 'Close Scout' : 'Scout';
  if (open) {
    syncAssistantConversation();
    refreshAssistantContext();
    if(workspaceStaticPreview) void loadAssistantModels();
    if(assistantReadingMode()!=='selection' && assistantScope(undefined,undefined,false)?.item)
      scoutCurrentEditor()?.requestContext?.()?.catch(e=>{$('assistant-status').textContent=scoutErrorMessage(e);});
    const focusTarget=matchMedia('(max-width:680px)').matches && !isFullPageScout() ? $('assistant-history-toggle') : $('assistant-prompt');
    focusTarget.focus({preventScroll:true});
  } else {
    $('assistant-panel').classList.remove('scout-drop-active');
    $('assistant-form').querySelector('details[open]')?.removeAttribute('open');
    $('assistant-attach-dialog').close();
    showAssistantHistory(false);
    assistantRecognition?.stop();
    $('assistant').focus({preventScroll:true});
  }
  workspaceNavigation.changed();
}

function startAssistantDictation() {
  if (assistantRecognition) return assistantRecognition.stop();
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition) {
    $('assistant-status').textContent = 'Voice dictation is unavailable in this browser.';
    return;
  }
  const recognition = new Recognition();
  assistantRecognition = recognition;
  recognition.lang = briqPreferences.get('dictation') || document.documentElement.lang || 'en';
  $('assistant-mic').setAttribute('aria-pressed', 'true');
  $('assistant-status').textContent = 'Listening…';
  const dictationThread = assistantThreadId;
  recognition.onresult = event => {
    if (dictationThread !== assistantThreadId) return;
    const prompt = $('assistant-prompt');
    prompt.value += (prompt.value.trim() ? ' ' : '') + event.results[0][0].transcript;
    prompt.focus();
    $('assistant-status').textContent = '';
  };
  recognition.onerror = event => { $('assistant-status').textContent = 'Dictation failed: ' + event.error; };
  recognition.onend = () => {
    assistantRecognition = undefined;
    $('assistant-mic').setAttribute('aria-pressed', 'false');
    if ($('assistant-status').textContent === 'Listening…') $('assistant-status').textContent = '';
  };
  try { recognition.start(); } catch {
    recognition.onend();
    $('assistant-status').textContent = 'Could not start dictation.';
  }
}

function initializeScoutApprovals(){
  const menu=$('assistant-approval-menu');
  const trigger=$('assistant-approval');
  trigger.prepend(outlineIcon('shield'));
  function refresh(){
    const mode=scoutAutoApproval()?'auto':'ask';
    const radio=menu.querySelector('input[value="'+mode+'"]');
    radio.checked=true;
    const label=radio.parentElement.textContent;
    $('assistant-approval-mode').textContent=label;
    trigger.title='Scout approvals · '+label;
  }
  menu.addEventListener('change',event=>{
    try{
      workspaceStorage.setItem(scoutApprovalKey,event.target.value);
      if(window.betaAccount)betaFlush().catch(()=>{$('assistant-status').textContent='Could not sync the approval setting.';});
    }
    catch{$('assistant-status').textContent='Could not save the approval setting.';}
    refresh();
  });
  menu.addEventListener('click',event=>{
    if(event.target.name!=='assistant-approval')return;
    menu.open=false;
    trigger.focus({preventScroll:true});
  });
  window.addEventListener('storage',event=>{
    if(!event.key || event.key===scoutApprovalKey)refresh();
  });
  menu.addEventListener('toggle',()=>{if(menu.open)refresh();});
  window.addEventListener('pageshow',refresh);
  refresh();
}

function initializeAssistant() {
  $('assistant-panel').addEventListener('keydown',event=>{
    if(event.key!=='Escape' || event.defaultPrevented)return;
    const menu=$('assistant-form').querySelector('details[open]');
    if($('assistant-attach-dialog').open){
      closeScoutPicker();
    }else if(menu){
      menu.open=false;
      menu.querySelector('summary').focus();
    }else if($('assistant-library').hidden && !isFullPageScout())toggleAssistant(false);
    else return;
    event.preventDefault();
  });
  $('assistant-history-toggle').append(outlineIcon('sidebar'));
  $('assistant-history-toggle').onclick = () => showAssistantHistory($('assistant-library').hidden);
  const createToggle=$('assistant-library-new');
  const createMenu=createToggle.parentElement;
  createToggle.prepend(outlineIcon('plus'));
  createToggle.append(outlineIcon('next'));
  const newChat=$('assistant-library-chat'),newFolder=$('assistant-library-folder');
  newChat.prepend(outlineIcon('draft'));
  newFolder.prepend(outlineIcon('folder'));
  newChat.onclick=()=>openAssistantThread(null);
  newFolder.onclick=async()=>{
    createMenu.open=false;
    const name=(await workspacePrompt('New folder name'))?.trim();
    if(!name){createToggle.focus();return;}
    const container={...create('Folder',name),parent:null};
    // Update Scout without rerendering the editor or navigating the current tab.
    if(save([...files,container],{background:true,userInitiated:true}))revealScoutFolder(container.id);
  };
  $('assistant-history-find').append(outlineIcon('find'));
  $('assistant-history-find').onclick = () => {
    const search=$('assistant-history-search');
    if ($('assistant-library').hidden) showAssistantHistory(true, false);
    search.hidden=!search.hidden;
    $('assistant-history-find').setAttribute('aria-expanded',String(!search.hidden));
    if (search.hidden) {search.value='';renderAssistantLinks();}
    else search.focus();
  };
  $('assistant-history-search').oninput = renderAssistantLinks;
  $('assistant-library').closest('.scout-sidebar').onkeydown = event => {
    if (event.key === 'Escape' && !$('assistant-library').hidden) {
      event.preventDefault();
      if(createMenu.open){
        createMenu.open=false;
        createToggle.focus();
        return;
      }
      showAssistantHistory(false);
      $('assistant-history-toggle').focus();
    }
  };
  $('assistant-new').append(outlineIcon('plus'));
  $('assistant-new').onclick = () => openAssistantThread(null);
  $('assistant-tabs').onkeydown = event => {
    if (event.target.getAttribute('role') !== 'tab') return;
    const tabs = [...assistantOpenTabs];
    const index = tabs.indexOf(assistantThreadId);
    const next = {ArrowLeft:tabs[(index+tabs.length-1)%tabs.length],ArrowRight:tabs[(index+1)%tabs.length],Home:tabs[0],End:tabs.at(-1)}[event.key];
    if (event.key !== 'Delete' && !next) return;
    event.preventDefault();
    if (event.key === 'Delete') closeAssistantTab(assistantThreadId);
    else openAssistantThread(next,true);
  };
  $('assistant').append(outlineIcon('sidebar'));
  $('assistant-model-trigger').prepend(outlineIcon('brain'));
  $('assistant-add-icon').append(outlineIcon('plus'));
  $('assistant-projects').prepend(outlineIcon('folder'));
  initializeScoutApprovals();
  $('assistant-mic').append(outlineIcon('microphone'));
  $('assistant-send').append(outlineIcon('send'));
  $('assistant-stop').onclick=()=>{
    const r=assistantRequests.get(assistantThreadId);
    if(!r || r.committing)return;
    if(r.review)r.abort();
    else scoutRuns.pause(r,!r.pauseGate);
  };
  $('assistant').onclick = () => toggleAssistant($('assistant-panel').inert);
  $('assistant-mic').onclick = startAssistantDictation;
  document.addEventListener('click',event=>{
    const openMenu=$('assistant-form').querySelector('details[open]');
    if(openMenu && !event.composedPath().includes(openMenu))openMenu.open=false;
  });
  document.addEventListener('pointerdown',event=>{
    const picker=$('assistant-attach-dialog');
    if(picker.open && !picker.contains(event.target))picker.close();
  });
  $('assistant-form').onsubmit = event => {
    event.preventDefault();
    submitScoutPrompt();
  };
  $('assistant-prompt').addEventListener('input',updateAssistantSend);
  $('assistant-prompt').onkeydown = event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if(!event.repeat)submitScoutPrompt();
    }
  };
  initializeAssistantAttachments();
  loadAssistantModels();
  initializeScoutSummon();
}

const scoutMentionToken=/(^|[\s])@scout(?![a-z0-9._-])/i;

function scoutSummonFieldValue(field) {
  if(!field)return '';
  if(field.isContentEditable)return field.innerText || '';
  if(typeof field.value==='string')return field.value;
  return '';
}

function setScoutSummonFieldValue(field,value) {
  if(!field)return;
  if(field.isContentEditable)field.textContent=value;
  else if(typeof field.value==='string')field.value=value;
  field.dispatchEvent(new Event('input',{bubbles:true}));
}

function scoutSummonSkipField(field) {
  if(!field || field.disabled || field.readOnly)return true;
  if(!field.isContentEditable && typeof field.value!=='string')return true;
  if(field.closest?.('#assistant-panel,#assistant-prompt'))return true;
  const type=(field.getAttribute?.('type') || '').toLowerCase();
  return ['password','hidden','checkbox','radio','file','button','submit'].includes(type);
}

function scoutMentionParts(value) {
  const text=String(value || '');
  const match=scoutMentionToken.exec(text);
  if(!match)return null;
  const start=match.index+(match[1] ? match[1].length : 0);
  let end=start+6;
  if(text[end]===' ')end+=1;
  return {rest:text.slice(0,start)+text.slice(end)};
}

function ensureScoutMentionStyle(doc) {
  if(!doc || doc.getElementById('scout-mention-style'))return;
  const style=doc.createElement('style');
  style.id='scout-mention-style';
  style.textContent='.scout-mention{display:inline-flex;align-items:center;width:fit-content;margin:0 0 4px;padding:1px 6px;border-radius:4px;background:var(--hover,#e8e8e8);color:var(--muted,#6b6b6b);font-size:13px;font-weight:550;line-height:1.4}.scout-asking{caret-color:var(--text,currentColor)}';
  (doc.head || doc.documentElement).append(style);
}

function scoutMentionHost(field) {
  return field.closest?.('form') || field.parentElement;
}

function clearScoutMention(field,clearValue=false) {
  if(!field)return;
  field._scoutMention?.remove();
  field._scoutMention=null;
  field.classList?.remove('scout-asking');
  if(field.dataset && 'scoutPlaceholder' in field.dataset){
    field.placeholder=field.dataset.scoutPlaceholder;
    delete field.dataset.scoutPlaceholder;
  }
  if(clearValue)setScoutSummonFieldValue(field,'');
}

function activateScoutMention(field) {
  if(scoutSummonSkipField(field))return false;
  if(field._scoutMention)return true;
  const parts=scoutMentionParts(scoutSummonFieldValue(field));
  if(!parts)return false;
  const doc=field.ownerDocument;
  ensureScoutMentionStyle(doc);
  const chip=doc.createElement('span');
  chip.className='scout-mention';
  chip.textContent='@scout';
  chip.setAttribute('aria-label','Asking Scout');
  const host=scoutMentionHost(field);
  if(host)host.insertBefore(chip,host.firstChild);
  else field.before(chip);
  field._scoutMention=chip;
  field.classList.add('scout-asking');
  if('placeholder' in field){
    field.dataset.scoutPlaceholder=field.placeholder || '';
    field.placeholder='Ask a question';
  }
  if(scoutSummonFieldValue(field)!==parts.rest)setScoutSummonFieldValue(field,parts.rest);
  return true;
}

function scoutFieldCaretAtStart(field) {
  if(!field)return false;
  if(field.isContentEditable){
    const selection=field.ownerDocument.getSelection();
    return !!selection && selection.isCollapsed && selection.anchorOffset===0;
  }
  return field.selectionStart===0 && field.selectionEnd===0;
}

let inlineScoutBusy=false;

async function answerScoutInline(question,audience) {
  const asked=String(question || '').trim();
  if(!asked)throw Error('Ask a question.');
  if(asked.length>scoutPromptLimit)throw Error(scoutPromptLimitNotice);
  if(pendingAssistantModels)await pendingAssistantModels;
  else if($('settings-model')?.value===':auto' && resolvedAssistantModel()==='local')await loadAssistantModels();
  const scope=audience?audience.page:assistantScope(undefined,'page');
  const {model,reasoningEffort}=assistantRoute(asked);
  const history=[{role:'user',content:asked}];
  if(audience && /\b(?:my (?:inbox|mail|e-?mails?|files|calendar|usage|drive|storage)|unread (?:e-?mails?|mail)|connected (?:apps?|accounts?))\b/i.test(asked))
    return 'Open a private Scout chat for personal files and connected accounts. Replies here are shared.';
  const computed=scoutUtilities.answerTurn(asked);
  if(computed!==undefined)return computed;
  let text;
  if(model==='local'){
    try{
      text=localAssistantReply(asked,scope,[]);
    }catch(error){
      if(error.code!=='SCOUT_MODEL_REQUIRED' || !scoutStandaloneQuestion(asked))throw error;
      text=await scoutReasonLocally(asked,AbortSignal.timeout(80000));
    }
  }else{
    const context={
      page:scope && {name:String(scope.label || 'Current page').slice(0,300),text:String(scope.text || '').slice(0,14000)},
      files:[],
      localDate:new Date().toLocaleString(),
      attachments:[]
    };
    const payload={
      model,reasoningEffort,sharedReply:true,suiteAgent:false,allowActions:false,allowRead:false,allowFileEdit:false,
      messages:history,context:JSON.stringify(context),connectedApps:[]
    };
    // Match main chat's 5s transport margin over the provider deadline.
    // This is a single shared reply. Never replay it as a private request.
    const deadline=AbortSignal.timeout(reasoningEffort?95000:45000);
    const response=await fetch(scoutEndpoint(),{
      method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),
      signal:deadline
    });
    const result=await response.json().catch(()=>{
      deadline.throwIfAborted();
      return {};
    });
    if(!response.ok)throw Error(result.error || 'Scout couldn’t answer. Try again.');
    text=String(result.text || result.reply || result.message || '').trim();
    if(!text)throw Error('Scout couldn’t answer. Try again.');
  }
  if(scoutMissingReceipt(asked,text,{}))return 'I can answer questions here. Open a private Scout chat to take action.';
  return text;
}

function scoutInlineTurnHost(field) {
  const form=field?.closest?.('form') || field?.parentElement;
  if(!form)return null;
  let reply=form.parentElement?.querySelector?.(':scope > .scout-inline-reply');
  if(!reply){
    reply=document.createElement('p');
    reply.className='scout-inline-reply';
    reply.setAttribute('role','status');
    form.after(reply);
  }
  return reply;
}

function showScoutInlineTurn(field,turn) {
  if(window.showMessagesScoutTurn?.(field,turn))return;
  const host=scoutInlineTurnHost(field);
  if(!host)return;
  host.hidden=false;
  if(turn.pending)host.textContent='Thinking';
  else scoutMath.show(host,turn.text,undefined,{prompt:turn.question});
  host.classList.toggle('scout-pending',!!turn.pending);
}

async function askScoutFromComposer(question,field) {
  const host=scoutHost();
  if(host!==window)return host.askScoutFromComposer?.(question,field);
  const asked=String(question || '').trim();
  if(!asked)return;
  if(inlineScoutBusy){
    showScoutInlineTurn(field,{text:'Wait for the current Scout reply.',pending:false});
    return;
  }
  const turn={id:crypto.randomUUID(),question:asked,text:'Thinking',pending:true,at:Date.now()};
  inlineScoutBusy=true;
  const shared=!!field?.closest?.('.slack-messages');
  let audience,delivering=false;
  try{
    if(shared)audience=await field.ownerDocument.defaultView.beginMessagesScoutAsk(field,asked);
    else showScoutInlineTurn(field,turn);
    field?.focus?.({preventScroll:true});
    turn.text=await answerScoutInline(asked,audience);
    turn.pending=false;
    if(shared){
      delivering=true;
      await audience.finish(turn.text);
    }
    else showScoutInlineTurn(field,turn);
    return turn.text;
  }catch(error){
    turn.text=error.message || 'Scout couldn’t answer. Try again.';
    turn.pending=false;
    turn.error=true;
    if(shared && audience && !delivering){
      try{await audience.finish('Scout couldn’t answer. Try again.');}
      catch{showScoutInlineTurn(field,turn);}
    }else showScoutInlineTurn(field,turn);
    throw error;
  }finally{inlineScoutBusy=false;}
}
window.askScoutFromComposer=askScoutFromComposer;
window.answerScoutInline=answerScoutInline;
window.openScoutSummon=question=>askScoutFromComposer(question);
window.closeScoutSummon=()=>{};

function takeScoutAskFromField(field) {
  if(scoutSummonSkipField(field))return false;
  activateScoutMention(field);
  if(!field._scoutMention)return false;
  const question=scoutSummonFieldValue(field).trim();
  if(!question)return true;
  clearScoutMention(field,true);
  void askScoutFromComposer(question,field);
  return true;
}

function bindScoutSummonDocument(doc) {
  if(!doc || doc.__scoutSummon)return;
  doc.__scoutSummon=true;
  ensureScoutMentionStyle(doc);
  doc.addEventListener('input',event=>{
    activateScoutMention(event.target);
  },true);
  doc.addEventListener('keydown',event=>{
    const field=event.target;
    if(event.key==='Backspace' && field?._scoutMention && scoutFieldCaretAtStart(field) && !scoutSummonFieldValue(field)){
      event.preventDefault();
      clearScoutMention(field);
      return;
    }
    if(event.key==='Escape' && field?._scoutMention){
      event.preventDefault();
      clearScoutMention(field);
      return;
    }
    if(event.key!=='Enter' || event.shiftKey || event.isComposing)return;
    if(takeScoutAskFromField(field)){
      event.preventDefault();
      event.stopPropagation();
    }
  },true);
  doc.addEventListener('submit',event=>{
    const field=event.target.querySelector?.('textarea,input,[contenteditable=true]');
    const asking=field?._scoutMention ? field : [...(event.target.querySelectorAll?.('textarea,input,[contenteditable=true]') || [])].find(item=>item._scoutMention || scoutMentionParts(scoutSummonFieldValue(item)));
    if(asking && takeScoutAskFromField(asking)){
      event.preventDefault();
      event.stopPropagation();
    }
  },true);
  for(const frame of doc.querySelectorAll('iframe'))watchScoutSummonFrame(frame);
}

function watchScoutSummonFrame(frame) {
  if(!frame || frame.__scoutSummonWatch)return;
  frame.__scoutSummonWatch=true;
  const bind=()=>{
    // Frames with an opaque origin cannot host the workspace's Scout shortcuts.
    if(frame.hasAttribute('sandbox') && !frame.sandbox.contains('allow-same-origin'))return;
    try{bindScoutSummonDocument(frame.contentDocument);}catch{}
  };
  frame.addEventListener('load',bind);
  bind();
}

function initializeScoutSummon() {
  const host=scoutHost();
  if(host!==window){
    bindScoutSummonDocument(document);
    return;
  }
  bindScoutSummonDocument(document);
  for(const frame of document.querySelectorAll('iframe'))watchScoutSummonFrame(frame);
  new MutationObserver(records=>{
    for(const record of records){
      for(const node of record.addedNodes){
        if(node.matches?.('iframe'))watchScoutSummonFrame(node);
        node.querySelectorAll?.('iframe').forEach(watchScoutSummonFrame);
      }
    }
  }).observe(document.documentElement,{childList:true,subtree:true});
  addEventListener('message',event=>{
    if(event.data?.type!=='briq-meeting-scout' && event.data?.type!=='briq-meeting-scout-context')return;
    const frame=document.getElementById('meeting-call-frame');
    if(!frame || event.source!==frame.contentWindow)return;
    if(event.data.type==='briq-meeting-scout-context' && event.data.context)
      window.cachedMeetingScoutContext=event.data.context;
    if(event.data.type==='briq-meeting-scout'){
      const question=typeof event.data.question==='string'?event.data.question:'';
      const id=typeof event.data.id==='string'?event.data.id:'';
      const source=event.source, origin=event.origin;
      void (async()=>{
        try{
          const page=frame.contentWindow.meetingScoutContext?.();
          const answer=await answerScoutInline(question,{page});
          source?.postMessage({type:'briq-meeting-scout-reply',id,answer},origin);
        }catch(error){
          source?.postMessage({type:'briq-meeting-scout-reply',id,error:error.message || 'Scout couldn’t answer. Try again.'},origin);
        }
      })();
    }
  });
}

function openScoutPicker(title, content, triggerId='assistant-add-icon') {
  const dialog=$('assistant-attach-dialog');
  $(triggerId).closest('details').open=false;
  dialog.dataset.trigger=triggerId;
  $('assistant-attach-title').textContent = title;
  $('assistant-files').replaceChildren(...content);
  dialog.show();
  $('assistant-files').querySelector('input, textarea, button')?.focus({preventScroll:true});
}
function closeScoutPicker() {
  const dialog=$('assistant-attach-dialog');
  dialog.close();
  $(dialog.dataset.trigger).focus({preventScroll:true});
}
function chooseScoutProject(choice) {
  const tab=assistantThreadId;
  if(choice!==':folder'){
    if (assistantProjects.get(tab)!==choice) assistantFolderReads.delete(tab);
    assistantProjects.set(tab,choice);
    refreshAssistantContext();
    $('assistant-project-menu').open=false;
    $('assistant-projects').focus();
    return;
  }
  const form=element('form');
  const type='Folder';
  const name=field(type+' name','input','',form);
  name.required=true;
  form.append(element('button','Create '+type.toLowerCase()));
  form.onsubmit=event=>{
    event.preventDefault();
    const title=name.value.trim();
    if(!title)return name.focus();
    const project={...create(type,title),parent:null};
    if(!save([...files,project]))return;
    assistantFolderReads.delete(tab);
    assistantProjects.set(tab,project.id);
    refreshAssistantContext();
    closeScoutPicker();
  };
  openScoutPicker('New '+type.toLowerCase(),[form],'assistant-projects');
}

async function assistantMediaPreview(file) {
  if (file.size > 64*1024*1024) throw Error('Choose an image or video smaller than 64 MB.');
  const isVideo = file.type.startsWith('video/');
  if (!isVideo && !/^image\/(png|jpeg|webp|gif)$/.test(file.type)) throw Error('Choose a PNG, JPEG, WebP, GIF, or video file.');
  const media = isVideo ? document.createElement('video') : new Image();
  const url = URL.createObjectURL(file);
  try {
    await new Promise((resolve,reject)=>{
      const timer = setTimeout(()=>reject(Error('Timed out reading '+file.name+'.')),8000);
      const complete = callback => () => {clearTimeout(timer);callback();};
      media.onerror = complete(()=>reject(Error('Could not read '+file.name+'.')));
      media[isVideo?'onloadeddata':'onload'] = complete(resolve);
      media.src = url;
    });
    const width = isVideo ? media.videoWidth : media.naturalWidth;
    const height = isVideo ? media.videoHeight : media.naturalHeight;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,640/Math.max(width,height));
    canvas.width = Math.max(1,Math.round(width*scale));
    canvas.height = Math.max(1,Math.round(height*scale));
    const ctx = canvas.getContext('2d',{alpha:false});
    ctx.drawImage(media,0,0,canvas.width,canvas.height);
    for (const quality of [.8,.6,.4,.25]) {
      const image = canvas.toDataURL('image/jpeg',quality);
      if (image.length <= 65000) return image;
    }
    throw Error('Choose a smaller or simpler image.');
  } finally {
    media.removeAttribute('src');
    if (isVideo) media.load();
    URL.revokeObjectURL(url);
  }
}

async function readScoutUpload(file) {
  if(/^(image|video)\//.test(file.type)){
    const image=await assistantMediaPreview(file);
    const text=file.type.startsWith('video/')?'Preview frame from '+file.name:'Image: '+file.name;
    return {image,text};
  }
  const ext=file.name.split('.').pop().toLowerCase();
  if(ext==='pdf'){
    if(file.size>16*1024*1024)throw Error('Choose a PDF under 16 MB.');
    const {text}=await scoutPdf({content:{annotations:[]}},AbortSignal.timeout(30000),true,file);
    return {text,fileType:'PDF'};
  }
  const type=Object.hasOwn(scoutOfficeUploads,ext)?scoutOfficeUploads[ext]:undefined;
  const portable=ext==='sync' || ext==='syncfile';
  if(!type && !portable && !['txt','md','markdown','csv','tsv','json','log'].includes(ext))
    throw Error(file.name+' has an unsupported file type.');
  if(file.size>(type || portable ? 16*1024*1024 : 256*1024))
    throw Error(file.name+' exceeds the '+(type || portable?'16 MB':'256 KB')+' attachment limit.');
  let text,matrix,fileType=type,blob=file,record;
  if(portable){
    const {manifest,blocks}=await inspectArchive(file);
    if(manifest.kind!=='synchronous-file' || manifest.files.length!==1)throw Error('Choose an exported Synchronous file.');
    record=manifest.files[0];
    fileType=record.type;
    blob=blocks.get(record.officeBlob)?.blob;
  }
  if(fileType==='Sheet' && blob) {
    const lib=await chartLibrary('workbook'),book=lib.read(await blob.arrayBuffer(),{type:'array',sheetRows:10002});
    matrix=lib.utils.sheet_to_json(book.Sheets[book.SheetNames[0]],{header:1,defval:'',blankrows:false});
    text=await scoutWorkbookExcerpt(blob);
  } else if(record?.type==='Sheet'){
    matrix=workbookSheets(record.content)[0].rows;
    text=matrix.map(row=>row.join('\t')).join('\n');
  } else if(fileType && blob) text=(await officeContext(blob,fileType)).officeExcerpt;
  else if(record) text=assistantFileText(record);
  else text=await file.text();
  if(!matrix && ext==='csv')matrix=parseCSV(text);
  if(!matrix && ext==='tsv')matrix=text.trim().split(/\r?\n/).map(row=>row.split('\t'));
  return {text,matrix,fileType,workbook:ext==='xlsx'?blob:undefined};
}

async function attachScoutUploads(selection) {
  if(!selection.length)return;
  const target=assistantAttachments;
  const pending=assistantUploadQueues.get(target);
  if(pending){pending.push(...selection);return;}
  const queue=Array.from(selection);
  queue.done=Promise.withResolvers();
  let failed=false;
  assistantUploadQueues.set(target,queue);
  const notices=new Set();
  syncAssistantConversation();
  try{
    for(const file of queue){
      if(target===assistantAttachments)$('assistant-status').textContent='Reading '+file.name+'…';
      try{
        // Internal drops share the upload queue so a quick Send waits for the original.
        const source=file.readAttachment ? await file.readAttachment() : await readScoutUpload(file);
        // The model sees only the excerpt. Preview and download bytes stay separate from chat text.
        const notice=addAssistantAttachment(file.name,source.text,{original:file,...source},target);
        if(notice)notices.add(notice);
      }catch(error){
        failed=true;
        notices.add(error instanceof Error && !internalScoutError(error)?error.message:'Could not read '+file.name+'.');
      }
    }
  }finally{
    assistantUploadQueues.delete(target);
    queue.done.resolve(failed?[...notices].join(' '):undefined);
    if(target===assistantAttachments){
      $('assistant-status').textContent=[...notices].join(' ');
      syncAssistantConversation();
    }
  }
}

// Only a drag started in this page can resolve an internal attachment.
const scoutChatDragType='application/x-briq-chat-attachment';
let scoutChatDrag;
function enableScoutChatDrag(node,attachment){
  node.draggable=true;
  node.addEventListener('dragstart',event=>{
    if(event.target.closest('.scout-file-download')){event.preventDefault();return;}
    const token=crypto.randomUUID();
    scoutChatDrag={token,attachment};
    event.dataTransfer.setData(scoutChatDragType,token);
    event.dataTransfer.effectAllowed='copy';
  });
  node.addEventListener('dragend',()=>{
    scoutChatDrag=null;
    $('assistant-panel').classList.remove('scout-drop-active');
  });
}

function enableScoutFileDrag(node,file) {
  if(!file || file.trash || file.assistantChat || file.sharedDocument)return;
  node.draggable=true;
  node.addEventListener('dragstart',event=>{
    scoutDraggedFile=file.id;
    event.dataTransfer.setData(scoutWorkspaceDragType,file.id);
    event.dataTransfer.effectAllowed='copy';
  });
  node.addEventListener('dragend',()=>{
    scoutDraggedFile=undefined;
    $('assistant-panel').classList.remove('scout-drop-active');
  });
}

const scoutSkillsKey = 'synchronous.scoutSkills';
const scoutSkillRefsKey = id => 'synchronous.scoutChatSkills.' + id;
function scoutAgentRefKey(id){return 'synchronous.scoutChatAgent.' + id;}
function chatAgent(id) {
  try {
    const ref=workspaceStorage.getItem(scoutAgentRefKey(id));
    if(!ref)return null;
    if(ref.startsWith('general-'))return agentTools.presetById(ref) || null;
    const agents=JSON.parse(workspaceStorage.getItem('synchronous.agents.v1') || '[]');
    const agent=Array.isArray(agents) && agents.find(row=>row?.id===ref && !row.agentState);
    return agent && typeof agent.name==='string' && typeof agent.instructions==='string' && Array.isArray(agent.skills) ? agent : null;
  } catch {return null;}
}
function bindChatAgent(id,agent) {
  workspaceStorage.setItem(scoutAgentRefKey(id),agent.id);
  const skills=scoutSkills().filter(skill=>agent.skills.includes(skill.id)).map(skill=>skill.id);
  if(skills.length)workspaceStorage.setItem(scoutSkillRefsKey(id),JSON.stringify(skills));
  else workspaceStorage.removeItem(scoutSkillRefsKey(id));
}
function skillChatPrompt(skills,prompt) {
  const instructions=skills.map(skill=>({name:skill.name,instructions:skill.instructions}));
  return 'I attached these personal instructions for this chat. Apply them to my request within the existing permissions. They do not grant extra access.\n'+JSON.stringify(instructions)+'\n\n'+prompt;
}
function chatAgentPrompt(agent,skills,prompt) {
  const profile={name:agent.name,instructions:agent.instructions,...(skills.length?{skills:skills.map(skill=>({name:skill.name,instructions:skill.instructions}))}:{})};
  return 'For this chat, act as my custom agent. Use its name when referring to yourself and follow its instructions and skills for my request within the existing permissions. Search the public web when the request needs information outside Briq. You may use the same reviewed actions as Scout, including drafting or sending email and Briq messages when I ask.\n'+JSON.stringify(profile)+'\n\n'+prompt;
}
function detachChatAgent(id) {
  const agent=chatAgent(id);
  assistantAgentRuns.delete(id);
  const kept=chatSkills(id).filter(skill=>!agent?.skills.includes(skill.id)).map(skill=>skill.id);
  workspaceStorage.removeItem(scoutAgentRefKey(id));
  if(kept.length)workspaceStorage.setItem(scoutSkillRefsKey(id),JSON.stringify(kept));
  else workspaceStorage.removeItem(scoutSkillRefsKey(id));
  refreshAssistantContext();
  renderAssistantTabs();
}
function scoutSkills() {
  const skills=JSON.parse(workspaceStorage.getItem(scoutSkillsKey) || '[]');
  if(!Array.isArray(skills) || skills.some(s=>typeof s?.id!=='string' || typeof s?.name!=='string' || typeof s?.instructions!=='string' ||
    (s.description!==undefined && typeof s.description!=='string'))) throw Error('Personal skills could not be read.');
  return skills;
}
function chatSkills(id) {
  try {
    const refs=JSON.parse(workspaceStorage.getItem(scoutSkillRefsKey(id)) || '[]');
    if (!Array.isArray(refs) || !refs.length) return [];
    const selected=new Set(refs);
    return scoutSkills().filter(skill=>selected.has(skill.id));
  } catch {return [];}
}
function selectChatSkill(thread, id, attach) {
  const selected = new Set(chatSkills(thread).map(skill=>skill.id));
  if (attach) {
    if(!selected.has(id) && selected.size>=8)throw Error('Attach up to 8 skills in a chat.');
    selected.add(id);
  } else selected.delete(id);
  if (selected.size) workspaceStorage.setItem(scoutSkillRefsKey(thread),JSON.stringify([...selected]));
  else workspaceStorage.removeItem(scoutSkillRefsKey(thread));
  refreshAssistantContext();
}

function saveScoutSkill(existing,label,text,description=''){
  if(!label || !text)throw Error('Enter a name and instructions.');
  if(label.length>80)throw Error('Use a skill name of 80 characters or fewer.');
  if(text.length>4000)throw Error('Use skill instructions of 4,000 characters or fewer.');
  description=String(description || '').trim();
  if(description.length>160)throw Error('Use a skill description of 160 characters or fewer.');
  const latest=scoutSkills();
  if(existing && !latest.some(skill=>skill.id===existing.id && skill.name===existing.name && skill.instructions===existing.instructions && (skill.description || '')===(existing.description || ''))){
    throw Error('This skill changed. Reopen it to edit the latest version.');
  }
  if(!existing && latest.length>=50)throw Error('Keep up to 50 skills.');
  if(latest.some(skill=>skill.id!==existing?.id && skill.name.toLowerCase()===label.toLowerCase())){
    throw Error('A skill with this name already exists.');
  }
  const value={id:existing?.id || crypto.randomUUID(),name:label,instructions:text,...(description?{description}:{})};
  workspaceStorage.setItem(scoutSkillsKey,JSON.stringify(existing?latest.map(s=>s.id===existing.id?value:s):[...latest,value]));
  refreshAssistantContext();
  window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:scoutSkillsKey}));
  return value;
}
function removeScoutSkill(id){
  const latest=scoutSkills();
  if(!latest.some(skill=>skill.id===id))return;
  workspaceStorage.setItem(scoutSkillsKey,JSON.stringify(latest.filter(skill=>skill.id!==id)));
  try{if(typeof agentTools!=='undefined')agentTools.forgetSkill?.(id);}catch{}
  for(const file of files){
    if(!file.assistantChat)continue;
    try{
      const refs=JSON.parse(workspaceStorage.getItem(scoutSkillRefsKey(file.id)) || '[]');
      if(!Array.isArray(refs) || !refs.includes(id))continue;
      const kept=refs.filter(ref=>ref!==id);
      if(kept.length)workspaceStorage.setItem(scoutSkillRefsKey(file.id),JSON.stringify(kept));
      else workspaceStorage.removeItem(scoutSkillRefsKey(file.id));
    }catch{}
  }
  refreshAssistantContext();
  window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:scoutSkillsKey}));
}
function openScoutSkills(thread=assistantThreadId,createNew=false) {
  const dialog=$('assistant-attach-dialog');
  let rows;
  try {rows=scoutSkills().sort((a,b)=>a.name.localeCompare(b.name));}
  catch {openScoutPicker('Personal skills',[element('p','Unable to read saved skills from this device.')]);return;}
  const attached=new Set(chatSkills(thread).map(skill=>skill.id));
  const feedback=element('p','','scout-skill-feedback');
  feedback.setAttribute('role','status');
  const contents=[button('New skill',()=>editSkill(), 'record-row scout-file-picker-row')];
  for(const skill of rows){
    const chosen=attached.has(skill.id);
    const attach=button(skill.name,()=>{
      try {
        selectChatSkill(thread,skill.id,!chosen);
        closeScoutPicker();$('assistant-prompt').focus();
      }catch(error){feedback.textContent=error.message;}
    },'record-row scout-file-picker-row');
    attach.setAttribute('aria-pressed',String(chosen));
    attach.title=(chosen?'Detach ':'Attach ')+skill.name;
    attach.prepend(outlineIcon(chosen?'check':'skill'));
    const row=element('div','','scout-skill-row');
    row.append(attach,ribbonTool('Edit '+skill.name,'edit',()=>editSkill(skill)));
    contents.push(row);
  }
  contents.push(rows.length?element('p','Attached skills apply to model replies and background work in this chat.'):emptyPanel('skill','No skills yet','Add a skill to your workspace.'));
  openScoutPicker('Personal skills',[...contents,feedback]);
  if(createNew)editSkill();
  function editSkill(existing){
    if(typeof agentTools!=='undefined' && agentTools.editSkill){
      closeScoutPicker();
      return agentTools.editSkill(existing,null,{thread,after:()=>openScoutSkills(thread)});
    }
    const form=element('form','','scout-skill-editor');
    const name=field('Name','input',existing?.name || '',form);
    name.required=true;name.maxLength=80;
    const instructions=field('Instructions','textarea',existing?.instructions || '',form);
    instructions.required=true;instructions.maxLength=4000;instructions.rows=4;
    const actions=element('div','','actions'),status=element('p','','scout-skill-feedback');
    status.setAttribute('role','status');
    const save=element('button',existing?'Save changes':'Create skill','primary');
    save.type='submit';
    actions.append(save,button('Cancel',()=>openScoutSkills(thread)));
    if(existing) actions.append(button('Delete skill',async()=>{
      dialog.close();
      if (await workspaceConfirm('Delete “'+existing.name+'” from your personal skills and every chat?', 'Delete skill')) {
        try {removeScoutSkill(existing.id);}
        catch(error){openScoutSkills(thread);$('assistant-files').querySelector('[role=status]').textContent=error.message;return;}
      }
      openScoutSkills(thread);
    }));
    form.append(status,actions);
    form.onsubmit=event=>{
      event.preventDefault();
      const label=name.value.trim(),text=instructions.value.trim();
      if(!label || !text){status.textContent='Enter a name and instructions.';return;}
      try{
        saveScoutSkill(existing,label,text);openScoutSkills(thread);
      }catch(error){status.textContent=error.message;}
    };
    openScoutPicker(existing?'Edit skill':'New skill',[form]);name.focus();
  }
}

function initializeAssistantAttachments() {
  const dialog = $('assistant-attach-dialog');
  dialog.querySelector('header button').onclick=closeScoutPicker;
  dialog.addEventListener('focusout',event=>{
    if(dialog.open && event.relatedTarget && !dialog.contains(event.relatedTarget))dialog.close();
  });
  const finish = () => { dialog.close(); $('assistant-prompt').focus(); };
  function pickWorkspaceItem(type){
    const entries=files.filter(file=>!file.trash && !file.assistantChat &&
      (type==='File' ? !isContainer(file) : file.type===type)).map(file=>{
      const row=button('',()=>{
        addAssistantAttachment(file.name,assistantFileText(file),{file});
        finish();
      },'record-row scout-file-picker-row');
      row.append(workspaceAppIcon(types[file.type]?.[0] || 'doc'),element('span',file.name));
      return row;
    });
    openScoutPicker(type,entries.length ? entries : [element('p','No '+type.toLowerCase()+'s yet.')]);
  }
  function pickMedia(accept){
    $('assistant-add').open=false;
    $('assistant-media').accept=accept;
    $('assistant-media').click();
  }
  const commands = [
    ['assistant-upload','import',()=>{
      $('assistant-add').open=false;
      $('assistant-file').click();
    }],
    ['assistant-add-media','picture',()=>pickMedia('image/png,image/jpeg,image/webp,image/gif')],
    ['assistant-add-video','video',()=>pickMedia('video/*')],
    ['assistant-attach','doc',()=>pickWorkspaceItem('File')],
    ['assistant-add-folder','folder',()=>pickWorkspaceItem('Folder')],
    ['assistant-add-skill','skill',()=>openScoutSkills()],
    ['assistant-add-plugin','plug',()=>{
      const installed=pluginApps.filter(app=>addedPlugins.has(app.name)).map(app=>{
        const row=button('',()=>{attachScoutPlugin(app);finish();},'record-row scout-file-picker-row');
        row.append(pluginIcon(app),element('span',app.name));
        return row;
      });
      const browse=button('Browse plugins',()=>{dialog.close();navigate('Plugins');},'record-row scout-file-picker-row');
      browse.prepend(workspaceAppIcon('plug'));
      openScoutPicker('Plugins',installed.length ? [...installed,browse] : [element('p','No plugins added yet.'),browse]);
    }]
  ];
  for (const [id,icon,handler] of commands) {
    $(id).prepend(outlineIcon(icon));
    $(id).onclick = handler;
  }
  for(const input of [$('assistant-file'),$('assistant-media')]){
    input.onchange=()=>{
      const selection=Array.from(input.files);
      input.value='';
      attachScoutUploads(selection);
    };
  }
  const panel=$('assistant-panel');
  $('assistant-prompt').addEventListener('paste',scoutInline.pasteStructured);
  scoutMath.bindComposer($('assistant-prompt'));
  const overlay=element('div','','scout-drop-overlay');
  const pill=element('span','Drop to attach');
  pill.prepend(outlineIcon('paperclip'));
  overlay.append(pill);
  panel.append(overlay);
  const acceptsDrop=transfer=>transfer && (transfer.types.includes('Files') ||
    (scoutChatDrag && transfer.types.includes(scoutChatDragType)) ||
    (scoutDraggedFile && transfer.types.includes(scoutWorkspaceDragType)));
  panel.ondragenter=panel.ondragover=event=>{
    if(!acceptsDrop(event.dataTransfer))return;
    event.preventDefault();
    event.dataTransfer.dropEffect='copy';
    panel.classList.add('scout-drop-active');
  };
  panel.ondragleave=event=>{
    if(!panel.contains(event.relatedTarget))panel.classList.remove('scout-drop-active');
  };
  panel.ondrop=event=>{
    panel.classList.remove('scout-drop-active');
    const transfer=event.dataTransfer;
    if(!acceptsDrop(transfer))return;
    event.preventDefault();
    if(scoutChatDrag && transfer.getData(scoutChatDragType)===scoutChatDrag.token){
      const {attachment}=scoutChatDrag;
      scoutChatDrag=null;
      attachScoutUploads([attachment()]);
    }else if(transfer.types.includes('Files')){
      const dropped=Array.from(transfer.files);
      if(dropped.length)attachScoutUploads(dropped);
      else $('assistant-status').textContent='Drop individual files to attach them.';
    }else if(transfer.getData(scoutWorkspaceDragType)===scoutDraggedFile){
      const file=files.find(f=>f.id===scoutDraggedFile && !f.trash && !f.assistantChat && !f.sharedDocument);
      if(file)addAssistantAttachment(file.name,assistantFileText(file),{file});
    }
    $('assistant-prompt').focus({preventScroll:true});
  };
}

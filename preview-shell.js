function startWorkspaceShell(){
const groups={Home:['Home'],Space:spaceLibraryViews,Mail:['Email','Drafts'],Messages:['Messages'],Calendar:['Calendar','Scheduled'],Meetings:['Meetings'],More:['Tasks','CRM','Code','Organizations','Simulations','Agents','Plugins','Trash']};
const rail=document.createElement('div');rail.className='preview-rail';rail.setAttribute('role','navigation');rail.ariaLabel='Apps';
const sidebar=document.querySelector('aside.sidebar');sidebar.prepend(rail);
const contextViewport=element('div','','context-viewport');
const context=element('section','','preview-context');
contextViewport.append(context);
sidebar.insertBefore(contextViewport,$('nav'));
const mobile=document.createElement('button');mobile.className='preview-sections';mobile.textContent='Browse';mobile.onclick=()=>{sidebar.classList.toggle('peek');mobile.setAttribute('aria-expanded',sidebar.classList.contains('peek'))};$('workspace-path').before(mobile);
const buttonFor=(text,icon,action)=>{const b=document.createElement('button');b.type='button';b.title=b.ariaLabel=text;if(icon)b.append(outlineIcon(icon));b.onclick=action;return b};
const createWrap=$('new').parentElement;
createWrap.className='new-wrap preview-create';
rail.append(createWrap,$('search-toggle'));
$('new').ariaLabel='New';
$('new').setAttribute('aria-haspopup','dialog');
$('new').replaceChildren(outlineIcon('plus'),element('span','New','create-label'));
// Solid rail glyphs retain the pencil, envelope fold and calendar marks as cutouts.
const railIcons = {
  Browse: ['home', filledTabPaths.home],
  Home: ['composeChat'],
  Space: ['folder', 'M2 6a2.5 2.5 0 0 1 2.5-2.5h3.3c.8 0 1.6.4 2.1 1l1.1 1.4c.3.4.7.6 1.2.6h7.3A2.5 2.5 0 0 1 22 9H2Zm0 4.6h20v7.8a2.6 2.6 0 0 1-2.6 2.6H4.6A2.6 2.6 0 0 1 2 18.4Z'],
  Mail: ['mail', 'M4.5 4h15A2.5 2.5 0 0 1 22 6.5v11a2.5 2.5 0 0 1-2.5 2.5h-15A2.5 2.5 0 0 1 2 17.5v-11A2.5 2.5 0 0 1 4.5 4Zm-.8 2.2v2l7.1 4.7a2.2 2.2 0 0 0 2.4 0l7.1-4.7v-2L12 11.7Z'],
  Messages: ['message', 'M12 2a10 10 0 1 1-4.4 19L3 22.3a1 1 0 0 1-1.2-1.3L3.2 17A10 10 0 0 1 12 2Z'],
  Calendar: ['calendar', 'M6.5 4V2.8a1 1 0 0 1 2 0V4h7V2.8a1 1 0 0 1 2 0V4H19a2.5 2.5 0 0 1 2.5 2.5v2H2.5v-2A2.5 2.5 0 0 1 5 4Zm-4 6h19v9.2a2.3 2.3 0 0 1-2.3 2.3H4.8a2.3 2.3 0 0 1-2.3-2.3Zm4 2.5v2h2v-2Zm4.5 0v2h2v-2Zm4.5 0v2h2v-2Zm-9 4.3v2h2v-2Zm4.5 0v2h2v-2Z'],
  Meetings: ['video', 'M4.3 5.5h9.2a2.3 2.3 0 0 1 2.3 2.3v8.4a2.3 2.3 0 0 1-2.3 2.3H4.3A2.3 2.3 0 0 1 2 16.2V7.8a2.3 2.3 0 0 1 2.3-2.3ZM17.4 10l3.5-2.5a.8.8 0 0 1 1.3.7v7.6a.8.8 0 0 1-1.3.7L17.4 14Z'],
  More: ['more', 'M3 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm7 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0Zm7 0a2 2 0 1 0 4 0 2 2 0 1 0-4 0Z']
};
function activeTabFrame(){
  return document.querySelector('iframe.live-tab-body[data-nav-active]:not([hidden])');
}
function showRoute(route, sectionTitle = null){
  if($('settings-dialog').open)window.hideSettingsPage?.(true);
  const frame=activeTabFrame();
  if(frame){
    frame.contentWindow.tabNavigationController?.rememberTab();
    const open=()=>frame.contentWindow.showTabRoute?.(route,sectionTitle);
    if(frame.contentWindow.showTabRoute)open();else frame.addEventListener('load',open,{once:true});
    syncRailSelection();
    renderContext(Object.keys(groups).find(group=>groups[group].includes(route)) || 'More');
    return;
  }
  workspaceSearch.close();
  if(route!=='Home'&&document.body.classList.contains('preview-scout'))toggleAssistant(false);
  if(route==='Home'){
    const needsHomeDraft=!!homeChatFolderId || !!assistantConversation();
    navigate('Home');
    if(isFullPageScout()){
      if(needsHomeDraft)openAssistantThread(null);
      assistantHomeTabs.add(assistantThreadId);
      renderAssistantTabs();
    }
  }else if(route==='Email')openMailFolder('inbox',null,null,undefined,sectionTitle);
  else if(route==='Skills')navigate('Agents',null,null,sectionTitle,{section:'skills'});
  else navigate(route,null,null,sectionTitle);
  sync();
}
window.showTabRoute=showRoute;
const logo=buttonFor('Briq','home',null);
logo.classList.add('briq-logo');
// Fit the mark to whole pixel bounds at 24px, including on standard-density screens.
logo.innerHTML = `<svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" shape-rendering="geometricPrecision">
  <path d="M12 1C6 1 2 5.55 2 11.45C2 17.75 7.45 23 13.4 23C17.9 23 22 20.45 22 16.7C22 13.6 19.55 11.7 19.25 8.45C18.95 4.1 17.15 1 12 1Z"/>
</svg>`;
rail.prepend(logo);
const moreContent=document.createElement('div');
function filterSidebar(){
  if(!contextFilter.hidden){
    closeSidebarFilter();
    return;
  }
  if(contextOverlaysPage())sidebar.classList.add('peek');
  else document.body.classList.remove('context-closed');
  contextFilter.hidden=false;
  searchSidebarButton.ariaExpanded="true";
  contextFilter.focus();
}
const morePageIcons = {Tasks:'form',Code:'code',Organizations:'building',CRM:'people',Plugins:'plug',Skills:'skill',Simulations:'simulation',Agents:'agents',Trash:'trash'};
const sidebarApps=[];
const appTriggers=new Map();
function registerApp(id,label,icon,run,{primary=false}={}){
  const open=()=>{briqPreferences.acknowledgeActivity(id);run();};
  const trigger=buttonFor(label,icon,open);
  trigger.dataset.group=id;
  const entry=buttonFor(label,icon,()=>{closeFlyout(true);open();});
  entry.append(label);
  sidebarApps.push({id,label,icon,trigger,entry,primary});
  appTriggers.set(id,trigger);
  return trigger;
}
function showRailNotifications(group){
  const trigger=rail.querySelector('[data-group="'+group+'"]');
  const popover=$('workspace-notifications');
  popover.tabIndex=-1;
  popover.showPopover({source:trigger});
  popover.focus({preventScroll:true});
}
for(const group of ['Browse',...Object.keys(groups)]){
  const [icon,solidPath]=railIcons[group];
  const button=group==='More'?buttonFor(group,icon,null):registerApp(group,group==='Browse'?'Home':workspaceViewLabel(group),icon,()=>{
    if(group==='Browse')return openWorkspaceHome();
    // Reuse a blank Chat tab when leaving the dashboard. Keep named threads separate.
    if(group==='Home' && !viewingCallTab() && activeTabFrame()?.hasAttribute('data-browser-view') && !document.body.classList.contains('tab-body-split')){
      const chat=orderedTabs().find(tab=>{
        const frame=liveBodies.get(tab);
        if(!frame?.hidden)return false;
        const page=frame.contentWindow?.workspaceTabLocation?.();
        return page?.type==='Page' && page.glyph==='composeChat';
      });
      if(chat){
        showBodies(chat);
        openContextSidebar();
        return;
      }
    }
    showRoute(groups[group][0],group==='Space' || group==='Mail' ? group : null);
    openContextSidebar();
  },{primary:true});
  if(solidPath){
    const svg=button.firstElementChild;
    const solid=document.createElementNS(svg.namespaceURI,'path');
    solid.classList.add('rail-selected-glyph');
    solid.setAttribute('d',solidPath);
    svg.append(solid);
  }
  button.dataset.group=group;
  rail.append(button);
}
for(const [page,icon] of Object.entries(morePageIcons)){
  registerApp(page,workspaceViewLabel(page),icon,()=>{
    showRoute(page,null);
    if(!contextOverlaysPage())openContextSidebar();
  },{primary:page==='Tasks'});
}
installSidebarCustomizer(rail,sidebarApps,moreContent,syncRailSelection);

function sectionControls(group, body, actions, activate) {
  body.dataset.navGroup=group;
  function option(parent,label,icon,run,selected=false) {
    const b=buttonFor(label,icon,()=>{
      body.querySelector('details[data-chosen]')?.removeAttribute('data-chosen');
      activate(run);
    });
    if(label==='New' && icon==='plus') b.classList.add('sidebar-create-action');
    if(parent!==actions){
      b.append(element('span',label,'context-item-label'));
    }
    if(selected)b.setAttribute('aria-current','page');
    parent.append(b);
    return b;
  }
  return {
    item:(...args)=>option(body,...args),
    action:(...args)=>option(actions,...args),
    disclosure(label,icon,showChevron=true) {
      const details=element('details','','section-disclosure');
      const summary=element('summary');
      summary.ariaLabel=label;
      summary.append(outlineIcon(icon),element('span',label));
      if(showChevron)summary.append(outlineIcon('next'));
      details.append(summary);
      body.append(details);
      summary.addEventListener('click',()=>{
        if(group==='Home' || group==='Browse' || details.classList.contains('sidebar-create-menu'))return;
        body.querySelector('details[data-chosen]')?.removeAttribute('data-chosen');
        if(!details.open && !details.querySelector('.provider-check'))details.dataset.chosen='';
      });
      details.addEventListener('keydown',event=>{
        if(event.key==='Escape' && details.open){
          event.stopPropagation();
          event.preventDefault();
          details.open=false;
          summary.focus();
        }
      });
      return {checkbox(name,src,checked,change){
        const row=element('label','','provider-check');
        const logo=element('img');logo.alt='';logo.src=src;
        const input=element('input');input.type='checkbox';input.checked=checked;
        input.onchange=()=>change(input.checked);
        row.append(logo,element('span',name),input);details.append(row);
        return input;
      },empty:text=>details.append(element('p',text,'section-nav-empty')),item:(name,glyph,run,selected)=>option(details,name,glyph,()=>{if(details.classList.contains('sidebar-create-menu'))details.open=false;run()},selected)};
    },
    section:label=>body.append(element('h3',label)),
    empty:text=>body.append(element('p',text,'section-nav-empty')),
    go:showRoute, search:()=>$('search-toggle').click(), notifications:()=>showRailNotifications(group),
    openNew:openCreationPicker, newChat:()=>openScoutHome()
  };
}
function groupSidebarChoices(body){
  if(body.dataset.navGroup==='Home'){
    const records=new Map(files.map(file=>[file.id,file]));
    for(const section of body.querySelectorAll('.section-disclosure:not(.sidebar-create-menu)')){
      section.classList.add('history-disclosure');
      for(const link of section.querySelectorAll('button')){
        link.querySelector('svg')?.remove();
        const file=records.get(link.dataset.navFile);
        if(file){
          const next=link.nextSibling;
          section.insertBefore(historyItemRow(file,link),next);
        }
      }
    }
  }
  for(const menu of body.querySelectorAll('details.sidebar-create-menu,details:has(> .provider-check)')){
    const choices=element('div','','sidebar-create-choices');
    choices.append(...Array.from(menu.children).slice(1));
    menu.append(choices);
  }
}
function nativeWorkspaceTab(){
  // Split panes hide their original buttons from the main tab strip.
  if(document.body.classList.contains('tab-body-split'))return splitItems.find(tab=>!liveBodies.has(tab));
  return currentTabButton();
}
// Home belongs to the current workspace tab, including its history and any call.
function showHomeInPlace(filter='Hub',onOpen){
  if(!closeEditor(()=>showHomeInPlace(filter,onOpen)))return;
  workspaceNavigation.rememberTab();
  if(searchPage.hidden){
    workspaceSearch.close();
    window.restoreTabSearch(new URLSearchParams('splitSearch='));
    if(searchPage.hidden)return;
    workspaceNavigation.changed();
    syncRailSelection();
    updateTabNavigation();
    document.dispatchEvent(new Event('workspace-tab-rendered'));
  }
  window.showHubFilter(filter);
  onOpen?.();
}
window.showHomeInPlace=showHomeInPlace;
function viewingCallTab(){
  return !!document.querySelector('#meeting-call-stage[data-active]:not([hidden],[data-outside-tab])');
}
function openWorkspaceHome(filter='Hub',savedPage){
  if($('settings-dialog').open)window.hideSettingsPage?.(true);
  const current=activeTabFrame();
  const owner=current?.contentWindow || window;
  const applySavedTitle=savedPage && (()=>{
    const tab=current ? [...liveBodies].find(([,frame])=>frame===current)?.[0] : nativeWorkspaceTab();
    if(!tab)return;
    setSavedPage(tab,savedPage);
    updateLocationLabel(tab,owner.workspaceTabLocation());
  });
  const show=()=>owner.showHomeInPlace?.(filter,applySavedTitle);
  if(current && !current.contentWindow.showHomeInPlace)current.addEventListener('load',show,{once:true});
  else show();
  openContextSidebar();
}
window.openWorkspaceHome=openWorkspaceHome;
const closeFlyout=installRailFlyout(rail,{
  logo, newButton:$('new'), searchButton:$('search-toggle'), moreContent,
  openNew:openCreationPicker,
  render(group,content,actions,close,trigger){
    const tools=Object.hasOwn(morePageIcons,group);
    const ui=sectionControls(group,content,actions,run=>{
      close(true);
      if(tools){
        if(rail.dataset.page!==group || rail.hasAttribute('data-launcher'))showRoute(group);
        if(!contextOverlaysPage())openContextSidebar();
      }
      run();
    });
    const target=activeTabFrame()?.contentWindow || window;
    if(group==='Browse')workspaceDashboard.shortcuts(ui,openWorkspaceHome);
    else if(tools)(target.renderToolsNavigation || renderToolsNavigation)(ui,group==='Skills'?'Agents':group);
    else (target.renderRailChoices || renderRailChoices)(group,ui);
    groupSidebarChoices(content);
  }
});
const dock=$('sidebar-footer');dock.classList.add('preview-account');document.body.append(dock);
const detail=document.createElement('section');detail.id='rail-detail';detail.popover='auto';detail.setAttribute('role','dialog');document.body.append(detail);
const hint=element('span','','rail-hover-label');
const hintText=element('span');
hint.append(hintText);
hint.id='rail-hover-label';
hint.setAttribute('role','tooltip');
hint.hidden=true;
dock.append(hint);
let hintSource=null;
function hideHint(){
  if(!hintSource)return;
  hintSource.removeAttribute('aria-describedby');
  hintSource=null;
  hint.hidden=true;
}
function railHint(trigger,label,onShow){
  trigger.removeAttribute('title');
  function show(){
    if(detail.matches(':popover-open'))return;
    hideHint();
    trigger.removeAttribute('title');
    hintSource=trigger;
    hintText.textContent=label();
    hint.style.top=(trigger.offsetTop+trigger.offsetHeight/2)+'px';
    trigger.setAttribute('aria-describedby',hint.id);
    hint.hidden=false;
    onShow?.();
  }
  trigger.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch')show()});
  trigger.addEventListener('pointerleave',event=>{
    if(hintSource===trigger && !hint.contains(event.relatedTarget) && !trigger.matches(':focus-visible'))hideHint();
  });
  trigger.addEventListener('focus',()=>{if(trigger.matches(':focus-visible'))show()});
  trigger.addEventListener('blur',()=>{if(hintSource===trigger)hideHint()});
}
hint.addEventListener('pointerleave',event=>{
  if(hintSource && !hintSource.contains(event.relatedTarget) && !hintSource.matches(':focus-visible'))hideHint();
});
document.addEventListener('keydown',event=>{if(event.key==='Escape')hideHint()});
window.addEventListener('blur',hideHint);

const percentLeft=new Intl.NumberFormat(undefined,{style:'percent',maximumFractionDigits:1});
let storageRequestInFlight;
function readRailStorage(){
  storageRequestInFlight??=workspaceStorageSummary().finally(()=>{storageRequestInFlight=null;});
  return storageRequestInFlight;
}
let usageRequestInFlight,latestUsage;
async function readRailUsage(){
  usageRequestInFlight??=workspaceUsageSummary(7).finally(()=>{usageRequestInFlight=null;});
  const summary=await usageRequestInFlight;
  const requests=summary.rows.reduce((sum,row)=>sum+row.requests,0);
  const remaining=Number.isFinite(summary.weeklyRemainingFraction)?weeklyAllowanceLabel(summary):null;
  latestUsage={requests,remaining,credits:summary.credits};
  return latestUsage;
}
function usageHint(){return latestUsage?'Weekly · '+(latestUsage.remaining || (latestUsage.requests===0?'100% left':'Allowance unavailable')):'Weekly usage';}
function storageLeft({used,quota}){
  return Number.isFinite(used) && Number.isFinite(quota) && quota>0 ? Math.max(0,Math.min(1,1-used/quota)) : null;
}
function storageSize(bytes){
  const gb=bytes/1e9;
  return gb>0 && gb<0.01 ? '<0.01 GB' : new Intl.NumberFormat(undefined,{maximumFractionDigits:2}).format(gb)+' GB';
}
function storageHint(storage){
  if(!storage)return 'Storage';
  const left=storageLeft(storage);
  if(left!==null)return 'Storage · '+percentLeft.format(left)+' left';
  return Number.isFinite(storage.used)?'Storage · '+storageSize(storage.used):'Storage';
}
let generation=0;
function positionDetail(){
 const box=detail.source.getBoundingClientRect(), left=Math.ceil(rail.getBoundingClientRect().right)+4;
 detail.style.left=left+'px';detail.style.maxWidth=railPopupWidth(left, true);
 detail.style.bottom=Math.max(8,innerHeight-box.bottom)+'px';
}
const detailLayout=()=>{if(detail.matches(':popover-open'))positionDetail();};
new ResizeObserver(detailLayout).observe(context);
window.addEventListener('resize',detailLayout);
function showDetail(trigger,title){
 hideHint();
 const already=detail.matches(':popover-open')&&detail.source===trigger;
 if(detail.matches(':popover-open'))detail.hidePopover();
 if(already)return false;
 detail.source=trigger;detail.setAttribute('aria-label',title);detail.replaceChildren();
 positionDetail();
 detail.showPopover({source:trigger});trigger.setAttribute('aria-expanded','true');return true;
}
detail.addEventListener('beforetoggle',e=>{if(e.newState==='closed'){generation++;detail.source?.setAttribute('aria-expanded','false')}});
function closeAccountDetail(restoreFocus=false){
  const source=detail.source;
  detail.hidePopover();
  if(restoreFocus)source?.focus({preventScroll:true});
}
function dismissRailDetail(){
  if(detail.matches(':popover-open'))detail.hidePopover();
}
function watchFrameDetailDismiss(frame){
  const bind=()=>{
    if(frame.hasAttribute('sandbox') && !frame.sandbox.contains('allow-same-origin'))return;
    try{
      const doc=frame.contentDocument;
      if(!doc || doc.__railDetailDismiss)return;
      doc.__railDetailDismiss=true;
      doc.addEventListener('pointerdown',dismissRailDetail,true);
      for(const nested of doc.querySelectorAll('iframe'))watchFrameDetailDismiss(nested);
    }catch{}
  };
  frame.addEventListener('load',bind);
  bind();
}
window.addEventListener('blur',dismissRailDetail);
document.addEventListener('pointerdown',event=>{
  if(!detail.matches(':popover-open'))return;
  if(detail.contains(event.target) || detail.source?.contains(event.target))return;
  dismissRailDetail();
},true);
detail.addEventListener('keydown',event=>{
  if(event.key==='Escape'){
    event.preventDefault();event.stopPropagation();closeAccountDetail(true);
  }else if(event.key==='Tab'){
    const items=detail.querySelectorAll('button,a[href]');
    if(event.shiftKey && document.activeElement===items[0]){
      event.preventDefault();closeAccountDetail(true);
    }else if(!event.shiftKey && document.activeElement===items[items.length-1]){
      closeAccountDetail(true);
    }
  }
});
function detailButton(label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;detail.append(b);return b}
function heading(title){detail.append(element('strong',title,'detail-heading'))}
function syncAppearanceSwitch(){
  detail.querySelector('.appearance-switch')?.setAttribute('aria-checked',String(window.synchronousTheme.theme==='dark'));
}
window.addEventListener('synchronous-theme',syncAppearanceSwitch);
const notificationButton=$('notifications-toggle');
detail.addEventListener('beforetoggle',event=>{
  if(event.newState==='closed' && detail.contains(notificationButton))
    $('notification-menu-storage').append(notificationButton);
});
notificationButton.onclick=()=>{
  closeAccountDetail(true);
  const inbox=$('workspace-notifications');
  inbox.showPopover({source:profile});
  $('notifications-close').focus({preventScroll:true});
};
function accountMenu(){
  const user=window.briqIdentity || window.betaAccount;
  detail.replaceChildren();
  const divider=()=>detail.append(document.createElement('hr'));
  const settings=section=>{closeAccountDetail(true);openWorkspaceSettings(section)};
  const name=workspaceStorage.getItem(displayNameKey) || user?.name || 'Your profile';
  const identity=element('div','','profile-menu-identity');
  const icon=element('span','','profile-menu-avatar');
  icon.append(outlineIcon('profile'));
  const labels=element('div');
  labels.append(element('b',name),element('small',user?.plan || $('sidebar-profile-plan').textContent));
  identity.append(icon,labels);detail.append(identity);divider();
  detailButton('Personalization',()=>settings('memory'));
  detailButton('Profile',()=>settings('profile'));
  detail.append(notificationButton);
  detailButton('Settings',()=>settings());
  const appearance=detailButton('Appearance',()=>{
    const theme=window.synchronousTheme;
    theme.set(theme.theme==='dark'?'light':'dark');
  });
  appearance.className='appearance-switch';
  appearance.setAttribute('role','switch');
  appearance.setAttribute('aria-label','Appearance: dark mode');
  appearance.append(element('span','','appearance-track'));
  syncAppearanceSwitch();
  divider();
  for(const [name,url] of [['Help','#readme'],['Support','/issues']]){
    const link=element('a',name);
    link.href='https://github.com/rahulpalle/synchronous-office-suite'+url;
    link.target='_blank';link.rel='noopener';
    detail.append(link);
  }
  detailButton('Sign out',()=>{
    if(!window.briqIdentity && window.betaAccount){closeAccountDetail();$('settings-sign-out').click();return}
    location.assign('/sign-in.html#logout');
  });
}
const profile=$('sidebar-profile');
profile.setAttribute('aria-controls',detail.id);
profile.onclick=()=>{
  if(showDetail(profile,'Account')){
    accountMenu();
    detail.querySelector('button').focus();
  }
};
railHint(profile,()=>{
  const plan=((window.briqIdentity || window.betaAccount)?.plan || $('sidebar-profile-plan').textContent).replace(/\s+plan$/i,'').trim();
  return 'Profile · '+plan;
});
for(const [title,key] of [['Usage','usage'],['Storage','storage']]){
 const trigger=buttonFor(title,key,async()=>{
 if(!showDetail(trigger,title))return;const version=++generation;
 const usage=key==='usage';
 function row(label,value){const r=element('div','','quota-row'),v=element('span',value);r.append(element('span',label),v);detail.append(r);return v}
 const remaining=row(usage?'Weekly limit':'Storage limit',usage?'':'Checking…');
 const balance=row(usage?'Credits':'Storage used',usage?'':'Checking…');
 if(usage){
   remaining.parentElement.hidden=balance.parentElement.hidden=!latestUsage;
   if(latestUsage){remaining.textContent=latestUsage.remaining || (latestUsage.requests===0?'100% left':'Unavailable');balance.textContent=latestUsage.credits==null?'Unavailable':latestUsage.credits+' credit'+(latestUsage.credits===1?'':'s');}
 }
 const divider=document.createElement('hr');
 detail.append(divider);
 const manage=detailButton('Manage '+key,()=>{closeAccountDetail(true);openWorkspaceSettings(key)});
 manage.focus({preventScroll:true});
 if(usage){
   const data=await readRailUsage().catch(()=>latestUsage);
   if(version!==generation)return;
   remaining.parentElement.hidden=balance.parentElement.hidden=false;
   remaining.textContent=data?.remaining || (data?.requests===0?'100% left':'Unavailable');
   const credits=data?.credits ?? 0;
   balance.textContent=data && Number.isFinite(credits) ? credits+' credit'+(credits===1?'':'s') : 'Unavailable';
 }else{
   const storage=await refreshStorage();
   if(version!==generation)return;
   const left=storage && storageLeft(storage);
   remaining.textContent=left==null?'Unavailable':percentLeft.format(left)+' left';
   balance.textContent=Number.isFinite(storage?.used)?storageSize(storage.used):'Unavailable';
 }
 });
 const face=element('span','','rail-dial '+key);
 face.setAttribute('aria-hidden','true');
 trigger.replaceChildren(face);
 let latestStorage=null;
 async function refreshStorage(){
   latestStorage=await readRailStorage().catch(()=>null);
   const fraction=latestStorage && storageLeft(latestStorage);
   if(fraction!=null)face.style.setProperty('--remaining',(100*fraction)+'%');
   else face.style.removeProperty('--remaining');
   if(hintSource===trigger)hintText.textContent=storageHint(latestStorage);
   return latestStorage;
 }
 if(key==='storage'){
   face.append(element('span','','storage-bar'));
   void refreshStorage();
   railHint(trigger,()=>storageHint(latestStorage),refreshStorage);
 }else{
   void readRailUsage().catch(()=>{});
   railHint(trigger,usageHint,async()=>{
     await readRailUsage().catch(()=>{latestUsage=null;});
     if(hintSource===trigger)hintText.textContent=usageHint();
   });
 }
 trigger.setAttribute('aria-controls',detail.id);
 trigger.setAttribute('aria-expanded','false');
 dock.prepend(trigger);
}
function contextOverlaysPage(){
  return narrowSidebar.matches;
}
function openContextSidebar(){
  document.body.classList.remove('context-closed');
  sidebar.classList.toggle('peek',contextOverlaysPage());
  mobile.setAttribute('aria-expanded','true');
}
function flip(){
  const overlay=contextOverlaysPage();
  if(overlay)sidebar.classList.toggle('peek');
  else document.body.classList.toggle('context-closed');
  mobile.setAttribute('aria-expanded',String(overlay?sidebar.classList.contains('peek'):!document.body.classList.contains('context-closed')));
}
function dismissSidebar(){
  sidebar.classList.remove('peek');
  mobile.setAttribute('aria-expanded','false');
}
document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&sidebar.classList.contains('peek')){dismissSidebar();mobile.focus()}
});
mobile.setAttribute('aria-controls','contextual-browser');
context.id='contextual-browser';
mobile.onclick=flip;mobile.title=mobile.ariaLabel='Open sidebar';mobile.replaceChildren(outlineIcon('sidebar'));
const contextHead=element('div','','context-head');
const contextTitle=element('h2');
const contextActions=element('div','','context-actions');
const contextFilter=element('input');
const contextBody=element('div','','section-choices');
contextBody.setAttribute('role','navigation');
const searchSidebarButton=buttonFor('Search sidebar','find',filterSidebar);
searchSidebarButton.ariaExpanded='false';
const collapseSidebar=buttonFor('Collapse sidebar','sidebar',flip);
collapseSidebar.setAttribute('aria-controls',context.id);
contextHead.append(contextTitle,contextActions,searchSidebarButton,collapseSidebar);
contextFilter.type='search';
contextFilter.ariaLabel='Filter sidebar';
contextFilter.hidden=true;
contextFilter.addEventListener('keydown',event=>{
  if(event.key==='Escape'){
    event.stopPropagation();
    closeSidebarFilter();
  }
});
function closeSidebarFilter(){
  contextFilter.value='';
  contextFilter.hidden=true;
  searchSidebarButton.ariaExpanded='false';
  filterContextChoices();
  searchSidebarButton.focus();
}
function filterContextChoices(){
  const query=contextFilter.value.trim().toLowerCase();
  let hasItem=false;
  // Hide section labels when all their rows have been filtered out.
  for(const row of Array.from(contextBody.children).reverse()){
    if(row.tagName==='H3'){
      row.hidden=!!query&&!hasItem;
      hasItem=false;
    }else if(row.tagName==='DETAILS'){
      const matchAll=row.firstElementChild.textContent.toLowerCase().includes(query);
      let count=0;
      for(const choice of row.querySelectorAll('button:not(.file-actions)')){
        const item=choice.closest('.scout-history-row') || choice;
        item.hidden=!matchAll&&!choice.ariaLabel.toLowerCase().includes(query);
        if(!item.hidden)count++;
      }
      row.hidden=!matchAll && count===0;
      if(query){
        row.dataset.beforeFilter ??= String(row.open);
        row.open=!row.hidden;
      }else if(row.dataset.beforeFilter!==undefined){
        row.open=row.dataset.beforeFilter==='true';
        delete row.dataset.beforeFilter;
      }
      hasItem ||= !row.hidden;
    }else{
      row.hidden=!!query&&(row.tagName!=='BUTTON'||!row.textContent.toLowerCase().includes(query));
      hasItem ||= !row.hidden;
    }
  }
}
contextFilter.addEventListener('input',filterContextChoices);
new MutationObserver(()=>{if(contextFilter.value)filterContextChoices()}).observe(contextBody,{childList:true});
const filterBar=element('div','','sidebar-filter-bar');
filterBar.append(outlineIcon('find'),contextFilter);
context.append(contextHead,filterBar,contextBody);

// The sliding panel retains its width even while clipped behind the rail.
function syncSidebarToggle(){
  const open=contextOverlaysPage()?sidebar.classList.contains('peek'):!document.body.classList.contains('context-closed');
  mobile.hidden=open;
  mobile.setAttribute('aria-expanded',String(open));
}
const sidebarStateObserver=new MutationObserver(syncSidebarToggle);
for(const target of [document.body,sidebar]){
  sidebarStateObserver.observe(target,{attributes:true,attributeFilter:['class']});
}
narrowSidebar.addEventListener('change',syncSidebarToggle);
syncSidebarToggle();

function renderToolsNavigation(ui,page=view){
  if(page==='CRM'){renderCrmNavigation(ui);return;}
  if(workspaceTools.has(page)){workspaceTools.navigation(ui,page);return;}
  if(page==='Tasks'){
    const create=ui.disclosure('New','plus');
    for(const [label,icon] of taskCreateChoices){
      const choice=create.item(label,icon,()=>sourceTaskDialog(null,label==='Task'?undefined:label));
      choice.closest('details').classList.add('sidebar-create-menu','task-sidebar-menu');
    }
    const accounts=ui.disclosure('All tasks','form');
    for(const [id,label,domain] of taskAccounts){
      const input=accounts.checkbox(label,workspaceAppIcons[domain],taskAccountScope.has(id),checked=>{
        if(checked)taskAccountScope.add(id);else taskAccountScope.delete(id);
        $('local-workspace').querySelector('.drive-task-controls')?.dispatchEvent(new Event('task-navigation'));
      });
      input.closest('details').classList.add('sidebar-create-menu','task-sidebar-menu','task-inboxes');
    }
    addSourceAction(accounts,'Tasks');
    taskNavigation.forEach(([label,icon])=>{
      if(label==='Archive'){
        for(const [name,section,glyph] of [['Teams','teams','people'],['Organizations','','building'],['Projects','projects','project']]){
          const row=ui.item(name,glyph,()=>navigate('Organizations',null,null,null,{section}));
          if(section==='teams')row.classList.add('task-sidebar-section-start');
        }
      }
      const choice=ui.item(label,icon,()=>changeTaskNavigation(label,taskAccountScope),label===taskListScope);
      if(['Queue','Archive','Tags'].includes(label))choice.classList.add('task-sidebar-section-start');
    });
  }else if(page==='Activity'){
    ui.section('Views');
    for(const name of activityScopes){
      ui.item(name,name==='Timeline'?'recent':'chart',()=>{
        const tabs=$('local-workspace').querySelectorAll('.activity-local-scopes button');
        Array.from(tabs).find(tab=>tab.textContent===name)?.click();
      },page===view && activeActivityScope===name);
    }
  }else if(page==='Plugins'){
    for(const [category,icon] of [['All apps','plug'],['Connected','link'],['Added','star']]){
      const row=ui.item(pluginCategoryLabel(category),icon,()=>{
        pluginCategory=category;
        $('plugin-search').value='';
        showRoute('Plugins');
      },page===view && category===pluginCategory&&!selectedPlugin);
      row.dataset.category=category;
    }
  }else if(page==='Trash'){
    trashViews.navigation(ui);
  }
}
window.renderToolsNavigation = renderToolsNavigation;
let contextLocation='';
function renderContext(group){
  const frame = activeTabFrame();
  const browserPage=(frame?.contentDocument || document).querySelector('.tab-search-page:not([hidden])');
  if(browserPage)group='Browse';
  const frameTitle = group==='Browse' ? 'Browse' : frame?.contentDocument?.querySelector('.preview-context h2')?.textContent;
  const location = group==='More' ? (frameTitle || view) : group;
  const same=location===contextLocation;
  const previous=same && contextBody.contains(document.activeElement) ? document.activeElement.ariaLabel : null;
  const chosen=same && contextBody.querySelector('details[open][data-chosen] > summary')?.ariaLabel;
  const expanded = new Set(same ? Array.from(contextBody.querySelectorAll('.section-disclosure'))
    .filter(item => (item.dataset.beforeFilter ?? String(item.open)) === 'true')
    .map(item => item.firstElementChild.ariaLabel) : []);
  const scroll=same ? contextBody.scrollTop : 0;
  if(!same){
    contextLocation=location;
    searchSidebarButton.ariaExpanded='false';
    contextFilter.hidden=true;
    contextFilter.value='';
  }
  contextTitle.textContent=group==='Browse' ? 'Home' : group==='Home' ? 'Chat' : frame ? frameTitle || group : group==='More' ? workspaceViewLabel(view) : group;
  contextBody.ariaLabel=contextTitle.textContent+' navigation';
  contextFilter.placeholder='Search';
  contextBody.replaceChildren();
  contextActions.replaceChildren();
  const ui=sectionControls(group,contextBody,contextActions,run=>run());
  if(group==='More')(frame?.contentWindow.renderToolsNavigation || renderToolsNavigation)(ui);
  else (activeTabFrame()?.contentWindow.renderRailChoices || renderRailChoices)(group,ui);
  groupSidebarChoices(contextBody);
  for(const item of contextBody.querySelectorAll('.section-disclosure')){
    const label=item.firstElementChild.ariaLabel;
    item.open=expanded.has(label);
    if(chosen===label)item.dataset.chosen='';
  }
  filterContextChoices();
  if(previous)Array.from(contextBody.querySelectorAll('button,summary')).find(b=>b.ariaLabel===previous)?.focus({preventScroll:true});
  contextBody.scrollTop=scroll;
}
const chatTabs=$('assistant-tabs'), newChat=$('assistant-new'), scoutHeader=newChat.parentElement;
// Full-page chats already use the main Scout composer. Give their side chat
// its own conversation and draft while reusing the regular Scout drawer.
const embeddedScout=window.parent!==window && window.name==='briq-scout-drawer';
let sideChatFrame;
function updateScoutTrigger(open){
  const trigger=$('assistant');
  if(window===top){
    open=document.body.classList.contains('tab-body-split');
    trigger.title=trigger.ariaLabel=open?'Unsplit tabs':'Open chat in split view';
    trigger.setAttribute('aria-expanded',String(open));
    trigger.setAttribute('aria-controls','right-pane-tabs');
    return;
  }
  trigger.setAttribute('aria-expanded',String(open));
  trigger.title=trigger.ariaLabel=open?'Close Scout sidebar':'Open Scout sidebar';
}
function refreshScoutPane(){
  if(sideChatFrame && !sideChatFrame.hidden)sideChatFrame.contentWindow.refreshAssistantContext?.();
  else if(!isFullPageScout() && !$('assistant-panel').inert)refreshAssistantContext();
}
function toggleChatDrawer(restore=null){
  if(!sideChatFrame){
    sideChatFrame=document.createElement('iframe');
    sideChatFrame.name='briq-scout-drawer';
    sideChatFrame.id='scout-chat-drawer';
    sideChatFrame.title='Scout sidebar chat';
    sideChatFrame.hidden=true;
    sideChatFrame.briqScoutRestore=restore;
    watchFrameDetailDismiss(sideChatFrame);
    sideChatFrame.src=workspaceRoute.hrefFromParams({view:'Recent'});
    document.body.append(sideChatFrame);
  }
  sideChatFrame.hidden=!sideChatFrame.hidden;
  updateScoutTrigger(!sideChatFrame.hidden);
  $('assistant').setAttribute('aria-controls',sideChatFrame.id);
  if(sideChatFrame.hidden)$('assistant').focus();
  else {
    refreshScoutPane();
    sideChatFrame.contentDocument?.getElementById('assistant-prompt')?.focus();
  }
}
$('assistant').addEventListener('click',event=>{
  briqPreferences.acknowledgeActivity('Scout');
  if(window!==top || embeddedScout)return;
  event.stopImmediatePropagation();
  if(document.body.classList.contains('tab-body-split'))mergePanes();
  else openChatSplit();
},true);
const chatPanel=$('assistant-panel'),chatSideSlot=chatPanel.parentElement;
const dockControls=element('div','','scout-dock-controls');
const closeDock=buttonFor('Close Scout drawer','close',()=>toggleAssistant(false));
const drawerMenu=libraryPopup('Scout chat options','more');
dockControls.append(drawerMenu.trigger,closeDock);
scoutHeader.append(drawerMenu.panel);
scoutHeader.append(dockControls);
const homeSurface=element('section','','scout-home-page');
homeSurface.setAttribute('aria-label','Scout');
$('workspace-content').after(homeSurface);
const homeHeading=element('h1','','scout-home-title');
chatPanel.prepend(homeHeading);
const starterPrompts=[
  ['Calendar','Plan my day around my meetings','Review my calendar for today. Suggest two blocks for focused work, leave time to prepare for meetings, and flag any conflicts. Ask me before changing my calendar.'],
  ['Email','Draft a reply to an email','Help me reply to the email I share. Lead with the answer, address each open question, and end with a clear next step. Keep it warm and brief.'],
  ['Space','Build a roadmap for my next project','Ask me about the goal, deadline, and team for my project. Then turn my answers into a roadmap with milestones, dependencies, and a first step I can take today.'],
  ['Note','Turn meeting notes into action items','Turn the meeting notes I share into a short recap, a list of decisions, and a table of action items. Mark missing owners and due dates as unassigned.'],
  ['Sheet','Find trends in a spreadsheet','Analyze the spreadsheet I attach. Identify the biggest changes and any unusual values, then recommend one chart that explains the most important trend.'],
  ['Ideas','Brainstorm three ways to solve a problem','Ask me what I am trying to solve and what constraints matter. Suggest three distinct approaches, compare their tradeoffs, and recommend one small experiment.'],
  ['Meetings','Prepare for my next meeting','Look at my next calendar event and help me prepare a short agenda. Include the decision we need to make, three questions to ask, and any details I should confirm.'],
  ['Doc','Polish a draft without losing my voice','Edit the draft I share for clarity. Keep my tone, remove repetition, and flag anything a reader might find confusing. Show me the revised draft first.'],
  ['Learning','Explain a topic with a practical example','Ask me what I want to learn and how much I already know. Explain the core idea with a practical example, then give me a short exercise to check my understanding.']
];
function starterIcon(kind){
  const glyph={Ideas:'brain',Learning:'message'}[kind] || connectors[kind];
  return workspaceTabIcon(kind,glyph);
}
function starterPlugin(){
  const available=pluginApps.filter(app=>addedPlugins.has(app.name) || pluginConnection(app)?.connected);
  return available[Math.floor(Math.random()*available.length)];
}
const starterSets=new Map();
const starters=element('div','','scout-starters');
starters.setAttribute('role','group');
starters.ariaLabel='Suggested prompts';
homeHeading.after(starters);
let previousSet=[];
function renderStarters(centered){
  const id=assistantThreadId;
  for(const key of starterSets.keys())if(!assistantNewTabs.has(key))starterSets.delete(key);
  if(!centered || !assistantNewTabs.has(id) || assistantConversation(id)){
    homeHeading.textContent='';
    starters.replaceChildren();
    delete starters.dataset.thread;
    return;
  }
  const agent=chatAgent(id);
  homeHeading.textContent=agent?'Chat with '+agent.name:files.find(f=>f.id===homeChatFolderId && !f.trash)?.name || 'How can I help you today?';
  const attached=[...assistantAttachments.values()].filter(source=>source.plugin).map(source=>source.name);
  const source=JSON.stringify(attached);
  if(starters.dataset.thread===id && starters.dataset.source===source)return;
  if(starters.dataset.thread!==id || !attached.length)starters.classList.remove('starter-added-badge');
  starters.dataset.source=source;
  starters.dataset.thread=id;
  starters.replaceChildren();
  if(!starterSets.has(id)){
    const pool=starterPrompts.filter(item=>!previousSet.includes(item));
    previousSet=Array.from({length:3},()=>pool.splice(Math.floor(Math.random()*pool.length),1)[0]);
    starterSets.set(id,{choices:new Set(previousSet),slot:previousSet[0],app:starterPlugin(),example:Math.floor(Math.random()*3)});
  }
  const {choices,slot,app,example}=starterSets.get(id);
  const active=attached.length?pluginApps.find(a=>a.name===attached.at(-1)):app;
  const input=$('assistant-prompt');
  for(const item of choices){
    const plugin=item===slot && active;
    const prompt=plugin?pluginExamples(plugin)[example]:item[2];
    const label=plugin?plugin.name+' · '+prompt.split('. ')[0]:item[1];
    const row=element('div','','scout-starter');
    const fill=buttonFor(label,null,()=>{
      if(input.value)return;
      if(plugin && !attached.includes(plugin.name)){
        starters.classList.toggle('starter-added-badge',$('assistant-attachments').hidden);
        attachScoutPlugin(plugin);
      }
      choices.clear();
      starters.replaceChildren();
      input.value=prompt;
      input.dispatchEvent(new Event('input',{bubbles:true}));
      input.focus({preventScroll:true});
      input.setSelectionRange(prompt.length,prompt.length);
    });
    fill.removeAttribute('title');
    fill.append(plugin?pluginIcon(plugin):starterIcon(item[0]),element('span',label));
    const preview=element('span',prompt,'starter-preview');
    preview.id='starter-preview-'+starterPrompts.indexOf(item);
    preview.setAttribute('role','tooltip');
    fill.setAttribute('aria-describedby',preview.id);
    const dismiss=buttonFor('Dismiss '+label,'close',event=>{
      const next=row.nextElementSibling || row.previousElementSibling;
      choices.delete(item);
      row.remove();
      if(!event.detail)(next?.firstElementChild || input).focus();
    });
    dismiss.removeAttribute('title');
    row.append(fill,dismiss,preview);
    starters.append(row);
  }
}

new MutationObserver(()=>renderStarters(isFullPageScout())).observe($('assistant-attachments'),{childList:true});
const homeChats=document.createElement('div');homeChats.className='home-chat-controls';
const backTab = buttonFor('Back','previous',()=>stepPage(-1));
const forwardTab = buttonFor('Forward','next',()=>stepPage(1));
const tabNavigation = element('div','','home-tab-navigation');
tabNavigation.setAttribute('role','group');
tabNavigation.ariaLabel = 'Page navigation';
tabNavigation.append(backTab,forwardTab);
// Only the tabs scroll. Keep history and creation controls outside the viewport.
function revealTab(strip){
  const selected=strip.querySelector('[data-workspace-selected],.pane-tab-group>[aria-pressed=true]')?.parentElement;
  if(!selected || strip.scrollWidth<=strip.clientWidth)return;
  const bounds=strip.getBoundingClientRect(),tab=selected.getBoundingClientRect();
  if(tab.left<bounds.left)strip.scrollLeft+=tab.left-bounds.left;
  else if(tab.right>bounds.right)strip.scrollLeft+=tab.right-bounds.right;
}
const stripObserver=new ResizeObserver(entries=>entries.forEach(entry=>revealTab(entry.target)));
function tabViewport(){
  const strip=element('div','','workspace-tab-viewport');
  stripObserver.observe(strip);
  return strip;
}
const mainStrip=tabViewport();
homeChats.append(tabNavigation,mainStrip,newChat);

function orderedTabs(){
  const tabs = [...homeChats.querySelectorAll('.assistant-tab>[role=tab],.closable-tab>button:first-child,.empty-chat-tab')];
  return tabs.filter(tab=>tab.getClientRects().length).sort((a,b)=>
    Number(a.parentElement.style.order)-Number(b.parentElement.style.order));
}
function selectedIndex(tabs){
  const current = tabs.find(tab=>tab.matches('.launcher-tab[aria-current]')) ||
    tabs.find(tab=>tab.hasAttribute('data-page-current')) ||
    tabs.find(tab=>tab.matches('[aria-pressed=true]')) ||
    tabs.find(tab=>tab.matches('[aria-selected=true],.empty-chat-tab'));
  return tabs.indexOf(current);
}
// The tab strip lives in the parent even when a document is in a live frame.
function alignFileName(){
  const host=window.name==='briq-split-tab' ? window.parent : window;
  const first=host.firstWorkspaceTab?.();
  const path=$('file-path');
  const input=path.querySelector('input'),back=path.querySelector('.editor-back');
  if(!input?.offsetWidth)return;
  const frame=host===window?null:window.frameElement;
  const frameLeft=frame?.getBoundingClientRect().left || 0;
  const pane=host.document.body.classList.contains('tab-body-split')?
    host.document.querySelector('.split-pane-nav[data-side="'+(frame?.dataset.side || (host.document.body.classList.contains('native-body-right')?'right':'left'))+'"] .pane-step'):null;
  const navBack=pane || host.document.querySelector('.global-tab-bar .home-tab-navigation > button');
  if(back && navBack?.offsetWidth){
    const nav=navBack.getBoundingClientRect();
    const left=nav.left+(nav.width-back.offsetWidth)/2-path.getBoundingClientRect().left-frameLeft;
    back.style.marginInlineStart=left+'px';
  }
  if(!first)return;
  const left=input.getBoundingClientRect().left+frameLeft;
  const width=first.getBoundingClientRect().right-left;
  if(width>0)input.style.width=width+'px';
  else input.style.removeProperty('width');
}
window.firstWorkspaceTab=()=>orderedTabs()[0]?.parentElement;
window.alignFileName=alignFileName;
function alignTaskPage(){
  const content=$('workspace-content');
  if(!content.querySelector('.drive-task-controls'))return;
  const frame=window.name==='briq-split-tab'?window.frameElement:null;
  const host=frame?window.parent.document:document;
  const bounds=content.getBoundingClientRect(),offset=frame?.getBoundingClientRect().left || 0;
  const back=host.querySelector('.global-tab-bar .home-tab-navigation button:first-child svg');
  const more=host.querySelector('.global-tab-bar > button[aria-label="Selected tab actions"]');
  if(!back?.getClientRects().length || !more?.getClientRects().length)return;
  const start=back.getBoundingClientRect().left-offset-bounds.left-8;
  const end=bounds.right+offset-more.getBoundingClientRect().right;
  // In a split pane the global menu may be outside the Tasks view.
  if(start>=0 && start<80)content.style.setProperty('--tasks-start',start+'px');
  else content.style.removeProperty('--tasks-start');
  if(end>=0 && end<80)content.style.setProperty('--tasks-end',end+'px');
  else content.style.removeProperty('--tasks-end');
}
window.alignTaskPage=alignTaskPage;

const nameObserver=new ResizeObserver(alignFileName);
nameObserver.observe($('file-path'));
function updateTabNavigation(){
  const tabs=orderedTabs(), index=selectedIndex(tabs);
  const changed=tabs[index] && !tabs[index].hasAttribute('data-workspace-selected');
  tabs.forEach((tab,i)=>tab.toggleAttribute('data-workspace-selected',i===index));
  if(changed)revealTab(mainStrip);
  refreshArrows();
  alignFileName();
  alignTaskPage();
  const frame=activeTabFrame()?.contentWindow;
  frame?.alignFileName?.();
  frame?.alignTaskPage?.();
  window.syncMeetingCallStage?.();
}
function pageNavigation(){
  const frame=activeTabFrame();
  return frame ? frame.contentWindow?.tabNavigationController : workspaceNavigation;
}
function refreshArrows(){
  const nav=pageNavigation();
  backTab.disabled=!nav?.canStep(-1);
  forwardTab.disabled=!nav?.canStep(1);
  if(document.body.classList.contains('tab-body-split'))splitHeaders.forEach((header,i)=>{
    const frame=liveBodies.get(splitItems[i]);
    const controller=frame?frame.contentWindow?.tabNavigationController:workspaceNavigation;
    header.querySelectorAll('.pane-step').forEach((arrow,j)=>arrow.disabled=!controller?.canStep(j?1:-1));
  });
}
function stepPage(delta){
  pageNavigation()?.step(delta);
}
window.refreshWorkspaceArrows=refreshArrows;
window.tabNavigationController=workspaceNavigation;
new MutationObserver(updateTabNavigation).observe(homeChats,{
  subtree:true,childList:true,attributes:true,attributeFilter:['aria-current','aria-pressed','aria-selected','data-page-current','hidden','style']
});
homeChats.addEventListener('click',event=>{
  if(event.target.closest('.assistant-tab>[role=tab],.space-tab-list .closable-tab>button:first-child,.empty-chat-tab')){
    for(const tab of homeChats.querySelectorAll('.launcher-tab[aria-current]'))tab.removeAttribute('aria-current');
  }
},true);

const tabBar = element('nav','','global-tab-bar');
tabBar.ariaLabel = 'Workspace tabs';
new ResizeObserver(updateTabNavigation).observe(homeChats);
const pageToolbar = document.querySelector('main > .topbar');
const pageHeader = element('div','','workspace-page-header');
pageToolbar.before(pageHeader);
pageHeader.append(tabBar,pageToolbar);
const tabMenu = libraryPopup('Selected tab actions','more');
tabMenu.trigger.classList.add('icon-button');
const leftTabMenu=libraryPopup('Left pane tab actions','more');
leftTabMenu.trigger.classList.add('icon-button','left-pane-actions');
leftTabMenu.trigger.hidden=true;
tabBar.append(mobile,homeChats,leftTabMenu.trigger,leftTabMenu.panel,tabMenu.trigger,$('assistant'),tabMenu.panel);
document.body.append($('workspace-notifications'));
for(const menu of [tabMenu,leftTabMenu,drawerMenu]) menu.panel.addEventListener('beforetoggle', event => {
  if(event.newState !== 'open') return;
  const drawer=menu===drawerMenu;
  const settings=!drawer && $('settings-dialog').open;
  if(!drawer && !settings && document.body.classList.contains('tab-body-split')){
    activateSplitTab(splitItems[menu===leftTabMenu?0:1]);
  }
  const frame=drawer || settings ? null : activeTabFrame();
  const owner=frame?frame.contentWindow:window;
  const tab=drawer ? null : frame ? [...liveBodies.keys()].find(t=>liveBodies.get(t)===frame) : nativeWorkspaceTab();
  const split=drawer?[]:(!embeddedScout && window.name !== 'briq-split-tab' ? [button(document.body.classList.contains('tab-body-split')?'Unsplit tabs':'Split', () => {
      if(document.body.classList.contains('tab-body-split')){
        menu.panel.hidePopover();
        mergePanes();
        return;
      }
      showSplitPicker(menu,tab);
    })] : [])
  const close=()=>menu.panel.hidePopover();
  const items=owner?.workspaceTabActions?.(drawer,close) ??
    (tab && owner?.tabNavigationController ? pageTabActions(tab,owner,close) : []);
  if(!drawer && !settings){
    const saved=readSavedPages();
    if(saved.length)items.push(button('Saved pages',()=>{
      close();
      chooseTabOption('Open saved page',saved.map(row=>[
        (row.archived?'Archived · ':'Starred · ')+row.title,()=>openPage(row.params,row)
      ]));
    }));
    items.push(...split);
    const pane=splitItems.indexOf(tab);
    const dismiss=document.body.classList.contains('tab-body-split') && pane>=0
      ? splitHeaders[pane].querySelectorAll('.pane-dismiss')[paneTabs[pane].indexOf(tab)]
      : tab?.parentElement.querySelector('.tab-dismiss,.assistant-tab-close');
    if(dismiss)items.push(button('Close tab',()=>{close();dismiss.click()}));
  }
  menu.panel.replaceChildren(...items);
});
const {savedPagesKey,readSavedPages}=trashViews;
window.openSavedWorkspacePage=row=>openPage(row.params,row);
function setSavedPage(tab,row){
  tab.dataset.savedPageId=row.id;
  tab.dataset.pageAlias=row.title;
  tab.dataset.aliasTitle=row.originalTitle;
}
function openPage(params,savedPage){
  if(savedPage && params==='splitSearch=')return openWorkspaceHome('Hub',savedPage);
  const next=createLauncherTab(true,null,{params});
  if(savedPage)setSavedPage(next,savedPage);
  if(document.body.classList.contains('tab-body-split')){
    placeInPane(next,focusedPaneIndex());
  }else showBodies(next);
}
function chooseTabOption(label,choices){
  const dialog=element('dialog','','workspace-dialog');
  dialog.ariaLabel=label;
  const form=element('form');
  const select=field(label,'select','',form);
  for(const [name] of choices)select.append(new Option(name));
  form.append(button('Cancel',()=>dialog.close()),element('button',label));
  form.onsubmit=event=>{
    event.preventDefault();
    dialog.close();
    choices[select.selectedIndex][1]();
  };
  dialog.append(form);
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.showModal();
}
// Page tabs have no backing document. Keep their actions separate from file
// commands, even when the same tab previously displayed a file or chat.
function pageTabActions(tab,owner,close){
  const params=owner.tabNavigationController.currentParams().toString();
  const url=workspaceRoute.hrefFromParams(params);
  const title=tab.title || owner.workspaceTabLocation().title;
  const saved=readSavedPages();
  const record=saved.find(row=>row.id===tab.dataset.savedPageId && row.params===params);
  function storePage(changes){
    const next={id:crypto.randomUUID(),title,params,originalTitle:owner.workspaceTabLocation().title,...record,...changes};
    const rows=saved.filter(row=>row!==record);
    if(next.starred || next.archived)rows.unshift(next);
    try{
      workspaceStorage.setItem(savedPagesKey,JSON.stringify(rows));
      trashViews.refresh();
      if(next.starred || next.archived)tab.dataset.savedPageId=next.id;
      else delete tab.dataset.savedPageId;
      return true;
    }
    catch{workspaceAlert('Could not update saved pages.');return false;}
  }
  const action=(label,run)=>button(label,()=>{close();run()});
  const dismiss=()=>tab.parentElement?.querySelector('.tab-dismiss,.assistant-tab-close')?.click();
  const copy=async()=>{
    try{await navigator.clipboard.writeText(url)}catch{workspacePrompt('Page link',url)}
  };
  const tabs=orderedTabs();
  const pinned=tab.hasAttribute('data-page-pinned');
  const move=index=>moveWorkspaceTab(tab,orderedTabs(),index);
  return [
    action('Rename',async()=>{
      const name=(await workspacePrompt('Rename tab',title))?.trim();
      if(!name || !tab.isConnected)return;
      tab.dataset.pageAlias=name;
      tab.dataset.aliasTitle=owner.workspaceTabLocation().title;
      updateLocationLabel(tab,owner.workspaceTabLocation());
      if(record)storePage({title:name});
    }),
    action(pinned?'Unpin':'Pin',()=>{
      tab.toggleAttribute('data-page-pinned',!pinned);
      if(tabs.includes(tab))move(pinned?tabs.length-1:0);
    }),
    action(record?.starred?'Unstar':'Star',()=>storePage({starred:!record?.starred})),
    action('Fork',()=>openPage(params)),
    action('Copy page link',copy),
    action('Share',async()=>{
      if(!navigator.share)return workspacePrompt('Share page link',url);
      try{await navigator.share({title,url})}catch(error){if(error.name!=='AbortError')workspacePrompt('Share page link',url)}
    }),
    action(record?.archived?'Unarchive':'Archive',()=>{
      if(storePage({archived:!record?.archived}) && !record?.archived)dismiss();
    }),
    action('Delete',async()=>{
      if(await workspaceConfirm('Close this tab and remove its saved page link? No workspace files will be deleted.','Delete')){
        if(!record || storePage({starred:false,archived:false}))dismiss();
      }
    }),
    action('Move',()=>chooseTabOption('Move tab',[
      ...tabs.flatMap((item,i)=>item===tab || !tabs.includes(tab) ? [] : [[
        (i+1)+' · '+item.title,()=>move(i)
      ]]),
      ['New window',()=>{
        const next=window.open(url,'_blank','popup');
        if(next){next.opener=null;dismiss();}
        else workspaceAlert('Allow pop-ups to move this page to a new window.');
      }]
    ])),
    action('Change location',()=>chooseTabOption('Change location',Object.values(groups).flat().map(route=>[
      route==='Email'?'Mail':route,()=>owner.showTabRoute(route)
    ]))),
  ];
}
window.workspaceTabActions=(inDrawer,close)=>{
  const id = assistantThreadId;
  const editorFile = inDrawer || !searchPage.hidden ? null : activeEditor?.routeFile;
  const chat=inDrawer || (!editorFile && isFullPageScout() && searchPage.hidden);
  const target=chat?assistantConversation(id):!searchPage.hidden ? null : files.find(f=>f.id===(editorFile?.id || folder) && !f.trash);
  const rename=()=>{const field=$('file-path').querySelector('input');field.focus();field.select()};
  if(!inDrawer && $('settings-dialog').open)return [button('Close settings',()=>{close();$('settings-dialog').close()})];
  if(!chat && !target){
    if(editorFile)return [button('Rename',()=>{close();rename()}),button('Save',()=>{close();$('active-file-form').requestSubmit()})];
    return null;
  }
  const file=()=>target?files.find(f=>f.id===target.id && !f.trash):assistantConversation(id);
  function change(item,changes,extra=[]){
    const write=()=>{
      const next={...item,...changes};
      if(!save([...files.map(f=>f.id===item.id?next:f),...extra]))throw Error('Could not save changes.');
      return next;
    };
    try{
      if(editorFile && activeEditor?.updateTags)activeEditor.updateTags(item,write);
      else write();
    }catch(error){workspaceAlert(error.message)}
  }
  function action(label, run) {
    return button(label, () => {
      close();
      let item=file();
      if(!item && !target && (inDrawer || assistantOpenTabs.has(id))){
        item={...create('Chat','New chat'),id,assistantChat:true,parent:assistantDraftParents.get(id)||null};
        if(!save([...files,item])) return;
        assistantNewTabs.delete(id);
      }
      if(item)run(item);
    });
  }
  return [
    action('Rename',item=>editorFile?rename():manageFile(item,'Rename')),
    action(target?.tabPinned?'Unpin':'Pin',item=>change(item,{tabPinned:!item.tabPinned})),
    action(target?.starred?'Unstar':'Star',item=>change(item,{starred:!item.starred})),
    ...(!target || target.type==='Chat' ? [action('Fork',item=>{
      const fork={...structuredClone(item),id:crypto.randomUUID(),name:item.name+' (fork)',starred:false,tabPinned:false};
      if(save([...files,fork])){
        if(inDrawer)openAssistantThread(fork.id);else openWorkspaceFile(fork);
      }
    })] : []),
    action('Copy',item=>duplicateFile(item)),
    action('Share',item=>manageShare(item)),
    action('Archive',item=>{
      const existing=files.find(f=>f.archiveFolder&&!f.trash);
      const archive=existing || {...create('Folder','Archive'),archiveFolder:true,parent:null};
      if(item.id===archive.id || item.parent===archive.id)return;
      change(item,{parent:archive.id,archiveParent:item.parent},existing?[]:[archive]);
    }),
    action('Delete',item=>{
      const remove=()=>{trashFile(item);if(chat && files.find(f=>f.id===item.id)?.trash){if(inDrawer)openAssistantThread(null);else openScoutHome()}};
      if(!editorFile || closeEditor(remove))remove();
    }),
    action('Move',item=>manageFile(item,'Move',change)),
    action('Change location',item=>manageFile(item,'Move',change))
  ];
};
const searchPage=element('section','','tab-search-page');
searchPage.hidden=true;
pageHeader.after(searchPage);
const launcherTabs=element('div','','launcher-tabs');
function closableTab(tab,label,close){
  const group=element('div','','closable-tab');
  const dismiss=buttonFor('Close '+label+' tab','close',event=>{
    if(!window.closeMeetingForTab?.(tab,()=>dismiss.click()))close(event);
  });
  dismiss.classList.add('tab-dismiss');
  group.append(tab,dismiss);
  return group;
}
// The chat and file renderers rebuild their DOM independently. Keep each
// logical tab's position across those rebuilds and across search navigation.
const tabPositions=new Map();
let lastTabPosition=0;
function positionTab(group,key){
  if(!tabPositions.has(key))tabPositions.set(key,++lastTabPosition);
  group.style.order=tabPositions.get(key);
}
function setTabOrder(tab,order){
  const group=tab.parentElement;
  group.style.order=order;
  if(tab.matches('[role=tab]'))tabPositions.set(tab.id,order);
  if(group.dataset.fileTab)tabPositions.set('file:'+group.dataset.fileTab,order);
}
// Reuse the existing order slots so a rerender of a chat or file retains its position.
function moveWorkspaceTab(tab, tabs, targetIndex){
  const slots=tabs.map(item=>Number(item.parentElement.style.order));
  tabs.splice(tabs.indexOf(tab),1);
  tabs.splice(targetIndex,0,tab);
  tabs.forEach((item,index)=>setTabOrder(item,slots[index]));
  updateTabNavigation();
}
let tabDrag=null, suppressDragClick=false;
homeChats.addEventListener('pointerdown',event=>{
  if(!event.isPrimary || event.button!==0)return;
  suppressDragClick=false;
  const group=event.target.closest('.assistant-tab,.closable-tab');
  if(!group || !homeChats.contains(group))return;
  tabDrag={tab:group.firstElementChild,id:event.pointerId,start:event.clientX,startY:event.clientY,grabOffset:event.clientX-group.getBoundingClientRect().left,active:false};
});
window.addEventListener('pointermove',event=>{
  if(!tabDrag || event.pointerId!==tabDrag.id)return;
  const {tab}=tabDrag;
  if(!tabDrag.active){
    if(Math.hypot(event.clientX-tabDrag.start,event.clientY-tabDrag.startY)<5)return;
    homeChats.setPointerCapture(event.pointerId);
    tabDrag.active=true;
    tab.parentElement.classList.add('workspace-tab-dragging');
  }
  if(document.body.classList.contains('tab-body-split') && paneAt(event)>=0){
    previewTabTransfer(tab,event);
    return;
  }
  clearTabTransfer();
  const tabs=orderedTabs();
  if(!tabs.includes(tab))return;
  const group=tab.parentElement;
  // Hit-test the layout slots, independently of the animation over each slot.
  const slotLeft=node=>{
    const transform=getComputedStyle(node).transform;
    return node.getBoundingClientRect().left-(transform==='none'?0:new DOMMatrixReadOnly(transform).m41);
  };
  group.style.removeProperty('translate');
  const others=tabs.filter(item=>item!==tab).map(item=>item.parentElement);
  const dragLeft=event.clientX-tabDrag.grabOffset;
  const dragRight=dragLeft+group.offsetWidth;
  const index=tabs.indexOf(tab);
  let target=index;
  for(const [i,item] of tabs.entries()){
    const node=item.parentElement;
    const midpoint=slotLeft(node)+node.offsetWidth/2;
    if(i>index && dragRight>midpoint)target=i;
    if(i<index && dragLeft<midpoint){target=i;break}
  }
  if(target!==index){
    const previous=others.map(node=>node.getBoundingClientRect().left);
    moveWorkspaceTab(tab,tabs,target);
    if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
      others.forEach((node,index)=>{
        const delta=previous[index]-slotLeft(node);
        node.getAnimations().filter(animation=>animation.id==='tab-slide').forEach(animation=>animation.cancel());
        if(Math.abs(delta)>0.5)node.animate([{transform:'translateX('+delta+'px)'},{transform:'translateX(0)'}],
          {id:'tab-slide',duration:170,easing:'ease-out'});
      });
    }
  }
  const left=slotLeft(group);
  const min=slotLeft(tabs[0].parentElement);
  const last=tabs.at(-1).parentElement;
  const max=slotLeft(last)+last.offsetWidth-group.offsetWidth;
  const x=Math.max(min,Math.min(max,event.clientX-tabDrag.grabOffset));
  group.style.translate=(x-left)+'px 0';
});
function endTabDrag(event){
  if(!tabDrag || event.pointerId!==tabDrag.id)return;
  suppressDragClick=tabDrag.active;
  tabDrag.tab.parentElement.style.removeProperty('translate');
  tabDrag.tab.parentElement.classList.remove('workspace-tab-dragging');
  clearTabTransfer();
  const source=tabDrag.tab;
  tabDrag=null;
  if(suppressDragClick && event.type==='pointerup' && document.body.classList.contains('tab-body-split')){
    const side=paneAt(event);
    if(side>=0)placeInPane(source,side);
  }
}
window.addEventListener('pointerup',endTabDrag);
window.addEventListener('pointercancel',endTabDrag);
homeChats.addEventListener('lostpointercapture',endTabDrag);
homeChats.addEventListener('click',event=>{
  if(!suppressDragClick || !event.detail)return;
  suppressDragClick=false;
  event.preventDefault();
  event.stopImmediatePropagation();
},true);
let hadChatTabs=false;
function positionChatTabs(){
  const tabs=chatTabs.querySelectorAll('[role=tab]');
  const placeholder=homeChats.querySelector('.first-workspace-tab');
  // The first real chat replaces the visible New chat placeholder in the strip.
  if(!hadChatTabs && tabs.length && placeholder && !placeholder.hidden && !tabPositions.has(tabs[0].id)){
    tabPositions.set(tabs[0].id,Number(placeholder.style.order));
    window.replaceMeetingTab?.(placeholder.querySelector('.empty-chat-tab'),tabs[0]);
  }
  hadChatTabs=tabs.length>0;
  for(const tab of tabs)positionTab(tab.parentElement,tab.id);
}
positionChatTabs();
chatTabs.addEventListener('scout-tabs-changed',positionChatTabs);
const launcherDestinations=new WeakMap();
function selectSearchTab(tab){
  for(const other of launcherTabs.querySelectorAll('[aria-current]'))other.removeAttribute('aria-current');
  const destination=launcherDestinations.get(tab);
  currentPageSlot=slotOf(tab);
  if(destination){
    workspaceSearch.close();
    destination.open();
    tab.setAttribute('aria-current','page');
    return;
  }
  workspaceSearch.openTab(tab,searchPage);
  tab.setAttribute('aria-current','page');
}
// Build actions in the window that owns the destination, so dialogs use its
// calendar, mailbox and editor state even when another tab is already open.
function creationGroups(){
  const message=key=>()=>{
    const run=controller=>controller[key]();
    if(messageNavigation)run(messageNavigation);
    else deferredMessageAction=run;
  };
  const contact=['New contact','people',message('contact')];
  const task=['New task','form',()=>sourceTaskDialog()];
  const meeting=key=>()=>$('local-workspace').querySelector('.call-hub').navigation[key]();
  const tool=name=>workspaceTools.createOptions(name).map(([label,icon,run])=>['New '+label.toLowerCase(),icon,run]);
  const fileKinds=['Doc','Sheet','Slide','Drawing','Chart','Note','Form','Database','Snippet','Chat'];
  const names={Doc:'document',Sheet:'spreadsheet',Slide:'presentation',Chat:'workspace chat'};
  const workspaceFiles=fileKinds.map(type=>['New '+(names[type] || type.toLowerCase()),types[type][0],
    ()=>openWorkspaceFile(create(type),true,{blank:type!=='Chat'})]);
  return [
    ['Chat','composeChat','Start a conversation with Scout.',[['New chat','composeChat',()=>openPage('chat=new')]]],
    ['Mail','mail','Compose, schedule, or organize your email.',mailCreateActions().map(([label,run])=>[
      label==='Schedule'?'Schedule email':'New '+label.toLowerCase(),
      {Email:'mail',Schedule:'calendar',Draft:'draft',Tag:'tag'}[label],run]),'Email'],
    ['Messages','message','Start a conversation with a person or group.',[
      ['New message','message',message('compose')],['New channel','channelHash',message('channel')],contact],'Messages'],
    ['Calendar','calendar','Plan an event or share your availability.',[
      ['New event','calendar',()=>calendarNewEvent()],['All-day event','calendar',()=>calendarNewEvent(new Date(),null,true)],
      task,['Appointment schedule','scheduledMail',calendarNewAppointment]],'Calendar'],
    ['Meetings','video','Start a meeting now or schedule one for later.',[
      ['New meeting','video',meeting('start')],['Schedule meeting','calendar',meeting('schedule')]],'Meetings'],
    ['Tasks','form','Add a task to track your work.',[task],'Tasks'],
    ['Space','folder','Create a file or folder in Space.',[
      ['New folder','folder',async()=>{
        const name=(await workspacePrompt('New folder name'))?.trim();
        if(name)save([...files,create('Folder',name)]);
      }],
      ...workspaceFiles]],
    ['Contacts','profile','Add someone to your contacts.',[contact],'Messages'],
    ['CRM','people','Manage people, companies, and deals.',Object.entries(crmKinds).map(([key,item])=>
      ['New '+item.label.toLowerCase(),item.icon,()=>crmEditor(key)]),'CRM'],
    ['Organizations','building','Create an organization for your team.',tool('Organizations'),'Organizations'],
    ['Skills','skill','Save instructions to reuse in Scout chats, background work, and agents.',[['New skill','skill',()=>{
      showRoute('Skills');
      (activeTabFrame()?.contentWindow || window).agentTools.editSkill();
    }]]],
    ['Code','code','Save a code snippet or track an issue.',tool('Code'),'Code'],
    ['Simulations','simulation','Create a scenario or group scenarios into a suite.',tool('Simulations'),'Simulations'],
    ['Bots','agents','Create an agent that can work in Briq, look things up, or prepare a brief to send.',tool('Agents'),'Agents'],
    ['Plugins','plug','Connect the apps you use to Briq.',[['Browse plugins','plug',()=>openPage('view=Plugins')]]]
  ].map(([name,icon,description,actions,route])=>({name,icon,description,actions,route}));
}
window.runCreationAction=(name,label)=>{
  const group=creationGroups().find(item=>item.name===name);
  const action=group.actions.find(item=>item[0]===label);
  action[2]();
};
// Dither the final RGB values so a faint tint doesn't quantize into visible
// contours. Keep the dots in CSS so they stay sharp at every display scale.
function paintPickerFade(canvas,art,dialog){
  const ctx=canvas.getContext('2d');
  const size=canvas.width;
  ctx.fillStyle=getComputedStyle(dialog).backgroundColor;
  ctx.fillRect(0,0,1,1);
  ctx.fillStyle=getComputedStyle(art).color;
  ctx.fillRect(1,0,1,1);
  const colors=ctx.getImageData(0,0,2,1).data;
  const image=ctx.createImageData(size,size);
  const fade=Array.from({length:size},(_,i)=>{
    const t=Math.min(1,Math.min(i,size-1-i)/(size*.4));
    // Follow the reference’s near-linear taper without a broad bright center.
    return t*(.75+.25*t*t);
  });
  // Pale accents need more tint to remain distinct from the light surface.
  const brightness=(colors[4]+2*colors[5]+colors[6])/1020;
  const strength=document.documentElement.dataset.theme==='light' ? .085+.16*brightness : .078;
  let seed=12345;
  for(let y=0,i=0;y<size;y++){
    for(let x=0;x<size;x++){
      const amount=strength*fade[x]*fade[y];
      seed=(Math.imul(seed,1664525)+1013904223)>>>0;
      const threshold=seed/4294967296;
      for(let c=0;c<3;c++){
        image.data[i++]=Math.floor(colors[c]+(colors[c+4]-colors[c])*amount+threshold);
      }
      image.data[i++]=255;
    }
  }
  ctx.putImageData(image,0,0);
}
function openCreationPicker(pane=null){
  const groups=creationGroups();
  const dialog=element('dialog');
  dialog.id='creation-picker';
  dialog.ariaLabel='New';
  const header=element('div','','creation-controls');
  const field=element('div','','sidebar-filter-bar');
  field.hidden=true;
  const search=element('input');
  search.type='search';
  search.placeholder='Search';
  search.id='creation-filter';
  search.ariaLabel='Search creation options';
  field.append(outlineIcon('find'),search);
  header.append(buttonFor('Close','close',()=>dialog.close()));
  const find=buttonFor('Search categories','find',()=>showFilter(field.hidden));
  find.autofocus=true;
  find.setAttribute('aria-controls',search.id);
  find.setAttribute('aria-expanded','false');
  function showFilter(open){
    field.hidden=!open;
    find.setAttribute('aria-expanded',String(open));
    if(open){
      search.focus();
      return;
    }
    if(search.value){
      const selected=current?.group;
      search.value='';
      filter();
      const restored=results.find(result=>result.group===selected);
      if(restored)select(restored);
    }
    find.focus({preventScroll:true});
  }
  const sidebar=element('div','','creation-sidebar');
  sidebar.id='creation-sidebar';
  const heading=element('div','','creation-sidebar-head');
  const collapse=buttonFor('Collapse sidebar','sidebar',()=>{
    if(!field.hidden)showFilter(false);
    const compact=dialog.classList.toggle('compact-sidebar');
    collapse.title=collapse.ariaLabel=compact?'Show sidebar':'Collapse sidebar';
    collapse.setAttribute('aria-expanded',String(!compact));
    current?.button.scrollIntoView({block:'nearest'});
    collapse.focus({preventScroll:true});
  });
  collapse.setAttribute('aria-controls',sidebar.id);
  collapse.setAttribute('aria-expanded','true');
  heading.append(element('h2','New'),find,collapse);
  const list=element('div','','creation-categories');
  sidebar.append(heading,field,list);
  list.setAttribute('role','group');
  list.ariaLabel='Categories';
  const preview=element('section','','creation-preview');
  const card=element('div','','creation-card');
  const art=element('div','','creation-art workspace-tab-icon');
  const fade=element('canvas');
  fade.width=fade.height=312;
  fade.setAttribute('aria-hidden','true');
  const repaint=()=>paintPickerFade(fade,art,dialog);
  window.addEventListener('synchronous-theme',repaint);
  const title=element('h2'),description=element('p');
  const split=element('div','','creation-split');
  const toggle=button('',()=>expand(menu.hidden),'creation-primary');
  toggle.append(outlineIcon('plus'),element('span','New'),outlineIcon('chevronDown'));
  const menu=element('div','','creation-options');
  menu.id='creation-options';
  toggle.setAttribute('aria-controls',menu.id);
  split.append(toggle,menu);
  card.append(art,title,description,split);
  const empty=element('p','No matching actions');
  empty.setAttribute('role','status');
  preview.append(card,empty);
  dialog.append(header,sidebar,preview);
  document.body.append(dialog);
  let current,results;
  function launch(action){
    const {name,route}=current.group;
    dialog.close();
    if(Number.isInteger(pane)){
      const params=name==='Chat'?'chat=new':name==='Plugins'?'view=Plugins':new URLSearchParams({view:route || 'Recent'}).toString();
      const tab=createLauncherTab(true,null,{params});
      if(!['Chat','Plugins'].includes(name))liveBodies.get(tab).addEventListener('load',()=>{
        liveBodies.get(tab)?.contentWindow.runCreationAction(name,action[0]);
      },{once:true});
      placeInPane(tab,pane);
      return;
    }
    if(!route)return action[2]();
    const tab=createLauncherTab(true,null,{params:new URLSearchParams({view:route}).toString()});
    const frame=liveBodies.get(tab);
    frame.addEventListener('load',()=>frame.contentWindow.runCreationAction(name,action[0]),{once:true});
    showBodies(tab);
  }
  function expand(open){
    menu.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    if(open){
      sizeMenu();
      menu.scrollTop=0;
      menu.children[current.group.actions.indexOf(current.action)]?.scrollIntoView({block:'nearest'});
    }
  }
  function sizeMenu(){
    if(menu.hidden)return;
    const available=dialog.getBoundingClientRect().bottom-toggle.getBoundingClientRect().bottom-16;
    menu.style.maxHeight=Math.max(96,available)+'px';
  }
  const resize=new ResizeObserver(sizeMenu);
  resize.observe(dialog);
  function select(result){
    current=result;
    for(const row of results)row.button.setAttribute('aria-pressed',String(row===current));
    current.button.scrollIntoView({block:'nearest'});
    const {group}=current;
    title.textContent=group.name;
    description.textContent=group.description;
    const appIcon=glyph=>appArtwork.has(glyph)||appGlyphColors[glyph]
      ? workspaceTabIcon('Page',glyph) : outlineIcon(glyph);
    art.dataset.type=group.name==='Chat'?'Chat':'Page';
    art.dataset.glyph=group.icon;
    art.replaceChildren(fade,appIcon(group.icon));
    repaint();
    expand(false);
    menu.replaceChildren();
    for(const option of group.actions){
      const label=option[0].replace(/^New (.)/,(_,letter)=>letter.toUpperCase());
      const row=button(label,()=>launch(option));
      row.prepend(appIcon(option[1]));
      row.title=label;
      menu.append(row);
    }
  }
  function filter(){
    const query=search.value.trim().toLowerCase();
    results=[];
    list.replaceChildren();
    for(const group of groups){
      const match=group.name.toLowerCase().includes(query);
      for(const action of group.actions){
        if(!match && !query.split(/\s+/).every(word=>(group.name+' '+action[0]).toLowerCase().includes(word)))continue;
        const result={group,action};
        const row=button('',()=>select(result));
        row.title=row.ariaLabel=match?group.name:action[0]+' · '+group.name;
        row.append(outlineIcon(match?group.icon:action[1]),element('span',match?group.name:action[0]));
        if(!match)row.append(element('small',group.name));
        list.append(row);
        result.button=row;
        results.push(result);
        if(match)break;
      }
    }
    card.hidden=!results.length;
    empty.hidden=!!results.length;
    if(results.length){
      const preferred=query.replace(/^new /,'');
      select(results.find(r=>[preferred,preferred+'s'].includes(r.group.name.toLowerCase())) || results[0]);
    }
    else current=null;
  }
  search.oninput=filter;
  dialog.addEventListener('keydown',event=>{
    event.stopPropagation();
    if(event.key==='Escape' && field.contains(event.target) && menu.hidden){
      event.preventDefault();showFilter(false);return;
    }
    if(event.target!==search && !event.isComposing && !event.ctrlKey && !event.metaKey && !event.altKey && event.key.length===1 && event.key!==' ' && menu.hidden){
      if(dialog.classList.contains('compact-sidebar'))collapse.click();
      showFilter(true);
      return;
    }
    if(event.key==='Escape' && !menu.hidden){
      event.preventDefault();expand(false);toggle.focus();return;
    }
    if(!current)return;
    if(event.key==='Enter' && event.target===search){event.preventDefault();launch(current.action);return;}
    if(!['ArrowUp','ArrowDown'].includes(event.key))return;
    event.preventDefault();
    const step=event.key==='ArrowDown'?1:-1;
    if(!menu.hidden){
      const rows=Array.from(menu.children);
      const index=rows.indexOf(document.activeElement);
      rows[index<0?(step===1?0:rows.length-1):(index+step+rows.length)%rows.length].focus();
    }else{
      select(results[(results.indexOf(current)+step+results.length)%results.length]);
      if(event.target!==search)current.button.focus();
    }
  });
  dialog.addEventListener('click',event=>{
    if(event.target===dialog)dialog.close();
    else if(!split.contains(event.target))expand(false);
  });
  dialog.onclose=()=>{
    window.removeEventListener('synchronous-theme',repaint);
    resize.disconnect();
    dialog.remove();
  };
  dialog.showModal();
  filter();
}
newChat.setAttribute('aria-haspopup','dialog');
newChat.addEventListener('click',event=>{
  event.stopImmediatePropagation();
  if(event.shiftKey)openPage('chat=new');
  else openCreationPicker();
},true);
function createLauncherTab(background=false, editorSession=null, restored=null){
  const standalone=window.parent===window;
  const newChatTab=restored?.params==='chat=new';
  const tab=button(newChatTab?'Chat':'Home',()=>standalone ? showBodies(tab) : selectSearchTab(tab),'launcher-tab');
  if(newChatTab)labelWorkspaceTab(tab,'Chat','composeChat');
  else labelWorkspaceTab(tab,'Search','home');
  mainStrip.append(launcherTabs);
  const group=closableTab(tab,'new',()=>{
    const frame=liveBodies.get(tab);
    if(frame?.contentWindow?.closeEditor && !frame.contentWindow.closeEditor(()=>group.querySelector('.tab-dismiss').click()))return;
    const finish=afterTabClose(tab);
    if(tab.hasAttribute('aria-current') && !liveBodies.has(tab))workspaceSearch.close();
    if(liveBodies.has(tab)){
      liveBodies.get(tab).remove();
      liveBodies.delete(tab);
      window.scoutInbox?.refresh();
      if(!group.hasAttribute("data-in-split") && (primaryBody===tab || secondaryBody===tab))showBodies(primaryBody===tab ? secondaryBody : primaryBody);
    }
    group.remove();
    finish();
  });
  tab.addEventListener('tab-destination',({detail:item})=>{
    if(item.file && (fileTypes.includes(item.file.type) || item.file.assistantChat)){
      const key=item.file.assistantChat?'assistant-tab-'+item.file.id:'file:'+item.file.id;
      tabPositions.set(key,Number(group.style.order));
      if(item.file.assistantChat)positionChatTabs();
      else for(const fileGroup of fileStrip.querySelectorAll('[data-file-tab]'))positionTab(fileGroup,'file:'+fileGroup.dataset.fileTab);
      group.remove();
      return;
    }
    launcherDestinations.set(tab,item);
    tab.textContent=item.name;
    labelWorkspaceTab(tab,item.file?.type || 'Page',item.glyph);
    tab.setAttribute('aria-current','page');
    const dismiss=group.querySelector('.tab-dismiss');
    dismiss.title=dismiss.ariaLabel='Close '+item.name+' tab';
  });
  group.style.order=++lastTabPosition;
  launcherTabs.append(group);
  if(standalone)createLiveBody(tab,restored?.params ?? null,restored?.draftId,background,editorSession,restored);
  else if(!background)selectSearchTab(tab);
  return tab;
}
document.addEventListener('click',event=>{
  if(searchPage.hidden || searchPage.contains(event.target) || $('settings-dialog').open)return;
  if(event.target.closest('.launcher-tabs,.tab-dismiss,#assistant-new,.home-tab-navigation,.preview-rail [data-group=Browse],.preview-context:has([data-nav-group=Browse])'))return;
  if(event.target.closest('.home-chat-controls button,.preview-rail [data-group],.preview-context button,#rail-flyout button'))workspaceSearch.close();
},true);
chatTabs.addEventListener('click',event=>{
  const tab=event.target.closest('[role=tab]');
  if(tab && !isFullPageScout()){event.stopImmediatePropagation();openScoutHome(tab.id.slice('assistant-tab-'.length));}
},true);
const fileStrip=element('nav','','space-tab-strip');
fileStrip.ariaLabel='Open files';mainStrip.append(fileStrip);
const emptyChat=button('Chat',()=>openScoutHome(),'empty-chat-tab');
labelWorkspaceTab(emptyChat,'Chat');
const firstTabGroup=closableTab(emptyChat,'workspace',()=>{
  const activate=afterTabClose(emptyChat);
  firstTabGroup.hidden=true;
  activate();
});
firstTabGroup.classList.add('first-workspace-tab');
mainStrip.append(firstTabGroup);
const spaceTabs=new Map();let stripSignature='';
let deferredSharedTab;
function visitSpace(key){
  const target=spaceTabs.get(key);if(!target)return;
  if(target.id){
    if(activeEditor?.routeFile?.id===target.id)return;
    const file=files.find(f=>f.id===target.id&&!f.trash);
    if(file)openWorkspaceFile(file,false,{nativeFileTab:true,spaceSidebar:target.spaceSidebar});
  }
  else showRoute(types[target.type][1]);
}
function renderSpaceTabs(group){
  const record=activeEditor?.routeFile;
  const type=record?.type;
  const editing=group==='Space' && fileTypes.includes(type);
  const id=editing?record.id:null,key=editing?(id||type):null;
  homeChats.classList.toggle('showing-file',editing);
  if(editing){
    const label=id?files.find(f=>f.id===id)?.name || $('file-path').querySelector('input')?.value || types[type][1]:types[type][1];
    spaceTabs.set(key,{id,type,label,spaceSidebar:activeEditor.spaceSidebar});
  }
  for(const [k,t] of spaceTabs)if(t.id && k!==key && k!==currentPageSlot && !pageTabs.has(k) && !files.some(f=>f.id===t.id&&!f.trash))spaceTabs.delete(k);
  fileStrip.hidden=!spaceTabs.size;
  const signature=JSON.stringify([key,[...spaceTabs],files.filter(f=>f.tabPinned).map(f=>f.id)]);
  if(signature===stripSignature)return;stripSignature=signature;fileStrip.replaceChildren();
  const list=element('div','','space-tab-list');fileStrip.append(list);
  for(const [k,t] of [...spaceTabs].sort((a,b)=>Number(Boolean(files.find(f=>f.id===b[1].id)?.tabPinned))-Number(Boolean(files.find(f=>f.id===a[1].id)?.tabPinned)))){const b=button(t.label,()=>visitSpace(k));labelWorkspaceTab(b,t.type);b.setAttribute('aria-pressed',String(k===key));const fileGroup=closableTab(b,t.label,()=>{
    const activate=afterTabClose(b);
    const finish=()=>{
      tabPositions.delete('file:'+k);
      spaceTabs.delete(k);
      if(k!==key)renderSpaceTabs(group);
      activate();
    };
    if(k!==key){finish();return;}
    if(closeEditor(finish))finish();
  });
  fileGroup.dataset.fileTab=k;
  if(deferredSharedTab?.fileTab===k){
    const saved=deferredSharedTab;
    deferredSharedTab=null;
    nativeTabKey=currentPageSlot=k;
    if(saved.alias){b.dataset.pageAlias=saved.alias;b.dataset.aliasTitle=saved.aliasTitle;}
    if(saved.savedPageId)b.dataset.savedPageId=saved.savedPageId;
    b.toggleAttribute('data-page-pinned',!!saved.pinned);
    workspaceNavigation.restoreTrail(saved.trail,k);
  }
  positionTab(fileGroup,'file:'+k);
  list.append(fileGroup);
  }

}
// A workspace page can occupy the same tab that previously showed a chat or search.
const pageTabs=new Map();
let currentPageSlot=null;
function slotOf(tab){
  return tab?.id || tab?.parentElement?.dataset.fileTab || tab;
}
function afterTabClose(tab){
  if(tab.parentElement?.hasAttribute('data-in-split')){
    pageTabs.delete(slotOf(tab));
    return ()=>{};
  }
  const tabs=orderedTabs();
  const active=tabs[selectedIndex(tabs)]===tab;
  const index=tabs.indexOf(tab);
  const candidates=[...tabs.slice(index+1),...tabs.slice(0,index).reverse()];
  const neighbor=candidates[0];
  const key=slotOf(neighbor);
  pageTabs.delete(slotOf(tab));
  return ()=>{
    if(!neighbor){
      currentPageSlot=null;
      homeChatFolderId=null;
      workspaceSearch.close();
      dismissSidebar();
      showBodies(createLauncherTab(true,null,{params:'chat=new'}));
    }
    else if(active)orderedTabs().find(other=>slotOf(other)===key)?.click();
  };
}
chatTabs.addEventListener('workspace-chat-closing',event=>{
  const tab=document.getElementById('assistant-tab-'+event.detail.id);
  if(tab && orderedTabs().includes(tab)){
    firstTabGroup.hidden=true;
    event.detail.afterClose=afterTabClose(tab);
  }
});
function currentTabButton(){
  const tabs=orderedTabs();
  return tabs.find(t=>slotOf(t)===currentPageSlot) || tabs[selectedIndex(tabs)];
}
homeChats.addEventListener('click',event=>{
  const tab=event.target.closest('.launcher-tab,.empty-chat-tab,[role=tab],.closable-tab>button:first-child');
  if(!tab)return;
  if(liveBodies.has(tab)){event.stopImmediatePropagation();showBodies(tab);return;}
  const key=slotOf(tab), page=pageTabs.get(key);
  const alreadyMounted=page && key===currentPageSlot && (page.type==='Search'
    ? !searchPage.hidden : searchPage.hidden && !activeEditor && !isFullPageScout());
  if(primaryBody || secondaryBody)showBodies(null);
  if(alreadyMounted){event.stopImmediatePropagation();return;}
  currentPageSlot=key;
  if(page){
    event.stopImmediatePropagation();
    workspaceSearch.close();
    page.open();
  }
},true);
document.addEventListener('pointerdown',event=>{
  if(event.target.closest('.preview-rail,.preview-context,#rail-flyout')){
    currentPageSlot=slotOf(currentTabButton());
  }
},true);
window.readSplitChatDraft=id=>{
  const current=id===assistantThreadId;
  const history=$('assistant-thread');
  const draft=current ? {prompt:$('assistant-prompt').value,attachments:assistantAttachments} : assistantDrafts.get(id);
  return {...draft, scroll:current && history.clientHeight ? history.scrollTop : assistantScrollPositions.get(id)};
};
// Each launcher tab owns its browsing context from creation until close.
const liveBodies = new Map();
let primaryBody = null;
let secondaryBody = null;
let nativeTabKey = null;
const splitHeaders=['left','right'].map(side=>{
  const header=element('nav','','split-pane-nav');
  header.dataset.side=side;
  header.id=side+'-pane-tabs';
  header.ariaLabel=side+' pane navigation';
  const focusPane=()=>{
    const index=side==='right'?1:0;
    if(index!==focusedPaneIndex())activateSplitTab(splitItems[index]);
  };
  header.addEventListener('pointerdown',focusPane,true);
  header.addEventListener('focusin',focusPane);
  document.body.append(header);
  return header;
});
function showBodies(primary, secondary = null) {
  if(primary && !primaryBody && !document.body.classList.contains('tab-body-split'))
    nativeTabKey=slotOf(currentTabButton());
  primaryBody = primary;
  secondaryBody = secondary;
  const split = secondary !== null || (primary !== null && arguments.length === 2);
  if(!split && document.body.classList.contains('tab-body-split')){
    // Release the original tab buttons, retaining their order and live bodies.
    for(const group of homeChats.querySelectorAll('[data-in-split]'))group.removeAttribute('data-in-split');
    for(const header of splitHeaders)header.replaceChildren();
  }
  document.body.classList.toggle('tab-body-split', split);
  leftTabMenu.trigger.hidden=!split;
  if(window===top)updateScoutTrigger(split);
  document.body.classList.toggle('native-body-right', split && !secondary);
  for (const [tab,frame] of liveBodies) {
    frame.hidden = tab !== primary && tab !== secondary;
    frame.toggleAttribute('data-nav-active',tab===primary);
    frame.dataset.side = tab === primary ? 'left' : 'right';
    if (tab === primary) tab.setAttribute('aria-current','page');
    else tab.removeAttribute('aria-current');
  }
  updateTabNavigation();
  renderContext(syncRailSelection());
  refreshScoutPane();
  if(primary)syncParentTabLocation();
  // Wait for the selected native slot, but restore its Settings page
  // before the underlying app can commit a new history entry.
  queueMicrotask(()=>{
    const nav=pageNavigation();
    const section=nav?.currentSettings();
    if(section && !$('settings-dialog').open){
      const from=activeTabFrame()?.contentWindow.location.href || workspaceRoute.hrefFromParams(nav.currentParams());
      window.showSettingsPage({from,section});
    }
  });
  if(!primary && !split)workspaceNavigation.changed();
}
function tabFrameSrc(params, editorSession=null){
  if(editorSession){
    const file=editorSession.file;
    if(file?.id && !editorSession.isNew)return workspaceRoute.hrefFromParams({file:file.id});
    if(file?.type)return workspaceRoute.hrefFromParams({new:file.type});
    return workspaceRoute.hrefFromParams({view:'Recent'});
  }
  if(params==null || params==='splitSearch=' || new URLSearchParams(params).has('splitSearch') && ![...new URLSearchParams(params).keys()].some(name=>name!=='splitSearch'))
    return workspaceRoute.hrefFromParams({splitSearch:new URLSearchParams(params||'').get('splitSearch')||''});
  return workspaceRoute.hrefFromParams(params);
}
function syncParentTabLocation(href, push=false, source=null){
  if(window.parent!==window || $('settings-dialog').open)return;
  const frame=activeTabFrame();
  if(!frame || (source && source!==frame) || (history.state?.settingsPage && !source))return;
  let next;
  try{next=new URL(href || frame.contentWindow.location.href);}catch{return;}
  if(next.origin!==location.origin)return;
  const target=next.pathname+next.search+next.hash;
  const page=frame.contentWindow.workspaceTabLocation?.();
  if(page?.title && document.title!==page.title+' — Briq')document.title=page.title+' — Briq';
  if(location.pathname+location.search+location.hash===target)return;
  const sameRoute=window.workspaceRoute && workspaceRoute.paramsFromLocation(location).toString()===workspaceRoute.paramsFromLocation(next).toString();
  history[sameRoute?'replaceState':'pushState']({...history.state,settingsPage:null},'',target);
}
window.syncWorkspaceTabLocation=syncParentTabLocation;
if(window.parent===window){
  const dialog=$('settings-dialog');
  let settingsPage=null;
  window.settingsVisibleFor=owner=>dialog.open && owner===(activeTabFrame()?.contentWindow || window);
  function showSettingsPage(state,push=false){
    settingsPage=push?null:state || {from:null};
    openWorkspaceSettings(state?.section);
  }
  window.showSettingsPage=showSettingsPage;
  window.recordSettingsPage=section=>{
    const push=!settingsPage;
    settingsPage={from:location.href,...settingsPage,section};
    history[push?'pushState':'replaceState']({...history.state,settingsPage},'',workspaceRoute.hrefFromParams({settings:'1'}));
    pageNavigation()?.recordSettings(section,!push);
    refreshArrows();
  };
  window.hideSettingsPage=(navigating=false)=>{
    if(!settingsPage)return null;
    const from=settingsPage?.from || '/home';
    settingsPage=null;
    dialog.close();
    if(!navigating && history.state?.settingsPage)history.replaceState({...history.state,settingsPage:null},'',from);
    return from;
  };
  new MutationObserver(()=>{
    if(dialog.open || !settingsPage)return;
    const from=window.hideSettingsPage();
    pageNavigation()?.leaveSettings(from);
    refreshArrows();
  }).observe(dialog,{attributes:true,attributeFilter:['open']});
  window.restoreSettingsPage=event=>{
    if(workspaceRoute.paramsFromLocation(location).has('settings')){
      const nav=pageNavigation();
      const from=activeTabFrame()?.contentWindow.location.href || workspaceRoute.hrefFromParams(nav.currentParams());
      showSettingsPage({...event.state?.settingsPage,from});
    }else if(settingsPage){
      const same=location.href===settingsPage.from;
      settingsPage=null;
      dialog.close();
      const moved=pageNavigation()?.leaveSettings(location.href,!same);
      refreshArrows();
      if(!same && !moved)return false;
    }else return false;
    event.settingsHandled=true;
    return true;
  };
  window.addEventListener('popstate',event=>{
    if(event.settingsHandled)return;
    const frame=activeTabFrame();
    if(!frame)return;
    const target=location.pathname+location.search+location.hash;
    try{
      if(workspaceRoute.paramsFromLocation(location).toString()===workspaceNavigation.currentParams().toString()){
        showBodies(null);
        return;
      }
      const current=frame.contentWindow.location;
      if(current.origin===location.origin && current.pathname+current.search+current.hash!==target)
        frame.contentWindow.location.replace(target);
    }catch{}
  });
}
function workspacePageTabAppearance(route,group,plugin=false) {
  if(route==='Scheduled')return {type:'Page',glyph:'scheduled'};
  const type=sidebarTypes.find(kind=>types[kind][1]===route);
  if(type && type!=='Chat')return {type,glyph:types[type][0]};
  if(route==='Home')return {type:'Page',glyph:'composeChat'};
  return {type:'Page',glyph:plugin?'plug':morePageIcons[route] || railIcons[group]?.[0] || 'globe'};
}
function workspaceTabLocation(){
  if(!searchPage.hidden)return {title:'Home',type:'Search',glyph:'home'};
  if(activeEditor){
    const type=activeEditor.type;
    return {title:$('file-path').querySelector('input')?.value || activeEditor.routeFile?.name || types[type][1],type,glyph:types[type][0]};
  }
  const parent=files.find(item=>item.id===folder);
  if(parent)return {title:parent.name,type:parent.type,glyph:types[parent.type]?.[0] || 'folder'};
  if(isFullPageScout())return assistantTabLabel(assistantThreadId);
  const group=Object.keys(groups).find(g=>groups[g].includes(view));
  return {title:selectedPlugin?.name || railTabTitle || $('crumb').textContent || view,...workspacePageTabAppearance(view,group,!!selectedPlugin)};
}
window.workspaceTabLocation=workspaceTabLocation;
function pageTitle(tab,title){
  if(tab.dataset.aliasTitle===title)return tab.dataset.pageAlias || title;
  delete tab.dataset.pageAlias;
  delete tab.dataset.aliasTitle;
  return title;
}
function updateLocationLabel(tab,{title,type,glyph}){
  title=pageTitle(tab,title);
  if(tab.title===title && tab.dataset.locationGlyph===glyph && tab.querySelector('.workspace-tab-icon')?.dataset.type===type)return;
  tab.textContent=title;
  labelWorkspaceTab(tab,type,glyph);
  tab.dataset.locationGlyph=glyph;
  const dismiss=tab.parentElement.querySelector('.tab-dismiss');
  if(dismiss)dismiss.title=dismiss.ariaLabel='Close '+title+' tab';
  paneTabs.forEach((items,i)=>{
    const pill=splitHeaders[i].querySelectorAll('.pane-tab-group>button:first-child')[items.indexOf(tab)];
    if(!pill)return;
    pill.textContent=title;
    labelWorkspaceTab(pill,type,glyph);
    pill.ariaLabel=title;
    const close=pill.parentElement.querySelector('.pane-dismiss');
    close.title=close.ariaLabel='Close '+title+' tab';
  });
}
function createLiveBody(tab, params = null, draftId = null, background = false, editorSession = null, restored = null) {
  if (!params && !primaryBody && !background) nativeTabKey = slotOf(currentTabButton());
  const frame = document.createElement('iframe');
  frame.briqRestore = restored;
  frame.name = 'briq-split-tab';
  frame.className = 'live-tab-body';
  frame.allow = 'camera; microphone; display-capture; autoplay; fullscreen';
  frame.hidden = background;
  frame.title = tab.title;
  if(draftId)frame.dataset.draftId=draftId;
  if(editorSession)frame.briqEditorSession=editorSession;
  watchFrameDetailDismiss(frame);
  frame.src = tabFrameSrc(params, editorSession);
  frame.toggleAttribute('data-browser-view',!editorSession && (params==null || new URLSearchParams(params).has('splitSearch')));
  frame.addEventListener('load',()=>{
    const doc=frame.contentDocument;
    if(!doc)return;
    if(frame===activeTabFrame() && $('settings-dialog').open)
      pageNavigation()?.recordSettings(history.state.settingsPage.section,true);
    refreshArrows();
    const selectPane=()=>{
      if(frame.hidden)return;
      if(frame===activeTabFrame())return;
      activateSplitTab(tab);
    };
    doc.addEventListener('pointerdown',selectPane,true);
    doc.addEventListener('focusin',selectPane,true);
    frame.contentWindow.addEventListener('focus',selectPane);
    function syncTitle(){
      const location=frame.contentWindow.workspaceTabLocation?.();
      if(location){
        if(frame===activeTabFrame()){
          syncRailSelection();
          const activeGroup=location.type==='Search' ? 'Browse' :
            doc.querySelector('.preview-rail')?.dataset.section;
          // A restored frame may initially have only the group name. More uses the page title.
          const title=activeGroup==='Browse'?'Home':activeGroup==='Home'?'Chat':activeGroup==='More' ? doc.body.dataset.route : activeGroup;
          if(activeGroup && contextTitle.textContent!==title)renderContext(activeGroup);
        }
        frame.toggleAttribute('data-sheet-editor',location.type==='Sheet');
        frame.toggleAttribute('data-browser-view',location.type==='Search');
        frame.title=location.title;
        updateLocationLabel(tab,location);
      }
    }
    frame.contentWindow.addEventListener('section-navigation-changed',event=>{
      if(frame!==activeTabFrame())return;
      const section=syncRailSelection();
      if(!event.detail || event.detail===section || event.detail===doc.body.dataset.route)renderContext(section);
    });
    doc.addEventListener('workspace-tab-rendered',()=>{
      syncTitle();
      if(frame===activeTabFrame()){
        renderContext(syncRailSelection());
        refreshScoutPane();
        syncParentTabLocation(frame.contentWindow.location.href);
      }
    });
    doc.addEventListener('input',event=>{if(event.target.closest('#file-path'))syncTitle()});
    const bar=doc.querySelector('.global-tab-bar');
    if(bar)new MutationObserver(syncTitle).observe(bar,{subtree:true,childList:true,attributes:true,attributeFilter:['title','data-workspace-selected']});
    syncTitle();
    if(frame===activeTabFrame())syncParentTabLocation();
  });
  new MutationObserver(syncRailSelection).observe(frame,{attributes:true,attributeFilter:['data-nav-active','hidden']});
  liveBodies.set(tab,frame);
  if(params === null){
    const cover=element('div','','new-tab-loading-cover');
    cover.setAttribute('role','status');
    cover.append(workspaceLoadingRing(),element('span','Loading tab…','sr-only'));
    document.body.append(frame,cover);
    frame.addEventListener('load',()=>cover.remove(),{once:true});
  }else document.body.append(frame);
  if(params === null && !background)showBodies(tab);
}
let splitItems=[];
let paneTabs=[[],[]];
function openChatSplit(){
  const tabs=orderedTabs();
  const left=primaryBody || currentTabButton() || tabs[0];
  if(!left)return;
  if(sideChatFrame)sideChatFrame.hidden=true;
  if(!isFullPageScout() && !chatPanel.inert)toggleAssistant(false);
  const right=createLauncherTab(true,null,{params:'chat=new'});
  const frame=liveBodies.get(right);
  frame.addEventListener('load',()=>{
    if(frame.isConnected && !frame.hidden && document.activeElement===$('assistant'))
      frame.contentDocument.getElementById('assistant-prompt')?.focus({preventScroll:true});
  },{once:true});
  paneTabs=[tabs,[right]];
  displaySplit([left,right]);
}
function mergePanes(){
  const frame=activeTabFrame();
  const active=frame?splitItems.find(tab=>liveBodies.get(tab)===frame):null;
  for(const tab of paneTabs.flat())setTabOrder(tab,++lastTabPosition);
  showBodies(active || null);
}

const separator=element('div','','workspace-splitter');
separator.tabIndex=0;
separator.setAttribute('role','separator');
separator.setAttribute('aria-orientation','vertical');
separator.ariaLabel='Resize workspace panes';
document.body.append(separator);
let splitRatio=0.5;
function resizePanes(ratio){
  const width=tabBar.getBoundingClientRect().width;
  const min=Math.min(.5,Math.max(.15,280/Math.max(width,1)));
  splitRatio=Math.min(1-min,Math.max(min,ratio));
  document.body.style.setProperty('--split-ratio',splitRatio);
  for(const [key,value] of Object.entries({min,max:1-min,now:splitRatio}))
    separator.setAttribute('aria-value'+key,Math.round(value*100));
}
new ResizeObserver(()=>{
  if(document.body.classList.contains('tab-body-split'))resizePanes(splitRatio);
}).observe(tabBar);
separator.onpointerdown=event=>{
  if(event.button!==0)return;
  event.preventDefault();
  separator.setPointerCapture(event.pointerId);
  document.body.classList.add('resizing-panes');
};
separator.onpointermove=event=>{
  if(!separator.hasPointerCapture(event.pointerId))return;
  const box=tabBar.getBoundingClientRect();
  resizePanes((event.clientX-box.left)/box.width);
};
separator.onlostpointercapture=()=>document.body.classList.remove('resizing-panes');
separator.ondblclick=()=>resizePanes(.5);
separator.onkeydown=event=>{
  const ratios={ArrowLeft:splitRatio-.025,ArrowRight:splitRatio+.025,Home:0,End:1,Enter:.5};
  if(!Object.hasOwn(ratios,event.key))return;
  event.preventDefault();
  resizePanes(ratios[event.key]);
};
let transferPreview;
let transferSource;
function clearTabTransfer(){
  transferPreview?.remove();
  transferSource?.classList.remove('tab-in-transfer');
  transferPreview=null;
  transferSource=null;
}
function previewTabTransfer(source,event){
  if(!transferPreview){
    transferSource=source;
    transferPreview=element('div',source.title || source.textContent,'tab-transfer-preview');
    const icon=source.querySelector('svg');
    if(icon)transferPreview.prepend(icon.cloneNode(true));
    transferPreview.style.width=source.getBoundingClientRect().width+'px';
    document.body.append(transferPreview);
    source.classList.add('tab-in-transfer');
  }
  transferPreview.style.transform='translate('+ (event.clientX-20)+'px,'+(event.clientY-15)+'px)';
}
function displaySplit(selected){
  splitItems=[...selected];
      if(!document.body.classList.contains('tab-body-split') && !primaryBody)nativeTabKey=slotOf(currentTabButton());
      const nativeKey=nativeTabKey;
      const panes=selected.map(item=>{
        if(liveBodies.has(item))return item;
        if(slotOf(item)===nativeKey)return null;
        const params=new URLSearchParams(pageTabs.get(slotOf(item))?.params);
        const file=spaceTabs.get(item.parentElement.dataset.fileTab);
        if(!params.size && file)params.set(file.id?'file':'new',file.id || file.type);
        const chatId=item.id.startsWith('assistant-tab-') ? item.id.slice('assistant-tab-'.length) : null;
        const draftId=chatId && assistantNewTabs.has(chatId) ? chatId : null;
        if(!params.size)params.set('chat',draftId ? 'new' : chatId || 'new');
        createLiveBody(item,params.toString(),draftId);
        return item;
      });
      showBodies(...panes);
  paneTabs.forEach((items,index)=>{
    const heading=splitHeaders[index];
    const strip=heading.querySelector('.workspace-tab-viewport') || tabViewport();
    strip.replaceChildren();
    heading.replaceChildren();
    const nav=()=>liveBodies.get(selected[index])?.contentWindow?.tabNavigationController || (liveBodies.has(selected[index])?null:workspaceNavigation);
    for(const [label,icon,offset] of [['Back','previous',-1],['Forward','next',1]]){
      const arrow=buttonFor(label+' in '+heading.dataset.side+' pane',icon,()=>nav()?.step(offset));
      arrow.className='pane-step';
      arrow.disabled=!nav()?.canStep(offset);
      heading.append(arrow);
    }
    for(const item of items){
    const group=element('div','','pane-tab-group');
    const label=item.title || item.textContent;
    const pill=button('',()=>placeInPane(item,index));
    pill.title=pill.ariaLabel=label;
    pill.append(element('span',label,'workspace-tab-label'));
    pill.setAttribute('aria-pressed',String(item===selected[index]));
    item.parentElement.dataset.inSplit='';
    const icon=item.querySelector('.workspace-tab-icon');
    if(icon)pill.prepend(icon.cloneNode(true));
    const dismiss=buttonFor('Close '+item.title+' tab','close',()=>{
      const actual=item.parentElement.querySelector('.assistant-tab-close,.tab-dismiss');
      const remaining=items.filter(other=>other!==item);
      const next=[...selected];
      if(next[index]===item)next[index]=remaining.at(-1);
      actual?.click();
      if(item.isConnected)return;
      paneTabs[index]=remaining;
      if(next[index]){displaySplit(next);activateSplitTab(next[index]);}
      else showBodies(panes[1-index]);
    });
    dismiss.classList.add('pane-dismiss');
    group.append(pill,dismiss);
    strip.append(group);
    pill.onpointerdown=event=>{
      if(event.button!==0)return;
      pill.setPointerCapture(event.pointerId);
      const startX=event.clientX;
      const startY=event.clientY;
      pill.onpointermove=move=>{
        if(move.buttons && Math.hypot(move.clientX-startX,move.clientY-startY)>=5)previewTabTransfer(pill,move);
      };
      pill.onlostpointercapture=clearTabTransfer;
      pill.onpointerup=end=>{
        clearTabTransfer();
        if(Math.hypot(end.clientX-startX,end.clientY-startY)<5)return;
        const side=paneAt(end);
        if(side>=0){
          pill.addEventListener('click',e=>e.stopImmediatePropagation(),{once:true,capture:true});
          const targets=[...splitHeaders[side].querySelectorAll('.pane-tab-group')];
          const remaining=paneTabs[side].filter(tab=>tab!==item);
          const before=remaining.find(tab=>{
            const box=targets[paneTabs[side].indexOf(tab)].getBoundingClientRect();
            return end.clientX<box.left+box.width/2;
          });
          remaining.splice(before?remaining.indexOf(before):remaining.length,0,item);
          paneTabs[side]=remaining;
          placeInPane(item,side);
        }
      };
    };
    }
    const add=buttonFor('New tab in '+heading.dataset.side+' pane','plus',event=>{
      if(!event.shiftKey)return openCreationPicker(index);
      placeInPane(createLauncherTab(true,null,{params:'chat=new'}),index);
    });
    heading.append(strip,add);
    revealTab(strip);
  });
  resizePanes(splitRatio);
  window.syncMeetingCallStage?.();
}
function paneAt(event){
  const bounds=splitHeaders.map(header=>header.getBoundingClientRect());
  if(event.clientY<bounds[0].top)return -1;
  if(document.body.classList.contains('tab-body-split') && event.clientX>=bounds[0].left)return event.clientX>=bounds[1].left?1:0;
  return bounds.findIndex(box=>event.clientX>=box.left && event.clientX<box.right);
}
function placeInPane(tab,index){
  const next=[...splitItems];
  const other=1-index;
  if(paneTabs[other].includes(tab)){
    paneTabs[other]=paneTabs[other].filter(item=>item!==tab);
    if(!paneTabs[other].length){
      for(const item of paneTabs[index])setTabOrder(item,++lastTabPosition);
      showBodies(liveBodies.has(tab)?tab:null);
      return;
    }
    if(next[other]===tab)next[other]=paneTabs[other].at(-1);
  }
  if(!paneTabs[index].includes(tab))paneTabs[index].push(tab);
  next[index]=tab;
  displaySplit(next);
  activateSplitTab(tab);
}
// The native page can be on either side. Its focus has no active iframe.
function focusedPaneIndex(frame=activeTabFrame()){
  return frame ? Number(frame.dataset.side==='right') : Number(document.body.classList.contains('native-body-right'));
}
function activateSplitTab(tab){
  for(const [item,frame] of liveBodies)frame.toggleAttribute('data-nav-active',item===tab);
  refreshArrows();
  refreshScoutPane();
  renderContext(syncRailSelection());
  window.syncMeetingCallStage?.();
}
function showSplitPicker(menu,active) {
  const tabs = orderedTabs();
  const selected = tabs.includes(active) ? [active] : [];
  menu.panel.replaceChildren(element('p',tabs.length < 2 ? 'Open another tab to split.' : selected.length ? 'Select the right tab' : 'Select tabs · Left, then right'));
  if(tabs.length < 2)return;
  for (const tab of tabs) {
    if(tab===active)continue;
    const choice = button(tab.title || tab.textContent, () => {
      selected.push(tab);
      choice.disabled=true;
      if(selected.length===1){
        menu.panel.firstElementChild.textContent='Select the right tab';
        return;
      }
      menu.panel.hidePopover();
      homeChats.querySelectorAll('[data-in-split]').forEach(group=>group.removeAttribute('data-in-split'));
      paneTabs=[tabs.filter(tab=>tab!==selected[1]),[selected[1]]];
      displaySplit(selected);
    });
    const icon=tab.querySelector('.workspace-tab-icon');
    if(icon)choice.prepend(icon.cloneNode(true));
    menu.panel.append(choice);
  }
  menu.panel.querySelector('button')?.focus();
}
function focusNativePane(event){
  if(!document.body.classList.contains('tab-body-split') || !activeTabFrame())return;
  if(!event.target.closest('main') || event.target.closest('.global-tab-bar'))return;
  const native=nativeWorkspaceTab();
  if(native)activateSplitTab(native);
}
document.addEventListener('pointerdown',focusNativePane,true);
document.addEventListener('focusin',focusNativePane,true);
function syncPageTab(group,title){
  if(primaryBody || secondaryBody)return;
  const tabs=orderedTabs();
  const native=tabs.find(t=>t.matches('[aria-pressed=true]')) ||
    tabs.find(t=>t.matches('[aria-selected=true],.empty-chat-tab'));
  if(searchPage.hidden && !activeEditor && !isFullPageScout()){
    const tab=currentTabButton() || native;
    if(tab){
      const key=slotOf(tab), pageView=view, parent=folder, plugin=selectedPlugin;
      const mail=view==='Email'?getMailSelection():null;
      const sectionTitle=railTabTitle;
      const selection=library.spaceSection?{spaceSection:library.spaceSection,section:library.trashSection}:
        view==='CRM'?crmSelection():workspaceTools.selection(view);
      currentPageSlot=key;
      pageTabs.set(key,{params:workspaceNavigation.currentParams().toString(),title:plugin?.name || files.find(f=>f.id===parent)?.name || sectionTitle || title || workspaceViewLabel(view),
        ...workspacePageTabAppearance(pageView,group,!!plugin),
        open:()=>mail?openMailFolder(mail.folder,mail.provider,null,mail.connection,sectionTitle):navigate(pageView,parent,plugin,sectionTitle,selection)});
    }
  }else if(searchPage.hidden && native){
    currentPageSlot=slotOf(native);
    pageTabs.delete(currentPageSlot);
  }
  renderPageTabLabels(tabs);
}
function renderPageTabLabels(tabs){
  for(const tab of tabs){
    const key=slotOf(tab),page=pageTabs.get(key);
    tab.toggleAttribute('data-page-current',Boolean(page && key===currentPageSlot && (searchPage.hidden || page.type==='Search')));
    const caption=page && pageTitle(tab,page.title);
    if(page && (tab.title!==caption || tab.dataset.pageGlyph!==page.glyph || tab.querySelector('.workspace-tab-icon')?.dataset.type!==page.type)){
      tab.textContent=caption;
      labelWorkspaceTab(tab,page.type,page.glyph);
      tab.dataset.pageGlyph=page.glyph;
    }else if(!page && tab.dataset.pageGlyph){
      delete tab.dataset.pageGlyph;
      const {title,type,glyph}=assistantTabLabel(tab===emptyChat?assistantThreadId:tab.id.replace('assistant-tab-',''));
      tab.textContent=title;
      labelWorkspaceTab(tab,type,glyph);
    }
  }
}
function syncRailSelection(){
  const fromSpaceChat=isFullPageScout() && spaceChatOrigin;
  const group=activeEditor||folder||library.spaceSection||fromSpaceChat?'Space':Object.keys(groups).find(g=>groups[g].includes(view))||'Space';
  const activeFrame=activeTabFrame();
  if(document.body.classList.contains('tab-body-split')){
    const focused=focusedPaneIndex(activeFrame);
    splitHeaders.forEach((header,index)=>header.toggleAttribute('data-focused',index===focused));
  }
  // The active app's navigation stays the same when its shortcut is hidden or moved.
  const frameRail=activeFrame?.contentDocument?.querySelector('.preview-rail');
  const destination=frameRail?.dataset.section || activeFrame?.briqRestore?.railGroup || group;
  const skillsPage=view==='Agents' && workspaceTools.selection('Agents')?.section==='skills';
  const shortcut=frameRail?.dataset.page || (activeEditor || folder || fromSpaceChat || (view==='Recent' && railTabTitle!=='Recents') ? group : skillsPage ? 'Skills' : view);
  const search=$('search-toggle');
  const searching=$('search-box').open && !$('search-box').classList.contains('tab-launcher');
  const newTab=frameRail ? frameRail.hasAttribute('data-launcher') : !searchPage.hidden;
  rail.dataset.section=destination;
  rail.dataset.page=shortcut;
  rail.toggleAttribute('data-launcher',newTab);
  const more=rail.querySelector('[data-group="More"]');
  const visible=id=>{
    const trigger=appTriggers.get(id);
    return trigger && !trigger.hidden ? trigger : null;
  };
  let current=visible(shortcut) || visible(destination) || more;
  if(newTab)current=visible('Browse') || more;
  if(searching)current=search;
  if($('settings-dialog').open)current=profile;
  if(more.hasAttribute('data-flyout-pinned'))current=more;
  for(const button of [profile,search,logo,...rail.querySelectorAll('[data-group]')]){
    button.classList.toggle('active',button===current);
    if(button===current)button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  }
  return destination;
}
new MutationObserver(syncRailSelection).observe($('settings-dialog'),{attributes:true,attributeFilter:['open']});
new MutationObserver(syncRailSelection).observe($('search-box'),{attributes:true,attributeFilter:['open','class']});
new MutationObserver(syncRailSelection).observe(rail.querySelector('[data-group="More"]'),{attributes:true,attributeFilter:['data-flyout-pinned']});
new MutationObserver(()=>renderContext(syncRailSelection())).observe(searchPage,{attributes:true,attributeFilter:['hidden']});
function sync(restored=false){
const group=syncRailSelection();
syncSidebarToggle();renderSpaceTabs(group);
const centered=isFullPageScout();
renderStarters(centered);
newChat.ariaLabel=newChat.title='Open new tab';
const wasCentered=document.body.classList.contains('preview-scout');
document.body.classList.toggle('preview-scout',centered);
if(!centered && sideChatFrame)sideChatFrame.hidden=true;
if(centered){
  if(chatPanel.parentNode!==homeSurface)homeSurface.append(chatPanel);
  if(chatPanel.inert)toggleAssistant(true);
  updateScoutTrigger(Boolean(sideChatFrame && !sideChatFrame.hidden));
  $('assistant').setAttribute('aria-controls',sideChatFrame?.id || 'assistant-panel');
}else if(chatPanel.parentNode!==chatSideSlot){
  $('assistant').setAttribute('aria-controls','assistant-panel');
  chatSideSlot.append(chatPanel);
  // History restoration can explicitly request a side chat on the destination.
  if(wasCentered&&restored!==true&&!chatPanel.inert)toggleAssistant(false);
}
if(window===top)updateScoutTrigger();
document.body.dataset.route=view;
const parentLabel=group==='More'?'':workspaceViewLabel(group);
if(group==='Mail'&&view==='Email'){
  const selection=getMailSelection();
  const mailTitle={pinned:'Pinned',inbox:selection.provider ? cloudApps[selection.provider] : 'All inboxes',sent:'Sent',trash:'Trash',drafts:'Drafts'};
  $('crumb').textContent=mailTitle[selection.folder] || mailFolders[selection.folder] || 'All inboxes';
}
const crumbLabel=$('crumb').textContent;
$('workspace-path').classList.toggle('home-breadcrumb',group==='Home' && crumbLabel==='Chat');
const parent=$('workspace-path').querySelector('.preview-parent') || element('span','','preview-parent');
parent.textContent=parentLabel;
parent.hidden=!parentLabel || crumbLabel===parentLabel || (view==='Email'&&parentLabel==='Mail');
if(!parent.isConnected)$('crumb').before(parent);
syncSpaceAccountsPath(isSpaceLibraryPage());
if(chatTabs.parentElement!==mainStrip)mainStrip.append(chatTabs);
syncPageTab(group,crumbLabel);
updateTabNavigation();
renderContext(group);
if(document.body.classList.contains('tab-body-split')){
  const native=splitItems.find(tab=>!liveBodies.has(tab));
  if(native)updateLocationLabel(native,workspaceTabLocation());
}
document.dispatchEvent(new Event('workspace-tab-rendered'));
}
function refreshSection(event){
  const current=rail.dataset.section;
  const changed=typeof event.detail==='string'?event.detail:null;
  if(current && (!changed || current===changed || view===changed)) renderContext(current);
}
$('plugin-catalog').addEventListener('plugin-category-change',event=>{
  for(const item of contextBody.querySelectorAll('[data-category]')){
    if(item.dataset.category===event.detail && !selectedPlugin)item.setAttribute('aria-current','page');
    else item.removeAttribute('aria-current');
  }
});
window.addEventListener('section-navigation-changed',refreshSection);
window.addEventListener('briq-organizations-updated',()=>{
  if(contextLocation==='Messages')renderContext('Messages');
});
document.addEventListener('workspace-page-navigated',()=>sync());
window.addEventListener('workspace-route-restored',()=>{railTabTitle=null;sync(true)});
new MutationObserver(sync).observe($('nav'),{childList:true});
new MutationObserver(sync).observe($('editor'),{attributes:true,attributeFilter:['hidden']});
new MutationObserver(sync).observe($('assistant-panel'),{attributes:true,attributeFilter:['inert']});
// A drawer message rebuilds the shared tab buttons. Keep the underlying
// app's label and selection instead of replacing them with the prompt.
new MutationObserver(()=>{
  if(isFullPageScout())sync();
  else if(!primaryBody && !secondaryBody){
    renderPageTabLabels(orderedTabs());
    window.syncMeetingCallStage?.();
  }
}).observe(chatTabs,{childList:true});
sync();
window.activeMeetingWorkspaceTab=()=>{
  if(window!==top)return window.frameElement;
  return activeTabFrame() || nativeWorkspaceTab();
};
// Buttons may be rebuilt while the call iframe stays mounted in the shell.
window.meetingTabButton=owner=>{
  if(!owner)return;
  if(owner.matches('iframe.live-tab-body')){
    return [...liveBodies].find(([,frame])=>frame===owner)?.[0];
  }
  if(owner.isConnected)return owner;
  return orderedTabs().find(tab=>slotOf(tab)===slotOf(owner));
};
// The split strip has its own buttons. Mark the visible copy of the owner
// and leave every other tab (including another Meetings page) untouched.
window.meetingIndicatorButton=owner=>{
  const tab=window.meetingTabButton(owner);
  if(!tab || !document.body.classList.contains('tab-body-split'))return tab;
  for(const [side,items] of paneTabs.entries()){
    const index=items.indexOf(tab);
    if(index>=0)return splitHeaders[side].querySelectorAll('.pane-tab-group>button:first-child')[index];
  }
  return tab;
};
window.restoreMeetingWorkspaceTab=owner=>{
  const match=[...liveBodies].find(([,frame])=>frame===owner);
  if(match){
    if(activeTabFrame()!==owner)showBodies(match[0]);
    return owner.contentWindow;
  }
  if(primaryBody || secondaryBody)showBodies(null);
  const tab=window.meetingTabButton(owner);
  if(tab && currentTabButton()!==tab)tab.click();
  return window;
};
window.workspaceHistorySlot=()=>window!==top?'frame':currentPageSlot || 'main';
window.restoreTabSearch=(params,position)=>{
  // Only embedded workspaces use an internal launcher button. At the top
  // level a launcher belongs to a different workspace tab with its own frame.
  const native=window===top;
  const tab=native ? nativeWorkspaceTab() : launcherTabs.querySelector('.launcher-tab') || createLauncherTab(true);
  if(!tab)return;
  launcherDestinations.delete(tab);
  tab.dataset.query=params.get('splitSearch')||'';
  if(params.has('submitted'))tab.dataset.submitted='true';
  else delete tab.dataset.submitted;
  if(native){
    workspaceSearch.openTab(tab,searchPage);
    if(searchPage.hidden)return;
    currentPageSlot=slotOf(tab);
    pageTabs.set(currentPageSlot,{...workspaceTabLocation(),params:params.toString(),open:()=>window.restoreTabSearch(params,position)});
    if(document.body.classList.contains('tab-body-split'))updateLocationLabel(tab,workspaceTabLocation());
    else renderPageTabLabels(orderedTabs());
  }else selectSearchTab(tab);
  workspaceSearch.restorePosition(position);
};
workspaceNavigation.recordPage();
if (window.parent !== window && window.name === 'briq-split-tab') {
  const draftId=window.frameElement.dataset.draftId;
  const conversation=draftId || (window.workspaceRoute?.paramsFromLocation(location) || new URLSearchParams(location.search)).get('chat');
  if(draftId){
    assistantNewTabs.add(draftId);
    openAssistantThread(draftId);
  }
  if(conversation && conversation!=='new'){
    const draft=window.parent.readSplitChatDraft(conversation);
    if(draft){
      $('assistant-prompt').value=draft.prompt || '';
      assistantAttachments=new Map(draft.attachments);
      if(Number.isFinite(draft.scroll))requestAnimationFrame(()=>{$('assistant-thread').scrollTop=draft.scroll;});
    }
  }
  document.body.classList.add('embedded-split-tab');
  const session=window.frameElement.briqEditorSession;
  if(session)openWorkspaceFile(session.file,session.isNew,session.options);
  const params = window.workspaceRoute?.paramsFromLocation(location) || new URLSearchParams(location.search);
  if (params.has('splitSearch')) {
    window.restoreTabSearch(params);
    workspaceNavigation.recordPage(true);
  }
}
// Snapshot the live controls separately from the saved file. Restoring a layout
// must not commit an editor draft to the underlying document.
function splitControls(){
  return [...document.querySelectorAll('#assistant-prompt, #editor-body textarea, #editor-body input:not([type]), #editor-body input[type=text], .tab-search-page input')];
}
function notePreviewOffsets(){
  return Array.from(document.querySelectorAll('[data-note-preview]'))
    .filter(el=>el.scrollTop).map(el=>[el.dataset.notePreview,el.scrollTop]);
}
function restoreNotePreviews(offsets){
  for(const [id,top] of offsets || []){
    const preview=document.querySelector('[data-note-preview="'+CSS.escape(id)+'"]');
    if(!preview)continue;
    workspaceNavigation.restoreScroll(top,preview);
    // Web fonts can change the preview's line heights after its first layout.
    if(document.fonts.status==='loading'){
      const initialOffset=preview.scrollTop;
      document.fonts.ready.then(()=>{
        if(preview.isConnected && preview.scrollTop===initialOffset)workspaceNavigation.restoreScroll(top,preview);
      });
    }
  }
}
window.captureSplitBody=()=>({
  spaceSidebar:spaceSidebarState(),
  search:workspaceSearch.tabPosition(),
  notePreviews:notePreviewOffsets(),
  messages:captureMessagePosition?.(),
  calendarScroll:calendarScrollArea()?.scrollTop ?? pendingCalendarScroll,
  pageScroll:workspaceNavigation.scroller().scrollTop,
  params:workspaceNavigation.currentParams().toString(),
  controls:splitControls().map(el=>[el.value,el.selectionStart,el.selectionEnd,el.scrollTop]),
  threadScroll:$('assistant-thread').scrollTop,
  mainScroll:document.querySelector('main').scrollTop
});
if(window.frameElement?.briqRestore){
  workspaceNavigation.restoreTrail(window.frameElement.briqRestore.trail);
  const state=window.frameElement.briqRestore.state;
  if(state?.search)workspaceSearch.restorePosition(state.search);
  if(state)requestAnimationFrame(()=>{
    restoreNotePreviews(state.notePreviews);
    splitControls().forEach((el,index)=>{
      const saved=state.controls[index];
      if(!saved)return;
      if(el.value!==saved[0]){
        el.value=saved[0];
        el.dispatchEvent(new Event('input',{bubbles:true}));
      }
      if(saved[1]!==null)el.setSelectionRange(saved[1],saved[2]);
      el.scrollTop=saved[3];
    });
    $('assistant-thread').scrollTop=state.threadScroll;
    document.querySelector('main').scrollTop=state.mainScroll;
    if(Number.isFinite(state.pageScroll))workspaceNavigation.restoreScroll(state.pageScroll);
  });
}
// The drawer belongs to the shell, independently of the page in the selected tab.
// Home hosts it in a separate frame so the two composers never share a draft.
function captureScoutDrawer(){
  if(sideChatFrame && !sideChatFrame.hidden)
    return sideChatFrame.contentWindow?.captureScoutDrawer?.() || sideChatFrame.briqScoutRestore || {};
  if(isFullPageScout() || chatPanel.inert)return null;
  const prompt=$('assistant-prompt'),library=$('assistant-library'),search=$('assistant-history-search');
  return {
    thread:assistantConversation()?.id,project:assistantProjects.get(assistantThreadId),
    readFolder:assistantFolderReads.get(assistantThreadId),parent:assistantDraftParents.get(assistantThreadId),
    prompt:prompt.value,selection:[prompt.selectionStart,prompt.selectionEnd],scroll:prompt.scrollTop,
    threadTop:$('assistant-thread').scrollTop,
    library:library.hidden?null:{
      query:search.hidden?null:search.value,top:library.scrollTop,
      sections:[...expandedAssistantHistorySections],
      folders:Array.from(library.querySelectorAll('details[data-container][open]'),item=>item.dataset.container)
    }
  };
}
if(embeddedScout)window.captureScoutDrawer=captureScoutDrawer;

function restoreScoutDrawer(state){
  if(isFullPageScout()){toggleChatDrawer(state);return;}
  if(state.thread && !assistantConversation(state.thread)){toggleAssistant(true);return;}
  if(state.thread && state.thread!==assistantThreadId)openAssistantThread(state.thread);
  else if(chatPanel.inert)toggleAssistant(true);
  if(state.project==='current' || assistantProject(state.project))assistantProjects.set(assistantThreadId,state.project);
  if(state.readFolder && state.readFolder===state.project)assistantFolderReads.set(assistantThreadId,state.readFolder);
  if(assistantProject(state.parent))assistantDraftParents.set(assistantThreadId,state.parent);
  const prompt=$('assistant-prompt');
  prompt.value=state.prompt || '';
  if(state.selection)prompt.setSelectionRange(...state.selection);
  prompt.dispatchEvent(new Event('input',{bubbles:true}));
  refreshAssistantContext();
  if(state.library){
    const search=$('assistant-history-search');
    search.hidden=state.library.query==null;
    search.value=state.library.query || '';
    $('assistant-history-find').setAttribute('aria-expanded',String(!search.hidden));
    showAssistantHistory(true,false);
    for(const title of state.library.sections)expandedAssistantHistorySections.add(title);
    renderAssistantLinks();
    for(const folder of $('assistant-library').querySelectorAll('details[data-container]'))
      folder.open=state.library.folders.includes(folder.dataset.container);
  }
  requestAnimationFrame(()=>{
    workspaceNavigation.restoreScroll(state.threadTop,$('assistant-thread'));
    prompt.scrollTop=state.scroll || 0;
    if(state.library)workspaceNavigation.restoreScroll(state.library.top,$('assistant-library'));
  });
}

if(window.parent===window){
  const {layoutKey,reloadLayout:layout}=workspaceNavigation;
  function snapshot(tab){
    const frame=liveBodies.get(tab);
    const native=!frame && slotOf(tab)===(nativeTabKey ?? slotOf(currentTabButton()));
    const state=frame?.contentWindow?.captureSplitBody?.() || frame?.briqRestore?.state || (native?window.captureSplitBody():null);
    const chat=tab.id.startsWith('assistant-tab-') && tab.id.slice(14);
    const params=state?.params ?? frame?.briqRestore?.params ?? (pageTabs.get(slotOf(tab))?.params || (tab.parentElement.dataset.fileTab?'file='+encodeURIComponent(tab.parentElement.dataset.fileTab):chat?'chat='+encodeURIComponent(chat):'splitSearch='));
    const trail=frame ? frame.contentWindow?.tabNavigationController?.savedTrail() ?? frame.briqRestore?.trail
      : workspaceNavigation.savedTrail(slotOf(tab));
    return {trail,savedPageId:tab.dataset.savedPageId,alias:tab.dataset.pageAlias,aliasTitle:tab.dataset.aliasTitle,pinned:tab.hasAttribute('data-page-pinned'),id:tab.id,placeholder:tab===emptyChat,fileTab:tab.parentElement.dataset.fileTab,
      native,railGroup:frame?.contentDocument?.querySelector('.preview-rail')?.dataset.section || frame?.briqRestore?.railGroup,order:Number(tab.parentElement.style.order),title:tab.title,type:tab.querySelector('.workspace-tab-icon')?.dataset.type,glyph:tab.querySelector('.workspace-tab-icon')?.dataset.glyph,
      params,draftId:frame?.dataset.draftId,fileId:new URLSearchParams(params).get('file') ||
        (new URLSearchParams(params).has('new')?frame?.briqEditorSession?.file.id:null),state};
  }
  window.addEventListener('pagehide',()=>{
    try{
      const tabs=orderedTabs();
      const split=document.body.classList.contains('tab-body-split');
      const scoutDrawer=captureScoutDrawer();
      if(scoutDrawer){
        scoutDrawer.overlay=contextOverlaysPage();
        scoutDrawer.sidebarOpen=scoutDrawer.overlay?sidebar.classList.contains('peek'):!document.body.classList.contains('context-closed');
      }
      const layout={href:location.href,scoutDrawer,top:tabs.map(snapshot),selected:selectedIndex(tabs),nativeScroll:workspaceNavigation.scroller().scrollTop,nativeCalendarScroll:calendarScrollArea()?.scrollTop,nativeNotePreviews:notePreviewOffsets(),
        splitRatio,
        panes:split?paneTabs.map(items=>items.map(snapshot)):null,
        active:split?splitItems.map((tab,i)=>paneTabs[i].indexOf(tab)):[]};
      try{
        sessionStorage.setItem(layoutKey(),JSON.stringify(layout));
      }catch(error){
        // Preserve the tabs themselves if their histories exceed the session quota.
        if(error.name!=='QuotaExceededError')throw error;
        for(const tab of [...layout.top,...(layout.panes?.flat() || [])])delete tab.trail;
        sessionStorage.setItem(layoutKey(),JSON.stringify(layout));
      }
    }catch{}
  });
  const entry=performance.getEntriesByType('navigation')[0];
  const launchUrl=new URL(entry?.name || location.href);
  const settingsLaunch=workspaceRoute.paramsFromLocation(launchUrl).has('settings');
  const launchParams=workspaceRoute.paramsFromLocation(settingsLaunch?location:launchUrl);
  const explicitChat=launchParams.has('chat') || launchParams.get('new')==='Chat';
  const emptyLayout=layout && !layout.top.length && !layout.panes;
  const explicitShared=launchParams.has('shared') || launchParams.has('sharedFile');
  const defaultBrowser=!explicitChat && !explicitShared && (emptyLayout || (!launchUrl.search && !launchUrl.hash && view==='Home' && !folder && !activeEditor));
  const startBrowser=launchParams.has('splitSearch') || defaultBrowser;
  // The Home shell creates a blank Chat before Browser restores its own tabs.
  // Discard only that startup placeholder, never a saved chat or a draft.
  if((startBrowser || layout?.top.length) && !layout?.panes && !layout?.top.some(record=>record.native || record.placeholder) &&
      assistantNewTabs.has(assistantThreadId) && !$('assistant-prompt').value && !assistantAttachments.size){
    assistantOpenTabs.delete(assistantThreadId);
    renderAssistantTabs();
  }
  if(layout && !emptyLayout){
    if(view==='Notes')requestAnimationFrame(()=>restoreNotePreviews(layout.nativeNotePreviews));
    if(view==='Calendar')requestAnimationFrame(()=>restoreCalendarScroll(layout.nativeCalendarScroll));
    if(Number.isFinite(layout.nativeScroll))requestAnimationFrame(()=>workspaceNavigation.restoreScroll(layout.nativeScroll));
    function restore(record,inPane){
      const existing=(record.placeholder && emptyChat) ||
        (record.fileTab && fileStrip.querySelector('[data-file-tab="'+CSS.escape(record.fileTab)+'"] > button')) ||
        (record.id && document.getElementById(record.id)) ||
        (record.native && record.id?.startsWith('assistant-tab-') && !assistantConversation(record.id.slice(14)) && currentTabButton());
      if(!existing && record.native && record.fileTab && !layout.panes && explicitShared){
        const route=new URLSearchParams(record.params);
        const sharedId=launchParams.get('shared') || launchParams.get('sharedFile');
        if((route.get('shared') || route.get('sharedFile'))===sharedId){
          // Shared editors open asynchronously. Their native tab is created at mount.
          deferredSharedTab=record;
          if(Number.isFinite(record.order)){
            tabPositions.set('file:'+record.fileTab,record.order);
            lastTabPosition=Math.max(lastTabPosition,record.order);
          }
          return null;
        }
      }
      const file=files.find(item=>item.id===record.fileId);
      const tab=existing || createLauncherTab(true,file?{file,isNew:false,options:{}}:null,record);
      if(record.savedPageId)tab.dataset.savedPageId=record.savedPageId;
      if(record.alias){tab.dataset.pageAlias=record.alias;tab.dataset.aliasTitle=record.aliasTitle;}
      tab.toggleAttribute('data-page-pinned',!!record.pinned);
      if(Number.isFinite(record.order)){
        tab.parentElement.style.order=record.order;
        lastTabPosition=Math.max(lastTabPosition,record.order);
        if(record.fileTab)tabPositions.set('file:'+record.fileTab,record.order);
        if(record.id)tabPositions.set(record.id,record.order);
      }
      if(existing && record.native)nativeTabKey=currentPageSlot=slotOf(tab);
      else if(existing && inPane)createLiveBody(tab,record.params,record.draftId,true,null,record);
      if(existing && !liveBodies.has(tab))workspaceNavigation.restoreTrail(record.trail,slotOf(tab));
      if(existing)return tab;
      const legacyChat=record.type==='Page' && record.glyph==='home' && record.title==='Home';
      tab.textContent=legacyChat?'Chat':record.type==='Search' && ['New tab','Dashboard'].includes(record.title) ? 'Home' : record.title;
      const params=new URLSearchParams(record.params);
      const route=params.get('view');
      const group=Object.keys(groups).find(name=>groups[name].includes(route));
      const appearance=record.type==='Page' && route
        ? workspacePageTabAppearance(route,group,params.has('plugin'))
        : {type:record.type || 'Page',glyph:record.type==='Search'?'home':record.glyph};
      labelWorkspaceTab(tab,appearance.type,legacyChat?'composeChat':appearance.glyph);
      return tab;
    }
    if(!layout.panes && !layout.top.some(record=>record.placeholder)){
      firstTabGroup.hidden=true;
    }
    const top=layout.top.map(record=>restore(record,false));
    if(layout.panes){
      if(Number.isFinite(layout.splitRatio))splitRatio=layout.splitRatio;
      paneTabs=layout.panes.map(items=>items.map(record=>restore(record,true)));
      const selected=paneTabs.map((items,i)=>items[layout.active[i]]);
      // Older saved splits kept extra tabs in a separate row.
      for(const tab of top)if(tab && !paneTabs.flat().includes(tab))paneTabs[0].push(tab);
      displaySplit(selected);
    }else{
      const selected=deferredSharedTab?null:top[layout.selected];
      if(selected && liveBodies.has(selected))showBodies(selected);
      else if(selected){
        currentPageSlot=slotOf(selected);
        const params=new URLSearchParams(layout.top[layout.selected].params);
        if(params.has('splitSearch'))window.restoreTabSearch(params);
      }
      updateTabNavigation();
    }
  }else if(!emptyLayout && launchParams.has('splitSearch')){
    firstTabGroup.hidden=true;
    showBodies(createLauncherTab(true,null,{params:launchParams.toString()}));
  }else if(defaultBrowser){
    firstTabGroup.hidden=true;
    if(emptyLayout)showBodies(createLauncherTab(true,null,{params:'chat=new'}));
    else createLauncherTab();
  }
  if(settingsLaunch)window.showSettingsPage(workspaceNavigation.initialSettings);
  if(layout?.scoutDrawer){
    const {overlay,sidebarOpen}=layout.scoutDrawer;
    // On narrow screens the open sidebar positions Scout below the toolbar.
    if(overlay===contextOverlaysPage()){
      if(overlay)sidebar.classList.toggle('peek',sidebarOpen);
      else document.body.classList.toggle('context-closed',!sidebarOpen);
      mobile.setAttribute('aria-expanded',String(sidebarOpen));
    }
    restoreScoutDrawer(layout.scoutDrawer);
  }
}
if(window.parent===window){
  // Only accept known Briq destinations. Never follow URLs in a model response.
  window.showNotificationTarget=target=>{
    const {type,fileId,recordId,provider,connectionId}=target;
    if($('file-action-dialog').open)return false;
    if($('settings-dialog').open)window.hideSettingsPage();
    if(type==='Space' && target.sharedFileId){void openSharedFile(target.sharedFileId);return true;}
    if(recordId){
      const record=workspaceRecords.find(r=>r.id===recordId);
      if(!record)return false;
      editRecord(record,target.occurrence?{record,key:target.occurrence}:null);
      return true;
    }
    const showTasks=doc=>doc?.querySelector('.project-navigation [data-mode="Tasks"]')?.click();
    const params=new URLSearchParams();
    if(fileId){
      const file=scoutStoredFile(fileId);
      if(!file)return false;
      if(target.taskId){
        const task=file.tasks?.find(t=>t.id===target.taskId);
        if(!task)return false;
        projectTaskDialog(file,task);
        return true;
      }
      const container=isContainer(file);
      const matches=owner=>container ? owner?.tabNavigationController?.currentParams().get('folder')===fileId :
        owner?.scoutEditorHere?.()?.routeFile?.id===fileId;
      const match=[...liveBodies].find(([,frame])=>matches(frame.contentDocument?.defaultView));
      if(match || matches(window)){
        showBodies(match?.[0] || null);
        if(target.showTasks)showTasks(match?.[1].contentDocument || document);
        return true;
      }
      params.set(container?'folder':'file',fileId);
    }else if(type==='CRM' && Object.hasOwn(crmKinds,target.section)){
      params.set('view','CRM');
      params.set('crmKind',target.section);
      params.set('crmRecord',target.id);
    }else if((type==='Simulations' && ['scenario','runs','queue'].includes(target.section)) ||
             (type==='Code' && target.section==='issues')){
      params.set('view',type);
      params.set('toolSection',target.section);
      if(target.id)params.set('toolItem',target.id);
    }else if(type==='Email'){
      params.set('view','Email');
      params.set('mailFolder',Object.hasOwn(mailFolders,target.folder)?target.folder:'inbox');
      if(mailProviders.includes(provider)){
        params.set('mailAccount',provider);
        if(connectionId)params.set('mailConnection',connectionId);
        if(target.messageId){
          params.set('mailMessageProvider',provider);
          params.set('mailMessage',target.messageId);
          if(connectionId)params.set('mailMessageConnection',connectionId);
        }
      }
    }else if(type==='Calendar'){
      params.set('view','Calendar');
      if(target.day){
        params.set('calendar','timeGridDay');
        params.set('date',target.day);
      }
      if(['google','microsoft','local'].includes(provider))params.set('calendarSource',provider);
    }else if(type==='Plugin' && pluginApps.some(app=>app.name===target.plugin)){
      params.set('plugin',target.plugin);
    }else if(['Messages','Meetings'].includes(type)){
      params.set('view',type);
    }else if(['Reminder','Sync','Settings'].includes(type)){
      window.showSettingsPage({section:type==='Reminder'?'automations':type==='Sync'?'storage':'notifications'},true);
      return true;
    }else return false;
    const tab=createLauncherTab(true,null,{params:params.toString()});
    const frame=liveBodies.get(tab);
    if(fileId && target.showTasks){
      frame.addEventListener('load',()=>showTasks(frame.contentDocument),{once:true});
    }
    if(type==='Messages' && (target.roomId || target.email)){
      frame.addEventListener('load',()=>{
        if(target.workspace)frame.contentWindow.setMessagesWorkspace?.(target.workspace);
        frame.contentWindow.openMessageSearchResult({
          id:target.roomId || target.email,target:target.messageId?{id:target.messageId}:null
        });
      },{once:true});
    }
    showBodies(tab);
    return true;
  };
  // Reveal the original conversation without replacing the current editor or draft.
  window.showScoutReceipt=(thread,message)=>{
    if($('settings-dialog').open)window.hideSettingsPage();
    const focus=owner=>owner.requestAnimationFrame(()=>owner.scoutFocusReceipt(thread,message));
    if(sideChatFrame?.contentWindow.scoutHasThread?.(thread)){
      if(sideChatFrame.hidden)toggleChatDrawer();
      return focus(sideChatFrame.contentWindow);
    }
    for(const [tab,frame] of liveBodies){
      if(frame.contentDocument?.defaultView?.scoutHasThread?.(thread)){
        if(frame.hidden)showBodies(tab);
        return focus(frame.contentWindow);
      }
    }
    if(scoutHasThread(thread)){
      if(primaryBody && !secondaryBody)showBodies(null);
      return focus(window);
    }
    const native=$('assistant-tab-'+thread);
    if(native && native.getClientRects().length && !liveBodies.has(native)){
      native.click();
      return focus(window);
    }
    const tab=createLauncherTab(true,null,{params:new URLSearchParams({chat:thread}).toString()});
    const frame=liveBodies.get(tab);
    frame.addEventListener('load',()=>focus(frame.contentWindow),{once:true});
    showBodies(tab);
  };
  window.closeFileEditorTab=frame=>{
    for(const [tab,body] of liveBodies){
      if(body!==frame)continue;
      const paneIndex=paneTabs.findIndex(items=>items.includes(tab));
      const dismiss=document.body.classList.contains('tab-body-split') && paneIndex>=0
        ? splitHeaders[paneIndex].querySelectorAll('.pane-dismiss')[paneTabs[paneIndex].indexOf(tab)]
        : tab.parentElement.querySelector('.tab-dismiss');
      if(!dismiss)return false;
      dismiss.click();
      return true;
    }
    return false;
  };
  window.openPersistentFileTab=(file,isNew,options)=>{
    if(options.nativeFileTab || !fileTypes.includes(file.type) || file.sharedDocument || options.sharedReady)return false;
    // Keep Office files in this window so a prepared engine can open them immediately.
    if(officeDefaults[file.type] || file.type==='PDF')return false;
    for(const [tab,frame] of liveBodies){
      if(frame.briqEditorSession?.file.id===file.id && tab.isConnected){
        showBodies(tab);
        return true;
      }
    }
    createLauncherTab(false,{file,isNew,options:{...options,spaceSidebar:spaceSidebarState()}});
    return true;
  };
}
if(embeddedScout){
  document.body.classList.add('embedded-scout-drawer');
  if(window.frameElement.briqScoutRestore)restoreScoutDrawer(window.frameElement.briqScoutRestore);
  else toggleAssistant(true);
  const closeEmbeddedDrawer=()=>{
    if(window.frameElement && !window.frameElement.hidden)window.parent.document.getElementById('assistant').click();
  };
  closeDock.onclick=closeEmbeddedDrawer;
  new MutationObserver(()=>{
    if(chatPanel.inert){
      closeEmbeddedDrawer();
      toggleAssistant(true);
    }
  }).observe(chatPanel,{attributes:true,attributeFilter:['inert']});
}
}
if(workspaceReady)workspaceReady.then(startWorkspaceShell);
else startWorkspaceShell();

const briqPreferences = (() => {
  const key='briq.preferences.'+(window.briqIdentity?.id || window.betaAccount?.email || 'local');
  const read=()=>{try{return JSON.parse(localStorage.getItem(key)) || {}}catch{return {}}};
  let prefs=read(), dialog, tabs, panels, search, heading, searchButton;
  const get=name=>prefs[name];
  const el=(tag,text='',cls='')=>element(tag,text,cls);
  const panel=id=>$('settings-'+id);
  const go=id=>$('settings-tab-'+id).click();
  function save(name,value){
    const next={...read(),[name]:value};
    localStorage.setItem(key,JSON.stringify(next));
    prefs=next;
    apply();
    if(name==='rules')window.dispatchEvent(new CustomEvent('workspace-tool-updated',{detail:key}));
  }
  function apply(){
    const root=document.documentElement;
    window.synchronousTheme.setAppearance(prefs);
    for(const name of ['snippets','previews','dates','sources','bell'])root.classList.toggle('hide-'+name,prefs[name]===false);
    root.classList.toggle('scout-playback',get('playback')!==false);
    root.classList.toggle('large-chat',prefs.largeChat===true);
  }
  function row(host,name,hint,control){
    const wrap=el('div','','setting'),label=el('span',name);
    if(hint)label.append(el('small',hint));
    if(control.matches('select,input'))control.setAttribute('aria-label',name);
    wrap.append(label,control);host.append(wrap);return control;
  }
  function selectBox(values,value,onchange){
    const box=el('select');
    for(const item of values)box.add(new Option(item,item));
    box.value=value;box.onchange=()=>onchange(box.value);return box;
  }
  function toggle(host,name,hint,id,initial=true){
    const input=el('input');input.type='checkbox';input.checked=get(id)??initial;
    input.onchange=()=>save(id,input.checked);
    return row(host,name,hint,input);
  }
  // The recipient account controls disclosure across every device and workspace.
  let refreshReadReceipts;
  function setupReadReceipts(host){
    const input=el('input'),feedback=el('small');
    input.type='checkbox';
    input.disabled=true;
    feedback.setAttribute('role','status');
    row(host,'Send read receipts','Let people know when you read new direct and group messages. Delivery confirmations stay on.',input);
    input.previousElementSibling.append(feedback);
    let saving=false,revision=0;
    async function update(change){
      if(saving)return;
      const ticket=++revision;
      saving=change;
      input.disabled=true;
      feedback.textContent=change?'Saving…':'';
      try{
        const data=change?{enabled:input.checked}:undefined;
        let result;
        if(window.betaAccount){
          const response=await betaRequest('/beta/messages?read-receipts',data?
            {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{cache:'no-store'});
          result=await response.json();
        }else{
          if(!change)await ensureLocalMessagesSession();
          result=await collabRequest('read-receipts',{},data);
        }
        if(ticket!==revision)return;
        if(typeof result.enabled!=='boolean')throw Error('Read receipt settings are unavailable.');
        input.checked=result.enabled;
        input.disabled=false;
        feedback.textContent='';
      }catch(error){
        if(ticket!==revision)return;
        if(change)input.checked=!input.checked;
        feedback.textContent=change?'Couldn’t save. Check your connection and try again.':'Couldn’t load read receipts. Reopen Messages settings to retry.';
        input.disabled=!change;
      }finally{if(ticket===revision)saving=false;}
    }
    input.onchange=()=>update(true);
    refreshReadReceipts=()=>update(false);
  }
  // Keep categories in the workspace sidebar even when it is collapsed.
  function placeNavigation(){
    const context=$('contextual-browser');
    const docked=dialog.open && context;
    const nav=tabs.parentElement;
    if(docked && nav.parentElement!==context){
      const head=context.querySelector('.context-head');
      head.lastElementChild.before(heading);
      context.append(nav);
    }else if(!docked && nav.parentElement!==panels.parentElement){
      nav.prepend(heading);
      panels.before(nav);
    }
  }
  function fit(){
    if(!dialog.open)return;
    placeNavigation();
    const main=document.querySelector('main').getBoundingClientRect();
    const header=document.querySelector('.global-tab-bar')?.getBoundingClientRect();
    const left=Math.max(0,main.left),top=Math.max(0,header?.bottom || main.top);
    Object.assign(dialog.style,{left:left+'px',top:top+'px',width:Math.min(main.width,innerWidth-left)+'px',height:(innerHeight-top)+'px'});
  }
  function setSearch(expanded){
    search.hidden=!expanded;
    searchButton.ariaExpanded=String(expanded);
    if(expanded)search.focus();
    else{search.value='';search.oninput()}
  }
  function open(node){
    if(!node.open)node.show();
    setSearch(false);fit();
  }
  const groups=[
    ['Account',['account','Account','profile'],['usage','Usage','usage'],['storage','Storage','storage'],['billing','Billing','project'],['security','Password','signaturePen']],
    ['Preferences',['general','General','settings'],['appearance','Appearance','textColor'],['notifications','Notifications','bell'],['voice','Voice','microphone'],['memory','Personalization','brain'],['plugins','Plugins','plug'],['connections','Connections','link'],['automations','Automations','activity'],['triggers','Triggers','scheduledMail']],
    ['Apps',['assistant','Chat','composeChat'],['preferences','Space','folder'],['meetings','Meetings','video'],['calendar','Calendar','calendar'],['messages','Messages','message'],['mail','Mail','mail'],['sms','SMS','message']]
  ];
  function setup(node){
    dialog=node;tabs=node.querySelector('.settings-tabs');panels=node.querySelector('.settings-panels');
    search=el('input');search.type='search';search.placeholder='Search';search.ariaLabel='Search settings';
    heading=el('div','','pref-heading');
    search.id='pref-search';search.hidden=true;
    searchButton=el('button');searchButton.type='button';
    searchButton.title=searchButton.ariaLabel='Search settings';
    searchButton.setAttribute('aria-controls',search.id);
    searchButton.append(outlineIcon('find'));
    searchButton.onclick=()=>setSearch(search.hidden);
    heading.append(el('h2','Settings'),searchButton);
    const nav=el('div','','pref-nav');tabs.before(nav);nav.append(heading,search,tabs);
    panel('theme').parentElement.hidden=true;
    const profile=el('button','Profile');profile.id='settings-tab-profile';profile.dataset.icon='user';
    profile.setAttribute('role','tab');profile.setAttribute('aria-controls','settings-profile');
    const page=el('section');page.id='settings-profile';page.hidden=true;page.setAttribute('role','tabpanel');page.ariaLabel='Profile';
    panels.prepend(page);tabs.prepend(profile);
    for(const [,...items] of groups){
      for(const [id,name,icon] of items){
        let tab=$('settings-tab-'+id);
        if(!tab){
          tab=el('button');tab.id='settings-tab-'+id;tab.setAttribute('role','tab');tab.setAttribute('aria-controls','settings-'+id);
          const page=el('section');page.id='settings-'+id;page.hidden=true;page.setAttribute('role','tabpanel');
          page.setAttribute('aria-labelledby',tab.id);page.append(el('h3',name));panels.append(page);
        }
        if(id===items[0][0])tab.classList.add('pref-group-start');
        tab.dataset.icon=icon;tab.textContent=name;tabs.append(tab);
        if(['preferences','assistant','memory'].includes(id))panel(id).querySelector('h3').textContent=name;
      }
    }
    const empty=el('p','No matching sections','settings-hint');tabs.append(empty);
    search.oninput=()=>{
      const q=search.value.trim().toLowerCase();
      tabs.classList.toggle('filtered',!!q);
      tabs.scrollTop=tabs.scrollLeft=0;
      for(const tab of tabs.querySelectorAll('button'))tab.hidden=!tab.textContent.toLowerCase().includes(q);
      empty.hidden=!!tabs.querySelector('button:not([hidden])');
    };
    search.onkeydown=e=>{
      if(e.key==='Enter'||e.key==='ArrowDown'){
        e.preventDefault();
        const first=tabs.querySelector('button:not([hidden])');
        if(e.key==='Enter')first?.click();else first?.focus();
      }
    };
    panel('security').append(panel('security-title'),panel('password-form').closest('details'),panel('sessions'));
    panel('motion').parentElement.hidden=true;
    const account=panel('account-panel'),details=el('div');details.id='pref-details';
    account.querySelector('h3').after(details);
    const editor=el('details','','pref-advanced');editor.id='pref-editor';editor.append(el('summary','Edit profile'));
    panel('profile-form').previousElementSibling.replaceWith(editor);editor.append(panel('profile-form'));
    const handle=field('Profile handle','input',get('handle')||'',panel('profile-form'));
    handle.maxLength=32;handle.pattern='[a-zA-Z0-9_]{1,32}';handle.placeholder='letters, numbers or underscores';
    panel('display-name').parentElement.after(handle.parentElement);
    panel('profile-form').addEventListener('submit',()=>{save('handle',handle.value);queueMicrotask(accountDetails)});
    window.briqPreferencesBridge=notify;
    setupNotifications();
    const voice=panel('voice');
    if ('speechSynthesis' in window && 'SpeechSynthesisUtterance' in window) {
      const list=el('select');
      const populate=()=>{
        const local=speechSynthesis.getVoices().filter(v=>v.localService);
        list.replaceChildren(...local.map(v=>new Option(v.name+' · '+v.lang,v.voiceURI)));
        if(local.some(v=>v.voiceURI===get('voice')))list.value=get('voice');
        if(!local.length)list.add(new Option('No device voices',''));
        list.disabled=!local.length;
        preview.disabled=!local.length;
      };
      list.onchange=()=>save('voice',list.value);
      const preview=button('Preview',()=>speak('Hello. This is a preview of your Scout voice.'));
      populate();speechSynthesis.addEventListener('voiceschanged',populate);
      row(voice,'Voice','Device voices for reading Scout replies aloud.',list);
      row(voice,'Reading speed','',selectBox(['0.75×','1×','1.25×','1.5×','2×'],get('speed')||'1×',v=>save('speed',v)));
      voice.append(preview,button('Stop',()=>speechSynthesis.cancel()));
      toggle(voice,'Read aloud controls','Show a playback button under Scout replies.','playback');
    }
    const languages={'Device language':'','English (US)':'en-US','English (UK)':'en-GB',Spanish:'es-ES',French:'fr-FR',German:'de-DE',Hindi:'hi-IN',Japanese:'ja-JP'};
    row(voice,'Dictation language','For voice input in Chat and Search.',selectBox(Object.keys(languages),Object.keys(languages).find(k=>languages[k]===get('dictation'))||'Device language',v=>save('dictation',languages[v])));
    voice.append(el('p',window.SpeechRecognition||window.webkitSpeechRecognition?'Use the microphone in Chat to dictate.':'This browser does not support speech recognition.','settings-hint'));
    toggle(panel('assistant'),'Larger chat text','Increase the size of conversation text.','largeChat',false);
    toggle(panel('assistant'),'Response details','Show model information under messages.','sources');
    const durations=['15 min','30 min','45 min','60 min','90 min'];
    row(panel('meetings'),'Instant meeting duration','Length of the calendar entry for a hosted meeting.',selectBox(durations,get('duration')||'60 min',v=>save('duration',v)));
    toggle(panel('meetings'),'Date badges','Show the month and day beside each meeting.','dates');
    row(panel('calendar'),'Default invite reminder','For new local events.',selectBox(['None','5 min','10 min','15 min','30 min','60 min'],get('invite')||'None',v=>save('invite',v)));
    toggle(panel('messages'),'Conversation previews','Show the latest message in conversation lists.','previews');
    setupReadReceipts(panel('messages'));
    toggle(panel('mail'),'Email previews','Show a snippet beside each subject.','snippets');
    for(const id of ['meetings','mail','calendar'])row(panel(id),'Connected accounts','',button('Manage',()=>go('connections')));
    row(panel('calendar'),'Start of week','Applies to the calendar grid.',selectBox(['Sunday','Monday','Saturday'],({0:'Sunday',1:'Monday',6:'Saturday'})[get('weekStart')||0],v=>{
      const day={Sunday:0,Monday:1,Saturday:6}[v];save('weekStart',day);calendarState.instance?.setOption('firstDay',day);
    }));
    panel('general').querySelector('[data-settings-section="preferences"]').textContent='Space preferences';
    const observer=new ResizeObserver(()=>{
      fit();
      if(node.open)tabs.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
    });observer.observe(document.querySelector('main'));observer.observe(document.querySelector('.sidebar'));
    node.addEventListener('close',()=>{
      if(!node.open)clearProfileActivity();
      placeNavigation();
    });
    addEventListener('resize',fit);
    document.addEventListener('keydown',e=>{
      if(e.defaultPrevented || (e.key==='Escape' && CSS.supports('selector(select:open)') && node.querySelector('select:open')))return;
      if(node.open && !search.hidden && e.key==='Escape' && !document.querySelector('dialog:modal, :popover-open')){
        e.preventDefault();
        setSearch(false);
        searchButton.focus();
      }
    });
    document.addEventListener('click',e=>{
      // Settings owns the selected tab until the user leaves it. Do not
      // activate its underlying chat or page when the same tab is clicked.
      if(node.open && e.target.closest('.global-tab-bar [data-workspace-selected]')){
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      // Toggling a panel or menu keeps Settings on the current section.
      if(node.open && e.target.closest('#contextual-browser,[aria-controls="contextual-browser"],#assistant,.preview-rail :is([data-group="More"],[data-group="Scout"])'))return;
      if(node.open && e.target.closest('.global-tab-bar,.sidebar,.preview-account') && !e.target.closest('#sidebar-profile,.home-tab-navigation')){
        if(window.hideSettingsPage)window.hideSettingsPage(!!e.target.closest('.preview-rail [data-group]'));
        else node.close();
      }
    },true);

    function refreshAppearance(){
      if(dialog.open && !panel('appearance').hidden)appearance();
    }
    addEventListener('synchronous-theme',refreshAppearance);
    addEventListener('storage',e=>{if(e.key===key){prefs=read();apply();refreshAppearance();window.scoutInbox?.refresh()}});
    apply();
    if(window===top){setInterval(()=>runRules('daily'),30000);setTimeout(()=>{runRules('startup');runRules('daily')},1500)}
  }
  function select(tab){
    const id=tab.id.replace('settings-tab-','');
    if(tab.hidden){search.value='';search.oninput()}
    $('settings-title').textContent=id==='profile'?'Profile':'Settings';
    if(id==='profile')profile();else clearProfileActivity();
    if(id==='account')accountDetails();
    if(id==='messages')refreshReadReceipts();
    if(id==='appearance')appearance();
    if(id==='security' && panel('password').hidden && !panel('security').querySelector('p.local-note'))
      panel('security').append(el('p','Password changes and session management are available for signed-in password accounts.','local-note settings-hint'));
    if(['automations','triggers'].includes(id))rulesPage(id);
  }
  function identity(){
    const user=window.briqIdentity || window.betaAccount || {};
    const name=workspaceStorage.getItem(displayNameKey)||user.name||user.email?.split('@')[0]||'Local user';
    return {name,email:user.email,handle:'@'+(get('handle')||user.email?.split('@')[0]||name.toLowerCase().replace(/\s/g,'')),plan:user.plan||$('sidebar-profile-plan').textContent||'Local'};
  }
  function accountDetails(){
    const user=identity(),host=$('pref-details');
    host.replaceChildren(el('p','Review your account details.','pref-sub'),el('h4','Details'));
    for(const [label,value] of [['Name',user.name],['Username',user.handle],['Email',user.email||'Local workspace'],['Plan',user.plan]])
      row(host,label,'',el('span',value,'pref-value'));
    host.append(button('View profile',()=>go('profile')));
  }
  function appearance(){
    const host=panel('appearance'),mode=window.synchronousTheme.theme,light=mode==='light';
    const colors=get(mode)||{},motion=panel('motion').parentElement;
    const expanded=host.querySelector('.pref-advanced')?.open;
    host.replaceChildren(el('h3','Appearance'),el('p','Choose the colors and fonts you see in Briq.','pref-sub'),el('h4','Visual style'));
    const previews=el('div','','pref-modes');
    for(const m of ['system','light','dark']){
      const b=button('',()=>{panel('theme').value=m;window.synchronousTheme.set(m)},'mode-'+m);
      b.ariaLabel=b.title=m[0].toUpperCase()+m.slice(1);
      b.setAttribute('aria-pressed',window.synchronousTheme.preference===m);
      b.append(el('i'));previews.append(b);
    }
    row(host,'Color mode','Follow your system or choose light or dark.',previews);
    row(host,'High contrast mode','Increase contrast for secondary text and controls.',selectBox(['System','On','Off'],get('contrast')||'System',v=>save('contrast',v)));
    const presets={Default:{},Ocean:{bg:light?'#eff7ff':'#081522',text:light?'#102c46':'#e1f2ff',accent:light?'#005ea1':'#69bdff'},Forest:{bg:light?'#f1f8f3':'#0c1914',text:light?'#102517':'#e4fff0',accent:light?'#13713d':'#69dfac'}};
    for(const [name,day,night] of [
      ['Slate',['#f4f6f9','#1e293b','#425d81'],['#11161e','#edf2fa','#a9c9f5']],
      ['Lavender',['#faf7ff','#302443','#703eae'],['#191324','#f5edff','#c7a4ff']],
      ['Rose',['#fff6f8','#431c2c','#ac315d'],['#231219','#ffeef5','#ff99c0']],
      ['Clay',['#fff6ef','#422619','#a43c10'],['#21140f','#fff1e9','#ffa67c']],
      ['Sand',['#fffaf0','#382b16','#8e5700'],['#1d180e','#fff4da','#ffce70']],
      ['Lagoon',['#f0fbfb','#123735','#006c72'],['#081d20','#e3ffff','#64dcdb']],
      ['Indigo',['#f6f7ff','#222748','#414dc3'],['#10142b','#eef0ff','#a6afff']],
      ['Graphite',['#f8f8f8','#202020','#444444'],['#181818','#eeeeee','#dddddd']]
    ]){
      const [bg,text,accent]=light?day:night;
      presets[name]={bg,text,accent};
    }
    row(host,'Theme','Start with a preset for this color mode.',selectBox([...Object.keys(presets),'Custom'],colors.preset==='Briq'?'Default':colors.preset||'Default',v=>{
      save(mode,{...(presets[v]||colors),preset:v});appearance();
    }));
    for(const [id,label,hint] of [['accent','Accent','Highlights and selected controls'],['bg','Background','Behind app content'],['text','Foreground','Main text color']]){
      const control=el('label','','color-chip'),picker=el('input');picker.type='color';picker.ariaLabel=label;
      const rgb=getComputedStyle(document.documentElement).getPropertyValue('--'+id).trim();
      picker.value=colors[id]||(/^#[a-f0-9]{6}$/i.test(rgb)?rgb:rgb.length===4?'#'+rgb.slice(1).split('').map(c=>c+c).join(''):light?'#111111':'#ededed');
      const code=el('span',picker.value.toUpperCase());control.append(picker,code);
      picker.oninput=()=>{code.textContent=picker.value.toUpperCase();save(mode,{...get(mode),[id]:picker.value,preset:'Custom'})};
      picker.onchange=()=>appearance();
      row(host,label,hint,control);
    }
    const advanced=el('details','','pref-advanced');advanced.open=!!expanded;advanced.append(el('summary','Advanced'));
    for(const [id,label,description,base,min,max] of [
      ['ui','UI font size','Menus, navigation and controls in Briq.',14,12,20],
      ['content','Content font size','Chat messages, notes and reading views.',15,12,24],
      ['code','Code font size','Code blocks and snippet editors.',12,10,22]
    ]){
      const control=el('label','','pref-size'),input=el('input');
      input.type='number';input.ariaLabel=label;input.min=min;input.max=max;
      input.value=get(id+'Size')||base;
      input.onchange=()=>{
        const n=input.valueAsNumber;
        input.value=Number.isFinite(n)?Math.min(max,Math.max(min,Math.round(n))):base;
        save(id+'Size',input.valueAsNumber);
      };
      control.append(input,'px');row(advanced,label,description,control);
    }
    row(advanced,'Interface font','',selectBox(Object.keys(window.synchronousTheme.fonts),get('font')||'Default',v=>save('font',v)));
    motion.hidden=false;advanced.append(motion);
    host.append(advanced,button('Reset appearance',()=>{for(const k of ['light','dark','font','contrast','uiSize','contentSize','codeSize'])save(k,null);panel('motion').value='system';panel('motion').dispatchEvent(new Event('change',{bubbles:true}));panel('theme').value='system';window.synchronousTheme.set('system')}));
  }
  function speak(text){
    const voices=speechSynthesis.getVoices().filter(v=>v.localService);
    const voice=voices.find(v=>v.voiceURI===get('voice'))||voices.find(v=>v.lang.startsWith(navigator.language.split('-')[0]))||voices[0];
    if(!voice){notify('No device voice available.');return}
    speechSynthesis.cancel();
    const utterance=new SpeechSynthesisUtterance(text);
    utterance.voice=voice;utterance.lang=voice.lang;utterance.rate=parseFloat(get('speed'))||1;
    speechSynthesis.speak(utterance);
  }
  function track(name){
    const counts=get('pluginViews')||{};
    save('pluginViews',{...counts,[name]:(counts[name]||0)+1});
  }
  let disposeProfileActivity;
  function clearProfileActivity(){
    disposeProfileActivity?.();
    disposeProfileActivity=undefined;
  }
  function profile(){
    clearProfileActivity();
    const host=panel('profile'),user=identity(),avatar=el('div',user.name.split(/\s+/).slice(0,2).map(s=>s[0]).join('').toUpperCase(),'pref-avatar');
    const summary=el('div','','profile-stats'),showcase=el('div','','profile-showcase'),activity=el('div','','activity-page profile-activity'),plugins=el('div','','profile-plugins'),insights=el('div');
    host.replaceChildren(avatar,el('h3',user.name),el('p',user.handle,'pref-sub'),button('Edit profile',()=>{go('account');$('pref-editor').open=true;panel('display-name').focus()}),summary,el('h4','Showcase'),showcase,activity,el('h4','Top plugins'),plugins,el('h4','Insights'),insights);
    const library=files.filter(f=>!f.trash && !isContainer(f) && !f.assistantChat);
    const featured=library.find(f=>f.id===get('featured'));
    const choose=()=>{
      const picker=el('select');picker.ariaLabel='Choose a workspace file';picker.add(new Option('Select a file',''));
      for(const file of library)picker.add(new Option(file.name,file.id));
      picker.onchange=()=>{if(picker.value){save('featured',picker.value);profile()}};
      showcase.replaceChildren(picker,button('Cancel',profile));
    };
    if(featured)showcase.append(button(featured.name,()=>{dialog.close();openWorkspaceFile(featured)}),button('Remove',()=>{save('featured',null);profile()}));
    else {
      const art=el('div','','profile-art');for(const name of ['sheet','doc','slide'])art.append(outlineIcon(name));
      showcase.append(art,el('span',library.length?'Feature a workspace file on this device.':'Create a workspace file to feature here.'));
      if(library.length)showcase.append(button('Add to profile',choose));
    }
    const counts=get('pluginViews')||{};
    for(const app of pluginApps.filter(a=>counts[a.name]).sort((a,b)=>counts[b.name]-counts[a.name]).slice(0,8)){
      const tile=button('',()=>{dialog.close();openPluginDetail(app)});tile.title=tile.ariaLabel=app.name+' · '+counts[app.name]+' opens';tile.append(pluginIcon(app));plugins.append(tile);
    }
    if(!plugins.children.length)plugins.append(el('span','Open a plugin to see it here.'));
    const folders=files.filter(file=>file.type==='Folder'&&!file.trash);
    const tasks=folders.flatMap(folder=>folder.tasks || []);
    const completed=tasks.filter(task=>task.status==='Done').length;
    const chats=files.filter(file=>file.assistantChat&&!file.trash);
    for(const [title,value] of [
      ['Tasks completed',completed],['Open tasks',tasks.length-completed],
      ['Plugins added',addedPlugins.size],['Plugins used',Object.values(counts).filter(count=>count>0).length],
      ['Saved chats',chats.length],['Workspace files',library.length],['Folders',folders.length]
    ])row(insights,title,'',el('span',settingsNumbers.format(value)));
    const dashboard=createActivityDashboard(summary);
    activity.append(dashboard.analytics);
    disposeProfileActivity=dashboard.dispose;
  }
  const categories={
    responses:['Upcoming events from Scout','While away, alert me when Scout schedules or changes an event starting within 15 minutes.'],
    calendar:['Calendar','Changes while away to events starting within 15 minutes.'],
    meetings:['Meetings','Changes while away to meetings starting within 15 minutes.'],
    messages:['Messages','New messages and mentions in Briq.'],
    reminders:['Automation reminders','Daily reminders and tasks scheduled for startup.'],
    sync:['Workspace sync','When changes cannot be synced.'],
    simulation:['Simulations','When a server simulation completes or fails, or a watched forecast exceeds its alert limit.']
  };
  function channel(id){
    if(id==='reminders' && get('reminders')===false)return 'Off';
    return get('alerts')?.[id] || (id==='reminders'||id==='sync'||id==='responses'||id==='messages'||id==='simulation'?'In app':'Off');
  }
  function setupNotifications(){
    if(window===top)window.scoutInbox=createScoutInbox(key+'.scoutHistory',()=>channel('responses'),notify,unreadActivityCount);
    const inbox=$('workspace-notifications');
    inbox.addEventListener('scroll',rememberVisibleNotifications,{passive:true});
    inbox.addEventListener('toggle',event=>{
      if(event.newState==='open')rememberVisibleNotifications();
    });
    inbox.addEventListener('beforetoggle',event=>{
      if(event.newState==='open'){
        viewedNotifications.clear();
        viewedScoutNotifications.clear();
      }else{
        rememberVisibleNotifications();
        const activityIds=new Set(viewedNotifications),scoutIds=new Set(viewedScoutNotifications);
        queueMicrotask(()=>markNotificationsRead(activityIds,scoutIds));
      }
    });
    $('notifications-read').onclick=()=>markNotificationsRead();
    $('notifications-clear').onclick=()=>{
      alerts.length=0;
      window.scoutInbox?.clear();
      refreshAlerts();
      $('notifications-close').focus({preventScroll:true});
    };
    const host=panel('notifications'),note=el('p','','pref-note');
    note.setAttribute('role','status');
    host.append(el('p','Choose which notifications you get and how you get them.','pref-sub'),el('h4','Briq notifications'));
    const supported='Notification' in window && window.isSecureContext && typeof Notification.requestPermission==='function';
    const choices=supported?['In app','Desktop','Both','Off']:['In app','Off'];
    for(const [id,[name,description]] of Object.entries(categories)){
      const select=selectBox(choices,channel(id),async value=>{
        note.textContent='';
        if(value==='Desktop'||value==='Both'){
          select.disabled=true;
          try{
            if(Notification.permission==='default')await Notification.requestPermission();
            if(Notification.permission!=='granted')throw Error();
          }catch{
            value='In app';
            note.textContent='Desktop notifications are blocked. Allow notifications in your browser to use them.';
          }finally{select.disabled=false}
        }
        select.value=value;
        save('alerts',{...get('alerts'),[id]:value});
        if(id==='responses')window.scoutInbox?.refresh();
        if(id==='reminders')save('reminders',value!=='Off');
      });
      if(!select.value)select.value='In app';
      row(host,name,description,select);
    }
    host.append(note,el('h4','Delivery'));
    toggle(host,'Notification badge','Show a dot on your profile and the unread count in the account menu.','bell');
    toggle(host,'Show banners','Display in-app alerts as they arrive.','banners');
    host.append(el('p',supported?'Desktop alerts use this browser while Briq is open. If unavailable, alerts appear in Briq.':'This browser supports in-app alerts only.','pref-note'));
    host.append(button('Send test notification',()=>notify('test','This is a test notification.',Object.keys(categories).some(id=>['Desktop','Both'].includes(channel(id)))?'Both':'In app')),
      button('SMS security alerts',()=>go('sms')));
    const sync=$('workspace-sync-error');
    if(sync && window===top){
      let previous='';
      new MutationObserver(()=>{
        const text=sync.hidden?'':sync.textContent.trim();
        if(text && text!==previous)notify('sync','Check your workspace sync status.');
        previous=text;
      }).observe(sync,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden'],characterData:true});
    }
  }
  const alerts=[],activity=new Map(),seenActivity=new Set();
  const acknowledgedKey=key+'.acknowledgedActivity';
  let acknowledged={};
  try{acknowledged=JSON.parse(sessionStorage.getItem(acknowledgedKey) || '{}') || {};}catch{}
  function saveAcknowledged(){
    try{sessionStorage.setItem(acknowledgedKey,JSON.stringify(acknowledged));}catch{}
  }
  const activitySourceKey=(type,source)=>JSON.stringify([type,source]);
  function acknowledgeActivity(type){
    const owner=activityOwner();
    if(owner)return owner.acknowledgeActivity(type);
    for(const [source,value] of activity.get(type) || []){
      if(type==='Messages' && source!==currentMessagesWorkspace())continue;
      acknowledged[activitySourceKey(type,source)]=value;
    }
    saveAcknowledged();
    updateIndicators();
  }
  function outstandingActivity(type,source,value){
    if(!value)return 0;
    const seen=acknowledged[activitySourceKey(type,source)];
    if(value.items && seen?.items){
      const items=new Set(seen.items);
      return value.items.filter(item=>!items.has(item)).length;
    }
    return Math.max(0,value.count-(seen?.count || 0));
  }
  const activityLabels={
    Mail:'Unread mail',Messages:'Unread conversations',Space:'New shared files',
    Calendar:'Invitations awaiting RSVP',Meetings:'Unread meeting notifications',
    Tasks:'Tasks due today or overdue',Scout:'Scout approvals pending'
  };
  const unreadActivityCount=()=>alerts.filter(alert=>!alert.seen && (!alert.deadline || upcomingBriqEvent(alert.target.recordId)===alert.deadline)).length;
  function updateIndicators(){
    for(const [type,label] of Object.entries(activityLabels)){
      const selector=type==='Scout'?'#assistant':'.preview-rail button[data-group="'+type+'"]';
      const sources=activity.get(type);
      const count=type==='Messages'?outstandingActivity(type,currentMessagesWorkspace(),sources?.get(currentMessagesWorkspace())):
        [...(sources || [])].reduce((sum,[source,value])=>sum+outstandingActivity(type,source,value),0);
      for(const icon of document.querySelectorAll(selector)){
        if(count){
          icon.setAttribute('data-activity-indicator','');
          icon.setAttribute('aria-description',label+': '+count);
        }else if(icon.hasAttribute('data-activity-indicator')){
          delete icon.dataset.activityIndicator;
          icon.removeAttribute('aria-description');
        }
      }
    }
  }
  function activityOwner(){
    try{return window!==top && window.parent.briqActivityBridge || null;}catch{return null;}
  }
  function setActivity(type,source,count,items){
    const owner=activityOwner();
    if(owner)return owner.setActivity(type,source,count,items);
    if(!Object.hasOwn(activityLabels,type))return;
    const sources=activity.get(type) || new Map();
    if(count>0)sources.set(source,{count,items});else sources.delete(source);
    activity.set(type,sources);
    const entry=activitySourceKey(type,source),seen=acknowledged[entry];
    if(seen){
      if(!count)delete acknowledged[entry];
      else if(items && seen.items){
        const current=new Set(items);
        seen.items=seen.items.filter(item=>current.has(item));
        seen.count=seen.items.length;
      }else seen.count=Math.min(seen.count,count);
      saveAcknowledged();
    }
    updateIndicators();
  }
  function refreshAlerts(){
    const meetings=alerts.filter(alert=>!alert.seen && alert.target?.type==='Meetings' &&
      (!alert.deadline || upcomingBriqEvent(alert.target.recordId)===alert.deadline));
    setActivity('Meetings','bell',meetings.length,meetings.map(alert=>alert.id));
    if(window.scoutInbox)window.scoutInbox.refresh();
    else if($('workspace-notifications')?.matches(':popover-open'))renderAlerts();
  }
  // Server discovery can replay a day's worth of jobs when the results cache
  // overflows. Keep receipts separate from that cache and from the visible bell.
  function claimSimulationNotice(id){
    const storageKey=key+'.simulationReceipts';
    const now=Date.now();
    const stores=[];
    for(const area of ['localStorage','sessionStorage']){
      try{
        const storage=window[area];
        let receipts;
        try{receipts=JSON.parse(storage.getItem(storageKey));}catch{}
        if(!receipts || typeof receipts!=='object' || Array.isArray(receipts))receipts={};
        for(const [job,at] of Object.entries(receipts)){
          if(!Number.isFinite(at) || now-at>=86400000)delete receipts[job];
        }
        if(Object.hasOwn(receipts,id))return false;
        receipts[id]=now;
        stores.push({storage,receipts});
      }catch{/* Storage access may be disabled. */}
    }
    for(const {storage,receipts} of stores){
      try{
        storage.setItem(storageKey,JSON.stringify(receipts));
        return true;
      }catch{/* A full workspace can still use per-tab session storage. */}
    }
    return true; // The in-memory guard still applies when storage is disabled.
  }
  function activityNotice(id,name,text,target,open){
    const owner=activityOwner();
    if(owner)return owner.activityNotice(id,name,text,target,open);
    const category={Messages:'messages',Calendar:'calendar',Meetings:'meetings',Task:'reminders',Simulation:'simulation'}[target.type];
    if(seenActivity.has(id) || category && channel(category)==='Off')return;
    seenActivity.add(id);
    if(seenActivity.size>500)seenActivity.delete(seenActivity.values().next().value);
    if(category==='simulation' && id.startsWith('simulation:')){
      const claim=()=>claimSimulationNotice(id);
      const deliver=claimed=>{
        if(claimed)publishActivity(id,name,text,target,open,category);
      };
      // Serialize simultaneous discoveries from separate tabs of the same account.
      if(window.navigator?.locks)return navigator.locks.request(key+'.simulationReceipts',claim).catch(claim).then(deliver);
      return deliver(claim());
    }
    publishActivity(id,name,text,target,open,category);
  }
  function publishActivity(id,name,text,target,open,category){
    const alert={id,name,text,at:Date.now(),target,open,seen:false};
    alerts.unshift(alert);
    if(alerts.length>100)alerts.pop();
    refreshAlerts();
    if(category==='messages'||category==='simulation')notify(category,text,channel(category),()=>{
      alert.seen=true;
      if(open)open();else openAlert(target);
      refreshAlerts();
    });
  }
  function dismissActivityNotice(id){
    const owner=activityOwner();
    if(owner)return owner.dismissActivityNotice(id);
    const index=alerts.findIndex(alert=>alert.id===id);
    if(index<0)return;
    alerts.splice(index,1);
    refreshAlerts();
  }
  const messageSnapshots=new Map();
  function updateMessageActivity(workspace,rooms){
    const owner=activityOwner();
    if(owner)return owner.updateMessageActivity(workspace,rooms);
    let muted={};
    try{muted=JSON.parse(workspaceStorage.getItem(messageBookmarksKey) || '{}');}catch{}
    const unread=rooms.filter(room=>room.kind!=='board' && room.unread && !muted[room.id]?.muted);
    setActivity('Messages',workspace,unread.length,unread.map(room=>room.id+':'+(room.updated || room.attentionId || room.unread)));
    const previous=messageSnapshots.get(workspace);
    for(const room of unread){
      if(!previous || !room.attentionId || previous.get(room.id)===room.attentionId)continue;
      const direct=['direct','dm','group'].includes(room.kind);
      activityNotice('message:'+workspace+':'+room.attentionId,room.name || 'Messages',direct?'New message':'New reply or mention',
        {type:'Messages',roomId:room.id,messageId:room.attentionId,workspace});
    }
    messageSnapshots.set(workspace,new Map(unread.map(room=>[room.id,room.attentionId])));
  }
  let lastAssignedTasks;
  function updateTaskActivity(){
    if(window!==top)return;
    const person=identity();
    const names=new Set([person.name,person.email,person.handle,person.handle.slice(1)].filter(Boolean).map(name=>name.toLowerCase()));
    const today=localDayKey(new Date());
    let projects;
    try{projects=JSON.parse(workspaceStorage.getItem('synchronous.files') || '[]');}catch{projects=[];}
    const assigned=folderRecords(Array.isArray(projects)?projects:[])
      .filter(project=>project.type==='Folder' && !project.trash)
      .flatMap(project=>(project.tasks || []).filter(task=>
        !task.trash && !task.archived && task.status!=='Done' &&
        names.has(task.assignee?.trim().toLowerCase())).map(task=>({project,task})));
    const pending=assigned.filter(({task})=>typeof task.due==='string' && /^\d{4}-\d{2}-\d{2}$/.test(task.due) &&
      task.due<=today && localDayKey(calendarDate(task.due))===task.due);
    setActivity('Tasks','assigned',pending.length,pending.map(({project,task})=>project.id+':'+task.id+':'+task.due));
    const now=new Map(assigned.map(({task})=>[task.id,task.due===today?today:null]));
    if(lastAssignedTasks)for(const {project,task} of assigned){
      const target={type:'Task',fileId:project.id,taskId:task.id,label:task.title};
      if(!lastAssignedTasks.has(task.id))activityNotice('assigned:'+task.id,'Task assigned',task.title,target);
      else if(task.due===today && lastAssignedTasks.get(task.id)!==today)
        activityNotice('due:'+task.id+':'+today,'Task due today',task.title,target);
    }
    lastAssignedTasks=now;
  }
  let activitySync=false;
  async function syncMessagesActivity(){
    if(window!==top || document.hidden || activitySync || !workspaceHasProviderAPI ||
       !(window.briqIdentity || window.betaAccount))return;
    activitySync=true;
    const workspace=currentMessagesWorkspace();
    try{
      const inbox=await collabRequest('inbox',{workspace});
      if(workspace===currentMessagesWorkspace() && Array.isArray(inbox.rooms)){
        acknowledgeInbox(workspace,inbox.rooms);
        updateMessageActivity(workspace,inbox.rooms);
      }
    }catch(error){if(error.status===401)setActivity('Messages',workspace,0);}
    finally{activitySync=false;}
  }
  if(window===top){
    window.addEventListener('load',()=>{
      updateTaskActivity();
      void syncMessagesActivity();
      setInterval(()=>{if(!document.hidden)updateTaskActivity();void syncMessagesActivity();},60000);
    });
    window.addEventListener('focus',()=>{updateTaskActivity();void syncMessagesActivity();});
    window.addEventListener('briq-organization-changed',()=>{updateIndicators();void syncMessagesActivity();});
    window.addEventListener('storage',event=>{
      if(event.key==='synchronous.files' || event.key===null)updateTaskActivity();
    });
  }
  window.briqActivityBridge={setActivity,acknowledgeActivity,activityNotice,dismissActivityNotice,updateMessageActivity};
  document.addEventListener('DOMContentLoaded',updateIndicators);

  function openAlert(target){
    const popover=$('workspace-notifications');
    if(popover.matches(':popover-open'))popover.hidePopover();
    if(!window.showNotificationTarget(target)){
      // An event may have been removed since its alert was delivered.
      window.showNotificationTarget({type:target.type});
    }
  }
  const viewedNotifications=new Set(),viewedScoutNotifications=new Set();
  function rememberVisibleNotifications(){
    const popover=$('workspace-notifications');
    if(!popover.matches(':popover-open'))return;
    const bounds=popover.getBoundingClientRect();
    for(const entry of popover.querySelectorAll('.scout-notice[aria-description="Unread"]')){
      const row=entry.getBoundingClientRect();
      if(row.bottom>bounds.top && row.top<bounds.bottom){
        if(entry.dataset.scoutReceipt)viewedScoutNotifications.add(entry.dataset.scoutReceipt);
        else if(entry.dataset.activityReceipt)viewedNotifications.add(entry.dataset.activityReceipt);
      }
    }
  }
  function markNotificationsRead(activityIds,scoutIds){
    for(const alert of alerts)if(!activityIds || activityIds.has(alert.id))alert.seen=true;
    if(!scoutIds || scoutIds.size)window.scoutInbox?.markRead(scoutIds);
    refreshAlerts();
  }
  function renderAlerts(){
    const popover=$('workspace-notifications');
    rememberVisibleNotifications();
    document.querySelector('.scout-toast-link')?.closest('.pref-toast')?.remove();
    popover.querySelector('.pref-history')?.remove();
    const empty=popover.querySelector('p');
    const history=el('div','','pref-history');
    window.scoutInbox?.render(history);
    for(const alert of alerts){
      const {name,text,at,target,deadline,open}=alert;
      if(deadline && upcomingBriqEvent(target.recordId)!==deadline)continue;
      const entry=noticeButton({state:'activity',title:name,detail:text,at,type:target.type,unread:!alert.seen,
        hint:'Open '+(target.label || target.type),open:()=>{
          alert.seen=true;
          if(open){popover.hidePopover();open();}
          else openAlert(target);
          refreshAlerts();
        }});
      entry.dataset.activityReceipt=alert.id;
      history.append(entry);
    }
    const hasHistory=history.childElementCount>0;
    const footer=$('notifications-actions');
    footer.hidden=!hasHistory;
    $('notifications-read').disabled=!(unreadActivityCount() || window.scoutInbox?.unreadCount());
    empty.hidden=hasHistory && !homeNotificationText();
    if(hasHistory){footer.before(history);rememberVisibleNotifications();}
    else if(!homeNotificationText())empty.replaceChildren(emptyPanel('bell','No notifications yet','You’ll see updates and mentions here.'));
  }
  function notify(id,text,delivery=channel(id),destination){
    if(delivery==='Off')return;
    if(window!==top){
      try{
        if(window.parent.briqPreferencesBridge){
          window.parent.briqPreferencesBridge(id,text,delivery,destination);return;
        }
      }catch{/* Cross-origin frames show their own local alerts. */}
    }
    const name=categories[id]?.[0]||'Briq';
    const openReceipt=typeof destination==='function'?destination:null;
    // Scout notifications must come through the inbox's away and event checks.
    if((!Object.hasOwn(categories,id) && id!=='test') || (id==='responses' && !openReceipt))return;
    const away=document.hidden || !document.hasFocus();
    let deadline;
    if(id==='calendar' || id==='meetings'){
      deadline=upcomingBriqEvent(destination?.recordId);
      if(!away || !deadline)return;
      text=(destination.label || name)+' starts within 15 minutes.';
    }
    const target=destination || {type:({sync:'Sync',reminders:'Reminder',meetings:'Meetings',calendar:'Calendar'})[id] || 'Settings'};
    const open=openReceipt || (()=>openAlert(target));
    if(delivery!=='In app' && window.Notification?.permission==='granted'){
      try{
        const alert=new Notification('Briq · '+name,{body:text});
        alert.onclick=()=>{window.focus();alert.close();open()};
        if(delivery==='Desktop'){
          alert.onerror=()=>notify(id,text,'In app',destination);
          return;
        }
      }catch{/* Mobile browsers can require a service worker. */}
    }
    if(!openReceipt && (away || id==='test')){
      if(deadline){
        const old=alerts.findIndex(alert=>alert.target.recordId===target.recordId);
        if(old>=0)alerts.splice(old,1);
      }
      alerts.unshift({id:crypto.randomUUID(),name,text,at:Date.now(),target,deadline,seen:false});
      if(alerts.length>100)alerts.pop();
      refreshAlerts();
    }
    if(get('banners')===false && id!=='test')return;
    document.querySelector('.pref-toast')?.remove();
    if(openReceipt && document.hidden)return;
    const clickable=openReceipt || destination || id==='reminders' || id==='sync';
    const toast=el('div',clickable?'':text,'pref-toast');toast.setAttribute('role','status');
    if(clickable)toast.append(button(text,()=>{toast.remove();open()},'scout-toast-link'));
    const close=button('×',()=>toast.remove(),'pref-toast-close');close.ariaLabel='Dismiss notification';
    toast.append(close);$('workspace-alert-stack').append(toast);
    setTimeout(()=>toast.remove(),4000);
  }
  function runRules(trigger){
    const now=new Date(),today=localDayKey(now);
    if(trigger==='daily' && document.hidden)return;
    for(const rule of get('rules')||[]){
      if(!rule.enabled || rule.trigger!==trigger)continue;
      if(trigger==='daily'){
        if(rule.last===today || rule.time>calendarTime(now,false).slice(11))continue;
        rule.last=today;save('rules',get('rules'));
      }
      notify('reminders',rule.message);
    }
  }
  function saveRule(rule,message,trigger,time){
    if(!message || (trigger==='daily' && !time))throw Error('Enter a reminder and choose when to show it.');
    const rules=read().rules || [];
    if(rule && !rules.some(r=>r.id===rule.id))throw Error('This reminder has been removed.');
    const now=new Date();
    const next={id:rule?.id || crypto.randomUUID(),message,time,trigger,enabled:rule?.enabled??true,
      last:time>calendarTime(now,false).slice(11)?'':localDayKey(now)};
    save('rules',rule?rules.map(r=>r.id===rule.id?next:r):[...rules,next]);
  }
  function changeRule(id,remove=false){
    const rules=read().rules || [];
    save('rules',remove?rules.filter(r=>r.id!==id):rules.map(r=>r.id===id?{...r,enabled:!r.enabled}:r));
  }
  function rulesPage(id){
    const host=panel(id),rules=get('rules')||[];
    host.replaceChildren(el('h3',id==='automations'?'Automations':'Triggers'),el('p','In-app reminders run on this device while Briq is open.','pref-sub'));
    if(get('reminders')===false)host.append(button('Enable reminders in Notifications',()=>go('notifications')));
    function edit(rule){
      const form=el('form','','settings-credentials');
      const text=field('Reminder','input',rule?.message||'',form);text.required=true;text.maxLength=140;
      const when=selectBox(['Daily','When Briq opens'],rule?.trigger==='startup'?'When Briq opens':'Daily',()=>time.parentElement.hidden=when.value!=='Daily');
      row(form,'Trigger','',when);
      const time=field('Local time','input','',form);time.type='time';time.value=rule?.time||'09:00';time.parentElement.hidden=when.value!=='Daily';
      form.append(el('button','Save reminder'),button('Cancel',()=>rulesPage(id)));
      form.onsubmit=e=>{
        e.preventDefault();if(!text.value.trim()||(!time.value && when.value==='Daily'))return;
        try{saveRule(rule,text.value.trim(),when.value==='Daily'?'daily':'startup',time.value);}
        catch(error){workspaceAlert(error.message);return;}
        rulesPage(id);
      };
      host.replaceChildren(el('h3',rule?'Edit reminder':'New reminder'),form);
    }
    host.append(button('New reminder',()=>edit()));
    if(id==='automations')host.append(button('Build workflow',()=>{dialog.close();projectWorkflowDialog()}));
    for(const trigger of ['daily','startup']){
      const list=rules.filter(r=>r.trigger===trigger);
      if(id==='triggers'||list.length)host.append(el('h4',trigger==='daily'?'Daily':'When Briq opens'));
      if(id==='triggers'&&!list.length)host.append(el('p','No reminders assigned.','settings-hint'));
      for(const r of list){
        const controls=el('div','','rule-buttons');
        controls.append(button(r.enabled?'Pause':'Resume',()=>{changeRule(r.id);rulesPage(id)}),button('Edit',()=>edit(r)),button('Remove',()=>{changeRule(r.id,true);rulesPage(id)}));
        row(host,r.message,r.trigger==='daily'?r.time:'On startup',controls);
      }
    }
  }
  return {setup,select,open,get,track,speak,notify,renderAlerts,saveRule,changeRule,setActivity,acknowledgeActivity,updateIndicators,activityNotice,dismissActivityNotice,updateMessageActivity,updateTaskActivity};
})();

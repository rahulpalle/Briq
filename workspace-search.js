const workspaceQueryTypes = new Map();
for (const [kind, aliases] of Object.entries({
  Doc:'doc docs document documents', PDF:'pdf pdfs', Folder:'folder folders', Sheet:'sheet sheets spreadsheet spreadsheets',
  Drawing:'drawing drawings canvas canvases', Snippet:'snippet snippets', Note:'note notes', Database:'database databases',
  Form:'form forms', Chart:'chart charts', Slide:'slide slides presentation presentations', Chat:'chat chats', Space:'space spaces',
  task:'task tasks', email:'email emails mail', calendar:'event events calendar calendars meeting meetings',
  message:'message messages dm dms', channel:'channel channels'
})) for (const alias of aliases.split(' ')) workspaceQueryTypes.set(alias,kind);

function parseWorkspaceQuery(raw) {
  const filters = [], words = [], literals = [];
  const statusNames = {todo:'to do',to_do:'to do',not_started:'to do',in_progress:'in progress',done:'done',completed:'done',open:'open'};
  const tokens=raw.match(/(?:[^"\s]|"[^"]*"?)+/g) || [];
  let join=false, invalidFilter=false, providerSyntax=false;
  for (let i=0;i<tokens.length;i++) {
    const token=tokens[i];
    if (/^or$/i.test(token) && i>0 && i+1<tokens.length) {join=true;continue;}
    const match=token.match(/^(-?)(type|status|priority|tag|assignee):(.+)$/i);
    const name=match?.[2].toLowerCase();
    let value=match?.[3].replace(/^"|"$/g,'').toLowerCase();
    if (name==='status' && ['in progress','to do'].includes(value+' '+tokens[i+1]?.toLowerCase())) value+=' '+tokens[++i].toLowerCase();
    if(name==='type') value=workspaceQueryTypes.get(value);
    if(name==='status') {const key=value.replace(/[ -]/g,'_');value=Object.hasOwn(statusNames,key)?statusNames[key]:null;}
    if(name==='priority' && !['low','medium','high','urgent'].includes(value)) value=null;
    if(match && value && (!match[1] || name==='assignee')){
      const negated=!!match[1];
      const prior=filters.at(-1);
      const group=(['type','priority','status'].includes(name)?filters.find(f=>f.name===name):join && prior?.name===name && prior.negated===negated?prior:null);
      if(group) group.values.push(value);else filters.push({name,values:[value],negated});
    }else{
      if(match || /^(?:type|status|priority|tag|assignee):$/i.test(token)) invalidFilter=true;
      if (/^-?(?:author|from|to|cc|bcc|subject|in|inbox|is|has|after|before|newer_than|older_than|label):/i.test(token)) providerSyntax=true;
      const negative=token.startsWith('-') && token.length>1 && !match;
      const text=(negative?token.slice(1):token).replace(/^"|"$/g,'').toLowerCase();
      if(text) {words.push({text,negative});literals.push(token);}
    }
    join=false;
  }
  const types=filters.find(f=>f.name==='type')?.values;
  const scope=(kind)=>!types || types.includes(kind);
  function matches(metadata,fields) {
    const matchWord=typeof fields==='function'?fields:term=>fields.some(text=>typeof text==='string'&&text.toLowerCase().includes(term));
    for(const filter of filters){
      const {name,values}=filter;
      if(name==='type') {if(!scope(metadata.kind))return false;continue;}
      if(name==='tag'){if(!values.some(v=>metadata.tags?.some(tag=>tag.toLowerCase()===v)))return false;continue;}
      if(metadata.kind!=='task')return false;
      if(name==='status' && !values.some(v=>v==='open'?metadata.status!=='done':metadata.status===v))return false;
      if(name==='priority' && !values.includes(metadata.priority))return false;
      if(name==='assignee') {
        const assignee=metadata.assignee || '';
        const found=values.some(v=>{
          if(v==='me') return !!metadata.myNames?.includes(assignee);
          if(v.includes('@')) return v===assignee;
          return v.split(/\s+/).every(part=>assignee.split(/[\s@._+-]+/).some(word=>word.startsWith(part)));
        });
        if(found===filter.negated)return false;
      }
    }
    return words.every(({text,negative})=>Boolean(matchWord(text))!==negative);
  }
  const typeOnly=filters.every(f=>f.name==='type');
  return {filters,words,matches,scope,typeOnly,invalidFilter,providerSyntax,term:literals.join(' '),raw};
}

function searchPluginIcon(app){
  const icon=pluginIcon(app);
  if(Object.hasOwn(searchLogoOverrides,app.name))icon.firstElementChild.src=searchLogoOverrides[app.name];
  if(darkSearchMarks.has(app.name))icon.classList.add('dark-mark');
  if(lightSearchMarks.has(app.name))icon.classList.add('light-mark');
  return icon;
}

function pickerSearchControls(input,onSubmit){
  const Recognition=window.SpeechRecognition || window.webkitSpeechRecognition;
  let listening=null;
  const mic=button('',()=>{
    if(listening){listening.stop();return;}
    const session=new Recognition();
    listening=session;
    session.lang=briqPreferences.get('dictation') || document.documentElement.lang || 'en';
    session.onresult=event=>{
      if(listening!==session)return;
      input.value=[input.value.trim(),event.results[0][0].transcript].filter(Boolean).join(' ');
      input.dispatchEvent(new Event('input'));
      input.focus();
    };
    session.onend=()=>{
      if(listening===session)listening=null;
      if(!listening)mic.setAttribute('aria-pressed','false');
    };
    session.onerror=event=>{mic.title='Dictation failed: '+event.error};
    try{session.start();mic.setAttribute('aria-pressed','true')}
    catch{session.onend();mic.title='Microphone unavailable'}
  },'icon-button search-tab-control');
  mic.disabled=!Recognition;
  mic.ariaLabel='Dictate search';
  mic.title=Recognition?'Dictate search':'Dictation unavailable in this browser';
  mic.setAttribute('aria-pressed','false');
  mic.append(outlineIcon('microphone'));
  const submit=button('',onSubmit,'icon-button search-tab-control');
  submit.title=submit.ariaLabel='Submit search';
  submit.append(outlineIcon('send'));
  function stopDictation(){
    if(!listening)return;
    const session=listening;
    listening=null;
    mic.setAttribute('aria-pressed','false');
    session.abort();
  }
  return {mic,submit,stopDictation};
}

function initializeWorkspaceSearch() {
  const dialog = $('search-box');
  const input = $('search');
  const list = $('search-results');
  const trigger = $('search-toggle');
  const sort = $('search-sort');
  const extraCategories=['Contacts','Tasks','Skills','Code','Simulations','Organizations','Bots'];
  const sources=['Web','Space','Plugins','Mail','Messages','Calendar','Meetings','Pages',...extraCategories];
  const categories=element('div','','search-categories');
  categories.setAttribute('role','group');
  categories.ariaLabel='Search categories';
  const icons={All:'find',Space:'folder',Mail:'mail',Messages:'message',Calendar:'calendar',Meetings:'video',Contacts:'profile',Tasks:'form',Skills:'skill',Code:'code',Simulations:'simulation',Organizations:'building',Bots:'agents',Plugins:'plug'};
  let category='All';
  for(const name of ['All','Web','Space','Mail','Messages','Contacts','Calendar','Meetings','Tasks','Skills','Code','Simulations','Organizations','Bots','Plugins']){
    const choice=button(name,()=>{
      category=name;
      if(tabHost)workspaceNavigation.changed();
      list.scrollTop=0;
      if(!tabHost)queryConnected();else draw();
    });
    choice.title=choice.ariaLabel=name;
    choice.replaceChildren(element('span',name));
    if(icons[name])choice.prepend(outlineIcon(icons[name]));
    categories.append(choice);
  }
  const field=dialog.querySelector('.workspace-search-field');
  field.before(element('div','Briq','browser-brand'));
  const launcher=element('div','','browser-launcher');
  field.after(launcher);
  function closeMenus(){
    for(const menu of launcher.querySelectorAll('details[open]'))menu.open=false;
  }
  function shortcutRow(label,choices,makeTile){
    const section=element('section','','browser-row');
    const menu=element('details');
    const summary=element('summary');
    summary.ariaLabel='More '+label.toLowerCase()+' options';
    summary.append(outlineIcon('more'));
    const options=element('div','','browser-options');
    menu.append(summary,options);
    const key='briq.browser.shortcuts.'+label;
    const defaults=choices.slice(0,5);
    function selection(){
      try{
        const saved=JSON.parse(workspaceStorage.getItem(key));
        if(Array.isArray(saved) && saved.length===5 && new Set(saved).size===5 &&
           saved.every(name=>choices.includes(name)))return saved;
      }catch{}
      return defaults;
    }
    function refresh(){
      const current=selection();
      grid.replaceChildren(...current.map(makeTile));
      const fields=current.map((name,index)=>{
        const field=element('label');
        field.append(element('span',String(index+1)));
        const select=element('select');
        select.ariaLabel=label+' shortcut '+(index+1);
        for(const choice of choices)select.add(new Option(choice,choice,false,choice===name));
        select.onchange=()=>{
          const next=selection().slice();
          const swap=next.indexOf(select.value);
          if(swap>=0)next[swap]=next[index];
          next[index]=select.value;
          workspaceStorage.setItem(key,JSON.stringify(next));
          refresh();
          options.querySelectorAll('select')[index].focus();
        };
        field.append(select);
        return field;
      });
      const reset=button('Restore defaults',()=>{
        workspaceStorage.removeItem(key);
        refresh();
        summary.focus();
      });
      options.replaceChildren(element('strong','Edit '+label+' shortcuts'),...fields,reset);
    }
    menu.addEventListener('toggle',()=>{if(menu.open)refresh();});
    const grid=element('div','','browser-tiles');
    grid.setAttribute('role','group');
    grid.ariaLabel=label==='Create'?'Create new':'Search';
    section.append(element('h3',label),menu,grid);
    launcher.append(section);
    refresh();
    return grid;
  }
  document.addEventListener('pointerdown',event=>{
    for(const menu of launcher.querySelectorAll('details[open]'))
      if(!menu.contains(event.target))menu.open=false;
  });
  function siteShortcut(name){
    const app=pluginApps.find(item=>item.name===name);
    if(!app)return null;
    const tile=button(name,()=>{
      closeMenus();
      window.open(app.url,'_blank','noopener,noreferrer');
    });
    tile.prepend(searchPluginIcon(app));
    return tile;
  }
  shortcutRow('Search',['Gmail','Google Drive','Notion','Slack','GitHub','Google Docs','Google Sheets','Google Slides',
    'Figma','Zoom','Google Calendar','Dropbox','Microsoft Teams','Trello','Asana'].filter(name=>pluginApps.some(app=>app.name===name)),siteShortcut);
  const createTypes={Chat:'Chat',Docs:'Doc',Slides:'Slide',Sheets:'Sheet',Meetings:'Page',Notes:'Note',Charts:'Chart',Forms:'Form',Drawings:'Drawing'};
  const shortcuts=shortcutRow('Create',Object.keys(createTypes),label=>{
    const type=createTypes[label];
    const shortcut=button(label,()=>{
      close();
      if(type!=='Chat' && type!=='Page')openWorkspaceFile(create(type),true,{blank:true});
      else if(label==='Chat')openScoutHome();
      else {
        navigate('Meetings');
        $('local-workspace').querySelector('.call-hub')?.navigation?.start();
      }
    });
    shortcut.prepend(type==='Note' ? workspaceAppIcon('note') : workspaceTabIcon(type,type==='Page'?'video':types[type][0]));
    return shortcut;
  });
  shortcuts.classList.add('search-create-shortcuts');

  const sidebar=element('div','','search-sidebar');
  sidebar.id='search-sidebar';
  const heading=element('div','','creation-sidebar-head');
  const collapse=button('',()=>setSidebar(dialog.classList.contains('compact-sidebar')));
  collapse.append(outlineIcon('sidebar'));
  collapse.setAttribute('aria-controls',sidebar.id);
  function setSidebar(visible){
    dialog.classList.toggle('compact-sidebar',!visible);
    collapse.title=collapse.ariaLabel=visible?'Collapse sidebar':'Show sidebar';
    collapse.setAttribute('aria-expanded',String(visible));
    if(dialog.open)categories.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'});
    if(dialog.open)collapse.focus({preventScroll:true});
  }
  heading.append(element('h2','Search'),collapse);
  sidebar.append(heading,categories);
  sort.parentElement.before(sidebar);
  sort.append(outlineIcon('sort'));
  let returnFocus,returnToken,pendingSelection;
  const visits=new Map();
  let oldestFirst = false, timer, request;
  let connectedResults=[], searchNote='', parsed=parseWorkspaceQuery('');
  const scope=element('small','','search-coverage');
  list.before(scope);

  function queryConnected() {
    clearTimeout(timer);
    request?.abort();
    connectedResults=[];
    if(tabHost && input.value.trim() && !dialog.classList.contains('submitted-search')){
      list.replaceChildren();
      scope.hidden=true;
      return;
    }
    parsed=parseWorkspaceQuery(input.value.trim());
    const filtered=parsed.filters.length>0;
    const term=filtered?parsed.term:parsed.raw;
    const searchMail=parsed.typeOnly && parsed.scope('email');
    const searchMessages=parsed.typeOnly && (parsed.scope('message') || parsed.scope('channel'));
    const usesConnected=!extraCategories.includes(category) && !parsed.invalidFilter && (searchMail||searchMessages) && term.length>=2;
    const limits=filtered && !usesConnected && (searchMail||searchMessages)
      ? 'Showing saved items. Add two or more search characters to include connected sources.'
      : '';
    searchNote=parsed.invalidFilter ? 'Unrecognized filter searched as local text.' : usesConnected ? 'Checking connected sources…' : limits;
    draw();
    if(category==='Contacts' && !window.betaAccount && (workspaceHasServer || workspaceStaticPreview)){
      const controller=new AbortController();
      request=controller;
      const {signal}=controller;
      timer=setTimeout(async()=>{
        try{
          const session=await collabRequest('session',{},null,signal);
          if(signal.aborted || !session.user || !dialog.open)return;
          const key='briq.messageContacts.'+JSON.stringify([session.workspace || currentMessagesWorkspace(),session.user]);
          const contacts=JSON.parse(workspaceStorage.getItem(key)||'[]');
          connectedResults=contacts.filter(c=>parsed.matches({kind:'contact'},[c.name,c.email,c.id]))
            .map(c=>({key:'contact:'+c.id,name:c.name||c.email||c.id,type:'Contact',glyph:'profile',section:'Contacts',
              open:()=>openMessageSearchResult({contactId:c.id})}));
          draw();
        }catch{if(!signal.aborted){searchNote='Message contacts unavailable.';draw();}}
      },150);
    }
    if (!usesConnected) return;
    if (term.length>160) {searchNote='Connected search supports up to 160 characters.';draw();return;}
    const controller=new AbortController(), signal=controller.signal;
    request=controller;
    timer=setTimeout(async()=>{
      const notes=parsed.providerSyntax?['Connected mail uses its provider’s search syntax.']:[], rows=[];
      const accounts=searchMail?await getMailAccounts():[];
      if (signal.aborted) return;
      const connected=accounts.filter(account=>account.connected);
      if (accounts.some(account=>account.error)) notes.push('Mail account status unavailable.');
      await Promise.allSettled([
        ...connected.map(async account=>{
          try {
            const params=new URLSearchParams({folder:'all',q:term});
            if(account.connectionId) params.set('connection', account.connectionId);
            const page=await accountRequest(account.provider,'list?'+params,null,signal);
            for(const item of page.items) rows.push({key:(account.connectionId || account.provider)+':'+item.id,name:item.subject || 'No subject',type:'Mail',
              glyph:'mail',time:Date.parse(item.date)||0,open:()=>openMailFolder('inbox',account.provider,{id:item.id,provider:account.provider,connectionId:account.connectionId},account.connectionId || null)});
            if(page.next)notes.push('More matches are available in Mail.');
          } catch {if(!signal.aborted)notes.push(cloudApps[account.provider]+' search unavailable.');}
        }),
        (async()=>{
          try {
            if(!searchMessages) return;
            if(window.betaAccount) {
              if(!parsed.scope('message'))return;
              const response=await betaRequest('/beta/messages?'+new URLSearchParams({q:term}),{signal});
              const result=await response.json();
              for(const item of result.matches)rows.push({name:item.message,type:'Message · '+item.email,glyph:'message',time:item.sent,
                open:()=>openMessageSearchResult({id:item.email,target:item})});
              if(result.more)notes.push('Showing the first 50 matching messages.');
            } else if(workspaceStaticPreview || (workspaceHasServer && !window.betaAccount)) {
              const session=await ensureLocalMessagesSession((action,query,data)=>collabRequest(action,query,data,signal));
              if(!session.user)return;
              const result=await collabRequest('search',{q:term},null,signal);
              for(const item of result.matches || [])
                rows.push({name:item.message,type:'Message · '+item.name,glyph:'message',time:item.sent,open:()=>openMessageSearchResult({id:item.room,room:{id:item.room,name:item.name}})});
              if(result.more)notes.push('Showing the first 50 matching messages.');
            }
          } catch {if(!signal.aborted)notes.push('Online message search unavailable.');}
        })()
      ]);
      if(signal.aborted || !dialog.open)return;
      connectedResults=rows;
      searchNote=[...new Set(notes)].join(' ');
      draw();
    },300);
  }

  const historyKey='briq.browser.recentQueries';
  const recentQueryLimit=5;
  function recentQueries(){
    try{
      const saved=JSON.parse(workspaceStorage.getItem(historyKey));
      return Array.isArray(saved)?saved.filter(text=>typeof text==='string' && text.trim()).slice(0,recentQueryLimit):[];
    }catch{return [];}
  }
  function rememberQuery(value){
    const others=recentQueries().filter(text=>text.toLowerCase()!==value.toLowerCase());
    workspaceStorage.setItem(historyKey,JSON.stringify([value,...others].slice(0,recentQueryLimit)));
  }
  const expandedSections=new Set();
  function draw() {
    const query = input.value.trim().toLowerCase();
    if(tabHost && !query){
      scope.hidden=true;
      if(!dialog.classList.contains('submitted-search')){list.replaceChildren();return;}
      list.replaceChildren(...recentQueries().map(text=>{
        const row=element('li');
        const action=button('',()=>{
          input.value=text;
          submitSearch();
        },'workspace-search-result browser-recent-query');
        action.append(outlineIcon('recent'),element('span',text));
        row.append(action);
        return row;
      }));
      return;
    }
    const results = [];
    const available = files.filter(file => !file.trash);
    if (window.betaAccount) {
      for (const kind of Object.keys(officeDefaults)) available.push(...betaLibraryFiles(kind));
    }
    for (const file of available) {
      if(extraCategories.includes(category) && !(category==='Code' && file.type==='Snippet'))continue;
      if (query && !parsed.matches({kind:file.type,tags:[...(file.tags||[]),...(file.note?.labels||[])]},text=>file.sharedDocument?file.name.toLowerCase().includes(text):fileMatchesQuery(file,text))) continue;
      results.push({
        file, name:file.name, type:file.type,section:category==='Code'?category:null,
        glyph:types[file.type][0], time:libraryFileTime(file),
        open:() => file.sharedDocument ? betaOpenShared(file) : openWorkspaceFile(file)
      });
    }
    if (category==='Tasks' || (query && !extraCategories.includes(category))) {
      const profileName=$('sidebar-profile-name')?.textContent.trim().toLowerCase();
      const myNames=[window.betaAccount?.email,window.betaAccount?.user?.email,profileName].filter(n=>typeof n==='string' && n && !['guest','user'].includes(n)).map(n=>n.toLowerCase());
      for(const project of available.filter(f=>f.type==='Folder'))for(const task of project.tasks||[]){
        if(parsed.matches({kind:'task',status:(task.status||'To do').toLowerCase(),priority:task.priority?.toLowerCase(),assignee:task.assignee?.toLowerCase(),myNames},[task.title,task.assignee,task.description,project.name]))
          results.push({name:task.title,excerpt:task.description,type:'Task · '+project.name,glyph:'form',time:project.updated,open:()=>projectTaskDialog(project,task)});
      }
    }
    if(query && !extraCategories.includes(category)){
      for (const item of JSON.parse(workspaceStorage.getItem(messageDraftsKey) || '[]')) {
        if (parsed.matches({kind:'message'},[item.email,item.message]))
          results.push({name:item.message,type:'Message draft · '+item.email,glyph:'draft',time:item.sent,open:()=>openMessageSearchResult({id:item.email,local:true})});
      }
      for(const item of JSON.parse(workspaceStorage.getItem('synchronous.importedMessageHistory')||'[]')){
        if(parsed.matches({kind:'message'},[item.email,item.message]))results.push({name:item.message,type:'Message · '+item.email,glyph:'message',time:item.sent,open:()=>openMessageSearchResult({id:item.email,target:item,local:true})});
      }
      for (const record of workspaceRecords) {
        const fields = [record.title,record.body,record.recipient,record.location,...(record.guests || [])];
        if (!parsed.matches({kind:record.type==='draft'?'email':'calendar'},fields)) continue;
        const [type,glyph] = {draft:['Email draft','mail'],event:['Calendar event','calendar'],meeting:['Meeting','video']}[record.type];
        results.push({key:'record:'+record.id,name:record.title || type,excerpt:record.body,type,glyph,
          time:record.updated || (record.when ? calendarDate(record.when).getTime() : 0),open:() => editRecord(record)});
      }
    }
    if(extraCategories.includes(category)){
      const add=(item,type,open,fields=[])=>{
        if(!parsed.matches({kind:type.toLowerCase()},[item.name,...fields]))return;
        results.push({key:type+':'+item.id,name:item.name,type,section:category,glyph:icons[category],time:item.updated||0,open});
      };
      try{
        if(category==='Contacts' || category==='Organizations'){
          for(const item of crmRead()){
            if(category==='Contacts' && item.kind==='person')add(item,'Contact',()=>crmNavigate('person',item.id),[item.email,item.phone]);
            if(category==='Organizations' && item.kind==='company')add(item,'Organization',()=>navigate('Organizations',null,null,null,{section:'company',id:item.id}));
          }
        }else if(category==='Skills'){
          for(const item of scoutSkills())add(item,'Skill',()=>agentTools.openSkill(item),[item.description,item.instructions]);
        }else if(category==='Bots'){
          for(const item of agentTools.tool.store.read())add(item,'Workflow',()=>agentTools.openWorkflow(item),[item.prompt]);
          add({id:'scout',name:'Scout'},'Bot',()=>openScoutHome());
        }else if(category==='Simulations'){
          const destinations={scenario:'scenario',run:'runs',forecast:'forecast',suite:'suites',experiment:'experiments'};
          for(const item of simulations.store.read()){
            const section=destinations[item.kind];
            if(section && item.name)add(item,'Simulation',()=>navigate('Simulations',null,null,null,{section,id:item.id}));
          }
        }
      }catch{searchNote='Unable to read saved '+category.toLowerCase()+'.';}
    }
    if(query || category==='Contacts') results.push(...connectedResults);
    scope.textContent=searchNote;scope.hidden=!searchNote;
    const ascending = query && oldestFirst;
    results.sort((a,b) => (ascending ? a.time-b.time : b.time-a.time) || libraryCollator.compare(a.name,b.name));
    if (query) {
      for (const app of pluginApps) {
        if (parsed.matches({kind:'plugin'},[app.name]))
          results.push({name:app.name,type:'Plugin',app,glyph:'plug',open:() => openPluginDetail(app)});
      }
    }
    if(!tabHost && !extraCategories.includes(category) && query && !parsed.filters.length){
      const destinations=[['Home','composeChat'],['Email','mail'],['Calendar','calendar'],['Messages','message'],['Meetings','video'],['Tasks','form'],['CRM','people'],['Code','code'],['Organizations','building'],['Simulations','simulation'],['Agents','agents'],['Trash','trash'],['Databases','sheet'],['Snippets','note'],['Folders','folder'],['PDFs','doc'],['Drafts','draft'],['Shared','link'],['Starred','star']];
      const term=query.replace(/^open\s+/, '').trim();
      if('home'.includes(term))results.push({key:'page:Browse',name:'Open Home',type:'Page',glyph:'home',open:()=>window.top.openWorkspaceHome()});
      for(const [name,glyph] of destinations){
        const label=workspaceViewLabel(name);
        if((name==='Home'?[label]:[name,label]).some(value=>value.toLowerCase().includes(term))) results.push({key:'page:'+name,name:'Open '+label,type:'Page',glyph,open:()=>navigate(name)});
      }
    }
    const shown = query || extraCategories.includes(category) ? results : results.slice(0,6);
    $('search-summary').textContent = !shown.length ? (query ? (searchNote==='Checking connected sources…' ? 'Searching…' : 'No matching workspace items.') : 'No recent files.')
      : query ? results.length + (results.length === 1 ? ' result' : ' results') : 'Recent files';
    sort.hidden = true;
    sort.parentElement.hidden = !tabHost && (category!=='All' || Boolean(query && shown.length));
    sort.title=sort.ariaLabel=oldestFirst?'Sort newest first':'Sort oldest first';
    sort.dataset.order=oldestFirst?'oldest':'newest';
    for(const choice of categories.children)choice.setAttribute('aria-pressed',String(choice.textContent===category));
    const activeKey=document.activeElement?.dataset.searchKey;
    const scrollTop=list.scrollTop;
    const grouped=dialog.classList.contains('submitted-search');
    const sections=new Map(sources.map(name=>[name,[]]));
    const rows=shown.map(item => {
      const row = element('li');
      const searchKey=item.key || item.file?.id || JSON.stringify([item.type,item.name,item.time]);
      const action=button('',()=>{
        returnToken??=crypto.randomUUID();
        visits.set(returnToken,{query:input.value,oldestFirst,key:searchKey,scroll:list.scrollTop});
        workspaceNavigation.setSearchReturn(returnToken);
        const sourceTab=tabHost ? returnFocus : null;
        close();
        item.open();
        sourceTab?.dispatchEvent(new CustomEvent('tab-destination',{detail:item}));
      },'workspace-search-result');
      action.dataset.searchKey=searchKey;
      const file=item.file;
      const icon=tabHost
        ? (item.app ? searchPluginIcon(item.app) : workspaceTabIcon(file?.type || 'Page',item.glyph))
        : outlineIcon(item.glyph);
      icon.classList.add('result-icon');
      const section=item.section || (file?'Space':item.app?'Plugins':item.type==='Page'?'Pages':({mail:'Mail',message:'Messages',draft:'Messages',calendar:'Calendar',video:'Meetings',form:'Tasks'}[item.glyph] || 'Space'));
      sections.get(section).push(row);
      if(grouped){
        const page=item.type==='Page'?item.key.slice(5):section==='Mail'?'Email':section;
        const params=file ? file.sharedDocument?{edit:file.sharedDocument}:file.assistantChat?{chat:file.id}:isContainer(file)?{folder:file.id}:{file:file.id}
          :item.app?{plugin:item.app.name}:{view:page};
        const destination=new URL(window.workspaceRoute?.hrefFromParams(params) || window.location.href);
        action.append(icon,element('span',item.name,'result-title'),element('small',destination.href,'result-location'));
      }else{
        const label=file?.type || ({Plugins:'Plugin',Pages:'Page',Meetings:'Meeting',Tasks:'Task'}[section] || section);
        action.append(icon,element('span',item.name),element('small',label,'sr-only'));
      }
      warmOfficeOnIntent(action,item.file);
      row.append(action);
      return row;
    });
    if(grouped || category==='Web'){
      if(query && !parsed.filters.length){
        const websites=new Map();
        for(const app of pluginApps){
          if(parsed.matches({kind:'plugin'},[app.name,app.domain]) && /^https?:\/\//i.test(app.url)) websites.set(app.url,{title:app.name,app});
        }
        websites.set('https://www.google.com/search?'+new URLSearchParams({q:input.value.trim()}),{title:'Search the web for “'+input.value.trim()+'”'});
        for(const [href,{title,app}] of websites){
          const link=element('a','','workspace-search-result');
          link.href=href;link.target='_blank';link.rel='noopener noreferrer';
          const icon=app ? searchPluginIcon(app) : workspaceTabIcon('Search','globe');icon.classList.add('result-icon');
          link.append(icon,element('span',title,'result-title'),element('small',href,'result-location'));
          const row=element('li');row.append(link);sections.get('Web').push(row);
        }
      }
      list.replaceChildren(...Array.from(sections).flatMap(([name,items])=>{
        if(!items.length || (category!=='All' && name!==category))return [];
        const section=element('li','','search-result-group');
        const matches=element('ul');
        if(['Web','Space','Plugins'].includes(name)){
          matches.append(...items);
          section.append(matches);
          return [section];
        }
        const heading=element('h3',name);
        matches.id='search-section-'+name.toLowerCase();
        const hasMore=items.length>5;
        const toggle=button(name,()=>{
          if(expandedSections.has(name))expandedSections.delete(name);
          else expandedSections.add(name);
          updateSection();
        },'result-section-toggle');
        toggle.append(outlineIcon('next'));
        toggle.setAttribute('aria-controls',matches.id);
        heading.replaceChildren(toggle);
        function updateSection(){
          const changed=expandedSections.has(name);
          const expanded=hasMore?changed:!changed;
          toggle.setAttribute('aria-expanded',String(expanded));
          toggle.title=hasMore?(expanded?'Show first five results':'Show all '+items.length+' results'):(expanded?'Hide results':'Show results');
          matches.hidden=!hasMore && !expanded;
          matches.replaceChildren(...(expanded?items:items.slice(0,5)));
        }
        updateSection();
        section.append(heading,matches);
        return [section];
      }));
      if(!list.childElementCount)list.append(element('li',searchNote==='Checking connected sources…'?'Searching…':'No matching results.','search-category-empty'));
    }else list.replaceChildren(...(category==='All'?rows:sections.get(category)));
    if(!tabHost && category!=='All'){
      const count=list.querySelectorAll('.workspace-search-result').length;
      $('search-summary').textContent=count+' '+(count===1?'result':'results');
      if(!list.childElementCount)list.append(element('li','No matching results.','search-category-empty'));
      scope.hidden=!(extraCategories.includes(category)||['Mail','Messages'].includes(category))||!searchNote;
    }
    const restoreKey = pendingSelection?.key ?? activeKey;
    const match = restoreKey && Array.from(list.querySelectorAll('[data-search-key]')).find(row=>row.dataset.searchKey===restoreKey);
    if(match)match.focus({preventScroll:true});
    list.scrollTop=pendingSelection?.scroll ?? scrollTop;
    if(match && pendingSelection)pendingSelection=null;
  }

  const dialogAnchor=document.createComment('Workspace search');
  dialog.before(dialogAnchor);
  let tabHost=null,submittedQuery='';
  function tabPosition(){
    if(!tabHost)return null;
    return {category,query:input.value,scroll:list.scrollTop,top:tabHost.scrollTop,oldestFirst};
  }
  function open(origin = document.activeElement, token, tabMode=null) {
    if(tabHost) close();
    category='All';
    for(const choice of categories.children)choice.hidden=tabMode ? choice.textContent==='Calendar' || extraCategories.includes(choice.textContent) : choice.textContent==='Web';
    expandedSections.clear();
    if (dialog.open || document.querySelector('dialog:modal')) return;
    setSidebar(true);
    if(tabMode)sort.parentElement.before(categories);
    else sidebar.append(categories);
    dialog.classList.toggle('tab-launcher',Boolean(tabMode));
    dialog.classList.toggle('submitted-search',Boolean(tabMode && origin.dataset.submitted));
    input.classList.remove('browser-search-submitted-caret');
    input.type=tabMode?'text':'search';
    input.placeholder=tabMode?'Search files or enter a URL':'Search…';
    returnFocus = origin;
    returnToken=token;
    pendingSelection=visits.get(token);
    input.value=pendingSelection?.query || '';
    oldestFirst=pendingSelection?.oldestFirst || false;
    if(tabMode){
      tabHost=tabMode;
      tabHost.hidden=false;
      tabHost.append(dialog);
      input.value=origin.dataset.query || '';
      submittedQuery=origin.dataset.submitted ? input.value : '';
      dialog.show();
      workspaceDashboard.mount(tabHost,dialog,()=>input.focus(),item=>{
        const tab=returnFocus;
        close();
        item.open();
        tab?.dispatchEvent(new CustomEvent('tab-destination',{detail:item}));
      },!input.value && !origin.dataset.submitted,returnToHub);
      if(input.value || origin.dataset.submitted)input.focus();
    }else dialog.showModal();
    list.scrollTop=0;
    queryConnected();
    trigger.setAttribute('aria-expanded',String(!tabMode));
  }

  function close() {
    if (!dialog.open) return;
    closeMenus();
    stopDictation();
    if(tabHost)workspaceNavigation.rememberTab();
    clearTimeout(timer);request?.abort();dialog.close();
    if(tabHost){
      returnFocus.dataset.query=input.value;
      returnFocus.removeAttribute('aria-current');
      workspaceDashboard.unmount();
      tabHost.hidden=true;
      dialogAnchor.after(dialog);
      tabHost=null;
    }
    trigger.setAttribute('aria-expanded','false');
    (returnFocus?.isConnected ? returnFocus : trigger).focus({preventScroll:true});
    returnFocus = null;
  }

  function returnToHub(){
    if(!tabHost || !workspaceDashboard.hideSearch())return false;
    input.value=submittedQuery='';
    delete returnFocus.dataset.submitted;
    delete returnFocus.dataset.query;
    dialog.classList.remove('submitted-search');
    workspaceNavigation.changed();
    return true;
  }
  function dismiss(){
    if(returnToHub())return;
    if(returnToken)visits.delete(returnToken);
    workspaceNavigation.setSearchReturn(null);
    close();
  }

  input.title='Search by words or combine filters, for example type:task status:open priority:high.';
  input.before(outlineIcon('find'));
  function submitSearch(){
    const value=input.value.trim();
    if(dialog.classList.contains('tab-launcher') && /^(https?:\/\/|(?:[a-z0-9-]+\.)+[a-z]{2,}(?:[/:?#]|$)|localhost[:/])/i.test(value) && !/\s/.test(value)){
      try{
        const url=new URL(/^https?:/i.test(value)?value:'https://'+value);
        if(['http:','https:'].includes(url.protocol)){
          window.open(url.href,'_blank','noopener,noreferrer');
          dismiss();return;
        }
      }catch{}
    }
    if(tabHost){
      if(value){
        submittedQuery=value;
        workspaceNavigation.changed();
        rememberQuery(value);
        returnFocus.dataset.submitted='true';
        dialog.classList.add('submitted-search');
        tabHost.scrollTop=0;
        list.scrollTop=0;
        queryConnected();
      }
      if(dialog.classList.contains('submitted-search'))input.classList.add('browser-search-submitted-caret');
      input.focus({preventScroll:true});
      return;
    }
    list.querySelector('button,a')?.click();
  }
  const {mic,submit,stopDictation}=pickerSearchControls(input,submitSearch);
  $('search-close').before(mic,submit);
  $('search-close').append(outlineIcon('close'));
  $('search-close').onclick = dismiss;
  trigger.setAttribute('aria-keyshortcuts','Control+K Meta+K /');
  trigger.onclick = () => tabHost ? workspaceDashboard.search() : open(trigger);
  sort.onclick = () => { oldestFirst = !oldestFirst; draw(); };
  function showSearchCaret(){input.classList.remove('browser-search-submitted-caret');}
  input.addEventListener('pointerdown',showSearchCaret);
  input.addEventListener('keydown',event=>{
    if(event.key!=='Enter')showSearchCaret();
  });
  input.oninput=()=>{
    showSearchCaret();
    if(tabHost && !dialog.classList.contains('submitted-search'))category='All';
    expandedSections.clear();
    pendingSelection=null;
    list.scrollTop=0;
    queryConnected();
  };
  dialog.addEventListener('cancel',event => { event.preventDefault(); dismiss(); });
  dialog.addEventListener('click',event => {
    if (event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dismiss();
  });
  dialog.addEventListener('keydown',event => {
    // Modal keys belong to search even when a workspace editor or Scout is open underneath.
    event.stopPropagation();
    if (event.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      const menu=launcher.querySelector('details[open]');
      if(menu){closeMenus();menu.querySelector('summary').focus();return;}
      dismiss();
      return;
    }
    if (event.target === input && event.key === 'Enter') {
      event.preventDefault();
      submitSearch();
    }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && (event.target === input || list.contains(event.target))) {
      event.preventDefault();
      const buttons = [...list.querySelectorAll('.workspace-search-result')];
      const index = buttons.indexOf(event.target);
      const next = event.key === 'ArrowDown' ? Math.min(index+1,buttons.length-1) : index-1;
      (buttons[next] || input).focus();
    }
  });
  document.addEventListener('keydown',event => {
    const shortcut=(event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase()==='k';
    const slash=event.key==='/' && !event.metaKey && !event.ctrlKey;
    if ((!shortcut && !slash) || event.defaultPrevented || event.isComposing || event.altKey) return;
    if (event.target.isContentEditable || event.target.closest('input,textarea,select,[role="textbox"]') || document.querySelector('dialog:modal')) return;
    if(tabHost){event.preventDefault();workspaceDashboard.search();return;}
    if(document.querySelector('dialog[open]'))return;
    event.preventDefault();
    open();
  });
  function restorePosition(saved){
    if(!tabHost || !saved)return;
    category=saved.category;
    input.value=saved.query;
    if(saved.query)workspaceDashboard.search();
    oldestFirst=saved.oldestFirst;
    queryConnected();
    workspaceNavigation.restoreScroll(saved.scroll,list);
    workspaceNavigation.restoreScroll(saved.top,tabHost);
  }
  return {open,tabQuery:()=>submittedQuery,tabPosition,restorePosition,openTab:(origin,host)=>open(origin,undefined,host),close,restore:token=>{if(visits.has(token))open(trigger,token);}};
}

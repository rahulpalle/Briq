// Connected apps do not generate storage events. Notify just the open
// workspace and its call panes. No bodies, recipients or credentials cross
// documents. Each page reads its own authenticated data, even when hidden.
window.scoutDataChanged=change=>{
  try{
    const host=window.frameElement?.hasAttribute('data-scout-view')?parent:window;
    const panes=host.document.querySelectorAll('#scout-voice iframe[data-scout-view]');
    if(!panes.length)return;
    if(change.app==='Sheets')Array.from(panes).find(f=>f.scoutRefreshSeries)?.scoutRefreshSeries();
    if(host===window)workspaceDashboard.refresh(change.app);
    for(const target of [host,...Array.from(panes,f=>f.contentWindow)]){
      if(!target || target===window)continue;
      try{
        if(target.briqIdentity?.id!==window.briqIdentity?.id || target.betaAccount?.id!==window.betaAccount?.id)continue;
        target.dispatchEvent(new target.CustomEvent('scout-data-changed',{detail:change}));
      }catch{} // A pane may have closed or navigated during the write.
    }
  }catch{} // A display update cannot change the outcome of a provider write.
};
window.addEventListener('scout-data-changed',({detail})=>{
  const {app,provider}=detail;
  if(app==='Calendar'){
    upcomingCalendarCache.delete(provider);
    calendarState.instance?.getEventSourceById(provider)?.refetch();
    if(view==='Meetings')document.querySelector('.meeting-accounts')?.dispatchEvent(new Event('scout-calendar-refresh'));
    if(view==='Scheduled' && !document.querySelector('dialog[open]'))render();
  }
  if(app==='Mail')document.querySelector('.comm-connected-mail')?.dispatchEvent(new CustomEvent('scout-mail-refresh',{detail}));
  if(app==='Sheets')window.frameElement?.scoutRefreshSeries?.();
  if(app==='Sheets' && window.frameElement?.dataset.scoutView==='Charts'){
    scoutSyncFiles();
    document.querySelector('.report-editor,.scout-output-inline')?.dispatchEvent(new Event('scout-sheet-updated'));
  }
  workspaceDashboard.refresh(app);
});

// This adapter runs only inside a same-origin Scout call frame. Keep
// native controls, event handlers, popovers and provider capability checks.
if(window.frameElement?.hasAttribute('data-scout-view')){
  window.installScoutPane=function(name){
    if(document.body.classList.contains('scout-pane'))return;
    document.body.classList.add('scout-pane');
    const {scoutTemplate,dataset:{scoutWidget}}=window.frameElement;
    // Consume the new store snapshot without remounting unrelated editors
    // on every saved call transcript. Keep native filters and selection.
    window.scoutPaneStorage=(key,previous)=>{
      const records=key===recordsKey;
      if((name==='Home' || scoutWidget) && document.querySelector('.workspace-hub')){
        workspaceDashboard.refresh(records?'Calendar':'Files');
        return true;
      }
      if(view==='Calendar'){
        // FullCalendar's built-in local source is unnamed. The provider
        // sources have explicit IDs and must not be queried on a local save.
        if(records)calendarState.instance?.getEventSources().find(s=>!s.id)?.refetch();
        return true;
      }
      if(view==='Messages')return true;
      if(view==='Email' || view==='Drafts'){
        if(records)document.querySelector('.comm-connected-mail')?.dispatchEvent(new Event('scout-local-drafts'));
        return true;
      }
      if(view==='Tasks'){
        const tasks=items=>items.filter(f=>f.type==='Folder').map(f=>[f.id,f.name,f.trash,f.tasks]);
        if(!records && JSON.stringify(tasks(previous))!==JSON.stringify(tasks(files)))
          document.querySelector('.drive-task-controls')?.dispatchEvent(new Event('scout-tasks-refresh'));
        return true;
      }
      if(records)return view!=='Meetings' && view!=='Scheduled';
      window.frameElement?.scoutRefreshSeries?.();
      window.scoutRefreshPreview?.();
      if(name==='Charts' && scoutEditorHere()?.type==='Chart'){
        const report=scoutEditorHere().readFile().content;
        const source=report.source?.sheetId && scoutStoredFile(report.source.sheetId);
        if(source && report.source.stamp!==(source.officeBlob || String(source.updated)))
          document.querySelector('.report-editor')?.dispatchEvent(new Event('scout-sheet-updated'));
        return true;
      }
      if(view==='Chats' || view==='Trash' || view==='Starred')return false;
      const content=items=>items.filter(f=>!f.assistantChat);
      return JSON.stringify(content(previous))===JSON.stringify(content(files));
    };
    if(name==='Mail' || name==='Drafts')document.body.classList.add('scout-mail-surface');
    // /home normally mounts through the tab launcher after account startup.
    // Call frames skip the launcher. /chats uses its own library route.
    if((name==='Home' || scoutWidget) && workspaceRoute.paramsFromLocation(location).has('splitSearch')){
      document.body.classList.add('scout-hub-loading');
      document.addEventListener('DOMContentLoaded',async()=>{
        await window.workspaceShellReady;
        if(!window.frameElement)return;
        if(!document.querySelector('.workspace-hub'))window.restoreTabSearch(new URLSearchParams({splitSearch:''}));
        document.body.classList.remove('scout-hub-loading');
      },{once:true});
    }
    function node(tag,cls,text){
      const e=document.createElement(tag);
      if(cls)e.className=cls;
      if(text)e.textContent=text;
      return e;
    }
    function glyph(button,key,label=button.textContent.trim()){
      button.title=button.ariaLabel=label;
      button.replaceChildren(outlineIcon(key));
      return button;
    }
    function person(toolbar){
      const detail=document.querySelector('.crm-detail');
      if(!detail || !toolbar.querySelector('.crm-create'))return;
      const {kind,id}=crmSelection();
      const records=crmRead(),current=records.find(r=>r.id===id);
      if(kind!=='person'||!current)return;
      const header=detail.querySelector('header');
      const actions=node('div','record-tools');
      const edit=header.querySelector('button:last-child');
      actions.append(glyph(header.querySelector('.crm-back'),'previous'),glyph(edit,'scoutEdit'));
      toolbar.querySelector('.crm-create').before(actions);
      detail.classList.add('pane-person');
      const avatar=node('div','pane-initials',current.name.split(/\s+/).map(part=>part[0]).join('').slice(0,2));
      avatar.ariaHidden='true';
      header.prepend(avatar);
      const notes=detail.querySelector('.crm-notes');
      if(notes)header.append(notes);
      detail.querySelector('dt')?.prepend(outlineIcon('mail'));
      const deals=records.filter(r=>r.kind==='deal'&&r.personId===id);
      for(const group of detail.querySelectorAll('.crm-relations')){
        const title=group.querySelector('h3');
        const key={Deals:'project',Company:'building',Calls:'phone',Lists:'libraryList'}[title.textContent];
        if(!key)continue;
        const links=[...group.querySelectorAll('button')];
        const add=links.find(b=>!b.querySelector('svg'));
        if(add){glyph(add,'plus');add.classList.add('linked-add');}
        if(links.length>2)continue;
        group.classList.add('short-relation');
        title.prepend(outlineIcon(key));
        for(const link of links)if(link!==add)link.querySelector('svg')?.remove();
        if(key==='project' && deals.length===1 && links[0]!==add){
          const value=crmDealValue(deals[0]);
          if(value)links[0].append(node('span','quiet','·'),node('span','price',value));
          if(deals[0].stage){
            const rel=node('section','crm-relations short-relation'),label=node('h3','','Stage');
            label.prepend(outlineIcon('tag'));
            const chip=node('span','stage-chip',deals[0].stage);
            chip.dataset.stage=deals[0].stage;
            rel.append(label,chip);
            group.after(rel);
          }
        }
      }
    }
    function toolbar(header){
      const mail=header.matches('.mail-toolbar');
      const cal=header.matches('.calendar-workbar');
      const crm=header.matches('.crm-toolbar');
      const select=header.querySelector('select[aria-label="CRM collection"],select[aria-label="Calendar view"],select[aria-label="Show tasks"],select[aria-label="Mail folder"]');
      const title=node('div','pane-name',crm && name!=='Calls'?'CRM':mail?'Mail':name);
      const loc=node('div','pane-location');
      if(select){
        const label=node('span');
        // Leave the select in More intact. For CRM and Calendar retain the
        // original select and its change handler at the new location.
        const picker=select.closest('[popover]')?select.cloneNode(true):select;
        loc.append(label,outlineIcon('chevronDown'),picker);
        const sync=()=>{
          picker.value=select.value;
          label.textContent=mail ? mailFolders[select.value]||select.value : select.selectedOptions[0]?.text || select.value;
        };
        if(picker!==select)picker.onchange=()=>{
          select.value=picker.value;
          select.dispatchEvent(new Event('change',{bubbles:true}));
        };
        sync();
        select.addEventListener('change',sync);
        header.paneSync=sync;
        title.append(node('i','','·'));
      }else{
        loc.hidden=true;
        if(header.matches('.agents-bar')){
          title.append(node('i','','·'));
          const [filter,create]=header.querySelectorAll('.tool-action');
          filter?.classList.add('pane-agent-filter');
          if(create && name==='Bots')create.ariaLabel='Create agent';
        }
      }
      if(mail){
        const accounts=header.querySelector('.comm-tabs .mail-toolbar-menu-trigger');
        if(accounts)header.querySelector('.comm-tools').prepend(accounts,accounts.popoverTargetElement);
      }
      if(cal)glyph(header.querySelector('.calendar-controls button'),'calendar','Today');
      if(crm)person(header);
      if(!scoutWidget && header.matches('.hub-head'))glyph(header.querySelector('.hub-customize'),'sliders','Customize');
      header.classList.add('pane-head');
      header.prepend(title,loc);
      for(const button of header.querySelectorAll('button[aria-label]')){
        if(!button.closest('[popover]'))button.title=button.ariaLabel;
      }
    }
    const nativeHeaders='.workspace-hub .hub-head,.mail-toolbar,.crm-toolbar,.calendar-workbar,.drive-task-controls,.call-hub-actions,.agents-bar:has(.tool-action)';
    // Some pages already have a title and toolbar. Keep those controls in
    // place. File lists normally get their title from the hidden workspace tab.
    const nativeStrips='.messages-toolbar:not(.mail-toolbar),.tool-page > .tool-header,.bot-heading,.task-inspector-heading,#plugin-catalog:not([hidden]) > .catalog-toolbar,.activity-page > .inbox-title';
    const fallbackNames=['Scheduled','Notes','Docs','Sheets','Slides','Files','Forms','Drawings','Charts','Databases',
      'Snippets','PDFs','Space','Shared','Starred','Chats','Trash'];
    if(fallbackNames.includes(name) || name==='Plugins' || scoutTemplate){
      const strip=node('header','pane-head pane-fallback');
      strip.hidden=name==='Plugins';
      strip.append(node('div','pane-name',name));
      document.querySelector('body > main')?.prepend(strip);
      installCallFiles(name,strip);
      if(scoutTemplate){
        // Use the call's existing input, access scope and approval flow.
        // Opening the picker never sends a search or overwrites typed text.
        document.body.classList.add('scout-result-pane');
        const start=node('section','scout-result-start');
        const ask=button(window.frameElement.scoutDismiss?'Ask for a visual':name==='Web'?'Search the web':name==='Dashboard'?'Build a dashboard':'Choose stocks',()=>{
          const call=window.frameElement?.closest('#scout-voice');
          if(!call?.open)return;
          const form=call.querySelector('footer form');
          if(form.hidden)call.querySelector('.voice-key').click();
          const input=form.querySelector('input');
          if(!input.value)input.value=scoutTemplate;
          input.focus();
        });
        start.append(ask);
        document.body.append(start);
      }
    }
    // Read each rendered day's key, including for occurrences spanning midnight.
    // The native time, accessible label and event link stay in the calendar.
    function agendaRows(){
      const list=document.querySelector('.fc-listWeek-view tbody');
      if(!list)return;
      const focus=document.querySelector('.scout-week [aria-pressed=true]')?.dataset.date;
      let upcoming='',hasUpcoming=false;
      for(const row of list.rows){
        if(row.classList.contains('fc-list-day')){
          const key=row.dataset.date;
          upcoming=key===focus?'':calendarDate(key).toLocaleDateString(undefined,{month:'short',day:'numeric'});
          row.classList.toggle('scout-focus-day',!upcoming);
          row.hidden=!!upcoming && hasUpcoming;
          if(upcoming)hasUpcoming=true;
        }else if(row.classList.contains('fc-list-event')){
          if(upcoming)row.dataset.scoutDate=upcoming;
          else delete row.dataset.scoutDate;
        }
      }
    }
    let queued=false;
    function refresh(){
      queued=false;
      if(name==='Calendar')agendaRows();
      const header=document.querySelector(nativeHeaders);
      if(header && !header.classList.contains('pane-head'))toolbar(header);
      else header?.paneSync?.();
      const strip=document.querySelector('main')?.querySelector(nativeStrips);
      if(strip && !strip.classList.contains('pane-strip')){
        strip.classList.add('pane-strip');
        for(const button of strip.querySelectorAll('.tool-header > .tool-action:has(svg)')){
          const label=button.textContent.trim();
          if(!label)continue;
          if(!button.title)button.title=label;
          if(!button.ariaLabel)button.ariaLabel=label;
          for(const child of [...button.childNodes]){
            if(child.nodeType===Node.TEXT_NODE)child.replaceWith(node('span','pane-action-label',child.textContent));
          }
        }
      }
    }
    const changes=new MutationObserver(events=>{
      if(queued || !events.some(event=>[...event.addedNodes].some(n=>n.nodeType===1)))return;
      queued=true;
      requestAnimationFrame(refresh);
    });
    changes.observe(document.querySelector('main')||document.body,{subtree:true,childList:true});
    refresh();
    if(name==='Calendar'){
      // Use the same FullCalendar instance as Today and the date picker.
      window.scoutCalendarDate=value=>{
        const calendar=calendarState.instance;
        if(!calendar)return;
        const relative=/^(next|previous|last) (day|week|month|year)$/.exec(value);
        if(relative){
          const delta=relative[1]==='next'?1:-1;
          calendar.incrementDate({[relative[2]+'s']:delta});
        }else{
          const date=new Date();
          if(['today','tomorrow','yesterday'].includes(value)){
            date.setDate(date.getDate()+(value==='today'?0:value==='tomorrow'?1:-1));
            value=localDayKey(date);
          }
          if(!/^\d{4}-\d\d-\d\d$/.test(value) || localDayKey(new Date(value+'T12:00:00'))!==value)return;
          calendar.gotoDate(value);
          if(localDayKey(calendar.getDate())!==value)return;
        }
        return localDayKey(calendar.getDate());
      };
      // FullCalendar measures its own host. Recheck only when a hidden
      // calendar reappears or the split changes size.
      const size=new ResizeObserver(()=>{
        if(innerWidth && innerHeight)requestAnimationFrame(()=>calendarState.instance?.updateSize());
      });
      size.observe(document.documentElement);
    }
    if(!['Mail','Drafts','CRM','Companies','Deals','Reports','Lists','Directory','Calendar','Tasks','Meetings','Bots'].includes(name)){
      // Other libraries retain their own toolbar and native view picker.
      document.body.classList.add('pane-library');
    }
  };
  // Run at defer time, before the inbox starts streaming. Waiting for window
  // load flashes the normal workspace sidebar during slow account requests.
  window.installScoutPane(window.frameElement.dataset.scoutView);
  window.frameElement?.scoutPaneReady?.();
}

// Keep saved files inside their own same-origin call pane. The workbook
// inspector never registers a second editing session or saves a preview.
function installCallFiles(name,strip,realm=globalThis){
  const window=realm,document=realm.document;
  const visualOnly=!!window.frameElement?.scoutDismiss;
  const currentEditor=()=>visualOnly?null:scoutEditorHere();
  let output,refreshTimer,renderingEdit,sequence=0;
  // Storage changes also arrive for every new chat turn. Refresh a
  // read-only preview only if its own saved file changed. Let the call's
  // more specific edit (with its target range) take priority.
  window.scoutRefreshPreview=()=>{
    const panel=output,file=panel?.scoutSource;
    if(!file || window.frameElement?.hidden)return;
    // Storage can deliver the same workbook while the targeted edit is
    // decoding. A generic refresh must not replace its new selection.
    if(renderingEdit?.id===file.id){renderingEdit.refresh=true;return;}
    const latest=scoutStoredFile(file.id);
    if(!latest || latest.type!==file.type){backToList(close);return;}
    if(sameScoutValue(file,latest))return;
    const token=sequence;
    clearTimeout(refreshTimer);
    refreshTimer=setTimeout(()=>{
      if(token!==sequence || output!==panel || !safeToSwitch())return;
      const {sheet,cell}=panel.dataset;
      const edit=cell?{worksheet:sheet,range:cell}:undefined;
      window.scoutShowOutput({fileId:file.id,type:file.type,edit},()=>output===panel).catch(()=>{
        if(output===panel)backToList(close);
      });
    },200);
  };
  window.scoutFileExpanded=expanded=>{
    const button=strip.querySelector('.scout-pane-expand');
    if(!button)return;
    button.title=button.ariaLabel=expanded?'Restore file layout':'Expand file to fullscreen';
    button.setAttribute('aria-pressed',String(expanded));
    button.querySelector('path')?.setAttribute('d',expanded?
      'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6':'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6');
  };
  function backToList(back){
    if(window.frameElement?.hasAttribute('data-file-expanded'))window.scoutToggleFile?.();
    back();
  }
  function close(){
    sequence++;
    clearTimeout(refreshTimer);
    output?.scoutGridSize?.disconnect();
    output?.disposeVisual?.();
    output?.remove();
    output=null;
    strip.querySelector('.scout-output-tools')?.remove();
    if(name==='Plugins')strip.hidden=true;
  }
  function tools(title,back,edit){
    strip.hidden=false;
    const bar=element('div','','scout-output-tools');
    const text=element('span',title);
    text.title=title;
    bar.append(element('i','·'),text);
    if(edit)bar.append(ribbonTool('Open full editor','scoutEdit',edit));
    const expand=ribbonTool('Expand file to fullscreen','expandPreview',()=>window.scoutToggleFile?.());
    expand.classList.add('scout-pane-expand');
    bar.append(ribbonTool('Back to '+name,'previous',()=>backToList(back)),expand);
    strip.append(bar);
    window.scoutFileExpanded(window.frameElement?.hasAttribute('data-file-expanded'));
    return bar;
  }
  // Folders and Spaces use Briq's native library route. Keep navigation
  // inside the pane and restore its header after closing a child editor.
  function showLibrary(){
    close();
    if((name!=='Files' && name!=='Space') || !folder || view!=='Home')return;
    const item=scoutStoredFile(folder);
    if(item && isContainer(item))tools(item.name,()=>navigate(name==='Files'?'Folders':'Recent'));
  }
  if(name==='Files' || name==='Space'){
    document.addEventListener('workspace-page-navigated',()=>{
      if(!output && !currentEditor())showLibrary();
    });
    window.scoutOpenContainer=async(id,title,valid)=>{
      const ticket=++sequence;
      await window.workspaceShellReady;
      if(ticket!==sequence || !valid() || !safeToSwitch())return;
      scoutSyncFiles();
      const item=scoutStoredFile(id);
      if(!item || !isContainer(item) || item.name!==title)return;
      close();
      navigate('Home',id);
      if(view==='Home' && folder===id)return strip.querySelector('.scout-output-tools');
    };
  }
  if(name==='Plugins'){
    const detail=document.getElementById('plugin-detail');
    const sync=()=>{
      if(output)return;
      const title=detail.hidden?null:detail.querySelector('#plugin-detail-title');
      if(!title){close();return;}
      if(strip.querySelector('.scout-output-tools > span')?.textContent===title.textContent)return;
      close();
      tools(title.textContent,()=>window.scoutOpenPlugin());
    };
    new MutationObserver(sync).observe(detail,{childList:true,attributeFilter:['hidden']});
    window.scoutOpenPlugin=label=>{
      const app=label && pluginApps.find(item=>item.name===label);
      if((label && !app) || !safeToSwitch())return;
      close();
      addedPlugins=new Set(JSON.parse(workspaceStorage.getItem(pluginStorageKey) || '[]'));
      if(app)openPluginDetail(app);
      else if(!detail.hidden)navigate('Plugins');
      sync();
      return detail.hidden?null:detail.querySelector('#plugin-detail-title');
    };
  }
  function safeToSwitch(){
    const editor=currentEditor();
    return !document.querySelector('dialog[open]') && !editor?.dirty?.() && !editor?.busy?.() && !editor?.isNew?.();
  }
  window.scoutFileContext=()=>{
    const id=currentEditor()?.routeFile?.id || output?.dataset.fileId;
    if(id && scoutStoredFile(id))return {id,worksheet:output?.dataset.sheet,cell:output?.dataset.cell};
  };
  // Dedicated visual frames only render the already validated turn. They
  // never need the file library or a provider connection to become ready.
  if(visualOnly)window.scoutClearVisual=close;
  window.scoutShowOutput=async(data,valid)=>{
    if(data.type!=='Sheet' || !data.fileId || !data.edit)return showOutput(data,valid);
    const edit=renderingEdit={id:data.fileId};
    try{return await showOutput(data,valid);}
    finally{
      if(renderingEdit===edit){
        renderingEdit=null;
        if(edit.refresh && valid() && output?.scoutSource?.id===edit.id)window.scoutRefreshPreview();
      }
    }
  };
  // Standalone panes can outlive the turn that opened them. Keep their
  // evidence in a disclosure at the start, without inventing elapsed time.
  function paneSources(items){
    const links=scoutInline.callSources(items);
    if(!links.childElementCount)return;
    const details=element('details','','scout-pane-evidence');
    details.append(element('summary','Sources'),links);
    return details;
  }
  async function showOutput(data,valid){
    const ticket=++sequence;
    if(visualOnly && !data.visual)return;
    if(!visualOnly)await window.workspaceShellReady;
    // A linked report refresh uses normal autosave. Give it time to finish
    // before switching reports, without saving or discarding user changes.
    const current=currentEditor();
    if(current?.type==='Chart' && !current.isNew() && autosaveEnabled()){
      const until=Date.now()+autosaveDelay+750;
      while(current.dirty() && Date.now()<until){
        await new Promise(resolve=>setTimeout(resolve,100));
        if(ticket!==sequence || !valid() || current!==currentEditor() || !autosaveEnabled())return;
      }
    }
    const available=()=>ticket===sequence && valid() && window.frameElement && !window.frameElement.hidden && safeToSwitch();
    if(!available())return;
    let file;
    if(data.fileId){
      // Resolve the exact id locally. Titles and assistant prose are never
      // used to choose or open a file. A storage event may still be queued.
      scoutSyncFiles();
      file=scoutStoredFile(data.fileId);
      if(!file || file.type!==data.type || file.assistantChat || isContainer(file))return;
      if(currentEditor()?.routeFile?.id===file.id)return strip;
    }
    const panel=element('section','','scout-output');
    if(data.preview){
      // Provider values are text, even when they contain links or markup.
      // These read-only results are never registered as local editable files.
      const preview=data.preview;
      if(preview.previewBook){
        try{
          const book=await callXlsx(preview.previewBook);
          if(!available())return;
          showCallGrid(panel,book);
        }catch{
          panel.scoutGridSize?.disconnect();
          panel.classList.remove('scout-workbook');
          panel.replaceChildren();
        }
      }
      if(!panel.childElementCount){
        panel.classList.add('scout-source-preview');
        for(const item of preview.items){
          const row=element('section');
          if(item.name)row.append(element('strong',String(item.name)));
          if(item.text)row.append(element('div',String(item.text)));
          panel.append(row);
        }
        if(preview.note)panel.append(element('p',preview.note));
        if(!panel.childElementCount)panel.append(element('p','No results.'));
      }
    }else if(data.visual){
      panel.dataset.reply=data.id;
    }else if(data.inline){
      const {text,kind,preview,sources}=data.inline;
      function renderData(markdown){
        const rendered=element('div','','scout-rich-reply');
        scoutInline.append(rendered,markdown,kind,[],{previewOnly:true});
        if(!rendered.childElementCount || preview && !rendered.querySelector('.scout-data'))return false;
        const evidence=paneSources(sources);
        if(evidence)rendered.prepend(evidence);
        panel.replaceChildren(rendered);
        return true;
      }
      if(!renderData(text))return;
      panel.classList.add('scout-output-inline');
      panel.dataset.reply=data.inline.id;
      // Only a whole-sheet preview prepared by the app is live. Model
      // summaries and filtered datasets must retain their own semantics.
      if(preview){
        let turn=0;
        panel.addEventListener('scout-sheet-updated',async()=>{
          const version=++turn,file=scoutStoredFile(preview.id);
          try{
            if(file?.type!=='Sheet')throw Error();
            const matrix=(await chartWorkbook(file,undefined,scoutCallCalculate)).read(preview.tab);
            if(panel!==output || version!==turn)return;
            const markdown=scoutInline.fromSource({name:file.name,matrix});
            if(!markdown || !renderData(markdown))throw Error();
          }catch{
            if(panel===output && version===turn)panel.textContent='Couldn’t refresh this preview. Check the source worksheet.';
          }
        });
      }
    }else if(file?.type==='Doc' && !file.officeBlob && !file.sharedDocument && !existingSharedId(file)){
      // Render the complete saved document through Briq's allowlisted reader.
      // Imported packages and shared files always go to the native editor.
      const doc=documentContent(file);
      for(const link of doc.querySelectorAll('a'))link.removeAttribute('href');
      panel.classList.add('scout-doc-preview');
      panel.append(doc);
    }else if(file?.type==='Sheet' && !file.sharedDocument && !existingSharedId(file)){
      try{
        const book=await callWorkbook(file);
        if(!available() || scoutStoredFile(file.id)!==file && !sameScoutValue(file,scoutStoredFile(file.id)))return;
        showCallGrid(panel,book,data.edit,output?.dataset.sheet);
      }catch{
        // An unsupported workbook still has the complete native editor.
        if(!available())return;
        panel.replaceChildren();
      }
    }
    if(!available())return;
    if(currentEditor() && !closeEditor())return;
    close();
    if(!panel.childElementCount && !data.visual){
      if(file)openWorkspaceFile(file,false,{nativeFileTab:true});
      return strip;
    }
    output=panel;
    if(file){
      panel.dataset.fileId=file.id;
      panel.scoutSource=file;
    }
    if(data.visual){
      const frame=window.frameElement;
      frame.title=data.visual.name+' in Scout call';
      strip.querySelector('.pane-name').textContent=data.visual.name;
    }
    const title=file?.name || data.preview?.title || data.inline?.title || data.visual?.title;
    panel.ariaLabel=title || name+' preview';
    tools(title || 'Preview',name==='Plugins'?()=>window.scoutOpenPlugin():window.frameElement.scoutDismiss || showLibrary,file && (()=>{
      const latest=scoutStoredFile(file.id);
      if(latest && safeToSwitch()){
        close();
        openWorkspaceFile(latest,false,{nativeFileTab:true});
      }
    }));
    if(data.visual){
      document.adoptNode(panel);
      panel.disposeVisual=scoutVisuals.render(panel,data.visual,data.clock,data.channel,data.session);
      const evidence=paneSources(data.sources);
      if(evidence)panel.prepend(evidence);
    }
    document.body.append(panel);
    const selected=panel.querySelector('[aria-selected=true]');
    selected?.scrollIntoView({block:'nearest',inline:'nearest'});
    return panel.querySelector('[data-focus]') || selected || panel.querySelector('.scout-data-title,td') || strip;
  }
  if(visualOnly)return;
  const editor=document.getElementById('editor');
  // The standard file path is hidden in a call. Keep its native Back action
  // available, including the existing save-before-leaving checks.
  new MutationObserver(()=>{
    if(editor.hidden){if(!output)showLibrary();return;}
    close();
    const bar=tools(document.querySelector('#file-path input')?.value || name,()=>{
      document.querySelector('#file-path .editor-back')?.click();
    });
    if(name==='Charts' || name==='Notes'){
      const kind=name==='Charts'?'chart':'note';
      const toggle=ribbonTool(name==='Charts'?'Chart controls':'Note controls','scoutEdit',()=>{
        const expanded=editor.classList.toggle('scout-'+kind+'-controls');
        toggle.setAttribute('aria-pressed',String(expanded));
      });
      editor.classList.remove('scout-'+kind+'-controls');
      toggle.classList.add('scout-'+kind+'-toggle');
      toggle.setAttribute('aria-pressed','false');
      bar.insertBefore(toggle,bar.querySelector('button'));
    }
  }).observe(editor,{attributeFilter:['hidden']});
}

// XLSX readers can return zero for a formula awaiting recalculation. Only
// compute bounded local arithmetic with Briq's parser. Do not evaluate
// literal text, macros, external references or modify the saved workbook.
function scoutCallCalculate(sheet,library){
  const cells=sheet['!data'];
  const end=library.utils.decode_range(sheet['!fullref'] || sheet['!ref'] || 'A1').e;
  const small=end.r<500 && end.c<50;
  const rows=[],formulas=[];
  function visit(cell,r,c){
    if(!cell)return;
    if(cell.f)formulas.push({cell,r,c});
    if(!small)return;
    const row=rows[r] || (rows[r]=[]);
    if(cell.f){
      const local=cell.f.length<=512 && /^[A-Z0-9.$:+*/(),\s-]+$/i.test(cell.f) &&
        !/\b(?!(?:SUM|MIN|MAX|AVERAGE|COUNT)\s*\()[A-Z]+\s*\(/i.test(cell.f);
      row[c]=local?'='+cell.f:'#ERROR!';
    }else if(cell.t==='n' && Number.isFinite(cell.v))row[c]=cell.v;
    else if(cell.t!=='z' && cell.v!=null)row[c]=cell.t==='s'?'text':'#ERROR!';
  }
  if(cells)cells.forEach((row,r)=>row?.forEach((cell,c)=>visit(cell,r,c)));
  else for(const key of Object.keys(sheet)){
    if(key.startsWith('!'))continue;
    const {r,c}=library.utils.decode_cell(key);
    visit(sheet[key],r,c);
  }
  if(!formulas.length)return;
  const results=small && formulas.length<=500?evaluateSheet(rows):[];
  for(const {cell,r,c} of formulas){
    const value=results[r]?.[c];
    const numeric=value!=null && value!=='' && Number.isFinite(Number(value));
    cell.t=numeric?'n':'s';
    cell.v=numeric?Number(value):'='+cell.f;
    delete cell.w;
    cell.w=library.utils.format_cell(cell);
  }
}

// Use the saved cell coordinates (including empty rows), worksheet names,
// formatted values and formulas.
async function callWorkbook(file){
  if(!file.officeBlob){
    const book=await chartWorkbook(file);
    const visible=file.responseSourceForm?book.names:workbookSheets(file.content).filter(tab=>!tab.hidden).map(tab=>tab.name);
    return {names:visible,read(name){
      const rows=book.read(name);
      return {height:rows.length,width:rows.reduce((n,row)=>Math.max(n,row.length),0),
        cell:(r,c)=>String(rows[r]?.[c]??'')};
    }};
  }
  return callXlsx(await savedOfficeBlob(file));
}
async function callXlsx(blob){
  if(blob.size>24*1024*1024)throw Error('Use full editor');
  const library=await chartLibrary('workbook');
  // A cloud Blob may belong to the parent document. Give the workbook
  // reader a byte view in this frame so it recognizes the binary package.
  const bytes=new Uint8Array(await blob.arrayBuffer());
  const book=library.read(bytes,{type:'array',cellStyles:true,cellFormula:true});
  const names=book.SheetNames.filter((name,i)=>!book.Workbook?.Sheets?.[i]?.Hidden);
  return {names,read(name){
    const sheet=book.Sheets[name];
    scoutCallCalculate(sheet,library);
    const end=library.utils.decode_range(sheet['!ref'] || 'A1').e;
    return {height:end.r+1,width:end.c+1,
      cell(r,c){
        const entry=sheet[columnName(c)+(r+1)];
        if(!entry)return '';
        return String(entry.w??entry.v??'');
      }};
  }};
}
function showCallGrid(panel,book,edit,prior){
  if(!book.names.length)throw Error('No visible worksheet');
  const match=name=>book.names.find(t=>name && t.toLowerCase()===name.toLowerCase());
  const edited=match(edit?.worksheet) || (book.names.length===1?book.names[0]:null);
  const selected=edited || match(prior) || book.names[0];
  const range=edit?.range?.split(':').map(ref=>{
    const parts=/^([A-Z]{1,3})(\d+)$/.exec(ref);
    if(parts)return {r:Number(parts[2])-1,c:[...parts[1]].reduce((n,s)=>n*26+s.charCodeAt(0)-64,0)-1};
  });
  const first=range?.[0],last=range?.[1] || first;
  const scroll=element('div','','scout-sheet-scroll'),tabs=element('div','','scout-sheet-tabs');
  panel.classList.add('scout-workbook');
  panel.append(scroll,tabs);
  // Fit whole cells between the fixed headings and worksheet tabs. Keep
  // native scrolling for additional rows, columns and wrapped cell text.
  let usedRows=0;
  function fit(){
    const corner=scroll.querySelector('thead th');
    if(!corner || !scroll.clientHeight)return;
    const width=scroll.clientWidth-corner.offsetWidth,height=scroll.clientHeight-corner.offsetHeight;
    if(width<=0 || height<=0)return;
    const small=innerWidth<=520 || innerHeight<=300;
    const columns=Math.max(1,Math.round(width/(small?116:159)));
    let rows=Math.max(1,Math.round(height/(small?26:33)));
    if(usedRows>rows && height/usedRows>=(small?18:20))rows=usedRows;
    scroll.style.setProperty('--grid-row',Math.max(18,height/rows)+'px');
    scroll.style.setProperty('--grid-column',Math.max(86,width/columns)+'px');
    // A distant edit may move outside the viewport as the cell size
    // changes. Keep it in view without changing sheets or reloading data.
    scroll.querySelector('[aria-selected=true]')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  panel.scoutGridSize=new ResizeObserver(fit);
  panel.scoutGridSize.observe(scroll);
  // Render a bounded window, even for a sheet with very distant cells.
  function show(name){
    const sheet=book.read(name);
    panel.dataset.sheet=name;
    const focus=edited===name && first;
    let row=focus?Math.floor(first.r/80)*80:0,col=focus?Math.floor(first.c/20)*20:0;
    function paint(){
      usedRows=Math.min(80,sheet.height-row);
      delete panel.dataset.cell;
      const table=element('table');
      table.ariaLabel=name;
      const header=table.createTHead().insertRow();
      header.append(element('th'));
      const end=Math.min(col+20,Math.max(12,sheet.width));
      for(let c=col;c<end;c++)header.append(element('th',columnName(c)));
      const body=table.createTBody();
      for(let r=row;r<Math.min(row+80,Math.max(24,sheet.height));r++){
        const line=body.insertRow();
        line.append(element('th',String(r+1)));
        for(let c=col;c<end;c++){
          const td=line.insertCell();
          const value=sheet.cell(r,c);
          td.textContent=value;
          td.dataset.cell=columnName(c)+(r+1);
          if(value)td.title=value;
          if(/^[$€£]?[-+]?[\d,.]+%?$/.test(value))td.className='is-numeric';
          if(focus && r>=first.r && r<=last.r && c>=first.c && c<=last.c){
            td.setAttribute('aria-selected','true');
            if(first.r===last.r && first.c===last.c)panel.dataset.cell=td.dataset.cell;
          }
        }
      }
      scroll.replaceChildren(table);
      scroll.scrollTo(0,0);
      tabs.replaceChildren();
      for(const tab of book.names){
        const pick=button(tab,()=>show(tab));
        pick.setAttribute('aria-pressed',String(tab===name));
        tabs.append(pick);
      }
      function move(label,icon,enabled,dr,dc){
        if(!enabled)return;
        tabs.append(ribbonTool(label,icon,()=>{row=Math.max(0,row+dr);col=Math.max(0,col+dc);paint();}));
      }
      move('Previous rows','previous',row>0,-80,0);
      move('Next rows','next',row+80<sheet.height,80,0);
      move('Previous columns','previous',col>0,0,-20);
      move('Next columns','next',col+20<sheet.width,0,20);
      fit();
    }
    paint();
  }
  scroll.addEventListener('click',event=>{
    const cell=event.target.closest('td[data-cell]');
    if(!cell)return;
    for(const marked of scroll.querySelectorAll('[aria-selected]'))marked.removeAttribute('aria-selected');
    cell.setAttribute('aria-selected','true');
    panel.dataset.cell=cell.dataset.cell;
  });
  show(selected);
}

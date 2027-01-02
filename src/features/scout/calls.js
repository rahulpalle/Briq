// Calls live in saved Scout chats. Read the existing voice turns and their
// replies directly, without creating another transcript or copying files.
function createCallsPage(page,{start,leave,refresh,dismissSidebar,buttonFor,signal}){
  const groups=[
    ['Pinned','pin'],['Starred','star'],['Recents','recent'],
    ['Scheduled','calendar'],['Transcripts','doc'],['Artifacts','folder'],
    ['Archived','archive'],['Deleted','trash'],['Tags','tag']
  ];
  let section='';
  const back=buttonFor('Back to Calls','back',home);
  const launch=buttonFor('Call Scout','phone',start);
  launch.id='scout-call-start';
  launch.append('Call Scout');
  const heading=element('h1');
  heading.ariaLabel='Calls';
  heading.append(outlineIcon('callScout'));
  const content=element('div','','calls-content');
  function home(){
    section='';
    page.replaceChildren(heading,launch);
    refresh();
    page.focus({preventScroll:true});
  }
  function show(label){
    if(page.hidden){
      // Keep a running call available while browsing saved calls.
      $('scout-voice').querySelector('.voice-back').click();
      page.hidden=false;
    }
    section=label;
    dismissSidebar();
    if(!label)return home();
    page.replaceChildren(back,content);
    draw();
    refresh();
    page.focus({preventScroll:true});
  }
  function navigation(ui){
    const menu=ui.disclosure('New','plus');
    const call=menu.item('Call','phone',start);
    call.parentElement.classList.add('sidebar-create-menu');
    menu.item('Schedule','calendar',()=>{
      show('Scheduled');
      const when=new Date(Math.ceil((Date.now()+30*60000)/1800000)*1800000);
      edit({type:'event',scoutCall:true,title:'Call Scout',when:calendarTime(when),end:calendarTime(new Date(+when+1800000))});
    });
    ui.item('Brief','callScout',()=>show(''),!section && !page.hidden);
    for(const [label,icon] of groups){
      const entry=ui.item(label,icon,()=>show(label),section===label);
      if(label==='Scheduled')entry.style.marginBlockStart='12px';
    }
  }
  function edit(record){
    editRecord(record);
    $('file-action-dialog').addEventListener('close',draw,{once:true,signal});
  }
  function row(label,icon,info,open){
    const line=element('div','','calls-row');
    const link=button('',open,'calls-link');
    link.append(outlineIcon(icon),element('span',label));
    link.title=label;
    if(info)link.append(element('small',info));
    line.append(link);
    content.append(line);
    return line;
  }
  function openFile(file){
    const current=files.find(item=>item.id===file.id && !item.trash);
    if(!current)return draw();
    leave();
    openWorkspaceFile(current);
  }
  function fileRow(file,icon,open=()=>openFile(file)){
    const line=row(file.name,icon,messageListTimestamp(libraryFileTime(file)),open);
    line.classList.add('calls-file-row');
    if(file.trash)return;
    const actions=[];
    for(const [field,label] of [['tabPinned','Pin'],['starred','Star']]){
      actions.push(button(file[field]?'Un'+label.toLowerCase():label,()=>{
        save(files.map(f=>f.id===file.id?{...f,[field]:!f[field]}:f));
        draw();
      }));
    }
    actions.push(button('Edit tags',()=>{
      editWorkspaceTags(file.id);
      $('file-action-dialog').addEventListener('close',draw,{once:true,signal});
    }),button('Open chat',()=>openFile(file)));
    const [trigger,menu]=spaceFileOptions(file.name,actions);
    line.append(trigger,menu);
  }
  function turns(chat){
    const prompts=new Set(chat.content.filter(m=>m.role==='user' && m.scoutCall===true).map(m=>m.id).filter(Boolean));
    return chat.content.filter(m=>m.role==='user'?m.scoutCall===true:m.role==='assistant' && prompts.has(m.replyTo));
  }
  function transcript(chat){
    back.onclick=draw;
    back.title=back.ariaLabel='Back to '+section;
    content.replaceChildren(element('h2',chat.name));
    for(const m of turns(chat)){
      const entry=element('article');
      entry.append(element('strong',m.role==='user'?'You':'Scout'),element('p',m.text));
      content.append(entry);
    }
    content.scrollTop=0;
  }
  function draw(){
    if(!section || signal.aborted)return;
    back.onclick=home;
    back.title=back.ariaLabel='Back to Calls';
    content.replaceChildren(element('h2',section));
    content.scrollTop=0;
    const archive=new Set(files.filter(f=>f.archiveFolder && !f.trash).map(f=>f.id));
    const chats=recentNavFiles(files.filter(f=>isScoutCallChat(f) &&
      (section==='Deleted'?f.trash?.root===f.id:!f.trash && archive.has(f.parent)===(section==='Archived'))));
    if(section==='Scheduled'){
      for(const item of localRecordsFor('Scheduled').filter(r=>r.scoutCall===true)){
        const {date,time}=scheduleTimeParts(item);
        const line=row(item.title,'calendar',date+' · '+time,()=>edit(item));
        line.append(buttonFor('Call Scout','phone',start));
      }
    }else if(section==='Artifacts'){
      const seen=new Set();
      const byId=new Map(files.filter(f=>!f.trash && f.type!=='Chat').map(f=>[f.id,f]));
      for(const chat of chats)for(const m of turns(chat)){
        if(m.role!=='assistant')continue;
        for(const link of [...(m.links || []),...(m.changes || [])]){
          const file=byId.get(link.id);
          if(file && !seen.has(file.id)){
            seen.add(file.id);
            row(file.name,types[file.type]?.[0] || 'doc',chat.name,()=>openFile(file));
          }
        }
        if(m.visualPlan)row(chat.name,'folder','Open in chat',()=>openFile(chat));
      }
    }else if(section==='Tags'){
      for(const tag of workspaceTagOptions(chats)){
        const tagged=chats.filter(f=>workspaceFileTags(f).some(t=>t.toLowerCase()===tag.toLowerCase()));
        row(tag,'tag',String(tagged.length),()=>{
          back.onclick=draw;
          back.title=back.ariaLabel='Back to Tags';
          content.replaceChildren(element('h2',tag));
          for(const file of tagged)fileRow(file,'phone');
        });
      }
    }else for(const file of chats){
      if(section==='Pinned' && !file.tabPinned || section==='Starred' && !file.starred)continue;
      if(section==='Deleted')row(file.name,'trash','Restore',()=>{restoreFile(file);draw();});
      else if(section==='Transcripts')fileRow(file,'doc',()=>transcript(file));
      else fileRow(file,'phone');
    }
    if(content.childElementCount===1){
      const empty={Pinned:'No pinned calls',Starred:'No starred calls',Recents:'No recent calls',
        Scheduled:'No scheduled calls',Transcripts:'No transcripts yet',Artifacts:'No call artifacts yet',
        Archived:'No archived calls',Deleted:'No deleted calls',Tags:'No call tags yet'};
      content.append(element('p',empty[section],'calls-empty'));
    }
  }
  window.addEventListener('storage',e=>{
    if(e.key===recordsKey || e.key==='synchronous.files')draw();
  },{signal});
  return {
    home,navigation,
    get section(){return section;},
    restore(label){
      if(groups.some(([name])=>name===label))show(label);
      else home();
    }
  };
}

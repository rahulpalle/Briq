// Keep live archives separate from deleted files and their permanent-delete actions.
const trashViews=(()=>{
  const savedPagesKey='briq.savedPages';
  function readSavedPages(){
    try{
      const rows=JSON.parse(workspaceStorage.getItem(savedPagesKey));
      if(Array.isArray(rows))return rows.filter(row=>typeof row?.params==='string' && typeof row.title==='string');
    }catch{}
    return [];
  }
  const section=value=>['archived','recent'].includes(value)?value:'';
  const matches=file=>file.trash?.root===file.id &&
    (library.trashSection!=='recent' || file.trash.at>=Date.now()-30*86400000);
  function navigation(ui){
    const active=library.trashSection || '';
    const kinds=new Set(files.filter(matches).map(file=>file.type));
    for(const [key,label,icon] of [['','All deleted items','trash'],['recent','Recently deleted','recent'],['archived','Archived','archive']]){
      ui.item(label,icon,()=>navigate('Trash',null,null,null,{section:key}),view==='Trash' && active===key && !library.type);
    }
    if(active==='archived')return;
    if(kinds.size)ui.section('File types');
    for(const type of kinds){
      const [icon,label]=types[type] || ['doc',type];
      ui.item(label,icon,()=>{
        library.type=type;
        render();
        window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Trash'}));
      },view==='Trash' && library.type===type);
    }
  }
  function refresh(){
    if(view==='Trash' && library.trashSection==='archived' && !activeEditor)renderArchive($('local-workspace'));
  }
  window.addEventListener('storage',event=>{if(event.key===savedPagesKey)refresh()});
  function renderArchive(host){
    const {heading,toolRow,empty,action}=workspaceTools;
    const page=element('section','','tool-page');
    page.ariaLabel='Archived';
    host.replaceChildren(page);
    heading(page,'Archived');
    const folders=new Set(files.filter(f=>f.archiveFolder && !f.trash).map(f=>f.id));
    const items=files.filter(f=>!f.trash && (folders.has(f.parent) || f.note?.archived)).sort((a,b)=>b.updated-a.updated);
    const pages=readSavedPages().filter(row=>row.archived);
    if(!items.length && !pages.length)empty(page,'archive','Nothing archived yet','Archived files, chats, notes and saved pages appear here.');
    const rows=element('div','','space-file-list');
    if(library.spaceSection==='archived')page.append(rows);
    function archivedRow(file,open,unarchive){
      const [trigger,panel]=spaceFileOptions(file.name,[button('Open',open),button('Unarchive',unarchive)]);
      const {row}=spaceFileRow(file,open,{actions:trigger});
      row.append(panel);
      rows.append(row);
    }
    for(const file of items){
      const open=()=>isContainer(file)?navigate('Home',file.id):openWorkspaceFile(file);
      const unarchive=()=>{
        const next={...file,updated:Date.now()};
        if(folders.has(file.parent)){
          const original=files.find(f=>f.id===file.archiveParent && !f.trash && isContainer(f));
          next.parent=original && !fileTree(file).some(f=>f.id===original.id)?original.id:null;
          delete next.archiveParent;
        }
        if(file.note?.archived)next.note={...file.note,archived:false};
        save(files.map(f=>f.id===file.id?next:f));
      };
      if(library.spaceSection==='archived')archivedRow(file,open,unarchive);
      else toolRow(page,types[file.type]?.[0] || 'doc',file.name,file.type,open,action('Unarchive',unarchive,'archive'));
    }
    for(const row of pages){
      const unarchive=()=>{
        const rest=readSavedPages().flatMap(item=>item.id!==row.id?[item]:item.starred?[{...item,archived:false}]:[]);
        try{workspaceStorage.setItem(savedPagesKey,JSON.stringify(rest));refresh();}
        catch{workspaceAlert('Could not update saved pages.');}
      };
      const open=()=>scoutHost().openSavedWorkspacePage(row);
      if(library.spaceSection==='archived')archivedRow({...row,name:row.title,type:'Saved page'},open,unarchive);
      else toolRow(page,'globe',row.title,'Saved page',open,action('Unarchive',unarchive,'archive'));
    }
  }
  return {section,matches,navigation,renderArchive,savedPagesKey,readSavedPages,refresh};
})();

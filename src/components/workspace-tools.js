// Only the selected section and record are specific to a tab.
const workspaceTools=(()=>{
  const tools={
    Code:{
      icon:'code',detail:'snippet',create:'New snippet',add:()=>openWorkspaceFile(create('Snippet'),true),
      sections:[['','All snippets','code'],['recent','Recents','recent'],['starred','Starred','star'],...codeTools.sections],
      details:['deployments','review','preview','issues'],store:codeTools.store
    },
    Simulations:simulations.tool,
    Agents:agentTools.tool,
    Organizations:{
      icon:'building',detail:'company',create:'New organization',add:()=>editOrganization(),
      sections:[['','All organizations','building'],['teams','Teams','people'],['members','Members','profile'],
        ['roles','Roles','shield'],['projects','Projects','project'],['status','Status','chart'],['audit','Audit','recent']]
    }
  };
  let section='',id=null;
  function restore(name,state){
    const tool=tools[name];
    if(name==='Organizations' && ['contacts','deals','people'].includes(state?.section))state={section:{contacts:'teams',deals:'status',people:'members'}[state.section]};
    if(tool.aliases && Object.hasOwn(tool.aliases,state?.section))state={section:tool.aliases[state.section]};
    const detail=tool.detail && state?.section===tool.detail && state.id;
    section=detail?tool.detail:tool.sections.find(([key])=>key===state?.section)?.[0] || '';
    id=detail || (tool.details?.includes(section) && state?.id) || null;
  }
  function go(section='',id=null){
    navigate(view,null,null,null,{section,id});
  }
  function snippets(){
    return files.filter(file=>file.type==='Snippet' && !file.trash);
  }
  function createOptions(page){
    const tool=tools[page];
    if(tool.createMenu)return tool.createMenu();
    return page==='Code'?[['Snippet','code',tool.add],['Issue','issue',()=>codeTools.editIssue()]]:
      [['Organization','building',tool.add]];
  }
  function navigation(ui,page=view){
    const tool=tools[page];
    const menu=ui.disclosure('New','plus');
    const options=createOptions(page);
    for(const option of options)menu.item(...option).closest('details').classList.add('sidebar-create-menu');
    for(const [key,label,icon,group] of tool.sections){
      const row=ui.item(label,icon,()=>go(key),page===view && (section===key || (['Simulations','Agents'].includes(page) && !key && section===tool.detail)));
      if(group)row.classList.add('tool-group-start');
    }
    if(tool.createMenu)return;
    const code=page==='Code';
    let items;
    try{
      items=code?recentNavFiles(snippets()):crmSorted(crmRead().filter(item=>item.kind==='company'));
    }catch{return;} // The page displays the storage error.
    if(items.length){
      ui.section(code?'Snippets':'Directory');
      for(const item of items)ui.item(item.name,tool.icon,()=>go(tool.detail,item.id),page===view && section===tool.detail && item.id===id);
    }
  }
  function action(title,run,icon){
    const control=button(title,run,'tool-action');
    if(icon)control.prepend(outlineIcon(icon));
    return control;
  }
  function heading(page,title,...controls){
    const header=element('header','','tool-header');
    header.append(element('h2',title),...controls);
    page.append(header);
  }
  function empty(host,icon,title,description,control){
    const box=element('div','','tool-empty');
    box.append(outlineIcon(icon),element('h3',title),element('p',description));
    if(control)box.append(control);
    host.append(box);
  }
  function listPage(page,items,searchText,row,description){
    const tool=tools[view];
    const title=tool.sections.find(([key])=>key===section)[1];
    const search=element('input');
    search.type='search';
    search.ariaLabel=search.placeholder=view==='Code'?'Search snippets':'Search organizations';
    const [find,field]=agendaSearch(search);
    heading(page,title,action(tool.create,tool.add,'plus'),find);
    const list=element('div','','tool-rows');
    page.append(field,list);
    function draw(){
      list.replaceChildren();
      const query=search.value.trim().toLowerCase();
      const matches=query?items.filter(item=>searchText(item).toLowerCase().includes(query)):items;
      if(!matches.length){
        if(query)empty(list,'find','No matches','Try a different search.');
        else {
          const emptyTitles={recent:'No recent snippets',starred:'No starred snippets',teams:'No teams yet',members:'No members yet',roles:'No roles yet',projects:'No linked projects'};
          if(!section && view==='Code')list.append(emptyPanel('code','No snippets yet','Create a snippet to start coding.'));
          else if(!section && view==='Organizations')list.append(emptyPanel('building','No organizations yet','Create an organization to get started.'));
          else empty(list,tool.icon,emptyTitles[section] || (view==='Code'?'No snippets yet':'No organizations yet'),description);
        }
        return;
      }
      for(const item of matches)list.append(row(item));
    }
    search.oninput=draw;
    draw();
  }
  function itemRow(item,summary,meta,...controls){
    const tool=tools[view];
    const row=element('div','','tool-row');
    const open=button('',()=>go(tool.detail,item.id),'tool-open');
    open.ariaLabel=item.name;
    const text=element('span');
    text.append(element('strong',item.name));
    if(summary)text.append(element('small',summary));
    open.append(outlineIcon(tool.icon),text,element('small',meta));
    row.append(open,...controls);
    return row;
  }
  function toolRow(host,icon,label,description,open,...controls){
    const row=element('div','','tool-row');
    const main=open?button('',open,'tool-open'):element('div','','tool-open');
    const text=element('span');
    text.append(element('strong',label));
    if(description)text.append(element('small',description));
    main.append(outlineIcon(icon),text);
    if(open)main.ariaLabel=label;
    row.append(main,...controls);
    host.append(row);
    return row;
  }
  function renderCode(page){
    const all=snippets();
    if(codeTools.sections.some(([key])=>key===section))return codeTools.render(page,section,id,all);
    if(!id){
      const recent=recentNavFiles(all);
      const items=section==='starred'?recent.filter(f=>f.starred):section==='recent'?recent.slice(0,10):all.sort((a,b)=>libraryCollator.compare(a.name,b.name));
      listPage(page,items,file=>file.name+' '+file.content,file=>{
        const preview=file.content.trim().split('\n',1)[0] || 'Empty snippet';
        return itemRow(file,preview,new Date(file.updated).toLocaleDateString(),actionTrigger(file));
      },section==='starred'?'Star a snippet from its actions menu.':'Create a snippet to save reusable code in Space.');
      return;
    }
    const file=all.find(f=>f.id===id);
    if(!file)return empty(page,'code','Snippet unavailable','It may have moved to Trash.',action('All snippets',()=>go()));
    const copy=action('Copy',async()=>{
      try{
        await navigator.clipboard.writeText(file.content);
        copy.lastChild.textContent='Copied';
        setTimeout(()=>{copy.lastChild.textContent='Copy'},1600);
      }
      catch{workspaceAlert('Could not copy the snippet. Select the code and copy it manually.');}
    },'copy');
    heading(page,file.name,action('Edit',()=>openWorkspaceFile(file),'draft'),copy,
      action('Download',()=>downloadFile(file.name,'text/plain;charset=utf-8',file.content),'sheetDownload'),actionTrigger(file));
    const pre=element('pre','','tool-code');
    pre.tabIndex=0;
    pre.append(element('code',file.content));
    page.append(pre);
    const controls=element('div','','tool-controls');
    for(const [key,title,icon] of codeTools.sections.filter(([key])=>['review','preview'].includes(key))){
      controls.append(action(title,()=>go(key,file.id),icon));
    }
    controls.append(action('New issue',()=>codeTools.editIssue(file),'issue'),action('Create local deployment',()=>codeTools.deploy(file),'deploy'));
    page.append(controls);
  }

  function editOrganization(company){
    crmEditor('company',company?.id,{},(_,key)=>go('company',key));
  }
  function renderOrganizations(page){
    const records=crmRead();
    const directory=new Map();
    for(const record of records){
      if(record.kind==='company')directory.set(record.id,{...record,people:[],deals:[],open:0});
    }
    for(const record of records){
      const org=directory.get(record.companyId);
      if(!org)continue;
      if(record.kind==='person')org.people.push(record);
      if(record.kind==='deal'){
        org.deals.push(record);
        if(!['Won','Lost'].includes(record.stage))org.open++;
      }
    }
    if(!id){
      const organizations=crmSorted([...directory.values()]);
      if(section){
        const rows=[];
        const linked=new Map(files.filter(file=>!file.trash).map(file=>[file.id,file]));
        for(const org of organizations){
          const add=(name,summary,meta='')=>rows.push({id:org.id,name,summary,meta});
          const people=crmSorted(org.people);
          if(section==='teams' && people.length)add(org.name,people.map(p=>p.name).join(', '));
          if(section==='members' || section==='roles'){
            for(const person of people){
              const role=org.deals.some(d=>d.personId===person.id)?'Deal contact':'Contact';
              if(section==='roles')add(role,person.name,org.name);
              else add(person.name,person.email,org.name);
            }
          }
          if(section==='projects'){
            const projects=new Set();
            for(const record of [org,...people,...org.deals]){
              const file=linked.get(record.fileId);
              const project=linked.get(file?.parent);
              if(project?.type==='Folder')projects.add(project);
            }
            for(const project of projects)add(project.name,org.name);
          }
          if(section==='status')add(org.name,org.deals.map(d=>d.name+' · '+d.stage).join(', ') || 'No deals',org.open+' open');
          if(section==='audit'){
            const issues=[];
            if(!org.domain)issues.push('Missing domain');
            if(!people.length)issues.push('No contacts');
            if(people.some(p=>!p.email))issues.push('Missing contact email');
            if(org.fileId && !linked.has(org.fileId))issues.push('Linked file unavailable');
            add(org.name,issues.join(' · ') || 'No issues found');
          }
        }
        listPage(page,rows,row=>[row.name,row.summary,row.meta].join(' '),
          row=>itemRow(row,row.summary,row.meta),
          section==='projects'?'Link a file in a project folder to an organization, contact or deal.':'Add contacts to an organization in CRM.');
        return;
      }
      const items=organizations;
      const count=(n,label)=>n+' '+label+(n===1?'':'s');
      listPage(page,items,org=>[org.name,org.domain,org.notes,...org.people.map(p=>p.name)].join(' '),
        org=>itemRow(org,org.domain,count(org.people.length,'contact')+' · '+count(org.open,'open deal')),
        'Organizations share company records with CRM.');
      return;
    }
    const org=directory.get(id);
    if(!org)return empty(page,'building','Organization unavailable','This company may have been deleted.',action('All organizations',()=>go()));
    const [more,menu]=toolbarMore('Organization actions',[
      ['Delete organization',()=>crmDelete(org,records,()=>go())]
    ]);
    const openCRM=openInIcon(button('Open in CRM',()=>crmNavigate('company',org.id)));
    heading(page,org.name,action('Edit organization',()=>editOrganization(org),'draft'),openCRM,more,menu);
    if(org.domain)page.append(element('p',org.domain,'tool-domain'));
    if(org.notes)page.append(element('p',org.notes,'tool-notes'));
    if(org.fileId){
      const file=files.find(f=>f.id===org.fileId && !f.trash);
      page.append(file?action(file.name,()=>openWorkspaceFile(file),'link'):element('p','Linked file unavailable'));
    }
    function related(title,items,kind){
      const person=kind==='person';
      const block=element('section','','tool-related');
      const label=person?'Add contact':'Add deal';
      heading(block,title,action(label,()=>crmEditor(kind,null,{companyId:org.id},()=>go('company',org.id)),'plus'));
      if(!items.length)block.append(element('p',person?'No contacts yet.':'No deals yet.'));
      for(const record of crmSorted(items)){
        const link=button('',()=>crmNavigate(kind,record.id),'tool-relation');
        const info=person?record.email:[record.stage,crmDealValue(record)].filter(Boolean).join(' · ');
        link.append(outlineIcon(crmKinds[kind].icon),element('span',record.name),element('small',info));
        block.append(link);
      }
      page.append(block);
    }
    related('Contacts',org.people,'person');
    related('Deals',org.deals,'deal');
  }
  function render(host){
    const page=element('section','','tool-page');
    page.ariaLabel=workspaceViewLabel(view);
    host.replaceChildren(page);
    try{
      if(view==='Code')renderCode(page);
      else if(view==='Simulations')simulations.render(page,section,id);
      else if(view==='Agents')agentTools.render(page,section,id);
      else renderOrganizations(page);
    }catch(error){page.replaceChildren(element('p','Unable to open '+view+'. '+error.message));}
    window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:view}));
  }
  function refresh(key){
    if(typeof view==='undefined' || !has(view) || activeEditor || folder)return;
    if(view==='Agents' && agentTools.observes(key))return render($('local-workspace'));
    const source=view==='Organizations'?crmStorageKey():tools[view].store.key;
    if(key===null || key===source)render($('local-workspace'));
  }
  window.addEventListener('storage',event=>refresh(event.key));
  window.addEventListener('workspace-tool-updated',event=>refresh(event.detail));
  const has=name=>Object.hasOwn(tools,name);
  return {has,createOptions,action,heading,empty,toolRow,go,selection:name=>has(name)?{section,id}:null,restore,navigation,render};
})();

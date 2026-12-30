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
    Organizations:window.briqIdentity?{
      icon:'building',detail:'organization',create:'New organization',add:()=>go('new'),
      sections:[['','All organizations','building'],['organization','Overview','chart'],['members','Members','profile'],
        ['invitations','Invitations','mail'],['teams','Teams','people'],['roles','Roles','shield'],
        ['audit','Audit log','recent',true],['settings','Settings','settings'],['new','New organization','plus']],
      details:['members','invitations','teams','roles','audit','settings']
    }:{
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
      const admin=page==='Organizations' && window.briqIdentity;
      if(admin && (key==='new'||(!id && key)))continue;
      if(admin && id && window.briqAdminAccess?.[id]===false && ['audit','invitations'].includes(key))continue;
      const row=ui.item(label,icon,()=>go(key,admin&&key?id:null),page===view && (section===key || (['Simulations','Agents'].includes(page) && !key && section===tool.detail)));
      if(group)row.classList.add('tool-group-start');
    }
    if(tool.createMenu || (page==='Organizations' && window.briqIdentity))return;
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

  function renderMemberships(page){
    page.classList.add('org');
    const selected=id,mode=section,me=window.briqIdentity.id;
    const node=(cls,...children)=>{
      const el=element('div','',cls);
      el.append(...children.filter(Boolean));
      return el;
    };
    const text=(value,tag='span')=>element(tag,String(value));
    const btn=action;
    function line(label,detail,...controls){
      const row=node('tool-row');
      const copy=element('span');
      copy.append(text(label,'strong'));
      if(detail)copy.append(text(detail,'small'));
      row.append(node('tool-open',copy),...controls);
      return row;
    }
    const role=m=>m.owner?'Owner':m.admin?'Admin':m.roleName||'Member';
    const date=value=>new Date(value).toLocaleString(undefined,{month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit'});
    const field=(placeholder,type='text')=>{
      const el=element('input');
      el.type=type;el.placeholder=el.ariaLabel=placeholder;el.required=true;el.maxLength=200;
      return el;
    };
    function select(label,options,current){
      const el=element('select');
      el.ariaLabel=label;
      for(const [value,name] of options)el.add(new Option(name,value));
      if(current)el.value=current;
      return el;
    }
    function form(label,fields,submit){
      return action(label,()=>{
        const dialog=element('dialog','','workspace-dialog organization-dialog');
        dialog.ariaLabel=label;
        const editor=element('form');
        editor.append(text(label,'h2'));
        if(label==='Invite')editor.append(text('Enter the email of a verified Briq account. The invitation will appear in Organizations.','p'));
        for(const input of fields){
          const caption=text(input.ariaLabel,'label');
          caption.append(input);
          editor.append(caption);
        }
        const accept=element('button',label);
        accept.type='submit';
        editor.append(node('',button('Cancel',()=>dialog.close()),accept));
        editor.onsubmit=e=>{
          e.preventDefault();
          const values=fields.map(f=>f.value.trim());
          if(values.some(v=>!v))return;
          dialog.close();
          submit(...values);
        };
        dialog.append(editor);
        document.body.append(dialog);
        dialog.onclose=()=>{
          dialog.remove();
          if(mode==='new' && !busy && page.isConnected)go('');
        };
        dialog.showModal();
        fields[0].focus();
      },label==='Rename'?'draft':'plus');
    }
    function alertUser(message){
      page.querySelector('[role=alert]')?.remove();
      const error=element('p',message,'org-error');
      error.role='alert';
      page.prepend(error);
      error.scrollIntoView({block:'nearest'});
    }
    let busy=false;
    async function request(op='list',org=selected,input=''){
      if(busy || !page.isConnected)return;
      busy=true;
      page.setAttribute('aria-busy','true');
      try{
        const rows=await window.briqOrganizations(op,org,typeof input==='object'?JSON.stringify(input):input);
        if(!page.isConnected)return;
        if(op==='leave' && activeOrganization?.id===org)return switchBriqWorkspace(null);
        if(op==='rename' && activeOrganization?.id===org)return location.reload();
        if(op==='create'||op==='leave'||op==='decline')return go('');
        if(op==='accept')return go('organization',org);
        draw(rows);
      }catch(error){
        if(!page.isConnected)return;
        if(op==='list')page.replaceChildren(btn('Retry',()=>request()));
        const known=['Role still assigned','Role unavailable','Invalid permissions','Owner required','Verified account required','Already invited or joined','Invitation unavailable','Membership required','Owner or admin required','Member unavailable','Item unavailable','Transfer ownership first'];
        alertUser(error?.code==='23505'?'That name is already in use.':error?.code==='PGRST202'?'Organizations needs a database update.':
          known.includes(error?.message)?error.message+'.':op==='list'?'Could not load organizations. Try again.':'Could not save this change. Refresh and check your access.');
      }finally{busy=false;page.removeAttribute('aria-busy');}
    }
    function draw(rows){
      page.replaceChildren();
      const joined=rows.filter(o=>o.accepted);
      const current=joined.find(o=>o.id===selected);
      window.briqOrganizationDirectory=joined.map(({id,name})=>({id,name}));
      const incoming=rows.filter(o=>!o.accepted);
      const refresh=ribbonTool('Refresh','refresh',()=>request());
      const title=(name,...controls)=>heading(page,name,...controls.filter(Boolean));
      const toolbar=()=>page.querySelector('.tool-header');
      const subsection=label=>{
        const group=node('tool-related');
        heading(group,label);
        page.append(group);
      };
      function create(){
        const name=field('Organization name');name.maxLength=80;
        return form('New organization',[name],value=>request('create',null,value));
      }
      function filter(items,placeholder,render){
        const input=field(placeholder,'search');
        const list=node('tool-rows');
        const update=()=>{
          const visible=items.filter(x=>[x.email,x.name,x.title,x.status].join(' ').toLowerCase().includes(input.value.toLowerCase()));
          list.replaceChildren(...visible.map(render));
          if(!visible.length && input.value)empty(list,'find','No matches','Try a different search.');
        };
        input.oninput=update;
        const [find,search]=agendaSearch(input);
        toolbar().append(find);
        toolbar().after(search);
        page.append(list);update();
      }
      if(!current){
        const add=create();
        title('All organizations',add);
        if(selected)page.append(text('This organization is unavailable. Choose another workspace.','p'));
        if(incoming.length)subsection('Invitations');
        for(const o of incoming)page.append(line(o.name,'Invited by '+o.inviter,
          btn('Decline',()=>request('decline',o.id)),btn('Accept',()=>request('accept',o.id))));
        if(!joined.length && !incoming.length)page.append(emptyPanel('building','No organizations yet','Create an organization to get started.'));
        if(incoming.length && joined.length)subsection('Your organizations');
        filter(joined,'Search organizations',o=>{
          const count=o.members.filter(m=>m.accepted).length;
          return itemRow(o,count+' member'+(count===1?'':'s'),role(o));
        });
        if(mode==='new')add.click();
        return;
      }
      const o=current,manager=o.owner||o.admin;
      window.briqAdminAccess={...window.briqAdminAccess,[o.id]:Boolean(manager)};
      window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:'Organizations'}));
      const members=o.members.filter(m=>m.accepted),pending=o.members.filter(m=>!m.accepted);
      const items=o.items||[],of=kind=>items.filter(i=>i.kind===kind);
      const person=uid=>members.find(m=>m.id===uid)?.email||'Former member';
      const save=(op,value)=>request(op,o.id,value);
      const open=key=>go(key,o.id);
      const switcher=select('Manage organization',[...joined.map(x=>[x.id,x.name]),['all','All organizations']],o.id);
      switcher.onchange=()=>switcher.value==='all'?go(''):go('organization',switcher.value);
      const header=(name,...controls)=>title(name,switcher,...controls);
      const invite=()=>{const email=field('Briq account email','email');email.maxLength=254;
        if(o.owner&&choices.length){
          const level=select('Starting role',[['member','Member'],...choices]);
          return form('Invite',[email,level],(email,role)=>role==='member'?save('invite',email):save('invite-role',{email,role}));
        }
        return form('Invite',[email],value=>save('invite',value));};
      const confirmed=(label,question,fn)=>btn(label,async()=>{
        if(await workspaceConfirm(typeof question==='function'?question():question,label))fn();
      });
      const roles=o.roles||[],choices=roles.map(r=>[r.id,r.name]);
      function accessDialog(entry,inspect=false){
        const dialog=element('dialog','','workspace-dialog organization-dialog org-access');
        const editor=element('form'),name=field('Role name'),inputs=new Map();
        name.maxLength=60;
        name.value=entry?.name||'';
        const label=inspect?'Effective access':entry?'Edit role':'Create role';
        dialog.ariaLabel=label;
        editor.append(text(label,'h2'));
        if(inspect){
          const grants=of('team').filter(t=>t.roleId&&t.people.includes(entry.id)).map(t=>t.title);
          editor.append(text(entry.email,'strong'),text([role(entry),...grants].join(' · '),'p'));
        }else{
          editor.append(name);
          const preset=select('Permission preset',[['','Custom access'],['0','No access'],['1','View shared data'],['2','Full app access']]);
          preset.onchange=()=>{
            if(!preset.value)return;
            for(const input of inputs.values())input.value=preset.value==='1'&&input.options.length===2?'0':preset.value;
          };
          editor.append(preset);
          editor.onchange=e=>{if(e.target!==preset&&e.target!==name)preset.value='';};
        }
        const body=element('section');
        for(const [heading,apps,levels] of [
          ['Shared data',{folders:'Folders, projects & tasks',files:'Shared files',events:'Calendar',meetings:'Meetings',messages:'Messages',crm:'CRM'},['No access','View','Edit']],
          ['Workspace apps',{Doc:'Docs',Sheet:'Sheets',Slide:'Slides',Note:'Notes',Drawing:'Drawings',Chart:'Charts',Form:'Forms',Database:'Databases',PDF:'PDFs',Snippet:'Code & snippets',Email:'Mail',Scout:'Scout & chats',Agents:'Agents & skills',Simulations:'Simulations',Plugins:'Plugins',Activity:'Activity'},['Off',null,'On']]
        ]){
          body.append(text(heading,'h3'));
          if(!levels[1])body.append(text('Controls app use in this workspace. Local files stay on this device.','p'));
          for(const [key,title] of Object.entries(apps)){
            const level=entry?.permissions?.[key]??0;
            const row=text(title,'label');
            const input=select(title,levels.map((v,i)=>[String(i),v]).filter(a=>a[1]),String(level));
            inputs.set(key,input);
            row.append(inspect?text(levels[level]):input);
            body.append(row);
          }
        }
        const actions=node('',button(inspect?'Done':'Cancel',()=>dialog.close()));
        if(!inspect){
          const submit=element('button',entry?'Save changes':'Create role');
          submit.type='submit';actions.append(submit);
          editor.onsubmit=e=>{
            e.preventDefault();
            if(!name.value.trim()||/^(owner|member|admin)$/i.test(name.value.trim())){
              name.setCustomValidity('Choose a unique name other than Owner, Member or Admin.');
              name.reportValidity();return;
            }
            dialog.close();
            save('save-role',{role:entry?.id,name:name.value.trim(),permissions:Object.fromEntries([...inputs].map(([key,input])=>[key,Number(input.value)]))});
          };
          name.oninput=()=>name.setCustomValidity('');
        }
        editor.append(body,actions);dialog.append(editor);document.body.append(dialog);
        dialog.onclose=()=>dialog.remove();dialog.showModal();
      }
      function memberRow(m){
        const controls=[];
        if(m.accepted&&m.permissions)controls.push(btn('Access',()=>accessDialog(m,true)));
        if(o.owner&&!m.owner&&o.roles){
          const current=m.admin?'admin':m.roleId||'';
          const choose=select('Role for '+m.email,[['','Member'],...choices,...(m.accepted?[['admin','Admin']]:[])],current);
          choose.onchange=async()=>{
            const value=choose.value;choose.value=current;
            if(value==='admin'){
              if(await workspaceConfirm('Give '+m.email+' full app and team management access?','Make admin'))save('promote',m.id);
            }else save('member-role',{member:m.id,role:value});
          };
          controls.push(choose);
        }
        if(manager && !m.owner && (o.owner||!m.admin))controls.push(confirmed(m.accepted?'Remove':'Revoke invite','Remove '+m.email+' from '+o.name+'?',()=>save('remove',m.id)));
        const teams=of('team').filter(t=>t.people.includes(m.id)).map(t=>t.title);
        const row=line(m.email,m.accepted?[role(m),...teams].join(' · '):'Pending',...controls);
        row.firstChild.prepend(outlineIcon('profile'));
        return row;
      }
      if(mode==='organization'){
        header('Overview',btn(activeOrganization?.id===o.id?'Go to workspace':'Open workspace',()=>switchBriqWorkspace(o.id),'home'),manager&&invite(),refresh);
        for(const [key,label,icon,count] of [['members','Members','profile',members.length],['teams','Teams','people',of('team').length],['roles','Roles','shield',3+roles.length]]){
          toolRow(page,icon,label,'',()=>open(key),text(count,'small'));
        }
        if(pending.length){
          subsection('Invitations');
          page.append(...pending.map(memberRow));
        }
        subsection('People');
        page.append(...members.slice(0,4).map(memberRow));
        if(members.length>4)page.append(btn('View all members',()=>open('members')));
        if(manager && of('audit').length){
          subsection('Recent changes');
          for(const entry of of('audit').slice(0,3))toolRow(page,'recent',entry.title,person(entry.author)+' · '+date(entry.time),()=>open('audit'));
        }
        return;
      }
      if(mode==='members'||mode==='invitations'){
        const list=mode==='members'?members:pending;
        header(sectionLabel,manager&&invite(),refresh);
        if(!list.length && manager)page.append(emptyPanel('mail','No pending invitations','Invite someone to join '+o.name+'.'));
        if(list.length)filter(list.map(m=>({...m,name:[role(m),...of('team').filter(t=>t.people.includes(m.id)).map(t=>t.title)].join(' ')})),'Search members by email, team or role',memberRow);
        if(!manager && mode==='invitations')page.append(text('Only owners and admins can manage invitations.','p'));
        return;
      }
      if(!o.items){page.append(text('This section needs the organization workspace database update.','p'));return;}
      if(mode==='roles'){
        header('Roles');
        if(o.owner&&o.roles)toolbar().append(btn('Create role',()=>accessDialog(),'plus'));
        page.append(text('Each person has one base role. Teams can add access. The highest permission for each app wins.','p'));
        for(const [name,detail] of [['Owner','Assign roles, transfer ownership and manage the organization.'],['Admin','Manage invitations, members, teams, shared content and settings.'],['Member','Use all apps and edit shared data. This is the default for new members.']])
          page.append(line(name,detail,text(members.filter(m=>role(m)===name).length)));
        for(const r of roles){
          const people=o.members.filter(m=>m.roleId===r.id).length,teams=of('team').filter(t=>t.roleId===r.id).length;
          const controls=[];
          if(o.owner){
            controls.push(btn('Edit',()=>accessDialog(r)));
            if(!people&&!teams)controls.push(confirmed('Delete','Delete '+r.name+'?',()=>save('delete-role',{role:r.id})));
          }
          page.append(line(r.name,people+' members · '+teams+' teams',...controls));
        }
        subsection('Role assignments');page.append(...members.map(memberRow));return;
      }
      if(mode==='settings'){
        header('Settings');
        subsection('Workspace access');
        page.append(line('Shared according to role','Owners control access to folders and tasks, CRM, events, meetings, messages and shared files.'));
        page.append(line('Private to your workspace on this device','Document drafts, mail drafts and Scout conversations. Share a copy to make a saved Office file available to the organization.'));
        subsection('Organization');
        if(manager){
          const name=field('Organization name');name.value=o.name;name.maxLength=80;
          page.append(line('Organization name',o.name,form('Rename',[name],v=>save('rename',v))));
        }
        if(o.owner){
          const others=members.filter(m=>!m.owner);
          if(others.length){
            const successor=select('New owner',others.map(m=>[m.id,m.email]));
            page.append(text('Transfer ownership','h3'),node('org-row',successor,confirmed('Transfer',()=>'Transfer ownership to '+successor.selectedOptions[0].text+' and become a member?',()=>save('transfer',successor.value))));
          }else page.append(text('Invite another member before transferring ownership.','p'));
        }else page.append(confirmed('Leave organization','Leave '+o.name+' and lose access to shared work?',()=>save('leave','')));
        return;
      }
      const kind=mode==='teams'?'team':'audit';
      if(kind==='audit'&&!manager){header('Audit log');page.append(emptyPanel('shield','Admin access required','Only owners and admins can view this log.'));return;}
      const list=of(kind);
      header(sectionLabel);
      if(kind==='team'&&manager)page.append(text('A team role grants extra access to every person on the team. Removing a person removes those grants.','p'));
      if(kind==='team'&&manager)toolbar().append(form('Create team',[field('Team name')],title=>save('team',{title})));
      if(!list.length){
        page.append(kind==='team'?emptyPanel('people','No teams yet',manager?'Create a team to group members.':'Teams will appear here.'):
          emptyPanel('recent','No activity yet','Changes to this organization will appear here.'));
        return;
      }
      filter(list,'Search '+sectionLabel.toLowerCase(),item=>{
        const controls=[];
        const change=(op,extra={})=>save(op,{id:item.id,...extra});
        if(kind!=='audit'&&(manager||item.author===me))controls.push(confirmed('Delete','Delete this '+kind+' from '+o.name+'?',()=>change('delete')));
        const detail=person(item.author)+' · '+date(item.time);
        const block=node('org-block',line(item.title,detail,...controls));
        if(kind==='team'){
          const people=node('org-row');
          if(manager&&o.roles){
            const name=field('Team name');name.value=item.title;name.maxLength=80;
            people.append(form('Rename',[name],value=>change('rename-team',{name:value})));
            if(o.owner){
              const grant=select('Team role for '+item.title,[['','No additional access'],...choices],item.roleId);
              grant.onchange=()=>change('team-role',{role:grant.value});
              people.append(grant);
            }else people.append(text(roles.find(r=>r.id===item.roleId)?.name||'No additional access'));
          }
          for(const uid of item.people)people.append(manager?btn(person(uid)+' ×',()=>change('unassign',{member:uid})):text(person(uid),'small'));
          const available=members.filter(m=>!item.people.includes(m.id));
          if(manager&&available.length){
            const choose=select('Assign member',[['','Add member…'],...available.map(m=>[m.id,m.email])]);
            choose.onchange=()=>{if(choose.value)change('assign',{member:choose.value});};people.append(choose);
          }
          block.append(people);
        }
        return block;
      });
    }
    const sectionLabel=tools.Organizations.sections.find(([key])=>key===mode)?.[1]||'Overview';
    page.setAttribute('aria-busy','true');
    heading(page,selected?sectionLabel:'All organizations');
    if(window.briqOrganizations)request();
    else{
      window.addEventListener('briq-organizations-ready',()=>request(),{once:true});
      setTimeout(()=>{if(!window.briqOrganizations)request();},8000);
    }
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
      else if(window.briqIdentity)renderMemberships(page);
      else renderOrganizations(page);
    }catch(error){page.replaceChildren(element('p','Unable to open '+view+'. '+error.message));}
    window.dispatchEvent(new CustomEvent('section-navigation-changed',{detail:view}));
  }
  function refresh(key){
    if(typeof view==='undefined' || !has(view) || activeEditor || folder)return;
    if(view==='Agents' && agentTools.observes(key))return render($('local-workspace'));
    if(view==='Organizations' && window.briqIdentity)return;
    const source=view==='Organizations'?crmStorageKey():tools[view].store.key;
    if(key===null || key===source)render($('local-workspace'));
  }
  window.addEventListener('storage',event=>refresh(event.key));
  window.addEventListener('workspace-tool-updated',event=>refresh(event.detail));
  const has=name=>Object.hasOwn(tools,name);
  return {has,createOptions,action,heading,empty,toolRow,go,selection:name=>has(name)?{section,id}:null,restore,navigation,render};
})();

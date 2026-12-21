// Code tools work on saved Space snippets. No host shell or external publish.
const codeTools=(()=>{
  const store=toolRecords('code');
  const sections=[
    ['deployments','Deployments','deploy',true],['logs','Logs','libraryList'],
    ['review','Review','review'],['preview','Preview','preview'],
    ['terminal','Terminal','terminal'],['issues','Issues','issue']
  ];
  const snippets=()=>files.filter(file=>file.type==='Snippet' && !file.trash);
  const stamp=time=>new Date(time).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'});
  function editIssue(file,issue){
    const before=store.read();
    const choices=snippets();
    toolDialog(issue?'Edit issue':'New issue',issue?'Save changes':'Create issue',form=>{
      const title=field('Title','input',issue?.name || '',form);
      title.required=true;
      title.maxLength=200;
      const target=field('Snippet','select','',form);
      target.add(new Option('None',''));
      for(const item of choices)target.add(new Option(item.name,item.id));
      target.value=issue?.fileId || file?.id || '';
      const notes=field('Description','textarea',issue?.notes || '',form);
      notes.maxLength=8000;
      return ()=>({name:title.value.trim(),fileId:target.value,notes:notes.value.trim()});
    },data=>{
      if(!data.name)throw Error('Enter an issue title.');
      const row={id:crypto.randomUUID(),kind:'issue',closed:false,...issue,...data,updated:Date.now()};
      if(!store.saveChanges(before,issue?before.map(r=>r.id===issue.id?row:r):[...before,row]))return false;
      workspaceTools.go('issues',row.id);
    });
  }
  function deploy(file){
    const before=store.read();
    toolDialog('Create local deployment','Save deployment',form=>{
      form.append(element('p','Save a version of '+file.name+' here for preview and comparison. It stays in this workspace.'));
      const name=field('Version name','input',file.name+' · v'+(before.filter(r=>r.kind==='deployment' && r.fileId===file.id).length+1),form);
      name.maxLength=180;
      name.required=true;
      return ()=>name.value.trim();
    },name=>{
      if(!name)throw Error('Enter a version name.');
      const snapshot={id:crypto.randomUUID(),kind:'deployment',name,fileId:file.id,filename:file.name,content:file.content,updated:Date.now()};
      if(!store.saveChanges(before,[...before,snapshot]))return false;
      workspaceTools.go('deployments',snapshot.id);
    });
  }
  function preview(page,file){
    const text=file.content;
    if(/\.html?$/i.test(file.name)){
      // Copy only formatting and text from inert markup. No attributes, URLs or scripts.
      const template=element('template');
      template.innerHTML=text;
      const out=element('section','','tool-preview');
      out.ariaLabel='Static HTML preview';
      const allowed=new Set('p div h1 h2 h3 h4 h5 h6 span strong b em i small ul ol li br pre code blockquote hr table thead tbody tr th td'.split(' '));
      function copy(source,parent,depth){
        if(depth>64)return;
        for(const child of source.childNodes){
          if(child.nodeType===Node.TEXT_NODE)parent.append(child.textContent);
          else if(child.nodeType===Node.ELEMENT_NODE && !child.matches('script,style,template')){
            const node=element(allowed.has(child.localName)?child.localName:'div');
            parent.append(node);
            copy(child,node,depth+1);
          }
        }
      }
      copy(template.content,out,0);
      page.append(element('p','Static HTML preview · scripts and external resources are disabled.','tool-domain'),out);
      return;
    }
    let content=text;
    if(/\.json$/i.test(file.name)){
      try{content=JSON.stringify(JSON.parse(text),null,2);}
      catch{page.append(element('p','Invalid JSON. Showing the saved source.','tool-domain'));}
    }
    page.append(element('pre',content || 'Empty snippet','tool-code'));
  }
  function review(page,file,base){
    const lines=file.content.split('\n');
    const before=base?base.content.split('\n'):[];
    let start=0,end=0;
    while(start<before.length && before[start]===lines[start])start++;
    while(end<Math.min(before.length,lines.length)-start && before.at(-1-end)===lines.at(-1-end))end++;
    page.append(element('p',base?'Compared with '+base.name:'Initial version · No local deployments yet.','tool-domain'));
    if(base && base.content===file.content)page.append(element('p','No changes since this deployment.'));
    else{
      const block=element('pre','','tool-code');
      const removed=before.slice(start,before.length-end),added=lines.slice(start,lines.length-end);
      block.append(element('span','Changes from line '+(start+1)+'\n\n'));
      for(const line of removed)block.append(element('span','− '+line+'\n','tool-removed'));
      for(const line of added)block.append(element('span','+ '+line+'\n','tool-added'));
      page.append(block);
    }
  }
  function terminal(page){
    const form=element('form','','tool-terminal'),out=element('pre','','tool-code');
    out.setAttribute('role','log');
    const prompt=field('Command','input','',form);
    prompt.autocomplete='off';
    prompt.placeholder='Type help for commands';
    const help='Read-only snippet commands\nls   ·   cat <name>   ·   wc <name>   ·   search <text>   ·   issues   ·   clear';
    out.textContent=help;
    form.onsubmit=event=>{
      event.preventDefault();
      const value=prompt.value.trim();
      if(!value)return;
      const [cmd,...args]=value.split(/\s+/);
      const arg=args.join(' ').replace(/^"(.*)"$/,'$1');
      const all=snippets();
      const found=all.filter(f=>f.name===arg);
      let result;
      switch(cmd){
        case 'help': result=help;break;
        case 'clear':out.textContent='';prompt.value='';return;
        case 'ls':result=all.map(f=>f.name).join('\n') || 'No saved snippets.';break;
        case 'cat':case 'wc':
          if(found.length!==1)result='Choose one exact snippet name from ls.';
          else{
            const text=found[0].content;
            result=cmd==='cat'?text:text.split('\n').length+' lines · '+text.length+' characters';
          }
          break;
        case 'search':result=all.filter(f=>(f.content+' '+f.name).toLowerCase().includes(arg.toLowerCase())).map(f=>f.name).join('\n') || 'No matches.';break;
        case 'issues':result=store.read().filter(r=>r.kind==='issue' && !r.closed).map(r=>r.name).join('\n') || 'No open issues.';break;
        default:result='Unknown command. Type help for supported commands.';
      }
      out.textContent=(out.textContent+'\n\n› '+value+'\n'+result).slice(-60000);
      out.scrollTop=out.scrollHeight;
      prompt.value='';
    };
    page.append(out,form);
  }
  function render(page,section,id,all){
    const {heading,action,empty,go,toolRow}=workspaceTools;
    const rows=store.read().sort((a,b)=>b.updated-a.updated);
    const issues=rows.filter(row=>row.kind==='issue');
    const deployments=rows.filter(row=>row.kind==='deployment');
    const title=sections.find(([key])=>key===section)[1];
    const newSnippet=action('New snippet',()=>openWorkspaceFile(create('Snippet'),true),'plus');
    const newIssue=action('New issue',()=>editIssue(),'plus');
    const noCode=()=>empty(page,'code','No snippets yet','Save a snippet in Space to use it here.',newSnippet);
    if(section==='terminal'){
      heading(page,title);
      return terminal(page);
    }
    if(section==='logs'){
      heading(page,title);
      const events=[...rows,...all].sort((a,b)=>b.updated-a.updated);
      if(!events.length)return empty(page,'libraryList','No activity yet','Snippet saves, issue updates and local deployments appear here.',newSnippet);
      for(const row of events){
        const [icon,event,target]=row.kind==='issue'?['issue',row.closed?'Closed issue':'Updated issue','issues']:
          row.kind==='deployment'?['deploy','Saved local deployment','deployments']:['code','Saved snippet','snippet'];
        toolRow(page,icon,row.name,event+' · '+stamp(row.updated),()=>go(target,row.id));
      }
      return;
    }
    if(section==='issues'){
      const issue=issues.find(row=>row.id===id);
      if(issue){
        heading(page,issue.name,action('Edit issue',()=>editIssue(null,issue),'draft'),action(issue.closed?'Reopen issue':'Close issue',()=>{
          store.saveChanges(rows,rows.map(r=>r===issue?{...r,closed:!r.closed,updated:Date.now()}:r));
        }));
        page.append(element('p',(issue.closed?'Closed':'Open')+' · '+stamp(issue.updated),'tool-domain'),element('p',issue.notes,'tool-notes'));
        const file=all.find(f=>f.id===issue.fileId);
        if(file)toolRow(page,'code',file.name,'Linked snippet',()=>go('snippet',file.id));
        page.append(action('All issues',()=>go('issues'),'back'));
        return;
      }
      heading(page,title,newIssue);
      if(!issues.length)return empty(page,'issue','No issues yet','Track a problem or a follow-up for a snippet.');
      for(const row of issues)toolRow(page,'issue',row.name,[row.closed?'Closed':'Open',all.find(f=>f.id===row.fileId)?.name,stamp(row.updated)].filter(Boolean).join(' · '),()=>go(section,row.id));
      return;
    }
    if(section==='deployments'){
      const snapshot=deployments.find(row=>row.id===id);
      if(snapshot){
        heading(page,snapshot.name,action('All deployments',()=>go('deployments'),'back'),
          action('Download',()=>downloadFile(snapshot.filename,'text/plain;charset=utf-8',snapshot.content),'sheetDownload'),
          action('Delete deployment',async()=>{
            if(await workspaceConfirm('Delete the local version “'+snapshot.name+'”? The original snippet will be kept.','Delete deployment') &&
              store.saveChanges(rows,rows.filter(r=>r!==snapshot)))go('deployments');
          },'trash'));
        page.append(element('p',snapshot.filename+' · Local · '+stamp(snapshot.updated),'tool-domain'));
        return preview(page,{...snapshot,name:snapshot.filename});
      }
      heading(page,title);
      page.append(element('p','Local versions saved for preview and review.','tool-domain'));
      for(const row of deployments)toolRow(page,'deploy',row.name,row.filename+' · '+stamp(row.updated),()=>go(section,row.id));
      if(!all.length)return noCode();
      const group=element('section','','tool-related');
      heading(group,'Saved snippets');
      for(const file of all)toolRow(group,'code',file.name,'',()=>go('snippet',file.id),action('Create local deployment',()=>deploy(file),'deploy'));
      page.append(group);
      return;
    }
    const file=all.find(f=>f.id===id);
    if(!file){
      heading(page,title);
      if(!all.length)return noCode();
      for(const item of all)toolRow(page,'code',item.name,stamp(item.updated),()=>go(section,item.id));
      return;
    }
    heading(page,title+' · '+file.name,action('Edit',()=>openWorkspaceFile(file),'draft'),action('New issue',()=>editIssue(file),'issue'));
    if(section==='review')review(page,file,deployments.find(r=>r.fileId===file.id));
    else preview(page,file);
  }
  return {sections,store,render,editIssue,deploy};
})();

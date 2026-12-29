// Discover capabilities, never content, from the signed-in user's live status.
// A folder, selection or restricted run still needs explicitly attached apps.
async function scoutDiscoverApps(sources,request,automatic){
  const apps=new Map(),names={...cloudApps,onenote:'OneNote',notion:'Notion'};
  for(const source of sources){
    const key=source.plugin && (pluginAccountKeys.get(source.name) || fileConnectors.get(source.name)?.account);
    if(Object.hasOwn(names,key))apps.set(key,source);
  }
  if(automatic || apps.size){
    const accounts=await refreshPluginAccounts(request.signal);
    request.signal.throwIfAborted();
    if(!accounts)request.discoveryFailed=true;
    request.appAccounts=accounts || {};
    for(const [key,name] of Object.entries(names)){
      if(accounts?.[key]?.connected!==true)apps.delete(key);
      else if(automatic && !apps.has(key))apps.set(key,{name,plugin:true,automatic:true});
    }
    if(automatic)request.calendars=['google','microsoft'].filter(key=>accounts?.[key]?.connected===true);
  }
  request.mailProviders=new Set([...apps.keys()].filter(key=>mailProviders.includes(key)));
  request.fileProviders=new Set([...apps.keys()].filter(key=>!mailProviders.includes(key)));
  request.cloudFiles=new Map();
  return apps;
}

// An unqualified unread briefing is a read-only operation. More specific
// requests (senders, dates, limits, exclusions) go through the search tool.
function scoutUnreadBrief(question,apps){
  const text=question.trim().toLowerCase().replace(/[.?!\s]+$/,'').replace(/\s+/g,' ')
    .replace(/^(?:(?:please|can you|could you|would you) )+/,'');
  const intent=/^(?:brief me (?:on|about)|summari[sz]e|give me (?:a )?(?:briefing|summary|digest) (?:of|on)|catch me up on|review|recap|show me|list|what are) /;
  if(!intent.test(text))return;
  const target=text.replace(intent,'').replace(/^(?:all |every )?(?:(?:my|the) )?/,'')
    .replace(/ (?:in|from|across) (?:my )?(?:gmail|outlook|all (?:inboxes|accounts)|inbox)$/,'');
  if(!/^(?:(?:gmail|outlook) )?unread (?:(?:gmail|outlook) )?(?:e-?mails?|mail|inbox|messages in my inbox)$/.test(target))return;
  const provider=question.match(/\b(gmail|outlook)\b/i)?.[1].toLowerCase();
  if(provider){
    if(/\bgmail\b/i.test(question) && /\boutlook\b/i.test(question))return;
    return [provider];
  }
  const selected=[...apps].filter(([key,source])=>mailProviders.includes(key)&&!source.automatic);
  return selected.length && !/all (?:inboxes|accounts)/i.test(question)?selected.map(([key])=>key):mailProviders.filter(key=>apps.has(key));
}

function scoutMailCoverage(reviews){
  return reviews.map(({count,truncated,unreadOnly,coverage})=>{
    const inboxes=coverage.map(c=>cloudApps[c.provider]+(coverage.length>1?' ('+c.count+')':'')).join(' and ');
    const excerpts=truncated?' Used excerpts for '+truncated+'.':'';
    return 'Checked '+count+(unreadOnly?' unread':'')+' email'+(count===1?'':'s')+' in '+inboxes+'.'+excerpts;
  }).join(' ');
}

// Each excerpt reaches the model before compaction. Combine notes hierarchically
// so a long mailbox never replaces earlier pages with the last few results.
async function scoutMailReview(providers,term,unreadOnly,request,summarize){
  const coverage=[],issues=new Set(),notes=[];
  let rows=[],size=0,count=0,truncated=0;
  const compact=async data=>{
    scoutCheckReading(request);
    setAssistantProgress(request,'Summarizing '+count+' emails');
    const summary=await summarize(data);
    if(!summary?.trim())throw Error('Scout could not summarize a batch of emails. Please retry.');
    return summary;
  };
  async function flush(){
    if(!rows.length)return;
    notes.push(await compact({messages:rows}));
    rows=[];size=0;
  }
  for(const provider of providers){
    let page=0,total=0;
    do{
      setAssistantProgress(request,'Reading '+cloudApps[provider]+' · '+count+' emails checked');
      const batch=await scoutMailPage(provider,term,page,request,unreadOnly,true);
      for(const issue of batch.issues)issues.add(issue);
      for(const message of batch.matches){
        const row={provider,...message};
        const length=JSON.stringify(row).length+1;
        if(size+length>40000)await flush();
        rows.push(row);size+=length;
        count++;total++;
        if(message.truncated)truncated++;
      }
      page=batch.next;
    }while(page!==null);
    coverage.push({provider,count:total});
  }
  if(notes.length || size>15000)await flush();
  while(JSON.stringify(notes).length>15000){
    const group=notes.splice(0,4);
    const reduced=await compact({notes:group});
    if(group.length===1 && reduced.length>=group[0].length)throw Error('Could not combine the email summaries. Try a more specific search.');
    notes.push(reduced);
  }
  scoutCheckReading(request);
  return {query:term,unreadOnly,count,coverage,truncated,issues:[...issues],
    ...(notes.length?{notes}:{messages:rows})};
}

// The model sees opaque handles for search hits. Provider ids never come from prompts.
function scoutCloudResults(app,items,request){
  return items.map(item=>{
    const id=crypto.randomUUID();
    request.cloudFiles.set(id,{app,item,account:(request.appAccounts || pluginAccounts)[app]?.email});
    const {name,title,updated,folder,ext,web,kind}=item;
    return {id,name:name || title,updated,folder,ext,web,kind};
  });
}

async function scoutCloudPage(app,term,page,request){
  const key=JSON.stringify([app,term]),pages=request.cloudPages??=new Map();
  const state=pages.get(key) || {page:0,rows:[],seen:new Set(),offset:0};
  if(page!==state.page || state.done && !state.rows.length)throw Error('Use the next connected search page.');
  while(!state.rows.length && !state.done){
    request.signal.throwIfAborted();
    const params=new URLSearchParams();
    if(state.cursor)params.set('cursor',state.cursor);
    if(driveService(app)){
      params.set('q',term);
      const data=await accountRequest(app,'list?'+params,undefined,request.signal);
      state.rows=data.items;
      state.cursor=data.next;
    }else{
      if(app==='onenote' && state.offset)params.set('skip',state.offset);
      const path='pages'+(params.size?'?'+params:'');
      const data=await (app==='onenote'?oneNoteRequest:notionRequest)(path,undefined,request.signal);
      state.offset+=data.pages.length;
      state.rows=data.pages.filter(p=>p.title.toLowerCase().includes(term.toLowerCase()));
      state.cursor=data.more?(app==='onenote'?state.offset:data.cursor):null;
      if(data.more && !state.cursor)throw Error('The notes service did not return a continuation.');
    }
    if(state.cursor && state.seen.has(state.cursor))throw Error('The connected app repeated a search page.');
    if(state.cursor)state.seen.add(state.cursor);
    state.done=!state.cursor;
  }
  pages.set(key,state);
  const matches=scoutCloudResults(app,state.rows.splice(0,16),request);
  state.page++;
  return {matches,next:state.rows.length || !state.done?state.page:null};
}

async function scoutFileConnector(action,request){
  const {provider,operation,id,subject,body}=action;
  if(!request.fileProviders.has(provider))throw Error('That file app is unavailable in this reading scope.');
  if(operation==='create_onenote'){
    if(provider!=='onenote' || !subject?.trim() || !body?.trim())throw Error('Provide a OneNote page title and body.');
    await scoutApprove(request,'Create “'+subject+'” in OneNote?\n\n'+body,'Create page');
    scoutCheckRequest(request);
    request.committing=true;request.externalAttempt=true;
    await oneNoteRequest('pages',{name:subject,content:body,items:[]});
    request.notificationTarget={type:'Plugin',plugin:'Microsoft OneNote'};
    return {message:'Created “'+subject+'” in OneNote.'};
  }
  const result=request.cloudFiles.get(id);
  if(!result || result.app!==provider || !pluginAccounts[provider]?.connected || result.account!==pluginAccounts[provider]?.email || result.item.folder)
    throw Error('Choose a file from the current connected search results.');
  const {item}=result,importing=operation==='import_cloud_file';
  const name=item.name || item.title;
  await scoutApprove(request,(importing?'Save a new copy of “'+name+'” in Briq':'Read “'+name+'” with Scout')+' from '+(result.account || provider)+'?',importing?'Import copy':'Read file',{allowAuto:true});
  if(importing)scoutCheckRequest(request);
  else scoutCheckReading(request);
  if(provider==='notion'){
    const table=item.kind==='database';
    const data=await notionRequest((table?'table':'content')+'?id='+encodeURIComponent(item.id),undefined,request.signal);
    const text=table?JSON.stringify(data.rows):[data.content,...(data.items || []).map(i=>(i.done?'[x] ':'[ ] ')+i.text)].join('\n');
    if(!importing)return {name,text:text.slice(0,11000),truncated:text.length>11000};
    if(table || text.length>12000)throw Error('Use the Notion importer for databases or long pages.');
    const plan=await request.execute([{action:'create_note',name,text,destination:''}]);
    return {message:plan.text,file:scoutStoredFile(plan.links[0].id)};
  }
  if(provider==='onenote'){
    const {html}=await oneNoteRequest('content?id='+encodeURIComponent(item.id),undefined,request.signal);
    const template=document.createElement('template');
    template.innerHTML=html;
    const text=template.content.textContent.trim().slice(0,12000);
    if(!importing)return {name,text};
    const plan=await request.execute([{action:'create_note',name,text,destination:''}]);
    return {message:plan.text,file:scoutStoredFile(plan.links[0].id)};
  }
  const response=await fetch(cloudEndpoint(provider,'content?id='+encodeURIComponent(item.id)),{cache:'no-store',signal:request.signal});
  if(!response.ok)throw Error('The connected drive could not open this file.');
  const ext=response.headers.get('X-Workspace-Extension');
  if(!Object.hasOwn(officeExtensions,ext))throw Error('Choose an Office document supported by this drive.');
  const bytes=await response.blob(),type=officeExtensions[ext];
  if(!importing){
    const text=type==='Sheet'?await scoutWorkbookExcerpt(bytes):(await officeContext(bytes,type)).officeExcerpt;
    if(!text)throw Error('No readable text was found in the file.');
    return {name,text:text.slice(0,12000)};
  }
  const parent=request.destination;
  if(parent && !files.some(f=>f.id===parent && !f.trash && isContainer(f)))throw Error('Choose a current destination folder.');
  const title=name.toLowerCase().endsWith('.'+ext)?name.slice(0,-ext.length-1):name;
  const file={...create(type,title),parent,officeExtension:ext,cloudOriginal:item.web};
  scoutCheckRequest(request);
  request.committing=true;
  const imported=await commitOfficeBlob(file,undefined,bytes,{background:true,checkBeforeSave:()=>scoutCheckRequest(request)});
  request.applied=true;
  const message='Imported a copy of “'+name+'”.';
  if(!writeAssistantMessage(assistantConversation(request.thread.id),'assistant',message,{links:[{id:imported.id,name:imported.name}],edits:[{after:imported}]}))
    throw Error('The copy was saved but the chat receipt could not be saved.');
  return {message,file:imported};
}

// The catalog also contains shortcuts without a provider API. Keep those
// operations inside Briq and never accept a model-supplied URL.
async function scoutPluginDirectory({operation,query},request){
  if(typeof query!=='string' || !query.trim() || query.length>180)throw Error('Name a plugin to search for.');
  const term=query.trim().toLowerCase();
  const exact=pluginApps.filter(app=>app.name.toLowerCase()===term);
  if(operation==='search'){
    const results=exact.length?exact:pluginApps.filter(app=>[app.name,app.group,app.description].some(v=>v?.toLowerCase().includes(term)));
    return results.slice(0,20).map(({name,description})=>({name,description,
      connector:fileConnectors.get(name)?.account || pluginAccountKeys.get(name) || 'shortcut only'}));
  }
  scoutCheckRequest(request);
  if(exact.length!==1)throw Error('Use the exact name of a single plugin.');
  const app=exact[0];
  const label=new Map([['add_shortcut','Add shortcut'],['remove_shortcut','Remove shortcut'],['details','Open details']]).get(operation);
  if(!label)throw Error('Choose a supported plugin action.');
  await scoutApprove(request,label+' for “'+app.name+'” in Briq? This does not change access to your external account.',label);
  scoutCheckRequest(request);
  const owner=scoutHost();
  if(operation==='details'){
    owner.openPluginDetail(app);
    return {opened:app.name};
  }
  const add=operation==='add_shortcut';
  const before=workspaceStorage.getItem(pluginStorageKey);
  if(before && JSON.stringify([...addedPlugins])!==before)throw Error('The plugin list changed. Reopen the page and try again.');
  setPluginAdded(app,add);
  if(new Set(JSON.parse(workspaceStorage.getItem(pluginStorageKey) || '[]')).has(app.name)!==add)
    throw Error('Could not confirm the shortcut change.');
  request.applied=true;
  request.notificationTarget={type:'Plugin',plugin:app.name};
  return {name:app.name,shortcut:add};
}

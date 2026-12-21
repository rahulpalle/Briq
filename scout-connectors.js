// The model sees opaque handles for search hits. Provider ids never come from prompts.
function scoutCloudResults(app,items,request){
  return items.slice(0,25).map(item=>{
    const id=crypto.randomUUID();
    request.cloudFiles.set(id,{app,item,account:pluginAccounts[app]?.email});
    const {name,title,updated,folder,ext,web}=item;
    return {id,name:name || title,updated,folder,ext,web};
  });
}

async function scoutFileConnector(action,request){
  const {provider,operation,id,subject,body}=action;
  if(!request.fileProviders.has(provider))throw Error('Attach the connected file app first.');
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
  if(!result || result.app!==provider || result.account!==pluginAccounts[provider]?.email || result.item.folder)
    throw Error('Choose a file from the current connected search results.');
  const {item}=result,importing=operation==='import_cloud_file';
  const name=item.name || item.title;
  await scoutApprove(request,(importing?'Save a new copy of “'+name+'” in Briq':'Read “'+name+'” with Scout')+' from '+(result.account || provider)+'?',importing?'Import copy':'Read file');
  scoutCheckRequest(request);
  if(provider==='onenote'){
    const {html}=await oneNoteRequest('content?id='+encodeURIComponent(item.id));
    const template=document.createElement('template');
    template.innerHTML=html;
    const text=template.content.textContent.trim().slice(0,12000);
    if(!importing)return {name,text};
    // The user already approved this specific copy in the import dialog.
    const plan=await request.execute([{action:'create_note',name,text,destination:''}],{approvedImport:true});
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
  if(!writeAssistantMessage(assistantConversation(request.thread.id),'assistant',message,{links:[{id:imported.id,name:imported.name}]}))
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
  await scoutApprove(request,label+' for “'+app.name+'” in Briq? This does not change access to your external account.',label,{allowAuto:true});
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
